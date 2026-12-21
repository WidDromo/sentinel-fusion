'use strict';
// Builds the README screenshots from the fictional "Tiny Garden" demo project.
// Usage: npx electron scripts/capture-screens.js
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { createServer } = require('../app/server');

const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
const wait = ms => new Promise(r => setTimeout(r, ms));

function seed(engine) {
  const demo = engine.list().projects.find(p => /garden/i.test(p.name)) || engine.list().projects[0];
  engine.selectProject({ projectId: demo.id });
  const note = t => engine.addNote({ projectId: demo.id, text: t });
  note('# Daily template\n#template\n\n## Today\n- [ ] \n\n## Ideas\n');
  note('# Growing\n\nPlants grow in [[Plants]] and get a boost from [[Watering]]. #gameplay\n\n- [x] Grow time set to 45 s\n- [ ] Add a golden seed\n');
  note('# Economy\n\nCoins come from [[Shop]]. See also [[Growing]]. #economy\n');
  note(`# Inventory screen

What the player sees while gardening. Links to [[Inventory]] and [[Growing]]. #ui #gameplay

> [!tip] Rule
> Nothing on screen should cover the garden plots.

## To do
- [x] Coin counter
- [ ] Seed picker
- [ ] Watering can meter

| Element | Script | Status |
|---|---|---|
| Coins | Inventory | done |
| Prices | Shop | in progress |

\`\`\`lua
local GROW_TIME = 45
\`\`\``);
  engine.execute('saveCanvas', { projectId: demo.id, name: 'Garden loop', data: {
    nodes: [
      { id: 'g', type: 'group', label: 'Core loop', x: -40, y: -60, width: 980, height: 520, color: '5' },
      { id: 'a', type: 'text', text: '# Plant\nPick a seed and a free plot.\nGrows in **45 s**.', x: 0, y: 0, width: 280, height: 150, color: '4' },
      { id: 'b', type: 'file', file: 'Memoria/Growing.md', x: 380, y: -20, width: 320, height: 220 },
      { id: 'c', type: 'file', file: 'src/server/Plants.luau', x: 20, y: 260, width: 300, height: 110 },
      { id: 'd', type: 'text', text: '## Question\nShould watering twice stack?', x: 600, y: 270, width: 300, height: 120, color: '3' }
    ],
    edges: [
      { id: 'e1', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left', toEnd: 'arrow', label: 'details' },
      { id: 'e2', fromNode: 'a', fromSide: 'bottom', toNode: 'c', toSide: 'top', toEnd: 'arrow' },
      { id: 'e3', fromNode: 'b', fromSide: 'bottom', toNode: 'd', toSide: 'top', toEnd: 'arrow', color: '3' }
    ] } });
  return demo;
}

async function shot(win, file) {
  await wait(900);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, file), img.toPNG());
  console.log('captured', file);
}

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-shots-'));
  const srv = createServer({ home });
  const port = await srv.start();
  seed(srv.engine);
  const win = new BrowserWindow({ width: 1440, height: 900, show: false, backgroundColor: '#000000' });
  await win.loadURL(`http://127.0.0.1:${port}/`);
  await win.webContents.executeJavaScript("localStorage.setItem('sentinel.lang', 'en')");
  await win.loadURL(`http://127.0.0.1:${port}/`);
  await wait(2500);
  const js = code => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
  const openDoc = mode => `const n=state.notes.find(x=>x.title==='Inventory screen'); openNote(n.id); document.querySelector('#w-modes [data-mode="${mode}"]').click();`;
  await js(`setView('graph')`); await wait(4000); await shot(win, 'graph.png');
  await js(openDoc('split')); await shot(win, 'notes.png');
  await js(`setView('canvas'); await new Promise(r=>setTimeout(r,500)); await window.sentinelCanvas.open(CV.list[0].id);`);
  await shot(win, 'canvas.png');
  await js(`openPalette('grow')`); await shot(win, 'palette.png');
  await js(`closePalette()`);
  win.setSize(390, 844); await wait(400);
  await js(openDoc('read')); await shot(win, 'mobile.png');
  srv.server.close();
  fs.rmSync(home, { recursive: true, force: true });
  app.quit();
});
