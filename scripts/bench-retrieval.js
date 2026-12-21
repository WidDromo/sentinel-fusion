#!/usr/bin/env node
'use strict';
// Benchmark reproducible de RECUPERACIÓN (no de agente completo).
// Mide, para un conjunto fijo de tareas con archivo correcto conocido:
//   - acierto@5 (el archivo correcto aparece entre los 5 primeros resultados),
//   - caracteres devueltos al agente (proxy de tokens de entrada: ~4 caracteres/token),
//   - caracteres por tarea acertada (proxy de "costo por tarea correcta"),
//   - latencia.
// Estrategias: A lectura completa, B grep ingenuo (leer archivos que contienen algún término),
// C Sentinel route, D Graphify query (si está instalado). Serena no se ejecuta aquí (requiere LSP + MCP).
//
// LIMITACIONES: las consultas las escribió el mismo equipo que desarrolla Sentinel (sesgo posible);
// el acierto de archivo no es éxito de tarea; los caracteres no son tokens facturados.
// Uso: node scripts/bench-retrieval.js [--repo <carpeta>] [--out bench/results.json] [--no-graphify]

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Sentinel, tokenize } = require('../app/core');

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };
const REPO = path.resolve(flag('repo', path.join(__dirname, '..')));
const OUT = flag('out', null);
const USE_GRAPHIFY = !flag('no-graphify', false);

// Tareas fijadas ANTES de ejecutar el benchmark (v1, 2026-12-20). No editar para mejorar resultados;
// añadir una versión nueva del conjunto si se cambian.
const TASKS = [
  { q: 'where is the system tray menu built', gt: 'desktop/main.js' },
  { q: 'how is the proofpack digest computed', gt: 'app/core.js' },
  { q: 'secret redaction patterns for api keys', gt: 'app/security.js' },
  { q: 'mcp tools/list handler', gt: 'app/mcp.js' },
  { q: 'graph canvas wheel zoom', gt: 'ui/app.js' },
  { q: 'plant grow time stage', gt: 'examples/tiny-garden/src/server/Plants.luau' },
  { q: 'sell plant shop prices', gt: 'examples/tiny-garden/src/server/Shop.luau' },
  { q: 'host header check against dns rebinding', gt: 'app/server.js' },
  { q: 'build offline preview html', gt: 'scripts/build-preview.js' },
  { q: 'parse command line flags', gt: 'bin/sentinel.js' },
  { q: 'water bonus watering', gt: 'examples/tiny-garden/src/server/Watering.luau' },
  { q: 'electron preload bridge pick folder', gt: 'desktop/preload.js' },
  { q: 'resolve project from working directory', gt: 'app/agent-tools.js' },
  { q: 'lock file for concurrent state writes', gt: 'app/core.js' },
  { q: 'recipe search max minutes', gt: 'examples/recipe-site/src/search.js' }
];
// Conjunto v2 "held-out": escrito DESPUÉS de ver v1 y ANTES de ejecutar el motor con IDF,
// para detectar sobreajuste de mejoras de ranking a las consultas de v1.
const TASKS_V2 = [
  { q: 'optimistic concurrency conflict when editing a memory note', gt: 'app/core.js' },
  { q: 'single instance lock second window', gt: 'desktop/main.js' },
  { q: 'stdio json-rpc parse error response', gt: 'app/mcp.js' },
  { q: 'private key detection in file content', gt: 'app/security.js' },
  { q: 'content type json required on api post', gt: 'app/server.js' },
  { q: 'toast notification message timeout', gt: 'ui/app.js' },
  { q: 'coins label inventory', gt: 'examples/tiny-garden/src/ui/Inventory.luau' },
  { q: 'sales summary report', gt: 'examples/office-demo/reports/sales-summary.md' },
  { q: 'office process approval config', gt: 'examples/office-demo/config/process.json' },
  { q: 'exit code when a contract check fails', gt: 'bin/sentinel.js' }
];
const SET = flag('set', 'all');
const SELECTED = SET === 'v1' ? TASKS.map(t => ({ ...t, set: 'v1' })) : SET === 'v2' ? TASKS_V2.map(t => ({ ...t, set: 'v2' })) : [...TASKS.map(t => ({ ...t, set: 'v1' })), ...TASKS_V2.map(t => ({ ...t, set: 'v2' }))];

// En Windows `graphify` es un .cmd: se invoca vía cmd.exe con una sola línea (consultas sin comillas internas).
function runGraphify(argList) {
  if (process.platform === 'win32') return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'graphify ' + argList.map(a => /\s/.test(a) ? `"${a.replace(/"/g, '')}"` : a).join(' ')], { cwd: REPO, encoding: 'utf8', windowsVerbatimArguments: true });
  return spawnSync('graphify', argList, { cwd: REPO, encoding: 'utf8' });
}

function graphifyAvailable() {
  const r = runGraphify(['--help']);
  return /Usage: graphify/.test(r.stdout || '');
}

function topFilesFromGraphify(text) {
  const files = [];
  for (const m of text.matchAll(/src=([^\s\]]+)/g)) { const f = m[1].replace(/\\/g, '/'); if (f && !files.includes(f)) files.push(f); }
  return files;
}

function main() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-bench-'));
  const engine = new Sentinel(home);
  const p = engine.addProject({ root: REPO, name: 'bench' });
  const idx = engine.state.index[p.id];
  const files = Object.entries(idx.files);
  const totalChars = files.reduce((a, [, f]) => a + f.bytes, 0);
  const contents = new Map(files.map(([rel]) => [rel, fs.readFileSync(path.join(REPO, rel), 'utf8')]));
  const hasGraphify = USE_GRAPHIFY && graphifyAvailable() && fs.existsSync(path.join(REPO, 'graphify-out', 'graph.json'));

  const rows = [];
  for (const task of SELECTED) {
    const row = { set: task.set, q: task.q, gt: task.gt, exists: contents.has(task.gt) };
    // A — lectura completa del corpus indexado.
    row.full = { hit: row.exists, chars: totalChars, ms: 0 };
    // B — grep ingenuo: el agente lee completos los archivos que contienen cualquier término.
    let t0 = Date.now();
    const terms = tokenize(task.q).filter(t => t.length > 2);
    const scored = [];
    for (const [rel, text] of contents) { const low = text.toLowerCase(); const n = terms.filter(t => low.includes(t) || rel.toLowerCase().includes(t)).length; if (n) scored.push({ rel, n, size: text.length }); }
    scored.sort((a, b) => b.n - a.n || a.size - b.size);
    const grepTop = scored.slice(0, 5);
    row.grep = { hit: grepTop.some(s => s.rel === task.gt), chars: grepTop.reduce((a, s) => a + s.size, 0), ms: Date.now() - t0, matchedFiles: scored.length };
    // C — Sentinel route (exacta → léxica acotada, presupuesto 1200 tokens).
    t0 = Date.now();
    const r = engine.route({ projectId: p.id, query: task.q, budget: 1200 });
    const sFiles = r.strategy === 'index-exact' ? [...r.symbols.map(s => s.file), ...r.files.map(f => f.file)] : r.results.map(x => x.file);
    row.sentinel = { hit: [...new Set(sFiles)].slice(0, 5).includes(task.gt), chars: JSON.stringify(r.strategy === 'index-exact' ? { symbols: r.symbols, files: r.files } : r.results).length, ms: Date.now() - t0, strategy: r.strategy, includesCode: r.strategy !== 'index-exact' };
    // D — Graphify query (presupuesto 1200). Devuelve ubicaciones/relaciones, no código.
    if (hasGraphify) {
      t0 = Date.now();
      const g = runGraphify(['query', task.q, '--budget', '1200']);
      const out = (g.stdout || '');
      row.graphify = { hit: topFilesFromGraphify(out).slice(0, 5).includes(task.gt), chars: out.length, ms: Date.now() - t0, includesCode: false };
    }
    rows.push(row);
  }

  const strategies = ['full', 'grep', 'sentinel', ...(hasGraphify ? ['graphify'] : [])];
  const summarize = subset => {
    const out = {};
    for (const s of strategies) {
      const hits = subset.filter(r => r[s].hit).length;
      const chars = subset.reduce((a, r) => a + r[s].chars, 0);
      out[s] = { hitAt5: `${hits}/${subset.length}`, hitRate: +(hits / subset.length).toFixed(3), meanChars: Math.round(chars / subset.length), approxTokensPerTask: Math.round(chars / subset.length / 4), charsPerCorrect: hits ? Math.round(chars / hits) : null, meanMs: Math.round(subset.reduce((a, r) => a + r[s].ms, 0) / subset.length) };
    }
    return out;
  };
  const summary = { all: summarize(rows) };
  for (const set of [...new Set(rows.map(r => r.set))]) summary[set] = summarize(rows.filter(r => r.set === set));
  const report = {
    benchmark: 'sentinel-retrieval-v1',
    date: new Date().toISOString(),
    environment: { os: `${process.platform} ${os.release()}`, node: process.version, cpu: os.cpus()[0]?.model, graphify: hasGraphify },
    corpus: { files: files.length, chars: totalChars, repo: path.basename(REPO) },
    notes: [
      'Retrieval-only proxy. Not agent task success, not billed tokens.',
      'Graphify returns locations/relations without code; Sentinel lexical mode returns code snippets. Compare chars with that in mind.',
      'Serena not executed (requires language server + MCP client). TokenEconomizer not executed (requires paid API runs).',
      'Tasks written by the Sentinel authors: possible bias.'
    ],
    summary, rows
  };
  fs.rmSync(home, { recursive: true, force: true });
  if (OUT) { fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true }); fs.writeFileSync(path.resolve(OUT), JSON.stringify(report, null, 2)); }
  console.log(JSON.stringify({ corpus: report.corpus, summary }, null, 2));
}

main();
