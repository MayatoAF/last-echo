/* Last Echo — STORE (store.js): o estado compartilhado do jogo vive
   AQUI, no objeto exportado `game` — e em nenhum outro lugar.
   Cada módulo importa `{ game }` e lê/escreve `game.X`; os módulos
   donos inicializam seus campos na carga (dados.js: W/H/DPR/settings e
   progressão; jogo.js: WORLD/state/jogador/bots/...; mapa.js: mapa e
   loot; controls.js: input; physics.js: solidsCache).
   O que CONTINUA em globalThis (API pública deliberada, documentada):
   - `game` (este objeto, para depuração no console e ferramentas de teste);
   - as FUNÇÕES dos módulos (publicadas por cada módulo no seu
     Object.assign final: draw, update, spawnBot, telas, ...), porque
     converter todas as chamadas entre módulos para imports quebraria
     as dependências circulares jogo.js <-> telas.js.
   O que NÃO existe mais em globalThis: nenhum campo de estado solto
   (state, player, bots, mission, settings, ...). */
import { loadSettings, persistSettings } from './systems/save.js';

export const game = {
  state: 'menu', // menu | play | pause | over
  settings: null, // carregado por dados.js (loadSettings); demais campos inicializados pelos módulos donos
};

/* Garante settings carregadas (dados.js já faz isso na carga; isto
   cobre importação isolada do store em testes/ferramentas). */
export function initStore(defaultSettings){
  if(!game.settings) game.settings = loadSettings(defaultSettings || {});
  return game;
}

/* Persiste as settings atuais (lê game.settings). */
export function saveSettings(){
  return persistSettings();
}

/* Publicação deliberada em globalThis: só o objeto `game` e as duas
   funções acima — nunca campos de estado soltos. */
Object.assign(globalThis, { game, initStore, saveSettings });
