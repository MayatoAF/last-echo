/* Bump do CACHE_VERSION + fingerprint, num passo só:
     npm run bump
   Sobe a versão no sw.js (v4 -> v5 -> ...) e registra o
   fingerprint (sha256 dos arquivos do precache) da nova versão
   em tests/sw.test.mjs, mantendo só a versão atual no mapa
   FINGERPRINTS. Rode depois de mudar qualquer arquivo do jogo e
   antes do push; a trava em tests/sw.test.mjs falha se esquecer.
   O cálculo é o mesmo do teste: para cada arquivo da lista
   ASSETS do sw.js (exceto './'), em ordem alfabética, entra no
   hash o caminho + '\0' + os bytes + '\0'. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const swPath = join(ROOT, 'sw.js');
const testPath = join(ROOT, 'tests', 'sw.test.mjs');
const swSrc = readFileSync(swPath, 'utf8');

const versionMatch = swSrc.match(/const CACHE_VERSION = 'v(\d+)';/);
if (!versionMatch) throw new Error('CACHE_VERSION não encontrado no sw.js');
const assetsMatch = swSrc.match(/const ASSETS = \[([\s\S]*?)\];/);
if (!assetsMatch) throw new Error('lista ASSETS não encontrada no sw.js');

const oldVersion = 'v' + versionMatch[1];
const newVersion = 'v' + (Number(versionMatch[1]) + 1);
const assets = [...assetsMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);

/* Versão exibida no Sobre é escrita pelo JS (APP_VERSION em
   assets/js/main.js, cache-first), nunca pelo HTML (network-first,
   que em cache misto afirmaria a versão nova rodando JS velho).
   Atualiza ANTES do fingerprint, porque o main.js entra no hash
   do precache. Trava em tests/sw.test.mjs. */
const mainPath = join(ROOT, 'assets/js/main.js');
const mainSrc = readFileSync(mainPath, 'utf8');
if (!/const APP_VERSION = 'v\d+';/.test(mainSrc)) {
  throw new Error("APP_VERSION não encontrado em assets/js/main.js");
}
writeFileSync(mainPath, mainSrc.replace(
  /const APP_VERSION = 'v\d+';/,
  `const APP_VERSION = '${newVersion}';`
));

const h = createHash('sha256');
for (const a of assets.filter((x) => x !== './').sort()) {
  h.update(a); h.update('\0');
  h.update(readFileSync(join(ROOT, a))); h.update('\0');
}
const fingerprint = h.digest('hex');

writeFileSync(swPath, swSrc.replace(
  /const CACHE_VERSION = 'v\d+';/,
  `const CACHE_VERSION = '${newVersion}';`
));

const testSrc = readFileSync(testPath, 'utf8');
const block = /const FINGERPRINTS = \{[\s\S]*?\};/;
if (!block.test(testSrc)) throw new Error('mapa FINGERPRINTS não encontrado em tests/sw.test.mjs');
writeFileSync(testPath, testSrc.replace(
  block,
  `const FINGERPRINTS = {\n  ${newVersion}: '${fingerprint}',\n};`
));

console.log(`CACHE_VERSION ${oldVersion} -> ${newVersion}`);
console.log(`fingerprint ${newVersion}: ${fingerprint}`);
console.log('Agora rode: npm test');
