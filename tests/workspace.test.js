'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
const { Sentinel } = require('../app/core');
const { createServer } = require('../app/server');
const ws = require('../app/workspace');
const vault = require('../app/vault');

function engineWithProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-ws-'));
  const project = path.join(dir, 'proy'); fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'a.js'), 'export function hola() { return 1; }\n');
  const engine = new Sentinel(path.join(dir, 'state'));
  const p = engine.addProject({ root: project, name: 'Proy', type: 'code' });
  return { dir, engine, p, cleanup() { fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('canvas: valida JSON Canvas, descarta lo inválido y no pisa cambios ajenos', t => {
  const f = engineWithProject(); t.after(f.cleanup);
  const clean = ws.cleanCanvas({ nodes: [
    { id: 'a', type: 'text', text: 'Hola', x: 0, y: 0, width: 200, height: 100, color: '4' },
    { id: 'b', type: 'link', url: 'javascript:alert(1)', x: 0, y: 0 },
    { id: 'c', type: 'file', file: 'src/a.js', x: 300, y: 0, color: 'red;}' },
    { id: 'a', type: 'text', text: 'duplicado' },
    { type: 'raro' }
  ], edges: [{ id: 'e1', fromNode: 'a', toNode: 'c', toEnd: 'arrow', fromSide: 'right' }, { id: 'e2', fromNode: 'a', toNode: 'b' }] });
  assert.deepEqual(clean.nodes.map(n => n.id), ['a', 'c']);
  assert.equal(clean.nodes[0].color, '4');
  assert.equal(clean.nodes[1].color, undefined, 'color no válido descartado');
  assert.deepEqual(clean.edges.map(e => e.id), ['e1'], 'arista a nodo inexistente descartada');
  assert.throws(() => ws.cleanCanvas([]), /no válido/);

  const c = f.engine.execute('saveCanvas', { name: 'Ideas', data: clean });
  assert.equal(c.rev, 1);
  assert.equal(f.engine.execute('canvases').length, 1);
  const c2 = f.engine.execute('saveCanvas', { id: c.id, data: { nodes: [], edges: [] }, expectedRev: 1 });
  assert.equal(c2.rev, 2);
  assert.throws(() => f.engine.execute('saveCanvas', { id: c.id, data: { nodes: [], edges: [] }, expectedRev: 1 }), e => e.code === 'CONFLICT');
  f.engine.execute('deleteCanvas', { id: c.id });
  assert.equal(f.engine.execute('canvases').length, 0);
});

test('notas largas: hasta 120.000 caracteres', t => {
  const f = engineWithProject(); t.after(f.cleanup);
  const n = f.engine.addNote({ text: '# Larga\n' + 'x'.repeat(100000) });
  assert.ok(n.text.length > 100000);
  assert.throws(() => f.engine.addNote({ text: 'y'.repeat(130000) }));
});

test('adjuntos: solo imágenes reales, nombre por hash, ruta segura', t => {
  const f = engineWithProject(); t.after(f.cleanup);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fe0def46b80000000049454e44ae426082', 'hex');
  const r = f.engine.execute('saveAttachment', { data: 'data:image/png;base64,' + png.toString('base64') });
  assert.match(r.name, /^[0-9a-f]{16}\.png$/);
  assert.ok(ws.attachmentPath(f.engine, f.p.id, r.name));
  assert.equal(ws.attachmentPath(f.engine, f.p.id, '../state.json'), null);
  assert.throws(() => f.engine.execute('saveAttachment', { data: 'data:image/png;base64,' + Buffer.from('no es png').toString('base64') }), /no coincide/);
  assert.throws(() => f.engine.execute('saveAttachment', { data: 'data:text/html;base64,PHNjcmlwdD4=' }), /Solo se aceptan/);
});

test('plugins: instalar ejemplo, activar, servir solo si está activo, quitar', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-plug-'));
  const app = createServer({ home }); const port = await app.start();
  t.after(() => { app.server.close(); fs.rmSync(home, { recursive: true, force: true }); });
  const call = async (action, args = {}) => (await fetch(`http://127.0.0.1:${port}/api`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, args }) })).json();
  const list = await call('plugins');
  assert.ok(list.data.samples.some(s => s.id === 'open-tasks'));
  assert.equal((await call('installPlugin', { sample: 'open-tasks' })).ok, true);
  assert.equal((await fetch(`http://127.0.0.1:${port}/plugins/open-tasks/main.js`)).status, 404, 'desactivado: no se sirve');
  assert.equal((await call('setPlugin', { id: 'open-tasks', enabled: true })).ok, true);
  const js = await fetch(`http://127.0.0.1:${port}/plugins/open-tasks/main.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(await js.text(), /registerPlugin/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/plugins/open-tasks/manifest.json`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${port}/plugins/..%2F..%2Fstate/main.js`)).status, 404);
  assert.equal((await call('installPlugin', { from: 'relativa/x' })).ok, false);
  assert.equal((await call('installPlugin', { sample: '../../app' })).ok, false);
  assert.equal((await call('removePlugin', { id: 'open-tasks' })).ok, true);
  assert.equal((await call('plugins')).data.plugins.length, 0);
});

test('móvil: emparejar con código de un solo uso; acciones limitadas desde la red', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-lan-'));
  const app = createServer({ home }); const port = await app.start();
  t.after(() => { app.lan.stop(); app.server.close(); fs.rmSync(home, { recursive: true, force: true }); });
  const local = async (action, args = {}) => (await fetch(`http://127.0.0.1:${port}/api`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, args }) })).json();
  const s = (await local('lanStart', { port: 0 })).data;
  assert.equal(s.running, true); assert.match(s.code, /^\d{6}$/);
  const lan = `http://127.0.0.1:${s.port}`; // el servidor de red escucha en todas las interfaces
  const home1 = await fetch(lan + '/');
  assert.match(await home1.text(), /Connect to Sentinel/, 'sin emparejar: página de código');
  assert.match(await (await fetch(lan + '/', { headers: { 'Accept-Language': 'es-CL,es;q=0.9' } })).text(), /Conectar con Sentinel/, 'en español si el teléfono está en español');
  assert.equal((await fetch(lan + '/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"notes"}' })).status, 401);
  const bad = await fetch(lan + '/pair', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'code=' + (s.code === '000000' ? '111111' : '000000') });
  assert.equal(bad.status, 403);
  const ok = await fetch(lan + '/pair', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'code=' + s.code });
  assert.equal(ok.status, 303);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.match(ok.headers.get('set-cookie'), /HttpOnly/);
  const again = await fetch(lan + '/pair', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'code=' + s.code });
  assert.equal(again.status, 403, 'el código ya se usó');
  const remote = async (action, args = {}) => (await fetch(lan + '/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ action, args }) })).json();
  assert.equal((await remote('notes')).ok, true);
  const n = await remote('addNote', { text: '# Desde el móvil' });
  assert.equal(n.ok, true);
  for (const a of ['addProject', 'updateSettings', 'installPlugin', 'setPlugin', 'vaultSync', 'lanStop', 'removeProject'])
    assert.equal((await remote(a, {})).ok, false, a + ' no debe estar permitido desde la red');
  assert.equal((await fetch(lan + '/', { headers: { Cookie: cookie } })).status, 200);
  assert.match(await (await fetch(lan + '/', { headers: { Cookie: cookie } })).text(), /id="view-write"/);
  // Cinco fallos seguidos bloquean un minuto.
  for (let i = 0; i < 5; i++) await fetch(lan + '/pair', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'code=999999' });
  const cur = (await local('lanStatus')).data.code;
  assert.equal((await fetch(lan + '/pair', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'code=' + cur })).status, 429);
  assert.equal((await local('lanStop')).data.running, false);
});

test('bóveda: los canvases van y vuelven como .canvas', t => {
  const f = engineWithProject(); t.after(f.cleanup);
  const vaultDir = path.join(f.dir, 'Boveda'); fs.mkdirSync(vaultDir);
  f.engine.addNote({ text: '# Plan\n\nalgo' });
  const c = f.engine.execute('saveCanvas', { name: 'Mapa', data: { nodes: [{ id: 'n1', type: 'file', file: 'Memoria/Plan.md', x: 0, y: 0, width: 200, height: 100 }], edges: [] } });
  const r1 = vault.sync(f.engine, { dir: vaultDir });
  assert.equal(r1.canvas.exported, 1);
  const file = path.join(vaultDir, 'Sentinel', 'Proy', 'Canvas', 'Mapa.canvas');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.nodes[0].file, 'Sentinel/Proy/Memoria/Plan.md', 'ruta de la bóveda para Obsidian');
  data.nodes.push({ id: 'n2', type: 'text', text: 'añadido en Obsidian', x: 300, y: 0, width: 200, height: 80 });
  fs.writeFileSync(file, JSON.stringify(data));
  fs.writeFileSync(path.join(vaultDir, 'Sentinel', 'Proy', 'Canvas', 'Nuevo.canvas'), JSON.stringify({ nodes: [{ id: 'x', type: 'text', text: 'hola', x: 0, y: 0, width: 100, height: 50 }], edges: [] }));
  const r2 = vault.sync(f.engine, { dir: vaultDir });
  assert.equal(r2.canvas.updated, 1); assert.equal(r2.canvas.imported, 1);
  const back = f.engine.execute('getCanvas', { id: c.id });
  assert.equal(back.data.nodes.length, 2);
  assert.equal(back.data.nodes[0].file, 'Memoria/Plan.md', 'vuelve a la ruta de Sentinel');
  const r3 = vault.sync(f.engine, { dir: vaultDir });
  assert.equal(r3.canvas.exported + r3.canvas.updated + r3.canvas.imported, 0, 'segunda pasada sin cambios');
});
