'use strict';
// Eficiencia para agentes: índice siempre fresco, salidas compactas y presupuesto estricto.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { Sentinel } = require('../app/core');
const { callTool, mcpToolList } = require('../app/agent-tools');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-io-'));
  const project = path.join(dir, 'app');
  const w = (rel, text) => { const f = path.join(project, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  w('src/core.js', 'function total(a){return a+1}\nmodule.exports={total}\n');
  w('src/api.js', "const {total}=require('./core')\n\nfunction handler(){return total(1)}\n");
  w('docs/guide.md', '# Guide\n\nThe handler calls total.\n');
  const engine = new Sentinel(path.join(dir, 'state'));
  const p = engine.addProject({ root: project, name: 'App', type: 'code' });
  return { dir, project, engine, p, w, cleanup() { fs.rmSync(dir, { recursive: true, force: true }); } };
}
const empty = v => (Array.isArray(v) ? v.length === 0 || v.some(empty) : v && typeof v === 'object' ? Object.keys(v).length === 0 || Object.values(v).some(empty) : v === null || v === '' || v === undefined);

test('contexto ve ediciones recientes sin reindexar (antes las omitía como "stale")', t => {
  const f = fixture(); t.after(f.cleanup);
  f.w('src/core.js', 'function total(a){return a+1}\nfunction refundPolicyZeta(){return 0}\nmodule.exports={total}\n');
  const r = f.engine.context({ query: 'refundPolicyZeta' });
  assert.ok(r.results.some(x => x.file === 'src/core.js'), JSON.stringify(r.results.map(x => x.file)));
  assert.equal(r.staleSkipped, 0);
});

test('reindexado sin cambios: vía rápida por mtime, no reescribe el estado', t => {
  const f = fixture(); t.after(f.cleanup);
  const rev = f.engine.state.rev;
  const s = f.engine.scan();
  assert.equal(s.unchanged, true);
  assert.equal(s.changed, 0);
  assert.equal(f.engine.state.rev, rev, 'sin cambios no hay escritura');
  f.w('src/new.js', 'function fresh(){}\n');
  const s2 = f.engine.scan();
  assert.ok(!s2.unchanged && s2.files === 4);
});

test('grafo guardado: carpetas presentes y ninguna arista hacia nodos inexistentes', t => {
  const f = fixture(); t.after(f.cleanup);
  const g = f.engine.graph({ limit: 3000 });
  const ids = new Set(g.nodes.map(n => n.id));
  assert.ok(g.nodes.some(n => n.type === 'folder'));
  assert.ok(g.edges.every(e => ids.has(e.source) && ids.has(e.target)));
});

test('herramientas para agentes: lista pequeña, salidas compactas sin campos vacíos, refresco automático', async t => {
  const f = fixture(); t.after(f.cleanup);
  const listTokens = Math.ceil(JSON.stringify({ tools: mcpToolList() }).length / 4);
  assert.ok(listTokens < 750, `tools/list ~${listTokens} tokens`);
  assert.ok(mcpToolList().length <= 9);
  const ctx = { project: f.p.id, compact: true };
  const imp = callTool(f.engine, 'sentinel_impact', { file: 'src/core.js' }, ctx);
  assert.deepEqual(imp.direct, ['src/api.js']);
  assert.ok(!('guidance' in imp) && !('confidence' in imp), 'los avisos fijos viven en la descripción, no en cada respuesta');
  for (const [name, args] of [['sentinel_status', {}], ['sentinel_find', { query: 'total' }], ['sentinel_impact', { file: 'src/api.js' }], ['sentinel_check', {}]]) {
    const out = callTool(f.engine, name, args, ctx);
    assert.ok(!empty(out) || Object.keys(out).length, `${name}: ${JSON.stringify(out)}`);
    assert.ok(!JSON.stringify(out).includes('[]'), `${name} sin arrays vacíos: ${JSON.stringify(out)}`);
  }
  // Un archivo nuevo aparece en find sin llamar a scan (refresco con antirrebote por proceso).
  f.w('src/late.js', 'function lateArrival(){}\n');
  await new Promise(r => setTimeout(r, 300)); // un agente real tarda segundos entre llamadas
  const found = callTool(f.engine, 'sentinel_find', { query: 'lateArrival' }, ctx);
  assert.ok(found.symbols?.some(s => s.startsWith('src/late.js:')), JSON.stringify(found));
});

test('contexto compacto: respeta el presupuesto y no incluye líneas en blanco', t => {
  const f = fixture(); t.after(f.cleanup);
  for (let i = 0; i < 30; i++) f.w(`src/mod${i}.js`, `// handler total module ${i}\n\n${'function handler' + i + '(){ return total(' + i + ') }\n'.repeat(20)}`);
  const out = callTool(f.engine, 'sentinel_context', { query: 'how does the handler use total', budget: 300 }, { project: f.p.id, compact: true, refresh: true });
  assert.ok(JSON.stringify(out).length / 4 <= 330, `~${Math.ceil(JSON.stringify(out).length / 4)} tokens`);
  assert.ok(out.results.every(r => !/\n\d+:\s*\n/.test(r.snippet)));
});
