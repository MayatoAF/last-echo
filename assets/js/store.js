/* Last Echo — STORE (store.js): fundação da migração globalThis →
   objeto exportado. Hoje quase todo o estado do jogo vive solto em
   globalThis (state, settings, mission, score, player, bots...) e os
   módulos se comunicam por globais — funciona, mas qualquer módulo
   pode sobrescrever qualquer coisa sem ninguém perceber.
   O caminho é gradual: este store exporta `state` e `settings`
   (o coração do jogo) como um único objeto; os acessos antigos
   continuam funcionando durante a transição porque o store MANTÉM
   os mesmos objetos em globalThis (alias, não cópia). Novos códigos
   devem importar { game } daqui; a migração dos demais campos
   (player, bots, mission...) é trabalho futuro, item por item, com
   teste a cada passo — não uma reescrita de uma vez. */
import { loadSettings, persistSettings } from './systems/save.js';
export const game={
  /* Estado da sessão (antes: globalThis.state etc.). */
  state:'menu',
  /* Configurações do aparelho (antes: globalThis.settings). */
  settings:null,
};
export function initStore(defaultSettings){
  /* Reutiliza o settings já carregado por dados.js (mesmo objeto, sem
     recarregar do storage) — o store só passa a ser o dono dele. */
  game.settings=(globalThis.settings && typeof globalThis.settings==='object')
    ? globalThis.settings : loadSettings(defaultSettings);
  /* Compatibilidade da transição: os mesmos objetos continuam
     visíveis em globalThis, então o código antigo não quebra. */
  globalThis.settings=game.settings;
  Object.defineProperty(globalThis,'state',{
    get(){ return game.state; },
    set(v){ game.state=v; },
    configurable:true, enumerable:true,
  });
  return game;
}
export function saveSettings(){
  globalThis.settings=game.settings;
  return persistSettings();
}
Object.assign(globalThis,{ game, initStore, saveSettings });
