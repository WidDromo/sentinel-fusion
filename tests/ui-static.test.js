'use strict';
// Comprobaciones estáticas de la UI: contraste WCAG de los colores de texto declarados, referencias de DOM
// usadas por app.js, y ausencia de animación permanente en reposo. No sustituye una auditoría visual con
// lector de pantalla; ver worklog/TESTS.md para la verificación manual pendiente.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const UI = path.join(__dirname, '..', 'ui');
const css = fs.readFileSync(path.join(UI, 'styles.css'), 'utf8');
const html = fs.readFileSync(path.join(UI, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(UI, 'app.js'), 'utf8');

function lum(hex) {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Fondos reales más claros sobre los que aparece texto secundario (peor caso).
const BACKGROUNDS = { base: '#090b11', panel: '#151927', card: '#1d2132' };

test('contraste WCAG AA (≥4.5:1) del texto secundario v0.2 sobre todos los fondos', () => {
  const textColors = {
    faint: css.match(/--faint:(#[0-9a-f]{6})/gi).pop().split(':')[1],
    finePrint: '#9296ad', hint: '#9196ad', secondary: '#9599b0', placeholder: '#8a8ea6', labels: '#a3a6c0',
    passed: '#8fe3cf', failed: '#ffadb7', stale: '#f3cf8a'
  };
  for (const [name, color] of Object.entries(textColors)) {
    assert.ok(css.toLowerCase().includes(color.toLowerCase()), `${name} ${color} no está en styles.css`);
    for (const [bgName, bg] of Object.entries(BACKGROUNDS)) {
      const r = ratio(color, bg);
      assert.ok(r >= 4.5, `${name} ${color} sobre ${bgName} ${bg} = ${r.toFixed(2)}:1`);
    }
  }
});

test('los grises v0.1 que se sustituyeron realmente no cumplían AA (justificación del cambio)', () => {
  for (const old of ['#71768c', '#666d84', '#696d82']) assert.ok(ratio(old, BACKGROUNDS.panel) < 4.5, old);
});

test('todos los #id que usa app.js existen en index.html', () => {
  const ids = new Set([...js.matchAll(/\$\('#([\w-]+)/g)].map(m => m[1]));
  // Se excluyen los ids que app.js crea dinámicamente en sus plantillas.
  const missing = [...ids].filter(id => !html.includes(`id="${id}"`) && !js.includes(`id="${id}"`));
  assert.deepEqual(missing, []);
});

test('sin animación permanente: el grafo solo anima con actividad real y respeta reduced-motion', () => {
  // Único temporizador permitido: consultar la actividad de agentes mientras esa vista está abierta (datos, no redibujado).
  const intervals = js.match(/setInterval\(/g) || [];
  assert.ok(intervals.length <= 1, 'no debe haber temporizadores de redibujado continuo');
  if (intervals.length) assert.match(js, /if \(on\) agentTimer = setInterval\(\(\) => \{ if \(!document\.hidden\) renderAgentActivity\(\); \}/);
  assert.match(js, /startAgentPolling\(name === 'agents'\)/);
  assert.match(js, /setActive\(on\)\s*\{\s*this\.active = !!on && !prefersReducedMotion\(\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /body\.reduce-motion/);
});

test('accesibilidad básica: botones de icono con nombre accesible, idioma y diálogos marcados', () => {
  assert.match(html, /<html lang="es">/);
  const iconButtons = [...html.matchAll(/<button[^>]*class="(?:rail-button|icon-btn|subtle-icon)[^"]*"[^>]*>/g)].map(m => m[0]);
  assert.ok(iconButtons.length >= 8);
  for (const b of iconButtons) assert.match(b, /aria-label="/, b);
  assert.match(html, /role="dialog" aria-modal="true" aria-labelledby="modal-title"/);
  assert.match(html, /aria-label="Paleta de comandos"/);
  assert.match(html, /id="graph-canvas" tabindex="0"/);
});

test('tema v0.3 (theme.css): texto secundario y estados cumplen AA sobre negro y paneles', () => {
  const theme = fs.readFileSync(path.join(UI, 'theme.css'), 'utf8');
  const token = name => theme.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];
  const bgs = [token('void'), token('s0'), token('s1'), token('s2')];
  for (const name of ['ink', 'ink-2', 'quiet', 'ok', 'bad', 'stale', 'unk']) {
    for (const bg of bgs) { const r = ratio(token(name), bg); assert.ok(r >= 4.5, `--${name} sobre ${bg} = ${r.toFixed(2)}:1`); }
  }
  assert.ok(!/b9a8ff|gradient\(\s*(?:90|135)deg,\s*#[0-9a-f]{6},\s*#[0-9a-f]{6}\)/i.test(theme), 'sin acento lavanda ni degradados decorativos');
});
test('movimiento: la app puede animar aunque el sistema pida reducir, y "Reducir animaciones" siempre gana', () => {
  const fs = require('node:fs'), path = require('node:path');
  const ui = p => fs.readFileSync(path.join(__dirname, '..', 'ui', p), 'utf8');
  const js = ui('app.js'), html = ui('index.html');
  assert.match(html, /id="pref-motion"/);
  assert.match(js, /classList\.contains\('reduce-motion'\) \|\| \(!document\.body\.classList\.contains\('motion-on'\)/);
  assert.match(js, /toggle\('motion-on', !state\.settings\.reduceMotion && !!state\.settings\.motionOverride\)/);
  for (const css of [ui('styles.css'), ui('theme.css')]) {
    const blocks = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\{/g) || [];
    assert.ok(blocks.length && blocks.every(b => b.includes('motion-on')), 'cada regla de sistema respeta la excepción');
  }
});