/* Last Echo — ENTRADA (ES Modules nativos, sem bundler).
   A ordem de importação é a ordem de avaliação dos módulos: save →
   dados → áudio → física → mapa → controles → IA → renderer → jogo →
   telas. Cada módulo publica sua API em globalThis, então as chamadas
   entre eles são as mesmas dos antigos scripts clássicos. */
import './systems/save.js';
import './store.js';
import './dados.js';
import './audio.js';
import './engine/physics.js';
import './mapa.js';
import './input/controls.js';
import './entities/bot-ai.js';
import './render/heroes.js';
import './render/renderer.js';
import './jogo.js';
import './telas.js';

/* Fundação do store (ver store.js): depois que todos os módulos
   avaliaram e publicaram seus globais, `state` e `settings` passam
   a viver no objeto exportado `game`, mantendo os mesmos objetos em
   globalThis para compatibilidade durante a transição. */
initStore();
