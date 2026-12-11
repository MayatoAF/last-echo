/* Last Echo — PIXI LOADER (render/pixi-loader.js): carregamento
   dinâmico do PixiJS v8 empacotado localmente (assets/vendor/).
   O import estático antigo (`import * as PIXI from 'pixi.js'` com o
   Pixi vindo do jsDelivr pelo importmap) fazia o grafo inteiro de
   módulos rejeitar quando a CDN falhava ou o aparelho estava offline
   — o jogo nem carregava, e o fallback 2D nunca chegava a existir.
   Com import dinâmico, a falha de carregamento vira uma rejeição
   tratável: o renderer chama activateFallback() e o jogo continua
   em Canvas 2D. A versão é pinada no arquivo local (8.23.0). */
let _pixiNs=null, _pixiPromise=null;
export function loadPixi(){
  if(_pixiNs) return Promise.resolve(_pixiNs);
  if(!_pixiPromise){
    _pixiPromise=import('../../vendor/pixi.min.mjs').then(ns=>{ _pixiNs=ns; return ns; })
      .catch(err=>{ _pixiPromise=null; throw err; });
  }
  return _pixiPromise;
}
export function getPixi(){ return _pixiNs; }
