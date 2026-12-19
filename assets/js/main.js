/* Last Echo — ENTRADA (ES Modules nativos, sem bundler).
   A ordem de importação é a ordem de avaliação dos módulos: save →
   dados → áudio → física → mapa → controles → IA → renderer → jogo →
   telas. Cada módulo publica sua API em globalThis, então as chamadas
   entre eles são as mesmas dos antigos scripts clássicos. */
import './systems/save.js';
import './store.js';
import './systems/hero-rules.js';
import './dados.js';
import './audio.js';
import './music.js';
import './engine/physics.js';
import './mapa.js';
import './input/controls.js';
import './entities/archetypes.js';
import './entities/bosses.js';
import './entities/bot-ai.js';
import './render/heroes.js';
import './render/renderer.js';
import './jogo.js';
import './telas.js';

/* Store (ver store.js): depois que todos os módulos avaliaram, o
   estado compartilhado vive no objeto exportado `game`; initStore()
   só garante que as settings estão carregadas. As funções dos
   módulos continuam publicadas em globalThis (API pública). */
initStore();

/* Versão exibida no Sobre: escrita por ESTE JS (cache-first), nunca
   pelo HTML (network-first). Em cache misto, HTML novo com JS velho
   mostra a versão velha — a verdade — em vez de mentir a nova
   (foi o "Versão v60" com JS v59). Quem sobe é `npm run bump`,
   junto do CACHE_VERSION; trava em tests/sw.test.mjs. */
const APP_VERSION = 'v66';
const appVersionEl = document.getElementById('appVersion');
if (appVersionEl) appVersionEl.textContent = 'Versão ' + APP_VERSION;
