/* Last Echo — RNG (engine/rng.js): gerador de números aleatórios
   com fonte trocável, sem tocar no Math.random global.
   O Contrato Diário precisa de mapas determinísticos (mesma seed =
   mesmo mapa para todo mundo no mesmo dia). Antes, genMap trocava
   Math.random globalmente e só restaurava no fim — se algo lançasse
   exceção no meio, o jogo inteiro ficava com random determinístico.
   Agora a fonte vive aqui: rand()/randi() (dados.js) leem rngNow(),
   e genMap instala um mulberry32 com setRng() dentro de try/finally,
   restaurando sempre. Math.random nunca é substituído. */
export function mulberry32(seed){
  let a=(seed||1)>>>0;
  return function(){
    a|=0; a=(a+0x6D2B79F5)|0;
    let t=Math.imul(a^(a>>>15),1|a);
    t=(t+Math.imul(t^(t>>>7),61|t))^t;
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
let _rng=Math.random;
export function rngNow(){ return _rng(); }
export function setRng(fn){ _rng=(typeof fn==='function')?fn:Math.random; }
