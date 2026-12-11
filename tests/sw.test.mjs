/* Testes do service worker (Node, sem framework): garantem que a
   lista de precache do sw.js cobre todos os arquivos do jogo e que o
   registro existe no index.html. Rodar com: node --test tests/*.test.mjs
   (não testa o comportamento do SW no navegador — isso é papel do
   probe em ~/workspace/pwtest/). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
});
