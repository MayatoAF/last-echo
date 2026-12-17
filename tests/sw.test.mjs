/* Testes do service worker (Node, sem framework): a lista de
   precache cobre todos os arquivos do jogo, o registro existe no
   index.html e — a TRAVA DO BUMP — o conteúdo do precache bate
   com o fingerprint registrado para o CACHE_VERSION atual.
   Mudou arquivo do jogo? `npm run bump` (sobe a versão e atualiza
   o fingerprint) e `npm test` antes do push. Sem bump, este
   teste falha — é a trava contra o SW servir cache velho.
   (Comportamento do SW no navegador é papel do probe.) */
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
      else if (/\.(html|css|js|mjs|json|svg|wasm|flac)$/.test(e)) out.push('./' + rel + e);
    }
  };
  walk(join(ROOT, 'assets'), 'assets/');
  out.push('./index.html');
  return out.sort();
}

/* Fingerprint (sha256) do conteúdo de todos os arquivos do
   precache — SÓ a versão atual (histórico não serve para nada).
   Quem atualiza é `npm run bump` (scripts/bump.mjs), com o mesmo
   cálculo daqui: arquivos da lista ASSETS (exceto './'), ordem
   alfabética, caminho + '\0' + bytes + '\0' no hash. */
const FINGERPRINTS = {
  v63: '9af5ecff2a39c8de724e84ed2b8398d187a3e0cced4fe64eec3544d12a7eef49',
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
    assert.ok(indexSrc.includes("navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})"));
    assert.ok(indexSrc.includes('reg.update()'));
  });
  it('o SW apaga caches com outro nome na ativação', () => {
    assert.ok(swSrc.includes('caches.delete(n)'));
    assert.ok(swSrc.includes("names.filter((n) => n !== CACHE_NAME)"));
  });
  it('versão do Sobre vem do JS rodando (APP_VERSION), não do HTML', () => {
    const version = swSrc.match(/const CACHE_VERSION = '(v\d+)';/)[1];
    const mainSrc = readFileSync(join(ROOT, 'assets/js/main.js'), 'utf8');
    const shown = mainSrc.match(/const APP_VERSION = '(v\d+)';/);
    assert.ok(shown, 'main.js sem APP_VERSION');
    assert.equal(shown[1], version,
      `APP_VERSION é ${shown[1]} mas CACHE_VERSION é ${version} — rode npm run bump`);
    assert.ok(mainSrc.includes("getElementById('appVersion')"),
      'main.js não escreve #appVersion');
    // HTML é network-first: número aqui mentiria em cache misto
    // (HTML novo + JS velho, o "Versão v60" com JS v59).
    assert.ok(!/id="appVersion"[^>]*>Versão v\d+</.test(indexSrc),
      'index.html voltou a afirmar a versão no HTML');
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
      `rode npm run bump (sobe CACHE_VERSION e registra o fingerprint '${calculated}') ` +
      `e npm test antes do push.`
    );
  });
});
