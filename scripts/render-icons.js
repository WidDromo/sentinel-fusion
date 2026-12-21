'use strict';
// Genera PNG/ICO de la marca a partir de los SVG de assets/brand usando el motor de Chromium de Electron.
// Uso: npx electron scripts/render-icons.js
// Sin dependencias extra: rasteriza con <canvas> y empaqueta el .ico (entradas PNG) manualmente.

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const BRAND = path.join(ROOT, 'assets', 'brand');
const OUT = path.join(ROOT, 'assets');

function ico(pngs) { // pngs: [{size, buf}]
  const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const entries = []; let offset = 6 + 16 * pngs.length;
  for (const { size, buf } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0); e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2); e.writeUInt8(0, 3); e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(buf.length, 8); e.writeUInt32LE(offset, 12); offset += buf.length; entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map(p => p.buf)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<meta charset=utf-8><body style="margin:0">');
  const svgColor = fs.readFileSync(path.join(BRAND, 'sentinel-mark-v2.svg'), 'utf8');
  const svgMono = fs.readFileSync(path.join(BRAND, 'sentinel-glyph-mono.svg'), 'utf8');
  const render = (svg, size, color) => win.webContents.executeJavaScript(`(async()=>{
    const src=${JSON.stringify(svg)}.replace(/currentColor/g, ${JSON.stringify(color || '#000')});
    const img=new Image(); img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(src); await img.decode();
    const c=document.createElement('canvas'); c.width=c.height=${size}; const x=c.getContext('2d'); x.imageSmoothingQuality='high';
    x.drawImage(img,0,0,${size},${size}); return c.toDataURL('image/png').split(',')[1];})()`).then(b64 => Buffer.from(b64, 'base64'));

  const sizes = [16, 24, 32, 48, 64, 128, 256];
  fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'tray'), { recursive: true });
  const color = [];
  for (const s of sizes) { const buf = await render(svgColor, s); color.push({ size: s, buf }); fs.writeFileSync(path.join(OUT, 'icons', `mark-${s}.png`), buf); }
  fs.writeFileSync(path.join(OUT, 'sentinel-mark.png'), color.find(c => c.size === 256).buf);
  fs.writeFileSync(path.join(OUT, 'sentinel-mark.ico'), ico(color));
  fs.copyFileSync(path.join(BRAND, 'sentinel-mark-v2.svg'), path.join(OUT, 'sentinel-mark.svg'));
  // Bandeja: glifo monocromo. "light" = glifo claro para barra oscura; "dark" = glifo oscuro para barra clara.
  for (const [variant, fill] of [['light', '#F4F3FF'], ['dark', '#1A1D2B']]) {
    const t = [];
    for (const s of [16, 20, 24, 32, 48]) { const buf = await render(svgMono, s, fill); t.push({ size: s, buf }); fs.writeFileSync(path.join(OUT, 'tray', `tray-${variant}-${s}.png`), buf); }
    fs.writeFileSync(path.join(OUT, 'tray', `tray-${variant}.ico`), ico(t));
  }
  fs.copyFileSync(path.join(OUT, 'tray', 'tray-light-32.png'), path.join(OUT, 'sentinel-tray.png'));

  // Hoja de revisión: cada tamaño a escala real sobre fondo oscuro y claro (para inspección visual).
  const sheet = await win.webContents.executeJavaScript(`(async()=>{
    const load=async(src)=>{const i=new Image();i.src=src;await i.decode();return i};
    const color=${JSON.stringify(color.map(c => ({ s: c.size, d: 'data:image/png;base64,' + c.buf.toString('base64') })))};
    const c=document.createElement('canvas');c.width=760;c.height=300;const x=c.getContext('2d');
    x.fillStyle='#202331';x.fillRect(0,0,760,150);x.fillStyle='#F3F3F6';x.fillRect(0,150,760,150);
    let px=16;for(const it of color){if(it.s>128)continue;const i=await load(it.d);x.drawImage(i,px,75-it.s/2);x.drawImage(i,px,225-it.s/2);px+=it.s+28}
    const mono=async(fill,y)=>{let p=540;for(const s of [16,24,32]){const src=${JSON.stringify(svgMono)}.replace(/currentColor/g,fill);const i=await load('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(src));x.drawImage(i,p,y-s/2,s,s);p+=s+24}};
    await mono('#F4F3FF',75);await mono('#1A1D2B',225);
    return c.toDataURL('image/png').split(',')[1];})()`);
  fs.writeFileSync(path.join(BRAND, 'icon-review-sheet.png'), Buffer.from(sheet, 'base64'));
  console.log('Iconos generados:', sizes.join(', '), '+ bandeja light/dark + hoja de revisión');
  app.quit();
}).catch(e => { console.error(e); app.exit(1); });
