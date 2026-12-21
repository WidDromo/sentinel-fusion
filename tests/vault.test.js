'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
const { Sentinel } = require('../app/core');
const vault = require('../app/vault');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-vault-'));
  const project = path.join(dir, 'juego'); fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'a.luau'), 'local M = {}\nplr:SetAttribute("EnDialogo", true)\nRS.Remotes.Hablar:FireServer()\nreturn M\n');
  fs.writeFileSync(path.join(project, 'src', 'b.luau'), 'local A = require(script.Parent.a)\nif plr:GetAttribute("EnDialogo") then end\n');
  fs.writeFileSync(path.join(project, 'src', 'c.luau'), 'RS.Remotes.Hablar.OnServerEvent:Connect(f)\n');
  const engine = new Sentinel(path.join(dir, 'state'));
  const p = engine.addProject({ root: project, name: 'Juego', type: 'roblox' });
  const vaultDir = path.join(dir, 'Boveda'); fs.mkdirSync(vaultDir);
  return { dir, project, engine, p, vaultDir, cleanup() { fs.rmSync(dir, { recursive: true, force: true }); } };
}
const notesDir = f => path.join(f.vaultDir, 'Sentinel', 'Juego', 'Memoria');

test('frontmatter: render y parse ida y vuelta', () => {
  const raw = vault.render({ 'sentinel-id': 'abc', rev: 2, archivos: ['src/a.luau'], tags: ['x/y'] }, '# Hola\n\ntexto');
  const { meta, body } = vault.parse(raw);
  assert.equal(meta['sentinel-id'], 'abc'); assert.equal(meta.rev, '2');
  assert.deepEqual(meta.archivos, ['src/a.luau']); assert.equal(body.trim(), '# Hola\n\ntexto');
  assert.deepEqual(vault.parse('---\ntags:\n  - a\n  - "b c"\n---\ncuerpo').meta.tags, ['a', 'b c']);
  assert.equal(vault.safeName('../../etc/pass:wd?'), 'etc pass wd');
});

test('conexiones de un archivo: dependencias, usuarios, señales y memoria', t => {
  const f = fixture(); t.after(f.cleanup);
  f.engine.addNote({ text: '# Diálogo\nEnDialogo bloquea input', files: ['src/a.luau'] });
  const c = f.engine.connections({ file: 'src/a.luau' });
  assert.deepEqual(c.usedBy.map(x => x.file), ['src/b.luau']);
  const attr = c.signals.find(s => s.key === 'EnDialogo');
  assert.equal(attr.role, 'w'); assert.deepEqual(attr.other.map(o => o.file), ['src/b.luau']);
  assert.deepEqual(c.signals.find(s => s.key === 'Hablar').other.map(o => o.file), ['src/c.luau']);
  assert.equal(c.notes[0].title, 'Diálogo');
  assert.throws(() => f.engine.connections({ file: '../x' }));
});

test('bóveda: exporta, importa nuevas, trae ediciones y no pisa conflictos', t => {
  const f = fixture(); t.after(f.cleanup);
  const n = f.engine.addNote({ text: '# Decisión grip\nLa muerte cae al 82 %', kind: 'decision', files: ['src/a.luau'] });
  let r = f.engine.vaultSync({ dir: f.vaultDir });
  assert.equal(r.exported, 1);
  const file = path.join(notesDir(f), 'Decision grip.md');
  assert.ok(fs.existsSync(file));
  assert.match(fs.readFileSync(file, 'utf8'), /sentinel-id: \w+/);
  assert.ok(fs.existsSync(path.join(f.vaultDir, 'Sentinel', 'Juego', 'Inicio.md')));
  const codeFiles = fs.readdirSync(path.join(f.vaultDir, 'Sentinel', 'Juego', 'Codigo'));
  assert.equal(codeFiles.length, 3);
  const a = fs.readFileSync(path.join(f.vaultDir, 'Sentinel', 'Juego', 'Codigo', codeFiles.find(x => /\ba\b/.test(x))), 'utf8');
  assert.match(a, /## Lo usan/); assert.match(a, /EnDialogo/); assert.match(a, /\[\[Memoria\/Decision grip/);

  // Sin cambios: segunda pasada no reescribe nada
  r = f.engine.vaultSync({});
  assert.equal(r.exported + r.updated + r.imported + r.code, 0);

  // Edición en Obsidian → vuelve a Sentinel
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('82 %', '80 %'));
  r = f.engine.vaultSync({});
  assert.equal(r.updated, 1);
  assert.match(f.engine.notes().find(x => x.id === n.id).text, /80 %/);
  assert.match(fs.readFileSync(file, 'utf8'), /rev: 2/);

  // Nota nueva creada en Obsidian
  fs.writeFileSync(path.join(notesDir(f), 'Idea.md'), '# Idea\nProbar slide más largo');
  r = f.engine.vaultSync({});
  assert.equal(r.imported, 1);
  assert.ok(f.engine.notes().some(x => /slide más largo/.test(x.text) && x.agent === 'obsidian'));
  assert.match(fs.readFileSync(path.join(notesDir(f), 'Idea.md'), 'utf8'), /sentinel-id:/);

  // Cambio en los dos lados → conflicto, ninguno se pisa
  const cur = f.engine.notes().find(x => x.id === n.id);
  f.engine.updateNote({ id: n.id, text: cur.text + '\nDesde Sentinel', expectedRev: cur.rev });
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('80 %', '79 %'));
  r = f.engine.vaultSync({});
  assert.deepEqual(r.conflicts, ['Decision grip.md']);
  assert.match(fs.readFileSync(file, 'utf8'), /79 %/);
  assert.match(f.engine.notes().find(x => x.id === n.id).text, /Desde Sentinel/);
});

test('bóveda: rechaza rutas relativas o inexistentes y no borra notas del usuario', t => {
  const f = fixture(); t.after(f.cleanup);
  assert.throws(() => f.engine.vaultSync({ dir: 'relativa' }), /absoluta/);
  assert.throws(() => f.engine.vaultSync({ dir: path.join(f.dir, 'no-existe') }), /no existe/);
  f.engine.vaultSync({ dir: f.vaultDir });
  const codeDir = path.join(f.vaultDir, 'Sentinel', 'Juego', 'Codigo');
  fs.writeFileSync(path.join(codeDir, 'Mia.md'), 'nota personal');
  fs.unlinkSync(path.join(f.project, 'src', 'c.luau'));
  f.engine.scan();
  const r = f.engine.vaultSync({});
  assert.equal(r.codeRemoved, 1);
  assert.ok(fs.existsSync(path.join(codeDir, 'Mia.md')));
});
