'use strict';
// Sentinel Fusion — proceso principal de Electron.
// Ventana + servidor local en 127.0.0.1 + icono de bandeja (área de notificación de Windows, la flecha ^).
const { app, BrowserWindow, Tray, Menu, nativeImage, nativeTheme, dialog, ipcMain, shell, Notification } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('../app/server');

const {Sentinel}=require('../app/core');
const {bridge,config}=require('../app/studio');
let studio;
const ROOT = path.resolve(__dirname, '..');
const asset = (...p) => path.join(ROOT, 'assets', ...p);
let mainWindow = null, tray = null, webServer = null, quitting = false, port = 0;

app.setAppUserModelId('org.sentinelfusion.desktop');

// Autoprueba de la bandeja: perfil y datos aislados, nunca la instancia ni los datos del usuario.
const SELFTEST = process.env.SENTINEL_TRAY_SELFTEST || '';
if (SELFTEST) app.setPath('userData', path.join(path.dirname(SELFTEST), 'electron-profile'));

// Instancia única: abrir Sentinel dos veces enfoca la ventana existente (evita dos servidores y dos iconos de bandeja).
if(!SELFTEST)app.setPath('userData',path.join(app.getPath('appData'),'Sentinel Fusion Link'));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

function engine() { return webServer.engine; }

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) buildWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  refreshTray();
}

function toggleWindow() {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) mainWindow.hide();
  else showWindow();
  refreshTray();
}

function buildWindow() {
  mainWindow = new BrowserWindow({
    title: 'Sentinel Fusion', width: 1480, height: 930, minWidth: 920, minHeight: 640,
    backgroundColor: '#090b12', show: false, autoHideMenuBar: true, icon: asset('sentinel-mark.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true }
  });
  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  mainWindow.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) mainWindow.show(); });
  mainWindow.on('close', e => {
    if (!quitting && engine().state.settings.closeToTray) {
      e.preventDefault();
      mainWindow.hide();
      refreshTray();
      // Windows 11 suele poner los iconos nuevos en "iconos ocultos" (^): la primera vez se dice dónde quedó.
      if (!engine().state.settings.trayHintShown) {
        notify('Sentinel sigue abierto', 'Está en la bandeja, junto al reloj (si no lo ves, en la flecha ^). Clic para abrir; clic derecho para el menú.');
        runSafely('Ajuste', () => engine().updateSettings({ settings: { trayHintShown: true } }));
      }
    }
  });
  mainWindow.on('show', refreshTray);
  mainWindow.on('hide', refreshTray);
  // Solo se abren enlaces https externos en el navegador del sistema; la ventana no navega fuera del servidor local.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  mainWindow.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith(`http://127.0.0.1:${port}/`)) ev.preventDefault(); });
}

function trayIcon() {
  // Glifo claro sobre barra oscura y viceversa. Windows elige el tamaño adecuado del .ico según DPI.
  const file = process.platform === 'win32'
    ? asset('tray', nativeTheme.shouldUseDarkColors ? 'tray-light.ico' : 'tray-dark.ico')
    : asset('tray', nativeTheme.shouldUseDarkColors ? 'tray-light-32.png' : 'tray-dark-32.png');
  const img = nativeImage.createFromPath(fs.existsSync(file) ? file : asset('sentinel-mark.ico'));
  return img;
}

function notify(title, body) {
  if (SELFTEST) return; // la autoprueba no muestra notificaciones en el escritorio del usuario
  if (Notification.isSupported()) new Notification({ title, body, icon: asset('icons', 'mark-64.png'), silent: true }).show();
}

function sendRefresh() { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('sentinel-refresh'); }

function runSafely(label, fn) {
  try { return fn(); } catch (e) { dialog.showErrorBox('Sentinel Fusion', `${label}: ${e.message}`); return null; }
}

function trayMenu() {
  const e = engine();
  e.sync();
  const { projects, selected } = e.list();
  const current = projects.find(p => p.id === selected);
  let summary = 'Sin proyecto';
  if (current) {
    const st = e.status({ projectId: current.id });
    summary = `${st.contracts.passed}✔ ${st.contracts.failed}✖ ${st.contracts.unknown + st.contracts.stale} pendientes`;
  }
  const visible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
  return Menu.buildFromTemplate([
    { label: visible ? 'Ocultar Sentinel Fusion' : 'Abrir Sentinel Fusion', click: () => (visible ? mainWindow.hide() : showWindow()) },
    { type: 'separator' },
    { label: current ? `Proyecto: ${current.name}` : 'Sin proyecto activo', enabled: false },
    { label: `Contratos: ${summary}`, enabled: false },
    {
      label: 'Cambiar de proyecto', enabled: projects.length > 1,
      submenu: projects.map(p => ({ label: p.name, type: 'radio', checked: p.id === selected, click: () => runSafely('Cambiar proyecto', () => { e.selectProject(p.id); sendRefresh(); refreshTray(); }) }))
    },
    {
      label: 'Reindexar proyecto', enabled: !!current,
      click: () => runSafely('Reindexar', () => { const s = e.scan({}); sendRefresh(); refreshTray(); notify('Índice actualizado', `${s.files} archivos · ${s.changed} cambiaron · ${s.cacheHits} reutilizados`); })
    },
    {
      label: 'Verificar contratos', enabled: !!current,
      click: () => runSafely('Verificar', () => { const r = e.checkContracts({}); const s = r.proofpack.summary; sendRefresh(); refreshTray(); notify(s.failed ? 'Contratos incumplidos' : 'Verificación completada', `${s.passed} aprobados · ${s.failed} fallidos · ${s.unknown + s.stale} sin evidencia`); })
    },
    { type: 'separator' },
    { label: 'Abrir carpeta de datos', click: () => shell.openPath(e.home) },
    { label: 'Cerrar a la bandeja', type: 'checkbox', checked: !!e.state.settings.closeToTray, click: item => runSafely('Ajuste', () => { e.updateSettings({ settings: { closeToTray: item.checked } }); sendRefresh(); }) },
    { type: 'separator' },
    { label: 'Salir completamente', click: () => { quitting = true; app.quit(); } }
  ]);
}

// En Windows el menú se construye en el momento del clic derecho (datos frescos aunque otro proceso
// —CLI/MCP de Codex o Claude— haya cambiado el estado). En otros sistemas se fija con setContextMenu.
const MENU_ON_DEMAND = process.platform === 'win32';
function refreshTray() {
  if (!tray || tray.isDestroyed()) return;
  try {
    if (!MENU_ON_DEMAND) tray.setContextMenu(trayMenu());
    const cur = engine().list().projects.find(p => p.id === engine().state.selected);
    tray.setToolTip(`Sentinel Fusion · ${cur ? cur.name : 'sin proyecto'} · local`);
  } catch { /* estado transitorio */ }
}

function buildTray() {
  tray = new Tray(trayIcon());
  tray.on('click', toggleWindow);          // clic izquierdo: mostrar/ocultar
  tray.on('double-click', showWindow);
  if (MENU_ON_DEMAND) tray.on('right-click', () => runSafely('Menú', () => tray.popUpContextMenu(trayMenu())));
  else tray.on('mouse-enter', refreshTray); // macOS: menú fresco al pasar el ratón
  nativeTheme.on('updated', () => { if (tray && !tray.isDestroyed()) tray.setImage(trayIcon()); });
  engine().on('changed', () => setTimeout(refreshTray, 0));
  // Cambios hechos por otros procesos (CLI/MCP de Codex o Claude) se reflejan sin sondeos agresivos.
  setInterval(refreshTray, 30000).unref();
  refreshTray();
}

ipcMain.handle('sentinel:choose-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { title: 'Seleccionar proyecto', properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('sentinel:save-proof', async (_ev, data) => {
  if (typeof data !== 'string' || data.length > 2e6) throw new Error('Datos demasiado grandes');
  const result = await dialog.showSaveDialog(mainWindow, { title: 'Exportar ProofPack', defaultPath: 'sentinel-proofpack.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (result.canceled) return false;
  fs.writeFileSync(result.filePath, data, 'utf8');
  return true;
});

app.whenReady().then(async () => {
  const instance=new Sentinel();
  const pairing=path.join(instance.home,'studio-link.json');
  if(!SELFTEST && fs.existsSync(pairing)){
   const place=JSON.parse(fs.readFileSync(pairing,'utf8')).place;
   studio=bridge(instance,config(instance.home,place));
   studio.server.on('error',err=>dialog.showErrorBox('Studio Link',err.message));
   studio.server.listen(47837,'127.0.0.1');
  }
  webServer = createServer({engine:instance,link:studio});
  port = await webServer.start();
  buildWindow();
  buildTray();
  if (SELFTEST) runTraySelfTest().catch(err => { fs.writeFileSync(SELFTEST, JSON.stringify({ ok: false, error: String(err && err.stack || err) }, null, 2)); quitting = true; app.quit(); });
});

// Recorre el menú real de la bandeja e invoca sus acciones no destructivas; escribe un informe JSON y sale.
async function runTraySelfTest() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  await new Promise(r => (mainWindow.webContents.isLoading() ? mainWindow.webContents.once('did-finish-load', r) : r()));
  await wait(400);
  check('icono creado', tray && !tray.isDestroyed() && !trayIcon().isEmpty(), trayIcon().getSize());
  const items = m => m.items.filter(i => i.type !== 'separator');
  let menu = trayMenu();
  check('menú con acciones', items(menu).length >= 8, items(menu).map(i => i.label));
  const find = label => items(trayMenu()).find(i => i.label.startsWith(label));
  check('proyecto activo en el menú', find('Proyecto:'), find('Proyecto:')?.label);
  mainWindow.show(); await wait(200);
  find('Ocultar').click(); await wait(300);
  check('Ocultar oculta la ventana', !mainWindow.isVisible());
  check('el menú pasa a "Abrir"', !!find('Abrir'));
  find('Abrir').click(); await wait(300);
  check('Abrir muestra la ventana', mainWindow.isVisible());
  mainWindow.close(); await wait(300);
  check('cerrar la ventana la deja en la bandeja', !mainWindow.isDestroyed() && !mainWindow.isVisible());
  check('aviso de bandeja solo la primera vez', engine().state.settings.trayHintShown === true);
  find('Reindexar').click(); await wait(200);
  check('Reindexar actualiza el índice', engine().state.index[engine().state.selected]?.stats?.files > 0, engine().state.index[engine().state.selected]?.stats?.files);
  const e = engine();
  e.addContract({ description: 'selftest', file: 'a.js', kind: 'contains', needle: 'ok' });
  find('Verificar').click(); await wait(200);
  check('Verificar ejecuta las reglas', e.contracts({}).every(c => c.status === 'passed'), e.contracts({}).map(c => c.status));
  check('el resumen de reglas se actualiza', find('Contratos:').label.includes('1✔'), find('Contratos:').label);
  // Cambio hecho por otro proceso (como la CLI de un agente): el menú construido al hacer clic lo refleja.
  const { Sentinel } = require('../app/core');
  new Sentinel(e.home).addNote({ text: 'desde otro proceso', agent: 'codex' });
  const other = new Sentinel(e.home);
  other.addProject({ root: path.join(path.dirname(SELFTEST), 'proj2'), name: 'Segundo' });
  check('menú fresco tras cambios externos', find('Cambiar de proyecto')?.enabled === true);
  const toggle = find('Cerrar a la bandeja');
  toggle.click(); await wait(100); // en una casilla, click() ya invierte el valor (como un clic real)
  check('el ajuste de bandeja se guarda', e.state.settings.closeToTray === false);
  fs.writeFileSync(SELFTEST, JSON.stringify({ ok: checks.every(c => c.ok), platform: process.platform, electron: process.versions.electron, menuOnDemand: MENU_ON_DEMAND, checks }, null, 2));
  quitting = true; app.quit();
}
app.on('before-quit', () => { quitting = true; if(studio) studio.server.close(); if (tray && !tray.isDestroyed()) tray.destroy(); if (webServer) webServer.server.close(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !tray) app.quit(); });
app.on('activate', () => showWindow());
