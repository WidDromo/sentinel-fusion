'use strict';
// Sincronización bidireccional con una bóveda de Obsidian (carpeta de .md). Local, sin red.
// Escribe solo dentro de <bóveda>/Sentinel/<proyecto>/. Nunca borra notas del usuario:
//  - Memoria/*.md: una nota por entrada de memoria. Se editan en Obsidian y vuelven a Sentinel (con control de rev).
//    Un .md nuevo sin "sentinel-id" se importa como nota nueva.
//  - Codigo/*.md (opcional): mapa generado del código (dependencias, quién lo usa, señales). Se regenera; no se importa.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const atlas = require('./atlas');

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const GENERATED = 'sentinel-generado';
function safeName(s) {
  return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- .]+/g, ' ')
    .replace(/\.+/g, '.').replace(/^[.\s]+|[.\s]+$/g, '').replace(/\s+/g, ' ').slice(0, 70) || 'nota';
}
function title(text) {
  return (text.match(/^#\s+(.+)$/m)?.[1] || text.split('\n').find(l => l.trim()) || 'nota').replace(/[#*_`[\]]/g, '').trim();
}
const yamlValue = v => Array.isArray(v) ? '[' + v.map(x => JSON.stringify(String(x))).join(', ') + ']' : /^[\w.:\-+]+$/.test(String(v)) ? String(v) : JSON.stringify(String(v));
function render(meta, body) {
  const head = Object.entries(meta).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}: ${yamlValue(v)}`);
  return `---\n${head.join('\n')}\n---\n${body.replace(/\s+$/, '')}\n`;
}
// Frontmatter mínimo (clave: valor, listas en línea o con guiones). Suficiente para lo que escribe Sentinel y Obsidian.
function parse(raw) {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return { meta: {}, body: text };
  const end = text.indexOf('\n---', 4);
  if (end < 0) return { meta: {}, body: text };
  const meta = {}; let last = null;
  for (const line of text.slice(4, end).split('\n')) {
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && last) { (Array.isArray(meta[last]) ? meta[last] : (meta[last] = [])).push(unquote(item[1])); continue; }
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (!m) continue;
    last = m[1];
    const v = m[2].trim();
    meta[last] = v.startsWith('[') ? (() => { try { return JSON.parse(v); } catch { return v.slice(1, -1).split(',').map(x => unquote(x.trim())).filter(Boolean); } })() : v === '' ? [] : unquote(v);
  }
  return { meta, body: text.slice(end + 4).replace(/^[^\n]*\n/, '').replace(/^\n+/, '') };
}
function unquote(v) { if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { /* literal */ } } return v.replace(/^'(.*)'$/, '$1'); }

function writeIfChanged(file, content) {
  try { if (fs.readFileSync(file, 'utf8') === content) return false; } catch { /* nuevo */ }
  fs.writeFileSync(file, content, 'utf8');
  return true;
}
function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('La carpeta de destino es un enlace simbólico');
}

// Nombres de nota legibles y únicos para cada archivo de código.
function codeNames(files) {
  const names = new Map(), used = new Set();
  for (const [rel, f] of Object.entries(files)) {
    const base = safeName((f.studio || atlas.leaf(rel)).split('.').slice(-2).join(' '));
    let name = base, i = 2;
    while (used.has(name.toLowerCase())) name = `${base} ${i++}`;
    used.add(name.toLowerCase()); names.set(rel, name);
  }
  return names;
}

function codeMap(idx, notes, dir, prevList) {
  const names = codeNames(idx.files);
  const link = rel => `[[Codigo/${names.get(rel)}|${names.get(rel)}]]`;
  const usedBy = new Map();
  for (const [rel, f] of Object.entries(idx.files)) for (const d of f.deps || []) {
    if (!usedBy.has(d.file)) usedBy.set(d.file, new Set());
    usedBy.get(d.file).add(rel);
  }
  const sig = atlas.signals(idx.files, { limit: 100000 }).items;
  const byFile = new Map();
  for (const s of sig) for (const [role, list] of [['escribe', s.writers], ['lee', s.readers]]) for (const x of list) {
    if (!byFile.has(x.file)) byFile.set(x.file, new Map());
    const k = s.kind + '|' + s.key + '|' + role;
    if (!byFile.get(x.file).has(k)) byFile.get(x.file).set(k, { s, role, lines: [] });
    byFile.get(x.file).get(k).lines.push(x.line);
  }
  const KIND = { attribute: 'atributo', remote: 'Remote', bindable: 'Bindable', global: '_G', tag: 'tag' };
  const written = new Set(); let changed = 0;
  for (const [rel, f] of Object.entries(idx.files)) {
    const out = [`# ${names.get(rel)}`, '', `Ruta: \`${f.studio || rel}\` · ${f.lines} líneas`, ''];
    const deps = [...new Set((f.deps || []).map(d => d.file))].filter(x => names.has(x));
    if (deps.length) out.push('## Depende de', ...deps.map(d => '- ' + link(d)), '');
    const users = [...(usedBy.get(rel) || [])].filter(x => names.has(x));
    if (users.length) out.push('## Lo usan', ...users.map(d => '- ' + link(d)), '');
    const rows = [...(byFile.get(rel)?.values() || [])];
    if (rows.length) {
      out.push('## Señales');
      for (const { s, role, lines } of rows.slice(0, 80)) {
        const others = [...new Set((role === 'escribe' ? s.readers : s.writers).map(x => x.file))].filter(x => x !== rel && names.has(x)).slice(0, 8);
        out.push(`- ${role} ${KIND[s.kind]} \`${s.key}\` (L${lines.slice(0, 4).join(', L')})${others.length ? (role === 'escribe' ? ' → lo leen ' : ' ← lo escriben ') + others.map(link).join(', ') : ''}${s.issue ? ` ⚠ ${s.issue}` : ''}`);
      }
      out.push('');
    }
    const related = notes.filter(n => (n.anchors || []).some(a => a.file === rel) || (n.refs || []).some(r => r.file === rel));
    if (related.length) out.push('## Memoria', ...related.map(n => `- [[Memoria/${n._file}|${n._title}]]`), '');
    const file = names.get(rel) + '.md';
    written.add(file);
    if (writeIfChanged(path.join(dir, file), render({ [GENERATED]: 'true', ruta: rel, tags: ['sentinel/codigo'] }, out.join('\n')))) changed++;
  }
  // Limpia solo notas de código que Sentinel generó antes y ya no corresponden a ningún archivo.
  let removed = 0;
  for (const file of prevList || []) {
    if (written.has(file)) continue;
    const full = path.join(dir, path.basename(file));
    try { if (parse(fs.readFileSync(full, 'utf8')).meta[GENERATED] === 'true') { fs.unlinkSync(full); removed++; } } catch { /* ya no está */ }
  }
  return { list: [...written], changed, removed, issues: sig.filter(s => s.issue && s.weight >= 4) };
}

function sync(engine, { projectId, dir, code = true } = {}) {
  const p = engine.project(projectId);
  const prev = engine.state.vault?.[p.id];
  dir = dir || prev?.dir;
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw new Error('Indica la ruta absoluta de tu bóveda de Obsidian');
  dir = path.resolve(dir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('La carpeta de la bóveda no existe');
  const base = path.join(dir, 'Sentinel', safeName(p.name));
  const notesDir = path.join(base, 'Memoria'), codeDir = path.join(base, 'Codigo');
  ensureDir(notesDir);
  const map = prev && path.resolve(prev.dir) === dir ? { ...prev.map } : {};
  const report = { dir: base, imported: 0, updated: 0, exported: 0, conflicts: [], orphans: [], code: 0 };
  const byFile = new Map(Object.entries(map).map(([id, e]) => [e.file, id]));

  // 1) Obsidian → Sentinel
  for (const name of fs.readdirSync(notesDir).filter(n => n.toLowerCase().endsWith('.md')).sort()) {
    const full = path.join(notesDir, name);
    let raw; try { raw = fs.readFileSync(full, 'utf8'); } catch { continue; }
    if (raw.length > 130000) continue;
    const { meta, body } = parse(raw);
    const text = body.trim();
    if (!text) continue;
    const id = meta['sentinel-id'] || byFile.get(name);
    const note = id && (engine.state.notes[p.id] || []).find(n => n.id === id);
    if (!id) {
      const n = engine.addNote({ projectId: p.id, text, kind: meta.kind || 'note', agent: 'obsidian' });
      map[n.id] = { file: name, hash: null, rev: 0 }; byFile.set(name, n.id); report.imported++;
      continue;
    }
    if (!note) { report.orphans.push(name); continue; }
    map[id] = { ...(map[id] || {}), file: name };
    if (map[id].hash && sha(raw) === map[id].hash) continue; // no se tocó en Obsidian
    if (text === note.text.trim()) continue;
    if (Number(meta.rev) === note.rev || (!meta.rev && map[id].rev === note.rev)) {
      engine.updateNote({ projectId: p.id, id, text, expectedRev: note.rev, agent: 'obsidian' });
      report.updated++;
    } else report.conflicts.push(name); // cambió en los dos lados: no se pisa nada
  }

  // 2) Sentinel → Obsidian
  const notes = engine.notes({ projectId: p.id });
  const used = new Set(Object.values(map).map(e => e.file.toLowerCase()));
  const names = code ? codeNames(engine.state.index[p.id]?.files || {}) : null;
  for (const n of notes) {
    n._title = title(n.text);
    let file = map[n.id]?.file;
    if (!file) {
      const base0 = safeName(n._title); let i = 2; file = base0 + '.md';
      while (used.has(file.toLowerCase())) file = `${base0} ${i++}.md`;
      used.add(file.toLowerCase());
    }
    n._file = file.replace(/\.md$/i, '');
    if (report.conflicts.includes(file)) continue;
    const raw = render({
      'sentinel-id': n.id, rev: n.rev, kind: n.kind, agent: n.agent, estado: n.status === 'stale' ? 'desactualizada' : 'vigente',
      actualizada: n.updatedAt, archivos: (n.anchors || []).map(a => a.file),
      codigo: names ? (n.anchors || []).filter(a => names.has(a.file)).map(a => `[[Codigo/${names.get(a.file)}|${names.get(a.file)}]]`) : undefined,
      tags: ['sentinel/memoria', `sentinel/${n.kind}`]
    }, n.text);
    if (writeIfChanged(path.join(notesDir, file), raw)) report.exported++;
    map[n.id] = { file, hash: sha(raw), rev: n.rev };
  }

  // 3) Mapa del código + índice
  let codeList = prev?.code || [];
  const idx = engine.state.index[p.id];
  let issues = [];
  if (code && idx) {
    ensureDir(codeDir);
    const r = codeMap(idx, notes, codeDir, prev?.code);
    codeList = r.list; report.code = r.changed; report.codeRemoved = r.removed; issues = r.issues;
  }
  // 4) Canvas (.canvas, JSON Canvas): mismo esquema que las notas, en las dos direcciones.
  const cv = syncCanvases(engine, p, base, prev && path.resolve(prev.dir) === dir ? prev.canvas : null, notes, names, engine.state.index[p.id]?.files || {});
  report.canvas = cv.report;
  const home = [`# ${p.name}`, '', 'Generado por Sentinel Fusion. Las notas de **Memoria** y los **Canvas** se pueden editar aquí; las de **Codigo** se regeneran.', '',
    '## Memoria', ...notes.map(n => `- [[Memoria/${n._file}|${n._title}]]${n.status === 'stale' ? ' (el código cambió)' : ''}`), ''];
  if (cv.files.length) home.push('## Canvas', ...cv.files.map(f => `- [[Canvas/${f}|${f.replace(/\.canvas$/, '')}]]`), '');
  if (issues.length) home.push('## Señales sospechosas', ...issues.slice(0, 40).map(s => `- ${s.kind} \`${s.key}\`: ${s.issue}`), '');
  writeIfChanged(path.join(base, 'Inicio.md'), render({ [GENERATED]: 'true', tags: ['sentinel'] }, home.join('\n')));

  engine.mutate(s => { (s.vault ??= {})[p.id] = { dir, map, code: codeList, canvas: cv.map, syncedAt: new Date().toISOString() }; });
  return report;
}

function syncCanvases(engine, p, base, prevMap, notes, names, files) {
  const ws = require('./workspace');
  const cdir = path.join(base, 'Canvas');
  const prefix = path.relative(path.dirname(path.dirname(base)), base).split(path.sep).join('/') + '/';
  const map = { ...(prevMap || {}) };
  const report = { imported: 0, updated: 0, exported: 0, conflicts: [] };
  const noteFile = new Map(notes.map(n => [String(n._title).toLowerCase(), n._file]));
  const codeByName = new Map(names ? [...names].map(([rel, nm]) => [nm.toLowerCase(), files[rel]?.studio || rel]) : []);
  const codeName = new Map(names ? [...names].map(([rel, nm]) => [files[rel]?.studio || rel, nm]) : []);
  // Rutas de Sentinel ↔ rutas de la bóveda para tarjetas de archivo.
  const toVault = data => ({ ...data, nodes: data.nodes.map(n => {
    if (n.type !== 'file') return n;
    const m = /^Memoria\/(.+)\.md$/.exec(n.file || '');
    if (m) return { ...n, file: `${prefix}Memoria/${noteFile.get(m[1].toLowerCase()) || m[1]}.md` };
    if (codeName.has(n.file)) return { ...n, file: `${prefix}Codigo/${codeName.get(n.file)}.md` };
    return n;
  }) });
  const fromVault = data => ({ ...data, nodes: (data.nodes || []).map(n => {
    if (!n || n.type !== 'file' || typeof n.file !== 'string' || !n.file.startsWith(prefix)) return n;
    const rest = n.file.slice(prefix.length);
    const mm = /^Memoria\/(.+)\.md$/.exec(rest);
    if (mm) { const note = notes.find(x => x._file === mm[1]); return { ...n, file: `Memoria/${note ? note._title : mm[1]}.md` }; }
    const mc = /^Codigo\/(.+)\.md$/.exec(rest);
    if (mc && codeByName.has(mc[1].toLowerCase())) return { ...n, file: codeByName.get(mc[1].toLowerCase()) };
    return n;
  }) });
  ensureDir(cdir);
  const byFile = new Map(Object.entries(map).map(([id, e]) => [e.file, id]));
  const list = () => engine.state.canvases?.[p.id] || [];
  for (const name of fs.readdirSync(cdir).filter(n => n.toLowerCase().endsWith('.canvas')).sort()) {
    let raw; try { raw = fs.readFileSync(path.join(cdir, name), 'utf8'); } catch { continue; }
    if (raw.length > 4_000_000) continue;
    let data; try { data = fromVault(JSON.parse(raw)); } catch { continue; }
    const id = byFile.get(name), c = id && list().find(x => x.id === id);
    if (!id || !c) {
      if (id && !c) continue; // se borró en Sentinel: no se resucita
      const made = ws.saveCanvas(engine, { projectId: p.id, name: name.replace(/\.canvas$/i, ''), data });
      map[made.id] = { file: name, hash: sha(raw), rev: made.rev }; byFile.set(name, made.id); report.imported++;
      continue;
    }
    if (map[id].hash === sha(raw)) continue;
    if (map[id].rev === c.rev) { const r = ws.saveCanvas(engine, { projectId: p.id, id, data, expectedRev: c.rev }); map[id].rev = r.rev; report.updated++; }
    else report.conflicts.push(name);
  }
  const used = new Set(Object.values(map).map(e => e.file.toLowerCase()));
  const out = [];
  for (const c of list()) {
    let file = map[c.id]?.file;
    if (!file) { const b = safeName(c.name); let i = 2; file = b + '.canvas'; while (used.has(file.toLowerCase())) file = `${b} ${i++}.canvas`; used.add(file.toLowerCase()); }
    out.push(file);
    if (report.conflicts.includes(file)) continue;
    const raw = JSON.stringify(toVault(c.data), null, '\t');
    if (writeIfChanged(path.join(cdir, file), raw)) report.exported++;
    map[c.id] = { file, hash: sha(raw), rev: c.rev };
  }
  for (const id of Object.keys(map)) if (!list().some(c => c.id === id)) delete map[id];
  return { map, report, files: out };
}

function status(engine, { projectId } = {}) {
  const p = engine.project(projectId);
  const v = engine.state.vault?.[p.id];
  return v ? { dir: v.dir, syncedAt: v.syncedAt, notes: Object.keys(v.map || {}).length, code: (v.code || []).length } : null;
}

module.exports = { sync, status, parse, render, safeName };
