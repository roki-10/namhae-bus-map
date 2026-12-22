'use strict';

const CACHE_NAME = 'namhae-bus-__CACHE_VERSION__';
const NETWORK_WAIT_MS = 3000;
const APP_FILES = [
  './', './index.html', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'
];

async function install() {
  const cache = await caches.open(CACHE_NAME);
  // Prevent even a redirected install request from caching a different origin.
  await cache.addAll(APP_FILES.map(path => new Request(path, { mode: 'same-origin', cache: 'reload' })));
  await self.skipWaiting();
}

async function activate() {
  const names = await caches.keys();
  await Promise.all(names
    .filter(name => name.startsWith('namhae-bus-') && name !== CACHE_NAME)
    .map(name => caches.delete(name)));
  await self.clients.claim();
}

function cacheKey(request, url) {
  if (request.mode === 'navigate') {
    const root = new URL(self.registration.scope).pathname;
    if (url.pathname === root || url.pathname === root + 'index.html') return './index.html';
  }
  return request;
}

async function networkFirst(event, url) {
  const request = event.request;
  const key = cacheKey(request, url);
  const cache = caches.open(CACHE_NAME);
  const saved = cache.then(store => store.match(key)).catch(() => null);
  const network = fetch(request).then(async response => {
    // Headers can arrive long before the last byte. Read a clone so the original
    // stays usable, and let a first visit stream immediately when there is no backup.
    if (response.ok && response.body && await saved) {
      await response.clone().arrayBuffer();
    }
    return response;
  }).catch(() => null);

  // Keep the fetch and cache write alive even if the saved page wins the race.
  event.waitUntil(network.then(response => {
    if (!response || !response.ok || !response.url || new URL(response.url).origin !== self.location.origin) return;
    const copy = response.clone();
    return cache.then(store => store.put(key, copy));
  }).catch(() => {}));

  let timer;
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, NETWORK_WAIT_MS); });
  const response = await Promise.race([network, deadline]);
  clearTimeout(timer);
  if (response && (response.ok || response.type === 'opaqueredirect')) return response;
  // A deadline only limits the wait when the phone already has a copy.
  return await saved || await network || Response.error();
}

self.addEventListener('install', event => event.waitUntil(install()));
self.addEventListener('activate', event => event.waitUntil(activate()));
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(networkFirst(event, url));
});
