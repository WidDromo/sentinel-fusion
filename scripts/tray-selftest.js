#!/usr/bin/env node
'use strict';
// Autoprueba de la bandeja en Electron con datos aislados en una carpeta temporal.
// Uso: node scripts/tray-selftest.js   (requiere las dependencias de desarrollo: electron)
// Comprueba el menú real de la bandeja y sus acciones; no puede pulsar el icono del área de notificación
// (eso depende del shell de Windows y se valida a mano).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-tray-'));
const home = path.join(dir, 'state');
const proj = path.join(dir, 'proj');
fs.mkdirSync(proj, { recursive: true });
fs.mkdirSync(path.join(dir, 'proj2'), { recursive: true });
fs.writeFileSync(path.join(proj, 'a.js'), 'module.exports = "ok"\n');
fs.writeFileSync(path.join(dir, 'proj2', 'b.js'), 'module.exports = 2\n');

const { Sentinel } = require('../app/core');
const e = new Sentinel(home);
const p = e.addProject({ root: proj, name: 'Selftest' });
e.selectProject(p.id);

const report = path.join(dir, 'tray-report.json');
const electron = require('electron'); // ruta al ejecutable cuando se requiere desde Node
const r = spawnSync(electron, [root], { env: { ...process.env, SENTINEL_HOME: home, SENTINEL_TRAY_SELFTEST: report }, timeout: 60000, stdio: 'inherit' });
let out;
try { out = JSON.parse(fs.readFileSync(report, 'utf8')); } catch { out = { ok: false, error: `Sin informe (código ${r.status}, ${r.error || r.signal || ''})` }; }
for (const c of out.checks || []) console.log(`${c.ok ? '✔' : '✖'} ${c.name}${c.ok ? '' : '  ' + JSON.stringify(c.detail)}`);
if (out.error) console.log(out.error);
console.log(out.ok ? `\nBandeja OK (Electron ${out.electron}, ${out.platform}, menú ${out.menuOnDemand ? 'al hacer clic derecho' : 'fijo'})` : '\nBandeja con fallos');
fs.rmSync(dir, { recursive: true, force: true });
process.exitCode = out.ok ? 0 : 1;
