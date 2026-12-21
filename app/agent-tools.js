'use strict';
// Definición única de herramientas para agentes (CLI y servidor MCP).
// Principios (medidos con scripts/bench-agent-io.js):
//  - Pocas herramientas y descripciones cortas: la lista se paga en cada sesión.
//  - Salidas compactas (`compact`): sin campos vacíos, sin textos fijos repetidos en cada respuesta
//    (las advertencias permanentes viven una sola vez en la descripción de la herramienta).
//  - El índice se refresca solo antes de cada consulta (vía rápida por mtime, ~20 ms sin cambios):
//    el agente no necesita llamar a "scan" ni ve resultados obsoletos de sus propias ediciones.

const fs = require('node:fs');
const path = require('node:path');

// Resuelve el proyecto: raíz explícita → proyecto que contiene `cwd` → proyecto seleccionado.
function resolveProject(engine, { project, root, cwd = process.cwd() } = {}) {
  engine.sync();
  const projects = engine.state.projects;
  if (project) {
    const p = projects.find(x => x.id === project || x.name.toLowerCase() === String(project).toLowerCase());
    if (!p) throw new Error(`Proyecto no encontrado: ${project}`);
    return p;
  }
  const target = root || cwd;
  let real;
  try { real = fs.realpathSync(path.resolve(target)); } catch { real = null; }
  if (real) {
    const containing = projects
      .filter(p => real === p.root || real.startsWith(p.root + path.sep))
      .sort((a, b) => b.root.length - a.root.length)[0];
    if (containing) return containing;
    if (root) throw new Error(`La carpeta no está registrada. Ejecuta: sentinel add "${real}"`);
  }
  if (engine.state.selected) return engine.project();
  throw new Error('No hay proyecto. Ejecuta: sentinel add <carpeta>');
}

// Refresco incremental con antirrebote por proceso (un servidor MCP atiende muchas llamadas seguidas).
const lastRefresh = new Map();
function refresh(engine, p, minMs = 250) {
  const now = Date.now();
  if (now - (lastRefresh.get(p.id) || 0) < minMs) return;
  lastRefresh.set(p.id, now);
  try { engine.scan({ projectId: p.id }); } catch { /* el índice anterior sigue siendo utilizable */ }
}

// Elimina null/undefined, cadenas vacías, arrays vacíos y objetos vacíos (recursivo).
function prune(v) {
  if (Array.isArray(v)) return v.map(prune).filter(x => x !== undefined);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      const y = prune(x);
      if (y === undefined || y === null || y === '' || (Array.isArray(y) && !y.length) || (typeof y === 'object' && !Array.isArray(y) && !Object.keys(y).length)) continue;
      o[k] = y;
    }
    return o;
  }
  return v;
}

// Fragmentos: sin líneas en blanco, líneas largas recortadas, rango de líneas explícito.
function tightSnippet(snippet) {
  const lines = String(snippet || '').split('\n').filter(l => !/^\d+:\s*$/.test(l)).map(l => (l.length > 170 ? l.slice(0, 168) + '…' : l.replace(/\s+$/, '')));
  return lines.join('\n');
}

function packContext(r, budget) {
  if (r.strategy === 'index-exact') return prune({ via: 'index', symbols: r.symbols.map(s => `${s.file}:${s.line} ${s.name}`), files: r.files.map(f => f.file) });
  // Presupuesto estricto: se añade resultado a resultado mientras quepa (chars/4).
  const cap = Math.max(200, Math.min(5000, Number(budget) || 1200)) * 4;
  const results = [];
  let used = 40;
  for (const x of r.results) {
    let snip = tightSnippet(x.snippet);
    const head = x.file.length + 30;
    if (used + head + 60 > cap) break;
    if (used + head + snip.length > cap) snip = snip.slice(0, cap - used - head - 1) + '…';
    results.push({ file: x.file, snippet: snip });
    used += head + snip.length;
  }
  return prune({ via: 'lexical', results, omitted: r.results.length - results.length || undefined, tokens: Math.ceil(used / 4) });
}

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra });

// Normaliza rutas que envían los agentes: absolutas, con "\", con "./" → relativa al proyecto.
function normFile(p, file) {
  if (typeof file !== 'string' || !file.trim()) return file;
  let f = file.trim().replace(/^["']|["']$/g, '');
  if (path.isAbsolute(f)) {
    const rel = path.relative(p.root, path.resolve(f));
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) f = rel;
  }
  return f.replace(/\\/g, '/').replace(/^\.\//, '');
}

// Sugerencia cuando un archivo no existe en el índice: mismo nombre en otra carpeta o nombre parecido.
function suggestFile(engine, p, file) {
  const files = Object.keys(engine.state.index[p.id]?.files || {});
  const base = path.posix.basename(String(file)).toLowerCase();
  const stem = base.replace(/\.[^.]+$/, '');
  const same = files.filter(f => path.posix.basename(f).toLowerCase() === base);
  let near = same.length ? same : files.filter(f => path.posix.basename(f).toLowerCase().startsWith(stem) && stem.length >= 3);
  if (!near.length) {
    // Errores de tecleo: distancia de edición ≤ 2 sobre el nombre del archivo.
    near = files.map(f => [f, editDistance(path.posix.basename(f).toLowerCase(), base)]).filter(([, d]) => d <= 2).sort((a, b) => a[1] - b[1]).map(([f]) => f);
  }
  return near.slice(0, 5);
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? d[i - 2][j - 2] + 1 : 99);
  return d[a.length][b.length];
}

// "modified" como "archivo +N líneas · +símboloNuevo -símboloQuitado": qué cambió sin abrir el archivo.
function packChanges(c) {
  if (!c.exact) return { since: c.since, total: c.total, files: c.files.slice(0, 15).map(f => f.file) };
  const fmt = m => [m.file, m.lines ? (m.lines > 0 ? '+' : '') + m.lines + ' lines' : '', ...m.added.map(s => '+' + s), ...m.removed.map(s => '-' + s)].filter(Boolean).join(' ');
  return prune({ since: c.since, total: c.total, added: c.added, removed: c.removed, modified: c.modified.slice(0, 15).map(fmt) });
}

// "~" = nombre parcial; "uses@N" = la palabra aparece en esa línea dentro del cuerpo. code = definición única corta (ahorra un turno).
const compactSyms = o => prune({ symbols: o.symbols.map(s => `${s.file}:${s.line} ${s.name}${s.match === 'partial' ? ' ~' : s.match === 'body' ? ' uses@' + s.at : ''}`), files: o.files.map(f => f.file), more: o.more || undefined, code: o.code });
const PEEK_LINES = 45;
function peek(e, p, r) {
  if (!r || !r.symbols || r.symbols.length !== 1 || r.files?.length) return r;
  try {
    const s = r.symbols[0];
    const body = e.read({ projectId: p.id, file: s.file, symbol: s.name });
    if (!body.truncated && body.end - body.start < PEEK_LINES) r.code = body.text;
  } catch { /* sin vista previa */ }
  return r;
}

// Señales Luau en forma corta: k tipo, n nombre, w escritores, r lectores ("Script:línea").
function packSignals(o) {
  const at = list => { const s = list.slice(0, 8).map(x => `${x.label}:${x.line}`); if (list.length > 8) s.push(`+${list.length - 8}`); return s; };
  return prune({ total: o.total, more: o.truncated, items: o.items.map(i => prune({ k: i.kind, n: i.key, w: at(i.writers), r: at(i.readers), issue: i.issue || undefined })) });
}

// run: devuelve el resultado completo del motor (lo usa la CLI legible). compact: forma para agentes.
// Las descripciones son cortas a propósito: la lista de herramientas se paga en cada sesión.
const TOOLS = [

  { name: 'sentinel_status', description: 'Session brief: rule results, stale memory, files changed since your last brief. Call first.', input: {}, fresh: true,
    run: (e, p, a, ctx) => ({ ...e.status({ projectId: p.id }), failing: e.contracts({ projectId: p.id }).filter(c => c.status === 'failed' || c.status === 'stale'), changes: e.changes({ projectId: p.id, mark: true, agent: ctx.agent || 'agent' }) }),
    compact: o => prune({
      project: o.project.name, files: o.index.files, rules: Object.fromEntries(Object.entries(o.contracts).filter(([k, v]) => v || k === 'total')),
      failing: o.failing.map(c => `${c.status} ${c.severity} ${c.file}: ${c.description}`),
      memory: { total: o.memory.total, stale: o.memory.stale || undefined, latest: o.memory.latest.map(n => `[${n.kind}${n.status === 'stale' ? ',stale' : ''}] ${n.text.slice(0, 140)}`) },
      changed: o.changes.since && o.changes.total ? packChanges(o.changes) : undefined
    }) },
  { name: 'sentinel_find', description: 'Locate code by symbol or file name (several at once: queries). A single short match includes its code. No exact name: partial names and functions using the word. refs=true: every use, or who imports a file. signals: who sets/reads Luau attr/Remote/_G.', input: { query: str('Symbol or file name'), queries: { type: 'array', items: { type: 'string' } }, refs: { type: 'boolean' }, signals: { type: 'boolean' } }, fresh: true,
    run: (e, p, a) => {
      // kind/issues no se anuncian (ahorra tokens en tools/list); la CLI los usa.
      if (a.signals) { const q = String(a.query || a.queries?.[0] || '*').trim(); const all = q === '*'; return { signals: e.signals({ projectId: p.id, name: all ? '' : q, kind: a.kind || '', issues: all || !!a.issues, limit: all ? 40 : 12 }) }; }
      const qs = (Array.isArray(a.queries) && a.queries.length ? a.queries : [a.query]).filter(q => typeof q === 'string' && q.trim()).slice(0, 12);
      if (!qs.length) throw new Error('Falta el argumento query');
      let peeks = 3; // como mucho 3 definiciones inline por llamada
      const one = q => { if (a.refs) return e.refs({ projectId: p.id, name: q }); const r = e.find({ projectId: p.id, query: q }); return peeks > 0 && r.symbols.length === 1 && !r.files.length && peeks-- ? peek(e, p, r) : r; };
      return qs.length === 1 && !a.queries ? one(qs[0]) : { batch: Object.fromEntries(qs.map(q => { try { return [q, one(q)]; } catch (err) { return [q, { error: err.message }]; } })) };
    },
    compact: (o, a) => {
      if (o.signals) return packSignals(o.signals);
      const pack = r => (r.error ? { error: r.error } : r.kind === 'file' ? { importedBy: r.importedBy } : a.refs
        ? prune({ total: r.total, files: r.files, truncated: r.truncated || undefined, hits: r.hits.map(h => `${h.file}:${h.line}${h.def ? ' [def]' : ''} ${h.text}`) })
        : compactSyms(r));
      return o.batch ? Object.fromEntries(Object.entries(o.batch).map(([q, r]) => [q, pack(r)])) : pack(o);
    } },
  { name: 'sentinel_read', description: 'Read only what you need. file only: outline (symbols with line ranges, imports, usedBy). With symbol: that definition. With start/end: those lines.', input: { file: str('Path'), symbol: { type: 'string' }, start: { type: 'integer' }, end: { type: 'integer' } }, required: ['file'], fresh: true,
    run: (e, p, a) => (a.symbol || a.start || a.end ? e.read({ projectId: p.id, file: a.file, symbol: a.symbol, start: a.start, end: a.end }) : e.outline({ projectId: p.id, file: a.file })),
    compact: o => (o.text !== undefined
      ? prune({ lines: `${o.start}-${o.end}/${o.total}`, truncated: o.truncated || undefined, text: o.text })
      : prune({ lines: o.lines, symbols: o.symbols.map(s => `${s.start}-${s.end} ${s.name}`), imports: o.imports, usedBy: o.usedBy })) },
  { name: 'sentinel_context', description: 'Ranked text. known:[] for brief, reuse IDs. path A -> B traces dependencies.', input: { known:{type:'array',items:{type:'string'}}, query: { type: 'string' }, budget: int('Max tokens', { default: 1200 }) }, required: ['query'], fresh: true,
    run: (e, p, a) => {
      const m=String(a.query).match(/^path +(.+?) +-> +(.+)$/i);
      if(m)return e.trail({projectId:p.id,from:m[1],to:m[2]});
      return a.known ? require('./brief').brief(e,p,a) : e.route({ projectId: p.id, query: a.query, budget: a.budget });},
    compact: (o, a) => o.steps?require('./atlas').pack(o):a.known ? o : packContext(o, a.budget) },
  { name: 'sentinel_impact', description: 'Before editing a file: direct importers, indirect ones (file: levels away), rules and memory in scope, risk. Imports are inferred heuristically.', input: { file: str('Path'), depth: { type: 'integer', default: 3 } }, required: ['file'], fresh: true,
    run: (e, p, a) => e.impact({ projectId: p.id, file: a.file, depth: a.depth }),
    compact: o => prune({ risk: o.risk, confirm: o.requiresConfirmation || undefined, dependsOn: o.dependsOn, direct: o.affected.filter(x => x.depth === 1).map(x => x.file), indirect: Object.fromEntries(o.affected.filter(x => x.depth > 1).map(x => [x.file, x.depth])), rules: o.contracts.map(c => `${c.status} ${c.severity}: ${c.description}`), memory: o.notes.map(n => `[${n.status}] ${n.text.slice(0, 140)}`) }) },
  { name: 'sentinel_check', description: 'Run all rule checks after changes. full=true returns the whole ProofPack.', input: { full: { type: 'boolean' } }, fresh: true,
    run: (e, p, a) => { const r = e.checkContracts({ projectId: p.id }); return a.full ? r.proofpack : { checks: r.checks, summary: r.proofpack.summary, digest: r.proofpack.digest }; },
    compact: (o, a) => (a.full ? o : prune({ summary: o.summary, failing: o.checks.filter(c => c.status !== 'passed').map(c => `${c.id} ${c.status}${c.reason ? ': ' + c.reason : ''}`), digest: o.digest })) },
  { name: 'sentinel_contract_add', description: 'Register a verifiable rule (unchanged = hash pin).', input: { description: str('Rule in plain words'), file: str('Path'), kind: { enum: ['contains', 'not_contains', 'regex', 'not_regex', 'unchanged', 'exists'] }, pattern: str('Text or regex'), severity: { enum: ['blocker', 'major', 'minor'] } }, required: ['description', 'file', 'kind'], fresh: true,
    run: (e, p, a) => e.addContract({ projectId: p.id, description: a.description, file: a.file, kind: a.kind, needle: a.pattern || '', severity: a.severity || 'major' }),
    compact: o => ({ id: o.id, status: o.status }) },
  { name: 'sentinel_memory', description: 'Project memory (notes, decisions, risks). stale = anchored files changed since.', input: {},
    run: (e, p) => e.notes({ projectId: p.id }).slice(0, 40).map(n => ({ id: n.id, kind: n.kind, agent: n.agent, rev: n.rev, status: n.status, text: n.text, files: n.anchors.map(x => x.file) })),
    compact: o => o.map(n => prune({ id: n.id, kind: n.kind, stale: n.status === 'stale' || undefined, text: n.text.length>500?n.text.slice(0,497)+'…':n.text, files: n.files })) },
  { name: 'sentinel_remember', description: 'Save a short memory item for other agents. Anchor files so it goes stale when they change. No secrets.', input: { text: { type: 'string' }, kind: { enum: ['note', 'decision', 'risk', 'state', 'evidence'] }, files: { type: 'array', items: { type: 'string' }, description: 'Anchor files' } }, required: ['text'],
    run: (e, p, a, ctx) => e.addNote({ projectId: p.id, text: a.text, kind: a.kind, agent: a.agent || ctx.agent || 'agent', files: (a.files || []).map(f => normFile(p, f)) }),
    compact: o => ({ id: o.id, rev: o.rev }) }
];

// Guía que el servidor MCP entrega una vez al conectar (campo "instructions"): flujo barato recomendado.
const AGENT_GUIDE = [
  'Sentinel: local index of this project. Cheapest path first:',
  '1 sentinel_status at start (rules, stale memory, what changed since your last session).',
  '2 sentinel_find for names (queries:[...] for several; refs:true for usages) → sentinel_read file for its outline → sentinel_read file+symbol for one definition. Avoid reading whole files.',
  '3 sentinel_context with known:[] for small multi-file evidence; pass prior IDs in known to skip repeats.',
  '3b Luau: sentinel_find signals:true query:X = who writes/reads attribute/Remote/_G/tag X (instead of grepping); query "*" = suspicious ones (Remote with no handler, _G never set).',
  '4 sentinel_impact before editing shared files; sentinel_check after; sentinel_remember decisions with anchor files.',
  'The index refreshes itself; results are heuristic, confirm in source before risky edits. Paths may be relative or absolute.'
].join('\n');

function mcpToolList() {
  return TOOLS.map(t => ({
    name: t.name,
    description: t.description,
    // projectRoot se acepta en todas pero no se anuncia: el servidor ya resuelve la carpeta por cwd (ahorra tokens por sesión).
    inputSchema: { type: 'object', properties: t.input, ...(t.required ? { required: t.required } : {}) }
  }));
}

// Llama una herramienta. ctx.compact=true devuelve la forma corta para agentes (MCP, CLI --json).
// ctx.log=true registra la llamada (herramienta, duración, tamaño) en la actividad local que muestra la UI.
function callTool(engine, name, args = {}, ctx = {}) {
  const started = Date.now();
  const tool = TOOLS.find(t => t.name === name);
  if (!tool) throw new Error(`Herramienta desconocida: ${name}`);
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('Argumentos no válidos');
  for (const r of tool.required || []) if (args[r] === undefined || args[r] === '') throw new Error(`Falta el argumento ${r}`);
  let p;
  try {
    p = resolveProject(engine, { root: args.projectRoot || ctx.root, project: ctx.project, cwd: ctx.cwd });
    if (tool.fresh && ctx.refresh !== false) refresh(engine, p);
    const a = args.file ? { ...args, file: normFile(p, args.file) } : args;
    let out;
    try { out = tool.run(engine, p, a, ctx); }
    catch (err) {
      if (/no indexado/i.test(err.message) && a.file) {
        const alt = suggestFile(engine, p, a.file);
        if (alt.length) err.message += `. ¿Quisiste decir: ${alt.join(', ')}?`;
      }
      throw err;
    }
    const res = ctx.compact ? tool.compact(out, a) : out;
    if (ctx.log) engine.logAgent({ tool: name, agent: ctx.agent, project: p.name, ms: Date.now() - started, tokens: Math.ceil(JSON.stringify(res).length / 4) });
    return res;
  } catch (err) {
    if (ctx.log) engine.logAgent({ tool: name, agent: ctx.agent, project: p?.name, ms: Date.now() - started, error: String(err.message).slice(0, 160) });
    throw err;
  }
}

module.exports = { TOOLS, AGENT_GUIDE, mcpToolList, callTool, resolveProject, prune, tightSnippet, normFile };
