'use strict';
// Pruebas del motor v0.2: contratos, ProofPack, impacto, memoria con anclas, SyncGuard y secretos.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { Sentinel, isSecretPath } = require('../app/core');
const { redact } = require('../app/security');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-v2-'));
  const project = path.join(dir, 'game');
  const w = (rel, text) => { const f = path.join(project, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  w('src/world/Router.luau', 'local Router = {}\nfunction Router.Route(a) return a end\nreturn Router\n');
  w('src/world/Map.luau', 'local Router = require(script.Parent.Router)\nlocal Map = {}\nfunction Map.Exit() return Router.Route(1) end\nreturn Map\n');
  w('src/ui/HUD.luau', 'local Map = require(script.Parent.Parent.world.Map)\nfunction Draw() return Map.Exit() end\n');
  w('src/Other.luau', 'local X = 1\n');
  const home = path.join(dir, 'state');
  const engine = new Sentinel(home);
  const p = engine.addProject({ root: project, name: 'Game', type: 'roblox' });
  return { dir, project, home, engine, p, w, cleanup() { fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('contrato sin comprobar es unknown, nunca passed; ProofPack no está listo', t => {
  const f = fixture(); t.after(f.cleanup);
  f.engine.addContract({ description: 'Router existe', file: 'src/world/Router.luau', kind: 'contains', needle: 'Router.Route' });
  const proof = f.engine.proofpack();
  assert.equal(proof.requirements[0].status, 'unknown');
  assert.equal(proof.requirements[0].reason, 'never-checked');
  assert.equal(proof.summary.ready, false);
  assert.deepEqual(proof.unverified, [proof.requirements[0].id]);
  assert.equal(proof.schema_version, '0.2');
  assert.match(proof.digest, /^sha256:[0-9a-f]{64}$/);
});

test('contrato unchanged fija el hash: pasa, se vuelve stale al editar y falla al re-comprobar', t => {
  const f = fixture(); t.after(f.cleanup);
  f.engine.addContract({ description: 'No romper rutas del mapa', file: 'src/world/Router.luau', kind: 'unchanged', severity: 'blocker' });
  let proof = f.engine.checkContracts().proofpack;
  assert.equal(proof.requirements[0].status, 'passed');
  assert.equal(proof.summary.ready, true);
  assert.equal(proof.evidence[0].inputs[0].sha256.length, 64);
  fs.appendFileSync(path.join(f.project, 'src/world/Router.luau'), '-- tocado\n');
  proof = f.engine.proofpack();
  assert.equal(proof.requirements[0].status, 'stale');
  assert.equal(proof.evidence[0].fresh, false);
  proof = f.engine.checkContracts().proofpack;
  assert.equal(proof.requirements[0].status, 'failed');
  assert.equal(proof.requirements[0].reason, 'hash-differs-from-baseline');
});

test('contratos regex / not_regex / exists y validación de regex', t => {
  const f = fixture(); t.after(f.cleanup);
  assert.throws(() => f.engine.addContract({ description: 'mala', file: 'src/Other.luau', kind: 'regex', needle: '([' }), /Regex no válida/);
  f.engine.addContract({ description: 'X numérico', file: 'src/Other.luau', kind: 'regex', needle: 'local X = \\d+' });
  f.engine.addContract({ description: 'sin wait()', file: 'src/Other.luau', kind: 'not_regex', needle: '\\bwait\\(' });
  f.engine.addContract({ description: 'existe config', file: 'default.project.json', kind: 'exists' });
  const res = f.engine.checkContracts();
  assert.deepEqual(res.checks.map(c => c.status), ['passed', 'passed', 'failed']);
  assert.throws(() => f.engine.addContract({ description: 'secreto', file: '.env', kind: 'exists' }), /protegido/);
});

test('impacto: dependientes transitivos, contratos bloqueantes y confirmación requerida', t => {
  const f = fixture(); t.after(f.cleanup);
  f.engine.addContract({ description: 'HUD intacto', file: 'src/ui/HUD.luau', kind: 'unchanged', severity: 'blocker' });
  const imp = f.engine.impact({ file: 'src/world/Router.luau' });
  assert.deepEqual(imp.affected.map(a => [a.file, a.depth]), [['src/world/Map.luau', 1], ['src/ui/HUD.luau', 2]]);
  assert.equal(imp.contracts.length, 1);
  assert.equal(imp.requiresConfirmation, true);
  assert.equal(imp.risk, 'high');
  const leaf = f.engine.impact({ file: 'src/Other.luau' });
  assert.equal(leaf.affected.length, 0);
  assert.equal(leaf.risk, 'low');
  assert.equal(leaf.requiresConfirmation, false);
});

test('memoria anclada a archivos se marca stale cuando cambia el código', t => {
  const f = fixture(); t.after(f.cleanup);
  const n = f.engine.addNote({ text: 'Router usa índice 1', kind: 'decision', agent: 'claude', files: ['src/world/Router.luau'] });
  assert.equal(n.status, 'fresh');
  assert.equal(f.engine.notes()[0].status, 'fresh');
  fs.appendFileSync(path.join(f.project, 'src/world/Router.luau'), '-- cambio\n');
  assert.equal(f.engine.notes()[0].status, 'stale');
  assert.throws(() => f.engine.addNote({ text: 'x', files: ['../fuera.txt'] }), /Ancla no válida/);
});

test('SyncGuard: dos procesos (instancias) no pierden escrituras y detectan conflictos de edición', t => {
  const f = fixture(); t.after(f.cleanup);
  const other = new Sentinel(f.home); // otro agente con su propio estado en memoria
  f.engine.addNote({ text: 'nota de codex', agent: 'codex' });
  other.addNote({ text: 'nota de claude', agent: 'claude' });
  f.engine.sync();
  const texts = f.engine.notes().map(n => n.text).sort();
  assert.deepEqual(texts, ['nota de claude', 'nota de codex']);
  const target = f.engine.notes().find(n => n.agent === 'codex');
  f.engine.updateNote({ id: target.id, text: 'editado por codex', expectedRev: 1, agent: 'codex' });
  assert.throws(() => other.updateNote({ id: target.id, text: 'edición tardía de claude', expectedRev: 1, agent: 'claude' }), e => e.code === 'CONFLICT');
  other.sync();
  assert.equal(other.notes().find(n => n.id === target.id).text, 'editado por codex');
  assert.equal(fs.existsSync(path.join(f.home, 'state.json.lock')), false);
});

test('evidencia de un proyecto no se reutiliza en otro', t => {
  const f = fixture(); t.after(f.cleanup);
  f.engine.addContract({ description: 'Router', file: 'src/world/Router.luau', kind: 'contains', needle: 'Router' });
  f.engine.checkContracts();
  const other = path.join(f.dir, 'other'); fs.mkdirSync(path.join(other, 'src/world'), { recursive: true });
  fs.writeFileSync(path.join(other, 'src/world/Router.luau'), 'local Router = {}');
  f.engine.addProject({ root: other, name: 'Other' });
  const proof = f.engine.proofpack();
  assert.equal(proof.summary.total, 0);
  assert.equal(proof.project.name, 'Other');
});

test('secretos: no se indexan .env, claves ni archivos con clave privada; ProofPack redacta', t => {
  const f = fixture(); t.after(f.cleanup);
  f.w('.env', 'API_KEY=abc');
  f.w('config/credentials.json', '{"a":1}');
  f.w('keys/server.pem', 'x');
  f.w('src/leak.txt', '-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----\n');
  f.w('.ssh/notes.txt', 'x');
  const s = f.engine.scan();
  const files = f.engine.files().map(x => x.file);
  assert.ok(!files.some(x => /\.env|credentials|\.pem|leak|\.ssh/.test(x)), files.join(','));
  assert.ok(s.secretsSkipped >= 3);
  assert.ok(isSecretPath('a/id_rsa') && isSecretPath('service-account-prod.json') && !isSecretPath('src/main.luau'));
  f.engine.addContract({ description: 'no token', file: 'src/Other.luau', kind: 'not_contains', needle: 'token=ghp_' + 'a'.repeat(36) });
  const proof = f.engine.proofpack();
  assert.ok(proof.redactions >= 1);
  assert.ok(!JSON.stringify(proof).includes('ghp_' + 'a'.repeat(36)));
  assert.equal(redact('password = hunter22').count, 1);
});

test('CostGuard: find usa solo el índice; route elige index-exact o lexical-context', t => {
  const f = fixture(); t.after(f.cleanup);
  const found = f.engine.find({ query: 'Route' });
  assert.ok(found.symbols.some(s => s.file === 'src/world/Router.luau' && s.line === 2));
  const r1 = f.engine.route({ query: 'Router.luau' });
  assert.equal(r1.strategy, 'index-exact');
  const r2 = f.engine.route({ query: 'como sale el jugador del mapa exit' });
  assert.equal(r2.strategy, 'lexical-context');
  assert.ok(r2.results.some(r => r.file === 'src/world/Map.luau'));
});

test('seguridad de proyecto: rechaza raíz de disco y carpeta de usuario', t => {
  const f = fixture(); t.after(f.cleanup);
  assert.throws(() => f.engine.addProject({ root: path.parse(process.cwd()).root }), /raíz/);
  assert.throws(() => f.engine.addProject({ root: os.homedir() }), /usuario/);
});

test('selectProject funciona vía execute (bug v0.1: recibía un objeto)', t => {
  const f = fixture(); t.after(f.cleanup);
  const other = path.join(f.dir, 'o2'); fs.mkdirSync(other); fs.writeFileSync(path.join(other, 'a.md'), '# A');
  f.engine.addProject({ root: other });
  assert.deepEqual(f.engine.execute('selectProject', { projectId: f.p.id }), { ok: true });
  assert.equal(f.engine.state.selected, f.p.id);
  assert.throws(() => f.engine.execute('list', null), /Argumentos/);
});

test('migración de estado v0.1: missing → unknown, notas reciben campos nuevos', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-mig-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ version: 1, projects: [], selected: null, index: {}, contracts: { p: [{ id: 'c', description: 'd', file: 'f', kind: 'contains', needle: 'n', lastCheck: { status: 'missing', hash: '' } }] }, notes: { p: [{ id: 'n', text: 't', date: 'x' }] }, benchmarks: [], settings: { reduceMotion: true } }));
  const e = new Sentinel(dir);
  assert.equal(e.state.contracts.p[0].lastCheck.status, 'unknown');
  assert.equal(e.state.notes.p[0].kind, 'note');
  assert.equal(e.state.settings.reduceMotion, true);
  assert.equal(e.state.settings.closeToTray, true);
});
