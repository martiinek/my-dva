// Service worker — offline cache pro celou hru (vše je lokální, žádné externí requesty).
// Strategie: NETWORK-FIRST pro vše same-origin (online = vždy čerstvá verze hry),
// fallback na cache jen když je zařízení offline.
const CACHE = 'vzpominkova-cesta-v21';
const ASSETS = [
  './',
  './index.html',
  './src/style.css',
  './src/journey.js',
  './src/config.js',
  './vendor/three.module.min.js',
  './assets/fonts/pixelify-latin.woff2',
  './assets/fonts/pixelify-latin-ext.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/music/cozy.mp3',
  './assets/sfx/girl_happy.mp3',
  './assets/sfx/girl_giggle2.mp3',
  './assets/sfx/boy_happy.mp3',
  './assets/sfx/girl_no.mp3',
  './assets/sfx/boy_scream.mp3',
  './assets/sfx/kiss.mp3',
  './assets/sfx/wrench.mp3',
  './assets/sfx/engine.mp3',
  './assets/sfx/ghost_impact.mp3',
  './assets/sfx/ghost_wind.mp3',
  './assets/sfx/ghost_creature.mp3',
  './assets/sfx/choir.mp3',
  './assets/sfx/amb_winter.mp3',
  './assets/sfx/amb_brno.mp3',
  './assets/sfx/amb_summer.mp3',
  './assets/sfx/amb_haunted.mp3',
  './assets/sfx/amb_autumn.mp3',
  './assets/sfx/amb_christmas.mp3',
  './assets/sfx/amb_brno_people.mp3',
  './assets/sfx/amb_brno_tram.mp3',
  './assets/sfx/amb_rain.mp3',
  './assets/sfx/amb_horror.mp3',
  './assets/sfx/amb_fire.mp3',
  './assets/sfx/amb_bells.mp3',
  './manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // network-first: online = vždy aktuální soubory, offline = poslední uložená kopie
  e.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('./index.html');
      return Response.error();
    })
  );
});
