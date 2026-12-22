'use strict';

const CACHE_NAME = 'namhae-bus-__CACHE_VERSION__';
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

async function networkFirst(event) {
  const request = event.request;
  let response;
  try {
    response = await fetch(request);
  } catch {
    // Offline. Look up this request in the current build's cache below.
  }
  if (response && response.ok) {
    if (response.url && new URL(response.url).origin === self.location.origin) {
      const copy = response.clone();
      // A failed cache write must still let the rider use the online response.
      const update = caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      event.waitUntil(update.catch(() => {}));
    }
    return response;
  }
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  if (!response && request.mode === 'navigate') {
    return await cache.match('./index.html') || Response.error();
  }
  return response || Response.error();
}

self.addEventListener('install', event => event.waitUntil(install()));
self.addEventListener('activate', event => event.waitUntil(activate()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(event));
});
