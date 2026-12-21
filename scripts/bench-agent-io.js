'use strict';
// Mide el coste en tokens (aprox. caracteres/4) de lo que Sentinel devuelve a un agente por MCP:
// la lista de herramientas (se paga en cada sesión) y la respuesta de cada herramienta en tareas típicas.
// Uso: node scripts/bench-agent-io.js --root <carpeta-indexada> [--out bench/agent-io.json]
// No hace llamadas de red. La estimación chars/4 es una aproximación, no el recuento facturado.
const fs = require('node:fs');
const path = require('node:path');
const { Sentinel } = require('../app/core');
const { createMcpHandler } = require('../app/mcp');

const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const root = path.resolve(flag('root') || path.join(__dirname, '..'));
const engine = new Sentinel();
const tok = s => Math.ceil(String(s).length / 4);

const handle = createMcpHandler({ engine, cwd: root });
const call = (method, params) => handle({ jsonrpc: '2.0', id: 1, method, params });
const text = r => r.result?.content?.[0]?.text ?? JSON.stringify(r.error || r.result);

async function main() {
  const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bench', version: '0' } });
  const list = await call('tools/list', {});
  const rows = [{ case: 'tools/list (por sesión)', tokens: tok(JSON.stringify(list.result)) }, { case: 'instrucciones MCP (por sesión)', tokens: tok(init.result.instructions || '') }];
  const files = Object.keys(engine.state.index[engine.state.projects.find(p => root === p.root || root.startsWith(p.root + path.sep))?.id]?.files || {});
  const someFile = files.find(f => /\.(js|ts|py|luau)$/.test(f)) || files[0];
  const cases = [
    ['sentinel_status', {}],
    ['sentinel_find', { query: path.basename(someFile || 'index') }],
    ['sentinel_context', { query: 'how are commands loaded and executed' }],
    ['sentinel_context', { query: 'how are commands loaded and executed', budget: 600 }],
    ['sentinel_impact', { file: someFile }],
    ['sentinel_memory', {}],
    ['sentinel_check', {}]
  ];
  for (const [name, a] of cases) {
    const r = await call('tools/call', { name, arguments: a });
    rows.push({ case: `${name} ${JSON.stringify(a)}`.slice(0, 80), tokens: tok(text(r)), error: r.result?.isError || undefined });
  }
  const total = rows.reduce((s, r) => s + r.tokens, 0);
  for (const r of rows) console.log(String(r.tokens).padStart(7), ' ', r.case, r.error ? '(error)' : '');
  console.log(String(total).padStart(7), '  TOTAL (sesión típica: lista + 7 llamadas)');
  // Tarea "localizar y leer una función": sin Sentinel el agente abre el archivo entero;
  // con Sentinel hace find (nombre) + read (solo el símbolo). 12 métodos deterministas de archivos de 150+ líneas.
  const p = engine.state.projects.find(x => root === x.root || root.startsWith(x.root + path.sep));
  const idx = engine.state.index[p.id].files;
  const picks = Object.entries(idx).filter(([f, v]) => v.lines >= 150 && /\.(js|ts|py|luau|lua)$/.test(f)).sort((a, b) => a[0].localeCompare(b[0]))
    .flatMap(([f, v]) => v.symbols.filter(s => /^[a-z#_]/.test(s.name)).slice(1, 2).map(s => ({ file: f, name: s.name })))
    .filter((_, i, arr) => i % Math.max(1, Math.floor(arr.length / 12)) === 0).slice(0, 12);
  const reads = [];
  for (const s of picks) {
    const whole = fs.readFileSync(path.join(p.root, s.file), 'utf8');
    const f = await call('tools/call', { name: 'sentinel_find', arguments: { query: s.name } });
    const r = await call('tools/call', { name: 'sentinel_read', arguments: { file: s.file, symbol: s.name } });
    reads.push({ symbol: `${s.file}#${s.name}`, wholeFile: tok(whole), sentinel: tok(text(f)) + tok(text(r)), error: r.result?.isError || undefined });
  }
  const sum = k => reads.reduce((a, r) => a + r[k], 0);
  const readSummary = { tasks: reads.length, wholeFileTokens: sum('wholeFile'), sentinelTokens: sum('sentinel'), reductionPct: reads.length ? Math.round((1 - sum('sentinel') / sum('wholeFile')) * 100) : 0, errors: reads.filter(r => r.error).length };
  console.log(`\nLocalizar y leer una función (${readSummary.tasks} tareas): archivo entero ${readSummary.wholeFileTokens} → find+read ${readSummary.sentinelTokens} tokens (−${readSummary.reductionPct} %), errores ${readSummary.errors}`);
  const out = flag('out');
  if (out) fs.writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), root: path.basename(root), method: 'chars/4', rows, total, readTask: { ...readSummary, reads } }, null, 2));
}
main().catch(e => { console.error(e); process.exit(2); });
