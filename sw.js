/* Last Echo — SERVICE WORKER (sw.js, na RAIZ do repo: um SW em
   assets/ não controlaria o escopo do app no GitHub Pages, que não
   envia o header Service-Worker-Allowed).
   O que faz: cache dos arquivos locais do jogo para jogar offline e
   carregar rápido na volta. Sem SW o jogo funciona igual (só sem
   offline) — o registro é opcional e falha silenciosamente.
   Estratégia:
   - index.html / navegação: NETWORK-FIRST (o HTML é o que aponta
     para os arquivos atuais; online, sempre vem fresco; offline,
     cai no cache).
   - assets do jogo (CSS c/ fontes embutidas, JS, vendor, manifest, ícone): CACHE-FIRST
     com fallback para rede; o que vier da rede entra no cache.
   - resto (cross-origin etc.): não intercepta.
   Como nunca servir cache velho após um deploy:
   - o nome do cache leva a VERSÃO abaixo; na ativação, caches com
     outro nome são apagados;
   - <<< BUMP OBRIGATÓRIO: toda vez que um push mudar QUALQUER
     arquivo do jogo, suba CACHE_VERSION aqui (v1 -> v2 -> ...). O
     sw.js mudando faz o navegador instalar o SW novo, que apaga o
     cache velho. Se esquecer o bump, o SW velho continua servindo
     os arquivos velhos — é o único ponto frágil, e o teste
     tests/sw.test.mjs confere a lista de arquivos, mas NÃO o bump;
     ele depende de quem faz o push. >>>
   - o registro em index.html chama registration.update() a cada
     carga, então o navegador checa o sw.js novo já na próxima
     visita (sem isso, ele só checaria 1x a cada 24h);
   - skipWaiting + clients.claim: o SW novo assume rápido; a página
     já aberta continua rodando o JS que já carregou (sem recarregar
     no meio do jogo) e a próxima carga pega os arquivos novos. */
const CACHE_VERSION = 'v2'; // <<< BUMP A CADA PUSH QUE MUDAR ARQUIVOS DO JOGO
const CACHE_NAME = 'last-echo-' + CACHE_VERSION;
const ASSETS = [
  './',
  './index.html',
  './assets/css/style.css',
  './assets/manifest.json',
  './assets/icon.svg',
  './assets/vendor/pixi.min.mjs',
  './assets/js/store.js',
  './assets/js/dados.js',
  './assets/js/audio.js',
  './assets/js/main.js',
  './assets/js/mapa.js',
  './assets/js/jogo.js',
  './assets/js/telas.js',
  './assets/js/engine/loop.js',
  './assets/js/engine/physics.js',
  './assets/js/engine/rng.js',
  './assets/js/entities/bot-ai.js',
  './assets/js/input/controls.js',
  './assets/js/render/heroes.js',
  './assets/js/render/pixi-loader.js',
  './assets/js/render/renderer.js',
  './assets/js/render/renderer2d.js',
  './assets/js/systems/save.js',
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
  return pathname.endsWith('/assets/css/style.css')
    || pathname.endsWith('/assets/manifest.json')
    || pathname.endsWith('/assets/icon.svg')
    || pathname.endsWith('/assets/vendor/pixi.min.mjs')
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
