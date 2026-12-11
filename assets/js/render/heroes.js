/* Last Echo — HERÓIS (render/heroes.js): os 6 operadores em
   vetor com sprite baking (paintOperatorBody assa cada herói uma
   vez por paleta; loop e carrossel usam o mesmo sprite).
   Detalhes: docs/decisoes.md. */
/* Pixi via loader dinâmico (o namespace só existe depois que o
   renderer carrega o arquivo local); sem ele, heroTexture devolve
   null e o renderer mantém o sprite anterior — nunca quebra. */
import { getPixi } from './pixi-loader.js';
/* Cor do visor por herói (identidade visual — a especificação do
   redesign fixa estas cores; o Operador sai do amarelo #facc15 para o
   verde-esmeralda e o Lince do rosa #e879f9 para o roxo-neon). O resto
   da paleta continua vindo de effectiveHeroPalette (herói + skin de
   recompensa equipada recolorindo o uniforme). */
const HERO_VISOR={operador:'#2ee06f', flecha:'#22d3ee', muralha:'#ffb020', lince:'#c084fc', furtivo:'#a3e635', engenheiro:'#38bdf8'};
function heroVisorColor(heroKey){ return HERO_VISOR[heroKey]||'#facc15'; }
/* Helpers de cor (só usados no bake, nunca no loop quente). */
function shade(hex, amt){
  const n=parseInt(String(hex).slice(1),16);
  const r=clamp(((n>>16)&255)+amt,0,255), g=clamp(((n>>8)&255)+amt,0,255), b=clamp((n&255)+amt,0,255);
  return 'rgb('+r+','+g+','+b+')';
}
function hexA(hex, a){
  const n=parseInt(String(hex).slice(1),16);
  return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';
}
function rr(g,x,y,w,h,r){
  g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r); g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath();
}
function poly(g, pts){
  g.beginPath(); g.moveTo(pts[0],pts[1]);
  for(let i=2;i<pts.length;i+=2) g.lineTo(pts[i],pts[i+1]);
  g.closePath();
}
/* Desenha o corpo do herói num contexto, centrado em (0,0), olhando
   para +X (direita). Coordenadas em "unidades de herói": o raio do
   torso é pal.r (34 Operador, 32 Flecha, 40 Muralha, 33 Lince). NÃO
   desenha botas nem arma: botas alternam com stepPhase e a arma tem
   recuo — as duas são desenhadas vivas por cima, em drawPlayer(). */
function paintOperatorBody(g, heroKey, pal){
  const R=pal.r||34, vsc=R/34, visor=heroVisorColor(heroKey);
  const shOff=10.5*vsc, shR=6.6*vsc;
  g.lineJoin='round'; g.lineCap='round';
  /* ---- costas: mochila / propulsores / gerador / radar ---- */
  if(heroKey==='operador'){
    g.fillStyle=shade(pal.pack,-6); rr(g,-17,-8,9,16,3); g.fill();
    g.fillStyle=shade(pal.pack,20); rr(g,-18,-6.5,4.5,5,1.5); g.fill(); rr(g,-18,1.5,4.5,5,1.5); g.fill();
    g.strokeStyle=visor; g.lineWidth=1.4; g.beginPath(); g.moveTo(-15,-6); g.lineTo(-21,-13); g.stroke();
    g.fillStyle=visor; g.beginPath(); g.arc(-21,-13,1.2,0,TAU); g.fill();
  } else if(heroKey==='flecha'){
    for(const s of [-1,1]){
      poly(g,[-2,s*R*.42, -R*.98,s*R*1.08, -R*.6,s*R*.45]);
      g.fillStyle=pal.pack; g.fill();
      g.strokeStyle=hexA('#22d3ee',.85); g.lineWidth=1.5;
      g.beginPath(); g.moveTo(-R*.98,s*R*1.08); g.lineTo(-2,s*R*.42); g.stroke();
      g.fillStyle='#0b0f16'; g.beginPath(); g.arc(-R*.9,s*R*.95,2,0,TAU); g.fill();
      g.fillStyle='#22d3ee'; g.beginPath(); g.arc(-R*.9,s*R*.95,.9,0,TAU); g.fill();
    }
  } else if(heroKey==='muralha'){
    g.fillStyle=shade(pal.pack,-8); rr(g,-22,-7,11,14,5); g.fill();
    g.fillStyle=shade(pal.pack,15); rr(g,-22,-7,11,4,2); g.fill();
    g.fillStyle='#ffb020'; g.beginPath(); g.arc(-16.5,0,3.6,0,TAU); g.fill();
    g.strokeStyle=hexA('#ffb020',.55); g.lineWidth=1.5; g.beginPath(); g.arc(-16.5,0,5.6,0,TAU); g.stroke();
  } else if(heroKey==='lince'){
    g.fillStyle=shade(pal.pack,-6); rr(g,-16,-7,8,14,3); g.fill();
    g.strokeStyle=shade(pal.pack,25); g.lineWidth=1.4;
    g.beginPath(); g.moveTo(-16,-6); g.lineTo(-21,-12); g.stroke();
    g.strokeStyle=shade(pal.pack,32); g.lineWidth=1.6;
    g.beginPath(); g.arc(-21,-12,4.2,Math.PI*.9,Math.PI*1.9); g.stroke();
    g.fillStyle=visor; g.beginPath(); g.arc(-21,-12,1.2,0,TAU); g.fill();
  } else if(heroKey==='furtivo'){
    /* capa curta triangular varrendo para trás (silhueta enxuta) */
    g.fillStyle=shade(pal.pack,4);
    poly(g,[-4,-R*.62, -R*1.12,0, -4,R*.62, -R*.45,0]); g.fill();
    g.strokeStyle=hexA(visor,.55); g.lineWidth=1.3;
    g.beginPath(); g.moveTo(-R*1.12,0); g.lineTo(-4,-R*.62); g.stroke();
    g.beginPath(); g.moveTo(-R*1.12,0); g.lineTo(-4,R*.62); g.stroke();
  } else { /* engenheiro: caixa de ferramentas quadrada + antena da torreta */
    g.fillStyle=shade(pal.pack,-4); rr(g,-20,-10,11,20,2); g.fill();
    g.fillStyle=shade(pal.pack,26); rr(g,-20,-10,11,5,2); g.fill(); rr(g,-20,5,11,5,2); g.fill();
    g.fillStyle=visor; g.fillRect(-16.5,-1.6,4,3.2);
    g.strokeStyle=shade(pal.pack,40); g.lineWidth=1.4;
    g.beginPath(); g.moveTo(-17,-9); g.lineTo(-23,-16); g.stroke();
    g.fillStyle=visor; g.beginPath(); g.arc(-23,-16,1.6,0,TAU); g.fill();
  }
  /* ---- torso com gradiente metálico (bake: gradiente aqui é de graça) ---- */
  const tg=g.createRadialGradient(-R*.35,-R*.4,R*.15,0,0,R*1.05);
  tg.addColorStop(0,shade(pal.torso,38)); tg.addColorStop(.55,pal.torso); tg.addColorStop(1,shade(pal.torso,-28));
  g.fillStyle=tg;
  if(heroKey==='flecha'){ g.beginPath(); g.ellipse(0,0,R*1.1,R*.74,0,0,TAU); g.fill(); }
  else if(heroKey==='furtivo'){ g.beginPath(); g.ellipse(0,0,R*1.04,R*.8,0,0,TAU); g.fill(); }
  else { g.beginPath(); g.arc(0,0,R,0,TAU); g.fill(); }
  /* placa interna + anel + brilho superior */
  g.fillStyle=pal.inner;
  if(heroKey==='flecha'){ g.beginPath(); g.ellipse(-1,0,Math.max(4,(R-4.5)*1.02),Math.max(3,(R-4.5)*.62),0,0,TAU); g.fill(); }
  else if(heroKey==='furtivo'){ g.beginPath(); g.ellipse(-1,0,Math.max(4,(R-4.5)*.96),Math.max(3,(R-4.5)*.68),0,0,TAU); g.fill(); }
  else { g.beginPath(); g.arc(-1,0,Math.max(4,R-4.5),0,TAU); g.fill(); }
  g.strokeStyle='rgba(255,255,255,.16)'; g.lineWidth=1.2;
  g.beginPath();
  if(heroKey==='flecha'||heroKey==='furtivo') g.ellipse(-1,0,Math.max(2,R-8.5),Math.max(2,(R-8.5)*.7),0,0,TAU);
  else g.arc(-1,0,Math.max(2,R-8.5),0,TAU);
  g.stroke();
  g.strokeStyle='rgba(255,255,255,.18)'; g.lineWidth=2;
  g.beginPath(); g.arc(0,0,R-2,-2.4,-0.7); g.stroke();
  /* faixa do colete, na cor do visor do herói */
  g.fillStyle=visor; g.fillRect(2,-9*vsc,3.6,5.4);
  /* ---- manto curto do Lince (sobre os ombros) ---- */
  if(heroKey==='lince'){
    g.fillStyle=shade(pal.torso,-24);
    for(const s of [-1,1]){ g.save(); g.translate(-3,s*(shOff+2)); g.rotate(s*.35); g.beginPath(); g.ellipse(0,0,9,5.5,0,0,TAU); g.fill(); g.restore(); }
  }
  /* ---- ombreiras ---- */
  if(heroKey==='operador'){
    /* chanfradas e assimétricas: placa maior em cima, menor embaixo */
    g.fillStyle=pal.torso;
    g.beginPath(); g.arc(0,-shOff,shR,0,TAU); g.fill();
    g.beginPath(); g.arc(0,shOff,shR,0,TAU); g.fill();
    g.fillStyle=shade(pal.torso,22);
    poly(g,[-7,-shOff-4, 5,-shOff-8, 9,-shOff-1, -3,-shOff+1]); g.fill();
    g.fillStyle=shade(pal.torso,12);
    poly(g,[-6,shOff+3, 4,shOff+7, 8,shOff+1, -2,shOff]); g.fill();
    /* fita de identificação amarela na ombreira de cima */
    g.fillStyle='#facc15'; g.fillRect(-2,-shOff-shR-.5,7,2.6);
  } else if(heroKey==='flecha'){
    g.fillStyle=pal.torso;
    g.beginPath(); g.arc(0,-R*.26,R*.17,0,TAU); g.fill();
    g.beginPath(); g.arc(0,R*.26,R*.17,0,TAU); g.fill();
    g.strokeStyle=hexA('#22d3ee',.7); g.lineWidth=1.2;
    g.beginPath(); g.arc(0,-R*.26,R*.17+1,-2.6,-.5); g.stroke();
  } else if(heroKey==='muralha'){
    /* placas duplas blindadas: placa externa maior + interna por cima */
    for(const s of [-1,1]){
      const yo=s*shOff, y1=s*(shOff+shR), y2=s*(shOff+shR+2);
      g.fillStyle=shade(pal.torso,-18);
      poly(g,[-11,yo-2*s, 11,yo-2*s, 13,y1, -3,y2, -13,y1]); g.fill();
      g.fillStyle=pal.torso;
      poly(g,[-7,yo-1*s, 7,yo-1*s, 9,y1-1*s, -1,y2-2*s, -9,y1-1*s]); g.fill();
    }
  } else if(heroKey==='furtivo'){
    /* ombreiras angulares e baixas, coladas no corpo */
    g.fillStyle=pal.torso;
    for(const s of [-1,1]){ poly(g,[-6,s*(shOff-2), 7,s*(shOff-3), 3,s*(shOff+shR), -5,s*(shOff+shR-2)]); g.fill(); }
  } else if(heroKey==='engenheiro'){
    /* placas quadradas com parafuso — leitura "oficina", não blindagem */
    for(const s of [-1,1]){
      g.fillStyle=pal.torso; rr(g,-8,s*shOff-6,16,12,2); g.fill();
      g.fillStyle=shade(pal.torso,-26); g.beginPath(); g.arc(0,s*shOff,2.2,0,TAU); g.fill();
      g.fillStyle=visor; g.beginPath(); g.arc(0,s*shOff,1,0,TAU); g.fill();
    }
  } else { /* lince */
    g.fillStyle=pal.torso;
    g.beginPath(); g.arc(0,-shOff,shR,0,TAU); g.fill();
    g.beginPath(); g.arc(0,shOff,shR,0,TAU); g.fill();
  }
  /* ---- gola alta da Muralha (atrás da cabeça) ---- */
  if(heroKey==='muralha'){
    g.strokeStyle=pal.inner; g.lineWidth=5;
    g.beginPath(); g.arc(3,0,10.8,Math.PI*.55,Math.PI*1.95); g.stroke();
  }
  /* ---- cabeça: pele + capacete ---- */
  g.fillStyle='#f2c09a'; g.beginPath(); g.arc(3,0,7.6,0,TAU); g.fill();
  g.fillStyle=pal.helm;
  g.beginPath(); g.arc(2.4,0,7,Math.PI*.55,Math.PI*1.95); g.lineTo(2.4,0); g.closePath(); g.fill();
  /* crista aerodinâmica da Flecha, varrendo para trás */
  if(heroKey==='flecha'){
    g.strokeStyle=pal.helm; g.lineWidth=2;
    g.beginPath(); g.moveTo(-2,-6); g.lineTo(-12,-10); g.stroke();
  }
  /* capuz pontiagudo do Lince sobre o capacete */
  if(heroKey==='lince'){
    g.fillStyle=shade(pal.helm,-12);
    poly(g,[-8,-6, 10,-4, 2,4, -10,2]); g.fill();
    poly(g,[-6,-7, -14,-12, -2,-10]); g.fill();
  }
  /* capuz fechado do Furtivo: cobre as laterais, só os olhos aparecem */
  if(heroKey==='furtivo'){
    g.fillStyle=shade(pal.helm,6);
    poly(g,[-9,-7, 9,-6, 11,0, 9,6, -9,7, -12,0]); g.fill();
    g.fillStyle=shade(pal.helm,-14);
    poly(g,[-9,-7, -15,0, -9,7]); g.fill();
  }
  /* capacete de obra do Engenheiro: cúpula + aba larga */
  if(heroKey==='engenheiro'){
    g.fillStyle=pal.helm;
    g.beginPath(); g.arc(2.4,0,8.6,Math.PI*.5,Math.PI*1.5); g.lineTo(2.4,0); g.closePath(); g.fill();
    g.fillRect(-6.5,-8.8,15,3); g.fillRect(-6.5,5.8,15,3);
    g.fillStyle=visor; g.fillRect(-4,-1.4,5,2.8);
  }
  /* ---- visor por herói ---- */
  if(heroKey==='operador'){
    g.fillStyle=hexA(visor,.3); g.beginPath(); g.arc(7,0,6.5,0,TAU); g.fill();
    g.fillStyle=visor; g.fillRect(3.5,-3.2,7,6.4);
    g.fillStyle=shade(visor,60); g.fillRect(3.5,-3.2,7,2);
  } else if(heroKey==='flecha'){
    g.strokeStyle=visor; g.lineWidth=2.6;
    g.beginPath(); g.arc(6.5,0,4.6,-1.05,1.05); g.stroke();
    g.fillStyle='#a5f3fc'; g.beginPath(); g.arc(8.2,0,2,0,TAU); g.fill();
  } else if(heroKey==='muralha'){
    g.fillStyle=visor; g.fillRect(3,-1.7,9,3.4);
    g.fillStyle='#ffe9a8'; g.fillRect(3,-1.7,9,1.3);
  } else if(heroKey==='furtivo'){
    /* duas fendas de olho sob o capuz — forma única entre os heróis */
    g.fillStyle=hexA(visor,.28); g.beginPath(); g.arc(7,0,6,0,TAU); g.fill();
    g.fillStyle=visor; g.fillRect(4.5,-4.6,6,2.2); g.fillRect(4.5,2.4,6,2.2);
  } else if(heroKey==='engenheiro'){
    /* faixa de visor com retícula de mira deslocada (leitura técnica) */
    g.fillStyle=visor; g.fillRect(3,-4.4,8,8.8);
    g.fillStyle='#e0f2fe'; g.fillRect(3,-4.4,8,2);
    g.strokeStyle='#0c4a6e'; g.lineWidth=1.3;
    g.beginPath(); g.arc(7,0,2.6,0,TAU); g.stroke();
    g.beginPath(); g.moveTo(7,-4); g.lineTo(7,4); g.moveTo(3.4,0); g.lineTo(10.6,0); g.stroke();
  } else { /* lince */
    g.strokeStyle=hexA(visor,.75); g.lineWidth=1.4;
    g.beginPath(); g.arc(7,0,5.2,0,TAU); g.stroke();
    g.fillStyle=visor; g.beginPath(); g.arc(7,0,3.8,0,TAU); g.fill();
    g.fillStyle='#f3e8ff'; g.beginPath(); g.arc(7,0,1.7,0,TAU); g.fill();
  }
}
/* ============ SPRITE BAKING (heroSpriteCache) ============
   Um sprite por (herói + paleta efetiva): a chave inclui as cores do
   uniforme (skin de recompensa inclusa) e o porte, então trocar de
   herói ou equipar outra skin assa um sprite novo na hora — e o antigo
   continua em cache (teto de 12, o mais velho sai, como no cone).
   O bake é lazy: só acontece na primeira vez que o herói aparece
   (carrossel ou missão), nunca no carregamento da página. */
const HERO_SPR_SIZE=96;
const heroSpriteCache={};
let _heroLastKey=null, _heroLastSpr=null;
function heroSprite(heroKey){
  const pal=effectiveHeroPalette(heroKey);
  const key=heroKey+'|'+[pal.torso,pal.inner,pal.pack,pal.helm,pal.r,heroVisorColor(heroKey)].join(',');
  if(key===_heroLastKey && _heroLastSpr) return _heroLastSpr;
  let spr=heroSpriteCache[key];
  if(!spr){
    const keys=Object.keys(heroSpriteCache);
    if(keys.length>12){ const oldSpr=heroSpriteCache[keys[0]]; delete heroSpriteCache[keys[0]];
      // textura Pixi do sprite evictado morre junto (senão vaza GPU)
      try{ const oldTex=heroTextureCache.get(oldSpr.img); if(oldTex) oldTex.destroy(true); }catch(e){}
    }
    const c=document.createElement('canvas'); c.width=HERO_SPR_SIZE; c.height=HERO_SPR_SIZE;
    const g=c.getContext('2d');
    g.translate(HERO_SPR_SIZE/2,HERO_SPR_SIZE/2);
    paintOperatorBody(g,heroKey,pal);
    spr={img:c,size:HERO_SPR_SIZE};
    heroSpriteCache[key]=spr;
  }
  _heroLastKey=key; _heroLastSpr=spr;
  return spr;
}
/* O mesmo bake de heroSprite(), como textura Pixi
   cacheada por canvas assado — o renderer usa como Sprite do jogador
   (e das afterimages da Flecha). heroSprite() continua intacto. */
const heroTextureCache=new WeakMap();
function heroTexture(heroKey){
  const PIXI=getPixi(); if(!PIXI) return null; // Pixi ainda não carregou (ou fallback 2D): sem textura
  const spr=heroSprite(heroKey);
  let tex=heroTextureCache.get(spr.img);
  if(!tex){ tex=PIXI.Texture.from(spr.img); heroTextureCache.set(spr.img,tex); }
  return tex;
}

export { HERO_VISOR, heroVisorColor, shade, hexA, paintOperatorBody, heroSprite, heroTexture, HERO_SPR_SIZE };
Object.assign(globalThis,{HERO_VISOR,heroVisorColor,shade,hexA,paintOperatorBody,heroSprite,heroTexture,HERO_SPR_SIZE});
