#!/usr/bin/env node
'use strict';
// CLI de Sentinel Fusion para personas y agentes (Codex, Claude Code u otros que ejecuten comandos).
// Salida legible por defecto; --json = JSON compacto para agentes (mismo formato que MCP); --full = JSON completo del motor.

const fs = require('node:fs');
const path = require('node:path');
const { Sentinel, VERSION } = require('../app/core');
const { callTool, resolveProject, TOOLS } = require('../app/agent-tools');

const HELP = `Sentinel Fusion ${VERSION} — capa local de verificación y contexto

Uso: sentinel <comando> [argumentos] [--project <id|nombre>] [--root <carpeta>] [--json | --full]

Proyectos
  projects                         Lista proyectos registrados
  add <carpeta> [--name N] [--type code|roblox|work]
  use <id|nombre>                  Selecciona proyecto
  scan                             Reindexa (incremental; las consultas ya refrescan solas)
  status                           Estado: índice, contratos y memoria

Contexto (CostGuard)
  find <símbolo|archivo> [...]     Búsqueda exacta en el índice (varios a la vez)
  refs <identificador>             Todos los usos de un identificador (archivo:línea)
  read <archivo> [símbolo]         Sin símbolo: estructura (símbolos con rango). Con símbolo: solo su definición
       [--start N --end M]         Solo esas líneas
  changes [--since ISO]            Archivos cambiados desde tu última sesión (o desde la fecha)
  path <desde> <hasta> [--full]
  brief "<pregunta>" [--budget 420] [--known id,id]
  task start "<tarea>" [--mode baseline|fusion] | task stop | task list
  conflicts [WalkSpeed Health ...]
  signals [nombre] [--kind attribute|remote|bindable|global|tag] [--issues]
                                   Quién escribe y quién lee atributos, Remotes, _G y tags (Luau)
  links <archivo>                  Conexiones: dependencias, quién lo usa, señales y memoria
  vault [carpeta-obsidian] [--no-code]
                                   Sincroniza memoria con Obsidian (dos sentidos) y genera el mapa del código
  context "<pregunta>" [--budget N] Ruta automática: exacta → léxica acotada

Verificación
  impact <archivo> [--depth N]     Dependientes, contratos y riesgo antes de editar
  contract <archivo> <kind> [patrón] --desc "requisito" [--severity blocker|major|minor]
                                   kinds: contains not_contains regex not_regex unchanged exists
  check                            Ejecuta los contratos (exit 1 si hay fallos)
  proof [--out archivo.json]       Exporta ProofPack 0.2

Memoria (Continuity)
  remember "<texto>" [--kind note|decision|risk|state|evidence] [--agent X] [--files a,b]
  memory                           Lista memoria con estado fresh/stale

Integración
  mcp                              Inicia servidor MCP por stdio (experimental)
  setup claude|codex|agents        Muestra cómo conectar Sentinel (no modifica nada)
  setup claude --write             Crea/actualiza .mcp.json en la carpeta del proyecto (Claude Code)

--json: JSON compacto para agentes · --full: JSON completo · SENTINEL_HOME cambia la carpeta de estado.`;

function parseArgs(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true; else { flags[key] = next; i++; }
    } else pos.push(a);
  }
  return { pos, flags };
}

// short: forma compacta para agentes (--json). Sin indentación: los espacios también cuestan tokens.
function print(out, flags, human, short) {
  if (flags.full || !human) { process.stdout.write(JSON.stringify(out, null, flags.pretty ? 2 : 0) + '\n'); return; }
  if (flags.json) { process.stdout.write(JSON.stringify(short === undefined ? out : short) + '\n'); return; }
  process.stdout.write(human(out) + '\n');
}

const icon = s => ({ passed: '✔', failed: '✖', unknown: '?', stale: '~', fresh: '•' }[s] || '·');

function main(argv = process.argv.slice(2)) {
  const { pos, flags } = parseArgs(argv);
  const cmd = pos.shift();
  if (!cmd || cmd === 'help' || flags.help) { console.log(HELP); return 0; }
  if (cmd === 'version' || flags.version) { console.log(VERSION); return 0; }
  if (cmd === 'mcp') { require('../app/mcp').startStdio({ project: flags.project }); return null; }

  const engine = new Sentinel();
  const ctx = { project: flags.project, root: flags.root, agent: typeof flags.agent === 'string' ? flags.agent : 'cli' };
  const tool = (name, args = {}) => callTool(engine, name, args, ctx);
  const short = (name, out, args = {}) => TOOLS.find(t => t.name === name).compact(out, args);

  switch (cmd) {
    case 'path': {
      const result=engine.trail({projectId:resolveProject(engine,ctx).id,from:pos[0],to:pos[1]});
      console.log(JSON.stringify(flags.full?result:require('../app/atlas').pack(result)));return 0;
    }
    case 'brief': console.log(JSON.stringify(tool('sentinel_context',{query:pos.join(' '),budget:Number(flags.budget)||420,known:String(flags.known||'').split(',')})));return 0;
    case 'task': console.log(JSON.stringify(require('../app/meter').task(engine,resolveProject(engine,ctx),pos[0],pos.slice(1).join(' '),flags.mode)));return 0;
    case 'conflicts': console.log(JSON.stringify(require('../app/brief').conflicts(engine.state.index[resolveProject(engine,ctx).id].files).filter(x=>!pos.length||pos.includes(x.key)).slice(0,12)));return 0;
    case 'signals': {
      const a={signals:true,query:pos.join(' ')||(flags.issues?'*':''),kind:typeof flags.kind==='string'?flags.kind:undefined,issues:!!flags.issues};
      if(!a.query){a.query='*';a.issues=false;}
      const out=tool('sentinel_find',a);
      if(!pos.length&&!flags.issues)out.signals=engine.signals({projectId:resolveProject(engine,ctx).id,kind:a.kind||'',limit:Number(flags.limit)||40});
      console.log(JSON.stringify(flags.full?out:short('sentinel_find',out,a)));return 0;
    }
    case 'links': {
      const p=resolveProject(engine,ctx);
      const r=engine.connections({projectId:p.id,file:require('../app/agent-tools').normFile(p,pos.join(' '))});
      console.log(JSON.stringify(flags.full?r:{file:r.studio||r.file,dependsOn:r.dependsOn.map(x=>x.label),usedBy:r.usedBy.map(x=>x.label),
        signals:r.signals.map(s=>`${s.role} ${s.kind} ${s.key} L${s.lines.join(',')}${s.other.length?' ↔ '+s.other.map(o=>o.label+':'+o.line).join(', '):''}${s.issue?' ⚠ '+s.issue:''}`),notes:r.notes.map(n=>n.title)}));return 0;
    }
    case 'vault': {
      const p=resolveProject(engine,ctx);
      const r=engine.vaultSync({projectId:p.id,dir:pos.join(' ')?require('node:path').resolve(pos.join(' ')):undefined,code:!flags['no-code']});
      print(r,flags,o=>`Bóveda: ${o.dir}\n  importadas ${o.imported} · actualizadas desde Obsidian ${o.updated} · exportadas ${o.exported} · notas de código cambiadas ${o.code}`+(o.conflicts.length?`\n  conflictos (no se pisó nada): ${o.conflicts.join(', ')}`:'')+(o.orphans.length?`\n  sin nota en Sentinel: ${o.orphans.join(', ')}`:''));return 0;
    }
    case 'projects': {
      const l = engine.list();
      print(l, flags, o => o.projects.map(p => `${p.id === o.selected ? '*' : ' '} ${p.id}  ${p.name}  [${p.type}]  ${p.root}`).join('\n') || 'Sin proyectos. Usa: sentinel add <carpeta>');
      return 0;
    }
    case 'add': {
      if (!pos[0]) throw new Error('Indica la carpeta');
      const p = engine.addProject({ root: pos[0], name: flags.name, type: flags.type || 'code' });
      const s = engine.state.index[p.id]?.stats || {};
      print({ project: p, stats: s }, flags, o => `Proyecto ${o.project.name} (${o.project.id}) · ${o.stats.files || 0} archivos indexados`);
      return 0;
    }
    case 'use': {
      const p = resolveProject(engine, { project: pos[0] });
      engine.selectProject(p.id);
      print({ selected: p.id }, flags, () => `Proyecto activo: ${p.name}`);
      return 0;
    }
    case 'scan': { const s = engine.scan({ projectId: resolveProject(engine, ctx).id }); print(s, flags, o => `${o.files} archivos · ${o.changed} cambiaron · ${o.cacheHits} en caché · ${o.secretsSkipped} protegidos · ${o.durationMs} ms`); return 0; }
    case 'status': {
      const s = tool('sentinel_status');
      print(s, flags, o => [
        `${o.project.name} [${o.project.type}]${o.project.demo ? ' (demo)' : ''} · ${o.index.files} archivos · índice ${o.index.updatedAt || 'pendiente'}`,
        `Contratos: ${o.contracts.passed} ✔  ${o.contracts.failed} ✖  ${o.contracts.unknown} ?  ${o.contracts.stale} ~  (total ${o.contracts.total})`,
        `Memoria: ${o.memory.total} (${o.memory.stale} desactualizadas)`,
        ...o.memory.latest.map(n => `  ${icon(n.status)} [${n.kind}/${n.agent}] ${n.text.slice(0, 110)}`)
      ].join('\n'), short('sentinel_status', s));
      return 0;
    }
    case 'find': {
      if (pos.length > 1) { const r = tool('sentinel_find', { queries: pos }); print(r, flags, o => Object.entries(o.batch).map(([q, x]) => `# ${q}\n` + (x.error || [...x.symbols.map(s => `${s.file}:${s.line}  ${s.name}`), ...x.files.map(f => f.file)].join('\n') || '  (sin coincidencias)')).join('\n'), short('sentinel_find', r)); return 0; }
      const r = tool('sentinel_find', { query: pos.join(' ') });
      print(r, flags, o => [...o.symbols.map(s => `${s.file}:${s.line}  ${s.name}`), ...o.files.map(f => `${f.file}  (${f.lines} líneas)`)].join('\n') || 'Sin coincidencias exactas. Prueba: sentinel context "<pregunta>"', short('sentinel_find', r));
      return 0;
    }
    case 'context': {
      const r = tool('sentinel_context', { query: pos.join(' '), budget: Number(flags.budget) || 1200 });
      print(r, flags, o => o.strategy === 'index-exact'
        ? `[${o.strategy}] ${o.reason}\n` + [...o.symbols.map(s => `${s.file}:${s.line}  ${s.name}`), ...o.files.map(f => f.file)].join('\n')
        : `[${o.strategy}] ~${o.estimatedContextTokens} tokens estimados (proxy por caracteres)\n` + o.results.map(x => `── ${x.file} (score ${x.score})\n${x.snippet}`).join('\n'), short('sentinel_context', r, { budget: Number(flags.budget) || 1200 }));
      return 0;
    }
    case 'refs': {
      if (!pos[0]) throw new Error('Indica el identificador');
      const r = tool('sentinel_find', { query: pos[0], refs: true });
      print(r, flags, o => o.kind === 'file' ? Object.entries(o.importedBy).map(([f, by]) => `${f} lo importan: ${by.join(', ') || '(nadie, según el índice)'}`).join('\n') : `${o.total} usos en ${o.files} archivos${o.truncated ? ' (mostrando ' + o.hits.length + ')' : ''}\n` + o.hits.map(h => `${h.file}:${h.line}${h.def ? ' [def]' : ''}  ${h.text}`).join('\n'), short('sentinel_find', r, { refs: true }));
      return 0;
    }
    case 'read': {
      if (!pos[0]) throw new Error('Indica el archivo');
      const a = { file: norm(pos[0]), symbol: pos[1], start: Number(flags.start) || undefined, end: Number(flags.end) || undefined };
      const r = tool('sentinel_read', a);
      print(r, flags, o => (o.text !== undefined
        ? `${o.file}:${o.start}-${o.end} de ${o.total}${o.truncated ? ' (recortado)' : ''}\n${o.text}`
        : [`${o.file} · ${o.lines} líneas`, ...o.symbols.map(s => `  ${s.start}-${s.end}  ${s.name}`), o.imports.length ? 'importa: ' + o.imports.join(', ') : '', o.usedBy.length ? 'usado por: ' + o.usedBy.join(', ') : ''].filter(Boolean).join('\n')), short('sentinel_read', r, a));
      return 0;
    }
    case 'changes': {
      const p = resolveProject(engine, ctx);
      engine.scan({ projectId: p.id });
      const r = engine.changes({ projectId: p.id, since: typeof flags.since === 'string' ? flags.since : undefined, mark: !flags.since, agent: ctx.agent });
      print(r, flags, o => !o.since ? `Primera marca: ${o.total} archivos en el índice. La próxima vez verás qué cambió.`
        : o.exact ? [`${o.total} cambios desde ${o.since}`, ...o.added.map(f => `  + ${f}`), ...o.removed.map(f => `  - ${f}`), ...o.modified.map(m => `  ~ ${m.file}${m.lines ? ` (${m.lines > 0 ? '+' : ''}${m.lines} líneas)` : ''}${m.added.length ? '  nuevos: ' + m.added.join(', ') : ''}${m.removed.length ? '  quitados: ' + m.removed.join(', ') : ''}`)].join('\n')
        : `${o.total} archivos cambiados desde ${o.since}\n` + o.files.map(f => `  ${f.file}  ${f.at}`).join('\n'));
      return 0;
    }
    case 'setup': return setup(pos[0], flags, engine, ctx);
    case 'impact': {
      if (!pos[0]) throw new Error('Indica el archivo');
      const r = tool('sentinel_impact', { file: norm(pos[0]), depth: Number(flags.depth) || 3 });
      print(r, flags, o => [
        `Riesgo: ${o.risk.toUpperCase()}${o.requiresConfirmation ? ' · REQUIERE CONFIRMACIÓN' : ''}`,
        `Depende de: ${o.dependsOn.join(', ') || '—'}`,
        `Afectados: ${o.affected.map(a => `${a.file} (+${a.depth})`).join(', ') || '—'}`,
        ...o.contracts.map(c => `  ${icon(c.status)} [${c.severity}] ${c.description} — ${c.file}`),
        ...o.notes.map(n => `  ${icon(n.status)} memoria: ${n.text}`),
        o.guidance, `(${o.confidence})`
      ].join('\n'), short('sentinel_impact', r));
      return 0;
    }
    case 'contract': {
      const [file, kind, ...rest] = pos;
      if (!file || !kind || !flags.desc) throw new Error('Uso: sentinel contract <archivo> <kind> [patrón] --desc "requisito"');
      const c = tool('sentinel_contract_add', { file: norm(file), kind, pattern: rest.join(' '), description: String(flags.desc), severity: flags.severity });
      print(c, flags, o => `Contrato ${o.id} registrado (sin comprobar → unknown). Ejecuta: sentinel check`, short('sentinel_contract_add', c));
      return 0;
    }
    case 'check': {
      const r = tool('sentinel_check');
      print(r, flags, o => `${o.summary.passed} ✔  ${o.summary.failed} ✖  ${o.summary.unknown} ?  ${o.summary.stale} ~  · ${o.summary.ready ? 'LISTO' : 'NO LISTO'} · ${o.digest}\n` + o.checks.map(c => `  ${icon(c.status)} ${c.id}${c.reason ? ' (' + c.reason + ')' : ''}`).join('\n'), short('sentinel_check', r));
      return r.summary.failed > 0 ? 1 : 0;
    }
    case 'proof': {
      const r = tool('sentinel_check', { full: true });
      if (flags.out) { fs.writeFileSync(path.resolve(String(flags.out)), JSON.stringify(r, null, 2)); console.log(`ProofPack escrito en ${path.resolve(String(flags.out))}`); }
      else print(r, { json: true });
      return 0;
    }
    case 'remember': {
      const files = typeof flags.files === 'string' ? flags.files.split(',').map(s => norm(s.trim())).filter(Boolean) : [];
      const n = tool('sentinel_remember', { text: pos.join(' '), kind: flags.kind, agent: flags.agent || 'cli', files });
      print(n, flags, o => `Memoria ${o.id} guardada (${o.kind}, ${o.anchors.length} anclas)`, short('sentinel_remember', n));
      return 0;
    }
    case 'memory': {
      const r = tool('sentinel_memory');
      print(r, flags, o => o.map(n => `${icon(n.status)} ${n.id} [${n.kind}/${n.agent} r${n.rev}] ${n.text}${n.files.length ? '  ⟶ ' + n.files.join(', ') : ''}`).join('\n') || 'Sin memoria.', short('sentinel_memory', r));
      return 0;
    }
    default:
      throw new Error(`Comando desconocido: ${cmd}. Usa: sentinel help`);
  }
}

// Instrucciones de conexión. Solo escribe con --write y solo .mcp.json del proyecto (nunca configuración global).
function setup(target, flags, engine, ctx) {
  const bin = path.resolve(__dirname, 'sentinel.js').replace(/\\/g, '/');
  const guide = require('../app/agent-tools').AGENT_GUIDE;
  if (target === 'claude') {
    const p = resolveProject(engine, ctx);
    const entry = { command: 'node', args: [bin, 'mcp'] };
    if (flags.write) {
      const file = path.join(p.root, '.mcp.json');
      let cfg = {};
      if (fs.existsSync(file)) { try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('.mcp.json existente no es JSON válido; no se modificó'); } }
      cfg.mcpServers = { ...(cfg.mcpServers || {}), sentinel: entry };
      fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
      console.log(`Escrito ${file} (servidor "sentinel"). Claude Code lo pedirá aprobar al abrir el proyecto.`);
    } else {
      console.log(['Claude Code — elige una opción:', '', `  claude mcp add sentinel -- node "${bin}" mcp`, '', 'o bien, en la carpeta del proyecto:', '', '  sentinel setup claude --write   (crea/actualiza .mcp.json)', '', 'Contenido de .mcp.json:', JSON.stringify({ mcpServers: { sentinel: entry } }, null, 2)].join('\n'));
    }
    return 0;
  }
  if (target === 'codex') {
    console.log(['Codex — añade esto a ~/.codex/config.toml (Sentinel no lo modifica por ti):', '', '[mcp_servers.sentinel]', 'command = "node"', `args = ["${bin}", "mcp"]`, '', 'Sin MCP, Codex puede usar la CLI directamente: sentinel status --json, sentinel find X --json, sentinel read archivo símbolo --json.'].join('\n'));
    return 0;
  }
  if (target === 'agents') {
    console.log(['Bloque para AGENTS.md / CLAUDE.md:', '', '## Sentinel', guide.split('\n').map(l => '- ' + l).join('\n'), '- Sin MCP: `sentinel <comando> --json` (mismo formato compacto).'].join('\n'));
    return 0;
  }
  throw new Error('Uso: sentinel setup claude|codex|agents [--write]');
}

function norm(p) { return String(p).replace(/\\/g, '/').replace(/^\.\//, ''); }

if (require.main === module) {
  try { const code = main(); if (code !== null) process.exitCode = code; }
  catch (e) { process.stderr.write(`sentinel: ${e.message}\n`); process.exitCode = e.code === 'CONFLICT' ? 3 : 2; }
}
module.exports = { main, parseArgs };
