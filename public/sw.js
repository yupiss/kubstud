const shellCache = 'kubstud-shell-v1';
const scheduleCache = 'kubstud-schedules-v1';
const startPage = '/schedule.html';
const shell = [
  startPage, '/style.css', '/cabinet.css', '/features.css', '/theme.css',
  '/theme.js', '/pwa.js', '/guest.js', '/study.js', '/calendar.js',
  '/dashboard.js', '/picker.js', '/motion.js',
];
const resources = [
  '/icons.svg', '/sunflower.svg', '/logo_mobile_white.png',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png',
  '/fonts/SF-Pro-Rounded-Regular.woff2',
  '/fonts/SF-Pro-Rounded-Medium.woff2',
  '/fonts/SF-Pro-Rounded-Semibold.woff2',
];
const assets = new Set([...shell, ...resources]);

function publicRequest(path) {
  return new Request(path, { credentials: 'omit', redirect: 'error', cache: 'no-cache' });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(shellCache);
    await cache.addAll(shell.map(publicRequest));

    await Promise.allSettled(resources.map(path => cache.add(publicRequest(path))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith('kubstud-shell-') && name !== shellCache)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function offline(cacheName, key) {
  const cached = await (await caches.open(cacheName)).match(key);
  if (!cached) return Response.error();
  const headers = new Headers(cached.headers);
  headers.set('X-Offline', '1');
  return new Response(cached.body, { headers });
}

async function publicResource(event, key, isSchedule = false) {
  const cacheName = isSchedule ? scheduleCache : shellCache;
  let response;
  try {
    response = await fetch(publicRequest(key));
  } catch {
    return offline(cacheName, key);
  }
  const json = /^application\/json\b/i.test(response.headers.get('Content-Type') || '');
  if (response.status === 200 && (!isSchedule || json)) {
    const copy = response.clone();

    event.waitUntil(caches.open(cacheName).then(cache => cache.put(key, copy))
      .catch(error => console.warn('Не удалось сохранить ресурс КубСтуд:', error)));
  }
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const { pathname, searchParams } = url;

  if (request.mode === 'navigate' && (pathname === '/' || pathname === '/cabinet.html')) {
    event.respondWith(fetch(request).catch(() => offline(shellCache, startPage)));
  } else if (pathname === '/api/schedule' && searchParams.size === 1) {
    const group = searchParams.get('group')?.trim();
    if (!group || group.length > 32) return;
    event.respondWith(publicResource(event, `/api/schedule?group=${encodeURIComponent(group)}`, true));
  } else if (assets.has(pathname) && (!url.search || pathname === startPage)) {
    event.respondWith(publicResource(event, pathname));
  }
});
