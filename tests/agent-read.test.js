'use strict';
// Lectura selectiva, referencias, cambios por agente, rutas flexibles y registro de actividad.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { Sentinel, symbolsFor } = require('../app/core');
const { callTool, AGENT_GUIDE } = require('../app/agent-tools');
const { createMcpHandler } = require('../app/mcp');

const CLASS_SRC = [
  "const { helper } = require('./util')",
  '',
  'class Store {',
  '  constructor (opts) {',
  '    this.opts = opts',
  '  }',
  '',
  '  async load (key) {',
  "    const s = '}'",
  '    if (key) {',
  '      return helper(key)',
  '    }',
  '    return null',
  '  }',
  '',
  '  #flush () {',
  '    return helper(1)',
  '  }',
  '}',
  'module.exports = Store',
  ''
].join('\n');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-read-'));
  const project = path.join(dir, 'app');
  const w = (rel, text) => { const f = path.join(project, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  w('src/store.js', CLASS_SRC);
  w('src/util.js', 'function helper(x){ return x }\nmodule.exports = { helper }\n');
  w('tools/worker.py', 'def run(job):\n    if job:\n        return 1\n    return 0\n\ndef other():\n    pass\n');
  w('game/Hud.luau', 'local Hud = {}\nfunction Hud.Draw(x)\n  if x then\n    return 1\n  end\n  return 0\nend\nreturn Hud\n');
  const engine = new Sentinel(path.join(dir, 'state'));
  const p = engine.addProject({ root: project, name: 'App', type: 'code' });
  const ctx = { project: p.id, compact: true };
  return { dir, project, engine, p, w, ctx, cleanup() { fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('extractor: métodos de clase JS (incluidos privados), sin palabras clave', () => {
  const names = symbolsFor('a.js', CLASS_SRC).map(s => s.name);
  for (const n of ['Store', 'load', '#flush']) assert.ok(names.includes(n), names.join(','));
  assert.ok(!names.includes('if'));
});

test('read: estructura sin leer el archivo; símbolo con cuerpo exacto (llaves, sangría y end)', t => {
  const f = fixture(); t.after(f.cleanup);
  const ol = callTool(f.engine, 'sentinel_read', { file: 'src/store.js' }, f.ctx);
  assert.ok(ol.symbols.some(s => /^\d+-\d+ load$/.test(s)), JSON.stringify(ol));
  assert.deepEqual(ol.imports, ['src/util.js']);
  const body = callTool(f.engine, 'sentinel_read', { file: 'src/store.js', symbol: 'load' }, f.ctx);
  assert.equal(body.lines, '8-14/21', 'la llave dentro de la cadena no corta el bloque');
  assert.match(body.text, /^8: {3}async load/);
  assert.equal(callTool(f.engine, 'sentinel_read', { file: 'tools/worker.py', symbol: 'run' }, f.ctx).lines, '1-4/8');
  assert.equal(callTool(f.engine, 'sentinel_read', { file: 'game/Hud.luau', symbol: 'Draw' }, f.ctx).lines, '2-7/9');
  assert.equal(callTool(f.engine, 'sentinel_read', { file: 'src/store.js', start: 3, end: 4 }, f.ctx).text, '3: class Store {\n4:   constructor (opts) {');
});

test('rutas flexibles: absolutas, con barra invertida y ./; sugerencia ante errores de tecleo', t => {
  const f = fixture(); t.after(f.cleanup);
  for (const file of [path.join(f.project, 'src', 'util.js'), 'src\\util.js', './src/util.js']) {
    assert.ok(callTool(f.engine, 'sentinel_read', { file }, f.ctx).symbols.length, file);
  }
  assert.throws(() => callTool(f.engine, 'sentinel_read', { file: 'src/utli.js' }, f.ctx), /Quisiste decir: src\/util\.js/);
  assert.throws(() => callTool(f.engine, 'sentinel_read', { file: '../fuera.js' }, f.ctx), /no indexado/i);
});

test('find: varias consultas en una llamada y referencias con definición marcada', t => {
  const f = fixture(); t.after(f.cleanup);
  const many = callTool(f.engine, 'sentinel_find', { queries: ['helper', 'Store', 'nada'] }, f.ctx);
  assert.deepEqual(Object.keys(many), ['helper', 'Store', 'nada']);
  assert.ok(many.helper.symbols.includes('src/util.js:1 helper'));
  const refs = callTool(f.engine, 'sentinel_find', { query: 'helper', refs: true }, f.ctx);
  assert.equal(refs.files, 2);
  assert.ok(refs.hits.some(h => h.startsWith('src/util.js:1 [def]')));
  assert.ok(refs.hits.some(h => h.startsWith('src/store.js:11 ')));
});

test('status: "cambiado desde tu última sesión" por agente', async t => {
  const f = fixture(); t.after(f.cleanup);
  const first = callTool(f.engine, 'sentinel_status', {}, { ...f.ctx, agent: 'claude' });
  assert.equal(first.changed, undefined, 'primera sesión: solo marca');
  await new Promise(r => setTimeout(r, 300));
  f.w('src/util.js', 'function helper(x){ return x + 1 }\nmodule.exports = { helper }\n');
  const second = callTool(f.engine, 'sentinel_status', {}, { ...f.ctx, agent: 'claude' });
  assert.deepEqual(second.changed.modified, ['src/util.js'], 'mismo número de líneas y símbolos: solo el nombre');
  // Archivo tocado sin cambiar contenido: no aparece. Símbolo nuevo y archivo nuevo: sí, con detalle.
  await new Promise(r => setTimeout(r, 300));
  fs.utimesSync(path.join(f.project, 'src', 'store.js'), new Date(), new Date());
  f.w('src/util.js', 'function helper(x){ return x + 1 }\nfunction extra(){ return 2 }\nmodule.exports = { helper, extra }\n');
  f.w('src/new.js', 'function fresh(){}\n');
  const third = callTool(f.engine, 'sentinel_status', {}, { ...f.ctx, agent: 'claude' });
  assert.deepEqual(third.changed.added, ['src/new.js']);
  assert.deepEqual(third.changed.modified, ['src/util.js +1 lines +extra']);
  assert.equal(third.changed.total, 2);
  const codex = callTool(f.engine, 'sentinel_status', {}, { ...f.ctx, agent: 'codex' });
  assert.equal(codex.changed, undefined, 'cada agente tiene su propia marca');
});

test('MCP: instrucciones al conectar, nombre del cliente como agente y actividad local registrada', t => {
  const f = fixture(); t.after(f.cleanup);
  const h = createMcpHandler({ engine: f.engine, cwd: f.project });
  const init = h({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code' } } });
  assert.equal(init.result.instructions, AGENT_GUIDE);
  h({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'sentinel_find', arguments: { query: 'helper' } } });
  h({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'sentinel_read', arguments: { file: 'nope.js' } } });
  const act = f.engine.agentActivity();
  assert.equal(act.calls.length, 2);
  assert.equal(act.calls[1].agent, 'claude-code');
  assert.ok(act.calls[1].tokens > 0 && !act.calls[1].error);
  assert.ok(act.calls[0].error, 'los errores también se registran');
  assert.ok(!JSON.stringify(act).includes('helper'), 'no se guardan argumentos ni contenido');
});

test('feedback de agente real: refs con nombre de archivo devuelve quién lo importa; impact separa directos e indirectos', t => {
  const f = fixture(); t.after(f.cleanup);
  f.w('src/app.js', "const Store = require('./store')\nmodule.exports = Store\n");
  f.engine.scan();
  const r = callTool(f.engine, 'sentinel_find', { query: 'util.js', refs: true }, f.ctx);
  assert.deepEqual(r, { importedBy: { 'src/util.js': ['src/store.js'] } }, 'no debe buscar el identificador "js"');
  const imp = callTool(f.engine, 'sentinel_impact', { file: 'src/util.js' }, f.ctx);
  assert.deepEqual(imp.direct, ['src/store.js']);
  assert.deepEqual(imp.indirect, { 'src/app.js': 2 });
});
test('find: código inline de una definición única, nombres parciales, uso en cuerpos y sin variables locales como funciones', () => {
  const { engine, p, dir } = fixture();
  try {
    engine.scan({ projectId: p.id });
    const ctx = { project: p.id, compact: true };
    const one = callTool(engine, 'sentinel_find', { query: 'helper' }, ctx);
    assert.match(one.code, /^1: function helper\(x\)/);
    const part = callTool(engine, 'sentinel_find', { query: 'flus' }, ctx);
    assert.deepEqual(part.symbols, ['src/store.js:16 #flush ~']);
    const body = callTool(engine, 'sentinel_find', { query: 'opts' }, ctx);
    assert.ok(body.symbols.some(s => s.startsWith('src/store.js:4 constructor uses@5')), JSON.stringify(body));
    // `const s = '}'` y `const x = (expr)` no son funciones.
    assert.ok(!symbolsFor('a.js', "const n = (list || []).find(x => x)\nconst f = (a) => a\n").some(s => s.name === 'n'));
    assert.ok(symbolsFor('a.js', 'const f = (a) => a\n').some(s => s.name === 'f'));
    // Archivos grandes: ya no se cortan en 70 símbolos.
    const big = Array.from({ length: 120 }, (_, i) => `function f${i}() {}`).join('\n');
    assert.equal(symbolsFor('big.js', big).length, 120);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});