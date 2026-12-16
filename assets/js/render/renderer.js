/* Last Echo — RENDER (render/renderer.js): pipeline PixiJS v8
   (WebGL), mesma API pública do renderer Canvas 2D. Porquê e
   detalhes (troca do canvas #game, RenderTexture da escuridão):
   docs/decisoes.md. */
import { game } from '../store.js';
import { visibilityPolygon } from '../engine/physics.js';

/* Pixi carregado por import dinâmico (render/pixi-loader.js) a
   partir do arquivo local em assets/vendor/ — o import estático
   antigo derrubava o grafo inteiro de módulos se a CDN falhasse;
   aqui a falha vira rejeição tratável e o fallback 2D assume. */
import { loadPixi } from './pixi-loader.js';
import * as Renderer2D from './renderer2d.js';
import { FX_SHEETS, fxFrameIndex, fxFrameRect } from './fx-sprites.js';
import { squashScale } from '../engine/juice.js';
import { ITEM_ART, lootPlateColor, lootOpenProgress } from './item-art.js';
let PIXI=null; // namespace do Pixi, preenchido em ensurePixi()

/* ============ FALLBACK CANVAS 2D ============
   Sem WebGL (ou ?render=2d, ou init lento/exceção), o renderer 2D
   original assume restaurando o canvas #game original.
   Detalhes: docs/decisoes.md. */
let fallbackActive=false, fallbackWaitStart=0;
let fallbackForced=false;
try{ fallbackForced=(typeof location!=='undefined' && location.search && location.search.indexOf('render=2d')!==-1); }catch(e){}
let origCv=null; // o canvas #game original (2d), guardado antes da troca
function activateFallback(){
  if(fallbackActive) return;
  fallbackActive=true;
  try{
    const stage=document.getElementById('stage');
    const cur=document.getElementById('game');
    const target=origCv||cur;
    if(target && stage){
      if(cur && cur!==target && cur.parentNode===stage) stage.replaceChild(target,cur);
      else if(target && !target.parentNode) stage.appendChild(target);
    }
    if(target){
      game.cv=target;
      try{ game.ctx=target.getContext('2d'); }catch(e){}
    }
    if(typeof resize==='function'){ try{ resize(); }catch(e){} }
    Object.assign(globalThis,Renderer2D);
    try{ Renderer2D.buildWorldCache(); }catch(e){ console.error('[fallback] buildWorldCache falhou',e); }
    console.warn('[fallback] Pixi indisponível — usando Canvas 2D');
  }catch(e){ console.error('[fallback] ativação falhou',e); }
}

/* ============ CACHE DO CENÁRIO ESTÁTICO (performance) ============
   Chão, detalhes de piso, decalques, grade, paredes e coberturas NÃO
   mudam durante a missão — redesenhá-los primitiva por primitiva a cada
   frame era o maior custo de render no celular. Agora são rasterizados
   UMA VEZ por missão (spawnMission -> buildWorldCache) num canvas fora
   de tela do tamanho do mundo; por frame, o draw() só recorta a
   viewport da câmera com drawImage. A "memória de cenário" (contornos
   fracos fora do cone, desenhados DEPOIS da escuridão) tem cache
   próprio, transparente e em meia resolução (são só retângulos). */
let worldCache=null, worldCacheCtx=null, memoryCache=null, memoryCacheCtx=null;
const MEMORY_SCALE=0.5;
function buildWorldCache(){
  const th=mapTheme();
  worldCache=document.createElement('canvas'); worldCache.width=game.WORLD.w; worldCache.height=game.WORLD.h;
  const g=worldCacheCtx=worldCache.getContext('2d');
  // chão — por tema de mapa: cor base, placas e detalhes próprios
  g.fillStyle=th.floor; g.fillRect(0,0,game.WORLD.w,game.WORLD.h);
  for(let tx=0; tx<game.WORLD.w; tx+=80) for(let ty=0; ty<game.WORLD.h; ty+=80){
    if(((tx/80)+(ty/80))%2===0){ g.fillStyle=th.floorAlt; g.fillRect(tx,ty,80,80); }
  }
  // VARIAÇÃO DO CHÃO PRÉ-ASSADA: manchas, rachaduras e poeira
  // desenhadas UMA VEZ aqui no cache do cenário — nunca por frame,
  // então o custo por frame continua sendo um único drawImage do
  // cache. O mapa para de parecer liso sem tocar no loop quente.
  // Contagens escalam com a área do mundo (~55 manchas em 2600x1900).
  const areaF=(game.WORLD.w*game.WORLD.h)/(2600*1900);
  for(let i=0;i<Math.round(55*areaF);i++){
    const sx=rand(30,game.WORLD.w-30), sy=rand(30,game.WORLD.h-30), sr=rand(18,70);
    g.fillStyle='rgba(0,0,0,'+rand(.03,.07).toFixed(3)+')';
    g.beginPath(); g.ellipse(sx,sy,sr,sr*rand(.4,.8),rand(0,TAU),0,TAU); g.fill();
  }
  for(let i=0;i<Math.round(22*areaF);i++){
    const sx=rand(30,game.WORLD.w-30), sy=rand(30,game.WORLD.h-30), sr=rand(20,60);
    g.fillStyle='rgba(255,255,255,'+rand(.015,.035).toFixed(3)+')';
    g.beginPath(); g.ellipse(sx,sy,sr,sr*rand(.4,.7),rand(0,TAU),0,TAU); g.fill();
  }
  g.strokeStyle='rgba(0,0,0,.10)'; g.lineWidth=1.5; g.beginPath();
  for(let i=0;i<Math.round(26*areaF);i++){
    let cx=rand(40,game.WORLD.w-40), cy=rand(40,game.WORLD.h-40), a=rand(0,TAU);
    g.moveTo(cx,cy);
    for(let s=0;s<3;s++){ const len=rand(8,20); a+=rand(-.9,.9); cx+=Math.cos(a)*len; cy+=Math.sin(a)*len; g.lineTo(cx,cy); }
  }
  g.stroke();
  g.fillStyle='rgba(0,0,0,.05)';
  for(let i=0;i<Math.round(120*areaF);i++){ g.fillRect(rand(20,game.WORLD.w-20),rand(20,game.WORLD.h-20),rand(1,2.4),rand(1,2.4)); }
  if(game.currentMapId==='rua'){
    g.fillStyle='rgba(255,200,60,.16)';
    for(let fx=400; fx<game.WORLD.w; fx+=800) for(let fy=30; fy<game.WORLD.h; fy+=90){ g.fillRect(fx-3,fy,6,44); }
    g.fillStyle='rgba(140,190,255,.02)';
    for(let bx=0; bx<game.WORLD.w; bx+=260) for(let by=0; by<game.WORLD.h; by+=260){ g.beginPath(); g.ellipse(bx+90,by+60,86,22,0,0,TAU); g.fill(); }
  } else if(game.currentMapId==='lab'){
    g.fillStyle='rgba(46,224,111,.05)'; g.fillRect(0,game.WORLD.h/2-3,game.WORLD.w,6);
  } else {
    g.fillStyle='rgba(255,176,32,.05)';
    for(let gy=320; gy<game.WORLD.h; gy+=520){ g.fillRect(0,gy,game.WORLD.w,5); }
    g.strokeStyle='rgba(255,176,32,.07)'; g.lineWidth=3; g.setLineDash([26,18]);
    g.beginPath(); g.moveTo(0,game.WORLD.h-180); g.lineTo(game.WORLD.w,game.WORLD.h-180); g.stroke(); g.setLineDash([]);
  }
  // Zonas de sombra: mancha escura legível no chão (game-dna)
  for(const z of game.shadowZones||[]){
    g.fillStyle='rgba(4,10,34,.82)'; g.fillRect(z.x,z.y,z.w,z.h);
    g.strokeStyle='rgba(125,215,245,.65)'; g.lineWidth=3; g.setLineDash([14,9]);
    g.strokeRect(z.x+2,z.y+2,z.w-4,z.h-4); g.setLineDash([]);
    g.font='28px sans-serif'; g.fillStyle='rgba(125,215,245,.8)';
    g.fillText('🌑',z.x+10,z.y+36); g.fillText('🌑',z.x+z.w-42,z.y+z.h-12);
  }
  for(const d of game.decals){
    g.fillStyle='rgba(0,0,0,'+(d.a*.35)+')';
    if(d.k===0){ g.beginPath(); g.arc(d.x,d.y,d.r,0,TAU); g.fill(); }
    else if(d.k===1){ g.fillRect(d.x-d.r,d.y-1,d.r*2,2); }
    else { g.beginPath(); g.arc(d.x,d.y,d.r,0,TAU); g.strokeStyle='rgba(255,255,255,.05)'; g.stroke(); }
  }
  g.strokeStyle=th.grid; g.lineWidth=1; g.beginPath();
  for(let x=0;x<=game.WORLD.w;x+=80){ g.moveTo(x,0); g.lineTo(x,game.WORLD.h); }
  for(let y=0;y<=game.WORLD.h;y+=80){ g.moveTo(0,y); g.lineTo(game.WORLD.w,y); }
  g.stroke();
  // paredes e caixas — sombra projetada, topo iluminado e relevo
  for(const s of game.walls){ g.fillStyle='rgba(0,0,0,.4)'; g.fillRect(s.x+5,s.y+7,s.w,s.h); }
  for(const c of game.crates){ g.fillStyle='rgba(0,0,0,.38)'; g.fillRect(c.x+4,c.y+6,c.w,c.h); }
  for(const s of game.walls){
    const horiz=s.w>=s.h;
    g.fillStyle=th.wall; g.fillRect(s.x,s.y,s.w,s.h);
    g.fillStyle=th.wallTop; if(horiz) g.fillRect(s.x,s.y,s.w,7); else g.fillRect(s.x,s.y,7,s.h);
    g.fillStyle=th.wallBot; if(horiz) g.fillRect(s.x,s.y+s.h-5,s.w,5); else g.fillRect(s.x+s.w-5,s.y,5,s.h);
    if(game.currentMapId==='lab' && (s.w>120||s.h>120)){ g.fillStyle='rgba(140,240,210,.20)'; if(horiz) g.fillRect(s.x+8,s.y+s.h/2-2,s.w-16,4); else g.fillRect(s.x+s.w/2-2,s.y+8,4,s.h-16); }
    if(game.currentMapId==='rua' && s.w>100 && s.h>60){ g.strokeStyle='rgba(180,210,255,.22)'; g.lineWidth=2; g.strokeRect(s.x+5,s.y+5,s.w-10,s.h-10); }
    g.strokeStyle='rgba(120,160,210,.16)'; g.lineWidth=1; g.strokeRect(s.x+.5,s.y+.5,s.w-1,s.h-1);
    g.fillStyle='rgba(255,255,255,.13)';
    const n=Math.floor((horiz?s.w:s.h)/64);
    for(let i=1;i<=n;i++){ const px=horiz?s.x+i*64:s.x+s.w/2, py=horiz?s.y+s.h/2:s.y+i*64; g.beginPath(); g.arc(px,py,1.6,0,TAU); g.fill(); }
  }
  for(const c of game.crates){
    if(game.currentMapId==='rua'){
      g.fillStyle=th.crate; g.fillRect(c.x,c.y,c.w,c.h); g.fillStyle='#222b1e'; g.fillRect(c.x,c.y,c.w,6);
      g.strokeStyle=th.crateLine; g.lineWidth=2; g.strokeRect(c.x+3,c.y+3,c.w-6,c.h-6);
      g.fillStyle='rgba(170,210,255,.35)'; const gw=Math.min(34,c.w*.28); g.fillRect(c.x+c.w*.22,c.y+5,gw,c.h-10); g.fillRect(c.x+c.w*.68,c.y+5,gw*.7,c.h-10);
      g.fillStyle='#151a12'; g.fillRect(c.x+4,c.y+3,12,6); g.fillRect(c.x+c.w-16,c.y+3,12,6); g.fillRect(c.x+4,c.y+c.h-9,12,6); g.fillRect(c.x+c.w-16,c.y+c.h-9,12,6);
      g.fillStyle='rgba(255,220,120,.5)'; g.fillRect(c.x+c.w-5,c.y+6,3,6); g.fillRect(c.x+c.w-5,c.y+c.h-12,3,6);
    } else if(game.currentMapId==='lab'){
      g.fillStyle=th.crate; g.fillRect(c.x,c.y,c.w,c.h); g.fillStyle='#dcefe8'; g.fillRect(c.x+3,c.y+3,c.w-6,7);
      g.strokeStyle=th.crateLine; g.lineWidth=2; g.strokeRect(c.x+3,c.y+3,c.w-6,c.h-6);
      g.fillStyle='rgba(46,224,111,.55)'; g.beginPath(); g.arc(c.x+c.w*.3,c.y+c.h*.58,3.4,0,TAU); g.fill();
      g.fillStyle='rgba(34,211,238,.55)'; g.beginPath(); g.arc(c.x+c.w*.55,c.y+c.h*.5,2.8,0,TAU); g.fill();
      g.fillStyle='rgba(255,176,32,.6)'; g.fillRect(c.x+c.w*.72,c.y+c.h*.42,5,9);
    } else {
      g.fillStyle=th.crate; g.fillRect(c.x,c.y,c.w,c.h); g.fillStyle='#7d5f28'; g.fillRect(c.x,c.y,c.w,6);
      g.strokeStyle=th.crateLine; g.lineWidth=2; g.strokeRect(c.x+3,c.y+3,c.w-6,c.h-6);
      g.strokeStyle='rgba(0,0,0,.30)'; g.lineWidth=2; g.beginPath(); for(let rx=c.x+12; rx<c.x+c.w-6; rx+=14){ g.moveTo(rx,c.y+4); g.lineTo(rx,c.y+c.h-4); } g.stroke();
      g.fillStyle='rgba(0,0,0,.28)'; g.fillRect(c.x+3,c.y+c.h-7,c.w-6,4);
    }
  }
  // memória de cenário: só os contornos (preenchimento fantasma + traço)
  memoryCache=document.createElement('canvas'); memoryCache.width=Math.ceil(game.WORLD.w*MEMORY_SCALE); memoryCache.height=Math.ceil(game.WORLD.h*MEMORY_SCALE);
  const m=memoryCacheCtx=memoryCache.getContext('2d'); m.scale(MEMORY_SCALE,MEMORY_SCALE);
  m.fillStyle='rgba(120,165,215,.07)'; m.strokeStyle='rgba(165,200,235,.48)'; m.lineWidth=2;
  m.beginPath(); for(const s of game.walls) m.rect(s.x,s.y,s.w,s.h); m.fill(); m.stroke();
  m.fillStyle='rgba(255,190,80,.06)'; m.strokeStyle='rgba(255,205,105,.55)';
  m.beginPath(); for(const c of game.crates) m.rect(c.x,c.y,c.w,c.h); m.fill(); m.stroke();
  syncWorldTextures();
}
/* Texturas Pixi dos caches 2d: reconstruídas quando o cache é refeito
   (spawnMission / abertura da sala trancada). Se o Pixi ainda não
   inicializou (init é async), marca sujo e a textura nasce em
   createScene(). */
let worldTex=null, memTex=null, worldTexDirty=false;
function syncWorldTextures(){
  if(!appReady){ worldTexDirty=true; return; }
  if(worldCache){
    const nt=PIXI.Texture.from(worldCache);
    if(worldTex && worldTex!==nt) worldTex.destroy(true);
    worldTex=nt; if(worldSpr) worldSpr.texture=nt;
  }
  if(memoryCache){
    const nt=PIXI.Texture.from(memoryCache);
    if(memTex && memTex!==nt) memTex.destroy(true);
    memTex=nt; if(memSpr) memSpr.texture=nt;
  }
  worldTexDirty=false;
}
/* ADAPTADOR (compat): no Canvas 2D isto recortava a viewport do cache;
   no Pixi o recorte é o posicionamento do Sprite do cenário (draw()).
   A chamada só garante a textura atual — a API e a assinatura ficam. */
function blitWorldCache(cache,scale){
  if(cache===worldCache || cache===memoryCache) syncWorldTextures();
}

/* Frustum culling simples: fora da viewport (+80px de margem) a entidade
   nem entra no canvas — evita chamadas de desenho fora da tela. */
function inView(x,y,m){ const mm=(typeof m==='number')?m:80; return x>=game.cam.x-mm && x<=game.cam.x+game.W+mm && y>=game.cam.y-mm && y<=game.cam.y+game.H+mm; }

/* ============ SETUP PIXI ============
   Sem ticker do Pixi e sem canvas próprio: o Application usa o canvas
   #game (trocado por um elemento novo com o mesmo id — ver o comentário
   no topo do arquivo) e o loop.js continua dono do frame; draw() chama
   app.renderer.render(app.stage) manualmente. O init é async: até ele
   completar, draw() retorna sem desenhar (o menu cobre a tela nesse
   meio-tempo; a missão só começa depois). */
let app=null, appReady=false, appInitStarted=false, appInitFailed=false;
let gameCv=null; // o elemento #game de verdade (WebGL), após a troca
function ensurePixi(){
  if(appInitStarted) return;
  appInitStarted=true;
  /* O Pixi vem do arquivo local (assets/vendor/pixi.min.mjs): se o
     carregamento falhar, a rejeição cai no fallback 2D em vez de
     derrubar o grafo de módulos — o jogo abre mesmo offline. */
  loadPixi().then(ns=>{
    PIXI=ns;
    try{
    const oldCv=document.getElementById('game');
    origCv=oldCv;
    const fresh=document.createElement('canvas');
    fresh.id='game';
    if(oldCv && oldCv.parentNode) oldCv.parentNode.replaceChild(fresh,oldCv);
    else document.getElementById('stage').appendChild(fresh);
    gameCv=fresh;
    game.cv=fresh; // quem lê o global passa a ver o canvas WebGL
    fresh.addEventListener('contextmenu',e=>e.preventDefault());
    app=new PIXI.Application();
    app.init({canvas:fresh, width:game.W, height:game.H, resolution:game.DPR, autoDensity:true,
      backgroundAlpha:0, antialias:true, powerPreference:'high-performance', preference:'webgl'})
    .then(()=>{ try{ createScene(); appReady=true; if(worldTexDirty) syncWorldTextures(); }catch(err){ appInitFailed=true; console.error('[pixi] createScene falhou',err); } })
    .catch(err=>{ appInitFailed=true; console.error('[pixi] init falhou',err); });
    }catch(err){ appInitFailed=true; console.error('[pixi] init falhou',err); }
  }).catch(err=>{ appInitFailed=true; console.error('[pixi] carregamento falhou',err); });
}
/* Sincroniza o tamanho do renderer com W/H/DPR globais (dados.js já
   ajusta o canvas 2d antigo; o Pixi chega aos mesmos valores — sem
   briga, só o mesmo tamanho escrito duas vezes). A RenderTexture de
   escuridão é recriada quando W/H muda. */
let lastW=0, lastH=0, lastDPR=0;
function syncSize(){
  if(!appReady) return;
  if(lastW!==game.W || lastH!==game.H || lastDPR!==game.DPR){
    if(lastDPR!==game.DPR){ try{ app.renderer.resolution=game.DPR; }catch(e){} }
    app.renderer.resize(game.W,game.H,game.DPR);
    lastW=game.W; lastH=game.H; lastDPR=game.DPR;
  }
  if(!darkRT || darkRT.width!==game.W || darkRT.height!==game.H){
    if(darkRT) darkRT.destroy(true);
    darkRT=PIXI.RenderTexture.create({width:game.W,height:game.H,resolution:1});
    darkSpr.texture=darkRT; darkSpr.width=game.W; darkSpr.height=game.H;
  }
}

/* ============ HELPERS ============ */
function hexToNum(hex){
  if(typeof hex!=='string') return 0xffffff;
  const h=hex.trim();
  if(h[0]==='#'){
    if(h.length===4){ const r=parseInt(h[1]+h[1],16), g=parseInt(h[2]+h[2],16), b=parseInt(h[3]+h[3],16); return (r<<16)|(g<<8)|b; }
    const n=parseInt(h.slice(1,7),16); return isNaN(n)?0xffffff:n;
  }
  const m=h.match(/rgba?\(([^)]+)\)/);
  if(m){ const p=m[1].split(','); return ((+p[0]|0)<<16)|((+p[1]|0)<<8)|(+p[2]|0); }
  return 0xffffff;
}
function colorAlpha(c){
  if(typeof c!=='string') return 1;
  const m=c.match(/rgba?\(([^)]+)\)/);
  if(m){ const p=m[1].split(','); return p.length>3?parseFloat(p[3]):1; }
  return 1;
}
function bakeCanvas(w,h,fn){
  const c=document.createElement('canvas'); c.width=w; c.height=h;
  const g=c.getContext('2d'); g.translate(w/2,h/2); fn(g); return c;
}
/* Caminho arredondado num contexto 2d qualquer (o roundRect público
   continua desenhando no ctx global, como antes). */
function rrPath(g,x,y,w,h,r){ g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r); g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath(); }
function roundRect(x,y,w,h,r){ rrPath(game.ctx,x,y,w,h,r); }
function mkText(str,size,weight,fill,family){
  const t=new PIXI.Text({text:str||'', style:{fontFamily:family||'"Chakra Petch", Inter, sans-serif', fontSize:size, fontWeight:String(weight||'700'), fill:fill||'#ffffff', align:'center'}});
  t.anchor.set(.5); return t;
}
function setText(t,str,visible){
  if(t.text!==str) t.text=str;
  t.visible=visible!==false;
}
/* Pool genérico por índice: cria na primeira vez, reutiliza depois;
   quem usa esconde o excedente no fim do frame. */
function poolGet(pool,i,factory){ let it=pool[i]; if(!it){ it=factory(); pool.push(it); } return it; }
function poolHideFrom(pool,i,prop){ for(let j=i;j<pool.length;j++){ const it=pool[j]; const o=prop?it[prop]:it; if(o) o.visible=false; } }

/* Textura de blob radial suave (branco, alpha 1 no centro → 0 na
   borda, com os mesmos stops do `cut` original): serve para os cortes
   de luz da escuridão (blend ERASE), para o brilho do visor e para as
   nuvens de vapor. Uma só textura, reutilizada em tudo. */
const SOFT_SIZE=128;
let softTex=null;
function getSoftTex(){
  if(softTex) return softTex;
  const c=document.createElement('canvas'); c.width=SOFT_SIZE; c.height=SOFT_SIZE;
  const g=c.getContext('2d'), cx=SOFT_SIZE/2;
  const grd=g.createRadialGradient(cx,cx,2,cx,cx,cx);
  grd.addColorStop(0,'rgba(255,255,255,1)');
  grd.addColorStop(.65,'rgba(255,255,255,.75)');
  grd.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=grd; g.fillRect(0,0,SOFT_SIZE,SOFT_SIZE);
  softTex=PIXI.Texture.from(c);
  return softTex;
}

/* ============ TEXTURAS DE CONE (reaproveita coneSprite) ============ */
const coneTexCache=new WeakMap();
function coneTexture(spr){
  let t=coneTexCache.get(spr);
  if(!t){ t=PIXI.Texture.from(spr); coneTexCache.set(spr,t); }
  return t;
}

/* ============ TEXTURAS DE ARMA (reaproveita paintWeapon) ============
   Cada arma é assada UMA VEZ num mini-canvas (escala 2x, para o sprite
   ficar nítido) e vira Sprite — em vez de paintWeapon por frame.
   A origem (0,0) do desenho fica no centro do canvas (anchor .5); o
   sprite usa scale = s/2, onde s é a escala que o Canvas 2D usava. */
const weaponTexCache={};
function weaponTexture(key,pal){
  const palId=pal?(pal.id||pal.steel||'skin'):'factory';
  const ck=key+'|'+palId;
  let tex=weaponTexCache[ck];
  if(tex) return tex;
  const c=bakeCanvas(160,96,(g)=>{ paintWeapon(g,key,2,pal||undefined); });
  tex=PIXI.Texture.from(c);
  weaponTexCache[ck]=tex;
  return tex;
}

/* ============ PINTURA DE BOT (bake 2d → textura) ============
   As mesmas primitivas do drawAgent original, partidas em duas
   camadas: corpo (mochila, ombros, torso, contorno por tipo, faixa)
   e cabeça (pele, capacete, visor) — a cabeça fica POR CIMA da arma,
   como no original, então são dois Sprites. Botas, braços, mãos e
   flash continuam vivos por cima, em Graphics/Sprite separados. */
const BOT_SKINS=[['#7c2d3e','#5b1f2c','#1f2937'],['#5b3a1e','#42300f','#23272f'],['#374151','#262c36','#111827']];
/* Cor/silhueta/marcador por ARQUÉTIPO (Frente 2): pesado vermelho
   quadrado, rusher âmbar divisas, atirador ciano triângulo, padrão
   rosa losango, granadeiro laranja círculo+canistros, suporte índigo
   cruz+antena (verde-lima no daltonismo). Forma além de cor: a
   leitura não depende só da paleta. Mesmo desenho no renderer2d. */
const KIND_OUTLINE={padrao:'#ff8a96',rusher:'#ffb020',atirador:'#22d3ee',pesado:'#ff3b4e',granadeiro:'#ff7a45',suporte:'#818cf8'};
const KIND_OUTLINE_CB={padrao:'#e879f9',rusher:'#fbbf24',atirador:'#38bdf8',pesado:'#ff3b4e',granadeiro:'#fb923c',suporte:'#a3e635'};
function botKindOf(b){
  if(b.archetype && KIND_OUTLINE[b.archetype]) return b.archetype;
  return b.weapon==='dmr' ? 'atirador' : b.weapon==='shotgun' ? 'rusher' : 'padrao';
}
function botVrOf(b,kind){ return b.r * (kind==='pesado'?1.12 : kind==='rusher'?.95 : kind==='atirador'?.94 : kind==='granadeiro'?1.02 : 1); }
function paintBotBody(g,bkind,skin,vr,dead){
  g.lineJoin='round'; g.lineCap='round';
  g.fillStyle=dead?'#2b313c':skin[1]; rrPath(g,-15,-8,8,16,3); g.fill();
  g.fillStyle=dead?'#4b5563':skin[0]; g.beginPath(); g.arc(0,-10.5,6.4,0,TAU); g.fill(); g.beginPath(); g.arc(0,10.5,6.4,0,TAU); g.fill();
  if(bkind==='pesado'){ g.fillRect(-vr*.62,-vr*1.02,vr*1.3,vr*2.04); }
  else if(bkind==='atirador'){ g.beginPath(); g.ellipse(1,0,vr*1.12,vr*.72,0,0,TAU); g.fill(); }
  g.beginPath(); g.arc(0,0,vr,0,TAU); g.fill();
  g.fillStyle=dead?'#374151':skin[1];
  if(bkind==='atirador'){ g.beginPath(); g.ellipse(0,0,Math.max(3,vr*1.02),Math.max(3,vr*.6),0,0,TAU); g.fill(); }
  else { g.beginPath(); g.arc(-1,0,Math.max(3,vr-4.5),0,TAU); g.fill(); }
  if(!dead){ g.strokeStyle=game.settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind]; g.lineWidth=3; g.beginPath(); g.arc(0,0,vr,0,TAU); g.stroke(); }
  g.strokeStyle='rgba(255,255,255,.14)'; g.lineWidth=1.2; g.beginPath(); g.arc(-1,0,Math.max(2,vr-8),0,TAU); g.stroke();
  if(!dead && bkind==='rusher'){ g.strokeStyle='rgba(255,220,120,1)'; g.lineWidth=2.8; g.beginPath(); g.moveTo(-vr*.5,-vr*.45); g.lineTo(vr*.35,vr*.45); g.moveTo(-vr*.15,-vr*.6); g.lineTo(vr*.7,vr*.3); g.stroke(); }
  if(!dead && bkind==='pesado'){ g.strokeStyle='rgba(255,255,255,.65)'; g.lineWidth=2.2; g.strokeRect(-vr*.45,-vr*.8,vr*.9,vr*1.6); }
  if(!dead && bkind==='granadeiro'){ // dois canistros redondos nas costas
    g.fillStyle='#3a2415'; g.beginPath(); g.arc(-vr*.82,-vr*.48,4.6,0,TAU); g.fill(); g.beginPath(); g.arc(-vr*.82,vr*.48,4.6,0,TAU); g.fill();
    g.strokeStyle='rgba(255,122,69,.95)'; g.lineWidth=1.8; g.beginPath(); g.arc(-vr*.82,-vr*.48,4.6,0,TAU); g.stroke(); g.beginPath(); g.arc(-vr*.82,vr*.48,4.6,0,TAU); g.stroke();
  }
  if(!dead && bkind==='suporte'){ // antena de rádio + cruz no torso
    g.strokeStyle='rgba(129,140,248,.95)'; g.lineWidth=2; g.beginPath(); g.moveTo(-vr*.4,-vr*.55); g.lineTo(-vr*1.05,-vr*1.15); g.stroke();
    g.fillStyle='#a5b4fc'; g.beginPath(); g.arc(-vr*1.05,-vr*1.15,2.6,0,TAU); g.fill();
    g.strokeStyle='rgba(255,255,255,.8)'; g.lineWidth=2.4; g.beginPath(); g.moveTo(-2,-6); g.lineTo(-2,6); g.moveTo(-8,0); g.lineTo(4,0); g.stroke();
  }
  if(!dead){ g.fillStyle='rgba(255,59,78,.85)'; g.fillRect(3,-8.5,3.4,5); }
}
function paintBotHead(g,skin,dead){
  g.fillStyle='#e8b58c'; g.beginPath(); g.arc(3,0,7.6,0,TAU); g.fill();
  g.fillStyle=dead?'#111':skin[2]; g.beginPath(); g.arc(2.4,0,7,Math.PI*.55,Math.PI*1.95); g.lineTo(2.4,0); g.closePath(); g.fill();
  g.fillStyle=dead?'#222':'#ff3b4e'; g.beginPath(); g.arc(6.8,0,3.1,0,TAU); g.fill();
}
const botBodyTexCache={}, botHeadTexCache={};
function botBodyTexture(bkind,variant,vr,dead){
  const key=bkind+'|'+variant+'|'+Math.round(vr)+'|'+(dead?'d':'a')+'|'+(game.settings.colorblind?'cb':'n');
  let tex=botBodyTexCache[key];
  if(tex) return tex;
  const skin=BOT_SKINS[variant%BOT_SKINS.length];
  const c=bakeCanvas(170,170,(g)=>paintBotBody(g,bkind,skin,vr,dead));
  tex=PIXI.Texture.from(c); botBodyTexCache[key]=tex; return tex;
}
function botHeadTexture(variant,dead){
  const key=variant+'|'+(dead?'d':'a');
  let tex=botHeadTexCache[key];
  if(tex) return tex;
  const skin=BOT_SKINS[variant%BOT_SKINS.length];
  const c=bakeCanvas(48,48,(g)=>paintBotHead(g,skin,dead));
  tex=PIXI.Texture.from(c); botHeadTexCache[key]=tex; return tex;
}
/* Boss: corpo assado por cor do boss; cabeça é a mesma para todos. */
function paintBossBody(g,bc){
  g.lineJoin='round'; g.lineCap='round';
  g.fillStyle='#14100c'; g.beginPath(); g.ellipse(-4,-11,6,4,0,0,TAU); g.fill(); g.beginPath(); g.ellipse(-4,11,6,4,0,0,TAU); g.fill();
  g.fillStyle=bc; g.beginPath(); g.arc(0,0,23,0,TAU); g.fill();
  g.fillStyle='#111827'; g.beginPath(); g.arc(-2,0,17,0,TAU); g.fill();
  g.strokeStyle=bc; g.lineWidth=2; g.beginPath(); g.arc(-2,0,12,0,TAU); g.stroke();
  g.strokeStyle=bc; g.lineWidth=6; g.lineCap='round'; g.beginPath(); g.moveTo(5,-13); g.lineTo(17,-4); g.stroke(); g.beginPath(); g.moveTo(5,13); g.lineTo(19,4); g.stroke();
}
function paintBossHead(g){
  g.fillStyle='#e8b58c'; g.beginPath(); g.arc(4,0,9,0,TAU); g.fill();
  g.fillStyle='#0b0f16'; g.beginPath(); g.arc(3,0,8.4,Math.PI*.55,Math.PI*1.95); g.lineTo(3,0); g.closePath(); g.fill();
  g.fillStyle='#ff3b4e'; g.beginPath(); g.arc(8,0,4,0,TAU); g.fill();
}
const bossBodyTexCache={};
let bossHeadTex=null;
function bossBodyTexture(bc){
  let tex=bossBodyTexCache[bc];
  if(tex) return tex;
  const c=bakeCanvas(200,200,(g)=>paintBossBody(g,bc));
  tex=PIXI.Texture.from(c); bossBodyTexCache[bc]=tex; return tex;
}
function getBossHeadTexture(){
  if(!bossHeadTex){ const c=bakeCanvas(56,56,(g)=>paintBossHead(g)); bossHeadTex=PIXI.Texture.from(c); }
  return bossHeadTex;
}

/* ============ CENA PIXI ============
   Ordem no stage (de baixo para cima): mundo → escuridão (Sprite da
   RenderTexture) → memória de cenário → efeitos de tela (tint do cone,
   brilho do visor, laser). Dentro do mundo: cenário, ripples, loot,
   props, extração, pickups, terminal, coleta, refém, porta, bots,
   jogador, alvo, granadas, balas, tracers, radiusFx, partículas,
   floaters, vapor. */
let worldLayer=null, memLayer=null, screenFx=null;
let worldSpr=null, memSpr=null, worldBgG=null;
let darkSpr=null, darkRT=null, darkScene=null, darkBgG=null;
let ripplesG=null, lootLayer=null, propsLayer=null, extractC=null, pickupsLayer=null;
let defendC=null, collectLayer=null, hostageC=null, lockedC=null, gatesG=null, botsLayer=null, turretG=null;
let playerC=null, targetG=null, grenadeG=null, bulletG=null, tracerG=null;
let radiusG=null, partG=null, floaterLayer=null, steamLayer=null, reticleG=null, fxLayer=null;
let laserG=null, tintSpr=null, visorGlowSpr=null, visorDotSpr=null;
const darkErasePool=[], darkConePool=[], darkMaskPool=[];
let tintMaskG=null;
const _visPtsPool=[]; for(let i=0;i<48;i++) _visPtsPool.push([]);
const _playerConePts=[]; // dedicado: o tint reutiliza no mesmo frame
const lootPool=[], propsPool=[], pickupsPool=[], collectPool=[], floaterPool=[], steamPool=[], fxPool=[];
const afterPool=[];
const botPool=new Map(), botPoolList=[];

function createScene(){
  const stage=app.stage;
  worldLayer=new PIXI.Container(); stage.addChild(worldLayer);
  worldBgG=new PIXI.Graphics(); worldLayer.addChild(worldBgG);
  worldSpr=new PIXI.Sprite(PIXI.Texture.EMPTY); worldSpr.visible=false; worldLayer.addChild(worldSpr);
  ripplesG=new PIXI.Graphics(); worldLayer.addChild(ripplesG);
  lootLayer=new PIXI.Container(); worldLayer.addChild(lootLayer);
  propsLayer=new PIXI.Container(); worldLayer.addChild(propsLayer);
  extractC=makeExtractContainer(); worldLayer.addChild(extractC.c);
  pickupsLayer=new PIXI.Container(); worldLayer.addChild(pickupsLayer);
  defendC=makeDefendContainer(); worldLayer.addChild(defendC.c);
  collectLayer=new PIXI.Container(); worldLayer.addChild(collectLayer);
  hostageC=makeHostageContainer(); worldLayer.addChild(hostageC.c);
  lockedC=makeLockedContainer(); worldLayer.addChild(lockedC.c);
  gatesG=new PIXI.Graphics(); worldLayer.addChild(gatesG); // portões de área (1 Graphics reutilizado)
  botsLayer=new PIXI.Container(); worldLayer.addChild(botsLayer);
  turretG=new PIXI.Graphics(); worldLayer.addChild(turretG); // Torreta do Engenheiro: 1 Graphics reutilizado
  // rastro da Flecha: fica ENTRE os bots e o jogador (atrás do corpo)
  for(let i=0;i<6;i++){ const c=new PIXI.Container(); const glow=new PIXI.Graphics(); const spr=new PIXI.Sprite(PIXI.Texture.EMPTY); spr.anchor.set(.5); c.addChild(glow); c.addChild(spr); c.visible=false; worldLayer.addChild(c); afterPool.push({c:c,glow:glow,spr:spr}); }
  playerC=makePlayerContainer(); worldLayer.addChild(playerC.c);
  targetG=new PIXI.Graphics(); worldLayer.addChild(targetG);
  grenadeG=new PIXI.Graphics(); worldLayer.addChild(grenadeG);
  bulletG=new PIXI.Graphics(); worldLayer.addChild(bulletG);
  tracerG=new PIXI.Graphics(); worldLayer.addChild(tracerG);
  radiusG=new PIXI.Graphics(); worldLayer.addChild(radiusG);
  partG=new PIXI.Graphics(); worldLayer.addChild(partG);
  fxLayer=new PIXI.Container(); worldLayer.addChild(fxLayer); // efeitos pixel animados
  floaterLayer=new PIXI.Container(); worldLayer.addChild(floaterLayer);
  steamLayer=new PIXI.Container(); worldLayer.addChild(steamLayer);
  reticleG=new PIXI.Graphics(); worldLayer.addChild(reticleG);

  darkRT=PIXI.RenderTexture.create({width:game.W,height:game.H,resolution:1});
  darkSpr=new PIXI.Sprite(darkRT); darkSpr.width=game.W; darkSpr.height=game.H; stage.addChild(darkSpr);
  darkScene=new PIXI.Container();
  darkBgG=new PIXI.Graphics(); darkScene.addChild(darkBgG);
  const soft=getSoftTex();
  for(let i=0;i<96;i++){ const s=new PIXI.Sprite(soft); s.anchor.set(.5); s.blendMode='erase'; s.visible=false; darkScene.addChild(s); darkErasePool.push(s); }
  for(let i=0;i<32;i++){ const s=new PIXI.Sprite(PIXI.Texture.EMPTY); s.anchor.set(.5); s.blendMode='erase'; s.visible=false; darkScene.addChild(s); darkConePool.push(s); }
  // Máscaras de oclusão: recortam cada cone/brilho pelo polígono de
  // visibilidade (a luz para na parede/caixote, sombra atrás).
  for(let i=0;i<48;i++){ const g=new PIXI.Graphics(); g.visible=false; darkScene.addChild(g); darkMaskPool.push(g); }

  memLayer=new PIXI.Container(); stage.addChild(memLayer);
  memSpr=new PIXI.Sprite(PIXI.Texture.EMPTY); memSpr.visible=false; memSpr.scale.set(1/MEMORY_SCALE); memLayer.addChild(memSpr);

  screenFx=new PIXI.Container(); stage.addChild(screenFx);
  tintSpr=new PIXI.Sprite(PIXI.Texture.EMPTY); tintSpr.anchor.set(.5); tintSpr.blendMode='overlay'; tintSpr.visible=false; screenFx.addChild(tintSpr);
  tintMaskG=new PIXI.Graphics(); tintMaskG.visible=false; screenFx.addChild(tintMaskG);
  visorGlowSpr=new PIXI.Sprite(soft); visorGlowSpr.anchor.set(.5); visorGlowSpr.blendMode='add'; visorGlowSpr.visible=false; screenFx.addChild(visorGlowSpr);
  visorDotSpr=new PIXI.Sprite(soft); visorDotSpr.anchor.set(.5); visorDotSpr.blendMode='add'; visorDotSpr.visible=false; screenFx.addChild(visorDotSpr);
  laserG=new PIXI.Graphics(); screenFx.addChild(laserG);

  if(worldTex) worldSpr.texture=worldTex;
  if(memTex) memSpr.texture=memTex;
}

function makeExtractContainer(){
  const c=new PIXI.Container();
  const g=new PIXI.Graphics(); c.addChild(g);
  const t1=mkText('⬆',26,'700','#2ee06f','Inter'); t1.position.set(0,9); c.addChild(t1);
  const t2=mkText('EXTRAÇÃO',12,'700','#2ee06f'); t2.position.set(0,0); c.addChild(t2);
  c.visible=false; return {c:c,g:g,t1:t1,t2:t2};
}
function makeDefendContainer(){
  const c=new PIXI.Container();
  const g=new PIXI.Graphics(); c.addChild(g);
  const hpG=new PIXI.Graphics(); c.addChild(hpG);
  const t1=mkText('⌖',17,'700','#22d3ee','Inter'); t1.position.set(0,6); c.addChild(t1);
  const t2=mkText('TERMINAL',10.5,'700','#e8eef6'); c.addChild(t2);
  const timer=mkText('',12,'700','#e8eef6'); c.addChild(timer);
  c.visible=false; return {c:c,g:g,hpG:hpG,t1:t1,t2:t2,timer:timer};
}
function makeHostageContainer(){
  const c=new PIXI.Container();
  const rotC=new PIXI.Container(); c.addChild(rotC);
  const g=new PIXI.Graphics(); rotC.addChild(g);
  const label=mkText('🧑 REFÉM',11,'900','#ffb020'); c.addChild(label);
  c.visible=false; return {c:c,rotC:rotC,g:g,label:label};
}
function makeLockedContainer(){
  const c=new PIXI.Container();
  const g=new PIXI.Graphics(); c.addChild(g);
  const t=mkText('🔒',13,'900','#ffb020','Inter'); c.addChild(t);
  c.visible=false; return {c:c,g:g,t:t};
}
function makeLootItem(){
  const c=new PIXI.Container();
  const g=new PIXI.Graphics(); c.addChild(g);
  const t1=mkText('LOOT',8,'700','#ffe9a8'); t1.position.set(0,26); c.addChild(t1);
  const t2=mkText('',8,'700','#9aa3ad'); t2.position.set(0,26); c.addChild(t2);
  c.visible=false; lootLayer.addChild(c);
  return {c:c,g:g,t1:t1,t2:t2};
}
function makePropItem(){
  const c=new PIXI.Container();
  const g=new PIXI.Graphics(); c.addChild(g);
  const t1=mkText('⚡',15,'900','#ffd27a','Inter'); t1.position.set(0,2); c.addChild(t1);
  const t2=mkText('DISJUNTOR',7.5,'700','#ffd27a'); t2.position.set(0,26); c.addChild(t2);
  c.visible=false; propsLayer.addChild(c);
  return {c:c,g:g,t1:t1,t2:t2};
}
function makePickupItem(){
  const c=new PIXI.Container();
  const g=new PIXI.Graphics(); c.addChild(g);
  const wSpr=new PIXI.Sprite(PIXI.Texture.EMPTY); wSpr.anchor.set(.5); wSpr.visible=false; c.addChild(wSpr);
  const tName=mkText('',8.5,'700','#ffb020'); tName.position.set(0,12); c.addChild(tName);
  const tRar=mkText('',8,'700','#ffb020'); tRar.position.set(0,-20); c.addChild(tRar);
  const tAtt=mkText('',8,'700','#7dd7f5'); tAtt.position.set(0,23); c.addChild(tAtt);
  c.visible=false; pickupsLayer.addChild(c);
  return {c:c,g:g,wSpr:wSpr,tName:tName,tRar:tRar,tAtt:tAtt};
}
function makeCollectItem(){
  const c=new PIXI.Container();
  const g=new PIXI.Graphics(); c.addChild(g);
  c.visible=false; collectLayer.addChild(c);
  return {c:c,g:g};
}
function makeFloater(){
  const t=mkText('',13,'700','#ffffff','Inter'); t.visible=false; floaterLayer.addChild(t); return t;
}
function makeSteamItem(){
  const soft=getSoftTex();
  const c=new PIXI.Container();
  const main=new PIXI.Sprite(soft); main.anchor.set(.5); c.addChild(main);
  const h1=new PIXI.Sprite(soft); h1.anchor.set(.5); h1.position.set(-22,-10); c.addChild(h1);
  const h2=new PIXI.Sprite(soft); h2.anchor.set(.5); h2.position.set(24,8); c.addChild(h2);
  c.visible=false; steamLayer.addChild(c);
  return {c:c,main:main,h1:h1,h2:h2};
}
function makePlayerContainer(){
  const c=new PIXI.Container();
  const shadowG=new PIXI.Graphics(); c.addChild(shadowG);
  const adrenG=new PIXI.Graphics(); c.addChild(adrenG);
  const protG=new PIXI.Graphics(); c.addChild(protG);
  const rotC=new PIXI.Container(); c.addChild(rotC);
  const bootsG=new PIXI.Graphics(); rotC.addChild(bootsG);
  const bodySpr=new PIXI.Sprite(PIXI.Texture.EMPTY); bodySpr.anchor.set(.5); rotC.addChild(bodySpr);
  const armorG=new PIXI.Graphics(); rotC.addChild(armorG);
  const shieldG=new PIXI.Graphics(); rotC.addChild(shieldG);
  const armsG=new PIXI.Graphics(); rotC.addChild(armsG);
  const wSpr=new PIXI.Sprite(PIXI.Texture.EMPTY); wSpr.anchor.set(.5); rotC.addChild(wSpr);
  const handsG=new PIXI.Graphics(); rotC.addChild(handsG);
  const reloadTxt=mkText('RECARREGANDO',11,'700','#ffb020','Inter'); reloadTxt.position.set(0,-26); c.addChild(reloadTxt);
  const reloadArcG=new PIXI.Graphics(); c.addChild(reloadArcG);
  c.visible=false;
  return {c:c,rotC:rotC,shadowG:shadowG,adrenG:adrenG,protG:protG,bootsG:bootsG,bodySpr:bodySpr,armorG:armorG,shieldG:shieldG,armsG:armsG,wSpr:wSpr,handsG:handsG,reloadTxt:reloadTxt,reloadArcG:reloadArcG};
}
function makeBotContainer(){
  const c=new PIXI.Container();
  const shadowG=new PIXI.Graphics(); c.addChild(shadowG);
  const bloodG=new PIXI.Graphics(); c.addChild(bloodG);
  const rotC=new PIXI.Container(); c.addChild(rotC);
  const bootsG=new PIXI.Graphics(); rotC.addChild(bootsG);
  const bodySpr=new PIXI.Sprite(PIXI.Texture.EMPTY); bodySpr.anchor.set(.5); rotC.addChild(bodySpr);
  const armsG=new PIXI.Graphics(); rotC.addChild(armsG);
  const wSpr=new PIXI.Sprite(PIXI.Texture.EMPTY); wSpr.anchor.set(.5); rotC.addChild(wSpr);
  const handsG=new PIXI.Graphics(); rotC.addChild(handsG);
  const headSpr=new PIXI.Sprite(PIXI.Texture.EMPTY); headSpr.anchor.set(.5); rotC.addChild(headSpr);
  const flashG=new PIXI.Graphics(); rotC.addChild(flashG);
  const stunG=new PIXI.Graphics(); c.addChild(stunG);
  const shieldG=new PIXI.Graphics(); c.addChild(shieldG);
  const hpG=new PIXI.Graphics(); c.addChild(hpG);
  const markerG=new PIXI.Graphics(); c.addChild(markerG);
  const stateTxt=mkText('',15,'900','#ff3b4e','Inter'); stateTxt.position.set(0,-52); c.addChild(stateTxt);
  const keyTxt=mkText('🔑',15,'900','#ffd27a','Inter'); keyTxt.position.set(0,-64); c.addChild(keyTxt);
  const reloadTxt=mkText('↻',12,'900','#ffd27a','Inter'); c.addChild(reloadTxt);
  const nameTxt=mkText('',13,'900','#ff3b4e'); nameTxt.position.set(0,-42); c.addChild(nameTxt);
  const stunTxt=mkText('⚡ ATORDOADO',16,'900','#22d3ee','Inter'); stunTxt.position.set(0,-56); c.addChild(stunTxt);
  const bossHpG=new PIXI.Graphics(); c.addChild(bossHpG);
  c.visible=false; botsLayer.addChild(c);
  return {c:c,rotC:rotC,shadowG:shadowG,bloodG:bloodG,bootsG:bootsG,bodySpr:bodySpr,armsG:armsG,wSpr:wSpr,handsG:handsG,headSpr:headSpr,flashG:flashG,stunG:stunG,shieldG:shieldG,hpG:hpG,markerG:markerG,stateTxt:stateTxt,keyTxt:keyTxt,reloadTxt:reloadTxt,nameTxt:nameTxt,stunTxt:stunTxt,bossHpG:bossHpG,bodyKey:null,used:false};
}

/* ============ RENDER ============ */
function draw(){
  if(fallbackActive){
    // canvas 2d: re-sincroniza o tamanho se a viewport mudou (resize()
    // de dados.js escreve no canvas original restaurado)
    try{ if(origCv && (origCv.width!==Math.round(game.W*game.DPR) || origCv.height!==Math.round(game.H*game.DPR))) resize(); }catch(e){}
    Renderer2D.draw();
    return;
  }
  if(fallbackForced){ activateFallback(); return; }
  if(!appReady){
    if(!fallbackWaitStart) fallbackWaitStart=performance.now();
    ensurePixi();
    // init falhou OU não completou em ~2,5s de jogo: nunca deixar a
    // tela preta — o Canvas 2D assume e o jogo continua jogável.
    if(appInitFailed || (performance.now()-fallbackWaitStart>2500)){ activateFallback(); return; }
    return; // Pixi ainda inicializando (async) — próximo frame tenta de novo
  }
  ensurePixi();
  syncSize();
  if(worldTexDirty) syncWorldTextures();
  const _shk=game.cam.shake*(typeof game.settings.motion==='number'?game.settings.motion:1); const shx=rand(-_shk,_shk), shy=rand(-_shk,_shk);
  const ox=-game.cam.x+shx, oy=-game.cam.y+shy;
  worldLayer.position.set(ox,oy);
  memLayer.position.set(ox,oy);
  // cenário estático (chão, detalhes, grade, paredes e coberturas):
  // Sprite da textura rasterizada 1x por missão — nada de redesenhar
  // o piso e as paredes primitiva por primitiva por frame.
  if(worldTex){ worldSpr.visible=true; worldBgG.clear(); }
  else { worldSpr.visible=false; worldBgG.clear(); worldBgG.fill({color:hexToNum(mapTheme().floor),alpha:colorAlpha(mapTheme().floor)}); worldBgG.rect(game.cam.x-40,game.cam.y-40,game.W+80,game.H+80); }
  updateRipples();
  updateLoot();
  updateProps();
  updateExtract();
  updatePickups();
  updateDefend();
  updateCollect();
  updateHostage();
  updateLockedDoor();
  updateGates();
  for(const bc of botPoolList) bc.used=false;
  for(const b of game.bots){ if(!inView(b.x,b.y)) continue; drawAgent(b,b.dead); }
  for(let i=botPoolList.length-1;i>=0;i--){ const bc=botPoolList[i]; if(!bc.used) bc.c.visible=false; }
  if(botPool.size>64){ // limpeza: containers órfãos de missões antigas
    for(let i=botPoolList.length-1;i>=0;i--){ const bc=botPoolList[i]; if(!bc.used){ botsLayer.removeChild(bc.c); bc.c.destroy({children:true}); botPoolList.splice(i,1); } }
    for(const [b,bc] of botPool){ if(!botPoolList.includes(bc)) botPool.delete(b); }
  }
  updateTurretDraw();
  if(game.player) drawPlayer(); else { playerC.c.visible=false; reticleG.clear(); }
  updateTarget();
  updateGrenades();
  updateBullets();
  updateTracers();
  updateRadiusFx();
  updateParts();
  updateSpriteFx();
  updateFloaters();
  updateSteam();
  drawDarkness(shx,shy);
  drawMemoryOutlines(shx,shy);
  updateScreenFx(ox,oy);
  try{ app.renderer.render(app.stage); }
  catch(err){ console.error('[pixi] render falhou',err); activateFallback(); }
}
function updateRipples(){
  const g=ripplesG; g.clear();
  for(const d of game.decoys||[]){
    g.fill({color:0x7dd7f5,alpha:1}); g.circle(d.x,d.y,6); g.fill();
    g.stroke({width:2,color:0x7dd7f5,alpha:.5}); g.circle(d.x,d.y,12+((4200-d.ttl)%900)/900*26); g.stroke();
  }
  for(const r of game.footstepRipples){
    const a=clamp(r.ttl/r.max,0,1)*.4;
    g.stroke({width:2,color:0x7dd7f5,alpha:a}); g.circle(r.x,r.y,r.r); g.stroke();
  }
}
function updateLoot(){
  let i=0;
  const A={}; for(const k in ITEM_ART) A[k]=hexToNum(ITEM_ART[k]);
  for(const c of game.lootCrates){
    if(!inView(c.x,c.y)) continue;
    const it=poolGet(lootPool,i++,makeLootItem);
    const bobY=c.opened?0:Math.sin(c.bob)*1.6;
    const open=lootOpenProgress(c,performance.now());
    it.c.visible=true; it.c.position.set(c.x,c.y+bobY);
    const g=it.g; g.clear();
    g.fill({color:0x000000,alpha:.5}); g.ellipse(0,17,23,6); g.fill();
    if(!c.opened){ const pulse=.55+Math.sin(c.bob*1.6)*.3;
      g.stroke({width:2,color:0xffc850,alpha:pulse}); g.circle(0,0,27+Math.sin(c.bob*1.6)*2); g.stroke(); }
    const alpha=c.opened?(.45+.55*(1-open))*.75:1;
    const F=(col)=>({color:col,alpha:alpha});
    g.fill(F(0x141a0e)); g.rect(-18,13,8,4); g.fill(); g.rect(10,13,8,4); g.fill();
    g.fill(F(A.oliveBody)); g.roundRect(-22,-4,44,19,3); g.fill();
    g.stroke({width:1.6,color:A.oliveLine,alpha:alpha}); g.roundRect(-22,-4,44,19,3); g.stroke();
    g.stroke({width:1.2,color:0x000000,alpha:.35*alpha}); g.roundRect(-18,0,36,12,2); g.stroke();
    if(open>0){ g.fill(F(A.oliveDark)); g.roundRect(-20,-6-open*3,40,7,2); g.fill(); }
    g.roundRect(-10,2.5,20,9,1.5); g.fill(F(c.opened?0x6b7280:hexToNum(lootPlateColor(c,RARITIES))));
    g.roundRect(-10,2.5,20,9,1.5); g.stroke({width:1,color:0x000000,alpha:.45*alpha});
    g.circle(19,6,4.2); g.stroke({width:2.4,color:0x1c222b,alpha:alpha});
    const ly=-open*9; // tampa levanta e recua ao abrir
    g.fill(F(A.oliveTop)); g.roundRect(-22,-19+ly,44,16,3); g.fill();
    g.stroke({width:1.6,color:A.oliveLine,alpha:alpha}); g.roundRect(-22,-19+ly,44,16,3); g.stroke();
    g.fill(F(A.oliveLid)); g.roundRect(-16,-16+ly,32,10,2); g.fill();
    g.stroke({width:1.4,color:0x000000,alpha:.4*alpha}); g.roundRect(-16,-16+ly,32,10,2); g.stroke();
    g.fill(F(A.oliveTop)); for(const nx of [-19,-3,13]){ g.rect(nx,-17.5+ly,6,3); g.fill(); }
    for(const lx of [-16,10]){
      g.fill(F(A.metal)); g.roundRect(lx,-8+ly,6,10,1.5); g.fill();
      g.stroke({width:1,color:0x22282f,alpha:alpha}); g.roundRect(lx,-8+ly,6,10,1.5); g.stroke();
      g.fill(F(A.metalDark)); g.rect(lx+1,-3+ly,4,2); g.fill();
    }
    setText(it.t1,c.opened?'ABERTA':'LOOT',true);
    it.t1.style.fill=c.opened?'#9aa3ad':'#ffe9a8'; it.t1.position.set(0,26);
    it.t2.visible=false;
  }
  poolHideFrom(lootPool,i,'c');
}
function updateProps(){
  if(typeof game.mapProps==='undefined'){ poolHideFrom(propsPool,0,'c'); return; }
  let i=0;
  for(const p of game.mapProps){
    if(!inView(p.x,p.y)) continue;
    const it=poolGet(propsPool,i++,makePropItem);
    it.c.visible=true; it.c.position.set(p.x,p.y);
    const g=it.g; g.clear();
    g.fill({color:0x000000,alpha:.45}); g.ellipse(0,10,14,5); g.fill();
    if(p.type==='breaker'){
      const off=p.offUntil>performance.now();
      g.fill({color:hexToNum(off?'#3f1d1d':'#2a2410')}); g.roundRect(-13,-15,26,30,4); g.fill();
      g.stroke({width:1.8,color:hexToNum(off?'#ff3b4e':'#ffb020')}); g.roundRect(-13,-15,26,30,4); g.stroke();
      setText(it.t1,'⚡',true); it.t1.style.fill=off?'#ff3b4e':'#ffd27a'; it.t1.position.set(0,2);
      setText(it.t2,off?'APAGADO':'DISJUNTOR',true); it.t2.style.fill=off?'#ff3b4e':'#ffd27a'; it.t2.position.set(0,26);
      if(off){ g.stroke({width:1.5,color:0xff3b4e,alpha:.35}); g.circle(0,0,430*.18); g.stroke(); }
    } else {
      const cooling=p.coolUntil>performance.now();
      g.fill({color:hexToNum(cooling?'#233043':'#3d2f16')}); g.roundRect(-11,-13,22,26,5); g.fill();
      g.stroke({width:1.7,color:hexToNum(cooling?'#5b7ba5':'#ffb020')}); g.roundRect(-11,-13,22,26,5); g.stroke();
      setText(it.t1,'💨',true); it.t1.style.fontSize=12; it.t1.style.fill='#e8eef6'; it.t1.position.set(0,1);
      setText(it.t2,'VAPOR',true); it.t2.style.fill=cooling?'#8fb6dd':'#ffd27a'; it.t2.position.set(0,23);
    }
  }
  poolHideFrom(propsPool,i,'c');
}
function updateExtract(){
  const ex=extractC;
  if(!game.extract){ ex.c.visible=false; return; }
  const pulse=1+Math.sin(performance.now()/300)*.06;
  ex.c.visible=true; ex.c.position.set(game.extract.x,game.extract.y);
  const g=ex.g; g.clear();
  g.stroke({width:3,color:0x2ee06f}); g.circle(0,0,game.extract.r*pulse); g.stroke();
  g.fill({color:0x2ee06f,alpha:.12}); g.circle(0,0,game.extract.r*pulse); g.fill();
  ex.t1.visible=true;
  ex.t2.visible=true; ex.t2.position.set(0,game.extract.r+18);
}
function updatePickups(){
  let i=0;
  for(const p of game.pickups){
    if(!inView(p.x,p.y)) continue;
    const it=poolGet(pickupsPool,i++,makePickupItem);
    const bobY=Math.sin(p.bob)*3;
    it.c.visible=true; it.c.position.set(p.x,p.y+bobY);
    const g=it.g; g.clear();
    g.fill({color:0x000000,alpha:.45}); g.ellipse(0,10,13,5); g.fill();
    it.wSpr.visible=false; it.tName.visible=false; it.tRar.visible=false; it.tAtt.visible=false;
    const A={}; for(const k in ITEM_ART) A[k]=hexToNum(ITEM_ART[k]);
    if(p.kind==='medkit'){
      g.fill({color:0x141a0e}); g.rect(-11,9,6,3); g.fill(); g.rect(5,9,6,3); g.fill();
      g.fill({color:A.oliveBody}); g.roundRect(-14,-6,28,17,3); g.fill();
      g.stroke({width:1.5,color:A.oliveLine}); g.roundRect(-14,-6,28,17,3); g.stroke();
      g.fill({color:A.oliveTop}); g.roundRect(-14,-13,28,9,3); g.fill();
      g.stroke({width:1.5,color:A.oliveLine}); g.roundRect(-14,-13,28,9,3); g.stroke();
      g.fill({color:A.metal}); g.rect(-11,-7,4,6); g.fill(); g.rect(7,-7,4,6); g.fill();
      g.fill({color:0xe8eef6}); g.roundRect(-8,-2,16,11,2); g.fill();
      g.fill({color:0xff3b4e}); g.rect(-2,-0.5,4,8); g.fill(); g.rect(-5,1.5,10,4); g.fill();
    } else if(p.kind==='armor'){
      g.fill({color:A.oliveBody}); g.roundRect(-13,-13,26,25,5); g.fill();
      g.stroke({width:1.5,color:A.oliveLine}); g.roundRect(-13,-13,26,25,5); g.stroke();
      g.fill({color:A.oliveDark}); g.rect(-13,-13,7,9); g.fill(); g.rect(6,-13,7,9); g.fill();
      g.stroke({width:1.2,color:0x000000,alpha:.4}); g.roundRect(-9,-8,18,16,3); g.stroke();
      g.stroke({width:3,color:0x22d3ee}); g.lineCap='round';
      g.moveTo(-6,-3); g.lineTo(0,3); g.lineTo(6,-3); g.moveTo(-6,3); g.lineTo(0,9); g.lineTo(6,3); g.stroke();
      g.fill({color:A.metal}); g.rect(-13,1,3,5); g.fill(); g.rect(10,1,3,5); g.fill();
    } else if(p.kind==='ammo'){
      g.fill({color:0x141a0e}); g.rect(-12,8,6,3); g.fill(); g.rect(6,8,6,3); g.fill();
      g.fill({color:A.oliveBody}); g.roundRect(-15,-4,30,14,3); g.fill();
      g.stroke({width:1.5,color:A.oliveLine}); g.roundRect(-15,-4,30,14,3); g.stroke();
      g.fill({color:A.oliveTop}); g.roundRect(-15,-11,30,9,3); g.fill();
      g.stroke({width:1.5,color:A.oliveLine}); g.roundRect(-15,-11,30,9,3); g.stroke();
      g.fill({color:A.metal}); g.rect(-12,-5,4,6); g.fill(); g.rect(8,-5,4,6); g.fill();
      g.fill({color:A.brass}); g.roundRect(-8,1,16,6,1.5); g.fill();
      g.fill({color:A.brassLight});
      for(let bx=-6;bx<=6;bx+=4){ g.moveTo(bx,1); g.lineTo(bx+1.6,-3); g.lineTo(bx+3.2,1); g.closePath(); g.fill(); }
    } else { // arma no chão: estojo militar oliva + miniatura + nome, placa na cor da raridade
      const rc=(p.rarity&&RARITIES[p.rarity])?RARITIES[p.rarity].color:'#ffb020';
      g.fill({color:A.oliveBody}); g.roundRect(-28,-16,56,32,5); g.fill();
      g.stroke({width:1.6,color:A.oliveLine}); g.roundRect(-28,-16,56,32,5); g.stroke();
      g.fill({color:A.oliveTop}); g.roundRect(-28,-16,56,8,5); g.fill();
      g.stroke({width:1.2,color:0x000000,alpha:.35}); g.roundRect(-24,-5,48,17,3); g.stroke();
      g.fill({color:A.metal}); g.rect(-20,-10,5,7); g.fill(); g.rect(15,-10,5,7); g.fill();
      g.fill({color:hexToNum(rc)}); g.roundRect(-28,12,56,4,2); g.fill();
      it.wSpr.visible=true; it.wSpr.texture=weaponTexture(p.weapon,null); it.wSpr.scale.set(.62/2); it.wSpr.position.set(0,-1);
      setText(it.tName,WEAPONS[p.weapon].name.toUpperCase(),true); it.tName.style.fill='#ffe9a8'; it.tName.position.set(0,10);
      if(p.rarity&&p.rarity!=='comum'){ setText(it.tRar,'★ '+RARITIES[p.rarity].name.toUpperCase(),true); it.tRar.style.fill=rc; it.tRar.position.set(0,-21); }
      if(p.attachment&&p.attachment!=='none'&&ATTACHMENTS[p.attachment]){ setText(it.tAtt,(ATTACHMENTS[p.attachment].icon+' '+ATTACHMENTS[p.attachment].name).toUpperCase(),true); it.tAtt.position.set(0,24); }
    }
  }
  poolHideFrom(pickupsPool,i,'c');
}
function updateDefend(){
  const dc=defendC;
  if(!(game.defendPoint && game.gameMode==='campaign')){ dc.c.visible=false; return; }
  const dp=game.defendPoint, pulse=1+Math.sin(performance.now()/280)*.05;
  dc.c.visible=true; dc.c.position.set(dp.x,dp.y);
  const col=game.missionPhase==='extract'?'#2ee06f':'#ffb020';
  const g=dc.g; g.clear();
  g.stroke({width:2.5,color:hexToNum(col)}); g.circle(0,0,dp.r*pulse); g.stroke();
  g.fill({color:0xffb020,alpha:.10}); g.circle(0,0,dp.r*pulse); g.fill();
  g.fill({color:0x1c2a3f}); g.roundRect(-17,-17,34,34,7); g.fill();
  g.stroke({width:1.6,color:0x3d5a80}); g.roundRect(-17,-17,34,34,7); g.stroke();
  setText(dc.t1,'⌖',true); dc.t1.style.fill=game.missionPhase==='extract'?'#2ee06f':'#22d3ee';
  setText(dc.t2,game.missionPhase==='extract'?'SALVO':'TERMINAL',true); dc.t2.position.set(0,dp.r+15);
  const hpG=dc.hpG; hpG.clear();
  hpG.fill({color:0x000000,alpha:.65}); hpG.rect(-30,-dp.r-14,60,6); hpG.fill();
  hpG.fill({color:hexToNum(dp.hp/dp.maxhp>.35?'#ffb020':'#ff3b4e')}); hpG.rect(-30,-dp.r-14,60*clamp(dp.hp/dp.maxhp,0,1),6); hpG.fill();
  if(game.missionPhase==='clear'){ setText(dc.timer,Math.max(0,Math.ceil(game.defendTimer))+'s',true); dc.timer.position.set(0,-dp.r-20); }
  else dc.timer.visible=false;
}
function updateCollect(){
  let i=0;
  for(const ci of game.collectItems){
    if(ci.taken) continue; if(!inView(ci.x,ci.y)) continue;
    const it=poolGet(collectPool,i++,makeCollectItem);
    const bobY=Math.sin(ci.bob)*3;
    it.c.visible=true; it.c.position.set(ci.x,ci.y+bobY);
    const g=it.g; g.clear();
    g.stroke({width:2,color:0xffb020,alpha:.55+Math.sin(ci.bob*1.4)*.25}); g.circle(0,0,17+Math.sin(ci.bob*1.4)*2); g.stroke();
    const A={}; for(const k in ITEM_ART) A[k]=hexToNum(ITEM_ART[k]);
    g.fill({color:A.oliveBody}); g.roundRect(-13,-7,26,16,3); g.fill();
    g.stroke({width:1.5,color:A.oliveLine}); g.roundRect(-13,-7,26,16,3); g.stroke();
    g.fill({color:A.oliveTop}); g.roundRect(-13,-12,26,7,3); g.fill();
    g.stroke({width:1.5,color:A.oliveLine}); g.roundRect(-13,-12,26,7,3); g.stroke();
    g.stroke({width:2,color:0x1c222b}); g.arc(0,-12,5,Math.PI,TAU); g.stroke();
    g.fill({color:A.metal}); g.rect(-10,-7,4,6); g.fill(); g.rect(6,-7,4,6); g.fill();
    g.fill({color:A.brass}); g.roundRect(-7,-1,14,6,1.5); g.fill();
  }
  poolHideFrom(collectPool,i,'c');
}
function updateHostage(){
  const hc=hostageC;
  if(!game.hostage){ hc.c.visible=false; return; }
  const hg=game.hostage;
  hc.c.visible=true; hc.c.position.set(hg.x,hg.y);
  hc.rotC.rotation=hg.rescued?hg.angle:0;
  const g=hc.g; g.clear();
  g.fill({color:0x000000,alpha:.42}); g.ellipse(3,5,hg.r+3,hg.r-1); g.fill();
  const hstep=hg.rescued?Math.sin(hg.stepPhase||0)*3:0;
  g.fill({color:0x26221e}); g.ellipse(-3,-7+hstep*.4,4.4,3); g.fill(); g.ellipse(-3,7-hstep*.4,4.4,3); g.fill();
  g.stroke({width:5,color:0xe07b39}); g.lineCap='round';
  if(hg.rescued){ g.moveTo(4,-9); g.lineTo(12,-4); g.moveTo(4,9); g.lineTo(12,4); }
  else { g.moveTo(2,-9); g.lineTo(-8,-15); g.moveTo(2,9); g.lineTo(-8,15); }
  g.stroke();
  g.fill({color:0xe07b39}); g.circle(0,0,hg.r); g.fill();
  g.fill({color:0xb85c22}); g.circle(-1,0,hg.r-4.5); g.fill();
  g.fill({color:0xf2c09a}); g.circle(3,0,7.4); g.fill();
  g.fill({color:0x4a3220}); g.moveTo(2.4,0); g.arc(2.4,0,6.8,Math.PI*.55,Math.PI*1.95); g.closePath(); g.fill();
  setText(hc.label,hg.rescued?'REFÉM LIVRE':'🧑 REFÉM',true);
  hc.label.style.fill=hg.rescued?'#2ee06f':'#ffb020';
  hc.label.position.set(0,-hg.r-9);
}
function updateLockedDoor(){
  const lc=lockedC;
  if(!(typeof game.lockedRoom!=='undefined' && game.lockedRoom && !game.lockedRoom.opened)){ lc.c.visible=false; return; }
  const d=game.lockedRoom.door;
  lc.c.visible=true; lc.c.position.set(d.x+d.w/2,d.y+d.h/2);
  const g=lc.g; g.clear();
  g.fill({color:0x2a1f08}); g.rect(-d.w/2,-d.h/2,d.w,d.h); g.fill();
  g.stroke({width:2,color:0xffb020}); g.rect(-d.w/2+1,-d.h/2+1,d.w-2,d.h-2); g.stroke();
  lc.t.visible=true; lc.t.position.set(0,5);
}
function updateGates(){
  const g=gatesG; g.clear();
  if(typeof game.gates==='undefined') return;
  for(const gt of game.gates){
    if(gt.opened || !inView(gt.x,gt.y)) continue;
    const d=gt.wall;
    g.fill({color:0x06222b}); g.rect(d.x,d.y,d.w,d.h); g.fill();
    g.stroke({width:2,color:0x22d3ee}); g.rect(d.x+1,d.y+1,d.w-2,d.h-2); g.stroke();
    g.stroke({width:2,color:0x22d3ee,alpha:.55});
    for(let bx=d.x+14;bx<d.x+d.w-6;bx+=16){ g.moveTo(bx,d.y+3); g.lineTo(bx,d.y+d.h-3); }
    g.stroke();
  }
}
function updateTarget(){
  const g=targetG; g.clear();
  if(!(game.player && game.player.autoTarget && !game.player.autoTarget.dead)) return;
  const t=game.player.autoTarget, rr=t.r+9, c=8, pulse=Math.sin(performance.now()/90)*1.5;
  g.stroke({width:2.4,color:hexToNum(game.settings.colorblind?'#ffb020':'#ff3b4e'),alpha:.95});
  for(const [sx,sy] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    g.moveTo(t.x+sx*(rr+pulse), t.y+sy*(rr+pulse)-sy*c);
    g.lineTo(t.x+sx*(rr+pulse), t.y+sy*(rr+pulse));
    g.lineTo(t.x+sx*(rr+pulse)-sx*c, t.y+sy*(rr+pulse));
  }
  g.stroke();
}
function updateGrenades(){
  const g=grenadeG; g.clear();
  for(const gr of game.grenades){
    // Granada do granadeiro em voo: círculo de impacto continua
    // visível no ponto telegrafado até explodir.
    if(gr.enemyGrenade && inView(gr.tx,gr.ty)){
      const pulse=.55+.45*Math.sin(performance.now()/70);
      g.circle(gr.tx,gr.ty,gr.blastR||92); g.fill({color:0x991b1b,alpha:.16+.08*pulse});
      g.stroke({width:2.6,color:0xff3b4e,alpha:.65+.35*pulse}); g.circle(gr.tx,gr.ty,gr.blastR||92); g.stroke();
      g.fill({color:0xff3b4e,alpha:.95}); g.circle(gr.tx,gr.ty,3.2); g.fill();
    }
    if(!inView(gr.x,gr.y)) continue;
    const blink=gr.fuse<260?(Math.sin(performance.now()/40)>0?'#ff3b4e':'#ffb020'):'#ffb020';
    g.fill({color:0x1f2937}); g.circle(gr.x,gr.y,7); g.fill();
    g.fill({color:hexToNum(blink)}); g.circle(gr.x,gr.y,3); g.fill();
    g.stroke({width:1,color:0xff3b4e,alpha:.5}); g.circle(gr.x,gr.y,16+Math.sin(performance.now()/90)*3); g.stroke();
  }
}
function updateBullets(){
  const g=bulletG; g.clear();
  for(const bl of game.bullets){
    g.fill({color:0xffe9a8}); g.circle(bl.x,bl.y,1.7); g.fill();
    g.stroke({width:1,color:0xffc83c,alpha:.35}); g.moveTo(bl.x,bl.y); g.lineTo(bl.x-bl.vx*.016,bl.y-bl.vy*.016); g.stroke();
  }
}
function updateTracers(){
  const g=tracerG; g.clear();
  for(const t of game.tracers){
    const a=clamp(t.ttl/t.max,0,1);
    g.stroke({width:2,color:t.from==='p'?0xffe9a8:0xff8a96,alpha:a*.9});
    g.moveTo(t.x-t.vx*.05, t.y-t.vy*.05); g.lineTo(t.x,t.y); g.stroke();
  }
}
function updateRadiusFx(){
  const g=radiusG; g.clear();
  for(const rf of game.radiusFx){
    if(rf.type==='emp'){
      const pr=1-clamp(rf.ttl/rf.max,0,1), fa=(1-pr)*.9;
      g.stroke({width:2.5,color:0x22d3ee,alpha:fa}); g.circle(rf.x,rf.y,rf.r*(.3+.7*pr)); g.stroke();
      g.stroke({width:2.5,color:0xc084fc,alpha:fa*.8}); g.circle(rf.x,rf.y,rf.r*(.15+.7*pr)); g.stroke();
      g.fill({color:0x22d3ee,alpha:fa*.06}); g.circle(rf.x,rf.y,rf.r*(.3+.7*pr)); g.fill();
      let arcs=0;
      for(const b of game.bots){
        if(arcs>=6) break;
        if(b.dead || !(b.stunT>0)) continue;
        if(Math.hypot(b.x-rf.x,b.y-rf.y)>rf.r+40) continue;
        arcs++;
        g.stroke({width:1.6,color:0xc084fc,alpha:fa});
        g.moveTo(rf.x,rf.y);
        for(let s=1;s<4;s++){
          const t=s/4;
          g.lineTo(rf.x+(b.x-rf.x)*t+rand(-14,14), rf.y+(b.y-rf.y)*t+rand(-14,14));
        }
        g.lineTo(b.x,b.y); g.stroke();
      }
      continue;
    }
    const a=clamp(rf.ttl/rf.max,0,1);
    // anel tracejado (o Canvas 2D usava setLineDash; aqui são arcos segmentados)
    const segs=14;
    g.stroke({width:2,color:0xffd166,alpha:0.25+a*0.55});
    for(let s=0;s<segs;s++){
      const a0=(s/segs)*TAU, a1=a0+(TAU/segs)*.58;
      g.moveTo(rf.x+Math.cos(a0)*rf.r, rf.y+Math.sin(a0)*rf.r);
      g.arc(rf.x,rf.y,rf.r,a0,a1);
    }
    g.stroke();
    g.fill({color:0xffb020,alpha:a*0.05}); g.circle(rf.x,rf.y,rf.r); g.fill();
  }
}
function updateParts(){
  const g=partG; g.clear();
  for(const p of game.parts){
    g.fill({color:hexToNum(p.color),alpha:clamp(p.ttl/p.max,0,1)});
    g.rect(p.x-p.size/2,p.y-p.size/2,p.size,p.size); g.fill();
  }
}
/* Efeitos pixel animados (Pixelbolt, fx-sprites.js): cada folha é
   fatiada UMA vez em texturas por frame; por frame só troca a textura
   do sprite do pool. Se a imagem ainda não carregou ou falhou, o
   efeito não desenha — partículas/anéus de sempre seguem valendo. */
const fxTexCache={};
function fxTextures(kind){
  if(fxTexCache[kind]) return fxTexCache[kind];
  const sheet=FX_SHEETS[kind]; if(!sheet) return null;
  const entry={ready:false,frames:[]}; fxTexCache[kind]=entry;
  const img=new Image();
  img.onload=()=>{ try{
    for(let i=0;i<sheet.frames;i++){ const r=fxFrameRect(sheet,i);
      const c=document.createElement('canvas'); c.width=r.w; c.height=r.h;
      c.getContext('2d').drawImage(img,r.x,r.y,r.w,r.h,0,0,r.w,r.h);
      entry.frames.push(PIXI.Texture.from(c)); }
    entry.ready=true;
  }catch(e){ console.warn('[fx] folha '+kind+' falhou',e); } };
  img.src=sheet.src;
  return entry;
}
function makeFxItem(){ const spr=new PIXI.Sprite(PIXI.Texture.EMPTY); spr.anchor.set(.5); spr.visible=false; fxLayer.addChild(spr); return spr; }
function updateSpriteFx(){
  let i=0;
  for(const fx of (game.spriteFx||[])){
    if(fx.delay>0 || !inView(fx.x,fx.y)) continue;
    const entry=fxTextures(fx.kind); if(!entry || !entry.ready) continue;
    const spr=poolGet(fxPool,i++,makeFxItem);
    const sheet=FX_SHEETS[fx.kind];
    spr.texture=entry.frames[fxFrameIndex(fx.max-fx.ttl,fx.max,sheet.frames)];
    spr.visible=true; spr.position.set(fx.x,fx.y); spr.rotation=fx.rot||0;
    spr.width=fx.size; spr.height=fx.h||fx.size; spr.alpha=fx.alpha;
  }
  poolHideFrom(fxPool,i);
}
function updateFloaters(){
  let i=0;
  for(const f of game.floaters){
    const t=poolGet(floaterPool,i++,makeFloater);
    t.visible=true; t.position.set(f.x,f.y); t.alpha=clamp(f.ttl/900,0,1);
    if(t.text!==f.txt) t.text=f.txt;
    t.style.fill=f.color;
  }
  poolHideFrom(floaterPool,i);
}
function updateSteam(){
  if(typeof game.steamClouds==='undefined'){ poolHideFrom(steamPool,0,'c'); return; }
  let i=0;
  for(const c of game.steamClouds){
    const it=poolGet(steamPool,i++,makeSteamItem);
    const fade=clamp(c.ttl/1400,0,1), a=.88*Math.min(1,fade+0.25);
    it.c.visible=true; it.c.position.set(c.x,c.y);
    const sc=(c.r*2)/SOFT_SIZE;
    it.main.scale.set(sc); it.main.alpha=a; it.main.tint=0xcbd5e1;
    it.h1.scale.set(sc*.42); it.h1.alpha=a*.5; it.h1.tint=0xe2e8f0;
    it.h2.scale.set(sc*.38); it.h2.alpha=a*.5; it.h2.tint=0xe2e8f0;
  }
  poolHideFrom(steamPool,i,'c');
}

/* ============ BOTS E JOGADOR ============ */
/* COR DE CONTORNO POR ARQUÉTIPO — a silhueta se lê pela cor E pela
   forma (placa/listras/estreito/canistros/antena) e pelo marcador
   acima do bot (quadrado/divisas/triângulo/losango/círculo/cruz).
   No modo daltonismo a paleta muda e a forma continua valendo. */
function drawAgent(b,dead){
  if(!appReady) return;
  let bc=botPool.get(b);
  if(!bc){ bc=makeBotContainer(); botPool.set(b,bc); botPoolList.push(bc); }
  bc.used=true;
  const c=bc.c;
  c.visible=true; c.position.set(b.x,b.y);
  if(b.isBoss && !dead){ updateBoss(bc,b); return; }
  // Arquétipo lido pela SILHUETA antes da barra de vida: pesado largo
  // com placa, rusher enxuto com listras, atirador estreito de cano
  // longo, granadeiro com canistros, suporte com antena/cruz, padrão
  // redondo. Marcador de forma acima reforça (ver KIND_OUTLINE).
  const skin=BOT_SKINS[b.variant%BOT_SKINS.length];
  const bkind=botKindOf(b);
  const vr=botVrOf(b,bkind);
  const bodyKey=bkind+'|'+b.variant+'|'+Math.round(vr)+'|'+(dead?'d':'a')+'|'+(game.settings.colorblind?'cb':'n');
  if(bc.bodyKey!==bodyKey){
    bc.bodySpr.texture=botBodyTexture(bkind,b.variant,vr,dead);
    bc.headSpr.texture=botHeadTexture(b.variant,dead);
    bc.bodyKey=bodyKey;
  }
  bc.rotC.rotation=dead?b.angle+1.2:b.angle;
  const _sq=dead?{x:1,y:1}:squashScale(b,performance.now()); bc.rotC.scale.set(_sq.x,_sq.y);
  bc.rotC.alpha=1;
  c.alpha=b.isDecoy?0.55:1; // clone da Fantasma: translúcido de propósito
  const sh=bc.shadowG; sh.clear();
  sh.fill({color:0x000000,alpha:.42}); sh.ellipse(3,5,b.r+3,b.r-1); sh.fill();
  const bl=bc.bloodG; bl.clear();
  if(dead){ bl.fill({color:0x3a1520,alpha:.8}); bl.circle(0,0,b.r+6); bl.fill(); }
  const step=Math.sin(b.stepPhase||0)*3.2;
  const bo=bc.bootsG; bo.clear();
  bo.fill({color:0x14100c}); bo.ellipse(-3,-7.5+step*.4,4.6,3.2); bo.fill(); bo.ellipse(-3,7.5-step*.4,4.6,3.2); bo.fill();
  const ar=bc.armsG; ar.clear();
  ar.stroke({width:5,color:hexToNum(dead?'#3a4150':skin[0])}); ar.lineCap='round';
  ar.moveTo(4,-9); ar.lineTo(13,-3.4); ar.moveTo(4,9); ar.lineTo(16,3); ar.stroke();
  bc.wSpr.texture=weaponTexture(b.weapon,null);
  bc.wSpr.scale.set((bkind==='atirador'?.72:bkind==='pesado'?.6:.52)/2);
  bc.wSpr.position.set(11,0);
  const ha=bc.handsG; ha.clear();
  ha.fill({color:0xe8b58c}); ha.circle(13,-3.2,3.1); ha.fill(); ha.circle(16,2.8,3.1); ha.fill();
  const fl=bc.flashG; fl.clear();
  if(!dead && b._hitFlashT>performance.now()){ fl.fill({color:0xffffff,alpha:.75}); fl.circle(0,0,vr); fl.fill(); }
  const st=bc.stunG; st.clear();
  if(b.stunT>0){ st.stroke({width:2,color:0x22d3ee,alpha:.8}); st.circle(0,0,b.r+8); st.stroke(); }
  bc.shieldG.clear(); bc.nameTxt.visible=false; bc.stunTxt.visible=false; bc.bossHpG.clear();
  const hp=bc.hpG; hp.clear();
  if(!dead && b.hp<b.maxhp){
    hp.fill({color:0x000000,alpha:.6}); hp.rect(-16,-26,32,4); hp.fill();
    hp.fill({color:hexToNum(game.settings.colorblind?'#fbbf24':'#ff3b4e')}); hp.rect(-16,-26,32*clamp(b.hp/b.maxhp,0,1),4); hp.fill();
  }
  const mk=bc.markerG; mk.clear();
  if(!dead){
    mk.stroke({width:2.6,color:hexToNum(game.settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind])});
    if(bkind==='pesado'){ mk.rect(-7,-47,14,14); }
    else if(bkind==='atirador'){ mk.poly([0,-48, 8,-33, -8,-33],true); }
    else if(bkind==='rusher'){ mk.moveTo(-8,-45); mk.lineTo(0,-39); mk.lineTo(8,-45); mk.moveTo(-8,-38); mk.lineTo(0,-32); mk.lineTo(8,-38); }
    else if(bkind==='granadeiro'){ mk.circle(0,-40,7.5); }
    else if(bkind==='suporte'){ mk.moveTo(0,-48); mk.lineTo(0,-32); mk.moveTo(-8,-40); mk.lineTo(8,-40); }
    else { mk.poly([0,-48, 7,-40, 0,-32, -7,-40],true); }
    mk.stroke();
    if(bkind==='granadeiro'){ mk.fill({color:hexToNum(game.settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind])}); mk.circle(0,-40,2.4); mk.fill(); }
    // Telegráfia da granada: círculo de impacto no ponto travado,
    // pulsando e fechando conforme a preparação avança.
    if(b.grenadeWindupT>0){
      const gx=b.grenadeTx-b.x, gy=b.grenadeTy-b.y, k=1-Math.max(0,Math.min(1,b.grenadeWindupT/900));
      const pulse=.55+.45*Math.sin(performance.now()/70);
      mk.circle(gx,gy,92); mk.fill({color:0x991b1b,alpha:.16+.08*pulse});
      mk.stroke({width:2.6,color:0xff3b4e,alpha:.65+.35*pulse}); mk.circle(gx,gy,92); mk.stroke();
      mk.stroke({width:2,color:0xffb020,alpha:.9}); mk.circle(gx,gy,92*(1-k)+6); mk.stroke();
      mk.fill({color:0xff3b4e,alpha:.95}); mk.circle(gx,gy,3.2); mk.fill();
    }
    if(b.isDecoy){ mk.stroke({width:2.4,color:0xa78bfa,alpha:.9}); mk.circle(0,0,b.r+9); mk.stroke(); }
    else if(b.isMinion){ mk.stroke({width:2.4,color:0xffb020,alpha:.9}); mk.circle(0,0,b.r+9); mk.stroke(); }
    if(b.routT>0){ setText(bc.stateTxt,'🏳',true); }
    else if(b.morale!=null&&b.morale<40&&b.morale>0&&b.state==='engage'){ setText(bc.stateTxt,'~',true); bc.stateTxt.style.fill='#e2e8f0'; }
    else if(b.state==='engage'){ setText(bc.stateTxt,'!',true); bc.stateTxt.style.fill=game.settings.colorblind?'#fbbf24':'#ff3b4e'; }
    else if(b.state==='alert'||(b.suspicion||0)>=0.35){ setText(bc.stateTxt,'?',true); bc.stateTxt.style.fill='#ffb020'; }
    else bc.stateTxt.visible=false;
    if(b.markT>0){ // marca do Lince: losango em volta do corpo (forma, não só cor)
      const mr=b.r+11, ma=clamp(b.markT/2500,0,1);
      mk.stroke({width:2.6,color:0xffffff,alpha:.35+.6*ma});
      mk.poly([0,-mr,mr,0,0,mr,-mr,0],true); mk.stroke();
      mk.stroke({width:1.6,color:game.settings.colorblind?0xfbbf24:0xc084fc,alpha:.9*ma});
      mk.poly([0,-mr-4,mr+4,0,0,mr+4,-mr-4,0],true); mk.stroke();
    }
    if(b.keycard){
      const kp=.6+Math.sin(performance.now()/160)*.4;
      bc.keyTxt.visible=true; bc.keyTxt.alpha=kp;
    } else bc.keyTxt.visible=false;
    if(b.reloading>0){ setText(bc.reloadTxt,'↻',true); bc.reloadTxt.position.set(0,-vr-6); }
    else bc.reloadTxt.visible=false;
  } else {
    mk.clear(); bc.stateTxt.visible=false; bc.keyTxt.visible=false; bc.reloadTxt.visible=false;
  }
}

/* Frente 3 — transformação do boss: VARIANTE ganha acessório de forma
   próprio desde o nascimento e FASE 2 muda cor + tamanho + forma
   (espinhos/coroa/placas/cauda/morteiros por boss) + anel branco com
   traços. Forma além de cor: lê no modo daltônico. Desenho em
   Graphics reutilizado (armsG/flashG/markerG), sem textura por frame;
   o corpo assado só troca de cor (cache por cor, como sempre). */
function drawBossExtrasPixi(ar,fl,b,bcol){
  const id=b.bossDef?b.bossDef.id:'';
  const col=hexToNum(bcol);
  if(b.bossTier>0){ /* acessório da variante */
    if(id==='bruto'){ ar.fill({color:col}); ar.rect(-6,-30,16,9); ar.fill(); ar.rect(-6,21,16,9); ar.fill();
      ar.stroke({width:2,color:0xffffff,alpha:.8}); ar.rect(-6,-30,16,9); ar.stroke(); ar.rect(-6,21,16,9); ar.stroke(); }
    else if(id==='fantasma'){ ar.stroke({width:2.4,color:col,alpha:.65}); ar.circle(-13,0,19); ar.stroke();
      ar.stroke({width:1.6,color:0xffffff,alpha:.5}); ar.circle(-20,0,13); ar.stroke(); }
    else if(id==='juggernaut'){ ar.fill({color:col,alpha:.9}); ar.poly([22,-22,42,0,22,22,28,0],true); ar.fill();
      ar.stroke({width:2,color:0xffffff,alpha:.85}); ar.poly([22,-22,42,0,22,22,28,0],true); ar.stroke(); }
    else if(id==='vibora'){ ar.fill({color:col}); ar.circle(-26,0,7); ar.fill(); ar.circle(-36,7,5.4); ar.fill(); ar.circle(-44,15,3.8); ar.fill(); }
    else if(id==='tita'){ ar.fill({color:0x1f2937}); ar.rect(-26,-20,15,8); ar.fill(); ar.rect(-26,12,15,8); ar.fill();
      ar.stroke({width:2,color:col}); ar.rect(-26,-20,15,8); ar.stroke(); ar.rect(-26,12,15,8); ar.stroke(); }
  }
  if(b.phase2){ /* forma da fase 2, por cima da cabeça/corpo (flashG) */
    const shape=b.bossDef?b.bossDef.phase2Shape:'';
    fl.fill({color:col});
    if(shape==='spikes'){ for(let i=0;i<5;i++){ const a=Math.PI*0.72+i*0.39;
      fl.poly([Math.cos(a)*20,Math.sin(a)*20,Math.cos(a)*34,Math.sin(a)*34,Math.cos(a+0.3)*20,Math.sin(a+0.3)*20],true); fl.fill(); } }
    else if(shape==='crown'){ for(let i=-1;i<=1;i++){ fl.poly([2+i*9-4,-8,2+i*9,-22,2+i*9+4,-8],true); fl.fill(); } }
    else if(shape==='plates'){ fl.stroke({width:4,color:col}); fl.arc(0,0,27,-0.9,0.9); fl.stroke();
      fl.stroke({width:2,color:0xffffff,alpha:.8}); fl.arc(0,0,31,-0.7,0.7); fl.stroke(); }
    else if(shape==='tail'){ fl.poly([-18,-6,-34,-20,-24,2],true); fl.fill(); fl.poly([-18,6,-34,20,-24,-2],true); fl.fill(); }
    else if(shape==='mortars'){ fl.fill({color:0x1f2937}); fl.rect(-30,-8,16,7); fl.fill(); fl.rect(-30,2,16,7); fl.fill();
      fl.stroke({width:2,color:col}); fl.rect(-30,-8,16,7); fl.stroke(); fl.rect(-30,2,16,7); fl.stroke(); }
    /* visor da fase 2: faixa larga branca+cor (forma, não só cor) */
    fl.fill({color:0xffffff}); fl.rect(6,-5,4,10); fl.fill();
    fl.fill({color:col}); fl.rect(7,-3.4,2.4,6.8); fl.fill();
  }
}
/* Telegráfia padronizada + poças de veneno, DEPOIS da escuridão (como
   o laser): área vermelha pulsante + anel âmbar que fecha até o
   golpe sair. Mesmo padrão para todos os bosses; no daltonismo a
   borda vira âmbar e o anel interno branco. */
function drawBossTelegraphsPixi(g,ox,oy){
  const cb=game.settings.colorblind;
  const edge=cb?0xfbbf24:0xff3b4e, inner=cb?0xffffff:0xffb020;
  const pulse=.55+.45*Math.sin(performance.now()/70);
  for(const pool of (game.bossPools||[])){
    const a=clamp(pool.ttl/pool.max,0,1);
    g.circle(pool.x+ox,pool.y+oy,pool.r); g.fill({color:0x16a34a,alpha:.20*a+.06});
    g.fill({color:0xa3e635,alpha:.8*a});
    for(let i=0;i<5;i++){ const a2=i*1.7+pool.x*.01;
      g.circle(pool.x+ox+Math.cos(a2)*pool.r*.55,pool.y+oy+Math.sin(a2)*pool.r*.55,4.5); g.fill(); }
    g.circle(pool.x+ox,pool.y+oy,pool.r);
    g.stroke({width:2.6,color:cb?0xa3e635:0x2ee06f,alpha:.5+.4*a});
  }
  for(const b of game.bots){
    if(!b.isBoss||b.dead||!b.tele) continue;
    const t=b.tele, k=1-clamp(t.t/t.total,0,1);
    const area=(x,y,r)=>{
      /* fills primeiro, strokes por último: no Pixi, fill() após
         stroke() pinta também a forma anterior (disco opaco). */
      g.circle(x+ox,y+oy,r); g.fill({color:0x991b1b,alpha:.15+.09*pulse});
      g.circle(x+ox,y+oy,3.4); g.fill({color:edge,alpha:.95});
      g.circle(x+ox,y+oy,r); g.stroke({width:3,color:edge,alpha:.7+.3*pulse});
      g.circle(x+ox,y+oy,r*(1-k)+6); g.stroke({width:2.2,color:inner,alpha:.95});
    };
    if(t.points){ for(const pt of t.points) area(pt.x,pt.y,t.r); }
    else if(t.kind==='dash'||t.kind==='doubleDash'){
      g.stroke({width:2,color:inner,alpha:.7});
      g.moveTo(b.x+ox,b.y+oy); g.lineTo(t.x+ox,t.y+oy); g.stroke();
      area(t.x,t.y,t.r);
    }
    else if(t.kind==='shockwave'){
      g.fill({color:0x991b1b,alpha:.16+.09*pulse}); g.circle(t.x+ox,t.y+oy,t.r); g.fill();
      g.fill({color:0x000000,alpha:.38}); g.circle(t.x+ox,t.y+oy,t.innerR); g.fill();
      g.stroke({width:3,color:edge,alpha:.7+.3*pulse}); g.circle(t.x+ox,t.y+oy,t.r); g.stroke();
      g.stroke({width:2.4,color:inner,alpha:.9}); g.circle(t.x+ox,t.y+oy,t.innerR); g.stroke();
      g.stroke({width:2.2,color:inner,alpha:.95}); g.circle(t.x+ox,t.y+oy,t.innerR+(t.r-t.innerR)*(1-k)); g.stroke();
    }
    else if(t.kind==='charge'||t.kind==='doubleCharge'||t.kind==='ram'){
      const ca=Math.cos(t.ang), sa=Math.sin(t.ang), hw=t.width/2;
      const pts=[b.x-sa*hw+ox,b.y+ca*hw+oy, b.x+ca*t.len-sa*hw+ox,b.y+sa*t.len+ca*hw+oy,
        b.x+ca*t.len+sa*hw+ox,b.y+sa*t.len-ca*hw+oy, b.x+sa*hw+ox,b.y-ca*hw+oy];
      g.fill({color:0x991b1b,alpha:.16+.09*pulse}); g.poly(pts,true); g.fill();
      g.stroke({width:3,color:edge,alpha:.7+.3*pulse}); g.poly(pts,true); g.stroke();
      const d=t.len*k;
      g.stroke({width:3,color:inner,alpha:.95});
      g.moveTo(b.x+ca*d-sa*hw+ox,b.y+sa*d+ca*hw+oy);
      g.lineTo(b.x+ca*d+sa*hw+ox,b.y+sa*d-ca*hw+oy); g.stroke();
    }
    else if(t.kind==='fan'){
      const pts=[b.x+ox,b.y+oy];
      for(let i=0;i<=10;i++){ const a=t.ang-t.half+(2*t.half)*i/10;
        pts.push(b.x+Math.cos(a)*t.len+ox,b.y+Math.sin(a)*t.len+oy); }
      g.fill({color:0x991b1b,alpha:.15+.09*pulse}); g.poly(pts,true); g.fill();
      g.stroke({width:3,color:edge,alpha:.7+.3*pulse}); g.poly(pts,true); g.stroke();
      g.stroke({width:2.2,color:inner,alpha:.95});
      g.moveTo(b.x+ox,b.y+oy); g.arc(b.x+ox,b.y+oy,t.len*(1-k)+10,t.ang-t.half,t.ang+t.half); g.stroke();
    }
    else if(t.kind==='laser'||t.kind==='doubleLaser'){
      /* o laser em si é desenhado logo abaixo; aqui o anel de tempo */
      g.stroke({width:2.6,color:inner,alpha:.95}); g.circle(b.x+ox,b.y+oy,40*(1-k)+8); g.stroke();
      g.stroke({width:2,color:edge,alpha:.8}); g.circle(b.x+ox,b.y+oy,40); g.stroke();
    }
  }
}
function updateBoss(bc,b){
  const bcol=b.bossDef?(b.phase2?b.bossDef.phase2Color:b.bossDef.color):'#ff3b4e';
  const bodyKey='boss|'+bcol;
  if(bc.bodyKey!==bodyKey){
    bc.bodySpr.texture=bossBodyTexture(bcol);
    bc.headSpr.texture=getBossHeadTexture();
    bc.bodyKey=bodyKey;
  }
  bc.rotC.rotation=b.angle;
  const _bs=b.phase2?1.14:(b.bossTier>0?1.05:1); const _bsq=squashScale(b,performance.now()); bc.rotC.scale.set(_bs*_bsq.x,_bs*_bsq.y); // fase 2 cresce; squash ao tomar tiro
  const cloak=b.cloakT>0;
  bc.rotC.alpha=cloak?.28:1;
  bc.c.alpha=1;
  const sh=bc.shadowG; sh.clear();
  sh.fill({color:0x000000,alpha:.5}); sh.ellipse(4,7,30,20); sh.fill();
  bc.bloodG.clear();
  const bo=bc.bootsG; bo.clear(); // as botas do boss já vêm no corpo assado
  const sg=bc.shieldG; sg.clear();
  if(b.shieldT>0){
    sg.stroke({width:3,color:0x22d3ee,alpha:.9}); sg.circle(0,0,36); sg.stroke();
    sg.fill({color:0x22d3ee,alpha:.12}); sg.circle(0,0,36); sg.fill();
    sg.alpha=cloak?.28:1;
  }
  const ar=bc.armsG; ar.clear(); // braços vêm no corpo assado; aqui vão os acessórios da variante
  bc.wSpr.texture=weaponTexture(b.weapon,null);
  bc.wSpr.scale.set(.78/2); bc.wSpr.position.set(15,0);
  const ha=bc.handsG; ha.clear();
  const fl=bc.flashG; fl.clear();
  if(!cloak) drawBossExtrasPixi(ar,fl,b,bcol);
  if(!cloak && b._hitFlashT>performance.now()){ fl.fill({color:0xffffff,alpha:.75}); fl.circle(0,0,23); fl.fill(); }
  if(b.phase2 && !cloak){ /* anel branco com traços da fase 2 (forma além de cor) */
    sg.stroke({width:2.6,color:0xffffff,alpha:.9});
    for(let i=0;i<8;i++){ const a0=i*Math.PI/4+performance.now()/900;
      sg.moveTo(Math.cos(a0)*34,Math.sin(a0)*34); sg.arc(0,0,34,a0,a0+0.42); }
    sg.stroke();
  }
  bc.stunG.clear(); bc.hpG.clear();
  const bmk=bc.markerG; bmk.clear();
  if(b.markT>0){ const mr=34, ma=clamp(b.markT/2500,0,1);
    bmk.stroke({width:2.6,color:0xffffff,alpha:.35+.6*ma}); bmk.poly([0,-mr,mr,0,0,mr,-mr,0],true); bmk.stroke();
    bmk.stroke({width:1.6,color:game.settings.colorblind?0xfbbf24:0xc084fc,alpha:.9*ma}); bmk.poly([0,-mr-4,mr+4,0,0,mr+4,-mr-4,0],true); bmk.stroke();
  }
  if(b.bossTier>0 && !cloak){ /* marcador de variante: losango(s) acima do nome */
    bmk.stroke({width:2.6,color:game.settings.colorblind?0xfbbf24:0xffb020});
    bmk.poly([0,-66,8,-58,0,-50,-8,-58],true); bmk.stroke();
    if(b.bossTier>=2){ bmk.poly([0,-74,6,-68,0,-62,-6,-68],true); bmk.stroke(); }
  }
  bc.stateTxt.visible=false; bc.keyTxt.visible=false; bc.reloadTxt.visible=false;
  setText(bc.nameTxt,'👑 '+(b.displayName||b.bossDef.name)+(b.phase2?' · FASE 2':''),true);
  bc.nameTxt.style.fill=bcol; bc.nameTxt.alpha=cloak?.28:1;
  if(b.stunT>0){ setText(bc.stunTxt,'⚡ ATORDOADO',true); bc.stunTxt.alpha=cloak?.28:1; }
  else bc.stunTxt.visible=false;
  const hp=bc.bossHpG; hp.clear();
  hp.fill({color:0x000000,alpha:.65}); hp.rect(-30,-36,60,6); hp.fill();
  hp.fill({color:hexToNum(game.settings.colorblind?'#fbbf24':'#ff3b4e')}); hp.rect(-30,-36,60*clamp(b.hp/b.maxhp,0,1),6); hp.fill(); // barra de HP do boss em campo: âmbar no modo daltônico (a de bot comum já tinha)
}
/* Torreta Sentinela: base tripé + cabeça giratória + anel de tempo
   restante, tudo num Graphics reutilizado (sem textura nova). */
function updateTurretDraw(){
  const g=turretG; if(!g) return; g.clear();
  const t=game.turret; if(!t) return;
  g.fill({color:0x000000,alpha:.45}); g.ellipse(t.x+3,t.y+5,17,9); g.fill();
  g.stroke({width:3,color:0x713f12}); g.lineCap='round';
  for(let i=0;i<3;i++){ const a=i*TAU/3+0.5; g.moveTo(t.x,t.y); g.lineTo(t.x+Math.cos(a)*16,t.y+Math.sin(a)*16); }
  g.stroke();
  g.fill({color:0x854d0e}); g.circle(t.x,t.y,13); g.fill();
  g.stroke({width:2,color:0x38bdf8}); g.circle(t.x,t.y,13); g.stroke();
  const ca=Math.cos(t.angle), sa=Math.sin(t.angle);
  g.stroke({width:6,color:0x1f2937}); g.moveTo(t.x,t.y); g.lineTo(t.x+ca*24,t.y+sa*24); g.stroke();
  g.fill({color:0xa16207}); g.circle(t.x,t.y,8); g.fill();
  g.fill({color:t.target?0xff3b4e:0x38bdf8}); g.circle(t.x+ca*5,t.y+sa*5,3); g.fill();
  const frac=clamp(t.ttl/t.max,0,1);
  g.stroke({width:3,color:0x000000,alpha:.55}); g.circle(t.x,t.y,19); g.stroke();
  g.stroke({width:3,color:0x38bdf8}); g.moveTo(t.x+19,t.y); g.arc(t.x,t.y,19,-Math.PI/2,-Math.PI/2+frac*TAU); g.stroke();
}
function drawPlayer(){
  if(!appReady || !game.player) return;
  const p=game.player, hpal=effectiveHeroPalette(p.hero||game.selectedHero);
  /* Rastro cinético da Flecha: as imagens-fantasma ficam ATRÁS do corpo,
     desenhadas antes de qualquer coisa do jogador. */
  drawAfterimages();
  const pc=playerC, c=pc.c;
  c.visible=true; c.position.set(p.x,p.y);
  const sh=pc.shadowG; sh.clear();
  sh.fill({color:0x000000,alpha:.45}); sh.ellipse(3,5,p.r+3,p.r-1); sh.fill();
  const ad=pc.adrenG; ad.clear();
  if(p.adrenT>0){ ad.stroke({width:2,color:0x2ee06f,alpha:.7}); ad.circle(0,0,p.r+6+Math.sin(performance.now()/90)*2); ad.stroke(); }
  const pr=pc.protG; pr.clear();
  if(game.spawnProt>0){ pr.stroke({width:2,color:0x22d3ee,alpha:.7}); pr.circle(0,0,p.r+7+Math.sin(performance.now()/120)*2); pr.stroke(); }
  pc.rotC.rotation=p.angle+(p.rollT>0?p.rollT*18:0);
  pc.rotC.alpha=p.camoT>0?.42:(p.rollT>0?.92:1); // camuflado: translúcido p/ o jogador saber que está ativo
  if(p.camoT>0){ const cg=pc.protG; cg.stroke({width:2,color:0xa3e635,alpha:.8});
    for(let i=0;i<4;i++){ const a0=i*Math.PI/2+performance.now()/600; cg.moveTo(Math.cos(a0)*(p.r+8),Math.sin(a0)*(p.r+8)); cg.arc(0,0,p.r+8,a0,a0+0.9); }
    cg.stroke(); }
  const step=Math.sin(p.stepPhase||0)*3.2;
  const bo=pc.bootsG; bo.clear();
  bo.fill({color:0x0d1512}); bo.ellipse(-3,-7.5+step*.4,4.6,3.2); bo.fill(); bo.ellipse(-3,7.5-step*.4,4.6,3.2); bo.fill();
  // porte do herói: Muralha maior, Flecha mais enxuto — o sprite
  // assado (96x96, raio pal.r) é escalado para o raio em campo (vr)
  const vr=p.r*((hpal.r||34)/34);
  const sc=vr/(hpal.r||34);
  const _ht=heroTexture(p.hero||game.selectedHero); if(_ht) pc.bodySpr.texture=_ht;
  const _psq=squashScale(p,performance.now()); pc.bodySpr.scale.set(sc*_psq.x,sc*_psq.y);
  const am=pc.armorG; am.clear();
  if(p.armor>0){ am.stroke({width:2,color:0x22d3ee,alpha:.75}); am.arc(0,0,vr-1.5,-.7,.7); am.stroke(); }
  /* Escudo hexagonal da Muralha: arco frontal de ~110° (3 segmentos com
     folga entre eles), orientado para a mira — substitui o círculo liso.
     As faíscas ao bloquear um tiro já existem em damage() (jogo.js). */
  const sg=pc.shieldG; sg.clear();
  if(p.shieldT>0){
    sg.fill({color:0x22d3ee,alpha:.10}); sg.moveTo(0,0); sg.arc(0,0,vr+10,-0.96,0.96); sg.closePath(); sg.fill();
    sg.stroke({width:6,color:0x22d3ee,alpha:.25}); sg.arc(0,0,vr+10,-0.96,0.96); sg.stroke();
    sg.stroke({width:2.5,color:0xbef2ff,alpha:.95});
    for(const [a0,a1] of [[-0.96,-0.33],[-0.26,0.26],[0.33,0.96]]){
      sg.moveTo(Math.cos(a0)*(vr+10),Math.sin(a0)*(vr+10)); sg.arc(0,0,vr+10,a0,a1);
    }
    sg.stroke();
  }
  const ar=pc.armsG; ar.clear();
  ar.stroke({width:5,color:hexToNum(hpal.torso)}); ar.lineCap='round';
  ar.moveTo(4,-9); ar.lineTo(13,-3.4); ar.moveTo(4,9); ar.lineTo(16,3); ar.stroke();
  // arma atual com recuo: volta alguns px para trás no instante do tiro
  const recT=p.lastShot?clamp(1-(performance.now()-p.lastShot)/90,0,1):0;
  const rec=recT*((WEAPONS[p.weapon]&&WEAPONS[p.weapon].kick)||2)*1.4;
  pc.wSpr.texture=weaponTexture(p.weapon,weaponSkinPalette());
  pc.wSpr.scale.set(.55/2); pc.wSpr.position.set(11-rec,0);
  const ha=pc.handsG; ha.clear();
  ha.fill({color:0xf2c09a}); ha.circle(13,-3.2,3.1); ha.fill(); ha.circle(16,2.8,3.1); ha.fill();
  if(p.reloading>0) pc.reloadTxt.visible=true; else pc.reloadTxt.visible=false;
  const ra=pc.reloadArcG; ra.clear();
  if(p.reloading>0 && p.reloadTotal){ // arco de recarga em volta do personagem: a janela de vulnerabilidade, legível sem olhar o HUD
    const rp=clamp(1-p.reloading/p.reloadTotal,0,1);
    ra.stroke({width:4,color:0x000000,alpha:.55}); ra.circle(0,0,p.r+13); ra.stroke();
    ra.stroke({width:4,color:0xffb020}); ra.arc(0,0,p.r+13,-Math.PI/2,-Math.PI/2+rp*TAU); ra.stroke();
  }
  // retícula (mesma posição do original: coordenadas de tela tratadas
  // como mundo — o comportamento é idêntico ao Canvas 2D)
  const rt=reticleG; rt.clear();
  if(!game.isTouch){
    const mx=game.mouse.x,my=game.mouse.y;
    rt.stroke({width:1.6,color:hexToNum(p.autoTarget?'#ff3b4e':'#ffffff'),alpha:p.autoTarget?.95:.85});
    rt.circle(mx,my,game.player.aiming?7:11); rt.stroke();
    rt.moveTo(mx,my-16); rt.lineTo(mx,my-6); rt.moveTo(mx,my+6); rt.lineTo(mx,my+16);
    rt.moveTo(mx-16,my); rt.lineTo(mx-6,my); rt.moveTo(mx+6,my); rt.lineTo(mx+16,my); rt.stroke();
  }
}
/* Rastro cinético da Flecha: até 6 imagens-fantasma do corpo assado,
   gravadas a cada ~40ms enquanto a Adrenalina ou o rolamento duram.
   Cada uma vive ~300ms e some — o slot é reutilizado (sem alocação
   por frame). O brilho ciano por baixo do fantasma é o que tinge a
   silhueta de azul-ciano sem precisar retintar o sprite. */
function drawAfterimages(){
  if(!game.player || game.player.hero!=='flecha' || typeof game.afterimages==='undefined') return;
  const pal=effectiveHeroPalette('flecha');
  const vr=game.player.r*((pal.r||34)/34), sc=vr/(pal.r||34);
  const tex=heroTexture('flecha'); if(!tex) return; // Pixi ainda não carregou: sem fantasmas neste frame
  for(let i=0;i<afterPool.length;i++){
    const slot=afterPool[i], s=game.afterimages[i];
    if(!s || s.ttl<=0){ slot.c.visible=false; continue; }
    const a=clamp(s.ttl/s.max,0,1)*.25;
    slot.c.visible=true; slot.c.position.set(s.x,s.y); slot.c.rotation=s.angle;
    const g=slot.glow; g.clear();
    g.fill({color:0x22d3ee,alpha:a}); g.ellipse(0,0,game.player.r*1.15,game.player.r*.85); g.fill();
    slot.spr.texture=tex; slot.spr.scale.set(sc); slot.spr.alpha=a;
  }
}

/* ============ SPRITES DE LUZ DO CONE (performance) ============
   A luz difusa do cone era rasterizada TODA FRAME em fatias com gradiente
   radial: 30 fatias do jogador + 18 por bot (com ~16-20 bots, ~360
   preenchimentos de gradiente por frame) + outras 30 fatias de tingimento
   em composite 'overlay'. Em celular intermediário isso derrubava o FPS —
   era o "jogo todo travado" ao jogar pelo navegador (Pages).
   Agora a forma difusa — as MESMAS fatias com smoothstep, sem nenhuma
   linha — é rasterizada UMA VEZ num sprite fora de tela, cacheado por
   (alcance, abertura, cor, intensidade). Por frame, cada cone custa um
   único drawImage girado, que a GPU faz de graça. */
const CONE_SPR_SCALE=0.5; // sprite em meia resolução: a luz é difusa, o upscale não aparece
const coneSpriteCache={};
/* Quantização do cone: o fechamento gradual da mira (aimBlend) varia
   range/half CONTINUAMENTE, e o dedo no meio curso cruza o limiar de
   aiming o tempo todo — com a chave fina antiga, quase todo frame
   assava um sprite novo + upload de textura nunca destruída: FPS
   caindo progressivamente até travar. Agora range/half caem em faixas
   (24px / 0,03 rad): a varredura inteira do blend usa meia dúzia de
   sprites cacheados, e quem desenha estica o sprite para o alcance
   exato (spr._bakeRange). Visual idêntico: a luz é difusa. */
function coneSprite(range,half,rgb,peak){
  const rq=Math.max(48,Math.round(range/24)*24), hq=Math.round(half/0.03)*0.03;
  const key=rq+'|'+Math.round(hq*1000)+'|'+rgb+'|'+Math.round(peak*100);
  let spr=coneSpriteCache[key];
  if(spr) return spr;
  const keys=Object.keys(coneSpriteCache);
  if(keys.length>=48){ const oldSpr=coneSpriteCache[keys[0]]; delete coneSpriteCache[keys[0]];
    const oldTex=coneTexCache.get(oldSpr); if(oldTex){ try{ oldTex.destroy(true); }catch(e){} } }
  range=rq; half=hq;
  const R=Math.max(24,range*CONE_SPR_SCALE), S=Math.ceil(R*2);
  spr=document.createElement('canvas'); spr.width=S; spr.height=S;
  const g2=spr.getContext('2d'), c=S/2;
  const grad=g2.createRadialGradient(c,c,4,c,c,R);
  grad.addColorStop(0,'rgba('+rgb+','+peak+')');
  grad.addColorStop(.45,'rgba('+rgb+','+(peak*.66)+')');
  grad.addColorStop(.72,'rgba('+rgb+','+(peak*.34)+')');
  grad.addColorStop(.9,'rgba('+rgb+','+(peak*.12)+')');
  grad.addColorStop(1,'rgba('+rgb+',0)');
  g2.fillStyle=grad;
  const slices=44, step=(half*2)/slices;
  for(let i=0;i<slices;i++){
    const aC=-half+step*(i+.5);
    const u=Math.abs(aC)/half; // 0 = eixo do cone → 1 = lateral
    let f=1;
    if(u>0.55){ const t=(u-0.55)/0.45; f=1-(t*t*(3-2*t)); } // smoothstep até 0 na lateral
    if(f<=0.01) continue;
    g2.globalAlpha=f;
    g2.beginPath(); g2.moveTo(c,c); g2.arc(c,c,R,aC-step*0.6,aC+step*0.6); g2.closePath(); g2.fill();
  }
  g2.globalAlpha=1;
  spr._bakeRange=rq;
  coneSpriteCache[key]=spr;
  return spr;
}
function drawConeSprite(g2,spr,sx,sy,range,angle){
  g2.save(); g2.translate(sx,sy); g2.rotate(angle);
  g2.drawImage(spr,-range,-range,range*2,range*2);
  g2.restore();
}
/* Escuridão + cones de tiro (visão = cone da arma, sem lanterna) —
   VERSÃO PIXI: em vez do canvas `dark` com destination-out, a cena de
   escuridão (retângulo escuro + blobs/cones com blend ERASE) é
   renderizada numa RenderTexture e exibida como Sprite sobre o mundo.
   O blob suave tem os mesmos stops do `cut` original (alpha forte no
   centro, .75x a 65%, 0 na borda), então cada corte equivale ao
   gradiente radial de antes — só que na GPU, sem gradiente por frame. */
function drawDarkness(shx,shy){
  if(!appReady) return;
  const ox=-game.cam.x+shx, oy=-game.cam.y+shy;
  const bg=darkBgG; bg.clear();
  bg.fill({color:0x020307, alpha: hasModifier('dark') ? 0.988 : 0.965});
  bg.rect(0,0,game.W,game.H); bg.fill();
  let ei=0, mi=0;
  // Recorta um sprite de luz pelo polígono de visibilidade (mundo);
  // a máscara é desenhada em coords de mundo e deslocada p/ a tela.
  const applyMask=(spr,pts)=>{
    const g=darkMaskPool[mi++];
    if(!g || !pts || pts.length<6){ spr.mask=null; if(g){ g.clear(); g.visible=false; } return; }
    g.visible=true;
    g.clear(); g.poly(pts); g.fill({color:0xffffff});
    g.position.set(ox,oy);
    spr.mask=g;
  };
  const erase=(x,y,r,a,pts)=>{
    const s=darkErasePool[ei++]; if(!s) return;
    s.visible=true; s.position.set(x,y); s.scale.set((r*2)/SOFT_SIZE); s.alpha=a;
    applyMask(s,pts||null);
  };
  let ci=0;
  const eraseCone=(x,y,range,half,angle,peak,pts)=>{
    const s=darkConePool[ci++]; if(!s) return;
    const spr=coneSprite(range,half,'0,0,0',peak);
    s.texture=coneTexture(spr);
    s.visible=true; s.position.set(x,y); s.rotation=angle; s.scale.set(2*range/(spr._bakeRange||range));
    applyMask(s,pts||null);
  };
  let vi=0;
  const visPts=(x,y,range,angle,half)=>visibilityPolygon(x,y,range,angle,half,_visPtsPool[vi++%_visPtsPool.length]);
  // visão ao redor do jogador (curta, em todas as direções)
  _playerConePts.length=0;
  if(game.player){
    const surround=hasModifier('dark')?62:86;
    erase(game.player.x+ox,game.player.y+oy,surround,.96,
      visPts(game.player.x,game.player.y,surround,0,Math.PI));
    // cone de tiro do jogador — forma e alcance da arma equipada
    const pc=playerCone();
    visibilityPolygon(game.player.x,game.player.y,pc.range,game.player.angle,pc.half,_playerConePts);
    eraseCone(game.player.x+ox,game.player.y+oy,pc.range,pc.half,game.player.angle,1,_playerConePts);
  }
  // cones de tiro dos bots — cada um com a forma da arma dele, também
  // ocluídos; bot longe da tela não apaga escuridão nenhuma (culling:
  // visual idêntico, sem gastar polígono/máscara à toa)
  for(const b of game.bots){ if(b.dead)continue;
    const bc=(typeof botCone==='function')?botCone(b):coneFor(b.weapon,false); // disjuntor desligado encolhe o cone visível do bot
    const sx=b.x+ox, sy=b.y+oy, reach=Math.max(bc.range,90);
    if(sx<-reach||sy<-reach||sx>game.W+reach||sy>game.H+reach) continue;
    if(b.isBoss && b.cloakT>0){ erase(sx,sy,34,.35,visPts(b.x,b.y,34,0,Math.PI)); continue; } // Fantasma camuflada quase some no escuro
    const surround=b.isBoss?74:58;
    erase(sx,sy,surround,.85,visPts(b.x,b.y,surround,0,Math.PI));
    eraseCone(sx,sy,bc.range,bc.half,b.angle,.92,visPts(b.x,b.y,bc.range,b.angle,bc.half));
  }
  // clarões e brilhos
  for(const f of game.flashes){ const s=f.r*(f.ttl/f.max); erase(f.x+ox,f.y+oy,s,.95); }
  for(const p of game.pickups) erase(p.x+ox,p.y+oy,40,.55);
  if(game.extract) erase(game.extract.x+ox,game.extract.y+oy,120,.8);
  if(game.hostage) erase(game.hostage.x+ox,game.hostage.y+oy,52,.6);
  if(game.defendPoint) erase(game.defendPoint.x+ox,game.defendPoint.y+oy,95,.75);
  for(const ci2 of game.collectItems){ if(!ci2.taken) erase(ci2.x+ox,ci2.y+oy,46,.6); }
  for(const c of (typeof game.lootCrates!=='undefined'?game.lootCrates:[])){ if(!c.opened) erase(c.x+ox,c.y+oy,52,.62); }
  // painéis táticos têm uma luzinha própria: dá para achar o disjuntor e
  // a tubulação no escuro sem revelar mais nada ao redor
  for(const p of (typeof game.mapProps!=='undefined'?game.mapProps:[])){ erase(p.x+ox,p.y+oy,p.type==='breaker'?44:36,.6); }
  // A porta trancada também tem uma luzinha própria: dá para achar a
  // sala no escuro sem revelar o que tem dentro.
  if(typeof game.lockedRoom!=='undefined' && game.lockedRoom && !game.lockedRoom.opened){ const d=game.lockedRoom.door; erase(d.x+d.w/2+ox,d.y+d.h/2+oy,64,.6); }
  if(typeof game.gates!=='undefined') for(const gt of game.gates){ if(!gt.opened) erase(gt.x+ox,gt.y+oy,72,.6); }
  // Rua à Noite: postes acesos criam bolsões de luz fixos no mapa
  if(game.currentMapId==='rua'){ for(let lx=420; lx<game.WORLD.w; lx+=760) for(let ly=300; ly<game.WORLD.h; ly+=620){ erase(lx+ox,ly+oy,120,.5); } }
  // Laboratório: luz fria fraca no corredor central
  if(game.currentMapId==='lab'){ erase(game.WORLD.w/2+ox,game.WORLD.h/2+oy,170,.28); }
  for(let i=ei;i<darkErasePool.length;i++){ darkErasePool[i].visible=false; darkErasePool[i].mask=null; }
  for(let i=ci;i<darkConePool.length;i++){ darkConePool[i].visible=false; darkConePool[i].mask=null; }
  // Máscaras não usadas neste frame (ex.: bot que morreu e saiu do
  // desenho) são apagadas e escondidas: uma máscara Graphics
  // desanexada do sprite pode voltar a ser desenhada como polígono
  // branco sólido na tela (artefato visto no celular ao matar bot).
  for(let i=mi;i<darkMaskPool.length;i++){ darkMaskPool[i].clear(); darkMaskPool[i].visible=false; }
  app.renderer.render(darkScene,{renderTexture:darkRT, clear:true});
  darkSpr.visible=true;
}
/* Memória visual do cenário: FORA do cone o mapa continua escuro, mas
   paredes e coberturas ganham um contorno fraco para o jogador navegar
   sem tentativa e erro. Só geometria estática — inimigos, pickups e
   qualquer coisa viva continuam invisíveis fora do cone.
   VERSÃO PIXI: o memoryCache vira Sprite na camada memLayer (acima da
   escuridão); a posição da camada já é a da câmera (draw()). */
function drawMemoryOutlines(shx,shy){
  if(!appReady) return;
  memSpr.visible=!!memTex;
}
/* Efeitos de tela (DEPOIS da escuridão, como no original): luz do visor
   no escuro, tingimento quente do cone (blend OVERLAY) e laser do boss. */
function updateScreenFx(ox,oy){
  if(game.player && !game.player.dead && typeof heroVisorColor==='function'){
    const vc=heroVisorColor(game.player.hero||game.selectedHero);
    const vx=game.player.x+ox+Math.cos(game.player.angle)*7, vy=game.player.y+oy+Math.sin(game.player.angle)*7;
    visorGlowSpr.visible=true; visorGlowSpr.position.set(vx,vy); visorGlowSpr.tint=hexToNum(vc); visorGlowSpr.alpha=.5; visorGlowSpr.scale.set(36/SOFT_SIZE);
    visorDotSpr.visible=true; visorDotSpr.position.set(vx,vy); visorDotSpr.tint=hexToNum(vc); visorDotSpr.alpha=.9; visorDotSpr.scale.set(5.2/SOFT_SIZE);
  } else { visorGlowSpr.visible=false; visorDotSpr.visible=false; }
  if(game.player){
    const pc=playerCone();
    const coneOp=(typeof game.settings!=='undefined' && typeof game.settings.coneOpacity==='number')?game.settings.coneOpacity:.55;
    const pulse=game.conePulseT>0?clamp(game.conePulseT/300,0,1):0; // pulso curto quando um inimigo ENTRA no cone
    const locked=!!(game.player.autoTarget && !game.player.autoTarget.dead);
    const baseA=0.02+coneOp*0.07+pulse*0.05+(locked?0.02:0);
    const tintConeSpr=coneSprite(pc.range,pc.half, locked?'255,170,150':'255,205,130', .55);
    tintSpr.texture=coneTexture(tintConeSpr);
    tintSpr.visible=true; tintSpr.position.set(game.player.x+ox,game.player.y+oy); tintSpr.rotation=game.player.angle; tintSpr.scale.set(2*pc.range/(tintConeSpr._bakeRange||pc.range));
    tintSpr.alpha=clamp(baseA*1.35,0,.22);
    if(tintMaskG && _playerConePts && _playerConePts.length>=6){
      tintMaskG.visible=true;
      tintMaskG.clear(); tintMaskG.poly(_playerConePts); tintMaskG.fill({color:0xffffff});
      tintMaskG.position.set(ox,oy); tintSpr.mask=tintMaskG;
    } else { tintSpr.mask=null; if(tintMaskG){ tintMaskG.clear(); tintMaskG.visible=false; } }
  } else { tintSpr.visible=false; tintSpr.mask=null; if(tintMaskG){ tintMaskG.clear(); tintMaskG.visible=false; } }
  // LASER DO BOSS SNIPER (Fantasma): desenhado DEPOIS da escuridão
  // (em coordenadas de tela), senão a escuridão o esconderia — e o
  // jogador precisa VÊ-LO para rolar no timing certo. Linha fina
  // vermelha pulsante na direção travada, com brilho e ponto na boca.
  const lg=laserG; lg.clear();
  drawBossTelegraphsPixi(lg,ox,oy);
  for(const b of game.bots){
    if(b.isBoss && !b.dead && b.laserT>0){
      const a=b.laserAng||b.angle, len=720;
      const lp=.45+Math.sin(performance.now()/60)*.3;
      lg.stroke({width:2,color:0xff3b4e,alpha:lp});
      lg.moveTo(b.x+ox,b.y+oy); lg.lineTo(b.x+Math.cos(a)*len+ox, b.y+Math.sin(a)*len+oy); lg.stroke();
      lg.stroke({width:7,color:0xff3b4e,alpha:.16});
      lg.moveTo(b.x+ox,b.y+oy); lg.lineTo(b.x+Math.cos(a)*len+ox, b.y+Math.sin(a)*len+oy); lg.stroke();
      lg.fill({color:0xff3b4e}); lg.circle(b.x+Math.cos(a)*30+ox, b.y+Math.sin(a)*30+oy, 4); lg.fill();
    }
  }
}


/* ============ MINI-MAPA AO VIVO (HUD) ============
   Redesenhado no intervalo do HUD (200ms), translúcido, sem
   revelar patrulha: inimigo só ganha marcador depois de visto
   no cone (memória ~6s). Detalhes: docs/decisoes.md. */
let _mmCtx=null;
function drawMinimap(){
  const cv=document.getElementById('minimap'); if(!cv) return;
  const show = game.settings.minimap!==false && game.state==='play' && game.player && !game.player.dead && game.WORLD && game.WORLD.w>0 && game.WORLD.h>0;
  if(!show){
    if(cv.style.display!=='none'){ cv.style.display='none'; if(_mmCtx) _mmCtx.clearRect(0,0,cv.width,cv.height); }
    return;
  }
  if(cv.style.display!=='block') cv.style.display='block';
  if(!_mmCtx) _mmCtx=cv.getContext('2d');
  const g=_mmCtx, S=cv.width, pad=5, now=performance.now();
  const sc=Math.min((S-pad*2)/game.WORLD.w,(S-pad*2)/game.WORLD.h);
  const ox=(S-game.WORLD.w*sc)/2, oy=(S-game.WORLD.h*sc)/2;
  const X=x=>ox+x*sc, Y=y=>oy+y*sc;
  g.clearRect(0,0,S,S);
  g.fillStyle='rgba(5,8,13,.55)'; g.fillRect(0,0,S,S);
  // paredes simplificadas + caixas (só geometria estática, translúcida)
  g.fillStyle='rgba(165,200,235,.5)';
  for(const w of game.walls) g.fillRect(X(w.x),Y(w.y),Math.max(1,w.w*sc),Math.max(1,w.h*sc));
  g.fillStyle='rgba(56,120,246,.55)';
  for(const z of game.shadowZones||[]) g.fillRect(X(z.x),Y(z.y),Math.max(2,z.w*sc),Math.max(2,z.h*sc));
  g.fillStyle='rgba(255,205,105,.28)';
  for(const c of game.crates) g.fillRect(X(c.x),Y(c.y),Math.max(1,c.w*sc),Math.max(1,c.h*sc));
  // exploração: geometria só onde o jogador já esteve perto (véu no resto)
  if(game.explored && game.explored.size){
    const EC=160;
    g.fillStyle='rgba(2,4,8,.88)';
    for(let cy=0;cy*EC<game.WORLD.h;cy++) for(let cx=0;cx*EC<game.WORLD.w;cx++){
      if(game.explored.has(cx+','+cy)) continue;
      g.fillRect(X(cx*EC),Y(cy*EC),EC*sc+1,EC*sc+1);
    }
  }
  // áreas ainda bloqueadas: véu escuro + portão ciano marcado
  if(typeof game.zones!=='undefined') for(const z of game.zones){
    if(z.unlocked) continue;
    g.fillStyle='rgba(2,4,8,.62)'; g.fillRect(X(0),Y(z.y0),game.WORLD.w*sc,(z.y1-z.y0)*sc);
  }
  if(typeof game.gates!=='undefined') for(const gt of game.gates){
    if(gt.opened) continue;
    g.fillStyle='#22d3ee'; g.fillRect(X(gt.wall.x),Y(gt.wall.y)-1,Math.max(3,gt.wall.w*sc),3);
  }
  // objetivo da missão (só o que existe na missão atual)
  if(game.hostage && !game.hostage.rescued){ g.fillStyle='#e07b39'; g.beginPath(); g.arc(X(game.hostage.x),Y(game.hostage.y),3.4,0,TAU); g.fill(); }
  if(game.defendPoint && game.missionPhase!=='extract'){ g.strokeStyle='#ffb020'; g.lineWidth=1.6; g.beginPath(); g.arc(X(game.defendPoint.x),Y(game.defendPoint.y),4,0,TAU); g.stroke(); }
  for(const ci of game.collectItems){ if(ci.taken) continue; g.fillStyle='#ffb020'; g.fillRect(X(ci.x)-2,Y(ci.y)-2,4,4); }
  // extração — SÓ quando já existe (objetivo/boss cumprido)
  if(game.extract){
    const pulse=1+Math.sin(now/280)*.12;
    g.strokeStyle='rgba(46,224,111,.95)'; g.lineWidth=2;
    g.beginPath(); g.arc(X(game.extract.x),Y(game.extract.y),5*pulse,0,TAU); g.stroke();
    g.fillStyle='#2ee06f'; g.beginPath(); g.arc(X(game.extract.x),Y(game.extract.y),2.2,0,TAU); g.fill();
  }
  // inimigos: só os JÁ VISTOS — marcador com memória curta (~6s)
  const enemyCol = game.settings.colorblind ? '#fbbf24' : '#ff3b4e';
  for(const b of game.bots){
    if(b.dead) continue;
    if(typeof enemyInView==='function' && enemyInView(b)) b._mmSeen=now;
    const age=now-(b._mmSeen||0);
    if(age>6000) continue;
    g.globalAlpha = age<4000 ? .95 : Math.max(.15, .95*(1-(age-4000)/2000));
    if(b.isBoss){
      g.fillStyle=game.settings.colorblind?'#ffffff':'#ffb020'; g.beginPath(); g.arc(X(b.x),Y(b.y),5,0,TAU); g.fill();
      g.strokeStyle=enemyCol; g.lineWidth=1.6; g.beginPath(); g.arc(X(b.x),Y(b.y),5,0,TAU); g.stroke();
    } else {
      g.fillStyle=enemyCol; g.beginPath(); g.arc(X(b.x),Y(b.y),3,0,TAU); g.fill();
    }
    g.globalAlpha=1;
  }
  // jogador: ponto verde + risca curta na direção da mira
  const px=X(game.player.x), py=Y(game.player.y), pcol= game.settings.colorblind ? '#38bdf8' : '#2ee06f';
  g.strokeStyle=pcol; g.lineWidth=1.8;
  g.beginPath(); g.moveTo(px,py); g.lineTo(px+Math.cos(game.player.angle)*9, py+Math.sin(game.player.angle)*9); g.stroke();
  g.fillStyle=pcol; g.beginPath(); g.arc(px,py,3.4,0,TAU); g.fill();
  g.strokeStyle='rgba(255,255,255,.85)'; g.lineWidth=1; g.beginPath(); g.arc(px,py,3.4,0,TAU); g.stroke();
}


export { buildWorldCache, blitWorldCache, draw, drawDarkness, drawMemoryOutlines, roundRect, drawAgent, drawPlayer, coneSprite, drawConeSprite, drawMinimap };
Object.assign(globalThis,{buildWorldCache,blitWorldCache,draw,drawDarkness,drawMemoryOutlines,roundRect,drawAgent,drawPlayer,coneSprite,drawConeSprite,drawMinimap});
