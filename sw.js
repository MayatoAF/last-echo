/* Last Echo — SERVICE WORKER (na RAIZ do repo: em assets/ não
   controlaria o escopo no GitHub Pages). Cache offline dos
   arquivos do jogo; sem SW o jogo funciona igual. Estratégia e
   o porquê: docs/decisoes.md.
   <<< BUMP OBRIGATÓRIO: mudou qualquer arquivo do jogo? Rode
   `npm run bump` (sobe CACHE_VERSION + fingerprint) e `npm test`
   antes do push — a trava em tests/sw.test.mjs falha se esquecer,
   senão o SW serve cache velho ("não mudou nada"). >>> */
const CACHE_VERSION = 'v65'; // <<< mudou arquivo do jogo? npm run bump (ver cabeçalho)
const CACHE_NAME = 'last-echo-' + CACHE_VERSION;
const ASSETS = [
  './',
  './index.html',
  './assets/css/fonts.css',
  './assets/css/style.css',
  './assets/manifest.json',
  './assets/icon.svg',
  './assets/vendor/pixi.min.mjs',
  './assets/js/store.js',
  './assets/js/dados.js',
  './assets/js/audio.js',
  './assets/js/music.js',
  './assets/js/music-songs.js',
  './assets/vendor/plinkfx/core.js',
  './assets/vendor/plinkfx/sounds.js',
  './assets/vendor/walzer/index.js',
  './assets/vendor/walzer/tail.worker.js',
  './assets/vendor/walzer/engine/worklet.js',
  './assets/vendor/walzer/engine/music-engine.wasm',
  './assets/vendor/walzer/audio/uzu-bd-0.flac',
  './assets/vendor/walzer/audio/uzu-sd-0.flac',
  './assets/vendor/walzer/audio/uzu-hh-0.flac',
  './assets/vendor/walzer/audio/uzu-oh-0.flac',
  './assets/vendor/walzer/audio/uzu-rim-0.flac',
  './assets/vendor/walzer/audio/uzu-lt-0.flac',
  './assets/vendor/walzer/audio/uzu-mt-0.flac',
  './assets/vendor/walzer/audio/uzu-ht-0.flac',
  './assets/vendor/walzer/audio/glass.flac',
  './assets/js/main.js',
  './assets/js/mapa.js',
  './assets/js/jogo.js',
  './assets/js/telas.js',
  './assets/js/engine/loop.js',
  './assets/js/engine/physics.js',
  './assets/js/engine/rng.js',
  './assets/js/engine/ui-timers.js',
  './assets/js/entities/archetypes.js',
  './assets/js/entities/bosses.js',
  './assets/js/entities/bot-ai.js',
  './assets/js/entities/evolved-traits.js',
  './assets/js/entities/flow-field.js',
  './assets/js/engine/juice.js',
  './assets/js/engine/haptics.js',
  './assets/js/engine/diag.js',
  './assets/js/input/gamepad.js',
  './assets/js/entities/lead.js',
  './assets/js/entities/morale.js',
  './assets/js/entities/squad-ai.js',
  './assets/js/input/controls.js',
  './assets/js/render/heroes.js',
  './assets/js/render/pixi-loader.js',
  './assets/js/render/renderer.js',
  './assets/js/render/renderer2d.js',
  './assets/js/render/fx-sprites.js',
  './assets/js/render/item-art.js',
  './assets/js/systems/save.js',
  './assets/js/systems/hero-rules.js',
  './assets/js/systems/zones.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

function isGameAsset(pathname) {
  return pathname.endsWith('/assets/css/fonts.css')
    || pathname.endsWith('/assets/css/style.css')
    || pathname.endsWith('/assets/manifest.json')
    || pathname.endsWith('/assets/icon.svg')
    || pathname.endsWith('/assets/vendor/pixi.min.mjs')
    || pathname.indexOf('/assets/vendor/walzer/') !== -1
    || pathname.indexOf('/assets/vendor/plinkfx/') !== -1
    || (pathname.indexOf('/assets/js/') !== -1 && pathname.endsWith('.js'));
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    throw e;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // cross-origin: não intercepta
  // Navegação (index.html / raiz, com ou sem ?render=2d): network-first.
  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) {
    event.respondWith(networkFirst(req));
    return;
  }
  // Asset local do jogo: cache-first com fallback para rede.
  if (isGameAsset(url.pathname)) event.respondWith(cacheFirst(req));
  // Resto same-origin: deixa passar (rede normal, sem cache do SW).
});
