'use strict';
// Sentinel Fusion — motor local (v0.2).
// Responsabilidades: proyectos, índice con hashes, grafo heurístico, contexto acotado,
// contratos verificables (Contract/Promise), ProofPack, impacto, memoria con anclas
// (Continuity) y persistencia segura entre procesos (SyncGuard).
//
// Principios: solo lectura sobre los proyectos del usuario, sin red, sin telemetría,
// estados honestos (passed / failed / unknown / stale) y métricas marcadas como proxy.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { EXCLUDED_DIRS, isSecretPath, hasPrivateKey, redactDeep } = require('./security');

const ROOT = path.resolve(__dirname, '..');
const VERSION = (() => { try { return require('../package.json').version; } catch { return '0.0.0'; } })();
const DEFAULT_HOME = process.env.SENTINEL_HOME || path.join(
  process.platform === 'win32'
    ? (process.env.APPDATA || os.homedir())
    : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')),
  'SentinelFusion');

const EXTS = new Set(['.lua', '.luau', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.rs', '.go', '.java', '.cs', '.c', '.cpp', '.h', '.hpp', '.rb', '.php', '.html', '.css', '.scss', '.json', '.md', '.txt', '.toml', '.yaml', '.yml', '.sql', '.xml', '.sh', '.ps1', '.csv']);
const EXCLUDE = EXCLUDED_DIRS; // compatibilidad con v0.1
const GRAPH_NODE_CAP = 4000, GRAPH_EDGE_CAP = 9000;
const atlas=require('./atlas');
function markdown(value){
 const text=String(value||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();
 if(text.length>120000||hasPrivateKey(text)) throw Error('Revisá la longitud o si hay claves privadas en la nota');
 return text;
}
const EXTRACTOR = 9; // versión del extractor de símbolos: al subirla se reextraen los archivos aunque no cambien
const SOURCE_CACHE = new Map(); // proyecto+archivo → contenido, invalidado por mtime/tamaño (proceso local)
const MAX_FILES = 3000, MAX_SIZE = 450000, MAX_BYTES = 45000000;
const CONTRACT_KINDS = ['contains', 'not_contains', 'regex', 'not_regex', 'unchanged', 'exists'];
const SEVERITIES = ['blocker', 'major', 'minor'];
const NOTE_KINDS = ['note', 'decision', 'risk', 'state', 'evidence'];
const STATUSES = ['passed', 'failed', 'unknown', 'stale'];
// Palabras vacías (es/en) que no deben dominar la selección léxica.
const STOPWORDS = new Set(('the of and or to in on for is are was be by with from at as it this that how what where when why which who does do an ' +
  'el la los las de del y o en un una unos unas que como donde cuando por para con es son se su sus al lo le les me mi tu qué cómo dónde cuál').split(' '));

// ---------- utilidades ----------
const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const sanitize = s => String(s || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, 1600);
const sanitizeLine = s => String(s || '').replace(/[\u0000-\u001f]/g, '').slice(0, 1600);
const norm = s => s.replace(/\\/g, '/');
const tokenize = s => (String(s).toLowerCase().match(/[\p{L}\p{N}_]+/gu) || []).filter(v => v.length > 1).slice(0, 50);
const clone = obj => JSON.parse(JSON.stringify(obj));
const nowIso = () => new Date().toISOString();
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.' + uid() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  for(let n=0;;n++){
    try { fs.renameSync(tmp,file); break; }
    catch(err){
      if(process.platform!=='win32'||n>=5||!['EPERM','EBUSY','EACCES'].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10*(n+1));
    }
  }
}

function isInside(root, candidate) {
  const rel = path.relative(root, candidate);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function safeProjectRoot(folder) {
  if (typeof folder !== 'string' || !folder.trim() || folder.length > 2048) throw new Error('Carpeta no válida');
  const resolved = fs.realpathSync(path.resolve(folder));
  if (!fs.statSync(resolved).isDirectory()) throw new Error('No es una carpeta');
  if (resolved === path.parse(resolved).root) throw new Error('No se permite indexar la raíz de un disco');
  if (resolved === os.homedir()) throw new Error('Elige una carpeta de proyecto, no toda la carpeta de usuario');
  return resolved;
}

// Resuelve una ruta relativa dentro del proyecto, rechazando traversal, symlinks/junctions y secretos.
function safeFile(root, rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 1000 || path.isAbsolute(rel) || rel.includes('\0')) throw new Error('Archivo no válido');
  if (isSecretPath(rel)) throw new Error('Archivo protegido (posible secreto)');
  const full = path.resolve(root, rel);
  if (!isInside(root, full)) throw new Error('Ruta fuera del proyecto');
  if (fs.lstatSync(full).isSymbolicLink()) throw new Error('Enlace simbólico no permitido');
  const real = fs.realpathSync(full);
  if (!isInside(root, real)) throw new Error('Archivo fuera del proyecto');
  return real;
}

function category(rel) {
  const ext = path.extname(rel).toLowerCase();
  if (['.lua', '.luau'].includes(ext)) return 'luau';
  if (['.md', '.txt'].includes(ext)) return 'docs';
  if (['.json', '.yaml', '.yml', '.toml', '.xml'].includes(ext)) return 'config';
  if (['.csv'].includes(ext)) return 'data';
  if (['.css', '.scss', '.html'].includes(ext)) return 'ui';
  return 'code';
}

// Extracción heurística (regex). Confianza: EXTRACTED para definiciones literales; no es un parser completo.
function symbolsFor(rel, source) {
  const ext = path.extname(rel).toLowerCase();
  const results = [];
  let patterns;
  if (ext === '.lua' || ext === '.luau') patterns = [/\b(?:local\s+)?function\s+([\w.:]+)\s*\(/g, /\b([\w.]+)\s*=\s*function\s*\(/g];
  else if (['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx'].includes(ext)) patterns = [/\b(?:export\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/g, /\b(?:class|interface)\s+(\w+)/g, /\b(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\b|\([^()\n]*\)\s*=>|[\w$]+\s*=>)/g,
    // Métodos de clase/objeto con sangría: `  async foo (a) {`, `  static get bar() {`, `  #priv() {`
    /^[ \t]+(?:(?:static|async|get|set|public|private|protected|override|readonly)\s+)*\*?(#?[A-Za-z_$][\w$]*)\s*(?:<[^>\n]*>)?\s*\([^)\n]*\)\s*(?::\s*[^{\n]+)?\{/gm];
  else if (ext === '.py') patterns = [/^\s*(?:async\s+)?def\s+(\w+)\s*\(/gm, /^\s*class\s+(\w+)/gm];
  else if (ext === '.md') patterns = [/^#{1,3}\s+(.+?)\s*$/gm];
  else if (['.json', '.txt', '.csv', '.yaml', '.yml', '.toml', '.xml', '.html', '.css', '.scss'].includes(ext)) patterns = [];
  else patterns = [/\b(?:function|class|struct|fn|interface)\s+(\w+)/g];
  const seen = new Set();
  for (const re of patterns) {
    let m;
    while ((m = re.exec(source)) && results.length < 600) {
      const label = m[1].slice(0, 80);
      if (KEYWORDS.has(label)) continue;
      const line = source.slice(0, m.index).split('\n').length;
      if (!seen.has(label + line)) { results.push({ name: label, line }); seen.add(label + line); }
    }
  }
  return results;
}

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'with', 'else', 'do', 'try', 'super', 'constructor_']);

function importsFor(rel, source) {
  const out = [];
  const patterns = [
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\b(?:import|from)\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*(script(?:\.[A-Za-z_]\w*)+)\s*\)/g,
    /\bfrom\s+([\w.]+)\s+import\b/g
  ];
  for (const re of patterns) { let m; while ((m = re.exec(source)) && out.length < 60) out.push(m[1]); }
  return Array.from(new Set(out));
}

function resolveImport(sourceRel, spec, files) {
  const candidates = [];
  if (spec.startsWith('script.')) {
    const parts = spec.split('.').slice(1);
    let folder = sourceRel;
    for (const p of parts) { if (p === 'Parent') folder = path.posix.dirname(folder); else if (p !== 'script') folder = path.posix.join(folder, p); }
    candidates.push(folder);
  } else if (spec.startsWith('.')) {
    candidates.push(path.posix.normalize(path.posix.join(path.posix.dirname(sourceRel), spec)));
  } else if (!spec.includes('/') && !spec.includes('.')) {
    candidates.push(path.posix.join(path.posix.dirname(sourceRel), spec));
  } else if (/^[\w]+(\.[\w]+)+$/.test(spec)) {
    candidates.push(spec.replace(/\./g, '/')); // python: from pkg.mod import x
  }
  for (const p of candidates) {
    for (const ext of ['', '.luau', '.lua', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.py', '.json', '.md', '/init.luau', '/init.lua', '/index.js', '/index.ts', '/__init__.py']) {
      const q = p + ext;
      if (files.has(q)) return q;
    }
  }
  return null;
}

function emptyState() {
  return { version: 2, rev: 0, projects: [], selected: null, index: {}, contracts: {}, notes: {}, benchmarks: [], settings: { reduceMotion: false, closeToTray: true, theme: 'violet' } };
}

// Fin del bloque que empieza en la línea i (0-based): llaves equilibradas (C/JS/TS/Rust/Go/Java/C#),
// sangría (Python) o "end" a la misma sangría (Lua/Luau). Devuelve número de línea 1-based o 0 si no se puede saber.
function blockEnd(lines, i, ext) {
  if (ext === '.py') {
    const ind = lines[i].match(/^\s*/)[0].length;
    let last = i;
    for (let j = i + 1; j < lines.length; j++) { const l = lines[j]; if (!l.trim()) continue; if (l.match(/^\s*/)[0].length <= ind) break; last = j; }
    return last + 1;
  }
  if (ext === '.lua' || ext === '.luau') {
    const ind = lines[i].match(/^\s*/)[0];
    for (let j = i + 1; j < lines.length; j++) if (lines[j].startsWith(ind + 'end') && /^\s*end\b/.test(lines[j]) && lines[j].match(/^\s*/)[0] === ind) return j + 1;
    return 0;
  }
  let depth = 0, opened = false;
  for (let j = i; j < lines.length && j < i + 2000; j++) {
    // Se ignoran cadenas y comentarios de línea de forma aproximada.
    const l = lines[j].replace(/\/\/.*$/, '').replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
    for (const ch of l) { if (ch === '{') { depth++; opened = true; } else if (ch === '}') depth--; }
    if (opened && depth <= 0) return j + 1;
    if (!opened && j > i + 3) return 0;
  }
  return 0;
}

// Migra estados v0.1 → v0.2 sin perder datos.
function migrate(state) {
  const s = { ...emptyState(), ...state, settings: { ...emptyState().settings, ...(state.settings || {}) } };
  for (const list of Object.values(s.contracts || {})) {
    for (const c of list) {
      c.severity ??= 'major';
      if (c.lastCheck?.status === 'missing') c.lastCheck = { ...c.lastCheck, status: 'unknown', reason: 'file-missing' };
      if (c.lastCheck && !c.lastCheck.sha256 && c.lastCheck.hash) c.lastCheck.sha256 = c.lastCheck.hash;
    }
  }
  for (const list of Object.values(s.notes || {})) {
    for (const n of list) { n.kind ??= 'note'; n.agent ??= 'user'; n.anchors ??= []; n.rev ??= 1; }
  }
  s.version = 2;
  return s;
}

class ConflictError extends Error {
  constructor(message, details) { super(message); this.code = 'CONFLICT'; this.details = details; }
}

class Sentinel extends EventEmitter {
  constructor(home = DEFAULT_HOME) {
    super();
    this.home = home;
    this.file = path.join(home, 'state.json');
    this.lockFile = this.file + '.lock';
    this._lockDepth = 0;
    this._mtime = 0;
    this.state = this.load();
  }

  // ---------- persistencia (SyncGuard) ----------
  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      try { this._mtime = fs.statSync(this.file).mtimeMs; } catch { this._mtime = 0; }
      return migrate(JSON.parse(raw));
    } catch { return emptyState(); }
  }
  fresh() { this.state = this.load(); }

  // Recarga si otro proceso (CLI, MCP, app de escritorio) escribió el estado.
  sync() {
    try { const m = fs.statSync(this.file).mtimeMs; if (m !== this._mtime) this.state = this.load(); } catch { /* sin archivo aún */ }
  }

  _lock() {
    if (this._lockDepth++ > 0) return;
    fs.mkdirSync(this.home, { recursive: true });
    const deadline = Date.now() + 5000;
    for (;;) {
      try { const fd = fs.openSync(this.lockFile, 'wx'); fs.writeSync(fd, String(process.pid)); fs.closeSync(fd); return; }
      catch (e) {
        if (e.code !== 'EEXIST') { this._lockDepth = 0; throw e; }
        try { if (Date.now() - fs.statSync(this.lockFile).mtimeMs > 15000) { fs.unlinkSync(this.lockFile); continue; } } catch { continue; }
        if (Date.now() > deadline) { this._lockDepth = 0; throw new Error('Estado bloqueado por otro proceso de Sentinel; reintenta'); }
        sleepSync(15);
      }
    }
  }
  _unlock() {
    if (--this._lockDepth > 0) return;
    this._lockDepth = 0;
    try { fs.unlinkSync(this.lockFile); } catch { /* ya liberado */ }
  }

  // Toda escritura pasa por aquí: bloqueo exclusivo, recarga del disco, cambio, rev++, escritura atómica.
  mutate(fn) {
    this._lock();
    let result;
    try {
      if (this._lockDepth === 1) this.state = this.load();
      result = fn(this.state);
      this.state.rev = (this.state.rev || 0) + 1;
      writeJSON(this.file, this.state);
      try { this._mtime = fs.statSync(this.file).mtimeMs; } catch { /* ignore */ }
    } finally { this._unlock(); }
    this.emit('changed');
    return result;
  }
  save() { this.mutate(() => {}); }

  // ---------- proyectos ----------
  bootstrap() {
    if (this.state.projects.length) return;
    const sample = path.join(ROOT, 'examples', 'tiny-garden');
    if (!fs.existsSync(sample)) return;
    this.addProject({ root: sample, name: 'Tiny Garden · Demo', type: 'roblox', demo: true });
    const second = path.join(ROOT, 'examples', 'recipe-site');
    if (fs.existsSync(second)) this.addProject({ root: second, name: 'Recipe Site · Demo', type: 'code', demo: true });
    const third = path.join(ROOT, 'examples', 'office-demo');
    if (fs.existsSync(third)) this.addProject({ root: third, name: 'Office Workflow · Demo', type: 'work', demo: true });
    const p = this.state.projects[0].id;
    this.selectProject(p);
    this.addContract({ projectId: p, description: 'Plants keep their 45 s grow time', file: 'src/server/Plants.luau', kind: 'contains', needle: 'GROW_TIME = 45', severity: 'blocker' });
    this.addContract({ projectId: p, description: 'The inventory UI never destroys objects', file: 'src/ui/Inventory.luau', kind: 'not_contains', needle: 'Destroy()' });
    this.addContract({ projectId: p, description: 'Shop prices stay unchanged', file: 'src/server/Shop.luau', kind: 'unchanged', severity: 'blocker' });
    this.addNote({ projectId: p, text: 'Demo: automatic checks only cover the registered rules. They are not tests inside Roblox Studio.', kind: 'risk' });
  }

  addProject({ root, name, type = 'code', demo = false } = {}) {
    root = safeProjectRoot(root);
    const existing = this.state.projects.find(p => p.root === root);
    if (existing) return clone(existing);
    const item = this.mutate(s => {
      const again = s.projects.find(p => p.root === root);
      if (again) return again;
      if (s.projects.length >= 50) throw new Error('Límite de 50 proyectos');
      const it = { id: uid(), name: sanitizeLine(name || path.basename(root)).slice(0, 90), type: ['code', 'roblox', 'work'].includes(type) ? type : 'code', root, demo: !!demo, createdAt: nowIso() };
      s.projects.push(it); s.selected = it.id;
      return it;
    });
    this.scan({ projectId: item.id });
    return clone(item);
  }

  removeProject({ projectId } = {}) {
    // Instantáneas de agentes de ese proyecto: no deben quedar datos de un proyecto eliminado.
    try { for (const f of fs.readdirSync(path.join(this.home, 'marks'))) if (projectId && f.startsWith(projectId + '.')) fs.rmSync(path.join(this.home, 'marks', f), { force: true }); } catch { /* sin instantáneas */ }
    return this.mutate(s => {
      if (!s.projects.some(p => p.id === projectId)) throw new Error('Proyecto inexistente');
      s.projects = s.projects.filter(p => p.id !== projectId);
      delete s.index[projectId]; delete s.contracts[projectId]; delete s.notes[projectId];
      s.benchmarks = s.benchmarks.filter(b => b.projectId !== projectId);
      if (s.selected === projectId) s.selected = s.projects[0]?.id || null;
      return { ok: true };
    });
  }

  selectProject(projectId) {
    if (projectId && typeof projectId === 'object') projectId = projectId.projectId;
    return this.mutate(s => {
      if (!s.projects.some(p => p.id === projectId)) throw new Error('Proyecto inexistente');
      s.selected = projectId; return { ok: true };
    });
  }

  project(id) {
    const p = this.state.projects.find(x => x.id === (id || this.state.selected));
    if (!p) throw new Error('Selecciona un proyecto');
    return p;
  }

  list() { return { projects: clone(this.state.projects), selected: this.state.selected, settings: clone(this.state.settings), rev: this.state.rev, version: VERSION }; }

  // ---------- indexación ----------
  scan({ projectId, studioNames={} } = {}) {
    const p = this.project(projectId);
    const started = Date.now();
    const entries = [];
    let skipped = 0, secretsSkipped = 0, bytes = 0;
    const previous = this.state.index[p.id]?.files || {};
    const pending = [p.root];
    while (pending.length && entries.length < MAX_FILES) {
      const dir = pending.pop();
      let names = [];
      try { names = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); } catch { skipped++; continue; }
      for (const ent of names) {
        if (ent.isSymbolicLink()) continue; // incluye junctions en Windows
        const full = path.join(dir, ent.name);
        const rel = norm(path.relative(p.root, full));
        if (ent.isDirectory()) { if (!EXCLUDED_DIRS.has(ent.name) && pending.length < 10000) pending.push(full); continue; }
        if (!ent.isFile()) continue;
        if (isSecretPath(rel)) { secretsSkipped++; continue; }
        if (!EXTS.has(path.extname(ent.name).toLowerCase())) continue;
        let stat;
        try { const l = fs.lstatSync(full); if (l.isSymbolicLink()) continue; stat = l; } catch { continue; }
        if (stat.size > MAX_SIZE || bytes + stat.size > MAX_BYTES) { skipped++; continue; }
        entries.push({ rel, full, size: stat.size, mtime: stat.mtimeMs });
        bytes += stat.size;
        if (entries.length >= MAX_FILES) break;
      }
    }
    const files = {};
    let cacheHits = 0, changed = 0, refreshed = 0;
    for (const e of entries) {
      // Vía rápida: mismo tamaño y fecha de modificación → no se relee el archivo (reindexado tibio en ms).
      const prev = previous[e.rel];
      const studio=Object.hasOwn(studioNames,e.rel)?studioNames[e.rel]:prev?.studio;
      if (prev && prev.studio===studio && prev.deps && prev.xv === EXTRACTOR && prev.mtime === e.mtime && prev.bytes === e.size) { files[e.rel] = prev; cacheHits++; continue; }
      let buf;
      try { buf = fs.readFileSync(e.full); } catch { skipped++; continue; }
      if (buf.includes(0)) { skipped++; continue; }
      const hash = sha(buf);
      let entry;
      if (prev?.studio===studio && prev?.hash === hash && prev.deps && prev.xv === EXTRACTOR) { entry = { ...prev, mtime: e.mtime }; cacheHits++; refreshed++; }
      else {
        const content = buf.toString('utf8');
        if (hasPrivateKey(content)) { secretsSkipped++; continue; }
        entry = { studio, facts:atlas.collect(e.rel,content), writes: /\.lua[u]?$/i.test(e.rel)?require("./brief").writers(e.rel,content):[], hash, bytes: e.size, lines: content.split(/\r?\n/).length, symbols: symbolsFor(e.rel, content), imports: importsFor(e.rel, content), category: category(e.rel), filename: path.posix.basename(e.rel), mtime: e.mtime, xv: EXTRACTOR };
        changed++;
      }
      files[e.rel] = entry;
    }
    const prior=this.state.index[p.id];
    if(!changed&&!refreshed&&prior?.routes&&Object.keys(previous).length===cacheHits&&prior.stats.secretsSkipped===secretsSkipped){
      return {...prior.stats,skipped,cacheHits,changed:0,unchanged:true,durationMs:Date.now()-started};
    }
    const fileSet = new Set(Object.keys(files));
    const fileNodes = [], symbolNodes = [], folderNodes = [], edges = [];
    for (const [rel, f] of Object.entries(files)) {
      f.deps = [];
      for (const imp of f.imports) { const dest = resolveImport(rel, imp, fileSet); if (dest && dest !== rel) f.deps.push({ file: dest, via: imp }); }
      const id = 'f:' + rel;
      fileNodes.push({ id, label: f.studio?.split('.').at(-1)||path.posix.basename(rel), studio:f.studio, rel, type: 'file', category: f.category, lines: f.lines, symbolCount: f.symbols.length });
      const folder = path.posix.dirname(rel);
      if (folder !== '.') edges.push({ source: 'd:' + folder, target: id, type: 'contains', confidence: 'EXTRACTED' });
      for (const s of f.symbols.slice(0, 10)) {
        const sym = 's:' + rel + ':' + s.name + ':' + s.line;
        symbolNodes.push({ id: sym, label: s.name, rel, type: 'symbol', category: f.category, line: s.line });
        edges.push({ source: id, target: sym, type: 'defines', confidence: 'EXTRACTED' });
      }
      for (const d of f.deps) edges.push({ source: id, target: 'f:' + d.file, type: 'imports', confidence: 'INFERRED', via: d.via });
    }
    const routes=atlas.connect(files);
    for(const e of routes){
      edges.push({...e,source:'f:'+e.from,target:'f:'+e.to});
      if(e.type==='require'&&!files[e.from].deps.some(d=>d.file===e.to))files[e.from].deps.push({file:e.to,via:e.name});
    }
    const overlaps=require('./brief').conflicts(files);
    for(const {key,writers} of overlaps.slice(0,50)){
      const id='w:'+key;
      folderNodes.push({id,label:key,type:'folder',category:'folder',rel:key});
      for(const [file,line] of writers)edges.push({source:'f:'+file,target:id,type:'writes',confidence:'INFERRED',via:key+':'+line});
    }
    const folders = new Set();
    for (const rel of Object.keys(files)) { let dir = path.posix.dirname(rel); while (dir !== '.' && !folders.has(dir)) { folders.add(dir); dir = path.posix.dirname(dir); } }
    for (const dir of folders) {
      folderNodes.push({ id: 'd:' + dir, label: path.posix.basename(dir), rel: dir, type: 'folder', category: 'folder' });
      const parent = path.posix.dirname(dir);
      if (parent !== '.') edges.push({ source: 'd:' + parent, target: 'd:' + dir, type: 'contains', confidence: 'EXTRACTED' });
    }
    // Orden de prioridad al recortar: carpetas → archivos → símbolos; nunca aristas hacia nodos recortados.
    const nodes = [...folderNodes, ...fileNodes, ...symbolNodes].slice(0, GRAPH_NODE_CAP);
    const kept = new Set(nodes.map(n => n.id));
    const keptEdges = edges.filter(e => kept.has(e.source) && kept.has(e.target)).slice(0, GRAPH_EDGE_CAP);
    const prevFiles = Object.keys(previous);
    const unchanged = changed === 0 && refreshed === 0 && secretsSkipped === (this.state.index[p.id]?.stats?.secretsSkipped ?? -1) && prevFiles.length === Object.keys(files).length && prevFiles.every(r => files[r]);
    const stats = { routes:routes.length, overlaps:overlaps.length, files: Object.keys(files).length, symbols: symbolNodes.length, edges: keptEdges.length, bytes, skipped, secretsSkipped, cacheHits, changed, durationMs: Date.now() - started, updatedAt: nowIso(), engine: VERSION };
    // Sin cambios no se reescribe el estado: el refresco automático antes de cada consulta es casi gratis.
    if (unchanged && this.state.index[p.id]?.graph) return clone({ ...this.state.index[p.id].stats, skipped, secretsSkipped, cacheHits, changed: 0, durationMs: Date.now() - started, unchanged: true });
    this.mutate(s => {
      if (!s.projects.some(x => x.id === p.id)) throw new Error('Proyecto eliminado durante la indexación');
      s.index[p.id] = { files, routes, graph: { nodes, edges: keptEdges }, stats };
    });
    return clone(stats);
  }

  _index(p) { const idx = this.state.index[p.id]; if (!idx) throw new Error('Indexa el proyecto primero'); return idx; }

  graph({ projectId, filter = '', limit = 180, types } = {}) {
    const p = this.project(projectId);
    const idx = this._index(p);
    let nodes = idx.graph.nodes, edges = idx.graph.edges;
    const notes=this.notes({projectId:p.id});
    if(notes.length){
      nodes=[...notes.map(n=>({id:'n:'+n.id,label:n.title,type:'note',category:'note',rel:n.title,note:n.id,status:n.status})),...nodes];
      edges=edges.slice();
      for(const n of notes){
        for(const x of n.out)edges.push({source:'n:'+n.id,target:'n:'+x.id,type:'wiki',confidence:'EXTRACTED'});
        for(const file of new Set([...n.refs,...n.anchors].map(x=>x.file)))edges.push({source:'n:'+n.id,target:'f:'+file,type:'anchor',confidence:'EXTRACTED'});
      }
    }
    const cap = Math.max(10, Math.min(Number(limit) || 180, 3000));
    if (Array.isArray(types) && types.length) nodes = nodes.filter(n => types.includes(n.type));
    if (filter) {
      const k = String(filter).toLowerCase();
      const matches = new Set(nodes.filter(n => (n.label + ' ' + n.rel).toLowerCase().includes(k)).map(n => n.id));
      for (const e of edges) { if (matches.has(e.source)) matches.add(e.target); if (matches.has(e.target)) matches.add(e.source); }
      nodes = nodes.filter(n => matches.has(n.id));
    }
    const total = nodes.length;
    nodes = nodes.slice(0, cap);
    const ids = new Set(nodes.map(n => n.id));
    return { nodes: clone(nodes), edges: clone(edges.filter(e => ids.has(e.source) && ids.has(e.target))), truncated: total > nodes.length, stats: clone(idx.stats) };
  }

  files({ projectId, search = '' } = {}) {
    const p = this.project(projectId);
    const files = this.state.index[p.id]?.files || {};
    const key = String(search).trim().toLowerCase();
    return Object.entries(files)
      .filter(([f, v]) => !key || (f + ' ' + v.symbols.map(s => s.name).join(' ')).toLowerCase().includes(key))
      .slice(0, 500)
      .map(([file, v]) => ({ file, studio: v.studio || undefined, category: v.category, lines: v.lines, symbols: v.symbols.slice(0, 12), hash: v.hash.slice(0, 12) }));
  }

  preview({ projectId, file, limit = 200 } = {}) {
    const p = this.project(projectId);
    if (!Object.prototype.hasOwnProperty.call(this.state.index[p.id]?.files || {}, file)) throw new Error('Archivo no indexado');
    const source = fs.readFileSync(safeFile(p.root, file), 'utf8');
    const lines = source.split('\n');
    const n = Math.min(500, Math.max(10, Number(limit) || 200));
    return { file, content: lines.slice(0, n).join('\n'), truncated: lines.length > n };
  }

  // ---------- CostGuard: localización barata antes de contexto ----------
  // find: búsqueda exacta de símbolos y nombres de archivo usando solo el índice (sin leer archivos).
  find({ projectId, query = '' } = {}) {
    const p = this.project(projectId);
    const idx = this._index(p);
    const q = sanitizeLine(query).trim().toLowerCase();
    if (!q) throw new Error('Escribe un símbolo o nombre de archivo');
    const symbols = [], files = [];
    for (const [rel, f] of Object.entries(idx.files)) {
      if (rel.toLowerCase().endsWith(q) || f.filename.toLowerCase() === q || path.posix.parse(f.filename).name.toLowerCase() === q) files.push({ file: rel, lines: f.lines });
      for (const s of f.symbols) {
        const name = s.name.toLowerCase();
        const last = name.split(/[.:]/).pop();
        if (name === q || last === q) symbols.push({ name: s.name, file: rel, line: s.line, match: 'exact' });
      }
    }
    // Sin coincidencia exacta de una palabra: nombres que la contienen y, si no basta, funciones que la usan en su cuerpo.
    // Ahorra al agente el turno de "sentinel_context → leer estructura" para preguntas como "¿qué decide si está stale?".
    if (!symbols.length && !files.length && /^[\w$]{3,}$/.test(q)) {
      const seen = new Set();
      for (const [rel, f] of Object.entries(idx.files)) for (const s of f.symbols) {
        if (symbols.length >= 10) break;
        if (s.name.toLowerCase().includes(q)) { symbols.push({ name: s.name, file: rel, line: s.line, match: 'partial' }); seen.add(rel + '\0' + s.name); }
      }
      if (symbols.length < 3) {
        const body = new Map();
        const re = new RegExp('\\b' + q.replace(/\$/g, '\\$') + '\\b');
        for (const [rel, f] of Object.entries(idx.files)) {
          if (!f.symbols.length) continue;
          let src; try { src = this._source(p, rel); } catch { continue; }
          if (src.binary || !src.lower.includes(q)) continue;
          const ranges = this.outline({ projectId: p.id, file: rel }).symbols;
          src.lower.split(/\r?\n/).forEach((l, i) => {
            if (!re.test(l)) return;
            const s = ranges.find(r => r.start <= i + 1 && i + 1 <= r.end && r.start !== i + 1);
            if (!s) return;
            const key = rel + '\0' + s.name + '\0' + s.start;
            if (seen.has(rel + '\0' + s.name)) return;
            const c = body.get(key);
            if (c) c.hits++;
            else body.set(key, { name: s.name, file: rel, line: s.start, match: 'body', at: i + 1, hits: 1, doc: f.category === 'docs' || /\.(md|txt)$/.test(rel) });
          });
        }
        const room = 10 - symbols.length;
        [...body.values()].sort((a, b) => (a.doc - b.doc) || (b.hits - a.hits) || a.file.localeCompare(b.file)).slice(0, room)
          .forEach(({ hits, doc, ...s }) => symbols.push(s));
      }
    }
    const out = { query: q, symbols: symbols.slice(0, 30), files: files.slice(0, 30), more: Math.max(0, symbols.length - 30) + Math.max(0, files.length - 30) };
    out.estimatedTokens = Math.ceil(JSON.stringify(out).length / 4);
    return out;
  }

  // route: decide la estrategia más barata que probablemente responda (exacta → contexto léxico).
  route({ projectId, query = '', budget = 1200 } = {}) {
    const p = this.project(projectId);
    const q = sanitizeLine(query).trim();
    if (!q) throw new Error('Escribe una búsqueda');
    const singleToken = /^[\w.:$/-]+$/.test(q);
    if (singleToken) {
      const hit = this.find({ projectId: p.id, query: q });
      if (hit.symbols.length || hit.files.length) {
        return { strategy: 'index-exact', reason: 'Coincidencia exacta de símbolo/archivo en el índice; no fue necesario leer archivos.', ...hit };
      }
    }
    const ctx = this.context({ projectId: p.id, query: q, budget });
    return { strategy: 'lexical-context', reason: singleToken ? 'Sin coincidencia exacta; se usó selección léxica acotada.' : 'Consulta en lenguaje natural; se usó selección léxica acotada.', ...ctx };
  }

  context({ projectId, query = '', budget = 1200 } = {}) {
    const p = this.project(projectId);
    query = sanitizeLine(query).slice(0, 300);
    if (!query.trim()) throw new Error('Escribe una búsqueda');
    budget = Math.max(200, Math.min(5000, Number(budget) || 1200));
    const index = this._index(p);
    const started = Date.now();
    const allTerms = tokenize(query);
    const content = allTerms.filter(t => !STOPWORDS.has(t));
    const q = content.length ? content : allTerms;
    const ranked = [];
    let baselineChars = 0, staleSkipped = 0;
    // Pasada 1: leer (verificando hash) y calcular frecuencia documental de cada término.
    const docs = [];
    const df = new Map(q.map(t => [t, 0]));
    for (const [rel, entry] of Object.entries(index.files)) {
      baselineChars += entry.bytes;
      let src;
      try { src = this._source(p, rel); } catch { continue; }
      // Contenido actual del disco (aunque el índice esté desfasado): el agente ve sus propios cambios. Caché por mtime.
      if (src.binary) continue;
      const { source, lower } = src;
      const relLower = rel.toLowerCase();
      for (const t of q) if (lower.includes(t) || relLower.includes(t)) df.set(t, df.get(t) + 1);
      docs.push({ rel, entry, source, lower, relLower });
    }
    // IDF: los términos raros pesan más que los que aparecen en casi todos los archivos.
    const N = Math.max(1, docs.length);
    const idf = new Map(q.map(t => [t, df.get(t) ? Math.log(1 + N / df.get(t)) : 0]));
    for (const { rel, entry, source, lower, relLower } of docs) {
      const lines = source.split(/\r?\n/);
      let score = 0;
      for (const term of q) {
        const w = idf.get(term);
        if (!w) continue;
        if (relLower.includes(term)) score += 17 * w;
        if (entry.symbols.some(s => s.name.toLowerCase().includes(term))) score += 15 * w;
        score += Math.min(12, (lower.split(term).length - 1) * 2) * w;
      }
      score = Math.round(score);
      if (score <= 0) continue;
      const hits = [];
      for (let i = 0; i < lines.length; i++) { const l = lines[i].toLowerCase(); if (q.some(t => l.includes(t))) { hits.push(i); if (hits.length >= 5) break; } }
      const selected = new Set();
      for (const i of hits) for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 3); j++) selected.add(j);
      const snippet = Array.from(selected).sort((a, b) => a - b).slice(0, 28).map(i => `${i + 1}: ${lines[i].slice(0, 190)}`).join('\n');
      ranked.push({ file: rel, score, hash: entry.hash.slice(0, 12), symbols: entry.symbols.slice(0, 6), snippet, category: entry.category });
    }
    ranked.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
    let remaining = budget * 4;
    const results = [];
    for (const r of ranked) {
      if (remaining < 95 || results.length >= 8) break;
      const str = r.snippet.slice(0, Math.max(60, remaining - 150));
      results.push({ ...r, snippet: str });
      remaining -= str.length + 120;
    }
    const packed = JSON.stringify(results);
    const estimated = Math.ceil(packed.length / 4), baseline = Math.ceil(baselineChars / 4);
    const rec = { id: uid(), projectId: p.id, query, estimatedContextTokens: estimated, estimatedFullScanTokens: baseline, filesConsidered: Object.keys(index.files).length, filesReturned: results.length, latencyMs: Date.now() - started, date: nowIso(), mode: 'heuristic' };
    this.mutate(s => { s.benchmarks.unshift(rec); s.benchmarks = s.benchmarks.slice(0, 120); });
    return { query, budget, results, estimatedContextTokens: estimated, estimatedFullScanTokens: baseline, proxyReductionPct: baseline ? Math.round((1 - estimated / baseline) * 100) : 0, staleSkipped, measurement: 'character-proxy; not actual billed model tokens', hint: 'Local lexical selection. Review omissions, especially for cross-file changes.' };
  }

  // ---------- Lectura selectiva para agentes ----------
  // Contenido actual de un archivo indexado con caché por (mtime, tamaño): las consultas repetidas no releen disco.
  _source(p, rel) {
    const full = safeFile(p.root, rel);
    const st = fs.statSync(full);
    const key = p.id + '\0' + rel;
    const hit = SOURCE_CACHE.get(key);
    if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit;
    const buf = fs.readFileSync(full);
    const source = buf.toString('utf8');
    const entry = { mtime: st.mtimeMs, size: st.size, source, lower: source.toLowerCase(), binary: buf.includes(0) };
    SOURCE_CACHE.set(key, entry);
    if (SOURCE_CACHE.size > 4000) SOURCE_CACHE.delete(SOURCE_CACHE.keys().next().value);
    return entry;
  }

  // Error explicativo: un archivo puede faltar porque se omitió a propósito (secretos, exclusiones), no por un fallo.
  _notIndexed(p, file) {
    try {
      const full = safeFile(p.root, file);
      if (fs.existsSync(full)) {
        if (isSecretPath(file) || hasPrivateKey(fs.readFileSync(full, 'utf8'))) return new Error(`No indexado a propósito: ${file} parece contener secretos (claves, credenciales). Sentinel no lo lee ni lo envía.`);
        return new Error(`Archivo no indexado: ${file} (excluido o creado después del último escaneo).`);
      }
    } catch { /* ruta fuera del proyecto */ }
    return new Error(`Archivo no indexado: ${file}`);
  }
  // Estructura de un archivo sin leerlo entero: símbolos con rango de líneas, dependencias y dependientes.
  outline({ projectId, file } = {}) {
    const p = this.project(projectId);
    const idx = this._index(p);
    if (!Object.prototype.hasOwnProperty.call(idx.files, file)) throw this._notIndexed(p, file);
    const f = idx.files[file];
    const syms = [...f.symbols].sort((a, b) => a.line - b.line);
    const symbols = syms.map((s, i) => ({ name: s.name, start: s.line, end: (syms[i + 1]?.line || f.lines + 1) - 1 }));
    const usedBy = Object.entries(idx.files).filter(([, x]) => (x.deps || []).some(d => d.file === file)).map(([r]) => r);
    return { file, lines: f.lines, category: f.category, symbols, imports: (f.deps || []).map(d => d.file), usedBy };
  }

  // Lee solo lo necesario: un símbolo (hasta el siguiente símbolo) o un rango de líneas, con números de línea.
  read({ projectId, file, symbol, start, end, maxLines = 160 } = {}) {
    const p = this.project(projectId);
    const idx = this._index(p);
    if (!Object.prototype.hasOwnProperty.call(idx.files, file)) throw this._notIndexed(p, file);
    const src = this._source(p, file);
    if (src.binary) throw new Error('Archivo binario');
    const lines = src.source.split(/\r?\n/);
    maxLines = Math.max(5, Math.min(400, Number(maxLines) || 160));
    let from = 1, to = lines.length, matched = null;
    if (symbol) {
      const q = String(symbol).toLowerCase();
      const ol = this.outline({ projectId: p.id, file }).symbols;
      matched = ol.find(s => s.name.toLowerCase() === q) || ol.find(s => s.name.toLowerCase().split(/[.:]/).pop() === q);
      if (!matched) {
        // El índice puede ir por detrás de una edición: se busca la definición en el contenido actual.
        const re = new RegExp(`\\b(?:function|def|class|fn|struct|interface)\\s+(?:[\\w.:]*[.:])?${q.replace(/[^\w$]/g, '')}\\b|\\b${q.replace(/[^\w$]/g, '')}\\s*=\\s*(?:async\\s*)?(?:function|\\()`, 'i');
        const at = lines.findIndex(l => re.test(l));
        if (at < 0) throw new Error(`Símbolo no encontrado en ${file}: ${symbol}. Usa sentinel_read sin symbol para ver la estructura.`);
        matched = { name: symbol, start: at + 1, end: lines.length };
      }
      from = matched.start;
      // Cuerpo exacto del bloque cuando se puede delimitar; si no, hasta el siguiente símbolo.
      to = blockEnd(lines, from - 1, path.extname(file).toLowerCase()) || matched.end;
      while (to > from && !lines[to - 1].trim()) to--; // sin líneas en blanco finales
    } else if (start || end) {
      from = Math.max(1, Number(start) || 1); to = Math.min(lines.length, Number(end) || from + maxLines - 1);
    }
    const truncated = to - from + 1 > maxLines;
    if (truncated) to = from + maxLines - 1;
    const text = lines.slice(from - 1, to).map((l, i) => `${from + i}: ${l.length > 240 ? l.slice(0, 238) + '…' : l}`).join('\n');
    return { file, start: from, end: to, total: lines.length, truncated, symbol: matched?.name, text };
  }

  // Referencias de un identificador (palabra completa) en el contenido actual. Léxico: no distingue homónimos.
  refs({ projectId, name, limit = 40 } = {}) {
    const p = this.project(projectId);
    const idx = this._index(p);
    const raw = sanitizeLine(name).trim().replace(/\\/g, '/');
    // Un nombre de archivo ("core.js", "app/core.js") no es un identificador: se responde quién lo importa.
    const fileHit = Object.keys(idx.files).filter(f => f === raw || f.endsWith('/' + raw));
    if (fileHit.length && /\.[A-Za-z0-9]+$/.test(raw)) {
      const importedBy = {};
      for (const f of fileHit) importedBy[f] = Object.entries(idx.files).filter(([, x]) => (x.deps || []).some(d => d.file === f)).map(([r]) => r);
      return { name: raw, kind: 'file', importedBy };
    }
    const id = raw.split(/[.:]/).pop();
    if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(id || '')) throw new Error('Indica un identificador (p. ej. handleRequest)');
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_$])${id.replace(/\$/g, '\\$')}(?![\\p{L}\\p{N}_$])`, 'u');
    const low = id.toLowerCase();
    const defs = new Set();
    for (const [rel, f] of Object.entries(idx.files)) for (const s of f.symbols) if (s.name.split(/[.:]/).pop() === id) defs.add(rel + ':' + s.line);
    const hits = [];
    let files = 0, total = 0;
    limit = Math.max(5, Math.min(200, Number(limit) || 40));
    for (const rel of Object.keys(idx.files)) {
      let src;
      try { src = this._source(p, rel); } catch { continue; }
      if (src.binary || !src.lower.includes(low)) continue;
      const lines = src.source.split(/\r?\n/);
      let inFile = 0;
      for (let i = 0; i < lines.length; i++) {
        if (!re.test(lines[i])) continue;
        total++; inFile++;
        if (hits.length < limit) hits.push({ file: rel, line: i + 1, def: defs.has(rel + ':' + (i + 1)) || undefined, text: lines[i].trim().slice(0, 160) });
      }
      if (inFile) files++;
    }
    return { name: id, total, files, truncated: total > hits.length, hits };
  }

  // Archivos modificados desde una fecha (por mtime del índice actualizado). Sin fecha: desde la marca anterior del agente.
  changes({ projectId, since, mark = false, agent = 'agent' } = {}) {
    const p = this.project(projectId);
    const idx = this._index(p);
    const marks = this.state.marks?.[p.id] || {};
    const sinceMs = since ? Date.parse(since) : Date.parse(marks[agent] || '') || 0;
    if (Number.isNaN(sinceMs)) throw new Error('Fecha no válida (usa ISO 8601)');
    // Con instantánea del agente (desde su última sesión): diferencia exacta por hash, con símbolos añadidos/quitados
    // y cambio de líneas. Así un archivo solo "tocado" (mismo contenido) no aparece como cambiado.
    const snap = since ? null : this._readSnapshot(p, agent);
    let out;
    if (snap) {
      const added = [], removed = [], modified = [];
      for (const [rel, f] of Object.entries(idx.files)) {
        const old = snap.files[rel];
        if (!old) { added.push(rel); continue; }
        if (old.h === f.hash.slice(0, 16)) continue;
        const now = new Set(f.symbols.map(s => s.name)), before = new Set(old.s);
        modified.push({ file: rel, lines: f.lines - old.l, added: [...now].filter(n => !before.has(n)).slice(0, 12), removed: [...before].filter(n => !now.has(n)).slice(0, 12) });
      }
      for (const rel of Object.keys(snap.files)) if (!idx.files[rel]) removed.push(rel);
      modified.sort((a, b) => Math.abs(b.lines) - Math.abs(a.lines) || a.file.localeCompare(b.file));
      out = { since: snap.at, exact: true, total: added.length + removed.length + modified.length, added: added.slice(0, 30), removed: removed.slice(0, 30), modified: modified.slice(0, 30) };
    } else {
      const files = Object.entries(idx.files).filter(([, f]) => (f.mtime || 0) > sinceMs).sort((a, b) => (b[1].mtime || 0) - (a[1].mtime || 0));
      out = { since: sinceMs ? new Date(sinceMs).toISOString() : null, total: files.length, files: files.slice(0, 40).map(([rel, f]) => ({ file: rel, at: new Date(f.mtime).toISOString() })) };
    }
    if (mark) {
      this.mutate(s => { s.marks = s.marks || {}; s.marks[p.id] = { ...(s.marks[p.id] || {}), [agent]: nowIso() }; });
      this._writeSnapshot(p, agent, idx);
    }
    return out;
  }

  // Instantánea por proyecto y agente, fuera de state.json (no se reescribe en cada operación):
  // hash corto, líneas y nombres de símbolos de cada archivo.
  _snapshotFile(p, agent) { return path.join(this.home, 'marks', `${p.id}.${String(agent).replace(/[^\w.-]/g, '_').slice(0, 40)}.json`); }
  _readSnapshot(p, agent) { try { return JSON.parse(fs.readFileSync(this._snapshotFile(p, agent), 'utf8')); } catch { return null; } }
  _writeSnapshot(p, agent, idx) {
    try {
      const files = {};
      for (const [rel, f] of Object.entries(idx.files)) files[rel] = { h: f.hash.slice(0, 16), l: f.lines, s: f.symbols.map(s => s.name) };
      fs.mkdirSync(path.join(this.home, 'marks'), { recursive: true });
      fs.writeFileSync(this._snapshotFile(p, agent), JSON.stringify({ at: nowIso(), files }));
    } catch { /* sin instantánea se usa la fecha de modificación */ }
  }

  // ---------- Impact / Guardian ----------
  // Dependientes directos y transitivos de un archivo (aristas `imports` INFERRED), contratos y memoria afectados.
  impact({ projectId, file, depth = 3 } = {}) {
    const p = this.project(projectId);
    const idx = this._index(p);
    if (!Object.prototype.hasOwnProperty.call(idx.files, file)) throw new Error('Archivo no indexado');
    depth = Math.max(1, Math.min(6, Number(depth) || 3));
    const reverse = new Map();
    for (const [rel, f] of Object.entries(idx.files)) for (const d of f.deps || []) { if (!reverse.has(d.file)) reverse.set(d.file, []); reverse.get(d.file).push(rel); }
    for(const edge of idx.routes||[])if(edge.type!=='attribute'&&edge.type!=='require'){
      if(!reverse.has(edge.to))reverse.set(edge.to,[]);
      reverse.get(edge.to).push(edge.from);
    }
    const seen = new Map([[file, 0]]);
    let frontier = [file];
    for (let level = 1; level <= depth && frontier.length; level++) {
      const next = [];
      for (const f of frontier) for (const dep of reverse.get(f) || []) if (!seen.has(dep)) { seen.set(dep, level); next.push(dep); }
      frontier = next;
    }
    const affected = Array.from(seen.entries()).filter(([f]) => f !== file).map(([f, d]) => ({ file: f, depth: d })).sort((a, b) => a.depth - b.depth || a.file.localeCompare(b.file));
    const scope = new Set([file, ...affected.map(a => a.file)]);
    const contracts = this.contracts({ projectId: p.id }).filter(c => scope.has(c.file)).map(c => ({ id: c.id, description: c.description, file: c.file, kind: c.kind, severity: c.severity, status: c.status }));
    const notes = this.notes({ projectId: p.id }).filter(n => n.anchors.some(a => scope.has(a.file))).map(n => ({ id: n.id, kind: n.kind, text: n.text.slice(0, 160), status: n.status }));
    const blockers = contracts.filter(c => c.severity === 'blocker');
    const risk = blockers.length || affected.length >= 6 ? 'high' : (affected.length >= 2 || contracts.length) ? 'medium' : 'low';
    return {
      file, risk,
      dependsOn: (idx.files[file].deps || []).map(d => d.file),
      affected, contracts, notes,
      requiresConfirmation: blockers.length > 0,
      guidance: blockers.length ? 'Hay contratos bloqueantes en el alcance: confirma con el usuario y vuelve a verificar después del cambio.' : 'Vuelve a ejecutar las verificaciones del alcance después del cambio.',
      confidence: 'INFERRED: resolución heurística de imports; require dinámicos (p. ej. game:GetService) no se detectan.'
    };
  }

  // ---------- Contract / Promise ----------
  addContract({ projectId, description, file, kind = 'contains', needle = '', severity = 'major' } = {}) {
    const p = this.project(projectId);
    description = sanitizeLine(description);
    needle = sanitize(needle);
    if (!description) throw new Error('Descripción requerida');
    if (!CONTRACT_KINDS.includes(kind)) throw new Error('Regla no válida');
    if (!SEVERITIES.includes(severity)) severity = 'major';
    if (['contains', 'not_contains', 'regex', 'not_regex'].includes(kind) && (!needle || needle.length > 500)) throw new Error('Patrón requerido (máx. 500 caracteres)');
    if (kind === 'regex' || kind === 'not_regex') { if (needle.length > 300) throw new Error('Regex demasiado larga'); try { new RegExp(needle, 'm'); } catch (e) { throw new Error('Regex no válida: ' + e.message); } }
    const indexed = !!this.state.index[p.id]?.files?.[file];
    if (kind !== 'exists' && !indexed) throw new Error('Selecciona un archivo indexado');
    if (kind === 'exists') safeFileName(file);
    let baseline = null;
    if (kind === 'unchanged') baseline = sha(fs.readFileSync(safeFile(p.root, file)));
    const c = { id: uid(), description, file, kind, needle: kind === 'unchanged' || kind === 'exists' ? '' : needle, severity, baseline, createdAt: nowIso(), lastCheck: null };
    this.mutate(s => { (s.contracts[p.id] ??= []).push(c); });
    return clone(c);
  }

  contracts({ projectId } = {}) {
    const p = this.project(projectId);
    return clone((this.state.contracts[p.id] || []).map(c => ({ ...c, ...this.contractStatus(p, c) })));
  }

  // Estado actual sin ejecutar la comprobación: unknown si nunca se comprobó, stale si cambió la entrada.
  contractStatus(p, c) {
    if (!c.lastCheck) return { status: 'unknown', reason: 'never-checked' };
    let current = '';
    try { current = sha(fs.readFileSync(safeFile(p.root, c.file))); } catch { current = ''; }
    if (current !== (c.lastCheck.sha256 || '')) return { status: 'stale', reason: current ? 'input-changed' : (c.lastCheck.sha256 ? 'file-removed' : 'file-appeared') };
    return { status: STATUSES.includes(c.lastCheck.status) ? c.lastCheck.status : 'unknown', reason: c.lastCheck.reason || null };
  }

  _runCheck(p, c) {
    const checkedAt = nowIso();
    let buf = null;
    try { buf = fs.readFileSync(safeFile(p.root, c.file)); } catch { buf = null; }
    const sha256 = buf ? sha(buf) : '';
    if (c.kind === 'exists') return { status: buf ? 'passed' : 'failed', reason: buf ? null : 'file-missing', sha256, checkedAt, method: 'file-exists' };
    if (!buf) return { status: 'unknown', reason: 'file-missing', sha256, checkedAt, method: 'file-read' };
    if (c.kind === 'unchanged') return { status: sha256 === c.baseline ? 'passed' : 'failed', reason: sha256 === c.baseline ? null : 'hash-differs-from-baseline', sha256, checkedAt, method: 'sha256-pin', baseline: c.baseline };
    const source = buf.toString('utf8');
    let found;
    if (c.kind === 'regex' || c.kind === 'not_regex') found = new RegExp(c.needle, 'm').test(source);
    else found = source.includes(c.needle);
    const ok = (c.kind === 'contains' || c.kind === 'regex') ? found : !found;
    return { status: ok ? 'passed' : 'failed', reason: ok ? null : (found ? 'forbidden-pattern-present' : 'required-pattern-absent'), sha256, checkedAt, method: c.kind.includes('regex') ? 'deterministic-regex' : 'deterministic-string-match' };
  }

  checkContracts({ projectId } = {}) {
    const p = this.project(projectId);
    const checks = this.mutate(s => {
      const out = [];
      for (const c of s.contracts[p.id] || []) { c.lastCheck = this._runCheck(p, c); out.push({ id: c.id, status: c.lastCheck.status, reason: c.lastCheck.reason }); }
      return out;
    });
    return { checks, proofpack: this.proofpack({ projectId: p.id }) };
  }

  deleteContract({ projectId, id } = {}) {
    const p = this.project(projectId);
    return this.mutate(s => { s.contracts[p.id] = (s.contracts[p.id] || []).filter(c => c.id !== id); return { ok: true }; });
  }

  // ---------- Evidence / ProofPack 0.2 ----------
  proofpack({ projectId } = {}) {
    const p = this.project(projectId);
    const cts = this.contracts({ projectId: p.id });
    const count = st => cts.filter(c => c.status === st).length;
    const summary = { total: cts.length, passed: count('passed'), failed: count('failed'), unknown: count('unknown'), stale: count('stale') };
    summary.unverified = summary.unknown + summary.stale; // compatibilidad v0.1
    summary.ready = cts.length > 0 && summary.passed === cts.length;
    const body = {
      schema_version: '0.2',
      generator: { name: 'sentinel-fusion', version: VERSION },
      project: { id: p.id, name: p.name, demo: !!p.demo },
      createdAt: nowIso(),
      environment: { os: `${process.platform} ${os.release()}`, arch: process.arch, node: process.version },
      summary,
      requirements: cts.map(c => ({ id: c.id, text: c.description, severity: c.severity, status: c.status, reason: c.reason || null, check: { kind: c.kind, file: c.file, pattern: c.needle || null, baseline: c.baseline || null } })),
      evidence: cts.filter(c => c.lastCheck).map(c => ({ check_id: c.id, status: c.lastCheck.status, method: c.lastCheck.method, timestamp: c.lastCheck.checkedAt, inputs: [{ path: c.file, sha256: c.lastCheck.sha256 || null }], fresh: c.status !== 'stale' })),
      unverified: cts.filter(c => c.status === 'unknown' || c.status === 'stale').map(c => c.id),
      // Alias v0.1 para clientes existentes.
      claims: cts.map(c => ({ description: c.description, file: c.file, rule: c.kind, needle: c.needle, status: c.status, evidence: c.lastCheck || null })),
      notice: 'Deterministic file checks only (string/regex/hash). No runtime, Studio or semantic proof. A passed rule does not prove complete correctness.'
    };
    const { value, count: redactions } = redactDeep(body);
    value.redactions = redactions;
    value.digest = 'sha256:' + sha(JSON.stringify(value));
    return value;
  }

  // ---------- Continuity: memoria con anclas y concurrencia optimista ----------
  _anchors(p, files) {
    const out = [];
    for (const f of (Array.isArray(files) ? files : []).slice(0, 60)) {
      if (typeof f !== 'string') continue;
      let h = '';
      try { h = sha(fs.readFileSync(safeFile(p.root, f))); } catch { throw new Error('Ancla no válida: ' + f); }
      out.push({ file: f, sha256: h });
    }
    return out;
  }

  trail({projectId,from,to,depth}={}){
    const p=this.project(projectId);
    const idx=this._index(p), result=atlas.journey(idx,from,to,this.notes({projectId:p.id}),depth);
    const cache=new Map();
    const evidence=(file,line)=>{
      if(!line)return null;
      if(!cache.has(file)){
        const raw=fs.readFileSync(safeFile(p.root,file));
        if(sha(raw)!==idx.files[file].hash)throw Error('Índice desactualizado. Reindexá antes de consultar la ruta.');
        cache.set(file,raw.toString('utf8').split(/\r?\n/));
      }
      return require('./security').redact(cache.get(file)[line-1]?.trim().slice(0,240)||'').text;
    };
    result.steps=result.steps.map(e=>({...e,sourceName:idx.files[e.from].studio,destName:idx.files[e.to].studio,
      evidence:evidence(e.from,e.line),receiver:evidence(e.to,e.targetLine)}));
    return result;
  }
  // Quién escribe y quién lee cada atributo, Remote, Bindable, _G y tag (Luau). Pistas estáticas por nombre.
  signals({projectId,name='',kind='',issues=false,limit=40}={}){
    const p=this.project(projectId);
    return atlas.signals(this._index(p).files,{name,kind,issues,limit});
  }
  // Todo lo conectado a un archivo: dependencias, quién lo usa, señales (con el otro lado) y memoria.
  connections({projectId,file}={}){
    const p=this.project(projectId), idx=this._index(p);
    if(!Object.hasOwn(idx.files,file)){
      const found=atlas.resolver(idx.files)(file);
      if(found.length===1)file=found[0];
      else throw new Error(found.length?'Nombre ambiguo. Usa la ruta completa: '+found.slice(0,5).join(', '):'Archivo no indexado');
    }
    const f=idx.files[file];
    const label=r=>idx.files[r]?.studio||r;
    const dependsOn=[...new Set((f.deps||[]).map(d=>d.file))].map(r=>({file:r,label:label(r)}));
    const usedBy=Object.entries(idx.files).filter(([k,v])=>k!==file&&(v.deps||[]).some(d=>d.file===file)).map(([k])=>({file:k,label:label(k)}));
    const signals=[];
    for(const s of atlas.signals(idx.files,{limit:100000}).items){
      const mine=[...s.writers.filter(x=>x.file===file).map(x=>['w',x.line]),...s.readers.filter(x=>x.file===file).map(x=>['r',x.line])];
      if(!mine.length)continue;
      const roles=new Set(mine.map(([r])=>r));
      const other=[...new Map([...(roles.has('w')?s.readers:[]),...(roles.has('r')?s.writers:[])].filter(x=>x.file!==file).map(x=>[x.file,{file:x.file,label:x.label,line:x.line}])).values()];
      signals.push({kind:s.kind,key:s.key,role:roles.size>1?'rw':[...roles][0],lines:mine.map(([,l])=>l).slice(0,8),other:other.slice(0,12),issue:s.issue||undefined,severe:s.weight>=4||undefined});
    }
    signals.sort((a,b)=>(b.severe?1:0)-(a.severe?1:0)||a.kind.localeCompare(b.kind)||a.key.localeCompare(b.key));
    const notes=this.notes({projectId:p.id}).filter(n=>(n.anchors||[]).some(a=>a.file===file)||(n.refs||[]).some(r=>r.file===file))
      .map(n=>({id:n.id,title:n.title,kind:n.kind,status:n.status}));
    return {file,studio:f.studio,dependsOn,usedBy,signals:signals.slice(0,80),notes};
  }
  saveAttachment(a={}){ return require('./workspace').saveAttachment(this,a); }
  canvases(a={}){ return require('./workspace').canvases(this,a); }
  getCanvas(a={}){ return require('./workspace').getCanvas(this,a); }
  saveCanvas(a={}){ return require('./workspace').saveCanvas(this,a); }
  deleteCanvas(a={}){ return require('./workspace').deleteCanvas(this,a); }
  plugins(){ return require('./workspace').plugins(this); }
  setPlugin(a={}){ return require('./workspace').setPlugin(this,a); }
  installPlugin(a={}){ return require('./workspace').installPlugin(this,a); }
  removePlugin(a={}){ return require('./workspace').removePlugin(this,a); }
  vaultSync({projectId,dir,code=true}={}){ return require('./vault').sync(this,{projectId,dir,code:code!==false}); }
  vaultStatus({projectId}={}){ return require('./vault').status(this,{projectId}); }
  _linked(p,text){
    return atlas.enrich([{text,id:'draft'}],this._index(p).files)[0].refs.map(x=>x.file);
  }
  addNote({ projectId, text, kind = 'note', agent = 'user', files = [] } = {}) {
    const p = this.project(projectId);
    const note=markdown(text);
    if (!note) throw new Error('Nota vacía');
    const item = { id: uid(), text: note, kind: NOTE_KINDS.includes(kind) ? kind : 'note', agent: sanitizeLine(agent).slice(0, 40) || 'user', anchors: this._anchors(p, [...new Set([...files,...this._linked(p,note)])]), date: nowIso(), updatedAt: nowIso(), rev: 1 };
    this.mutate(s => { (s.notes[p.id] ??= []).unshift(item); s.notes[p.id] = s.notes[p.id].slice(0, 5000); });
    return { ...clone(item), status: 'fresh' };
  }

  // Requiere expectedRev: si otro agente editó la nota, se rechaza con CONFLICT (nunca se pisa en silencio).
  updateNote({ projectId, id, text, expectedRev, agent = 'user', files } = {}) {
    const p = this.project(projectId);
    const note=markdown(text);
    if (!note) throw new Error('Nota vacía');
    const refs=this._linked(p,note);
    const anchors=files===undefined?undefined:this._anchors(p,[...new Set([...files,...refs])]);
    return this.mutate(s => {
      const n = (s.notes[p.id] || []).find(x => x.id === id);
      if (!n) throw new Error('Nota inexistente');
      if (Number(expectedRev) !== n.rev) throw new ConflictError(`Conflicto: la nota cambió (rev ${n.rev}, esperabas ${expectedRev}). Relee y combina antes de guardar.`, { current: clone(n) });
      n.text = note; n.agent = sanitizeLine(agent).slice(0, 40) || 'user'; n.rev += 1; n.updatedAt = nowIso();
      if (anchors) n.anchors = anchors; else n.anchors.push(...this._anchors(p,refs.filter(f=>!n.anchors.some(a=>a.file===f))));
      return clone(n);
    });
  }

  deleteNote({ projectId, id } = {}) {
    const p = this.project(projectId);
    return this.mutate(s => { s.notes[p.id] = (s.notes[p.id] || []).filter(n => n.id !== id); return { ok: true }; });
  }

  noteStatus(p, n) {
    if (!n.anchors?.length) return 'fresh';
    for (const a of n.anchors) {
      try { if (sha(fs.readFileSync(safeFile(p.root, a.file))) !== a.sha256) return 'stale'; } catch { return 'stale'; }
    }
    return 'fresh';
  }

  notes({ projectId } = {}) {
    const p = this.project(projectId);
    const entries=(this.state.notes[p.id]||[]).map(n=>({...n,status:this.noteStatus(p,n)}));
    return atlas.enrich(clone(entries),this.state.index[p.id]?.files||{});
  }

  // ---------- métricas ----------
  analytics({ projectId } = {}) {
    const p = this.project(projectId);
    const rows = this.state.benchmarks.filter(r => r.projectId === p.id);
    return { runs: clone(rows.slice(0, 30)), summary: { queries: rows.length, avgProxyPct: rows.length ? Math.round(rows.reduce((a, b) => a + (1 - b.estimatedContextTokens / Math.max(1, b.estimatedFullScanTokens)) * 100, 0) / rows.length) : 0 }, warning: 'Proxy from characters, not real model token usage, quality or cost savings.' };
  }

  updateSettings({ settings } = {}) {
    return this.mutate(s => {
      for (const key of ['reduceMotion', 'motionOverride', 'closeToTray', 'highContrast', 'trayHintShown']) if (typeof settings?.[key] === 'boolean') s.settings[key] = settings[key];
      return clone(s.settings);
    });
  }

  summary({ projectId } = {}) {
    const p = this.project(projectId);
    return { project: clone(p), stats: clone(this.state.index[p.id]?.stats || {}), contracts: this.contracts({ projectId: p.id }), notes: this.notes({ projectId: p.id }), analytics: this.analytics({ projectId: p.id }) };
  }

  // Estado compacto pensado para agentes (pocas líneas, sin contenido de archivos).
  status({ projectId } = {}) {
    const p = this.project(projectId);
    const stats = this.state.index[p.id]?.stats || {};
    const cts = this.contracts({ projectId: p.id });
    const notes = this.notes({ projectId: p.id });
    const by = st => cts.filter(c => c.status === st).length;
    return {
      project: { id: p.id, name: p.name, type: p.type, demo: !!p.demo },
      index: { files: stats.files || 0, updatedAt: stats.updatedAt || null },
      contracts: { total: cts.length, passed: by('passed'), failed: by('failed'), unknown: by('unknown'), stale: by('stale') },
      memory: { total: notes.length, stale: notes.filter(n => n.status === 'stale').length, latest: notes.slice(0, 5).map(n => ({ id: n.id, kind: n.kind, agent: n.agent, status: n.status, text: n.text.slice(0, 200) })) },
      rev: this.state.rev
    };
  }

  // ---------- Actividad de agentes (local, para la UI; nunca sale del equipo) ----------
  // Registro JSONL acotado: herramienta, proyecto, duración y tamaño de la respuesta. No guarda argumentos ni contenido.
  logAgent(rec) {
    try {
      const file = path.join(this.home, 'agent-activity.jsonl');
      fs.mkdirSync(this.home, { recursive: true });
      try { if (fs.statSync(file).size > 512 * 1024) fs.renameSync(file, file + '.1'); } catch { /* aún no existe */ }
      fs.appendFileSync(file, JSON.stringify({ at: nowIso(), ...rec }) + '\n');
    } catch { /* el registro nunca debe romper una llamada */ }
  }

  // Fragmentos de conexión para la vista Agentes. Solo texto: la UI no escribe configuración de ningún cliente.
  agentSetup() {
    const bin = path.join(ROOT, 'bin', 'sentinel.js').replace(/\\/g, '/');
    const guide = require('./agent-tools').AGENT_GUIDE;
    return {
      claude: `claude mcp add sentinel -- node "${bin}" mcp`,
      mcpJson: JSON.stringify({ mcpServers: { sentinel: { command: 'node', args: [bin, 'mcp'] } } }, null, 2),
      codex: `[mcp_servers.sentinel]\ncommand = "node"\nargs = ["${bin}", "mcp"]`,
      agents: '## Sentinel\n' + guide.split('\n').map(l => '- ' + l).join('\n') + '\n- Sin MCP: `sentinel <comando> --json` (mismo formato compacto).'
    };
  }

  agentActivity({ limit = 60 } = {}) {
    let raw = '';
    try { raw = fs.readFileSync(path.join(this.home, 'agent-activity.jsonl'), 'utf8'); } catch { return { calls: [], totals: {} }; }
    const calls = raw.trim().split('\n').slice(-Math.max(1, Math.min(500, Number(limit) || 60))).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
    const totals = { calls: calls.length, tokens: calls.reduce((s, c) => s + (c.tokens || 0), 0), errors: calls.filter(c => c.error).length };
    return { calls, totals };
  }

  execute(action, args = {}) {
    const methods = ['list', 'bootstrap', 'addProject', 'selectProject', 'removeProject', 'scan', 'graph', 'trail', 'files', 'preview', 'context', 'find', 'route', 'impact', 'contracts', 'addContract', 'checkContracts', 'deleteContract', 'proofpack', 'notes', 'addNote', 'updateNote', 'deleteNote', 'analytics', 'summary', 'status', 'updateSettings', 'outline', 'read', 'refs', 'changes', 'agentActivity', 'agentSetup', 'signals', 'connections', 'vaultSync', 'vaultStatus', 'saveAttachment', 'canvases', 'getCanvas', 'saveCanvas', 'deleteCanvas', 'plugins', 'setPlugin', 'installPlugin', 'removePlugin'];
    if (typeof action !== 'string' || !methods.includes(action)) throw new Error('Acción desconocida');
    if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('Argumentos no válidos');
    this.sync();
    return this[action](args);
  }
}

function safeFileName(file) {
  if (typeof file !== 'string' || !file || file.length > 1000 || path.isAbsolute(file) || file.includes('\0') || norm(file).split('/').includes('..')) throw new Error('Ruta no válida');
  if (isSecretPath(file)) throw new Error('Archivo protegido (posible secreto)');
}

module.exports = { Sentinel, ConflictError, ROOT, VERSION, DEFAULT_HOME, EXCLUDE, CONTRACT_KINDS, sha, tokenize, safeFile, symbolsFor, importsFor, resolveImport, isSecretPath };
