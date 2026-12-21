'use strict';
// Service worker mínimo: guarda la interfaz para que abra sin red. Los datos (/api) nunca se guardan en caché.
const CACHE = 'sentinel-ui-v5';
const SHELL = ['/', '/styles.css', '/theme.css', '/link.css', '/atlas.css', '/i18n.js', '/atlas.js', '/editor.js', '/canvas.js', '/plugins.js', '/app.js', '/manifest.webmanifest', '/assets/sentinel-mark.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname === '/api' || url.pathname.startsWith('/plugins/') || url.pathname.startsWith('/attachments/')) return;
  // Red primero (siempre la versión nueva); la copia solo se usa si no hay conexión.
  e.respondWith(fetch(e.request).then(r => { if (r.ok && SHELL.includes(url.pathname)) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request)));
});
