/* Last Echo — STORE (store.js): o estado compartilhado vive no
   objeto exportado `game`; em globalThis só ele e as funções dos
   módulos (API pública). Detalhes: docs/decisoes.md. */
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
