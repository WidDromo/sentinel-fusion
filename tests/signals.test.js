'use strict';
const test = require('node:test');
const assert = require('node:assert');
const atlas = require('../app/atlas');
const { TOOLS } = require('../app/agent-tools');

// Mini proyecto Luau: dialogo (cliente), combate (cliente) y servidor.
const SRC = {
  'client/Dialogo.luau': [
    'local RS = game:GetService("ReplicatedStorage")',
    'local plr = game.Players.LocalPlayer',
    'plr:SetAttribute("EnDialogo", true)',
    '_G.Interaction.mostrar(x)',
    'RS.Remotes.Hablar:FireServer("Alice")',
    'local cs = game:GetService("CollectionService")',
    'for _, m in cs:GetTagged("Enemy") do end',
    '-- plr:SetAttribute("Comentado", 1)'
  ].join('\n'),
  'client/Combate.luau': [
    'if plr:GetAttribute("EnDialogo") then return end',
    'plr:GetAttributeChangedSignal("EnDialogo"):Connect(f)',
    'game.ReplicatedStorage.Remotes.Golpe:FireServer()',
    '_G.Fantasma()',
    'if _G.Cartel == nil then end'
  ].join('\n'),
  'server/Servidor.server.luau': [
    'local Remotes = game.ReplicatedStorage.Remotes',
    'Remotes.Hablar.OnServerEvent:Connect(function() end)',
    '_G.Interaction = {}',
    '_G.Cartel = function() end',
    'npc:SetAttribute("SoloEscrito", 1)',
    'CollectionService:AddTag(npc, "Enemy")'
  ].join('\n')
};
const files = Object.fromEntries(Object.entries(SRC).map(([f, t]) => [f, { facts: atlas.collect(f, t) }]));
const find = (r, kind, key) => r.items.find(i => i.kind === kind && i.key === key);

test('collect: _G y tags (sin comentarios)', () => {
  const kinds = files['client/Dialogo.luau'].facts.map(([k, n]) => k + ':' + n);
  assert.ok(kinds.includes('GGet:Interaction'));
  assert.ok(kinds.includes('TagGet:Enemy'));
  assert.ok(!kinds.some(k => k.includes('Comentado')));
  const server = files['server/Servidor.server.luau'].facts.map(([k, n]) => k + ':' + n);
  assert.ok(server.includes('GSet:Interaction'));
  assert.ok(server.includes('TagSet:Enemy'), 'AddTag de servicio con instancia');
  assert.ok(files['client/Combate.luau'].facts.some(([k, n]) => k === 'GGet' && n === 'Cartel'), '_G.X == nil es lectura');
});

test('signals: escritores y lectores de un atributo', () => {
  const r = atlas.signals(files, { name: 'EnDialogo' });
  const e = find(r, 'attribute', 'EnDialogo');
  assert.deepStrictEqual(e.writers.map(w => [w.file, w.line]), [['client/Dialogo.luau', 3]]);
  assert.deepStrictEqual(e.readers.map(w => [w.file, w.line]).sort(), [['client/Combate.luau', 1], ['client/Combate.luau', 2]]);
  assert.strictEqual(e.issue, null);
});

test('signals: issues ordenados por gravedad', () => {
  const r = atlas.signals(files, { issues: true });
  const keys = r.items.map(i => i.kind + ':' + i.key);
  assert.strictEqual(keys[0], 'remote:Golpe', 'Remote disparado sin OnServerEvent va primero');
  assert.match(find(r, 'remote', 'Golpe').issue, /FireServer sin OnServerEvent/);
  assert.match(find(r, 'global', 'Fantasma').issue, /ningún script lo asigna/);
  assert.match(find(r, 'attribute', 'SoloEscrito').issue, /ningún script lo lee/);
  assert.ok(!find(r, 'remote', 'Hablar'), 'Hablar tiene emisor y receptor');
  assert.ok(!find(r, 'global', 'Interaction'));
  assert.ok(!find(r, 'tag', 'Enemy'));
});

test('signals: nombre real del Remote (Instance.new+Name, "A and B", script.Parent)', () => {
  const src = {
    'srv.luau': ['local ev = Instance.new("RemoteEvent")', 'ev.Name = "PlayerDied"', 'ev.Parent = RS', 'ev:FireClient(p)'].join('\n'),
    'cli.luau': 'RS:WaitForChild("PlayerDied").OnClientEvent:Connect(f)',
    'hand.luau': ['local aviso = RS:FindFirstChild("Remotes") and RS.Remotes:FindFirstChild("ImpactoBS")', 'aviso:FireAllClients(1)'].join('\n'),
    'fx.luau': 'RS.Remotes.ImpactoBS.OnClientEvent:Connect(f)',
    'tool.luau': 'script.Grip:FireServer()',
    'toolsrv.luau': 'script.Parent.OnServerEvent:Connect(f)'
  };
  const studio = { 'tool.luau': 'StarterPack.Herramienta', 'toolsrv.luau': 'StarterPack.Herramienta.Grip.Script' };
  const fs = Object.fromEntries(Object.entries(src).map(([f, t]) => [f, { studio: studio[f], facts: atlas.collect(f, t) }]));
  const r = atlas.signals(fs, { kind: 'remote' });
  for (const key of ['PlayerDied', 'ImpactoBS', 'Grip']) {
    const e = find(r, 'remote', key);
    assert.ok(e && e.writers.length && e.readers.length, key + ' con emisor y receptor');
    assert.strictEqual(e.issue, null, key);
  }
  assert.ok(!find(r, 'remote', 'ev') && !find(r, 'remote', 'aviso'));
});

test('signals: SetAttribute con nombre dinámico no genera "nadie lo escribe" en ese script', () => {
  const fs = {
    'mp.luau': { facts: atlas.collect('mp.luau', 'for _, v in cfg do obj:SetAttribute(v.name, v.value) end\nlocal s = obj:GetAttribute("Speed")') },
    'otro.luau': { facts: atlas.collect('otro.luau', 'if p:GetAttribute("IsCrouching") then end') }
  };
  const r = atlas.signals(fs, { issues: true });
  assert.ok(!find(r, 'attribute', 'Speed'));
  assert.ok(find(r, 'attribute', 'IsCrouching'));
});

test('signals: filtro por tipo y herramienta compacta', () => {
  const r = atlas.signals(files, { kind: 'global' });
  assert.ok(r.items.every(i => i.kind === 'global'));
  const tool = TOOLS.find(t => t.name === 'sentinel_find');
  const c = tool.compact({ signals: atlas.signals(files, { name: 'Hablar' }) }, { signals: true });
  assert.deepStrictEqual(c.items[0], { k: 'remote', n: 'Hablar', w: ['Dialogo:5'], r: ['Servidor:2'] });
});
