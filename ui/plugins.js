'use strict';
// Sentinel Fusion — plugins locales. Un plugin es una carpeta con manifest.json + main.js (+ styles.css opcional)
// en <datos de Sentinel>/plugins/<id>/. Solo se cargan los que el usuario activa. main.js llama a
// Sentinel.registerPlugin({ id, onload(api) { … }, onunload() { … } }).

const PLUG = { loaded: new Map(), commands: [], statusItems: new Map(), listeners: new Map(), settings: [] };
window.__pluginCommands = PLUG.commands;

function pluginApi(id) {
  const own = fn => (...a) => { try { return fn(...a); } catch (e) { console.warn(`[plugin ${id}]`, e); flash(`El plugin ${id} falló: ${e.message}`, true); } };
  return Object.freeze({
    id,
    version: () => state.version,
    // Comandos: aparecen en la paleta (Ctrl+K) con el nombre del plugin.
    addCommand: ({ id: cid, name, callback }) => { if (!name || typeof callback !== 'function') throw new Error('addCommand necesita name y callback'); PLUG.commands.push({ plugin: id, id: `${id}:${cid || name}`, label: String(name).slice(0, 120), run: own(callback) }); },
    // Texto en la barra de estado inferior. Devuelve { set(text), remove() }.
    addStatusItem: text => {
      const el = document.createElement('span'); el.className = 'plugin-status'; el.dataset.plugin = id; el.textContent = String(text ?? '');
      $('.status-right')?.prepend(el);
      const item = { set: t => { el.textContent = String(t ?? ''); }, remove: () => el.remove() };
      (PLUG.statusItems.get(id) || PLUG.statusItems.set(id, []).get(id)).push(el);
      return item;
    },
    // Recibe el elemento ya renderizado de la vista previa de una nota; puede añadir clases o elementos.
    registerMarkdownPostProcessor: fn => window.sentinelEditor.addPostProcessor((el, note) => own(fn)(el, note)),
    // Eventos: 'note-open', 'note-save', 'view', 'refresh'
    on: (event, fn) => { const h = e => own(fn)(e.detail); window.addEventListener('sf:' + event, h); (PLUG.listeners.get(id) || PLUG.listeners.set(id, []).get(id)).push(['sf:' + event, h]); },
    notice: msg => flash(String(msg).slice(0, 300)),
    // Datos: solo lo que la propia interfaz puede pedir al motor local.
    notes: {
      list: () => state.notes.map(n => ({ id: n.id, title: n.title, text: n.text, rev: n.rev, updatedAt: n.updatedAt })),
      create: async text => { const n = await api('addNote', { text, kind: 'note', agent: 'plugin:' + id }); window.dispatchEvent(new Event('sf:pluginchange')); return n; },
      update: async (noteId, text) => { const cur = state.notes.find(n => n.id === noteId); if (!cur) throw new Error('Nota inexistente'); const n = await api('updateNote', { id: noteId, text, expectedRev: cur.rev, agent: 'plugin:' + id }); Object.assign(cur, n); return n; },
      open: noteId => openNote(noteId),
      active: () => window.sentinelEditor.current()
    },
    files: {
      list: () => state.files.map(f => ({ file: f.file, studio: f.studio, lines: f.lines, symbols: (f.symbols || []).map(s => ({ name: s.name, line: s.line })) })),
      read: (file, opts = {}) => api('read', { file, ...opts }),
      open: (file, line) => openFile(file, true, line)
    },
    editor: { insert: text => window.sentinelEditor.insertAtCursor(String(text)), renderMarkdown: text => window.sentinelEditor.renderMd(String(text)) },
    // Sección propia dentro de Ajustes → Plugins.
    addSettings: (title, render) => { PLUG.settings.push({ plugin: id, title, render: own(render) }); renderPluginList(); }
  });
}

window.Sentinel = Object.freeze({
  registerPlugin(def) {
    if (!def || typeof def.id !== 'string' || typeof def.onload !== 'function') throw new Error('registerPlugin necesita id y onload');
    const pending = PLUG.pending;
    if (!pending || pending.id !== def.id) { console.warn('Plugin no esperado:', def.id); return; }
    PLUG.loaded.set(def.id, def);
    try { def.onload(pluginApi(def.id)); pending.resolve(); }
    catch (e) { pending.reject(e); }
  }
});

function loadPluginScript(p) {
  return new Promise((resolve, reject) => {
    PLUG.pending = { id: p.id, resolve, reject };
    if (p.styles) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `/plugins/${p.id}/styles.css`; l.dataset.plugin = p.id; document.head.append(l); }
    const s = document.createElement('script');
    s.src = `/plugins/${p.id}/main.js?v=${encodeURIComponent(p.version)}`; s.dataset.plugin = p.id;
    s.onerror = () => reject(new Error('no se pudo cargar main.js'));
    s.onload = () => setTimeout(() => reject(new Error('main.js no llamó a Sentinel.registerPlugin')), 0);
    document.head.append(s);
  });
}
let pluginInfo = null;
async function loadPlugins() {
  pluginInfo = await run('plugins', {}, true);
  if (!pluginInfo) return;
  for (const p of pluginInfo.plugins.filter(x => x.enabled && !x.error && !PLUG.loaded.has(x.id))) {
    try { await loadPluginScript(p); }
    catch (e) { flash(`Plugin ${p.name}: ${e.message}`, true); }
    finally { PLUG.pending = null; }
  }
  renderPluginList();
}
function unloadPlugin(id) {
  const def = PLUG.loaded.get(id);
  try { def?.onunload?.(); } catch (e) { console.warn(e); }
  PLUG.loaded.delete(id);
  for (let i = PLUG.commands.length - 1; i >= 0; i--) if (PLUG.commands[i].plugin === id) PLUG.commands.splice(i, 1);
  (PLUG.statusItems.get(id) || []).forEach(el => el.remove()); PLUG.statusItems.delete(id);
  (PLUG.listeners.get(id) || []).forEach(([ev, h]) => window.removeEventListener(ev, h)); PLUG.listeners.delete(id);
  PLUG.settings = PLUG.settings.filter(s => s.plugin !== id);
  $$(`[data-plugin="${CSS.escape(id)}"]`).forEach(el => el.remove());
}

function renderPluginList() {
  const box = $('#plugin-list');
  if (!box || !pluginInfo) return;
  $('#plugin-dir').textContent = pluginInfo.dir;
  box.innerHTML = pluginInfo.plugins.map(p => `<div class="plugin-row${p.error ? ' broken' : ''}"><div><strong>${esc(p.name)}</strong> <small>${esc(p.version || '')}${p.author ? ' · ' + esc(p.author) : ''}</small><p>${esc(p.error || p.description || '')}</p><div class="plugin-settings" data-settings-for="${esc(p.id)}"></div></div><div class="plugin-actions">${p.error ? '' : `<label class="switch"><input type="checkbox" data-plugin-toggle="${esc(p.id)}" ${p.enabled ? 'checked' : ''} aria-label="Activar ${esc(p.name)}"><span></span></label>`}<button class="text-link" data-plugin-remove="${esc(p.id)}">Quitar</button></div></div>`).join('') || '<p class="w-empty">No hay plugins instalados.</p>';
  for (const s of PLUG.settings) {
    const host = box.querySelector(`[data-settings-for="${CSS.escape(s.plugin)}"]`);
    if (!host) continue;
    const sec = document.createElement('div'); sec.className = 'plugin-settings-sec';
    const h = document.createElement('b'); h.textContent = s.title; sec.append(h);
    host.append(sec); s.render(sec);
  }
  const installed = new Set(pluginInfo.plugins.map(p => p.id));
  const samples = pluginInfo.samples.filter(s => !installed.has(s.id));
  $('#plugin-samples').innerHTML = samples.length ? `<div class="section-label">Incluidos con Sentinel</div>${samples.map(s => `<div class="plugin-row sample"><div><strong>${esc(s.name)}</strong><p>${esc(s.description)}</p></div><button class="secondary-button" data-plugin-sample="${esc(s.id)}">Instalar</button></div>`).join('')}` : '';
}
async function togglePlugin(id, enabled) {
  if (enabled) {
    const p = pluginInfo.plugins.find(x => x.id === id);
    if (!confirm(`¿Activar «${p?.name || id}»? Podrá leer y modificar tus notas y leer los archivos indexados.`)) { renderPluginList(); return; }
  }
  const r = await run('setPlugin', { id, enabled });
  if (!r) return renderPluginList();
  if (enabled) { await loadPlugins(); flash('Plugin activado.'); }
  else { unloadPlugin(id); pluginInfo = await run('plugins', {}, true); renderPluginList(); flash('Plugin desactivado.'); }
}

function pluginsInit() {
  $('#plugin-list').addEventListener('change', e => { const t = e.target.closest('[data-plugin-toggle]'); if (t) togglePlugin(t.dataset.pluginToggle, t.checked); });
  $('#plugin-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-plugin-remove]'); if (!b) return;
    if (!confirm('¿Quitar este plugin? Se borran sus archivos de la carpeta de plugins.')) return;
    unloadPlugin(b.dataset.pluginRemove);
    if (await run('removePlugin', { id: b.dataset.pluginRemove })) { pluginInfo = await run('plugins', {}, true); renderPluginList(); }
  });
  $('#plugin-samples').addEventListener('click', async e => {
    const b = e.target.closest('[data-plugin-sample]'); if (!b) return;
    if (await run('installPlugin', { sample: b.dataset.pluginSample })) { pluginInfo = await run('plugins', {}, true); renderPluginList(); flash('Instalado. Actívalo con el interruptor.'); }
  });
  $('#plugin-install').addEventListener('click', async () => {
    const from = $('#plugin-from').value.trim();
    if (!from) return flash('Indica la carpeta del plugin.', true);
    if (await run('installPlugin', { from })) { $('#plugin-from').value = ''; pluginInfo = await run('plugins', {}, true); renderPluginList(); flash('Instalado. Actívalo con el interruptor.'); }
  });
  $('#plugin-pick').addEventListener('click', async () => {
    if (window.sentinelDesktop?.pickFolder) { const f = await window.sentinelDesktop.pickFolder(); if (f) $('#plugin-from').value = f; }
    else flash('En el navegador, pega la ruta de la carpeta.');
  });
}
window.sentinelPlugins = { load: loadPlugins, render: renderPluginList, commands: () => PLUG.commands };
