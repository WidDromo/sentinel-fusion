'use strict';
// Sentinel Fusion — interfaz (v0.2). Sin dependencias; habla con el motor local por POST /api.

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const LOCALE = (window.sfI18n && window.sfI18n.locale) || 'es-CL';
const fmt = n => new Intl.NumberFormat(LOCALE).format(n || 0);
const formatDate = s => { try { return new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(s)); } catch { return '—'; } };
// Prioridad: "Reducir animaciones" de la app > "Animar aunque el sistema las desactive" > preferencia del sistema.
const systemReducesMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const prefersReducedMotion = () => document.body.classList.contains('reduce-motion') || (!document.body.classList.contains('motion-on') && systemReducesMotion());

const views = { graph: 'Grafo', overview: 'Resumen', files: 'Archivos', contracts: 'Verificación', write: 'Notas', canvas: 'Canvas', notes: 'Memoria', cost: 'Contexto', agents: 'Agentes', settings: 'Ajustes' };
const CATEGORY_LABEL = { folder: 'Carpeta', code: 'Código', docs: 'Documentación', config: 'Configuración', data: 'Datos', ui: 'Interfaz', luau: 'Luau', symbol: 'Símbolo' };
const SEV_LABEL = { blocker: 'Bloqueante', major: 'Importante', minor: 'Menor' };
const STATUS_LABEL = { passed: 'Aprobada', failed: 'Incumplida', unknown: 'Sin evidencia', stale: 'Desactualizada' };
const REASON_LABEL = { 'never-checked': 'nunca comprobada', 'input-changed': 'el archivo cambió desde la última comprobación', 'file-removed': 'el archivo ya no existe', 'file-appeared': 'el archivo apareció', 'file-missing': 'archivo ausente', 'hash-differs-from-baseline': 'el archivo difiere de la versión protegida', 'forbidden-pattern-present': 'aparece el patrón prohibido', 'required-pattern-absent': 'falta el patrón requerido' };
const KIND_LABEL = { contains: 'debe contener', not_contains: 'no debe contener', regex: 'debe cumplir regex', not_regex: 'no debe cumplir regex', unchanged: 'no debe cambiar', exists: 'debe existir' };
const RISK_LABEL = { low: 'Riesgo bajo', medium: 'Riesgo medio', high: 'Riesgo alto' };
const NOTE_KIND_LABEL = { note: 'Nota', decision: 'Decisión', risk: 'Riesgo', state: 'Estado', evidence: 'Evidencia' };

let state = { view: 'graph', projects: [], selected: null, version: '', stats: {}, graph: { nodes: [], edges: [] }, files: [], contracts: [], notes: [], analytics: { runs: [], summary: {} }, settings: {}, file: null, graphTypes: new Set(['folder', 'file', 'symbol','note']) };
let graphMain = null, graphMini = null, toastTimer = null, activityDepth = 0;

// ---------- red y estados ----------
async function api(action, args = {}) {
  if (window.__sentinelOffline) return window.__sentinelOffline(action, args);
  const response = await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, args }) });
  const json = await response.json();
  if (!json.ok) { const err = new Error(json.error || 'Error local'); err.code = json.code; throw err; }
  return json.data;
}
async function run(action, args = {}, quiet = false) {
  try { return await api(action, args); }
  catch (e) { if (!quiet) flash(e.message, true); console.error(action, e); return null; }
}
function flash(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), isError ? 6000 : 3500);
}
function status(msg) { $('#status-message').textContent = msg; }

// Actividad real (indexando, verificando, buscando): única fuente de animación de la interfaz.
async function withActivity(kind, label, fn) {
  activityDepth++;
  document.body.dataset.activity = kind;
  $('#main-content').setAttribute('aria-busy', 'true');
  status(label);
  graphMain?.setActive(true); graphMini?.setActive(true);
  try { return await fn(); }
  finally {
    if (--activityDepth <= 0) {
      activityDepth = 0;
      document.body.dataset.activity = 'idle';
      $('#main-content').setAttribute('aria-busy', 'false');
      graphMain?.setActive(false); graphMini?.setActive(false);
      status('Listo · ' + (current()?.name || ''));
    }
  }
}

// ---------- navegación ----------
function setView(name) {
  if (!views[name]) return;
  state.view = name;
  $$('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'view-' + name));
  $$('[data-view]').forEach(btn => { const on = btn.dataset.view === name; btn.classList.toggle('active', on); if (btn.classList.contains('rail-button')) btn.setAttribute('aria-current', on ? 'page' : 'false'); });
  $('#breadcrumb-view').textContent = views[name];
  if (name === 'graph') { graphMain?.resize(); graphMain?.requestDraw(); }
  if (name === 'overview') { graphMini?.resize(); graphMini?.requestDraw(); }
  if (name === 'files') renderFiles();
  if (name === 'contracts') renderContracts();
  if (name === 'notes') renderNotes();
  if (name === 'cost') renderAnalytics();
  if (name === 'agents') { renderAgentSetup(); renderAgentActivity(); }
  startAgentPolling(name === 'agents');
  if (name === 'settings') { window.sentinelPlugins?.render(); renderLan(); }
  document.body.dataset.view = name;
  window.dispatchEvent(new CustomEvent('sf:view', { detail: name }));
  const heading = $(`#view-${name} h1`);
  if (heading) { heading.setAttribute('tabindex', '-1'); }
}


// ---------- Vista Agentes ----------
const AGENT_HINTS = {
  claude: 'Ejecútalo en una terminal dentro de la carpeta del proyecto (queda solo para ese proyecto). Añade --scope user después de add para tenerlo en todos.',
  mcpJson: 'O guarda esto como .mcp.json en la raíz del proyecto (solo ese proyecto). Claude Code pedirá aprobarlo al abrirlo.',
  codex: 'Añádelo a ~/.codex/config.toml. Sin MCP, Codex también puede usar la CLI con --json.',
  agents: 'Pégalo en AGENTS.md o CLAUDE.md del proyecto: enseña al agente el camino más barato.'
};
let agentSetupCache = null, agentTab = 'claude', agentTimer = null, agentSeen = new Set();
async function renderAgentSetup() {
  agentSetupCache = agentSetupCache || await run('agentSetup', {}, true);
  if (!agentSetupCache) return;
  $('#agent-snippet').textContent = agentSetupCache[agentTab];
  $('#agent-hint').textContent = AGENT_HINTS[agentTab];
  $$('[data-agent-tab]').forEach(b => { const on = b.dataset.agentTab === agentTab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
}
const fmtTime = iso => { const d = new Date(iso); return d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
async function renderAgentActivity() {
  const a = await run('agentActivity', { limit: 80 }, true);
  if (!a) return;
  $('#agent-calls').textContent = (a.totals.calls || 0).toLocaleString(LOCALE);
  $('#agent-tokens').textContent = (a.totals.tokens || 0).toLocaleString(LOCALE);
  $('#agent-errors').textContent = (a.totals.errors || 0).toLocaleString(LOCALE);
  const first = agentSeen.size === 0;
  $('#agent-log').innerHTML = a.calls.length ? a.calls.map(c => {
    const key = c.at + c.tool;
    const fresh = !first && !agentSeen.has(key);
    agentSeen.add(key);
    const cost = c.error ? 'error' : `${c.tokens} tok · ${c.ms} ms`;
    return `<li class="${c.error ? 'err' : ''} ${fresh ? 'fresh' : ''}" title="${esc(c.error || '')}"><time datetime="${esc(c.at)}">${esc(fmtTime(c.at))}</time><span class="call"><b>${esc(String(c.tool).replace('sentinel_', ''))}</b><small>${esc(c.agent || 'agente')}${c.project ? ' · ' + esc(c.project) : ''}</small></span><span class="cost">${esc(cost)}</span></li>`;
  }).join('') : '<li class="agent-empty">Aún no hay llamadas. Conecta un agente y pídele, por ejemplo: «usa sentinel_status y luego busca dónde se carga la configuración».</li>';
}
function startAgentPolling(on) {
  clearInterval(agentTimer); agentTimer = null;
  $('#agent-live').classList.toggle('on', on);
  if (on) agentTimer = setInterval(() => { if (!document.hidden) renderAgentActivity(); }, 2500);
}

function current() { return state.projects.find(p => p.id === state.selected) || null; }
function projectType(type) { return ({ roblox: 'Roblox / Luau', code: 'Repositorio de código', work: 'Trabajo y documentos' })[type] || 'Proyecto'; }

function renderSidebar() {
  const p = current();
  $('#project-title').textContent = p?.name || 'Sin proyecto';
  $('#project-kind').textContent = p?.demo ? 'Proyecto de demostración' : projectType(p?.type);
  $('#project-list').innerHTML = state.projects.map(item => `<button class="side-entry ${item.id === state.selected ? 'selected' : ''}" data-project="${esc(item.id)}" title="${esc(item.root || item.name)}" ${item.id === state.selected ? 'aria-current="true"' : ''}>${icon(item.type === 'roblox' ? 'network' : item.type === 'work' ? 'note' : 'folder')}<span>${esc(item.name)}</span></button>`).join('') || '<div class="empty-inline">Añade tu primer proyecto con +</div>';
  $('#project-menu').innerHTML = state.projects.map(item => `<button role="menuitem" data-project="${esc(item.id)}">${esc(item.name)}</button>`).join('');
  $('#file-count-side').textContent = fmt(state.files.length);
  $('#recent-files').innerHTML = state.files.slice(0, 8).map(item => `<button class="side-entry" data-file="${esc(item.file)}" title="${esc(item.file)}">${icon('files')}<span>${esc(item.file.split('/').pop())}</span></button>`).join('') || '<div class="empty-inline">Sin archivos indexados</div>';
  $$('[data-project]').forEach(btn => btn.addEventListener('click', () => switchProject(btn.dataset.project)));
  $$('[data-file]').forEach(btn => btn.addEventListener('click', () => openFile(btn.dataset.file)));
}

async function refreshAll() {
  const list = await run('list');
  if (!list) { renderEmptyEngine(); return; }
  if(state.selected!==list.selected){$('#atlas-result').replaceChildren();$('#atlas-route').reset();$('#vault-dir').value='';$('#vault-result').replaceChildren();}
  state.projects = list.projects; state.selected = list.selected; state.settings = list.settings; state.version = list.version || '';
  $$('.app-version').forEach(el => { el.textContent = 'v' + state.version; });
  if (!state.selected) { renderSidebar(); renderSettings(); status('Añade un proyecto para empezar'); return; }
  const [summary, files, graph] = await Promise.all([run('summary', {}, true), run('files', {}, true), run('graph', { limit: 2500 }, true)]);
  if (summary) { state.stats = summary.stats; state.contracts = summary.contracts; state.notes = summary.notes; state.analytics = summary.analytics; }
  state.files = files || [];
  state.graph = graph || { nodes: [], edges: [] };
  renderSidebar(); renderOverview(); renderFiles(); renderContracts(); renderNotes(); renderAnalytics(); renderSettings(); setupGraphs(); renderVaultStatus();
  window.dispatchEvent(new Event('sf:refresh'));
  status('Listo · ' + (current()?.name || ''));
  $('#status-index').textContent = `${fmt(state.stats.files)} archivos · ${fmt(state.stats.cacheHits)} en caché${state.stats.secretsSkipped ? ` · ${fmt(state.stats.secretsSkipped)} protegidos` : ''}`;
}

function renderEmptyEngine() {
  status('No se pudo contactar con el motor local');
  $('#overview-health').innerHTML = `<div class="health-item bad">${icon('alert')}<span>El motor local no responde. Reinicia Sentinel Fusion; si persiste, ejecuta <code>npm start</code> para ver el error.</span></div>`;
}

async function switchProject(id) {
  $('#project-menu').classList.add('hidden');
  $('#project-switch').setAttribute('aria-expanded', 'false');
  if (id === state.selected) return;
  const res = await run('selectProject', { projectId: id });
  if (res) {
    state.selected = id; state.file = null; $('#atlas-result').replaceChildren(); $('#atlas-route').reset(); $('#atlas-find').value='';
    clearInspector();
    await refreshAll();
    flash('Proyecto activo: ' + current().name);
  }
}

async function reindex() {
  const buttons = ['#quick-rescan', '#overview-scan', '#files-rescan'].map(s => $(s));
  buttons.forEach(b => { b.disabled = true; });
  const result = await withActivity('indexing', 'Indexando proyecto local…', () => run('scan'));
  if (result) { await refreshAll(); flash(`${fmt(result.files)} archivos · ${fmt(result.changed)} cambiaron · ${fmt(result.cacheHits)} reutilizados · ${fmt(result.durationMs)} ms`); }
  buttons.forEach(b => { b.disabled = false; });
}

// ---------- inicio ----------
function contractCounts() {
  const c = state.contracts;
  const by = s => c.filter(x => x.status === s).length;
  return { total: c.length, passed: by('passed'), failed: by('failed'), unknown: by('unknown'), stale: by('stale') };
}
function relTime(s) {
  if (!s) return 'sin indexar';
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return 'indexado hace un momento';
  if (m < 60) return `indexado hace ${m} min`;
  if (m < 1440) return `indexado hace ${Math.round(m / 60)} h`;
  return 'indexado el ' + formatDate(s);
}
function renderOverview() {
  const s = state.stats, p = current();
  $('#ov-title').textContent = p?.name || 'Sin proyecto';
  $('#ov-sub').textContent = p ? `${p.demo ? 'Demostración, ' : ''}${projectType(p.type)}, ${fmt(s.files)} archivos, ${relTime(s.updatedAt)}` : 'Añade una carpeta para empezar.';
  $('#metric-files').textContent = fmt(s.files);
  $('#metric-symbols').textContent = fmt(s.symbols);
  $('#metric-edges').textContent = fmt(s.edges);
  const k = contractCounts();
  $('#proof-count').textContent = k.total ? `${k.passed} de ${k.total}` : '0';
  $('#proof-breakdown').innerHTML = [k.failed && `<span class="pill failed">${k.failed} incumplidas</span>`, k.stale && `<span class="pill stale">${k.stale} desactualizadas</span>`, k.unknown && `<span class="pill unknown">${k.unknown} sin evidencia</span>`].filter(Boolean).join('');
  // Línea de evidencia: una celda por regla; las bloqueantes llevan un punto debajo.
  const order = { failed: 0, stale: 1, unknown: 2, passed: 3 };
  const cells = [...state.contracts].sort((a, b) => order[a.status] - order[b.status]);
  const line = $('#evidence-line');
  line.classList.toggle('empty', !cells.length);
  line.innerHTML = cells.length ? cells.map(c => `<button role="listitem" class="ev-cell ${esc(c.status)} ${c.severity === 'blocker' ? 'blocker' : ''}" title="${esc(STATUS_LABEL[c.status])}: ${esc(c.description)} (${esc(c.file)})" aria-label="${esc(STATUS_LABEL[c.status])}: ${esc(c.description)}"></button>`).join('') : 'Todavía no hay reglas. Protege un archivo desde el mapa o crea una regla en Reglas y evidencia.';
  $$('#evidence-line .ev-cell').forEach(el => el.addEventListener('click', () => setView('contracts')));
  // Solo se anima la celda cuyo veredicto cambió desde el último render (no en cada refresco).
  const prev = state.lastVerdicts, next = new Map(state.contracts.map(c => [c.id, c.status]));
  if (prev) $$('#evidence-line .ev-cell').forEach((el, i) => { const c = cells[i]; if (c && prev.has(c.id) && prev.get(c.id) !== c.status) { el.classList.add('changed'); el.style.animationDelay = (i * 22) + 'ms'; } });
  state.lastVerdicts = next;
  // Requiere atención: primero lo que bloquea, luego lo que caducó; si no hay nada, el estado tranquilo.
  const staleNotes = state.notes.filter(n => n.status === 'stale');
  const items = [
    ...state.contracts.filter(c => c.status === 'failed').map(c => `<div class="health-item bad">${icon('alert')}<span>${esc(c.description)} <span class="file-ref">${esc(c.file)}</span></span></div>`),
    ...state.contracts.filter(c => c.status === 'stale').map(c => `<div class="health-item warn">${icon('refresh')}<span>Volver a comprobar: ${esc(c.description)}</span></div>`),
    ...staleNotes.slice(0, 3).map(n => `<div class="health-item warn">${icon('note')}<span>Memoria desactualizada: ${esc(n.text.slice(0, 90))}</span></div>`),
    k.unknown ? `<div class="health-item calm">${icon('shield')}<span>${fmt(k.unknown)} ${k.unknown === 1 ? 'regla nunca ejecutada' : 'reglas nunca ejecutadas'}</span></div>` : ''
  ].filter(Boolean);
  $('#overview-health').innerHTML = items.length ? items.join('') : `<div class="health-item ${k.total ? '' : 'calm'}">${icon(k.total ? 'check' : 'shield')}<span>${k.total ? 'Nada pendiente. Todas las reglas tienen evidencia fresca.' : 'Sin reglas, no hay nada que comprobar todavía.'}</span></div>${s.secretsSkipped ? `<div class="health-item calm">${icon('lock')}<span>${fmt(s.secretsSkipped)} archivos sensibles se omitieron al indexar</span></div>` : ''}`;
}

// ---------- archivos ----------
function renderFiles() {
  const filter = ($('#files-filter')?.value || '').toLowerCase().trim();
  const matches = state.files.filter(f => (f.file + ' ' + (f.studio || '') + ' ' + f.symbols.map(s => s.name).join(' ')).toLowerCase().includes(filter));
  $('#files-total').textContent = fmt(matches.length);
  $('#file-rows').innerHTML = matches.map(f => `<button class="file-row ${f.file === state.file ? 'selected' : ''}" data-openfile="${esc(f.file)}"><span>${icon('files')}</span><span class="file-row-text"><strong>${esc(f.studio ? f.studio.split('.').at(-1) : f.file.split('/').pop())}</strong><small>${esc(f.studio ? f.studio.split('.').slice(0, -1).join('.') || f.studio : f.file)}</small></span><span class="file-row-line">${fmt(f.lines)} L</span></button>`).join('') || '<p class="empty-result">No se encontraron archivos.</p>';
  $$('[data-openfile]').forEach(el => el.addEventListener('click', () => openFile(el.dataset.openfile, false)));
  for (const id of ['#rule-file', '#note-anchor']) {
    const select = $(id); if (!select) continue;
    const prev = select.value;
    select.innerHTML = (id === '#note-anchor' ? '<option value="">Sin ancla</option>' : '') + state.files.map(f => `<option value="${esc(f.file)}">${esc(f.file)}</option>`).join('');
    if (prev && [...select.options].some(o => o.value === prev)) select.value = prev;
  }
}

async function openFile(file, navigate = true, line = 0) {
  state.file = file;
  pushRecent(file);
  if (navigate) setView('files');
  renderFiles();
  $('#file-preview').innerHTML = '<div class="empty-result">Cargando…</div>';
  const [data, impact, links] = await Promise.all([run('preview', { file, limit: Math.max(350, Math.min(500, (line || 0) + 60)) }), run('impact', { file }, true), run('connections', { file }, true)]);
  if (state.file !== file) return;
  if (!data) { $('#file-preview').innerHTML = '<div class="empty-result">No se pudo leer el archivo.</div>'; return; }
  const sf = state.files.find(f => f.file === file);
  const code = data.content.split('\n').map((l, i) => `<span class="ln${i + 1 === line ? ' hit' : ''}" data-ln="${i + 1}">${esc(l) || ' '}</span>`).join('\n');
  $('#file-preview').innerHTML = `<div class="preview-heading"><strong>${esc(links?.studio || file)}</strong><small>${links?.studio ? esc(file) + ' · ' : ''}SHA-256 ${esc(sf?.hash || '')}… · ${fmt(sf?.lines || 0)} líneas${data.truncated ? ' · vista recortada' : ''}</small>${impact ? `<div class="impact-inline"><span class="risk ${esc(impact.risk)}">${esc(RISK_LABEL[impact.risk])}</span> ${fmt(impact.affected.length)} dependientes · ${fmt(impact.contracts.length)} reglas en alcance</div>` : ''}</div>${renderLinks(links)}<pre class="code-preview numbered"><code>${code}</code></pre>`;
  $$('#file-preview [data-goto]').forEach(el => el.addEventListener('click', () => openFile(el.dataset.goto, false, Number(el.dataset.line) || 0)));
  $$('#file-preview [data-line]:not([data-goto])').forEach(el => el.addEventListener('click', () => scrollToLine(Number(el.dataset.line))));
  $$('#file-preview [data-note]').forEach(el => el.addEventListener('click', () => jumpNote(el.dataset.note)));
  $$('#file-preview .links-toggle').forEach(el => el.addEventListener('click', () => { const box = el.closest('.links-box'); box.classList.toggle('open'); el.setAttribute('aria-expanded', String(box.classList.contains('open'))); try { localStorage.setItem('sentinel.linksOpen', box.classList.contains('open') ? '1' : '0'); } catch { /* */ } }));
  if (line) scrollToLine(line);
}
function scrollToLine(line) {
  $$('#file-preview .ln.hit').forEach(el => el.classList.remove('hit'));
  const el = $(`#file-preview .ln[data-ln="${line}"]`);
  if (!el) return;
  el.classList.add('hit');
  el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}
// Panel de conexiones: lo que Obsidian llama backlinks, pero calculado del código real.
function renderLinks(c) {
  if (!c) return '';
  const SIG = { attribute: 'atributo', remote: 'Remote', bindable: 'Bindable', global: '_G', tag: 'tag' };
  const ROLE = { w: 'escribe', r: 'lee', rw: 'escribe y lee' };
  const chip = x => `<button class="link-chip" data-goto="${esc(x.file)}" data-line="${esc(x.line || 0)}" title="${esc(x.file)}">${esc((x.label || x.file).split('.').slice(-2).join('.'))}${x.line ? `<small>:${esc(x.line)}</small>` : ''}</button>`;
  const group = (title, n, body) => n ? `<div class="links-group"><h3>${esc(title)} <span>${fmt(n)}</span></h3>${body}</div>` : '';
  const issues = c.signals.filter(s => s.severe).length;
  const total = c.dependsOn.length + c.usedBy.length + c.signals.length + c.notes.length;
  if (!total) return '<div class="links-box empty"><span class="links-empty">Sin conexiones detectadas en el índice.</span></div>';
  let open = true; try { open = localStorage.getItem('sentinel.linksOpen') !== '0'; } catch { /* */ }
  return `<section class="links-box${open ? ' open' : ''}" aria-label="Conexiones del archivo"><button class="links-toggle" aria-expanded="${open}"><span>Conexiones</span><small>${fmt(c.usedBy.length)} lo usan · ${fmt(c.dependsOn.length)} dependencias · ${fmt(c.signals.length)} señales${c.notes.length ? ` · ${fmt(c.notes.length)} notas` : ''}${issues ? ` · <b class="links-warn">${fmt(issues)} sospechosas</b>` : ''}</small></button><div class="links-body">
    ${group('Lo usan', c.usedBy.length, `<div class="chips">${c.usedBy.map(chip).join('')}</div>`)}
    ${group('Depende de', c.dependsOn.length, `<div class="chips">${c.dependsOn.map(chip).join('')}</div>`)}
    ${group('Señales', c.signals.length, `<ul class="sig-list">${c.signals.map(s => `<li class="${s.severe ? 'warn' : s.issue ? 'hint' : ''}"><span class="sig-head"><span class="sig-kind">${esc(SIG[s.kind] || s.kind)}</span><code>${esc(s.key)}</code><span class="sig-role">${esc(ROLE[s.role])}</span>${s.lines.map(l => `<button class="line-chip" data-line="${esc(l)}">L${esc(l)}</button>`).join('')}</span>${s.other.length ? `<span class="chips">${s.role === 'w' ? '<i>lo leen</i>' : s.role === 'r' ? '<i>lo escriben</i>' : '<i>otros</i>'}${s.other.map(chip).join('')}</span>` : ''}${s.issue ? `<span class="sig-issue">${esc(s.issue)}</span>` : ''}</li>`).join('')}</ul>`)}
    ${group('Memoria', c.notes.length, `<div class="chips">${c.notes.map(n => `<button class="link-chip note" data-note="${esc(n.id)}">${esc(n.title)}${n.status === 'stale' ? '<small> · desactualizada</small>' : ''}</button>`).join('')}</div>`)}
  </div></section>`;
}

// ---------- verificación ----------
function renderContracts() {
  const k = contractCounts();
  $('#checks-summary').textContent = `${k.passed}/${k.total} aprobadas`;
  $('#contract-list').innerHTML = state.contracts.map(item => {
    const st = item.status;
    const glyph = st === 'passed' ? 'check' : st === 'failed' ? 'alert' : st === 'stale' ? 'refresh' : 'shield';
    const pattern = item.needle ? `: <code>${esc(item.needle)}</code>` : '';
    return `<div class="contract-item"><span class="contract-icon ${esc(st)}">${icon(glyph)}</span><div class="contract-details"><strong>${esc(item.description)}</strong><small>${esc(item.file)} · <span class="sev ${esc(item.severity)}">${esc(SEV_LABEL[item.severity || 'major'] || item.severity)}</span></small><span class="state-tag ${esc(st)}">${esc(STATUS_LABEL[st] || st)}${item.reason ? ' — ' + esc(REASON_LABEL[item.reason] || item.reason) : ''}</span><span class="rule-line">${esc(KIND_LABEL[item.kind] || item.kind)}${pattern}</span></div><button class="contract-delete" data-delete-rule="${esc(item.id)}" title="Eliminar regla" aria-label="Eliminar regla: ${esc(item.description)}">${icon('x')}</button></div>`;
  }).join('') || '<div class="empty-result">No hay reglas registradas. Añade una a la derecha o protege un archivo desde el grafo.</div>';
  $$('[data-delete-rule]').forEach(el => el.addEventListener('click', async () => {
    if (!confirm('¿Eliminar esta regla? Su evidencia dejará de aparecer en el ProofPack.')) return;
    const r = await run('deleteContract', { id: el.dataset.deleteRule });
    if (r) await refreshAll();
  }));
}

function syncRuleForm() {
  const kind = $('#rule-kind').value;
  const needs = !['unchanged', 'exists'].includes(kind);
  $('#rule-needle-wrap').classList.toggle('hidden', !needs);
  $('#rule-needle').required = needs;
  $('#rule-needle-label').textContent = kind.includes('regex') ? 'Expresión regular' : 'Texto exacto';
  $('#rule-hint').textContent = kind === 'unchanged' ? 'Se guarda el SHA-256 actual del archivo; cualquier cambio posterior hará fallar la regla. Útil para "no rompas esto".' : kind === 'exists' ? 'Comprueba que el archivo exista dentro del proyecto.' : 'Comprobación determinista contra el contenido actual del archivo.';
}

// ---------- memoria ----------
function renderNotes() {
  $('#atlas-files').innerHTML=state.graph.nodes.filter(n=>n.type==='file').map(n=>'<option value="'+esc(n.studio||n.rel)+'"></option>').join('');
  if(editingNote&&editingNote.project!==state.selected)resetNote();
  const stale = state.notes.filter(n => n.status === 'stale').length;
  $('#notes-count').textContent = `${fmt(state.notes.length)} entradas${stale ? ` · ${stale} desactualizadas` : ''}`;
  $('#notes-list').innerHTML = state.notes.map(item => `<article id="entry-${esc(item.id)}" tabindex="-1" class="note-item ${item.status === 'stale' ? 'is-stale' : ''}"><div class="note-item-head"><span class="note-meta"><span class="note-kind ${esc(item.kind)}">${esc(NOTE_KIND_LABEL[item.kind] || item.kind)}</span><span>${esc(item.agent || 'user')}</span><span>${esc(formatDate(item.updatedAt || item.date))}</span><span>r${esc(item.rev || 1)}</span>${item.status === 'stale' ? '<span class="pill stale">el código cambió</span>' : ''}</span><button class="note-delete" data-delete-note="${esc(item.id)}" aria-label="Eliminar nota">${icon('x')}</button></div><div class="atlas-md">${markdownPreview(item.text)}</div>${noteLinks(item)}${item.anchors?.length ? `<div class="note-anchors">${item.anchors.map(a => `<button class="anchor-chip" data-file="${esc(a.file)}">${icon('files')}${esc(a.file)}</button>`).join('')}</div>` : ''}</article>`).join('') || '<div class="empty-result">La memoria del proyecto empieza aquí. Guarda decisiones y riesgos; Codex y Claude pueden leerlos con <code>sentinel memory</code>.</div>';
  filterNotes();
  $$('[data-delete-note]').forEach(el => el.addEventListener('click', async () => {
    if (!confirm('¿Eliminar esta entrada de memoria?')) return;
    const r = await run('deleteNote', { id: el.dataset.deleteNote });
    if (r) await refreshAll();
  }));
  $$('#notes-list [data-file]').forEach(el => el.addEventListener('click', () => openFile(el.dataset.file)));
}

// ---------- bóveda de Obsidian ----------
async function renderVaultStatus() {
  if (!state.selected || !$('#vault-status')) return;
  const v = await run('vaultStatus', {}, true);
  if (v?.dir && !$('#vault-dir').value) $('#vault-dir').value = v.dir;
  $('#vault-status').textContent = v ? `Sincronizada ${relTime(v.syncedAt).replace(/^indexado /, '')} · ${fmt(v.notes)} notas${v.code ? ` · ${fmt(v.code)} de código` : ''}` : 'Sin conectar';
}
async function syncVault(e) {
  e?.preventDefault?.();
  const dir = $('#vault-dir').value.trim();
  if (!dir) { $('#vault-dir').focus(); flash('Indica la carpeta de tu bóveda de Obsidian.', true); return; }
  const r = await withActivity('indexing', 'Sincronizando con Obsidian…', () => run('vaultSync', { dir, code: $('#vault-code').checked }));
  if (!r) return;
  const parts = [`${fmt(r.exported)} exportadas`, `${fmt(r.updated)} actualizadas desde Obsidian`, `${fmt(r.imported)} nuevas importadas`];
  if ($('#vault-code').checked) parts.push(`${fmt(r.code)} notas de código cambiadas`);
  $('#vault-result').innerHTML = `<span>${esc(parts.join(' · '))}</span><small>${esc(r.dir)}</small>${r.conflicts.length ? `<span class="vault-conflict">Cambiaron en los dos lados, no se pisó nada: ${esc(r.conflicts.join(', '))}. Combínalas a mano y vuelve a sincronizar.</span>` : ''}`;
  if (r.imported || r.updated) await refreshAll(); else renderVaultStatus();
  flash(r.conflicts.length ? 'Sincronizado con conflictos: revisa el detalle.' : 'Bóveda sincronizada.', !!r.conflicts.length);
}

// ---------- contexto ----------
function renderAnalytics() {
  const a = state.analytics;
  $('#cost-queries').textContent = fmt(a.summary?.queries);
  $('#cost-proxy').textContent = a.summary?.queries ? fmt(a.summary.avgProxyPct) + ' %' : '—';
  $('#cost-history').innerHTML = (a.runs || []).slice(0, 9).map(r => `<div class="cost-history-item"><span title="${esc(r.query)}">${esc(r.query.slice(0, 27))}${r.query.length > 27 ? '…' : ''}</span><span>~${fmt(r.estimatedContextTokens)}</span></div>`).join('');
}

async function renderContext(query, budget) {
  $('#context-results').innerHTML = '<div class="empty-result">Seleccionando contexto local…</div>';
  const out = await withActivity('searching', 'Buscando contexto…', () => run('route', { query, budget }));
  if (!out) { $('#context-results').innerHTML = '<div class="empty-result">La búsqueda falló. Revisa el mensaje de error.</div>'; return; }
  if (out.strategy === 'index-exact') {
    const rows = [...out.symbols.map(s => ({ file: s.file, label: `${s.name} · L${s.line}` })), ...out.files.map(f => ({ file: f.file, label: `${fmt(f.lines)} líneas` }))];
    $('#context-results').innerHTML = `<p class="context-summary"><span class="pill passed">Coincidencia exacta</span> ${esc(out.reason)} ~${fmt(out.estimatedTokens)} tokens estimados.</p>` + rows.map(r => `<button class="context-hit as-button" data-file="${esc(r.file)}"><div class="context-hit-head"><span>${esc(r.file)}</span><small>${esc(r.label)}</small></div></button>`).join('');
  } else {
    $('#context-results').innerHTML = `<p class="context-summary">${out.results.length} archivos relevantes · ~${fmt(out.estimatedContextTokens)} tokens de contexto estimados (proxy por caracteres). Leer todo el texto elegible serían ~${fmt(out.estimatedFullScanTokens)}. <strong>No es ahorro real medido.</strong></p>` + out.results.map(r => `<div class="context-hit"><div class="context-hit-head"><button class="link-like" data-file="${esc(r.file)}">${esc(r.file)}</button><small>Relevancia ${fmt(r.score)}</small></div><pre>${esc(r.snippet || 'Coincidencia en nombre o símbolo; sin fragmentos relevantes.')}</pre></div>`).join('') + (out.results.length ? '' : '<p class="empty-result">Sin coincidencias. Prueba otros términos o un nombre de símbolo exacto.</p>');
  }
  $$('#context-results [data-file]').forEach(el => el.addEventListener('click', () => openFile(el.dataset.file)));
  const a = await run('analytics', {}, true);
  if (a) { state.analytics = a; renderAnalytics(); }
}

function renderSettings() {
  $('#pref-reduce').checked = !!state.settings.reduceMotion;
  $('#pref-tray').checked = state.settings.closeToTray !== false;
  $('#pref-contrast').checked = !!state.settings.highContrast;
  if ($('#pref-lang') && window.sfI18n) $('#pref-lang').value = window.sfI18n.lang;
  $('#pref-motion').checked = !!state.settings.motionOverride;
  $('#pref-motion').disabled = !!state.settings.reduceMotion;
  $('#pref-motion-row').classList.toggle('hidden', !systemReducesMotion());
  document.body.classList.toggle('reduce-motion', !!state.settings.reduceMotion);
  document.body.classList.toggle('motion-on', !state.settings.reduceMotion && !!state.settings.motionOverride);
  document.body.classList.toggle('high-contrast', !!state.settings.highContrast);
  $('#pref-tray-row').classList.toggle('muted-row', !window.sentinelDesktop?.isDesktop);
}

// ---------- grafo ----------
// Grafo de fuerzas (estilo Obsidian): repulsión Barnes-Hut, muelles en las aristas y gravedad al centro.
// La simulación corre solo hasta estabilizarse (alpha < alphaMin) y se detiene: en reposo no hay animación.
// Con "reducir movimiento" se calcula la disposición sin animarla y se dibuja una vez.
const GROUP_COLORS = ['#4f8ff7', '#d25bd6', '#43c96b', '#e5534b', '#e3b341', '#3fc1c9', '#f0883e', '#a5a8ff'];
const NEUTRAL = '#9ca0a8';
const GRAPH_DEFAULTS = {
  forces: { center: 0.45, repel: 0.5, link: 0.55, distance: 0.35 },
  display: { nodeSize: 0.5, linkWidth: 0.35, textFade: 0.5, arrows: false, orphans: true, inferred: true },
  hiddenGroups: []
};
function loadGraphPrefs() {
  try { const p = JSON.parse(localStorage.getItem('sentinel.graph') || '{}'); return { forces: { ...GRAPH_DEFAULTS.forces, ...p.forces }, display: { ...GRAPH_DEFAULTS.display, ...p.display }, hiddenGroups: Array.isArray(p.hiddenGroups) ? p.hiddenGroups : [] }; }
  catch { return structuredClone(GRAPH_DEFAULTS); }
}
const graphPrefs = loadGraphPrefs();
function saveGraphPrefs() { try { localStorage.setItem('sentinel.graph', JSON.stringify(graphPrefs)); } catch { /* almacenamiento no disponible */ } }
function hashSeed(str) { let n = 2166136261; for (let i = 0; i < str.length; i++) { n ^= str.charCodeAt(i); n = Math.imul(n, 16777619); } return n >>> 0; }
// Grupo = las dos primeras carpetas de la ruta (lib/commands, docs/content…); en la raíz, 'raíz'.
function groupOf(n) { if(n.note)return 'Memoria'; if(n.studio)return n.studio.split('.').slice(0,2).join(' / '); const parts = (n.rel || '').split('/'); const dirs = n.type === 'folder' ? parts : parts.slice(0, -1); return dirs.length ? dirs.slice(0, 2).join('/') : 'raíz'; }
function hexRgb(h) { const v = parseInt(h.slice(1), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; }

// Quadtree para Barnes-Hut: cada celda guarda masa y centro de masa.
function qtNew(x0, y0, s) { return { x0, y0, s, n: 0, sx: 0, sy: 0, leaf: null, kids: null }; }
function qtInsert(q, p, depth) {
  q.n++; q.sx += p.x; q.sy += p.y;
  if (q.n === 1) { q.leaf = p; return; }
  if (!q.kids) { if (depth > 18) return; q.kids = [null, null, null, null]; const prev = q.leaf; q.leaf = null; qtChild(q, prev, depth); }
  qtChild(q, p, depth);
}
function qtChild(q, p, depth) {
  const h = q.s / 2, i = (p.x >= q.x0 + h ? 1 : 0) + (p.y >= q.y0 + h ? 2 : 0);
  if (!q.kids[i]) q.kids[i] = qtNew(q.x0 + (i & 1) * h, q.y0 + (i >> 1) * h, h);
  qtInsert(q.kids[i], p, depth + 1);
}
function qtForce(q, p, k) {
  const dx0 = q.sx / q.n - p.x, dy0 = q.sy / q.n - p.y, d2 = dx0 * dx0 + dy0 * dy0;
  if (q.kids && q.s * q.s / 0.81 >= d2) { for (const c of q.kids) if (c) qtForce(c, p, k); return; }
  const m = q.n - (q.leaf === p || (!q.kids && d2 < 1e-9) ? 1 : 0);
  if (m <= 0 || d2 > 640000) return;
  let dx = dx0, dy = dy0, dd = d2;
  if (dd < 1) { dx = (p.seed % 7 - 3) * 0.1 || 0.1; dy = (p.seed % 5 - 2) * 0.1 || 0.1; dd = 1; }
  const w = k * m / dd; p.vx += dx * w; p.vy += dy * w;
}

class NeuralGraph {
  constructor(canvas, { small = false, onSelect = () => {}, onTick = () => {} } = {}) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.small = small; this.onSelect = onSelect; this.onTick = onTick;
    this.nodes = []; this.edges = []; this.links = []; this.live = []; this.groups = []; this.nodeById = new Map(); this.adj = new Map();
    this.scale = 1; this.tx = 0; this.ty = 0; this.alpha = 0; this.alphaMin = 0.004;
    this.hover = null; this.selected = null; this.drag = null; this.highlight = null;
    this.active = false; this.raf = null; this.drawQueued = false; this.fitted = false;
    this.bind(); this.resize();
  }
  bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => {
      const hit = this.small ? null : this.hit(e);
      this.drag = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, moved: false, node: hit };
      if (hit) { hit.fx = hit.x; hit.fy = hit.y; }
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
        if (this.drag.node && this.drag.moved) { const w = this.toWorld(e); this.drag.node.fx = w.x; this.drag.node.fy = w.y; this.reheat(0.25); }
        else if (!this.drag.node) { this.tx = this.drag.tx + dx; this.ty = this.drag.ty + dy; this.userMoved = true; this.requestDraw(); }
      } else {
        const h = this.hit(e);
        if (h !== this.hover) { this.hover = h; c.style.cursor = h ? 'pointer' : 'grab'; c.title = h ? `${h.label}${h.rel ? ' — ' + h.rel : ''}` : ''; this.requestDraw(); }
      }
    });
    c.addEventListener('pointerup', e => {
      const d = this.drag; this.drag = null;
      if (d?.node) { d.node.fx = null; d.node.fy = null; }
      if (d && !d.moved) this.select(this.small ? null : this.hit(e), true);
    });
    c.addEventListener('dblclick', e => { const n = this.small ? null : this.hit(e); if(n?.note)return jumpNote(n.note); if (n?.rel && n.type !== 'folder') openFile(n.rel); else if (n) this.centerOn(n); });
    c.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.requestDraw(); } });
    c.addEventListener('wheel', e => {
      e.preventDefault(); this.userMoved = true;
      const r = c.getBoundingClientRect(), mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2;
      const old = this.scale; this.scale = Math.min(6, Math.max(0.08, this.scale * Math.exp(-e.deltaY * 0.0012)));
      this.tx = (this.tx - mx) * (this.scale / old) + mx; this.ty = (this.ty - my) * (this.scale / old) + my; this.requestDraw();
    }, { passive: false });
    // Teclado: flechas mueven, +/- acercan, 0 encuadra, n/p recorren archivos, Enter abre, Esc limpia.
    c.addEventListener('keydown', e => {
      const step = 40, map = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (map[e.key]) { e.preventDefault(); this.tx += map[e.key][0]; this.ty += map[e.key][1]; this.requestDraw(); }
      else if (e.key === '+' || e.key === '=') this.zoom(1.2);
      else if (e.key === '-') this.zoom(0.83);
      else if (e.key === '0') this.recenter();
      else if (e.key === 'Escape') this.select(null, true);
      else if (e.key === 'n' || e.key === 'p') {
        e.preventDefault();
        const files = this.nodes.filter(n => n.type === 'file' && n.visible);
        if (!files.length) return;
        const i = files.indexOf(this.selected);
        const next = files[(i + (e.key === 'n' ? 1 : -1) + files.length) % files.length];
        this.select(next, true); this.centerOn(next);
      } else if(e.key==='Enter' && this.selected?.note) jumpNote(this.selected.note); else if (e.key === 'Enter' && this.selected?.rel && this.selected.type !== 'folder') openFile(this.selected.rel);
    });
    window.addEventListener('resize', () => this.resize());
  }
  setData(data) {
    const prev = new Map(this.nodes.map(n => [n.id, n]));
    const sorted = [...(data.nodes || [])].sort((a, b) => (a.id < b.id ? -1 : 1));
    // Posición inicial determinista (filotaxis por orden de id): el mismo proyecto produce el mismo mapa.
    this.nodes = sorted.map((node, i) => {
      const old = prev.get(node.id), r = 12 * Math.sqrt(i + 0.5), a = i * 2.399963;
      return { ...node, seed: hashSeed(node.id), x: old ? old.x : r * Math.cos(a), y: old ? old.y : r * Math.sin(a), vx: 0, vy: 0, fx: null, fy: null, degree: 0, visible: true };
    });
    this.nodeById = new Map(this.nodes.map(n => [n.id, n]));
    this.edges = (data.edges || []).filter(e => this.nodeById.has(e.source) && this.nodeById.has(e.target) && e.source !== e.target);
    this.adj = new Map(this.nodes.map(n => [n.id, new Set()]));
    for (const e of this.edges) { this.nodeById.get(e.source).degree++; this.nodeById.get(e.target).degree++; this.adj.get(e.source).add(e.target); this.adj.get(e.target).add(e.source); }
    // Grupos = carpeta de primer nivel; los 8 más grandes reciben color, el resto queda neutro.
    const counts = new Map();
    for (const n of this.nodes) { n.group = groupOf(n); counts.set(n.group, (counts.get(n.group) || 0) + 1); }
    this.groups = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count], i) => ({ name, count, color: i < GROUP_COLORS.length ? GROUP_COLORS[i] : NEUTRAL }));
    const colorOf = new Map(this.groups.map(g => [g.name, g.color]));
    for (const n of this.nodes) { n.color = colorOf.get(n.group) || NEUTRAL; n.rgb = hexRgb(n.color); }
    this.applyVisibility(false);
    if (this.selected) this.selected = this.nodeById.get(this.selected.id) || null;
    this.userMoved = false;
    this.reheat(prev.size ? 0.5 : 1);
  }
  applyVisibility(reheat = true) {
    const d = graphPrefs.display, hidden = new Set(graphPrefs.hiddenGroups);
    for (const n of this.nodes) n.visible = !hidden.has(n.group) && (d.orphans || n.degree > 0);
    this.links = this.edges.filter(e => this.nodeById.get(e.source).visible && this.nodeById.get(e.target).visible && (d.inferred || e.confidence !== 'INFERRED'));
    this.live = this.nodes.filter(n => n.visible);
    if (reheat) this.reheat(0.4);
  }
  params() {
    const f = graphPrefs.forces;
    return { center: 0.004 + f.center * 0.06, charge: -(20 + f.repel * 520), link: 0.08 + f.link * 1.4, dist: 12 + f.distance * 170 };
  }
  tick() {
    const p = this.params(), nodes = this.live, a = this.alpha;
    for (const e of this.links) {
      const s = this.nodeById.get(e.source), t = this.nodeById.get(e.target);
      let x = t.x + t.vx - s.x - s.vx, y = t.y + t.vy - s.y - s.vy, l = Math.hypot(x, y) || 0.01;
      const k = (l - p.dist) / l * a * p.link / Math.max(1, Math.min(s.degree, t.degree));
      const bias = s.degree / (s.degree + t.degree || 1);
      x *= k; y *= k; t.vx -= x * bias; t.vy -= y * bias; s.vx += x * (1 - bias); s.vy += y * (1 - bias);
    }
    if (nodes.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of nodes) { if (n.x < x0) x0 = n.x; if (n.y < y0) y0 = n.y; if (n.x > x1) x1 = n.x; if (n.y > y1) y1 = n.y; }
      const root = qtNew(x0 - 1, y0 - 1, Math.max(x1 - x0, y1 - y0) + 2);
      for (const n of nodes) qtInsert(root, n, 0);
      const k = p.charge * a;
      for (const n of nodes) qtForce(root, n, k);
    }
    for (const n of nodes) {
      n.vx -= n.x * p.center * a; n.vy -= n.y * p.center * a;
      if (n.fx != null) { n.x = n.fx; n.y = n.fy; n.vx = 0; n.vy = 0; continue; }
      n.vx *= 0.6; n.vy *= 0.6; n.x += n.vx; n.y += n.vy;
    }
    this.alpha += (0 - this.alpha) * 0.0228;
  }
  reheat(target = 0.3) {
    this.alpha = Math.max(this.alpha, target);
    if (prefersReducedMotion() || this.canvas.closest('.view.hidden')) {
      // Sin animación: se resuelve la disposición de golpe.
      let guard = 0; while (this.alpha > this.alphaMin && guard++ < 400) this.tick();
      this.alpha = 0; if (!this.userMoved) this.fit(); this.onTick(this); this.requestDraw(); return;
    }
    if (this.raf) return;
    const step = () => {
      for (let i = 0; i < (this.live.length > 1500 ? 1 : 2); i++) this.tick();
      if (!this.userMoved) this.fit();
      this.draw(); this.onTick(this);
      if (this.alpha > this.alphaMin || this.drag?.node) this.raf = requestAnimationFrame(step);
      else { this.raf = null; this.alpha = 0; if (!this.userMoved) { this.fit(); this.draw(); } this.onTick(this); }
    };
    this.raf = requestAnimationFrame(step);
  }
  get settled() { return !this.raf; }
  fit() {
    const ns = this.live.length ? this.live : this.nodes;
    if (!ns.length || !this.width) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of ns) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    const pad = this.small ? 24 : 60;
    // El panel de ajustes tapa la derecha: se encuadra en el área libre.
    const panel = !this.small && document.querySelector('#graph-panel:not(.hidden)') ? 296 : 0, top = this.small ? 0 : 40;
    this.scale = Math.min(2.2, Math.max(0.08, Math.min((this.width - panel - pad * 2) / Math.max(40, x1 - x0), (this.height - top - pad * 2) / Math.max(40, y1 - y0))));
    this.tx = -(x0 + x1) / 2 * this.scale - panel / 2; this.ty = -(y0 + y1) / 2 * this.scale + top / 2; this.fitted = true; this.fitScale = this.scale;
  }
  // Cámara animada (ease-out cúbico, ~280 ms). Con "reducir movimiento" salta directamente.
  tweenTo(to, ms = 280) {
    cancelAnimationFrame(this.tween);
    if (prefersReducedMotion()) { Object.assign(this, to); this.requestDraw(); return; }
    const from = { scale: this.scale, tx: this.tx, ty: this.ty }, t0 = performance.now();
    const step = now => {
      const t = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - t, 3);
      for (const k of ['scale', 'tx', 'ty']) this[k] = from[k] + (to[k] - from[k]) * e;
      this.draw();
      this.tween = t < 1 ? requestAnimationFrame(step) : null;
    };
    this.tween = requestAnimationFrame(step);
  }
  recenter() { this.userMoved = false; const cur = { scale: this.scale, tx: this.tx, ty: this.ty }; this.fit(); const to = { scale: this.scale, tx: this.tx, ty: this.ty }; Object.assign(this, cur); this.tweenTo(to, 320); }
  centerOn(n) { if (!n) return; this.userMoved = true; const s = Math.max(this.scale, (this.fitScale || this.scale) * 1.6); this.tweenTo({ scale: s, tx: -n.x * s, ty: -n.y * s }, 340); }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    this.width = rect.width; this.height = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * dpr); this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.userMoved) this.fit();
    this.requestDraw();
  }
  toWorld(e) { const r = this.canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - this.width / 2 - this.tx) / this.scale, y: (e.clientY - r.top - this.height / 2 - this.ty) / this.scale }; }
  radius(n) { return (n.type === 'symbol' ? 1.6 : n.type === 'folder' ? 3.2 : 2.6) * (0.6 + graphPrefs.display.nodeSize * 1.4) * (1 + Math.sqrt(n.degree) * 0.32); }
  hit(e) {
    const w = this.toWorld(e); let best = null, min = Infinity;
    for (const n of this.live || []) { const d = Math.hypot(n.x - w.x, n.y - w.y), r = Math.max(this.radius(n) * Math.min(1.6, Math.max(0.55, Math.sqrt(this.scale))), 8) / this.scale; if (d < r && d < min) { best = n; min = d; } }
    return best;
  }
  select(n, fromUser = false) { this.selected = n || null; this.pulseT0 = n ? performance.now() : 0; if (fromUser) this.onSelect(this.selected); this.requestDraw(); }
  // Zoom respecto al centro de la pantalla (antes escalaba respecto al origen del mundo y el grafo "se iba").
  zoom(f) { this.userMoved = true; const s = Math.min(6, Math.max(0.08, this.scale * f)), r = s / this.scale; this.tweenTo({ scale: s, tx: this.tx * r, ty: this.ty * r }, 180); }
  // Fundido del resaltado (170 ms): entra y sale suave al pasar el ratón o seleccionar.
  fadeMix(litNow, focus) {
    const key = litNow ? (focus?.id || 'hl') + ':' + litNow.size : '', now = performance.now();
    if (key !== this.litKey) { this.fadeFrom = this.fadeK || 0; this.fadeTo = litNow ? 1 : 0; this.fadeT0 = now; this.litKey = key; if (litNow) this.litShown = litNow; }
    const dur = prefersReducedMotion() ? 0 : 170, t = dur ? Math.min(1, (now - this.fadeT0) / dur) : 1;
    this.fadeK = this.fadeFrom + (this.fadeTo - this.fadeFrom) * (1 - Math.pow(1 - t, 3));
    return { k: this.fadeK, running: t < 1 };
  }
  setHighlight(ids) { this.highlight = ids ? new Set(ids) : null; this.requestDraw(); }
  // La actividad real (indexar, verificar, buscar) solo cambia el indicador; el grafo no se anima por decoración.
  setActive(on) { this.active = !!on && !prefersReducedMotion(); this.requestDraw(); }
  requestDraw() { if (this.drawQueued || this.raf) return; this.drawQueued = true; requestAnimationFrame(() => { this.drawQueued = false; this.draw(); }); }
  draw() {
    if (!this.width || !this.height || this.canvas.closest('.view.hidden')) return;
    const ctx = this.ctx, w = this.width, h = this.height, s = this.scale, ox = w / 2 + this.tx, oy = h / 2 + this.ty;
    const d = graphPrefs.display, hc = document.body.classList.contains('high-contrast');
    ctx.clearRect(0, 0, w, h);
    const focus = this.hover || this.selected;
    const litNow = this.highlight || (focus ? new Set([focus.id, ...this.adj.get(focus.id) || []]) : null);
    const fm = this.fadeMix(litNow, focus), k = fm.k;
    const lit = litNow || (k > 0.01 ? this.litShown : null);
    const pulse = this.pulseT0 && !prefersReducedMotion() ? Math.min(1, (performance.now() - this.pulseT0) / 520) : 1;
    // Fundido/pulso en curso: un único frame pendiente a la vez (si la simulación corre, ella ya redibuja).
    if ((fm.running || pulse < 1) && !this.animFrame && !this.raf) this.animFrame = requestAnimationFrame(() => { this.animFrame = 0; this.draw(); });
    const X = n => ox + n.x * s, Y = n => oy + n.y * s;
    // Aristas: dos pasadas agrupadas (sólidas / inferidas) para no cambiar estado por arista.
    const lw = (0.35 + d.linkWidth * 1.6) * Math.min(1.4, Math.max(0.6, Math.sqrt(s)));
    const drawEdges = (subset, color, dash, width) => {
      if (!subset.length) return;
      ctx.beginPath();
      for (const e of subset) { const a = this.nodeById.get(e.source), b = this.nodeById.get(e.target); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); }
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.stroke();
    };
    const isLitEdge = e => lit && lit.has(e.source) && lit.has(e.target) && (!focus || this.highlight || e.source === focus.id || e.target === focus.id);
    const base = hc ? 0.4 : 0.16, dim = lit ? base + (0.05 - base) * k : base;
    drawEdges(this.links.filter(e => !isLitEdge(e) && e.confidence !== 'INFERRED'), `rgba(200,204,212,${dim})`, [], lw);
    drawEdges(this.links.filter(e => !isLitEdge(e) && e.confidence === 'INFERRED'), `rgba(200,204,212,${dim * 0.9})`, s > 0.6 ? [3, 3] : [], lw);
    if (lit) {
      const c = focus ? focus.rgb : [230, 232, 236];
      drawEdges(this.links.filter(e => isLitEdge(e)), `rgba(${c[0]},${c[1]},${c[2]},${(base + (0.75 - base) * k).toFixed(3)})`, [], lw * 1.5);
    }
    ctx.setLineDash([]);
    if (d.arrows && s > 0.5) {
      ctx.fillStyle = `rgba(200,204,212,${lit ? 0.12 : 0.35})`;
      for (const e of this.links) {
        if (e.type !== 'imports') continue;
        const a = this.nodeById.get(e.source), b = this.nodeById.get(e.target), ang = Math.atan2(b.y - a.y, b.x - a.x), r = this.radius(b) * s + 2;
        const bx = X(b) - Math.cos(ang) * r, by = Y(b) - Math.sin(ang) * r;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - Math.cos(ang - 0.4) * 6, by - Math.sin(ang - 0.4) * 6); ctx.lineTo(bx - Math.cos(ang + 0.4) * 6, by - Math.sin(ang + 0.4) * 6); ctx.fill();
      }
    }
    // Nodos: carpetas como anillo, archivos como disco, símbolos como punto. Color = grupo.
    for (const n of this.live) {
      const x = X(n), y = Y(n), r = Math.max(1.1, this.radius(n) * Math.min(1.6, Math.max(0.55, Math.sqrt(s))));
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      const on = !lit || lit.has(n.id);
      ctx.globalAlpha = on ? (n.type === 'symbol' ? 0.8 : 1) : 1 - 0.88 * k;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      if (n.type === 'folder') { ctx.fillStyle = '#000'; ctx.fill(); ctx.strokeStyle = n.color; ctx.lineWidth = Math.max(1.2, r * 0.38); ctx.stroke(); }
      else { ctx.fillStyle = n.color; ctx.fill(); }
      if (n === this.selected) {
        ctx.globalAlpha = 1; ctx.strokeStyle = '#f2f3f5'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke();
        if (pulse < 1) { ctx.globalAlpha = (1 - pulse) * 0.7; ctx.beginPath(); ctx.arc(x, y, r + 4 + pulse * 16, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; }
      }
    }
    ctx.globalAlpha = 1;
    // Etiquetas: aparecen al acercar (umbral ajustable) y siempre para el foco y sus vecinos.
    const fadeAt = (this.fitScale || 1) * (0.9 + d.textFade * 1.6), fade = Math.max(0, Math.min(1, (s - fadeAt) / (fadeAt * 0.5)));
    if (this.small && !focus) return;
    ctx.font = '11px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const placed = [];
    const label = (n, alpha, strong) => {
      const x = X(n), y = Y(n) + this.radius(n) * Math.min(1.6, Math.max(0.55, Math.sqrt(s))) + 4;
      if (x < -60 || y < -20 || x > w + 60 || y > h + 20) return;
      const t = n.label.length > 34 ? n.label.slice(0, 33) + '…' : n.label, tw = ctx.measureText(t).width;
      const box = [x - tw / 2 - 2, y - 1, x + tw / 2 + 2, y + 13];
      if (!strong && placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return;
      placed.push(box);
      ctx.fillStyle = strong ? `rgba(245,246,248,${alpha})` : `rgba(196,199,206,${alpha})`;
      ctx.fillText(t, x, y);
    };
    if (focus) { label(focus, 1, true); for (const id of this.adj.get(focus.id) || []) { const n = this.nodeById.get(id); if (n.visible) label(n, 0.9, false); } }
    if (this.highlight && !focus) for (const id of this.highlight) { const n = this.nodeById.get(id); if (n?.visible) label(n, 0.9, false); }
    if (!lit && !this.small) for (const n of this.live) if (n.type === 'folder' && n.degree > 2) label(n, 0.75, false);
    if (fade > 0 && !lit) { const order = [...this.live].sort((a, b) => b.degree - a.degree); for (const n of order) label(n, fade * 0.85, false); }
  }
}

// Medidas del grafo visible: n, m, densidad, grado medio, componentes conexas y huérfanos (cálculo exacto).
function graphMeasures(g) {
  const n = g.live.length, m = g.links.length;
  const parent = new Map(g.live.map(x => [x.id, x.id]));
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const e of g.links) { const a = find(e.source), b = find(e.target); if (a !== b) parent.set(a, b); }
  const comps = new Set(g.live.map(x => find(x.id))).size;
  const deg = new Map(); for (const e of g.links) { deg.set(e.source, (deg.get(e.source) || 0) + 1); deg.set(e.target, (deg.get(e.target) || 0) + 1); }
  const orphans = g.live.filter(x => !deg.get(x.id)).length;
  return { n, m, density: n > 1 ? 2 * m / (n * (n - 1)) : 0, meanDegree: n ? 2 * m / n : 0, comps, orphans };
}
const num = (v, d = 2) => new Intl.NumberFormat(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
function renderReadout(g) {
  const k = graphMeasures(g);
  $('#graph-stats').innerHTML = `<span><i>n</i> ${fmt(k.n)}</span><span><i>m</i> ${fmt(k.m)}</span><span><i>ρ</i> ${num(k.density, 4)}</span><span><i>k̄</i> ${num(k.meanDegree)}</span><span>${fmt(k.comps)} ${k.comps === 1 ? 'componente' : 'componentes'}</span><span>${fmt(k.orphans)} ${k.orphans === 1 ? 'huérfano' : 'huérfanos'}</span>`;
  $('#graph-sim').textContent = g.settled ? 'Disposición estable' : `Simulando · α ${num(g.alpha, 3)}`;
  $('#graph-truncated').classList.toggle('hidden', !state.graph.truncated);
}
function renderGroups() {
  const hidden = new Set(graphPrefs.hiddenGroups);
  $('#group-list').innerHTML = (graphMain?.groups || []).map(gr => `<label class="group-row"><input type="checkbox" data-group="${esc(gr.name)}" ${hidden.has(gr.name) ? '' : 'checked'}/><i data-swatch="${esc(gr.color)}"></i><span>${esc(gr.name)}</span><small>${fmt(gr.count)}</small></label>`).join('') || '<div class="empty-inline">Sin grupos</div>';
  $$('#group-list [data-swatch]').forEach(el => { el.style.background = el.dataset.swatch; });
  $$('#group-list [data-group]').forEach(cb => cb.addEventListener('change', () => {
    const set = new Set(graphPrefs.hiddenGroups);
    cb.checked ? set.delete(cb.dataset.group) : set.add(cb.dataset.group);
    graphPrefs.hiddenGroups = [...set]; saveGraphPrefs(); graphMain.applyVisibility(); graphMini?.applyVisibility();
  }));
}
function syncGraphControls() {
  for (const [k, v] of Object.entries(graphPrefs.forces)) { const el = $(`#force-${k}`); if (el) el.value = v; }
  for (const k of ['nodeSize', 'linkWidth', 'textFade']) { const el = $(`#display-${k}`); if (el) el.value = graphPrefs.display[k]; }
  for (const k of ['arrows', 'orphans', 'inferred']) { const el = $(`#display-${k}`); if (el) el.checked = graphPrefs.display[k]; }
}

function filteredGraph(g) {
  const nodes = g.nodes.filter(n => state.graphTypes.has(n.type));
  const ids = new Set(nodes.map(n => n.id));
  return { nodes, edges: g.edges.filter(e => ids.has(e.source) && ids.has(e.target)) };
}

function setupGraphs() {
  if (!graphMain) graphMain = new NeuralGraph($('#graph-canvas'), { onSelect: node => inspectNode(node), onTick: g => renderReadout(g) });
  if (!graphMini) graphMini = new NeuralGraph($('#overview-canvas'), { small: true, onSelect: () => setView('graph') });
  const g = filteredGraph(state.graph);
  graphMain.setData(g);
  graphMini.setData({ nodes: state.graph.nodes.filter(n => n.type !== 'symbol'), edges: state.graph.edges });
  renderGroups(); renderReadout(graphMain);
  $('#graph-empty').classList.toggle('hidden', g.nodes.length > 0);
}

function clearInspector() {
  graphMain?.setHighlight(null);
  $('#inspector-panel')?.classList.add('hidden');
  $('#graph-inspector').innerHTML = '';
}

async function inspectNode(n) {
  if (!n) { clearInspector(); return; }
  if(n.note){jumpNote(n.note);return;}
  $('#inspector-panel').classList.remove('hidden');
  const neighbors = state.graph.edges.filter(e => e.source === n.id || e.target === n.id);
  const inferred = neighbors.filter(e => e.confidence === 'INFERRED').length;
  const typeLabel = n.type === 'folder' ? 'Carpeta' : n.type === 'symbol' ? 'Símbolo' : 'Archivo';
  const base = (n.type==='file'?'<button class="anchor-chip" data-source-path="'+esc(n.studio||n.rel)+'">Trazar desde aquí</button>':'') + `<div class="inspector-pill">${esc(typeLabel)}</div><h2 class="inspector-node-name">${esc(n.label)}</h2><div class="inspector-sub">${esc(n.rel || '')}</div><div class="inspector-info"><span>Relaciones</span><b>${fmt(neighbors.length)}</b><span>Extraídas / inferidas</span><b>${fmt(neighbors.length - inferred)} / ${fmt(inferred)}</b><span>Categoría</span><b>${esc(CATEGORY_LABEL[n.category] || n.category)}</b><span>Grupo</span><b>${esc(n.group || '—')}</b>${n.lines ? `<span>Líneas</span><b>${fmt(n.lines)}</b>` : ''}${n.line ? `<span>Definición</span><b>L${fmt(n.line)}</b>` : ''}</div>`;
  const neighborIds = new Set([n.id, ...neighbors.map(e => e.source), ...neighbors.map(e => e.target)]);
  graphMain.setHighlight(neighborIds);
  if (n.type === 'folder') { $('#graph-inspector').innerHTML = base; return; }
  $('#graph-inspector').innerHTML = base + '<div class="impact-box"><div class="section-label">Impacto</div><div class="empty-inline">Calculando…</div></div>';
  const imp = await run('impact', { file: n.rel }, true);
  if (!imp || graphMain.selected !== n) return;
  // Resaltar el alcance del cambio: archivo + dependientes transitivos.
  const files = new Set([n.rel, ...imp.affected.map(a => a.file)]);
  const scope = new Set([n.id, ...graphMain.nodes.filter(x => x.rel && files.has(x.rel)).map(x => x.id)]);
  graphMain.setHighlight(scope);
  $('#graph-inspector').innerHTML = base + `<div class="impact-box"><div class="impact-head"><span class="section-label">Impacto si cambia</span><span class="risk ${esc(imp.risk)}">${esc(RISK_LABEL[imp.risk])}</span></div>
    ${imp.requiresConfirmation ? `<div class="impact-warn">${icon('alert')}<span>Hay reglas bloqueantes en el alcance: confirma antes de cambiar.</span></div>` : ''}
    <div class="impact-list">${imp.affected.slice(0, 8).map(a => `<button class="impact-row" data-file="${esc(a.file)}"><span>${esc(a.file)}</span><small>+${a.depth}</small></button>`).join('') || '<div class="empty-inline">Ningún archivo importa este (según el índice).</div>'}${imp.affected.length > 8 ? `<div class="empty-inline">y ${imp.affected.length - 8} más…</div>` : ''}</div>
    ${imp.contracts.length ? `<div class="impact-rules">${imp.contracts.map(c => `<div class="impact-rule"><span class="state-tag ${esc(c.status)}">${esc(STATUS_LABEL[c.status])}</span> ${esc(c.description)}</div>`).join('')}</div>` : ''}
    <div class="fine-print">${esc(imp.confidence)}</div></div>
    <div class="inspector-actions"><button id="inspect-open" class="btn-primary">Ver archivo ${icon('arrow')}</button><button id="inspect-protect" class="secondary-button" title="Crear regla: este archivo no debe cambiar">${icon('lock')} Proteger</button></div>`;
  $('#inspect-open').addEventListener('click', () => openFile(n.rel));
  $('#inspect-protect').addEventListener('click', async () => {
    const res = await run('addContract', { file: n.rel, kind: 'unchanged', severity: 'blocker', description: `No modificar ${n.rel} sin revisión` });
    if (res) { await run('checkContracts', {}, true); await refreshAll(); flash('Archivo protegido: cualquier cambio hará fallar la regla.'); }
  });
  $$('#graph-inspector [data-file]').forEach(el => el.addEventListener('click', () => { const t = graphMain.nodes.find(x => x.id === 'f:' + el.dataset.file); if (t) { graphMain.select(t, true); graphMain.centerOn(t); } else openFile(el.dataset.file); }));
}

// ---------- paleta de comandos (Ctrl+K) ----------
let paletteItems = [], paletteIndex = 0, paletteReturnFocus = null, paletteSignals = null, paletteSignalsKey = '';
// Recientes: archivos abiertos hace poco, por proyecto (solo en este equipo).
function recentFiles() { try { return JSON.parse(localStorage.getItem('sentinel.recent.' + state.selected) || '[]'); } catch { return []; } }
function pushRecent(file) { try { localStorage.setItem('sentinel.recent.' + state.selected, JSON.stringify([file, ...recentFiles().filter(f => f !== file)].slice(0, 12))); } catch { /* sin almacenamiento */ } }
// Coincidencia difusa: letras en orden; premia inicios de palabra, tramos seguidos y el nombre final de la ruta.
function fuzzy(q, text) {
  if (!q) return { score: 0, hits: [] };
  const t = text.toLowerCase(), base = Math.max(t.lastIndexOf('/'), t.lastIndexOf('.', t.length - 6)) + 1;
  const boundary = i => i === 0 || /[\s/._\-:(]/.test(t[i - 1]) || (text[i] >= 'A' && text[i] <= 'Z' && !(text[i - 1] >= 'A' && text[i - 1] <= 'Z'));
  // Alineación óptima (programación dinámica, como fzf): "dlgctrl" elige Dialogo…Control del nombre final,
  // no la primera "d" que aparezca. O(consulta × texto).
  const n = t.length, m = q.length;
  if (m > n) return null;
  const NEG = -1e9, score = [], from = [];
  for (let i = 0; i < m; i++) {
    const row = new Float64Array(n).fill(NEG), back = new Int32Array(n).fill(-1);
    let best = NEG, bestAt = -1; // mejor valor de la fila anterior hasta j-2 (permite hueco)
    for (let j = i; j < n; j++) {
      if (i > 0 && j >= 2 && score[i - 1][j - 2] > best) { best = score[i - 1][j - 2]; bestAt = j - 2; }
      if (t[j] !== q[i]) continue;
      const own = 1 + (boundary(j) ? 8 : 0) + (j >= base ? 2 : 0);
      if (i === 0) { row[j] = own + (boundary(j) ? 6 : -4) - Math.min(3, j * 0.04); continue; }
      const glued = j > 0 && score[i - 1][j - 1] > NEG ? score[i - 1][j - 1] + 5 : NEG;
      const gap = best > NEG ? best - 1.5 - (boundary(j) ? 0 : 1.5) : NEG; // letra suelta a mitad de palabra: castigo
      if (glued >= gap && glued > NEG) { row[j] = own + glued; back[j] = j - 1; }
      else if (gap > NEG) { row[j] = own + gap; back[j] = bestAt; }
    }
    score.push(row); from.push(back);
  }
  let end = -1, top = NEG;
  for (let j = 0; j < n; j++) if (score[m - 1][j] > top) { top = score[m - 1][j]; end = j; }
  if (end < 0) return null;
  const hits = [];
  for (let i = m - 1, j = end; i >= 0; i--) { hits.unshift(j); j = from[i][j]; }
  if (t.includes(q)) top += 8 + (t.startsWith(q, base) ? 10 : 0);
  return { score: top - n * 0.01, hits };
}
function marked(text, hits) {
  if (!hits?.length) return esc(text);
  const set = new Set(hits); let out = '';
  for (let i = 0; i < text.length; i++) out += set.has(i) ? `<mark>${esc(text[i])}</mark>` : esc(text[i]);
  return out;
}
async function loadPaletteSignals() {
  const key = state.selected + '|' + (state.stats?.updatedAt || '');
  if (paletteSignalsKey === key) return;
  paletteSignalsKey = key; paletteSignals = null;
  const r = await run('signals', { limit: 4000 }, true);
  if (paletteSignalsKey === key) { paletteSignals = r?.items || []; if (!$('#palette').classList.contains('hidden')) renderPalette(); }
}
const SIG_LABEL = { attribute: 'Atributo', remote: 'Remote', bindable: 'Bindable', global: '_G', tag: 'Tag' };
// Prefijos como en Obsidian: > comandos · @ símbolos · # memoria · ! señales · / archivos
function paletteCommands(raw) {
  const prefix = /^[>@#!/]/.test(raw.trim()) ? raw.trim()[0] : '';
  const q = (prefix ? raw.trim().slice(1) : raw).trim().toLowerCase();
  const want = k => !prefix || prefix === k;
  const items = [];
  if (want('>')) items.push(
    ...Object.entries(views).map(([k, v]) => ({ label: `Ir a ${v}`, hint: 'Vista', run: () => setView(k) })),
    { label: 'Reindexar proyecto', hint: 'Acción', run: reindex },
    { label: 'Ejecutar verificaciones', hint: 'Acción', run: () => $('#check-rules').click() },
    { label: 'Exportar ProofPack', hint: 'Acción', run: () => $('#export-proof').click() },
    { label: 'Nueva nota', hint: 'Acción', run: () => window.sentinelEditor.newNote() },
    { label: 'Abrir la nota de hoy', hint: 'Acción', run: () => window.sentinelEditor.dailyNote() },
    { label: 'Nuevo canvas', hint: 'Acción', run: () => { setView('canvas'); window.sentinelCanvas.create(); } },
    { label: 'Acceso desde el móvil', hint: 'Acción', run: () => { setView('settings'); $('#lan-panel').scrollIntoView(); } },
    { label: 'Plugins', hint: 'Acción', run: () => { setView('settings'); $('#plugins-panel').scrollIntoView(); } },
    ...(window.__pluginCommands || []).map(c => ({ label: c.label, hint: 'Plugin', run: c.run })),
    { label: 'Sincronizar con Obsidian', hint: 'Acción', run: () => { setView('notes'); $('#vault-dir')?.focus(); } },
    { label: 'Nueva nota de memoria', hint: 'Acción', run: () => { setView('notes'); $('#note-input').focus(); } },
    { label: 'Ver señales sospechosas', hint: 'Acción', run: () => { openPalette('!'); } },
    { label: 'Añadir proyecto', hint: 'Acción', run: openModal },
    ...state.projects.filter(p => p.id !== state.selected).map(p => ({ label: `Cambiar a ${p.name}`, hint: 'Proyecto', run: () => switchProject(p.id) })));
  const recent = recentFiles();
  if (want('/')) items.push(...state.files.map(f => ({ label: f.studio || f.file, sub: f.studio ? f.file : undefined, hint: recent.includes(f.file) ? 'Reciente' : 'Archivo', boost: recent.includes(f.file) ? 8 - recent.indexOf(f.file) * 0.5 : 0, run: () => openFile(f.file) })));
  if (want('@') && (q || prefix)) for (const f of state.files) for (const s of f.symbols || []) items.push({ label: `${s.name}`, sub: f.studio || f.file, hint: `Símbolo · L${s.line}`, run: () => openFile(f.file, true, s.line) });
  if (want('#')) items.push(...state.notes.map(n => ({ label: n.title || (n.text || '').split('\n')[0].slice(0, 90), hint: n.status === 'stale' ? 'Nota · desactualizada' : 'Nota', run: () => openNote(n.id) })));
  if (want('!')) {
    if (!paletteSignals) items.push({ label: 'Cargando señales…', hint: '', run: () => {} });
    else items.push(...paletteSignals.filter(s => prefix || q).map(s => ({ label: s.key, sub: `${s.writers.length} escriben · ${s.readers.length} leen${s.issue ? ' · ⚠ ' + s.issue : ''}`, hint: SIG_LABEL[s.kind] || s.kind, boost: s.issue && prefix === '!' && !q ? s.weight : 0, run: () => { const w = s.writers[0] || s.readers[0]; if (w) openFile(w.file, true, w.line); } })));
  }
  let list;
  if (!q) {
    list = prefix ? items.sort((a, b) => (b.boost || 0) - (a.boost || 0)) : [...items.filter(i => i.hint === 'Reciente').sort((a, b) => b.boost - a.boost), ...items.filter(i => i.hint === 'Vista' || i.hint === 'Acción')];
  } else {
    // Solo se busca en la etiqueta (ruta de Studio, símbolo, título): el nombre interno del mirror solo mete ruido.
    list = items.map(c => { const m = fuzzy(q, c.label); return m && { ...c, score: m.score + (c.boost || 0), hits: m.hits }; }).filter(Boolean).sort((a, b) => b.score - a.score);
  }
  list = list.slice(0, 60);
  if (q && !prefix) list.push({ label: `Buscar contexto: “${raw.trim()}”`, hint: 'Contexto', run: () => { setView('cost'); $('#context-query').value = raw.trim(); renderContext(raw.trim(), Number($('#context-budget').value)); } });
  return list;
}
function renderPalette() {
  paletteItems = paletteCommands($('#palette-input').value);
  paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
  $('#palette-list').innerHTML = paletteItems.map((c, i) => `<li role="option" id="pal-${i}" aria-selected="${i === paletteIndex}" class="${i === paletteIndex ? 'active' : ''}" data-i="${i}"><span class="pal-main"><span class="pal-label">${marked(c.label, c.hits)}</span>${c.sub ? `<span class="pal-sub">${esc(c.sub)}</span>` : ''}</span><small>${esc(c.hint)}</small></li>`).join('') || '<li class="empty-inline">Sin resultados. Prefijos: &gt; comandos · @ símbolos · # memoria · ! señales · / archivos</li>';
  $('#palette-input').setAttribute('aria-activedescendant', paletteItems.length ? `pal-${paletteIndex}` : '');
  $(`#pal-${paletteIndex}`)?.scrollIntoView({ block: 'nearest' });
  $$('#palette-list [data-i]').forEach(el => el.addEventListener('click', () => { paletteIndex = Number(el.dataset.i); runPalette(); }));
}
function openPalette(prefix = '') { if ($('#palette').classList.contains('hidden')) paletteReturnFocus = document.activeElement; $('#palette').classList.remove('hidden'); $('#palette-input').value = typeof prefix === 'string' ? prefix : ''; paletteIndex = 0; renderPalette(); $('#palette-input').focus(); loadPaletteSignals(); }
function closePalette() { $('#palette').classList.add('hidden'); paletteReturnFocus?.focus?.(); }
function runPalette() { const c = paletteItems[paletteIndex]; closePalette(); c?.run(); }

// ---------- modal ----------
let modalReturnFocus = null;
function openModal() { modalReturnFocus = document.activeElement; $('#modal-overlay').classList.remove('hidden'); $('#new-project-name').focus(); }
function closeModal() { if ($('#modal-overlay').classList.contains('hidden')) return; $('#modal-overlay').classList.add('hidden'); modalReturnFocus?.focus?.(); }
function trapFocus(container, e) {
  if (e.key !== 'Tab') return;
  const f = [...container.querySelectorAll('button,input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// ---------- eventos ----------
function initEvents() {
  $$('[data-view]').forEach(el => el.addEventListener('click', () => setView(el.dataset.view)));
  $('#project-switch').addEventListener('click', () => { const m = $('#project-menu'); m.classList.toggle('hidden'); $('#project-switch').setAttribute('aria-expanded', String(!m.classList.contains('hidden'))); });
  document.addEventListener('click', e => { if (!e.target.closest('.workspace-switch')) { $('#project-menu').classList.add('hidden'); $('#project-switch').setAttribute('aria-expanded', 'false'); } });
  $('#add-project').addEventListener('click', openModal);
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal-overlay').addEventListener('click', e => { if (e.target.id === 'modal-overlay') closeModal(); });
  $('#modal-overlay').addEventListener('keydown', e => trapFocus($('#modal-overlay .modal'), e));
  $('#choose-folder').addEventListener('click', async () => {
    if (window.sentinelDesktop?.pickFolder) { const folder = await window.sentinelDesktop.pickFolder(); if (folder) $('#new-project-root').value = folder; }
    else flash('En el navegador, pega la ruta de tu carpeta. En Windows, la app de escritorio abre el selector.');
  });
  $('#add-project-form').addEventListener('submit', async e => {
    e.preventDefault();
    const root = $('#new-project-root').value.trim(), name = $('#new-project-name').value.trim(), type = $('#new-project-type').value;
    const item = await withActivity('indexing', 'Indexando nuevo proyecto…', () => run('addProject', { root, name, type }));
    if (item) { closeModal(); e.target.reset(); await refreshAll(); flash('Proyecto indexado: ' + item.name); }
  });
  for (const id of ['quick-rescan', 'overview-scan', 'files-rescan']) $('#' + id).addEventListener('click', reindex);
  $('#explore-graph').addEventListener('click', () => setView('graph'));
  $('#overview-check').addEventListener('click', () => $('#check-rules').click());
  $('#overview-context').addEventListener('click', () => { setView('cost'); $('#context-query').focus(); });
  $('#overview-contracts').addEventListener('click', () => setView('contracts'));
  $('#global-search').addEventListener('click', () => openPalette());
  $('#vault-form').addEventListener('submit', syncVault);
  $('#vault-pick').addEventListener('click', async () => {
    if (window.sentinelDesktop?.pickFolder) { const folder = await window.sentinelDesktop.pickFolder(); if (folder) $('#vault-dir').value = folder; }
    else flash('En el navegador, pega la ruta de la bóveda. La app de escritorio abre el selector.');
  });
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && (k === 'k' || k === 'p') && !e.shiftKey) { e.preventDefault(); openPalette(); }
    else if (mod && k === 'p' && e.shiftKey) { e.preventDefault(); openPalette('>'); }
    else if (mod && k === 'o') { e.preventDefault(); openPalette('/'); }
    else if (mod && e.shiftKey && k === 'f') { e.preventDefault(); openPalette('!'); }
    if (e.key === 'Escape') { closeModal(); if (!$('#palette').classList.contains('hidden')) closePalette(); $('#project-menu').classList.add('hidden'); }
  });
  $('#palette-input').addEventListener('input', () => { paletteIndex = 0; renderPalette(); });
  $('#palette-input').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(paletteItems.length - 1, paletteIndex + 1); renderPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(0, paletteIndex - 1); renderPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); runPalette(); }
  });
  $('#palette').addEventListener('click', e => { if (e.target.id === 'palette') closePalette(); });
  $('#palette').addEventListener('keydown', e => trapFocus($('#palette .palette-box'), e));
  $('#reset-graph').addEventListener('click', () => { graphMain.recenter(); graphMain.select(null, true); });
  $('#zoom-in').addEventListener('click', () => graphMain.zoom(1.25));
  $('#zoom-out').addEventListener('click', () => graphMain.zoom(0.8));
  $('#graph-settings-toggle').addEventListener('click', () => { const p = $('#graph-panel'); p.classList.toggle('hidden'); $('#graph-settings-toggle').setAttribute('aria-expanded', String(!p.classList.contains('hidden'))); if (!graphMain.userMoved) graphMain.recenter(); });
  $('#inspector-close').addEventListener('click', () => graphMain.select(null, true));
  for (const k of Object.keys(GRAPH_DEFAULTS.forces)) $(`#force-${k}`).addEventListener('input', e => { graphPrefs.forces[k] = Number(e.target.value); saveGraphPrefs(); graphMain.reheat(0.5); });
  for (const k of ['nodeSize', 'linkWidth', 'textFade']) $(`#display-${k}`).addEventListener('input', e => { graphPrefs.display[k] = Number(e.target.value); saveGraphPrefs(); graphMain.requestDraw(); graphMini?.requestDraw(); });
  for (const k of ['arrows', 'orphans', 'inferred']) $(`#display-${k}`).addEventListener('change', e => { graphPrefs.display[k] = e.target.checked; saveGraphPrefs(); graphMain.applyVisibility(); graphMini?.applyVisibility(); graphMain.requestDraw(); });
  $('#graph-defaults').addEventListener('click', () => { Object.assign(graphPrefs, structuredClone(GRAPH_DEFAULTS)); saveGraphPrefs(); syncGraphControls(); renderGroups(); graphMain.applyVisibility(); graphMini?.applyVisibility(); });
  syncGraphControls();
  $$('[data-graph-type]').forEach(chip => chip.addEventListener('click', () => {
    const t = chip.dataset.graphType;
    if (state.graphTypes.has(t) && state.graphTypes.size > 1) state.graphTypes.delete(t); else state.graphTypes.add(t);
    chip.setAttribute('aria-pressed', String(state.graphTypes.has(t)));
    setupGraphs();
  }));
  let debounce = null;
  $('#graph-filter').addEventListener('input', e => {
    clearTimeout(debounce);
    debounce = setTimeout(async () => {
      const g = await run('graph', { filter: e.target.value, limit: 2500 }, true);
      if (g) { state.graph = g; setupGraphs(); }
    }, 200);
  });
  $('#files-filter').addEventListener('input', renderFiles);
  $('#rule-kind').addEventListener('change', syncRuleForm);
  $('#check-rules').addEventListener('click', async () => {
    const result = await withActivity('checking', 'Verificando reglas…', () => run('checkContracts'));
    if (result) {
      await refreshAll();
      const s = result.proofpack.summary;
      flash(`Verificación: ${s.passed} aprobadas · ${s.failed} incumplidas · ${s.unknown + s.stale} sin evidencia`, s.failed > 0);
    }
  });
  $('#contract-form').addEventListener('submit', async e => {
    e.preventDefault();
    const args = { description: $('#rule-description').value.trim(), file: $('#rule-file').value, kind: $('#rule-kind').value, needle: $('#rule-needle').value, severity: $('#rule-severity').value };
    const res = await run('addContract', args);
    if (res) { e.target.reset(); syncRuleForm(); await refreshAll(); flash('Regla registrada: queda "sin evidencia" hasta que la ejecutes.'); }
  });
  $('#export-proof').addEventListener('click', async () => {
    const proof = await run('proofpack');
    if (!proof) return;
    const data = JSON.stringify(proof, null, 2);
    if (window.sentinelDesktop?.saveProof) { const ok = await window.sentinelDesktop.saveProof(data); if (ok) flash('ProofPack exportado'); }
    else { const url = URL.createObjectURL(new Blob([data], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = 'sentinel-proofpack.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); flash('ProofPack descargado'); }
  });
  $('#note-form').addEventListener('submit', async e => {
    e.preventDefault();
    const anchor = $('#note-anchor').value;
    const n=editingNote;
    const files=anchor?[anchor]:[];
    const args={projectId:state.selected,text:$('#note-input').value,kind:$('#note-kind').value,agent:'user',files};
    if(n){args.id=n.id;args.expectedRev=n.rev;}
    const res=await run(n?'updateNote':'addNote',args);
    if (res) { resetNote(); await refreshAll(); flash('Guardado en la memoria del proyecto'); }
  });
  $('#context-form').addEventListener('submit', async e => { e.preventDefault(); const query = $('#context-query').value.trim(); if (query) await renderContext(query, Number($('#context-budget').value)); });
  const pref = (id, key) => $(id).addEventListener('change', async e => { const settings = await run('updateSettings', { settings: { [key]: e.target.checked } }); if (settings) { state.settings = settings; renderSettings(); graphMain?.requestDraw(); } });
  $$('[data-agent-tab]').forEach(b => b.addEventListener('click', () => { agentTab = b.dataset.agentTab; renderAgentSetup(); }));
  $('#agent-copy').addEventListener('click', async e => {
    const btn = e.currentTarget;
    try { await navigator.clipboard.writeText($('#agent-snippet').textContent); btn.textContent = 'Copiado'; btn.classList.add('done'); }
    catch { const r = document.createRange(); r.selectNodeContents($('#agent-snippet')); getSelection().removeAllRanges(); getSelection().addRange(r); flash('Selecciona y copia con Ctrl+C'); return; }
    setTimeout(() => { btn.textContent = 'Copiar'; btn.classList.remove('done'); }, 1600);
  });
  pref('#pref-reduce', 'reduceMotion'); pref('#pref-motion', 'motionOverride'); pref('#pref-tray', 'closeToTray'); pref('#pref-contrast', 'highContrast');
  $('#pref-lang')?.addEventListener('change', e => window.sfI18n && window.sfI18n.setLang(e.target.value));
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => graphMain?.setActive(false));
  if (window.sentinelDesktop?.onRefresh) window.sentinelDesktop.onRefresh(() => refreshAll());
  // Otro agente (CLI/MCP) puede cambiar el estado: al volver a la ventana se refresca.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAll(); });
}

// ---------- móvil (red local) ----------
async function renderLan() {
  const box = $('#lan-state');
  if (!box) return;
  if (state.remote) { $('#lan-panel').hidden = true; return; }
  const s = await run('lanStatus', {}, true);
  if (!s) { box.textContent = 'No disponible.'; return; }
  $('#lan-toggle').textContent = s.running ? 'Desactivar acceso desde el móvil' : 'Activar acceso desde el móvil';
  $('#lan-toggle').classList.toggle('btn-primary', !s.running);
  $('#lan-toggle').classList.toggle('secondary-button', s.running);
  box.innerHTML = s.running
    ? `<div class="lan-code" aria-label="Código de emparejamiento">${esc(s.code.slice(0, 3))} ${esc(s.code.slice(3))}</div><p>En el móvil, abre el navegador y entra en:</p>${s.urls.map(u => `<code class="lan-url">${esc(u)}</code>`).join('') || '<p class="fine-print">No se encontró una red local. Conéctate a una Wi-Fi.</p>'}<p class="fine-print">${s.devices} ${s.devices === 1 ? 'dispositivo conectado' : 'dispositivos conectados'}. Para añadirlo a la pantalla de inicio, usa «Añadir a pantalla de inicio» en el menú del navegador.</p>`
    : '<p class="fine-print">Apagado. Nadie más en la red puede ver Sentinel.</p>';
  // El código rota tras cada uso: mientras Ajustes está abierto y el acceso activo, se vuelve a consultar.
  clearTimeout(lanTimer);
  if (s.running) lanTimer = setTimeout(() => { if (state.view === 'settings' && !document.hidden) renderLan(); }, 4000);
}
async function toggleLan() {
  const s = await run('lanStatus', {}, true);
  await run(s?.running ? 'lanStop' : 'lanStart', {});
  renderLan();
}
let lanTimer = null;

window.addEventListener('DOMContentLoaded', async () => {
  atlasInit();
  initEvents();
  editorInit();
  canvasInit();
  pluginsInit();
  $('#lan-toggle').addEventListener('click', toggleLan);
  // Abierto desde el móvil (otra máquina de la red): modo remoto, con menos acciones disponibles.
  state.remote = !window.__sentinelOffline && !/^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  document.body.classList.toggle('remote', state.remote);
  syncRuleForm();
  clearInspector();
  document.body.dataset.activity = 'idle';
  await refreshAll();
  setView(state.remote || matchMedia('(max-width: 760px)').matches ? 'write' : 'graph');
  startPulse();
  if (!state.remote) window.sentinelPlugins.load(); // desde el móvil los plugins no se cargan
  // Instalable como app (PWA). Los navegadores solo permiten service workers en localhost o HTTPS.
  if ('serviceWorker' in navigator && window.isSecureContext && !window.sentinelDesktop) navigator.serviceWorker.register('/sw.js').catch(() => {});
});

function startPulse(){
 if(window.__sentinelOffline)return;
 const box=document.querySelector('#studio-pulse');
 let previous='',last='';
 async function tick(){
  try{
   if(document.hidden)return;
   const p=await api('pulse');
   if(p.remote&&!state.remote){state.remote=true;document.body.classList.add('remote');}
   const stamp=p.selected+'|'+p.index+'|'+p.notesRev+'|'+p.canvasRev;
   if(stamp!==last&&(last||p.selected!==state.selected||p.index!==state.stats?.updatedAt))await refreshAll();
   last=stamp;
   const key=JSON.stringify(p);
   if(previous===key)return;
   previous=key;
   const live=p.link?.connected;
   box.dataset.live=live?'yes':'no';
   const open=box.querySelector('details')?.open;
   box.replaceChildren();
   function line(parent,tag,str){const el=document.createElement(tag);el.textContent=str;parent.append(el);return el;}
   line(box,'strong',live?'Studio Link · '+p.link.place+' · conectado':p.link?'Studio Link · esperando a Studio':'Sentinel · rendimiento por tarea');
   line(box,'p',(state.stats?.overlaps||0)+' propiedades con varios escritores posibles · '+(state.stats?.edges||0)+' relaciones · '+(state.stats?.cacheHits||0)+' archivos reutilizados');
   const d=line(box,'details',''); d.open=!!open;
   line(d,'summary','Mediciones de Codex · '+p.tasks.length);
   if(!p.tasks.length)line(d,'p','Iniciá una medición desde la CLI con task start y cerrala con task stop. Para comparar, usá la misma etiqueta con --mode baseline.');
   for(const row of p.tasks){
    const diff=row.delta==null?'sin comparación':row.delta.toLocaleString()+' tokens de diferencia ('+Math.round(100*row.delta/row.baseline)+' %)';
    line(d,'p',row.label+' · '+row.mode+' · '+row.total.toLocaleString()+' tokens · '+row.cached.toLocaleString()+' en caché · '+row.known+'/'+row.requests+' registros · '+diff);
   }
  }catch(e){previous='';}finally{setTimeout(tick,2600);}
 }
 tick();
}
