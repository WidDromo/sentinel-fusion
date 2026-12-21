'use strict';
// Pruebas de integración de agentes: CLI y servidor MCP por stdio, como procesos reales.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');

const CLI = path.join(__dirname, '..', 'bin', 'sentinel.js');
const MCP = path.join(__dirname, '..', 'app', 'mcp.js');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-agent-'));
  const project = path.join(dir, 'proj');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'core.js'), "function total(a){return a+1}\nmodule.exports={total};\n");
  fs.writeFileSync(path.join(project, 'src', 'api.js'), "const {total}=require('./core');\nfunction handler(){return total(1)}\n");
  const env = { ...process.env, SENTINEL_HOME: path.join(dir, 'home') };
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: project, env, encoding: 'utf8' });
  return { dir, project, env, run, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('CLI: add → find → impact → contract → check → remember → status (cwd resuelve el proyecto)', t => {
  const s = setup(); t.after(s.cleanup);
  let r = s.run('add', '.', '--name', 'Proj');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2 archivos indexados/);
  r = s.run('find', 'total', '--json');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).symbols.includes('src/core.js:1 total'), r.stdout);
  r = s.run('impact', 'src/core.js', '--json');
  assert.deepEqual(JSON.parse(r.stdout).direct, ['src/api.js']);
  r = s.run('contract', 'src/core.js', 'contains', 'a+1', '--desc', 'total suma uno', '--severity', 'blocker');
  assert.equal(r.status, 0, r.stderr);
  r = s.run('check');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1 ✔/);
  fs.writeFileSync(path.join(s.project, 'src', 'core.js'), 'function total(a){return a+2}\n');
  r = s.run('check');
  assert.equal(r.status, 1, 'un contrato fallido devuelve exit 1');
  r = s.run('remember', 'total cambió a +2', '--kind', 'decision', '--agent', 'codex', '--files', 'src/core.js');
  assert.equal(r.status, 0, r.stderr);
  r = s.run('status', '--json');
  assert.equal(JSON.parse(r.stdout).rules.failed, 1);
  r = s.run('status', '--full');
  const st = JSON.parse(r.stdout);
  assert.equal(st.contracts.failed, 1);
  assert.equal(st.memory.latest[0].agent, 'codex');
  r = s.run('impact', '../fuera.js');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no indexado/i);
});

function mcpSession(env, cwd, messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('MCP timeout: ' + out)); }, 8000);
    child.stdout.on('data', d => {
      out += d;
      const lines = out.split('\n').filter(Boolean);
      if (lines.length >= messages.filter(m => m.id !== undefined).length) {
        clearTimeout(timer);
        // Esperar a que el proceso termine: en Windows no se puede borrar su carpeta de trabajo mientras vive.
        child.once('exit', () => resolve(lines.map(l => JSON.parse(l))));
        child.stdin.end();
      }
    });
    child.on('error', reject);
    for (const m of messages) child.stdin.write(JSON.stringify(m) + '\n');
  });
}

test('MCP stdio: initialize, tools/list y tools/call con errores honestos', async t => {
  const s = setup(); t.after(s.cleanup);
  assert.equal(s.run('add', '.').status, 0);
  const res = await mcpSession(s.env, s.project, [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'sentinel_impact', arguments: { file: 'src/core.js' } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'sentinel_impact', arguments: { file: '../../secreto' } } },
    { jsonrpc: '2.0', id: 5, method: 'nope' }
  ]);
  const byId = Object.fromEntries(res.map(r => [r.id, r]));
  assert.equal(byId[1].result.protocolVersion, '2025-06-18');
  assert.equal(byId[1].result.serverInfo.name, 'sentinel-fusion');
  const names = byId[2].result.tools.map(x => x.name);
  assert.ok(names.includes('sentinel_check') && names.includes('sentinel_remember'));
  assert.ok(names.length <= 12, 'superficie de herramientas pequeña');
  assert.deepEqual(JSON.parse(byId[3].result.content[0].text).direct, ['src/api.js']);
  assert.equal(byId[4].result.isError, true);
  assert.equal(byId[5].error.code, -32601);
});
