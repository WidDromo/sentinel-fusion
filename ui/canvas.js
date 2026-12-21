'use strict';
// Sentinel Fusion — Canvas. Formato JSON Canvas 1.0 (el .canvas de Obsidian): tarjetas de texto, notas,
// archivos de código, enlaces web y grupos, unidos con flechas. Ratón, teclado y táctil (pellizco para zoom).

const CV = { list: [], id: null, rev: 0, name: '', data: { nodes: [], edges: [] }, view: { x: 0, y: 0, z: 1 }, sel: null, timer: null, drag: null, editing: null, pointers: new Map(), dirty: false };
const CV_COLORS = { 1: '#e5484d', 2: '#f76b15', 3: '#ffc53d', 4: '#46a758', 5: '#0090ff', 6: '#8e4ec6' };
const cvId = () => Math.random().toString(16).slice(2, 10) + Math.random().toString(16).slice(2, 10);
const cvColor = c => (c ? CV_COLORS[c] || c : '');

async function loadCanvasList() {
  CV.list = (await run('canvases', {}, true)) || [];
  if (CV.id && !CV.list.some(c => c.id === CV.id)) { CV.id = null; CV.dirty = false; paintCanvasShell(); return; }
  // Cambió en otro lado (el móvil, otra ventana) y aquí no hay cambios sin guardar: se recarga.
  const mine = CV.list.find(c => c.id === CV.id);
  if (mine && mine.rev !== CV.rev && !CV.dirty && !CV.drag && !CV.editing) { openCanvas(CV.id); return; }
  renderCanvasList();
}
function renderCanvasList() {
  $('#cv-list').innerHTML = CV.list.map(c => `<button class="w-item${c.id === CV.id ? ' active' : ''}" data-cv-open="${esc(c.id)}"><span class="w-title">${esc(c.name)}</span><small>${c.nodes} tarjetas · ${esc(formatDate(c.updatedAt))}</small></button>`).join('') || '<p class="w-empty">Sin canvases. Crea uno para ordenar ideas, notas y código en un tablero.</p>';
}
async function openCanvas(id) {
  if (CV.dirty) await saveCanvasNow();
  const c = await run('getCanvas', { id });
  if (!c) return;
  CV.id = c.id; CV.rev = c.rev; CV.name = c.name; CV.data = c.data; CV.sel = null; CV.dirty = false; CV.listShown = false;
  $('#cv-name').value = c.name;
  paintCanvasShell();
  fitCanvas();
}
async function newCanvas() {
  const c = await run('saveCanvas', { name: 'Canvas ' + new Date().toLocaleDateString(window.sfI18n ? window.sfI18n.locale : 'es-CL'), data: { nodes: [{ id: cvId(), type: 'text', x: -150, y: -60, width: 300, height: 120, text: L('# Idea central\nDoble clic en el fondo para crear tarjetas. Arrastra desde los puntos para unirlas.') }], edges: [] } });
  if (!c) return;
  await loadCanvasList();
  openCanvas(c.id);
}
function cvChanged() {
  CV.dirty = true;
  $('#cv-save').textContent = 'Sin guardar';
  clearTimeout(CV.timer);
  CV.timer = setTimeout(saveCanvasNow, 600);
}
async function saveCanvasNow() {
  clearTimeout(CV.timer);
  if (!CV.id || !CV.dirty) return;
  CV.dirty = false;
  $('#cv-save').textContent = 'Guardando…';
  try {
    const c = await api('saveCanvas', { id: CV.id, name: $('#cv-name').value, data: CV.data, expectedRev: CV.rev });
    CV.rev = c.rev; $('#cv-save').textContent = 'Guardado';
    const item = CV.list.find(x => x.id === c.id); if (item) { item.name = c.name; item.nodes = c.data.nodes.length; item.updatedAt = c.updatedAt; renderCanvasList(); }
  } catch (e) {
    CV.dirty = true;
    if (e.code === 'CONFLICT') { $('#cv-save').textContent = 'Cambió en otro lado'; if (confirm('Este canvas cambió en otro lado (otra ventana o el móvil). ¿Cargar la otra versión? Si cancelas, se guardará la tuya encima.')) { CV.dirty = false; openCanvas(CV.id); } else { const cur = await run('getCanvas', { id: CV.id }, true); if (cur) { CV.rev = cur.rev; saveCanvasNow(); } } }
    else { $('#cv-save').textContent = 'Error'; flash(e.message, true); }
  }
}

// ---------- geometría ----------
const nodeById = id => CV.data.nodes.find(n => n.id === id);
function sidePoint(n, side) {
  switch (side) {
    case 'top': return [n.x + n.width / 2, n.y];
    case 'bottom': return [n.x + n.width / 2, n.y + n.height];
    case 'left': return [n.x, n.y + n.height / 2];
    default: return [n.x + n.width, n.y + n.height / 2];
  }
}
function bestSides(a, b) {
  const dx = (b.x + b.width / 2) - (a.x + a.width / 2), dy = (b.y + b.height / 2) - (a.y + a.height / 2);
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? ['right', 'left'] : ['left', 'right']) : (dy > 0 ? ['bottom', 'top'] : ['top', 'bottom']);
}
const OUT = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
function edgePath(e) {
  const a = nodeById(e.fromNode), b = nodeById(e.toNode);
  if (!a || !b) return null;
  const [fs, ts] = e.fromSide && e.toSide ? [e.fromSide, e.toSide] : bestSides(a, b);
  const p1 = sidePoint(a, e.fromSide || fs), p2 = sidePoint(b, e.toSide || ts);
  const d = Math.max(40, Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 3);
  const o1 = OUT[e.fromSide || fs], o2 = OUT[e.toSide || ts];
  return { d: `M${p1[0]},${p1[1]} C${p1[0] + o1[0] * d},${p1[1] + o1[1] * d} ${p2[0] + o2[0] * d},${p2[1] + o2[1] * d} ${p2[0]},${p2[1]}`, mid: [(p1[0] + p2[0]) / 2 + (o1[0] + o2[0]) * d / 4, (p1[1] + p2[1]) / 2 + (o1[1] + o2[1]) * d / 4] };
}
function toWorld(clientX, clientY) {
  const r = $('#cv-board').getBoundingClientRect();
  return [(clientX - r.left - CV.view.x) / CV.view.z, (clientY - r.top - CV.view.y) / CV.view.z];
}
function applyView() {
  $('#cv-world').style.transform = `translate(${CV.view.x}px,${CV.view.y}px) scale(${CV.view.z})`;
  $('#cv-zoom').textContent = Math.round(CV.view.z * 100) + ' %';
  $('#cv-board').style.backgroundPosition = `${CV.view.x}px ${CV.view.y}px`;
  $('#cv-board').style.backgroundSize = `${24 * CV.view.z}px ${24 * CV.view.z}px`;
}
function fitCanvas() {
  const ns = CV.data.nodes, r = $('#cv-board').getBoundingClientRect();
  if (!ns.length || !r.width) { CV.view = { x: r.width / 2, y: r.height / 2, z: 1 }; return applyView(); }
  const minX = Math.min(...ns.map(n => n.x)), minY = Math.min(...ns.map(n => n.y)), maxX = Math.max(...ns.map(n => n.x + n.width)), maxY = Math.max(...ns.map(n => n.y + n.height));
  const z = Math.max(0.1, Math.min(1.5, Math.min((r.width - 80) / (maxX - minX || 1), (r.height - 80) / (maxY - minY || 1))));
  CV.view = { z, x: r.width / 2 - (minX + maxX) / 2 * z, y: r.height / 2 - (minY + maxY) / 2 * z };
  applyView();
}
function zoomAt(factor, cx, cy) {
  const r = $('#cv-board').getBoundingClientRect();
  const px = cx ?? r.left + r.width / 2, py = cy ?? r.top + r.height / 2;
  const [wx, wy] = toWorld(px, py);
  CV.view.z = Math.max(0.1, Math.min(3, CV.view.z * factor));
  CV.view.x = px - r.left - wx * CV.view.z; CV.view.y = py - r.top - wy * CV.view.z;
  applyView();
}

// ---------- pintar ----------
function nodeBody(n) {
  if (n.type === 'text') return `<div class="cv-md md">${window.sentinelEditor ? sentinelEditor.renderMd(n.text || '') : esc(n.text || '')}</div>`;
  if (n.type === 'link') return `<div class="cv-link"><b>🔗 Enlace</b><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.url)}</a></div>`;
  if (n.type === 'group') return '';
  const title = String(n.file || '').replace(/^Memoria\//, '').replace(/\.md$/, '');
  const note = state.notes.find(x => (x.title || '').toLowerCase() === title.toLowerCase());
  if (note) return `<div class="cv-file-head" data-cv-note="${esc(note.id)}">📝 ${esc(note.title)}</div><div class="cv-md md">${sentinelEditor.renderMd(note.text.replace(/^#\s+.*\n?/, ''))}</div>`;
  const code = state.files.find(f => f.file === n.file || f.studio === n.file);
  if (code) return `<div class="cv-file-head" data-cv-file="${esc(code.file)}">‹/› ${esc(code.studio || code.file)}</div><div class="cv-code">${fmt(code.lines)} líneas · ${code.symbols.slice(0, 6).map(s => esc(s.name)).join(', ')}</div>`;
  return `<div class="cv-file-head missing">${esc(n.file)}</div><div class="cv-code">No encontrado en este proyecto</div>`;
}
function paintCanvas() {
  const world = $('#cv-nodes');
  const groups = CV.data.nodes.filter(n => n.type === 'group'), rest = CV.data.nodes.filter(n => n.type !== 'group');
  const order = [...groups, ...rest];
  world.innerHTML = order.map(n => `<div class="cv-node cv-${n.type}${n.color ? ' tinted' : ''}${CV.sel?.node === n.id ? ' selected' : ''}" data-node="${esc(n.id)}" tabindex="0">${n.type === 'group' ? `<div class="cv-group-label">${esc(n.label || 'Grupo')}</div>` : `<div class="cv-inner">${nodeBody(n)}</div>`}${['top', 'right', 'bottom', 'left'].map(s => `<span class="cv-handle ${s}" data-handle="${s}"></span>`).join('')}<span class="cv-resize" data-resize></span></div>`).join('');
  // Posición y color por CSSOM: la CSP de la app bloquea atributos style escritos en el HTML.
  world.querySelectorAll('.cv-node').forEach((el, i) => {
    const n = order[i];
    Object.assign(el.style, { left: n.x + 'px', top: n.y + 'px', width: n.width + 'px', height: n.height + 'px' });
    if (n.color) el.style.setProperty('--cv', cvColor(n.color));
  });
  paintEdges();
}
function paintEdges(temp) {
  const svg = $('#cv-edges');
  let html = '<defs><marker id="cv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>';
  for (const e of CV.data.edges) {
    const p = edgePath(e); if (!p) continue;
    const sel = CV.sel?.edge === e.id;
    html += `<g class="cv-edge${sel ? ' selected' : ''}" data-edge="${esc(e.id)}"><path class="hit" d="${p.d}"/><path class="line" d="${p.d}"${e.color ? ` stroke="${esc(cvColor(e.color))}"` : ''} ${e.toEnd !== 'none' ? 'marker-end="url(#cv-arrow)"' : ''} ${e.fromEnd === 'arrow' ? 'marker-start="url(#cv-arrow)"' : ''}/>${e.label ? `<text x="${p.mid[0]}" y="${p.mid[1]}">${esc(e.label)}</text>` : ''}</g>`;
  }
  if (temp) html += `<path class="cv-temp" d="M${temp[0]},${temp[1]} L${temp[2]},${temp[3]}"/>`;
  svg.innerHTML = html;
}
function paintCanvasShell() {
  const has = !!CV.id;
  $('#cv-doc').hidden = !has; $('#cv-blank').hidden = has;
  if (!CV.listShown) $('.canvas-shell').classList.toggle('doc-open', has);
  renderCanvasList();
  if (has) { paintCanvas(); applyView(); $('#cv-save').textContent = 'Guardado'; }
}

// ---------- edición ----------
function addNode(n, edit = false) {
  CV.data.nodes.push({ id: cvId(), width: 280, height: 140, ...n });
  CV.sel = { node: CV.data.nodes.at(-1).id };
  paintCanvas(); cvChanged();
  if (edit) startEdit(CV.sel.node);
}
function centerWorld() { const r = $('#cv-board').getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); }
function startEdit(id) {
  const n = nodeById(id); if (!n || (n.type !== 'text' && n.type !== 'group')) return;
  CV.editing = id;
  const el = $(`#cv-nodes [data-node="${CSS.escape(id)}"]`);
  if (n.type === 'group') { const v = prompt('Nombre del grupo', n.label || ''); CV.editing = null; if (v !== null) { n.label = v.slice(0, 200); paintCanvas(); cvChanged(); } return; }
  el.querySelector('.cv-inner').innerHTML = `<textarea class="cv-edit" aria-label="Texto de la tarjeta">${esc(n.text || '')}</textarea>`;
  const ta = el.querySelector('textarea');
  ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  ta.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) ta.blur(); });
  ta.addEventListener('pointerdown', e => e.stopPropagation());
  ta.addEventListener('blur', () => { n.text = ta.value; CV.editing = null; paintCanvas(); cvChanged(); });
}
function deleteSelection() {
  if (!CV.sel) return;
  if (CV.sel.node) { const id = CV.sel.node; CV.data.nodes = CV.data.nodes.filter(n => n.id !== id); CV.data.edges = CV.data.edges.filter(e => e.fromNode !== id && e.toNode !== id); }
  if (CV.sel.edge) CV.data.edges = CV.data.edges.filter(e => e.id !== CV.sel.edge);
  CV.sel = null; paintCanvas(); cvChanged();
}
function setColor(c) {
  const t = CV.sel?.node ? nodeById(CV.sel.node) : CV.sel?.edge ? CV.data.edges.find(e => e.id === CV.sel.edge) : null;
  if (!t) return flash('Selecciona una tarjeta o una flecha.');
  if (c) t.color = c; else delete t.color;
  paintCanvas(); cvChanged();
}
function nodesInside(g) { return CV.data.nodes.filter(n => n !== g && n.type !== 'group' && n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height); }

// ---------- punteros: mover, redimensionar, unir, desplazar, pellizcar ----------
function onDown(e) {
  if (CV.editing) return;
  CV.pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (CV.pointers.size === 2) { const [a, b] = [...CV.pointers.values()]; CV.drag = { type: 'pinch', dist: Math.hypot(a[0] - b[0], a[1] - b[1]), z: CV.view.z }; return; }
  const t = e.target, nodeEl = t.closest('[data-node]'), edgeEl = t.closest('[data-edge]');
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  $('#cv-board').setPointerCapture(e.pointerId);
  if (t.dataset.handle && nodeEl) { CV.drag = { type: 'link', from: nodeEl.dataset.node, side: t.dataset.handle }; return; }
  if (t.dataset.resize !== undefined && nodeEl) { const n = nodeById(nodeEl.dataset.node); CV.drag = { type: 'resize', n, w: n.width, h: n.height, sx: wx, sy: wy }; return; }
  if (nodeEl) {
    const n = nodeById(nodeEl.dataset.node);
    CV.sel = { node: n.id };
    const kids = n.type === 'group' ? nodesInside(n).map(k => [k, k.x, k.y]) : [];
    CV.drag = { type: 'move', n, ox: n.x, oy: n.y, sx: wx, sy: wy, kids, moved: false };
    $$('#cv-nodes .selected').forEach(x => x.classList.remove('selected')); nodeEl.classList.add('selected');
    return;
  }
  if (edgeEl) { CV.sel = { edge: edgeEl.dataset.edge }; paintEdges(); $$('#cv-nodes .selected').forEach(x => x.classList.remove('selected')); return; }
  CV.sel = null; $$('#cv-nodes .selected').forEach(x => x.classList.remove('selected')); paintEdges();
  CV.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: CV.view.x, vy: CV.view.y };
}
function onMove(e) {
  if (!CV.drag) return;
  if (CV.pointers.has(e.pointerId)) CV.pointers.set(e.pointerId, [e.clientX, e.clientY]);
  const d = CV.drag;
  if (d.type === 'pinch' && CV.pointers.size === 2) {
    const [a, b] = [...CV.pointers.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
    zoomAt((d.z * dist / d.dist) / CV.view.z, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return;
  }
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  if (d.type === 'pan') { CV.view.x = d.vx + e.clientX - d.sx; CV.view.y = d.vy + e.clientY - d.sy; applyView(); }
  if (d.type === 'move') {
    const dx = wx - d.sx, dy = wy - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
    const snap = v => e.altKey ? v : Math.round(v / 10) * 10;
    d.n.x = snap(d.ox + dx); d.n.y = snap(d.oy + dy);
    for (const [k, x, y] of d.kids) { k.x = snap(x + dx); k.y = snap(y + dy); }
    for (const n of [d.n, ...d.kids.map(k => k[0])]) { const el = $(`#cv-nodes [data-node="${CSS.escape(n.id)}"]`); if (el) { el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; } }
    paintEdges();
  }
  if (d.type === 'resize') {
    d.n.width = Math.max(80, Math.round((d.w + wx - d.sx) / 10) * 10); d.n.height = Math.max(50, Math.round((d.h + wy - d.sy) / 10) * 10);
    const el = $(`#cv-nodes [data-node="${CSS.escape(d.n.id)}"]`); el.style.width = d.n.width + 'px'; el.style.height = d.n.height + 'px';
    paintEdges();
  }
  if (d.type === 'link') { const a = nodeById(d.from), p = sidePoint(a, d.side); paintEdges([p[0], p[1], wx, wy]); }
}
function onUp(e) {
  CV.pointers.delete(e.pointerId);
  const d = CV.drag; CV.drag = null;
  if (!d) return;
  if (d.type === 'move' && d.moved) cvChanged();
  if (d.type === 'resize') cvChanged();
  if (d.type === 'link') {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node]');
    if (el && el.dataset.node !== d.from) {
      const b = nodeById(el.dataset.node), [wx, wy] = toWorld(e.clientX, e.clientY);
      const sides = { top: Math.abs(wy - b.y), bottom: Math.abs(wy - b.y - b.height), left: Math.abs(wx - b.x), right: Math.abs(wx - b.x - b.width) };
      const toSide = Object.entries(sides).sort((x, y) => x[1] - y[1])[0][0];
      CV.data.edges.push({ id: cvId(), fromNode: d.from, fromSide: d.side, toNode: b.id, toSide, toEnd: 'arrow' });
      cvChanged();
    } else if (!el) {
      // Soltar en el vacío crea una tarjeta nueva ya unida, como en Obsidian.
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const n = { id: cvId(), type: 'text', text: '', x: Math.round(wx - 140), y: Math.round(wy - 40), width: 280, height: 120 };
      CV.data.nodes.push(n);
      CV.data.edges.push({ id: cvId(), fromNode: d.from, fromSide: d.side, toNode: n.id, toEnd: 'arrow' });
      CV.sel = { node: n.id }; paintCanvas(); cvChanged(); startEdit(n.id); return;
    }
    paintEdges();
  }
}
function onDbl(e) {
  const nodeEl = e.target.closest('[data-node]'), edgeEl = e.target.closest('[data-edge]');
  if (nodeEl) {
    const n = nodeById(nodeEl.dataset.node);
    const note = e.target.closest('[data-cv-note]'), file = e.target.closest('[data-cv-file]');
    if (note) return openNote(note.dataset.cvNote);
    if (file) return openFile(file.dataset.cvFile);
    return startEdit(n.id);
  }
  if (edgeEl) { const ed = CV.data.edges.find(x => x.id === edgeEl.dataset.edge); const v = prompt('Etiqueta de la flecha', ed.label || ''); if (v !== null) { if (v) ed.label = v.slice(0, 200); else delete ed.label; paintEdges(); cvChanged(); } return; }
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  addNode({ type: 'text', text: '', x: Math.round(wx - 140), y: Math.round(wy - 60) }, true);
}
function pickNote() {
  if (!state.notes.length) return flash('Aún no hay notas.');
  const [cx, cy] = centerWorld();
  openPicker(state.notes.slice(0, 200).map(n => ({ label: n.title || 'Sin título', run: () => addNode({ type: 'file', file: `Memoria/${n.title || 'Sin título'}.md`, x: Math.round(cx - 160), y: Math.round(cy - 100), width: 320, height: 220 }) })), 'Añadir nota al canvas');
}
function pickFile() {
  const q = prompt('Archivo de código (nombre o parte de la ruta)');
  if (!q) return;
  const hit = state.files.map(f => ({ f, s: fuzzy(q.toLowerCase(), f.studio || f.file) })).filter(x => x.s).sort((a, b) => b.s.score - a.s.score)[0];
  if (!hit) return flash('No se encontró ese archivo.', true);
  const [cx, cy] = centerWorld();
  addNode({ type: 'file', file: hit.f.studio || hit.f.file, x: Math.round(cx - 150), y: Math.round(cy - 50), width: 300, height: 110 });
}
function exportCanvas() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(CV.data, null, '\t')], { type: 'application/json' }));
  a.download = ($('#cv-name').value.replace(/[^\p{L}\d _-]/gu, '_') || 'canvas') + '.canvas'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function importCanvas(file) {
  if (file.size > 4_000_000) return flash('El archivo es demasiado grande.', true);
  let data; try { data = JSON.parse(await file.text()); } catch { return flash('No es un .canvas válido.', true); }
  const c = await run('saveCanvas', { name: file.name.replace(/\.canvas$/i, ''), data });
  if (c) { await loadCanvasList(); openCanvas(c.id); flash('Canvas importado.'); }
}

function canvasInit() {
  const board = $('#cv-board');
  board.addEventListener('pointerdown', onDown);
  board.addEventListener('pointermove', onMove);
  board.addEventListener('pointerup', onUp);
  board.addEventListener('pointercancel', onUp);
  board.addEventListener('dblclick', onDbl);
  board.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || e.metaKey || !e.shiftKey) zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); else { CV.view.x -= e.deltaY; applyView(); } }, { passive: false });
  board.addEventListener('keydown', e => {
    if (CV.editing) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && CV.sel) { e.preventDefault(); deleteSelection(); }
    if (e.key === 'Enter' && CV.sel?.node) { e.preventDefault(); startEdit(CV.sel.node); }
  });
  $('#cv-new').addEventListener('click', newCanvas);
  $('#cv-back-list').addEventListener('click', () => { saveCanvasNow(); CV.listShown = true; $('.canvas-shell').classList.remove('doc-open'); });
  $('#cv-blank-new').addEventListener('click', newCanvas);
  $('#cv-list').addEventListener('click', e => { const b = e.target.closest('[data-cv-open]'); if (b) openCanvas(b.dataset.cvOpen); });
  $('#cv-name').addEventListener('input', cvChanged);
  $('#cv-add-text').addEventListener('click', () => { const [x, y] = centerWorld(); addNode({ type: 'text', text: '', x: Math.round(x - 140), y: Math.round(y - 60) }, true); });
  $('#cv-add-note').addEventListener('click', pickNote);
  $('#cv-add-file').addEventListener('click', pickFile);
  $('#cv-add-link').addEventListener('click', () => { const u = prompt('Dirección web (https://…)'); if (!u) return; if (!/^https?:\/\//i.test(u)) return flash('Debe empezar por https://', true); const [x, y] = centerWorld(); addNode({ type: 'link', url: u, x: Math.round(x - 150), y: Math.round(y - 40), width: 300, height: 90 }); });
  $('#cv-add-group').addEventListener('click', () => { const [x, y] = centerWorld(); const n = { type: 'group', label: 'Grupo', x: Math.round(x - 300), y: Math.round(y - 200), width: 600, height: 400 }; CV.data.nodes.unshift({ id: cvId(), ...n }); paintCanvas(); cvChanged(); });
  $('#cv-fit').addEventListener('click', fitCanvas);
  $('#cv-zin').addEventListener('click', () => zoomAt(1.2));
  $('#cv-zout').addEventListener('click', () => zoomAt(1 / 1.2));
  $('#cv-del').addEventListener('click', deleteSelection);
  $('#cv-colors').addEventListener('click', e => { const b = e.target.closest('[data-color]'); if (b) setColor(b.dataset.color); });
  $('#cv-export').addEventListener('click', exportCanvas);
  $('#cv-import').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importCanvas(f); });
  $('#cv-remove').addEventListener('click', async () => { if (!CV.id || !confirm('¿Eliminar este canvas? No se puede deshacer.')) return; if (await run('deleteCanvas', { id: CV.id })) { CV.id = null; await loadCanvasList(); paintCanvasShell(); } });
  window.addEventListener('sf:view', e => { if (e.detail === 'canvas') { loadCanvasList(); paintCanvasShell(); if (CV.id) requestAnimationFrame(applyView); } });
  window.addEventListener('sf:refresh', () => { if (state.view === 'canvas') loadCanvasList(); });
  window.addEventListener('beforeunload', () => { if (CV.dirty) saveCanvasNow(); });
}
window.sentinelCanvas = { open: openCanvas, create: newCanvas };
