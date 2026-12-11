/* Testes do service worker (Node, sem framework): garantem que a
   lista de precache do sw.js cobre todos os arquivos do jogo, que o
   registro existe no index.html e — a TRAVA DO BUMP — que o
   conteúdo dos arquivos do precache bate com o fingerprint
   registrado para o CACHE_VERSION atual. Rodar com:
   node --test tests/*.test.mjs
   (não testa o comportamento do SW no navegador — isso é papel do
   probe em ~/workspace/pwtest/).

   TRAVA DO BUMP: mudou qualquer arquivo do jogo?
     1. suba CACHE_VERSION no sw.js (v4 -> v5 -> ...);
     2. registre o fingerprint da nova versão no mapa FINGERPRINTS
        abaixo (a mensagem de falha mostra o valor calculado);
     3. rode os testes e só faça push com tudo verde.
   Sem bump, o fingerprint calculado não bate com o registrado e
   este teste falha — é a trava contra o clássico "não mudou nada"
   do SW servindo cache velho. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const swSrc = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const indexSrc = readFileSync(join(ROOT, 'index.html'), 'utf8');

function swAssets() {
  const m = swSrc.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(m, 'sw.js sem lista ASSETS');
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
function listGameFiles() {
  // todos os arquivos que o jogo carrega: raiz + assets (exceto sprites, descartados)
  const out = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) { if (e !== 'sprites') walk(p, rel + e + '/'); }
      else if (/\.(html|css|js|mjs|json|svg)$/.test(e)) out.push('./' + rel + e);
    }
  };
  walk(join(ROOT, 'assets'), 'assets/');
  out.push('./index.html');
  return out.sort();
}

/* Fingerprint (sha256) do conteúdo de todos os arquivos do
   precache, por versão do cache. Ao subir o CACHE_VERSION,
   adicione a nova entrada aqui (mantenha as antigas como
   histórico). O cálculo: para cada arquivo da lista ASSETS
   (exceto './', que é o próprio index.html), em ordem alfabética,
   entra no hash o caminho + '\0' + os bytes do arquivo + '\0'. */
const FINGERPRINTS = {
  v4: '7ad1514039d3d0dd092c7307f57ce9a4fb67607758f8df137a80fa557a585254',
};
function precacheFingerprint() {
  const h = createHash('sha256');
  for (const a of swAssets().filter((x) => x !== './').sort()) {
    h.update(a); h.update('\0');
    h.update(readFileSync(join(ROOT, a))); h.update('\0');
  }
  return h.digest('hex');
}

describe('service worker: precache', () => {
  it('CACHE_VERSION existe e o nome do cache usa ela', () => {
    assert.match(swSrc, /const CACHE_VERSION = 'v\d+';/);
    assert.ok(swSrc.includes("const CACHE_NAME = 'last-echo-' + CACHE_VERSION;"));
  });
  it('a lista ASSETS cobre todos os arquivos do jogo (nada faltando, nada sobrando)', () => {
    const listed = swAssets().filter((a) => a !== './').sort();
    const files = listGameFiles();
    assert.deepEqual(listed, files);
  });
  it('todo arquivo listado existe no disco', () => {
    for (const a of swAssets()) {
      const p = a === './' ? join(ROOT, 'index.html') : join(ROOT, a);
      assert.ok(statSync(p, { throwIfNoEntry: false }), `arquivo do precache não existe: ${a}`);
    }
  });
  it('index.html registra o SW só se suportado e chama update() na carga', () => {
    assert.ok(indexSrc.includes("if('serviceWorker' in navigator)"));
    assert.ok(indexSrc.includes("navigator.serviceWorker.register('./sw.js')"));
    assert.ok(indexSrc.includes('reg.update()'));
  });
  it('o SW apaga caches com outro nome na ativação', () => {
    assert.ok(swSrc.includes('caches.delete(n)'));
    assert.ok(swSrc.includes("names.filter((n) => n !== CACHE_NAME)"));
  });
  it('TRAVA DO BUMP: fingerprint do precache bate com o CACHE_VERSION registrado', () => {
    const version = swSrc.match(/const CACHE_VERSION = '(v\d+)';/)[1];
    const calculated = precacheFingerprint();
    assert.ok(
      Object.hasOwn(FINGERPRINTS, version),
      `CACHE_VERSION ${version} sem fingerprint registrado em tests/sw.test.mjs. ` +
      `Registre: ${version}: '${calculated}', no mapa FINGERPRINTS.`
    );
    assert.equal(
      calculated, FINGERPRINTS[version],
      `Arquivos do jogo mudaram sem bump do CACHE_VERSION (atual: ${version}) — ` +
      `o SW serviria cache velho ("não mudou nada"). Procedimento: ` +
      `1) suba CACHE_VERSION no sw.js; ` +
      `2) registre o novo fingerprint em tests/sw.test.mjs: '${calculated}'; ` +
      `3) rode node --test tests/*.test.mjs antes do push.`
    );
  });
});
