'use strict';
// Sentinel Fusion — editor de notas (vista "Notas"). Sin dependencias.
// Markdown propio (sin librerías de terceros), [[enlaces]] con autocompletado, backlinks, menciones sin enlazar,
// esquema, etiquetas, marcadores, nota diaria, plantillas, imágenes pegadas, vista dividida y guardado automático
// con control de versión (si la nota cambió en otro lado no se pisa).

const W = { id: null, rev: 0, text: '', saved: '', title: '', mode: 'split', timer: null, saving: false, tag: '', tab: 'notes', side: 'links', conflict: null, popup: null, oldTitle: '' };
const MD_HOOKS = []; // post-procesadores de plugins: fn(container, note)

// ---------- utilidades ----------
const noteTitle = text => (String(text).match(/^#\s+(.+)$/m)?.[1] || String(text).split('\n').find(l => l.trim()) || 'Sin título').replace(/[#*_`[\]]/g, '').trim().slice(0, 140);
const norm = s => String(s || '').trim().toLowerCase();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nowTime = () => new Date().toTimeString().slice(0, 5);
const slug = s => norm(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
function bookmarks() { try { return JSON.parse(localStorage.getItem('sentinel.bookmarks.' + state.selected) || '[]'); } catch { return []; } }
function setBookmarks(list) { try { localStorage.setItem('sentinel.bookmarks.' + state.selected, JSON.stringify(list.slice(0, 200))); } catch { /* */ } }
function findNoteByTitle(t) { const k = norm(t); return state.notes.find(n => norm(n.title || noteTitle(n.text)) === k) || null; }
function findCodeFile(t) {
  const k = norm(t);
  return state.files.find(f => norm(f.studio) === k || norm(f.file) === k) || state.files.find(f => norm((f.studio || '').split('.').at(-1)) === k || norm(f.file.split('/').pop().replace(/\.\w+$/, '')) === k) || null;
}
// Fuera de bloques de código: para etiquetas y enlaces.
function proseOf(text) { return String(text).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, ''); }
const TAG_RE = /(^|[\s(])#((?=[\p{N}_/-]*\p{L})[\p{L}\p{N}_/-]+)/gu;
function tagsOf(text) { return [...new Set([...proseOf(text).matchAll(TAG_RE)].map(m => m[2].toLowerCase()))]; }
function linksOf(text) { return [...proseOf(text).matchAll(/!?\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g)].map(m => m[1].trim()); }

// ---------- Markdown → HTML (todo el texto pasa por esc) ----------
function inlineMd(src) {
  const codes = [];
  let s = String(src).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/!\[\[([^\]|]+?)(?:\|(\d+))?\]\]/g, (m, name, w) => {
    const n = name.trim();
    if (/^[0-9a-f]{16}\.(png|jpg|gif|webp)$/.test(n)) return `<img class="md-img" src="/attachments/${esc(state.selected)}/${n}" alt=""${w ? ` width="${w}"` : ''} loading="lazy">`;
    return `<a class="wikilink" data-wl="${n}">${n}</a>`;
  });
  s = s.replace(/\[\[([^\]|#]+)(#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (m, name, head, alias) => {
    const target = name.trim(), exists = findNoteByTitle(target) || findCodeFile(target);
    return `<a class="wikilink${exists ? '' : ' unresolved'}" data-wl="${target}"${head ? ` data-head="${head.slice(1)}"` : ''}>${alias ? alias : target + (head || '')}</a>`;
  });
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => /^\/attachments\/[0-9a-f]{12}\/[0-9a-f]{16}\.\w+$/.test(url) ? `<img class="md-img" src="${url}" alt="${alt}" loading="lazy">` : `<a href="${/^https:\/\//.test(url) ? url : '#'}" target="_blank" rel="noopener noreferrer">🖼 ${alt || url}</a>`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, url) => /^(https?:|mailto:)/i.test(url) ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${t}</a>` : t);
  s = s.replace(/(^|[\s(])(https:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (m, a, b) => `<strong>${a || b}</strong>`);
  s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)|(^|[^\w])_([^_\n]+)_(?!\w)/g, (m, p1, a, p2, b) => `${p1 ?? p2 ?? ''}<em>${a || b}</em>`);
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>').replace(/==([^=]+)==/g, '<mark>$1</mark>');
  s = s.replace(TAG_RE, (m, pre, tag) => `${pre}<a class="md-tag" data-tag="${tag.toLowerCase()}">#${tag}</a>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}
const CALLOUT = { note: 'Nota', info: 'Info', tip: 'Consejo', warning: 'Atención', danger: 'Peligro', bug: 'Bug', todo: 'Pendiente', question: 'Pregunta', success: 'Hecho', quote: 'Cita', example: 'Ejemplo', abstract: 'Resumen', important: 'Importante', caution: 'Cuidado' };
function renderMd(text, depth = 0) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const out = []; let i = 0;
  // Propiedades (frontmatter YAML), como en Obsidian
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) {
      const rows = lines.slice(1, end).map(l => l.match(/^([\w-]+):\s*(.*)$/)).filter(Boolean);
      if (rows.length) out.push(`<table class="md-props"><tbody>${rows.map(r => `<tr><th>${esc(r[1])}</th><td>${inlineMd(r[2])}</td></tr>`).join('')}</tbody></table>`);
      i = end + 1;
    }
  }
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^(\s*)(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      const body = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[2])) body.push(lines[i++]);
      i++;
      out.push(`<pre class="md-code"${fence[3] ? ` data-lang="${esc(fence[3])}"` : ''}><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { out.push(`<h${h[1].length} id="h-${slug(h[2])}" data-line="${i}">${inlineMd(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    const embed = line.match(/^!\[\[([^\]|#]+)\]\]\s*$/);
    if (embed && !/\.(png|jpg|gif|webp)$/.test(embed[1])) {
      const n = findNoteByTitle(embed[1]);
      out.push(n && depth < 1 ? `<div class="md-embed"><div class="md-embed-title"><a class="wikilink" data-wl="${esc(embed[1])}">${esc(embed[1])}</a></div>${renderMd(n.text, depth + 1)}</div>` : `<p>${inlineMd(line)}</p>`);
      i++; continue;
    }
    if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
      const c = body[0]?.match(/^\[!(\w+)\]([+-]?)\s*(.*)$/);
      if (c) {
        const type = c[1].toLowerCase(), title = c[3] || CALLOUT[type] || c[1];
        const fold = c[2] === '-' ? '' : ' open';
        out.push(`<details class="md-callout" data-callout="${esc(type)}"${c[2] ? fold : ' open'}><summary>${inlineMd(title)}</summary>${renderMd(body.slice(1).join('\n'), depth)}</details>`);
      } else out.push(`<blockquote>${renderMd(body.join('\n'), depth)}</blockquote>`);
      continue;
    }
    if (line.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] || '')) {
      const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(line); i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(`<div class="md-table"><table><thead><tr>${head.map(c => `<th>${inlineMd(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => `<td>${inlineMd(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      // Listas anidadas por sangría; las tareas guardan su línea para marcarlas desde la vista previa.
      const stack = []; let html = '';
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        const indent = m[1].replace(/\t/g, '    ').length, ordered = /\d/.test(m[2]);
        while (stack.length && indent < stack[stack.length - 1].indent) html += `</li></${stack.pop().tag}>`;
        if (!stack.length || indent > stack[stack.length - 1].indent) { const tag = ordered ? 'ol' : 'ul'; stack.push({ indent, tag }); html += `<${tag}>`; }
        else html += '</li>';
        const task = m[3].match(/^\[( |x|X)\]\s*(.*)$/);
        html += task ? `<li class="task${task[1] !== ' ' ? ' done' : ''}"><input type="checkbox" data-task="${i}"${task[1] !== ' ' ? ' checked' : ''} aria-label="Tarea"><span class="task-text">${inlineMd(task[2])}</span>` : `<li>${inlineMd(m[3])}`;
        i++;
      }
      while (stack.length) html += `</li></${stack.pop().tag}>`;
      out.push(html);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|~~~|\s*>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]);
    out.push(`<p>${para.map(inlineMd).join('<br>')}</p>`);
  }
  return out.join('');
}

// ---------- lista lateral ----------
function allTags() {
  const count = new Map();
  for (const n of state.notes) for (const t of tagsOf(n.text)) count.set(t, (count.get(t) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
function renderWriteSide() {
  const q = norm($('#w-search').value);
  const marks = bookmarks();
  $$('#w-tabs [data-wtab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.wtab === W.tab)));
  const box = $('#w-list');
  if (W.tab === 'tags') {
    box.innerHTML = allTags().map(([t, c]) => `<button class="w-item tag${W.tag === t ? ' active' : ''}" data-filter-tag="${esc(t)}"><span>#${esc(t)}</span><small>${c}</small></button>`).join('') || '<p class="w-empty">Aún no hay etiquetas. Escribe #algo en una nota.</p>';
    return;
  }
  let list = state.notes.map(n => ({ n, title: n.title || noteTitle(n.text) }));
  if (W.tab === 'marks') list = list.filter(x => marks.includes(x.n.id));
  if (W.tag) list = list.filter(x => tagsOf(x.n.text).some(t => t === W.tag || t.startsWith(W.tag + '/')));
  if (q) list = list.map(x => { const inTitle = norm(x.title).includes(q), inText = !inTitle && norm(x.n.text).includes(q); return (inTitle || inText) && { ...x, rank: inTitle ? 0 : 1 }; }).filter(Boolean).sort((a, b) => a.rank - b.rank);
  else list.sort((a, b) => String(b.n.updatedAt || b.n.date).localeCompare(String(a.n.updatedAt || a.n.date)));
  const snippet = t => { if (!q) return ''; const i = norm(t).indexOf(q); return i < 0 ? '' : esc(t.slice(Math.max(0, i - 30), i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length, i + q.length + 50)); };
  box.innerHTML = (W.tag ? `<div class="w-filter">#${esc(W.tag)} <button data-clear-tag aria-label="Quitar filtro">×</button></div>` : '') +
    (list.map(({ n, title }) => `<button class="w-item${n.id === W.id ? ' active' : ''}" data-open-note="${esc(n.id)}"><span class="w-title">${marks.includes(n.id) ? '★ ' : ''}${esc(title)}</span><small>${q ? snippet(n.text) : esc(formatDate(n.updatedAt || n.date))}${n.status === 'stale' ? ' · código cambió' : ''}</small></button>`).join('') || `<p class="w-empty">${W.tab === 'marks' ? 'Sin marcadores. Usa ☆ en una nota.' : q ? 'Nada coincide.' : 'Sin notas todavía. Crea la primera.'}</p>`);
}

// ---------- panel derecho ----------
function renderWriteRight() {
  $$('#w-right-tabs [data-wside]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.wside === W.side)));
  const box = $('#w-right');
  const title = noteTitle(W.text);
  if (W.side === 'outline') {
    const heads = [...W.text.split('\n').entries()].map(([i, l]) => [i, l.match(/^(#{1,6})\s+(.*)$/)]).filter(([, m]) => m);
    box.innerHTML = heads.map(([i, m]) => `<button class="w-out d${m[1].length}" data-goto-line="${i}">${esc(m[2])}</button>`).join('') || '<p class="w-empty">Sin encabezados. Usa # Título, ## Sección…</p>';
    return;
  }
  if (W.side === 'tags') {
    const t = tagsOf(W.text);
    box.innerHTML = t.map(x => `<button class="w-chip" data-filter-tag="${esc(x)}">#${esc(x)}</button>`).join('') || '<p class="w-empty">Esta nota no tiene etiquetas.</p>';
    return;
  }
  const k = norm(title);
  const others = state.notes.filter(n => n.id !== W.id);
  const back = others.filter(n => linksOf(n.text).some(l => norm(l) === k));
  const mentions = k.length >= 4 ? others.filter(n => !back.includes(n) && norm(proseOf(n.text)).includes(k)) : [];
  const outs = [...new Set(linksOf(W.text))];
  const ctx = n => { const line = n.text.split('\n').find(l => norm(l).includes(k)) || ''; return esc(line.trim().slice(0, 120)); };
  box.innerHTML = `<h4>Enlaces entrantes <span>${back.length}</span></h4>${back.map(n => `<button class="w-back" data-open-note="${esc(n.id)}"><b>${esc(n.title || noteTitle(n.text))}</b><small>${ctx(n)}</small></button>`).join('') || '<p class="w-empty">Ninguna nota enlaza aquí.</p>'}
    <h4>Menciones sin enlazar <span>${mentions.length}</span></h4>${mentions.map(n => `<div class="w-back"><button class="w-plain" data-open-note="${esc(n.id)}"><b>${esc(n.title || noteTitle(n.text))}</b><small>${ctx(n)}</small></button><button class="w-link-it" data-link-mention="${esc(n.id)}">Enlazar</button></div>`).join('') || '<p class="w-empty">Nada.</p>'}
    <h4>Enlaces salientes <span>${outs.length}</span></h4>${outs.map(l => { const n = findNoteByTitle(l), f = !n && findCodeFile(l); return `<button class="w-chip${n || f ? '' : ' unresolved'}" data-wl="${esc(l)}">${f ? '‹/› ' : ''}${esc(l)}</button>`; }).join('') || '<p class="w-empty">Sin enlaces. Escribe [[ para enlazar.</p>'}`;
}

// ---------- abrir, crear, guardar ----------
function openNote(id, { line } = {}) {
  const n = state.notes.find(x => x.id === id);
  if (!n) return;
  if (W.id && W.id !== id && W.text !== W.saved) saveNow();
  W.id = n.id; W.rev = n.rev; W.text = n.text; W.saved = n.text; W.oldTitle = noteTitle(n.text); W.conflict = null; W.listShown = false;
  if (state.view !== 'write') setView('write');
  $('#w-editor').value = n.text;
  paintWrite();
  if (line !== undefined) gotoLine(line);
  window.dispatchEvent(new CustomEvent('sf:note-open', { detail: { id: n.id, title: noteTitle(n.text) } }));
}
const L = s => (window.sfI18n ? window.sfI18n.tr(s) : s);
async function newNote(text = '# ' + L('Sin título') + '\n\n', select = true) {
  if (W.id && W.text !== W.saved) await saveNow();
  const n = await run('addNote', { text, kind: 'note', agent: 'user' });
  if (!n) return null;
  state.notes = [{ ...n, title: noteTitle(n.text) }, ...state.notes];
  openNote(n.id);
  if (select) { const ed = $('#w-editor'); const m = text.match(/^# (.+)$/m); if (m) { const s = text.indexOf(m[1]); ed.focus(); ed.setSelectionRange(s, s + m[1].length); } else ed.focus(); }
  return n;
}
function scheduleSave() {
  clearTimeout(W.timer);
  setSaveState('Sin guardar');
  W.timer = setTimeout(saveNow, 700);
}
function setSaveState(t, warn = false) { const el = $('#w-save'); el.textContent = t; el.classList.toggle('warn', warn); }
async function saveNow(force = false) {
  clearTimeout(W.timer);
  if (!W.id || W.saving || (!force && W.text === W.saved)) return;
  if (!W.text.trim()) { setSaveState('Vacía: no se guarda', true); return; }
  W.saving = true; const text = W.text, id = W.id;
  setSaveState('Guardando…');
  try {
    const n = await api('updateNote', { id, text, expectedRev: W.rev, agent: 'user' });
    const i = state.notes.findIndex(x => x.id === id);
    if (i >= 0) state.notes[i] = { ...state.notes[i], ...n, title: noteTitle(n.text) };
    if (W.id === id) { W.rev = n.rev; W.saved = text; }
    setSaveState('Guardado');
    const nt = noteTitle(text);
    if (W.id === id && norm(nt) !== norm(W.oldTitle)) offerRename(W.oldTitle, nt);
    window.dispatchEvent(new CustomEvent('sf:note-save', { detail: { id, title: nt } }));
  } catch (e) {
    if (e.code === 'CONFLICT') { W.conflict = true; setSaveState('Cambió en otro lado', true); showConflict(); }
    else setSaveState('Error al guardar', true), flash(e.message, true);
  } finally { W.saving = false; if (W.id === id && W.text !== W.saved && !W.conflict) scheduleSave(); }
  renderWriteSide();
}
function showConflict() {
  $('#w-banner').innerHTML = '<span>Esta nota cambió en otro lado (otra ventana, el móvil, Obsidian o un agente).</span><button data-conflict="reload">Ver la otra versión</button><button data-conflict="keep">Quedarme con la mía</button>';
  $('#w-banner').hidden = false;
}
async function resolveConflict(mode) {
  const notes = await run('notes', {}, true);
  if (!notes) return;
  state.notes = notes;
  const cur = notes.find(n => n.id === W.id);
  $('#w-banner').hidden = true; W.conflict = null;
  if (!cur) { flash('La nota ya no existe.', true); return; }
  if (mode === 'reload') { if (W.text !== cur.text) { try { await navigator.clipboard.writeText(W.text); flash('Tu versión quedó en el portapapeles.'); } catch { /* */ } } openNote(cur.id); }
  else { W.rev = cur.rev; saveNow(true); }
}
// Renombrar: si cambió el título y otras notas enlazan el anterior, ofrece actualizar esos enlaces (como Obsidian).
function offerRename(oldT, newT) {
  W.oldTitle = newT;
  if (!oldT || ['sin título', 'untitled'].includes(norm(oldT))) return;
  const re = new RegExp('\\[\\[' + oldT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\]|#])', 'gi');
  const hits = state.notes.filter(n => n.id !== W.id && re.test(n.text));
  if (!hits.length) return;
  $('#w-banner').innerHTML = `<span>Cambiaste el título. ${hits.length} nota(s) enlazan “${esc(oldT)}”.</span><button data-rename="yes">Actualizar enlaces</button><button data-rename="no">Dejar así</button>`;
  $('#w-banner').hidden = false;
  $('#w-banner').dataset.old = oldT; $('#w-banner').dataset.new = newT;
}
async function applyRename() {
  const oldT = $('#w-banner').dataset.old, newT = $('#w-banner').dataset.new;
  const re = new RegExp('\\[\\[' + oldT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\]|#])', 'gi');
  let done = 0;
  for (const n of state.notes.filter(n => n.id !== W.id && re.test(n.text))) {
    const r = await run('updateNote', { id: n.id, text: n.text.replace(re, '[[' + newT), expectedRev: n.rev, agent: 'user' }, true);
    if (r) { Object.assign(n, r, { title: noteTitle(r.text) }); done++; }
  }
  $('#w-banner').hidden = true;
  flash(`${done} enlace(s) actualizados.`);
  renderWriteRight();
}
async function deleteCurrent() {
  if (!W.id || !confirm('¿Eliminar esta nota? No se puede deshacer.')) return;
  const id = W.id;
  if (await run('deleteNote', { id })) { state.notes = state.notes.filter(n => n.id !== id); W.id = null; W.text = W.saved = ''; setBookmarks(bookmarks().filter(x => x !== id)); paintWrite(); }
}
function toggleBookmark() {
  if (!W.id) return;
  const list = bookmarks();
  setBookmarks(list.includes(W.id) ? list.filter(x => x !== W.id) : [W.id, ...list]);
  paintWrite();
}

// ---------- nota diaria y plantillas ----------
function templates() { return state.notes.filter(n => { const t = tagsOf(n.text); return t.includes('plantilla') || t.includes('template'); }); }
function fillTemplate(t, title) {
  return t.replace(/^.*#(?:plantilla|template)\b.*\n?/m, '').replace(/\{\{\s*date\s*\}\}|\{\{\s*fecha\s*\}\}/gi, today()).replace(/\{\{\s*time\s*\}\}|\{\{\s*hora\s*\}\}/gi, nowTime()).replace(/\{\{\s*title\s*\}\}|\{\{\s*titulo\s*\}\}/gi, title);
}
async function dailyNote() {
  const t = today();
  const found = findNoteByTitle(t);
  if (found) return openNote(found.id);
  const tpl = state.notes.find(n => ['plantilla diaria', 'daily template'].includes(norm(noteTitle(n.text))));
  const body = tpl ? fillTemplate(tpl.text.replace(/^#\s+.*\n?/, ''), t) : (window.sfI18n && window.sfI18n.lang === 'en' ? '\n## Tasks\n- [ ] \n\n## Notes\n' : '\n## Tareas\n- [ ] \n\n## Notas\n');
  await newNote(`# ${t}\n${body.startsWith('\n') ? '' : '\n'}${body}`, false);
  $('#w-editor').focus();
}
function insertTemplate() {
  const list = templates();
  if (!list.length) { flash('No hay plantillas. Crea una nota con la etiqueta #plantilla (puedes usar {{fecha}}, {{hora}} y {{titulo}}).'); return; }
  openPicker(list.map(n => ({ label: noteTitle(n.text), run: () => insertAtCursor(fillTemplate(n.text.replace(/^#\s+.*\n?/, ''), noteTitle(W.text))) })), 'Insertar plantilla');
}

// ---------- edición ----------
function insertAtCursor(text, selectFrom, selectTo) {
  const ed = $('#w-editor');
  ed.focus();
  const s = ed.selectionStart, e = ed.selectionEnd;
  ed.setRangeText(text, s, e, 'end');
  if (selectFrom !== undefined) ed.setSelectionRange(s + selectFrom, s + (selectTo ?? selectFrom));
  onEdit();
}
function wrap(before, after = before) {
  const ed = $('#w-editor'), s = ed.selectionStart, e = ed.selectionEnd, sel = ed.value.slice(s, e);
  ed.setRangeText(before + sel + after, s, e, 'select');
  ed.setSelectionRange(s + before.length, s + before.length + sel.length);
  onEdit();
}
function gotoLine(line) {
  const ed = $('#w-editor'), lines = ed.value.split('\n');
  const pos = lines.slice(0, line).reduce((a, l) => a + l.length + 1, 0);
  if (W.mode !== 'read') { ed.focus(); ed.setSelectionRange(pos, pos); ed.scrollTop = Math.max(0, line * parseFloat(getComputedStyle(ed).lineHeight) - ed.clientHeight / 3); }
  const h = $(`#w-preview [data-line="${line}"]`);
  h?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}
function onEdit() {
  W.text = $('#w-editor').value;
  if (W.id) scheduleSave();
  clearTimeout(W.paintTimer);
  W.paintTimer = setTimeout(() => { renderPreview(); renderWriteRight(); $('#w-title').textContent = noteTitle(W.text); updateCounts(); }, 120);
  autocomplete();
}
function updateCounts() {
  const words = (W.text.match(/[\p{L}\p{N}]+/gu) || []).length;
  $('#w-count').textContent = `${fmt(words)} palabras · ${fmt(W.text.length)} caracteres`;
}
function renderPreview() {
  const box = $('#w-preview');
  box.innerHTML = renderMd(W.text);
  for (const fn of MD_HOOKS) { try { fn(box, { id: W.id, title: noteTitle(W.text) }); } catch (e) { console.warn('plugin', e); } }
}
// Teclas como en Obsidian: listas que continúan solas, Tab para sangrar, atajos de formato.
function onKey(e) {
  const ed = e.target;
  if (W.popup && handlePopupKey(e)) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); return wrap('**'); }
  if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); return wrap('*'); }
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); return saveNow(true); }
  if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); return setMode(W.mode === 'read' ? 'split' : 'read'); }
  if (mod && e.key === 'Enter') { e.preventDefault(); return toggleTaskAtCursor(); }
  const s = ed.selectionStart, before = ed.value.slice(0, s), lineStart = before.lastIndexOf('\n') + 1, line = ed.value.slice(lineStart, ed.value.indexOf('\n', s) < 0 ? ed.value.length : ed.value.indexOf('\n', s));
  if (e.key === 'Enter' && !e.shiftKey && s === ed.selectionEnd) {
    const m = line.match(/^(\s*)([-*+]|(\d+)[.)])\s+(\[[ xX]\]\s+)?(.*)$/);
    if (m) {
      e.preventDefault();
      if (!m[5].trim() && s - lineStart >= line.length) { ed.setRangeText('', lineStart, lineStart + line.length, 'end'); onEdit(); return; }
      const bullet = m[3] ? `${Number(m[3]) + 1}${m[2].slice(-1)}` : m[2];
      return insertAtCursor(`\n${m[1]}${bullet} ${m[4] ? '[ ] ' : ''}`);
    }
  }
  if (e.key === 'Tab' && /^\s*([-*+]|\d+[.)])\s/.test(line)) {
    e.preventDefault();
    if (e.shiftKey) { const cut = line.match(/^( {1,2}|\t)/)?.[0].length || 0; if (cut) { ed.setRangeText('', lineStart, lineStart + cut, 'preserve'); ed.setSelectionRange(s - cut, s - cut); } }
    else { ed.setRangeText('  ', lineStart, lineStart, 'preserve'); ed.setSelectionRange(s + 2, s + 2); }
    return onEdit();
  }
  if (e.key === '[' && before.endsWith('[') && !mod) { e.preventDefault(); return insertAtCursor('[]]', 1); }
}
function toggleTaskAtCursor() {
  const ed = $('#w-editor'), s = ed.selectionStart;
  const lineNo = ed.value.slice(0, s).split('\n').length - 1;
  toggleTask(lineNo);
}
function toggleTask(lineNo) {
  const lines = W.text.split('\n'), l = lines[lineNo];
  if (!l) return;
  if (/\[ \]/.test(l)) lines[lineNo] = l.replace('[ ]', '[x]');
  else if (/\[[xX]\]/.test(l)) lines[lineNo] = l.replace(/\[[xX]\]/, '[ ]');
  else if (/^\s*[-*+]\s/.test(l)) lines[lineNo] = l.replace(/^(\s*[-*+]\s)/, '$1[ ] ');
  else return;
  const ed = $('#w-editor'), pos = ed.selectionStart;
  ed.value = lines.join('\n'); ed.setSelectionRange(pos, pos);
  onEdit();
}
async function onPaste(e) {
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (!item || !state.selected) return;
  e.preventDefault();
  const file = item.getAsFile();
  if (file.size > 3_000_000) return flash('La imagen supera 3 MB.', true);
  const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
  const res = await run('saveAttachment', { data });
  if (res) insertAtCursor(`![[${res.name}]]`);
}

// ---------- autocompletado de [[ ----------
function autocomplete() {
  const ed = $('#w-editor'), s = ed.selectionStart, before = ed.value.slice(0, s);
  const m = before.match(/\[\[([^\]\n|#]{0,60})$/);
  if (!m) return closePopup();
  const q = m[1].toLowerCase();
  const items = [
    ...state.notes.filter(n => n.id !== W.id).map(n => ({ label: n.title || noteTitle(n.text), hint: 'Nota' })),
    ...state.files.slice(0, 3000).map(f => ({ label: f.studio ? f.studio.split('.').at(-1) : f.file.split('/').pop().replace(/\.\w+$/, ''), hint: f.studio || f.file }))
  ];
  const scored = (q ? items.map(it => { const f = fuzzy(q, it.label); return f && { ...it, score: f.score + (it.hint === 'Nota' ? 3 : 0), hits: f.hits }; }).filter(Boolean).sort((a, b) => b.score - a.score) : items).slice(0, 8);
  if (q && !scored.some(x => norm(x.label) === q)) scored.push({ label: m[1], hint: 'Crear nota nueva', create: true });
  W.popup = { items: scored, index: 0, start: s - m[1].length };
  paintPopup();
}
function paintPopup() {
  const p = W.popup, box = $('#w-popup');
  if (!p || !p.items.length) return closePopup();
  box.innerHTML = p.items.map((it, i) => `<li role="option" aria-selected="${i === p.index}" class="${i === p.index ? 'active' : ''}" data-pi="${i}"><span>${marked(it.label, it.hits)}</span><small>${esc(it.hint)}</small></li>`).join('');
  box.hidden = false;
  const ed = $('#w-editor'), r = ed.getBoundingClientRect(), lines = ed.value.slice(0, ed.selectionStart).split('\n');
  const lh = parseFloat(getComputedStyle(ed).lineHeight) || 20;
  box.style.left = Math.min(r.width - 300, 14 + Math.min(lines.at(-1).length * 7.4, r.width - 320)) + 'px';
  box.style.top = Math.min(r.height - 40, (lines.length) * lh - ed.scrollTop + 18) + 'px';
}
function closePopup() { W.popup = null; const b = $('#w-popup'); if (b) b.hidden = true; }
function handlePopupKey(e) {
  const p = W.popup;
  if (e.key === 'ArrowDown') { e.preventDefault(); p.index = (p.index + 1) % p.items.length; paintPopup(); return true; }
  if (e.key === 'ArrowUp') { e.preventDefault(); p.index = (p.index - 1 + p.items.length) % p.items.length; paintPopup(); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickPopup(p.index); return true; }
  if (e.key === 'Escape') { e.preventDefault(); closePopup(); return true; }
  return false;
}
function pickPopup(i) {
  const p = W.popup, it = p?.items[i];
  if (!it) return;
  const ed = $('#w-editor'), s = ed.selectionStart, after = ed.value.slice(s);
  const close = after.startsWith(']]') ? 2 : 0;
  ed.setRangeText(it.label + ']]', p.start, s + close, 'end');
  closePopup(); onEdit();
}

// ---------- selector genérico (plantillas, etc.) ----------
function openPicker(items, title) {
  const box = $('#w-picker');
  box.innerHTML = `<div class="w-picker-box" role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${items.map((it, i) => `<button data-pick="${i}">${esc(it.label)}</button>`).join('')}<button class="w-picker-cancel" data-pick="-1">Cancelar</button></div>`;
  box.hidden = false;
  box.querySelector('[data-pick]')?.focus();
  box.onclick = e => { const b = e.target.closest('[data-pick]'); if (!b && e.target !== box) return; box.hidden = true; const i = Number(b?.dataset.pick ?? -1); if (i >= 0) items[i].run(); };
}

// ---------- pintar ----------
function setMode(mode) {
  W.mode = mode;
  try { localStorage.setItem('sentinel.writeMode', mode); } catch { /* */ }
  $('#w-body').dataset.mode = mode;
  $$('#w-modes [data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  if (mode !== 'read') $('#w-editor').focus();
}
function paintWrite() {
  const has = !!W.id;
  $('#w-doc').hidden = !has; $('#w-blank').hidden = has;
  if (!W.listShown) $('.write').classList.toggle('doc-open', has);
  $('#w-banner').hidden = !W.conflict;
  if (has) {
    $('#w-title').textContent = noteTitle(W.text);
    $('#w-star').textContent = bookmarks().includes(W.id) ? '★' : '☆';
    $('#w-star').setAttribute('aria-pressed', String(bookmarks().includes(W.id)));
    const n = state.notes.find(x => x.id === W.id);
    $('#w-meta').textContent = n ? `${NOTE_KIND_LABEL[n.kind] || 'Nota'} · r${n.rev} · ${n.agent || 'user'}${n.status === 'stale' ? ' · el código enlazado cambió' : ''}` : '';
    if (W.conflict) setSaveState('Cambió en otro lado', true);
    else setSaveState(W.text === W.saved ? 'Guardado' : 'Sin guardar');
    renderPreview(); updateCounts();
  }
  renderWriteSide(); renderWriteRight();
}
function renderWrite() {
  if (W.id && !state.notes.some(n => n.id === W.id)) { W.id = null; }
  const n = W.id && state.notes.find(x => x.id === W.id);
  // Llegó una versión más nueva (otra ventana, el móvil, Obsidian) y no hay cambios locales: se recarga sola.
  if (n && n.rev !== W.rev && W.text === W.saved) { W.rev = n.rev; W.text = W.saved = n.text; $('#w-editor').value = n.text; }
  paintWrite();
}

function editorInit() {
  try { W.mode = localStorage.getItem('sentinel.writeMode') || (matchMedia('(max-width: 760px)').matches ? 'source' : 'split'); } catch { /* */ }
  setMode(W.mode);
  const ed = $('#w-editor');
  ed.addEventListener('input', onEdit);
  ed.addEventListener('keydown', onKey);
  ed.addEventListener('paste', onPaste);
  ed.addEventListener('blur', () => setTimeout(closePopup, 150));
  ed.addEventListener('scroll', () => { if (W.mode !== 'split') return; const p = $('#w-preview'); p.scrollTop = (ed.scrollTop / Math.max(1, ed.scrollHeight - ed.clientHeight)) * (p.scrollHeight - p.clientHeight); });
  $('#w-popup').addEventListener('mousedown', e => { const li = e.target.closest('[data-pi]'); if (li) { e.preventDefault(); pickPopup(Number(li.dataset.pi)); } });
  $('#w-search').addEventListener('input', renderWriteSide);
  $('#w-back-list').addEventListener('click', () => { saveNow(); W.listShown = true; $('.write').classList.remove('doc-open'); renderWriteSide(); });
  $('#w-new').addEventListener('click', () => newNote());
  $('#w-daily').addEventListener('click', dailyNote);
  $('#w-blank-new').addEventListener('click', () => newNote());
  $('#w-blank-daily').addEventListener('click', dailyNote);
  $('#w-star').addEventListener('click', toggleBookmark);
  $('#w-delete').addEventListener('click', deleteCurrent);
  $('#w-template').addEventListener('click', insertTemplate);
  $$('#w-modes [data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $$('#w-tabs [data-wtab]').forEach(b => b.addEventListener('click', () => { W.tab = b.dataset.wtab; renderWriteSide(); }));
  $$('#w-right-tabs [data-wside]').forEach(b => b.addEventListener('click', () => { W.side = b.dataset.wside; renderWriteRight(); }));
  $('#w-export').addEventListener('click', () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([W.text], { type: 'text/markdown;charset=utf-8' }));
    a.download = (noteTitle(W.text).replace(/[^\p{L}\d _-]/gu, '_').slice(0, 80) || 'nota') + '.md'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  // Clics dentro de la vista previa y paneles: enlaces, etiquetas, tareas, menciones.
  $('#view-write').addEventListener('click', async e => {
    const t = e.target;
    const wl = t.closest('[data-wl]');
    if (wl) {
      e.preventDefault();
      const name = wl.dataset.wl, n = findNoteByTitle(name);
      if (n) return openNote(n.id);
      const f = findCodeFile(name);
      if (f) return openFile(f.file);
      return newNote(`# ${name}\n\n`, false); // enlace sin destino: se crea la nota, como en Obsidian
    }
    const tag = t.closest('[data-filter-tag]') || t.closest('[data-tag]');
    if (tag) { W.tag = tag.dataset.filterTag || tag.dataset.tag; W.tab = 'notes'; $('#w-search').value = ''; return renderWriteSide(); }
    if (t.closest('[data-clear-tag]')) { W.tag = ''; return renderWriteSide(); }
    const open = t.closest('[data-open-note]');
    if (open) return openNote(open.dataset.openNote);
    const goto = t.closest('[data-goto-line]');
    if (goto) return gotoLine(Number(goto.dataset.gotoLine));
    if (t.matches('[data-task]')) return toggleTask(Number(t.dataset.task));
    const link = t.closest('[data-link-mention]');
    if (link) {
      const n = state.notes.find(x => x.id === link.dataset.linkMention), title = noteTitle(W.text);
      if (!n) return;
      const i = norm(n.text).indexOf(norm(title));
      const text = n.text.slice(0, i) + '[[' + n.text.slice(i, i + title.length) + ']]' + n.text.slice(i + title.length);
      const r = await run('updateNote', { id: n.id, text, expectedRev: n.rev, agent: 'user' });
      if (r) { Object.assign(n, r); renderWriteRight(); flash('Mención enlazada.'); }
      return;
    }
    const cf = t.closest('[data-conflict]');
    if (cf) return resolveConflict(cf.dataset.conflict);
    const rn = t.closest('[data-rename]');
    if (rn) { if (rn.dataset.rename === 'yes') applyRename(); else $('#w-banner').hidden = true; }
  });
  window.addEventListener('sf:view', e => { if (e.detail === 'write') renderWrite(); });
  window.addEventListener('sf:refresh', () => { if (state.view === 'write') renderWrite(); });
  window.addEventListener('beforeunload', () => { if (W.id && W.text !== W.saved) saveNow(); });
}
window.openNote = openNote;
window.sentinelEditor = { openNote, newNote, dailyNote, insertAtCursor, renderMd, current: () => ({ id: W.id, title: noteTitle(W.text), text: W.text }), addPostProcessor: fn => MD_HOOKS.push(fn) };
