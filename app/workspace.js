'use strict';
// Canvas (formato JSON Canvas 1.0, el mismo .canvas que usa Obsidian) y plugins locales.
// Todo vive en el equipo: canvases en el estado de Sentinel, plugins en <home>/plugins/<id>/.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const uid = () => crypto.randomBytes(8).toString('hex');
const COLORS = /^(?:[1-6]|#[0-9a-fA-F]{6})$/;
const SIDES = new Set(['top', 'right', 'bottom', 'left']);
const NODE_TYPES = new Set(['text', 'file', 'link', 'group']);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : d);
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);

// Valida y normaliza un documento JSON Canvas. Rechaza lo que no entiende en vez de guardarlo a ciegas.
function cleanCanvas(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Canvas no válido');
  const nodesIn = Array.isArray(data.nodes) ? data.nodes : [], edgesIn = Array.isArray(data.edges) ? data.edges : [];
  if (nodesIn.length > 3000 || edgesIn.length > 6000) throw new Error('El canvas es demasiado grande');
  const ids = new Set(), nodes = [], edges = [];
  for (const n of nodesIn) {
    if (!n || !NODE_TYPES.has(n.type)) continue;
    const id = str(n.id, 64) || uid();
    if (ids.has(id)) continue;
    const out = { id, type: n.type, x: num(n.x), y: num(n.y), width: Math.max(40, num(n.width, 260)), height: Math.max(30, num(n.height, 120)) };
    if (n.color && COLORS.test(String(n.color))) out.color = String(n.color);
    if (n.type === 'text') out.text = str(n.text, 20000);
    if (n.type === 'file') { out.file = str(n.file, 1000); if (n.subpath) out.subpath = str(n.subpath, 200); }
    if (n.type === 'link') { const u = str(n.url, 2000); if (!/^https?:\/\//i.test(u)) continue; out.url = u; }
    if (n.type === 'group') { if (n.label) out.label = str(n.label, 200); }
    ids.add(id);
    nodes.push(out);
  }
  for (const e of edgesIn) {
    if (!e || !ids.has(e.fromNode) || !ids.has(e.toNode)) continue;
    const out = { id: str(e.id, 64) || uid(), fromNode: e.fromNode, toNode: e.toNode };
    if (SIDES.has(e.fromSide)) out.fromSide = e.fromSide;
    if (SIDES.has(e.toSide)) out.toSide = e.toSide;
    if (e.fromEnd === 'arrow' || e.fromEnd === 'none') out.fromEnd = e.fromEnd;
    if (e.toEnd === 'arrow' || e.toEnd === 'none') out.toEnd = e.toEnd;
    if (e.color && COLORS.test(String(e.color))) out.color = String(e.color);
    if (e.label) out.label = str(e.label, 200);
    edges.push(out);
  }
  return { nodes, edges };
}

function canvases(engine, { projectId } = {}) {
  const p = engine.project(projectId);
  return (engine.state.canvases?.[p.id] || []).map(c => ({ id: c.id, name: c.name, rev: c.rev, updatedAt: c.updatedAt, nodes: c.data.nodes.length, edges: c.data.edges.length }));
}
function getCanvas(engine, { projectId, id } = {}) {
  const p = engine.project(projectId);
  const c = (engine.state.canvases?.[p.id] || []).find(x => x.id === id);
  if (!c) throw new Error('Canvas inexistente');
  return JSON.parse(JSON.stringify(c));
}
// expectedRev evita que dos ventanas (o el móvil y el PC) se pisen: el segundo recibe CONFLICT.
function saveCanvas(engine, { projectId, id, name, data, expectedRev } = {}) {
  const p = engine.project(projectId);
  const clean = cleanCanvas(data || { nodes: [], edges: [] });
  const title = str(name, 120).trim() || 'Canvas sin título';
  return engine.mutate(s => {
    const list = ((s.canvases ??= {})[p.id] ??= []);
    if (!id) {
      if (list.length >= 300) throw new Error('Demasiados canvases en este proyecto');
      const c = { id: uid(), name: title, data: clean, rev: 1, updatedAt: new Date().toISOString() };
      list.unshift(c);
      return JSON.parse(JSON.stringify(c));
    }
    const c = list.find(x => x.id === id);
    if (!c) throw new Error('Canvas inexistente');
    if (expectedRev !== undefined && Number(expectedRev) !== c.rev) {
      const err = new Error(`Conflicto: el canvas cambió (rev ${c.rev}). Recárgalo antes de guardar.`); err.code = 'CONFLICT'; throw err;
    }
    c.name = name === undefined ? c.name : title; c.data = clean; c.rev += 1; c.updatedAt = new Date().toISOString();
    return JSON.parse(JSON.stringify(c));
  });
}
function deleteCanvas(engine, { projectId, id } = {}) {
  const p = engine.project(projectId);
  return engine.mutate(s => { if (s.canvases?.[p.id]) s.canvases[p.id] = s.canvases[p.id].filter(c => c.id !== id); return { ok: true }; });
}

// ---------- plugins ----------
const PLUGIN_ID = /^[a-z0-9][a-z0-9-]{1,48}$/;
const PLUGIN_FILES = ['manifest.json', 'main.js', 'styles.css'];
const pluginsDir = engine => path.join(engine.home, 'plugins');
function readManifest(dir) {
  const raw = fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8');
  if (raw.length > 20000) throw new Error('manifest.json demasiado grande');
  const m = JSON.parse(raw);
  if (!PLUGIN_ID.test(String(m.id || ''))) throw new Error('El id del plugin debe ser minúsculas, números y guiones');
  return { id: m.id, name: str(m.name || m.id, 80), version: str(m.version || '0.0.0', 20), description: str(m.description, 300), author: str(m.author, 80) };
}
function plugins(engine) {
  const dir = pluginsDir(engine), enabled = new Set(engine.state.settings.plugins || []), out = [];
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && PLUGIN_ID.test(d.name)).map(d => d.name); } catch { /* sin carpeta */ }
  for (const name of names.sort()) {
    try {
      const m = readManifest(path.join(dir, name));
      if (m.id !== name) continue;
      out.push({ ...m, enabled: enabled.has(m.id), styles: fs.existsSync(path.join(dir, name, 'styles.css')) });
    } catch (e) { out.push({ id: name, name, error: String(e.message).slice(0, 160), enabled: false }); }
  }
  return { dir, plugins: out, samples: samplePlugins() };
}
function setPlugin(engine, { id, enabled } = {}) {
  if (!PLUGIN_ID.test(String(id || ''))) throw new Error('Plugin no válido');
  if (enabled && !fs.existsSync(path.join(pluginsDir(engine), id, 'main.js'))) throw new Error('El plugin no tiene main.js');
  return engine.mutate(s => {
    const set = new Set(s.settings.plugins || []);
    if (enabled) set.add(id); else set.delete(id);
    s.settings.plugins = [...set].sort();
    return { id, enabled: !!enabled };
  });
}
// Copia solo manifest.json, main.js y styles.css (nada más, sin subcarpetas ni enlaces).
function installPlugin(engine, { from, sample } = {}) {
  let src;
  if (sample) {
    if (!PLUGIN_ID.test(String(sample))) throw new Error('Ejemplo no válido');
    src = path.join(__dirname, '..', 'examples', 'plugins', sample);
  } else {
    if (typeof from !== 'string' || !path.isAbsolute(from)) throw new Error('Indica la carpeta del plugin (ruta absoluta)');
    src = path.resolve(from);
  }
  if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) throw new Error('No se encontró la carpeta del plugin');
  const m = readManifest(src);
  const dest = path.join(pluginsDir(engine), m.id);
  fs.mkdirSync(dest, { recursive: true });
  for (const f of PLUGIN_FILES) {
    const file = path.join(src, f);
    if (!fs.existsSync(file)) continue;
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > 2_000_000) throw new Error(`${f} no es un archivo válido o pesa más de 2 MB`);
    fs.copyFileSync(file, path.join(dest, f));
  }
  if (!fs.existsSync(path.join(dest, 'main.js'))) throw new Error('El plugin no tiene main.js');
  return { ...m, installed: true };
}
function removePlugin(engine, { id } = {}) {
  if (!PLUGIN_ID.test(String(id || ''))) throw new Error('Plugin no válido');
  setPlugin(engine, { id, enabled: false });
  const dir = path.join(pluginsDir(engine), id);
  for (const f of PLUGIN_FILES) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* no estaba */ } }
  try { fs.rmdirSync(dir); } catch { /* quedan archivos ajenos: no se borran */ }
  return { ok: true };
}
function samplePlugins() {
  const dir = path.join(__dirname, '..', 'examples', 'plugins');
  try { return fs.readdirSync(dir).filter(n => PLUGIN_ID.test(n)).map(n => { try { return readManifest(path.join(dir, n)); } catch { return null; } }).filter(Boolean); } catch { return []; }
}
// Ruta del archivo de un plugin habilitado, o null. Lo usa el servidor para servirlo.
function pluginAsset(engine, id, file) {
  if (!PLUGIN_ID.test(id) || !['main.js', 'styles.css'].includes(file)) return null;
  if (!(engine.state.settings.plugins || []).includes(id)) return null;
  const full = path.join(pluginsDir(engine), id, file);
  try { const st = fs.lstatSync(full); return st.isFile() ? full : null; } catch { return null; }
}

// ---------- adjuntos (imágenes pegadas en notas) ----------
const IMAGE = { png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff], gif: [0x47, 0x49, 0x46, 0x38], webp: [0x52, 0x49, 0x46, 0x46] };
const attachDir = (engine, projectId) => path.join(engine.home, 'attachments', projectId);
function saveAttachment(engine, { projectId, data } = {}) {
  const p = engine.project(projectId);
  const m = String(data || '').match(/^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Solo se aceptan imágenes PNG, JPG, GIF o WebP');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3_000_000) throw new Error('La imagen supera 3 MB');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  if (!IMAGE[ext].every((b, i) => buf[i] === b)) throw new Error('El contenido no coincide con el tipo de imagen');
  const name = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) + '.' + ext;
  const dir = attachDir(engine, p.id);
  fs.mkdirSync(dir, { recursive: true });
  const full = path.join(dir, name);
  if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
  return { name, url: `/attachments/${p.id}/${name}` };
}
function attachmentPath(engine, projectId, name) {
  if (!/^[0-9a-f]{12}$/.test(projectId) || !/^[0-9a-f]{16}\.(png|jpg|gif|webp)$/.test(name)) return null;
  const full = path.join(attachDir(engine, projectId), name);
  try { return fs.lstatSync(full).isFile() ? full : null; } catch { return null; }
}

module.exports = { saveAttachment, attachmentPath, cleanCanvas, canvases, getCanvas, saveCanvas, deleteCanvas, plugins, setPlugin, installPlugin, removePlugin, pluginAsset };
