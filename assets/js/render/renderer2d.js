/* Last Echo — RENDER (render/renderer.js): pipeline de renderização em
   camadas — chão cacheado (worldCache) → loots/corpos → entidades →
   máscara de cone (escuridão + sprite difuso, sem linhas) → partículas e
   textos do canvas. A memória de cenário fora do cone usa cache próprio
   em meia resolução. */
import { game } from '../store.js';
import { visibilityPolygon } from '../engine/physics.js';
import { FX_SHEETS, fxFrameIndex, fxFrameRect } from './fx-sprites.js';
import { squashScale } from '../engine/juice.js';
import { ITEM_ART, lootPlateColor, lootOpenProgress } from './item-art.js';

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
const fxImgCache={}; // folhas de efeito pixel já pedidas (fx-sprites.js)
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
}
/* Recorte da viewport (com margem p/ o tremor de câmera) de um cache do
   tamanho do mundo, já dentro do contexto traduzido p/ coordenadas do mundo. */
function blitWorldCache(cache,scale){
  const mx=40;
  const sx=clamp(Math.floor(game.cam.x)-mx,0,game.WORLD.w-1), sy=clamp(Math.floor(game.cam.y)-mx,0,game.WORLD.h-1);
  const sw=clamp(Math.ceil(game.W+mx*2),1,game.WORLD.w-sx), sh=clamp(Math.ceil(game.H+mx*2),1,game.WORLD.h-sy);
  game.ctx.drawImage(cache, sx*scale, sy*scale, sw*scale, sh*scale, sx, sy, sw, sh);
}

/* ============ RENDER ============ */
/* Frustum culling simples: fora da viewport (+80px de margem) a entidade
   nem entra no canvas — evita chamadas de desenho fora da tela. */
function inView(x,y,m){ const mm=(typeof m==='number')?m:80; return x>=game.cam.x-mm && x<=game.cam.x+game.W+mm && y>=game.cam.y-mm && y<=game.cam.y+game.H+mm; }
function draw(){
  game.ctx.clearRect(0,0,game.W,game.H);
  const _shk=game.cam.shake*(typeof game.settings.motion==='number'?game.settings.motion:1); const shx=rand(-_shk,_shk), shy=rand(-_shk,_shk);
  const ox=-game.cam.x+shx, oy=-game.cam.y+shy;
  game.ctx.save(); game.ctx.translate(ox,oy);
  // cenário estático (chão, detalhes, grade, paredes e coberturas):
  // recorte da viewport do cache rasterizado 1x por missão — nada de
  // redesenhar o piso e as paredes primitiva por primitiva por frame.
  if(worldCache && worldCache.width===game.WORLD.w && worldCache.height===game.WORLD.h) blitWorldCache(worldCache,1);
  else { game.ctx.fillStyle=mapTheme().floor; game.ctx.fillRect(game.cam.x-40,game.cam.y-40,game.W+80,game.H+80); }
  // ondas dos passos: anéis fracos na posição de quem anda por perto
  for(const d of game.decoys||[]){ game.ctx.fillStyle='#7dd7f5'; game.ctx.beginPath(); game.ctx.arc(d.x,d.y,6,0,TAU); game.ctx.fill();
    game.ctx.strokeStyle='rgba(125,215,245,.5)'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(d.x,d.y,12+((4200-d.ttl)%900)/900*26,0,TAU); game.ctx.stroke(); }
  for(const r of game.footstepRipples){ const a=clamp(r.ttl/r.max,0,1)*.4; game.ctx.strokeStyle='rgba(125,215,245,'+a+')'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(r.x,r.y,r.r,0,TAU); game.ctx.stroke(); }
  // caixas de loot: caixote militar verde-oliva (tampa com moldura
  // rebaixada, fechos cinza, placa frontal na cor do conteúdo,
  // argola lateral e pés) — desenho próprio, paridade com o Pixi.
  for(const c of game.lootCrates){ if(!inView(c.x,c.y)) continue; const bobY=c.opened?0:Math.sin(c.bob)*1.6;
    const ctx=game.ctx, open=lootOpenProgress(c,performance.now());
    ctx.save(); ctx.translate(c.x,c.y+bobY);
    ctx.fillStyle='rgba(0,0,0,.5)'; ctx.beginPath(); ctx.ellipse(0,17,23,6,0,0,TAU); ctx.fill();
    if(!c.opened){ const pulse=.55+Math.sin(c.bob*1.6)*.3;
      ctx.strokeStyle='rgba(255,200,80,'+pulse+')'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,27+Math.sin(c.bob*1.6)*2,0,TAU); ctx.stroke(); }
    ctx.globalAlpha=c.opened?(.45+.55*(1-open))*.75:1;
    // pés
    ctx.fillStyle='#141a0e'; ctx.fillRect(-18,13,8,4); ctx.fillRect(10,13,8,4);
    // corpo/frente
    ctx.fillStyle=ITEM_ART.oliveBody; roundRect(-22,-4,44,19,3); ctx.fill();
    ctx.strokeStyle=ITEM_ART.oliveLine; ctx.lineWidth=1.6; roundRect(-22,-4,44,19,3); ctx.stroke();
    ctx.strokeStyle='rgba(0,0,0,.35)'; ctx.lineWidth=1.2; roundRect(-18,0,36,12,2); ctx.stroke();
    // interior escuro aparece conforme a tampa levanta
    if(open>0){ ctx.fillStyle=ITEM_ART.oliveDark; roundRect(-20,-6-open*3,40,7,2); ctx.fill(); }
    // argola lateral direita
    ctx.strokeStyle='#1c222b'; ctx.lineWidth=2.4; ctx.beginPath(); ctx.arc(19,6,4.2,0,TAU); ctx.stroke();
    // placa frontal na cor do conteúdo/raridade
    ctx.fillStyle=c.opened?'#6b7280':lootPlateColor(c,RARITIES); roundRect(-10,2.5,20,9,1.5); ctx.fill();
    ctx.strokeStyle='rgba(0,0,0,.45)'; ctx.lineWidth=1; roundRect(-10,2.5,20,9,1.5); ctx.stroke();
    // tampa (levanta e recua ao abrir)
    ctx.save(); ctx.translate(0,-open*9);
    ctx.fillStyle=ITEM_ART.oliveTop; roundRect(-22,-19,44,16,3); ctx.fill();
    ctx.strokeStyle=ITEM_ART.oliveLine; ctx.lineWidth=1.6; roundRect(-22,-19,44,16,3); ctx.stroke();
    ctx.fillStyle=ITEM_ART.oliveLid; roundRect(-16,-16,32,10,2); ctx.fill();
    ctx.strokeStyle='rgba(0,0,0,.4)'; ctx.lineWidth=1.4; roundRect(-16,-16,32,10,2); ctx.stroke();
    ctx.fillStyle=ITEM_ART.oliveTop;
    for(const nx of [-19,-3,13]) ctx.fillRect(nx,-17.5,6,3);
    // fechos metálicos sobre a emenda tampa/corpo
    for(const lx of [-16,10]){ ctx.fillStyle=ITEM_ART.metal; roundRect(lx,-8,6,10,1.5); ctx.fill();
      ctx.strokeStyle='#22282f'; ctx.lineWidth=1; roundRect(lx,-8,6,10,1.5); ctx.stroke();
      ctx.fillStyle=ITEM_ART.metalDark; ctx.fillRect(lx+1,-3,4,2); }
    ctx.restore();
    ctx.globalAlpha=1;
    ctx.fillStyle=c.opened?'#9aa3ad':'#ffe9a8'; ctx.font='700 8px "Chakra Petch"'; ctx.textAlign='center';
    ctx.fillText(c.opened?'ABERTA':'LOOT',0,26);
    ctx.restore(); }
  // objetos táticos do mapa: disjuntores (amarelo = ligado, vermelho
  // piscando = ala apagada) e tubulações/extintores de vapor
  if(typeof game.mapProps!=='undefined') for(const p of game.mapProps){
    if(!inView(p.x,p.y)) continue;
    game.ctx.save(); game.ctx.translate(p.x,p.y);
    game.ctx.fillStyle='rgba(0,0,0,.45)'; game.ctx.beginPath(); game.ctx.ellipse(0,10,14,5,0,0,TAU); game.ctx.fill();
    if(p.type==='breaker'){
      const off=p.offUntil>performance.now();
      game.ctx.fillStyle= off?'#3f1d1d':'#2a2410'; roundRect(-13,-15,26,30,4); game.ctx.fill();
      game.ctx.strokeStyle= off?'#ff3b4e':'#ffb020'; game.ctx.lineWidth=1.8; roundRect(-13,-15,26,30,4); game.ctx.stroke();
      game.ctx.fillStyle= off?'#ff3b4e':'#ffd27a'; game.ctx.font='900 15px Inter'; game.ctx.textAlign='center';
      game.ctx.fillText('⚡',0,2);
      game.ctx.font='700 7.5px "Chakra Petch"'; game.ctx.fillText(off?'APAGADO':'DISJUNTOR',0,26);
      if(off){ game.ctx.strokeStyle='rgba(255,59,78,.35)'; game.ctx.lineWidth=1.5; game.ctx.beginPath(); game.ctx.arc(0,0,430*.18,0,TAU); game.ctx.stroke(); }
    } else {
      const cooling=p.coolUntil>performance.now();
      game.ctx.fillStyle= cooling?'#233043':'#3d2f16'; roundRect(-11,-13,22,26,5); game.ctx.fill();
      game.ctx.strokeStyle= cooling?'#5b7ba5':'#ffb020'; game.ctx.lineWidth=1.7; roundRect(-11,-13,22,26,5); game.ctx.stroke();
      game.ctx.fillStyle='#e8eef6'; game.ctx.font='900 12px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('💨',0,1);
      game.ctx.fillStyle= cooling?'#8fb6dd':'#ffd27a'; game.ctx.font='700 7.5px "Chakra Petch"'; game.ctx.fillText('VAPOR',0,23);
    }
    game.ctx.restore();
  }
  // extração
  if(game.extract){ const pulse=1+Math.sin(performance.now()/300)*.06;
    game.ctx.strokeStyle='#2ee06f'; game.ctx.lineWidth=3; game.ctx.beginPath(); game.ctx.arc(game.extract.x,game.extract.y,game.extract.r*pulse,0,TAU); game.ctx.stroke();
    game.ctx.fillStyle='rgba(46,224,111,.12)'; game.ctx.beginPath(); game.ctx.arc(game.extract.x,game.extract.y,game.extract.r*pulse,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='#2ee06f'; game.ctx.font='700 26px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('⬆',game.extract.x,game.extract.y+9);
    game.ctx.font='700 12px "Chakra Petch"'; game.ctx.fillText('EXTRAÇÃO',game.extract.x,game.extract.y+game.extract.r+18); }
  // pickups
  for(const p of game.pickups){ if(!inView(p.x,p.y)) continue; const bobY=Math.sin(p.bob)*3;
    game.ctx.save(); game.ctx.translate(p.x,p.y+bobY);
    game.ctx.fillStyle='rgba(0,0,0,.45)'; game.ctx.beginPath(); game.ctx.ellipse(0,10,13,5,0,0,TAU); game.ctx.fill();
    // itens no chão na mesma linguagem militar: caixa oliva,
    // fechos cinza e placa/etiqueta na cor do tipo (forma codifica
    // junto da cor — cruz, chevron, balas — p/ o modo daltônico)
    if(p.kind==='medkit'){ const ctx=game.ctx;
      ctx.fillStyle='#141a0e'; ctx.fillRect(-11,9,6,3); ctx.fillRect(5,9,6,3);
      ctx.fillStyle=ITEM_ART.oliveBody; roundRect(-14,-6,28,17,3); ctx.fill();
      ctx.strokeStyle=ITEM_ART.oliveLine; ctx.lineWidth=1.5; roundRect(-14,-6,28,17,3); ctx.stroke();
      ctx.fillStyle=ITEM_ART.oliveTop; roundRect(-14,-13,28,9,3); ctx.fill();
      ctx.strokeStyle=ITEM_ART.oliveLine; roundRect(-14,-13,28,9,3); ctx.stroke();
      ctx.fillStyle=ITEM_ART.metal; ctx.fillRect(-11,-7,4,6); ctx.fillRect(7,-7,4,6);
      ctx.fillStyle='#e8eef6'; roundRect(-8,-2,16,11,2); ctx.fill();
      ctx.fillStyle='#ff3b4e'; ctx.fillRect(-2,-0.5,4,8); ctx.fillRect(-5,1.5,10,4); }
    else if(p.kind==='armor'){ const ctx=game.ctx;
      ctx.fillStyle=ITEM_ART.oliveBody; roundRect(-13,-13,26,25,5); ctx.fill();
      ctx.strokeStyle=ITEM_ART.oliveLine; ctx.lineWidth=1.5; roundRect(-13,-13,26,25,5); ctx.stroke();
      ctx.fillStyle=ITEM_ART.oliveDark; ctx.fillRect(-13,-13,7,9); ctx.fillRect(6,-13,7,9);
      ctx.strokeStyle='rgba(0,0,0,.4)'; ctx.lineWidth=1.2; roundRect(-9,-8,18,16,3); ctx.stroke();
      ctx.strokeStyle='#22d3ee'; ctx.lineWidth=3; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(-6,-3); ctx.lineTo(0,3); ctx.lineTo(6,-3); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-6,3); ctx.lineTo(0,9); ctx.lineTo(6,3); ctx.stroke();
      ctx.fillStyle=ITEM_ART.metal; ctx.fillRect(-13,1,3,5); ctx.fillRect(10,1,3,5); }
    else if(p.kind==='ammo'){ const ctx=game.ctx;
      ctx.fillStyle='#141a0e'; ctx.fillRect(-12,8,6,3); ctx.fillRect(6,8,6,3);
      ctx.fillStyle=ITEM_ART.oliveBody; roundRect(-15,-4,30,14,3); ctx.fill();
      ctx.strokeStyle=ITEM_ART.oliveLine; ctx.lineWidth=1.5; roundRect(-15,-4,30,14,3); ctx.stroke();
      ctx.fillStyle=ITEM_ART.oliveTop; roundRect(-15,-11,30,9,3); ctx.fill();
      ctx.strokeStyle=ITEM_ART.oliveLine; roundRect(-15,-11,30,9,3); ctx.stroke();
      ctx.fillStyle=ITEM_ART.metal; ctx.fillRect(-12,-5,4,6); ctx.fillRect(8,-5,4,6);
      ctx.fillStyle=ITEM_ART.brass; roundRect(-8,1,16,6,1.5); ctx.fill();
      ctx.fillStyle=ITEM_ART.brassLight;
      for(let bx=-6;bx<=6;bx+=4){ ctx.beginPath(); ctx.moveTo(bx,1); ctx.lineTo(bx+1.6,-3); ctx.lineTo(bx+3.2,1); ctx.closePath(); ctx.fill(); } }
    else { // arma no chão: estojo militar oliva + miniatura + nome, placa na cor da raridade
      const rc=(p.rarity&&RARITIES[p.rarity])?RARITIES[p.rarity].color:'#ffb020';
      game.ctx.fillStyle=ITEM_ART.oliveBody; roundRect(-28,-16,56,32,5); game.ctx.fill();
      game.ctx.strokeStyle=ITEM_ART.oliveLine; game.ctx.lineWidth=1.6; roundRect(-28,-16,56,32,5); game.ctx.stroke();
      game.ctx.fillStyle=ITEM_ART.oliveTop; roundRect(-28,-16,56,8,5); game.ctx.fill();
      game.ctx.strokeStyle='rgba(0,0,0,.35)'; game.ctx.lineWidth=1.2; roundRect(-24,-5,48,17,3); game.ctx.stroke();
      game.ctx.fillStyle=ITEM_ART.metal; game.ctx.fillRect(-20,-10,5,7); game.ctx.fillRect(15,-10,5,7);
      game.ctx.fillStyle=rc; roundRect(-28,12,56,4,2); game.ctx.fill();
      game.ctx.save(); game.ctx.translate(0,-1); paintWeapon(game.ctx,p.weapon,.62); game.ctx.restore();
      game.ctx.fillStyle='#ffe9a8'; game.ctx.font='700 8.5px "Chakra Petch"'; game.ctx.textAlign='center'; game.ctx.fillText(WEAPONS[p.weapon].name.toUpperCase(),0,10);
      if(p.rarity&&p.rarity!=='comum'){ game.ctx.fillStyle=rc; game.ctx.font='700 8px "Chakra Petch"'; game.ctx.fillText('★ '+RARITIES[p.rarity].name.toUpperCase(),0,-21); }
      if(p.attachment&&p.attachment!=='none'&&ATTACHMENTS[p.attachment]){ game.ctx.fillStyle='#7dd7f5'; game.ctx.font='700 8px "Chakra Petch"'; game.ctx.fillText((ATTACHMENTS[p.attachment].icon+' '+ATTACHMENTS[p.attachment].name).toUpperCase(),0,24); } }
    game.ctx.restore(); }
  // terminal da defesa de ponto: base, anel pulsante e barra de vida
  if(game.defendPoint && game.gameMode==='campaign'){
    const dp=game.defendPoint, pulse=1+Math.sin(performance.now()/280)*.05;
    game.ctx.save(); game.ctx.translate(dp.x,dp.y);
    game.ctx.strokeStyle= game.missionPhase==='extract' ? '#2ee06f' : '#ffb020'; game.ctx.lineWidth=2.5;
    game.ctx.beginPath(); game.ctx.arc(0,0,dp.r*pulse,0,TAU); game.ctx.stroke();
    game.ctx.fillStyle='rgba(255,176,32,.10)'; game.ctx.beginPath(); game.ctx.arc(0,0,dp.r*pulse,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='#1c2a3f'; roundRect(-17,-17,34,34,7); game.ctx.fill();
    game.ctx.strokeStyle='#3d5a80'; game.ctx.lineWidth=1.6; roundRect(-17,-17,34,34,7); game.ctx.stroke();
    game.ctx.fillStyle= game.missionPhase==='extract' ? '#2ee06f' : '#22d3ee'; game.ctx.font='700 17px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('⌖',0,6);
    game.ctx.font='700 10.5px "Chakra Petch"'; game.ctx.fillText(game.missionPhase==='extract'?'SALVO':'TERMINAL',0,dp.r+15);
    game.ctx.restore();
    game.ctx.fillStyle='rgba(0,0,0,.65)'; game.ctx.fillRect(dp.x-30,dp.y-dp.r-14,60,6);
    game.ctx.fillStyle= dp.hp/dp.maxhp>.35 ? '#ffb020' : '#ff3b4e'; game.ctx.fillRect(dp.x-30,dp.y-dp.r-14,60*clamp(dp.hp/dp.maxhp,0,1),6);
    if(game.missionPhase==='clear'){ game.ctx.fillStyle='#e8eef6'; game.ctx.font='700 12px "Chakra Petch"'; game.ctx.textAlign='center'; game.ctx.fillText(Math.max(0,Math.ceil(game.defendTimer))+'s',dp.x,dp.y-dp.r-20); }
  }
  // itens de inteligência da coleta: maleta brilhante com pulso
  for(const ci of game.collectItems){ if(ci.taken) continue; if(!inView(ci.x,ci.y)) continue; const bobY=Math.sin(ci.bob)*3;
    game.ctx.save(); game.ctx.translate(ci.x,ci.y+bobY);
    game.ctx.strokeStyle='rgba(255,176,32,'+(.55+Math.sin(ci.bob*1.4)*.25)+')'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(0,0,17+Math.sin(ci.bob*1.4)*2,0,TAU); game.ctx.stroke();
    game.ctx.fillStyle=ITEM_ART.oliveBody; roundRect(-13,-7,26,16,3); game.ctx.fill(); game.ctx.strokeStyle=ITEM_ART.oliveLine; game.ctx.lineWidth=1.5; roundRect(-13,-7,26,16,3); game.ctx.stroke();
    game.ctx.fillStyle=ITEM_ART.oliveTop; roundRect(-13,-12,26,7,3); game.ctx.fill(); game.ctx.strokeStyle=ITEM_ART.oliveLine; roundRect(-13,-12,26,7,3); game.ctx.stroke();
    game.ctx.strokeStyle='#1c222b'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(0,-12,5,Math.PI,TAU); game.ctx.stroke();
    game.ctx.fillStyle=ITEM_ART.metal; game.ctx.fillRect(-10,-7,4,6); game.ctx.fillRect(6,-7,4,6);
    game.ctx.fillStyle=ITEM_ART.brass; roundRect(-7,-1,14,6,1.5); game.ctx.fill();
    game.ctx.restore(); }
  // refém: civil de camisa laranja, mãos para cima até ser libertado
  if(game.hostage){
    const hg=game.hostage; game.ctx.save(); game.ctx.translate(hg.x,hg.y);
    game.ctx.fillStyle='rgba(0,0,0,.42)'; game.ctx.beginPath(); game.ctx.ellipse(3,5,hg.r+3,hg.r-1,0,0,TAU); game.ctx.fill();
    game.ctx.rotate(hg.rescued?hg.angle:0);
    const hstep=hg.rescued?Math.sin(hg.stepPhase||0)*3:0;
    game.ctx.fillStyle='#26221e'; game.ctx.beginPath(); game.ctx.ellipse(-3,-7+hstep*.4,4.4,3,0,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.ellipse(-3,7-hstep*.4,4.4,3,0,0,TAU); game.ctx.fill();
    game.ctx.strokeStyle='#e07b39'; game.ctx.lineWidth=5; game.ctx.lineCap='round';
    if(hg.rescued){ game.ctx.beginPath(); game.ctx.moveTo(4,-9); game.ctx.lineTo(12,-4); game.ctx.stroke(); game.ctx.beginPath(); game.ctx.moveTo(4,9); game.ctx.lineTo(12,4); game.ctx.stroke(); }
    else { game.ctx.beginPath(); game.ctx.moveTo(2,-9); game.ctx.lineTo(-8,-15); game.ctx.stroke(); game.ctx.beginPath(); game.ctx.moveTo(2,9); game.ctx.lineTo(-8,15); game.ctx.stroke(); }
    game.ctx.fillStyle='#e07b39'; game.ctx.beginPath(); game.ctx.arc(0,0,hg.r,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='#b85c22'; game.ctx.beginPath(); game.ctx.arc(-1,0,hg.r-4.5,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='#f2c09a'; game.ctx.beginPath(); game.ctx.arc(3,0,7.4,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='#4a3220'; game.ctx.beginPath(); game.ctx.arc(2.4,0,6.8,Math.PI*.55,Math.PI*1.95); game.ctx.lineTo(2.4,0); game.ctx.closePath(); game.ctx.fill();
    game.ctx.rotate(hg.rescued?-hg.angle:0);
    game.ctx.fillStyle= hg.rescued ? '#2ee06f' : '#ffb020'; game.ctx.font='900 11px "Chakra Petch"'; game.ctx.textAlign='center';
    game.ctx.fillText(hg.rescued?'REFÉM LIVRE':'🧑 REFÉM',0,-hg.r-9);
    game.ctx.restore();
  }
  // (paredes e coberturas já estão no worldCache, recortado acima)
  // Porta trancada da sala do Keycard: dourada com 🔒 enquanto
  // fechada (a porta em si já está no worldCache como parede comum;
  // isto é só a marcação). Ao abrir, some (cache reconstruído).
  if(typeof game.lockedRoom!=='undefined' && game.lockedRoom && !game.lockedRoom.opened){
    const d=game.lockedRoom.door;
    game.ctx.fillStyle='#2a1f08'; game.ctx.fillRect(d.x,d.y,d.w,d.h);
    game.ctx.strokeStyle='#ffb020'; game.ctx.lineWidth=2; game.ctx.strokeRect(d.x+1,d.y+1,d.w-2,d.h-2);
    game.ctx.fillStyle='#ffb020'; game.ctx.font='900 13px Inter'; game.ctx.textAlign='center';
    game.ctx.fillText('🔒', d.x+d.w/2, d.y+d.h/2+5);
  }
  // Portões de área fechados: grade ciano com 🔒 (a parede em si já
  // está no worldCache; isto é a marcação). Aberto = some daqui e do cache.
  if(typeof game.gates!=='undefined') for(const gt of game.gates){
    if(gt.opened || !inView(gt.x,gt.y)) continue;
    const d=gt.wall;
    game.ctx.fillStyle='#06222b'; game.ctx.fillRect(d.x,d.y,d.w,d.h);
    game.ctx.strokeStyle='#22d3ee'; game.ctx.lineWidth=2; game.ctx.strokeRect(d.x+1,d.y+1,d.w-2,d.h-2);
    game.ctx.strokeStyle='rgba(34,211,238,.55)'; game.ctx.lineWidth=2;
    for(let bx=d.x+14;bx<d.x+d.w-6;bx+=16){ game.ctx.beginPath(); game.ctx.moveTo(bx,d.y+3); game.ctx.lineTo(bx,d.y+d.h-3); game.ctx.stroke(); }
    game.ctx.fillStyle='#a5f3fc'; game.ctx.font='900 14px Inter'; game.ctx.textAlign='center';
    game.ctx.fillText('🔒', gt.x, gt.y+5);
  }
  // bots: um só passe (antes eram dois); corpos e vivos desenham na
  // ordem do array — a sobreposição eventual de um corpo sobre um bot
  // vivo é o único efeito colateral aceito desta fusão.
  for(const b of game.bots){ if(!inView(b.x,b.y)) continue; drawAgent(b,b.dead); }
  drawTurret();
  if(game.player) drawPlayer();
  // alvo travado pelo disparo automático: cantoneiras vermelhas no inimigo
  if(game.player && game.player.autoTarget && !game.player.autoTarget.dead){
    const t=game.player.autoTarget, rr=t.r+9, c=8, pulse=Math.sin(performance.now()/90)*1.5;
    game.ctx.strokeStyle=game.settings.colorblind?'rgba(255,176,32,.95)':'rgba(255,59,78,.95)'; game.ctx.lineWidth=2.4; game.ctx.beginPath();
    for(const [sx,sy] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      game.ctx.moveTo(t.x+sx*(rr+pulse), t.y+sy*(rr+pulse)-sy*c);
      game.ctx.lineTo(t.x+sx*(rr+pulse), t.y+sy*(rr+pulse));
      game.ctx.lineTo(t.x+sx*(rr+pulse)-sx*c, t.y+sy*(rr+pulse));
    }
    game.ctx.stroke();
  }
  // granadas no ar / no chão prestes a explodir
  for(const g of game.grenades){
    // Granada do granadeiro em voo: círculo de impacto no ponto telegrafado.
    if(g.enemyGrenade && inView(g.tx,g.ty)){
      const pulse=.55+.45*Math.sin(performance.now()/70);
      game.ctx.fillStyle='rgba(255,59,78,'+(.05+.04*pulse)+')'; game.ctx.beginPath(); game.ctx.arc(g.tx,g.ty,g.blastR||92,0,TAU); game.ctx.fill();
      game.ctx.strokeStyle='rgba(255,59,78,'+(.65+.35*pulse)+')'; game.ctx.lineWidth=2.6; game.ctx.beginPath(); game.ctx.arc(g.tx,g.ty,g.blastR||92,0,TAU); game.ctx.stroke();
      game.ctx.fillStyle='rgba(255,59,78,.95)'; game.ctx.beginPath(); game.ctx.arc(g.tx,g.ty,3.2,0,TAU); game.ctx.fill();
    }
    if(!inView(g.x,g.y)) continue; const blink=g.fuse<260?(Math.sin(performance.now()/40)>0?'#ff3b4e':'#ffb020'):'#ffb020'; game.ctx.fillStyle='#1f2937'; game.ctx.beginPath(); game.ctx.arc(g.x,g.y,7,0,TAU); game.ctx.fill(); game.ctx.fillStyle=blink; game.ctx.beginPath(); game.ctx.arc(g.x,g.y,3,0,TAU); game.ctx.fill(); game.ctx.strokeStyle='rgba(255,59,78,.5)'; game.ctx.beginPath(); game.ctx.arc(g.x,g.y,16+Math.sin(performance.now()/90)*3,0,TAU); game.ctx.stroke(); }
  // balas
  game.ctx.fillStyle='#ffe9a8';
  for(const bl of game.bullets){ game.ctx.beginPath(); game.ctx.arc(bl.x,bl.y,1.7,0,TAU); game.ctx.fill(); game.ctx.strokeStyle='rgba(255,200,60,.35)'; game.ctx.lineWidth=1; game.ctx.beginPath(); game.ctx.moveTo(bl.x,bl.y); game.ctx.lineTo(bl.x-bl.vx*.016,bl.y-bl.vy*.016); game.ctx.stroke(); }
  // rastros de tiro: linha fina atrás da cabeça do rastro, que some
  // em ~70ms. Jogador = âmbar claro, inimigo = vermelho — dá para
  // ler de onde veio o tiro sem olhar para a bala.
  for(const t of game.tracers){
    const a=clamp(t.ttl/t.max,0,1);
    game.ctx.strokeStyle= t.from==='p' ? 'rgba(255,233,168,'+(a*.9)+')' : 'rgba(255,138,150,'+(a*.9)+')';
    game.ctx.lineWidth=2; game.ctx.beginPath();
    game.ctx.moveTo(t.x-t.vx*.05, t.y-t.vy*.05); game.ctx.lineTo(t.x,t.y); game.ctx.stroke();
  }
  // raios de habilidade/explosão marcados no chão: anel claro que esvazia
  for(const rf of game.radiusFx){
    if(rf.type==='emp'){
      /* Onda de choque EMP do Lince: 2 anéis concêntricos expandindo
         rápido + arcos elétricos em zigue-zague até os bots atordoados.
         O zigue-zague usa rand() por frame de propósito: o tremor é o
         que vende o arco elétrico. Máx. 6 arcos, sem alocação. */
      const pr=1-clamp(rf.ttl/rf.max,0,1), fa=(1-pr)*.9;
      game.ctx.lineWidth=2.5;
      game.ctx.strokeStyle='rgba(34,211,238,'+fa+')';
      game.ctx.beginPath(); game.ctx.arc(rf.x,rf.y,rf.r*(.3+.7*pr),0,TAU); game.ctx.stroke();
      game.ctx.strokeStyle='rgba(192,132,252,'+(fa*.8)+')';
      game.ctx.beginPath(); game.ctx.arc(rf.x,rf.y,rf.r*(.15+.7*pr),0,TAU); game.ctx.stroke();
      game.ctx.fillStyle='rgba(34,211,238,'+(fa*.06)+')';
      game.ctx.beginPath(); game.ctx.arc(rf.x,rf.y,rf.r*(.3+.7*pr),0,TAU); game.ctx.fill();
      let arcs=0;
      for(const b of game.bots){
        if(arcs>=6) break;
        if(b.dead || !(b.stunT>0)) continue;
        if(Math.hypot(b.x-rf.x,b.y-rf.y)>rf.r+40) continue;
        arcs++;
        game.ctx.strokeStyle='rgba(192,132,252,'+fa+')'; game.ctx.lineWidth=1.6;
        game.ctx.beginPath(); game.ctx.moveTo(rf.x,rf.y);
        for(let s=1;s<4;s++){
          const t=s/4;
          game.ctx.lineTo(rf.x+(b.x-rf.x)*t+rand(-14,14), rf.y+(b.y-rf.y)*t+rand(-14,14));
        }
        game.ctx.lineTo(b.x,b.y); game.ctx.stroke();
      }
      continue;
    }
    const a=clamp(rf.ttl/rf.max,0,1); game.ctx.strokeStyle='rgba(255,209,102,'+(0.25+a*0.55)+')'; game.ctx.lineWidth=2; game.ctx.setLineDash([10,7]); game.ctx.beginPath(); game.ctx.arc(rf.x,rf.y,rf.r,0,TAU); game.ctx.stroke(); game.ctx.setLineDash([]); game.ctx.fillStyle='rgba(255,176,32,'+(a*0.05)+')'; game.ctx.beginPath(); game.ctx.arc(rf.x,rf.y,rf.r,0,TAU); game.ctx.fill();
  }
  // partículas
  for(const p of game.parts){ game.ctx.globalAlpha=clamp(p.ttl/p.max,0,1); game.ctx.fillStyle=p.color; game.ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size); }
  game.ctx.globalAlpha=1;
  // efeitos pixel animados (Pixelbolt): mesma folha do Pixi; imagem
  // ainda carregando ou falhada = não desenha, sem quebrar o frame.
  for(const fx of (game.spriteFx||[])){
    if(fx.delay>0) continue;
    const sheet=FX_SHEETS[fx.kind]; if(!sheet) continue;
    let img=fxImgCache[fx.kind];
    if(!img){ img=new Image(); img.src=sheet.src; fxImgCache[fx.kind]=img; }
    if(!img.complete || !img.naturalWidth) continue;
    const r=fxFrameRect(sheet, fxFrameIndex(fx.max-fx.ttl,fx.max,sheet.frames));
    game.ctx.save(); game.ctx.translate(fx.x,fx.y); if(fx.rot) game.ctx.rotate(fx.rot);
    game.ctx.globalAlpha=fx.alpha;
    game.ctx.drawImage(img,r.x,r.y,r.w,r.h,-fx.size/2,-(fx.h||fx.size)/2,fx.size,fx.h||fx.size);
    game.ctx.restore();
  }
  game.ctx.globalAlpha=1;
  for(const f of game.floaters){ game.ctx.globalAlpha=clamp(f.ttl/900,0,1); game.ctx.fillStyle=f.color; game.ctx.font='700 13px Inter'; game.ctx.textAlign='center'; game.ctx.fillText(f.txt,f.x,f.y); }
  game.ctx.globalAlpha=1;
  // nuvens de vapor POR CIMA das entidades: nuvem densa esconde os dois
  // lados — quem está dentro/s atrás dela some para o outro lado (a
  // regra de visão losBlockedFull faz o bloqueio valer no combate).
  if(typeof game.steamClouds!=='undefined') for(const c of game.steamClouds){
    const fade=clamp(c.ttl/1400,0,1), a=.88*Math.min(1,fade+0.25);
    const grd=game.ctx.createRadialGradient(c.x,c.y,6,c.x,c.y,c.r);
    grd.addColorStop(0,'rgba(203,213,225,'+a+')'); grd.addColorStop(.62,'rgba(160,175,195,'+(a*.92)+')'); grd.addColorStop(1,'rgba(140,155,175,0)');
    game.ctx.fillStyle=grd; game.ctx.beginPath(); game.ctx.arc(c.x,c.y,c.r,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='rgba(226,232,240,'+(a*.5)+')';
    game.ctx.beginPath(); game.ctx.arc(c.x-22,c.y-10,c.r*.42,0,TAU); game.ctx.fill();
    game.ctx.beginPath(); game.ctx.arc(c.x+24,c.y+8,c.r*.38,0,TAU); game.ctx.fill();
  }
  game.ctx.restore();
  drawDarkness(shx,shy);
  drawMemoryOutlines(shx,shy);
}
/* Memória visual do cenário: FORA do cone o mapa continua escuro, mas
   paredes e coberturas ganham um contorno fraco para o jogador navegar
   sem tentativa e erro. Só geometria estática — inimigos, pickups e
   qualquer coisa viva continuam invisíveis fora do cone. */
function drawMemoryOutlines(shx,shy){
  const ox=-game.cam.x+shx, oy=-game.cam.y+shy;
  game.ctx.save(); game.ctx.translate(ox,oy);
  // preenchimento fantasma + contorno NÍTIDO: fora do cone o cenário tem
  // que ser legível de relance no celular, não um sussurro de 17% de alpha.
  // Os contornos vêm do memoryCache (rasterizado 1x por missão, em meia
  // resolução): por frame é só o recorte da viewport com drawImage.
  if(memoryCache) blitWorldCache(memoryCache,MEMORY_SCALE);
  game.ctx.restore();
}
function roundRect(x,y,w,h,r){ game.ctx.beginPath(); game.ctx.moveTo(x+r,y); game.ctx.arcTo(x+w,y,x+w,y+h,r); game.ctx.arcTo(x+w,y+h,x,y+h,r); game.ctx.arcTo(x,y+h,x,y,r); game.ctx.arcTo(x,y,x+w,y,r); game.ctx.closePath(); }
const BOT_SKINS=[['#7c2d3e','#5b1f2c','#1f2937'],['#5b3a1e','#42300f','#23272f'],['#374151','#262c36','#111827']];
/* COR DE CONTORNO POR ARQUÉTIPO (Frente 2, mesmo desenho do Pixi):
   pesado vermelho quadrado, rusher âmbar divisas, atirador ciano
   triângulo, padrão rosa losango, granadeiro laranja círculo +
   canistros, suporte índigo cruz + antena (verde-lima no
   daltonismo). Forma além de cor: a leitura não depende só da
   paleta. */
const KIND_OUTLINE={padrao:'#ff8a96',rusher:'#ffb020',atirador:'#22d3ee',pesado:'#ff3b4e',granadeiro:'#ff7a45',suporte:'#818cf8'};
const KIND_OUTLINE_CB={padrao:'#e879f9',rusher:'#fbbf24',atirador:'#38bdf8',pesado:'#ff3b4e',granadeiro:'#fb923c',suporte:'#a3e635'};

/* Frente 3 — transformação do boss (mesmo desenho do Pixi): VARIANTE
   com acessório de forma próprio; FASE 2 muda cor + tamanho + forma
   por boss + anel branco com traços. Forma além de cor (daltonismo).
   Chamado dentro do contexto já transladado/girado do boss. */
function drawBossExtras2d(b,bc){
  const g=game.ctx, id=b.bossDef?b.bossDef.id:'';
  if(b.bossTier>0){
    g.fillStyle=bc; g.strokeStyle='rgba(255,255,255,.85)'; g.lineWidth=2;
    if(id==='bruto'){ g.fillRect(-6,-30,16,9); g.strokeRect(-6,-30,16,9); g.fillRect(-6,21,16,9); g.strokeRect(-6,21,16,9); }
    else if(id==='fantasma'){ g.globalAlpha*=.65; g.strokeStyle=bc; g.lineWidth=2.4;
      g.beginPath(); g.arc(-13,0,19,0,TAU); g.stroke(); g.beginPath(); g.arc(-20,0,13,0,TAU); g.stroke(); g.globalAlpha/=0.65; }
    else if(id==='juggernaut'){ g.beginPath(); g.moveTo(22,-22); g.lineTo(42,0); g.lineTo(22,22); g.lineTo(28,0); g.closePath(); g.fill(); g.stroke(); }
    else if(id==='vibora'){ g.beginPath(); g.arc(-26,0,7,0,TAU); g.fill(); g.beginPath(); g.arc(-36,7,5.4,0,TAU); g.fill(); g.beginPath(); g.arc(-44,15,3.8,0,TAU); g.fill(); }
    else if(id==='tita'){ g.fillStyle='#1f2937'; g.strokeStyle=bc;
      g.fillRect(-26,-20,15,8); g.strokeRect(-26,-20,15,8); g.fillRect(-26,12,15,8); g.strokeRect(-26,12,15,8); }
  }
  if(b.phase2){
    const shape=b.bossDef?b.bossDef.phase2Shape:'';
    g.fillStyle=bc; g.strokeStyle=bc;
    if(shape==='spikes'){ for(let i=0;i<5;i++){ const a=Math.PI*0.72+i*0.39;
      g.beginPath(); g.moveTo(Math.cos(a)*20,Math.sin(a)*20); g.lineTo(Math.cos(a)*34,Math.sin(a)*34);
      g.lineTo(Math.cos(a+0.3)*20,Math.sin(a+0.3)*20); g.closePath(); g.fill(); } }
    else if(shape==='crown'){ for(let i=-1;i<=1;i++){ g.beginPath();
      g.moveTo(2+i*9-4,-8); g.lineTo(2+i*9,-22); g.lineTo(2+i*9+4,-8); g.closePath(); g.fill(); } }
    else if(shape==='plates'){ g.lineWidth=4; g.beginPath(); g.arc(0,0,27,-0.9,0.9); g.stroke();
      g.strokeStyle='rgba(255,255,255,.8)'; g.lineWidth=2; g.beginPath(); g.arc(0,0,31,-0.7,0.7); g.stroke(); }
    else if(shape==='tail'){ g.beginPath(); g.moveTo(-18,-6); g.lineTo(-34,-20); g.lineTo(-24,2); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(-18,6); g.lineTo(-34,20); g.lineTo(-24,-2); g.closePath(); g.fill(); }
    else if(shape==='mortars'){ g.fillStyle='#1f2937'; g.strokeStyle=bc; g.lineWidth=2;
      g.fillRect(-30,-8,16,7); g.strokeRect(-30,-8,16,7); g.fillRect(-30,2,16,7); g.strokeRect(-30,2,16,7); }
    g.fillStyle='#ffffff'; g.fillRect(6,-5,4,10);
    g.fillStyle=bc; g.fillRect(7,-3.4,2.4,6.8);
  }
}
/* Telegráfia padronizada + poças de veneno, DEPOIS da escuridão (como
   o laser): área vermelha pulsante + anel âmbar que fecha. Mesmo
   padrão do Pixi; daltonismo: borda âmbar, anel interno branco. */
function drawBossTelegraphs2d(ox,oy){
  const g=game.ctx, cb=game.settings.colorblind;
  const edge=cb?'rgba(251,191,36,':'rgba(255,59,78,';
  const inner=cb?'rgba(255,255,255,.95)':'rgba(255,176,32,.95)';
  const pulse=.55+.45*Math.sin(performance.now()/70);
  for(const pool of (game.bossPools||[])){
    const a=clamp(pool.ttl/pool.max,0,1);
    g.fillStyle='rgba(22,163,74,'+(.20*a+.06)+')';
    g.beginPath(); g.arc(pool.x+ox,pool.y+oy,pool.r,0,TAU); g.fill();
    g.strokeStyle=cb?'rgba(163,230,53,'+(.5+.4*a)+')':'rgba(46,224,111,'+(.5+.4*a)+')'; g.lineWidth=2.6;
    g.beginPath(); g.arc(pool.x+ox,pool.y+oy,pool.r,0,TAU); g.stroke();
    g.fillStyle='rgba(163,230,53,'+(.8*a)+')';
    for(let i=0;i<5;i++){ const a2=i*1.7+pool.x*.01;
      g.beginPath(); g.arc(pool.x+ox+Math.cos(a2)*pool.r*.55,pool.y+oy+Math.sin(a2)*pool.r*.55,4.5,0,TAU); g.fill(); }
  }
  for(const b of game.bots){
    if(!b.isBoss||b.dead||!b.tele) continue;
    const t=b.tele, k=1-clamp(t.t/t.total,0,1);
    const area=(x,y,r)=>{
      g.fillStyle='rgba(153,27,27,'+(.15+.09*pulse)+')';
      g.beginPath(); g.arc(x+ox,y+oy,r,0,TAU); g.fill();
      g.strokeStyle=edge+(.7+.3*pulse)+')'; g.lineWidth=3;
      g.beginPath(); g.arc(x+ox,y+oy,r,0,TAU); g.stroke();
      g.strokeStyle=inner; g.lineWidth=2.2;
      g.beginPath(); g.arc(x+ox,y+oy,r*(1-k)+6,0,TAU); g.stroke();
      g.fillStyle=edge+'.95)'; g.beginPath(); g.arc(x+ox,y+oy,3.4,0,TAU); g.fill();
    };
    if(t.points){ for(const pt of t.points) area(pt.x,pt.y,t.r); }
    else if(t.kind==='dash'||t.kind==='doubleDash'){
      g.strokeStyle=inner; g.lineWidth=2;
      g.beginPath(); g.moveTo(b.x+ox,b.y+oy); g.lineTo(t.x+ox,t.y+oy); g.stroke();
      area(t.x,t.y,t.r);
    }
    else if(t.kind==='shockwave'){
      g.fillStyle='rgba(153,27,27,'+(.16+.09*pulse)+')';
      g.beginPath(); g.arc(t.x+ox,t.y+oy,t.r,0,TAU); g.fill();
      g.fillStyle='rgba(0,0,0,.38)';
      g.beginPath(); g.arc(t.x+ox,t.y+oy,t.innerR,0,TAU); g.fill();
      g.strokeStyle=edge+(.7+.3*pulse)+')'; g.lineWidth=3;
      g.beginPath(); g.arc(t.x+ox,t.y+oy,t.r,0,TAU); g.stroke();
      g.strokeStyle=inner; g.lineWidth=2.4;
      g.beginPath(); g.arc(t.x+ox,t.y+oy,t.innerR,0,TAU); g.stroke();
      g.lineWidth=2.2;
      g.beginPath(); g.arc(t.x+ox,t.y+oy,t.innerR+(t.r-t.innerR)*(1-k),0,TAU); g.stroke();
    }
    else if(t.kind==='charge'||t.kind==='doubleCharge'||t.kind==='ram'){
      const ca=Math.cos(t.ang), sa=Math.sin(t.ang), hw=t.width/2;
      g.beginPath();
      g.moveTo(b.x-sa*hw+ox,b.y+ca*hw+oy);
      g.lineTo(b.x+ca*t.len-sa*hw+ox,b.y+sa*t.len+ca*hw+oy);
      g.lineTo(b.x+ca*t.len+sa*hw+ox,b.y+sa*t.len-ca*hw+oy);
      g.lineTo(b.x+sa*hw+ox,b.y-ca*hw+oy); g.closePath();
      g.fillStyle='rgba(153,27,27,'+(.16+.09*pulse)+')'; g.fill();
      g.strokeStyle=edge+(.7+.3*pulse)+')'; g.lineWidth=3; g.stroke();
      const d=t.len*k;
      g.strokeStyle=inner; g.lineWidth=3;
      g.beginPath(); g.moveTo(b.x+ca*d-sa*hw+ox,b.y+sa*d+ca*hw+oy);
      g.lineTo(b.x+ca*d+sa*hw+ox,b.y+sa*d-ca*hw+oy); g.stroke();
    }
    else if(t.kind==='fan'){
      g.beginPath(); g.moveTo(b.x+ox,b.y+oy);
      g.arc(b.x+ox,b.y+oy,t.len,t.ang-t.half,t.ang+t.half); g.closePath();
      g.fillStyle='rgba(153,27,27,'+(.15+.09*pulse)+')'; g.fill();
      g.strokeStyle=edge+(.7+.3*pulse)+')'; g.lineWidth=3; g.stroke();
      g.strokeStyle=inner; g.lineWidth=2.2;
      g.beginPath(); g.arc(b.x+ox,b.y+oy,t.len*(1-k)+10,t.ang-t.half,t.ang+t.half); g.stroke();
    }
    else if(t.kind==='laser'||t.kind==='doubleLaser'){
      g.strokeStyle=inner; g.lineWidth=2.6;
      g.beginPath(); g.arc(b.x+ox,b.y+oy,40*(1-k)+8,0,TAU); g.stroke();
      g.strokeStyle=edge+'.8)'; g.lineWidth=2;
      g.beginPath(); g.arc(b.x+ox,b.y+oy,40,0,TAU); g.stroke();
    }
  }
}
function drawAgent(b,dead){
  if(b.isBoss && !dead){
    game.ctx.save(); game.ctx.translate(b.x,b.y);
    game.ctx.fillStyle='rgba(0,0,0,.5)'; game.ctx.beginPath(); game.ctx.ellipse(4,7,30,20,0,0,TAU); game.ctx.fill();
    if(b.cloakT>0) game.ctx.globalAlpha=.28;
    if(b.shieldT>0){ game.ctx.strokeStyle='rgba(34,211,238,.9)'; game.ctx.lineWidth=3; game.ctx.beginPath(); game.ctx.arc(0,0,36,0,TAU); game.ctx.stroke(); game.ctx.fillStyle='rgba(34,211,238,.12)'; game.ctx.beginPath(); game.ctx.arc(0,0,36,0,TAU); game.ctx.fill(); }
    if(b.phase2 && b.cloakT<=0){ /* anel branco com traços da fase 2 */
      game.ctx.strokeStyle='rgba(255,255,255,.9)'; game.ctx.lineWidth=2.6; game.ctx.beginPath();
      for(let i=0;i<8;i++){ const a0=i*Math.PI/4+performance.now()/900; game.ctx.arc(0,0,34,a0,a0+0.42); }
      game.ctx.stroke();
    }
    const bScale=b.phase2?1.14:(b.bossTier>0?1.05:1);
    game.ctx.rotate(b.angle);
    const _bsq=squashScale(b,performance.now()); game.ctx.scale(bScale*_bsq.x,bScale*_bsq.y);
    const bc=b.bossDef?(b.phase2?b.bossDef.phase2Color:b.bossDef.color):'#ff3b4e';
    game.ctx.fillStyle='#14100c'; game.ctx.beginPath(); game.ctx.ellipse(-4,-11,6,4,0,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.ellipse(-4,11,6,4,0,0,TAU); game.ctx.fill();
    game.ctx.fillStyle=bc; game.ctx.beginPath(); game.ctx.arc(0,0,23,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='#111827'; game.ctx.beginPath(); game.ctx.arc(-2,0,17,0,TAU); game.ctx.fill();
    game.ctx.strokeStyle=bc; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(-2,0,12,0,TAU); game.ctx.stroke();
    game.ctx.strokeStyle=bc; game.ctx.lineWidth=6; game.ctx.lineCap='round'; game.ctx.beginPath(); game.ctx.moveTo(5,-13); game.ctx.lineTo(17,-4); game.ctx.stroke(); game.ctx.beginPath(); game.ctx.moveTo(5,13); game.ctx.lineTo(19,4); game.ctx.stroke();
    game.ctx.save(); game.ctx.translate(15,0); paintWeapon(game.ctx,b.weapon,.78); game.ctx.restore();
    game.ctx.fillStyle='#e8b58c'; game.ctx.beginPath(); game.ctx.arc(4,0,9,0,TAU); game.ctx.fill();
    game.ctx.fillStyle='#0b0f16'; game.ctx.beginPath(); game.ctx.arc(3,0,8.4,Math.PI*.55,Math.PI*1.95); game.ctx.lineTo(3,0); game.ctx.closePath(); game.ctx.fill();
    game.ctx.fillStyle='#ff3b4e'; game.ctx.beginPath(); game.ctx.arc(8,0,4,0,TAU); game.ctx.fill();
    if(b.cloakT<=0) drawBossExtras2d(b,bc);
    // flash de dano do boss (só fora da camuflagem — o flash não pode
    // revelar a Fantasma escondida)
    if(b.cloakT<=0 && b._hitFlashT>performance.now()){ game.ctx.globalAlpha=.75; game.ctx.fillStyle='#ffffff'; game.ctx.beginPath(); game.ctx.arc(0,0,23,0,TAU); game.ctx.fill(); game.ctx.globalAlpha=1; }
    game.ctx.scale(1/(bScale*_bsq.x),1/(bScale*_bsq.y)); game.ctx.rotate(-b.angle);
    if(b.bossTier>0 && b.cloakT<=0){ /* marcador de variante: losango(s) */
      game.ctx.strokeStyle=game.settings.colorblind?'#fbbf24':'#ffb020'; game.ctx.lineWidth=2.6; game.ctx.beginPath();
      game.ctx.moveTo(0,-66); game.ctx.lineTo(8,-58); game.ctx.lineTo(0,-50); game.ctx.lineTo(-8,-58); game.ctx.closePath(); game.ctx.stroke();
      if(b.bossTier>=2){ game.ctx.beginPath(); game.ctx.moveTo(0,-74); game.ctx.lineTo(6,-68); game.ctx.lineTo(0,-62); game.ctx.lineTo(-6,-68); game.ctx.closePath(); game.ctx.stroke(); }
    }
    game.ctx.fillStyle=bc; game.ctx.font='900 13px "Chakra Petch"'; game.ctx.textAlign='center'; game.ctx.fillText('👑 '+(b.displayName||b.bossDef.name)+(b.phase2?' · FASE 2':''),0,-42);
    if(b.stunT>0){ game.ctx.fillStyle='#22d3ee'; game.ctx.font='900 16px Inter'; game.ctx.fillText('⚡ ATORDOADO',0,-56); }
    game.ctx.restore();
    game.ctx.fillStyle='rgba(0,0,0,.65)'; game.ctx.fillRect(b.x-30,b.y-36,60,6); game.ctx.fillStyle=game.settings.colorblind?'#fbbf24':'#ff3b4e'; game.ctx.fillRect(b.x-30,b.y-36,60*clamp(b.hp/b.maxhp,0,1),6); // barra de HP do boss em campo: âmbar no modo daltônico
    if(b.markT>0) drawLinceMark(b.x,b.y,34,b.markT);
    return;
  }
  const skin=BOT_SKINS[b.variant%BOT_SKINS.length];
  // Arquétipo lido pela SILHUETA antes da barra de vida: pesado largo
  // com placa, rusher enxuto com listras, atirador estreito de cano
  // longo, granadeiro com canistros, suporte com antena/cruz, padrão
  // redondo. Marcador de forma acima reforça (ver KIND_OUTLINE).
  const bkind = (b.archetype && KIND_OUTLINE[b.archetype]) ? b.archetype
    : b.weapon==='dmr' ? 'atirador' : b.weapon==='shotgun' ? 'rusher' : 'padrao';
  const vr = b.r * (bkind==='pesado'?1.12 : bkind==='rusher'?.95 : bkind==='atirador'?.94 : bkind==='granadeiro'?1.02 : 1);
  game.ctx.save(); game.ctx.translate(b.x,b.y);
  if(b.isDecoy) game.ctx.globalAlpha=.55; // clone da Fantasma: translúcido
  if(b.stunT>0){ game.ctx.strokeStyle='rgba(34,211,238,.8)'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(0,0,b.r+8,0,TAU); game.ctx.stroke(); }
  // sombra
  game.ctx.fillStyle='rgba(0,0,0,.42)'; game.ctx.beginPath(); game.ctx.ellipse(3,5,b.r+3,b.r-1,0,0,TAU); game.ctx.fill();
  if(dead){ game.ctx.rotate(b.angle+1.2); game.ctx.globalAlpha=.8; game.ctx.fillStyle='#3a1520'; game.ctx.beginPath(); game.ctx.arc(0,0,b.r+6,0,TAU); game.ctx.fill(); }
  game.ctx.rotate(b.angle);
  if(!dead){ const _sq=squashScale(b,performance.now()); game.ctx.scale(_sq.x,_sq.y); }
  const step=Math.sin(b.stepPhase||0)*3.2;
  // botas (alternam ao andar)
  game.ctx.fillStyle='#14100c'; game.ctx.beginPath(); game.ctx.ellipse(-3,-7.5+step*.4,4.6,3.2,0,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.ellipse(-3,7.5-step*.4,4.6,3.2,0,0,TAU); game.ctx.fill();
  // mochila atrás
  game.ctx.fillStyle=dead?'#2b313c':skin[1]; roundRect(-15,-8,8,16,3); game.ctx.fill();
  // ombros / colete
  game.ctx.fillStyle=dead?'#4b5563':skin[0]; game.ctx.beginPath(); game.ctx.arc(0,-10.5,6.4,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.arc(0,10.5,6.4,0,TAU); game.ctx.fill();
  // torso blindado com placas — a FORMA muda por tipo
  if(bkind==='pesado'){ game.ctx.fillRect(-vr*.62,-vr*1.02,vr*1.3,vr*2.04); }
  else if(bkind==='atirador'){ game.ctx.beginPath(); game.ctx.ellipse(1,0,vr*1.12,vr*.72,0,0,TAU); game.ctx.fill(); }
  game.ctx.beginPath(); game.ctx.arc(0,0,vr,0,TAU); game.ctx.fill();
  game.ctx.fillStyle=dead?'#374151':skin[1];
  if(bkind==='atirador'){ game.ctx.beginPath(); game.ctx.ellipse(0,0,Math.max(3,vr*1.02),Math.max(3,vr*.6),0,0,TAU); game.ctx.fill(); }
  else { game.ctx.beginPath(); game.ctx.arc(-1,0,Math.max(3,vr-4.5),0,TAU); game.ctx.fill(); }
  // contorno CLARO do inimigo: é o que separa o bot do cenário no cone
  // — e a COR dele diz o tipo de relance (ver KIND_OUTLINE acima)
  if(!dead){ game.ctx.strokeStyle=game.settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind]; game.ctx.lineWidth=3; game.ctx.beginPath(); game.ctx.arc(0,0,vr,0,TAU); game.ctx.stroke(); }
  game.ctx.strokeStyle='rgba(255,255,255,.14)'; game.ctx.lineWidth=1.2; game.ctx.beginPath(); game.ctx.arc(-1,0,Math.max(2,vr-8),0,TAU); game.ctx.stroke();
  if(!dead && bkind==='rusher'){ game.ctx.strokeStyle='rgba(255,220,120,1)'; game.ctx.lineWidth=2.8; game.ctx.beginPath(); game.ctx.moveTo(-vr*.5,-vr*.45); game.ctx.lineTo(vr*.35,vr*.45); game.ctx.moveTo(-vr*.15,-vr*.6); game.ctx.lineTo(vr*.7,vr*.3); game.ctx.stroke(); } // listras do rusher
  if(!dead && bkind==='pesado'){ game.ctx.strokeStyle='rgba(255,255,255,.65)'; game.ctx.lineWidth=2.2; game.ctx.strokeRect(-vr*.45,-vr*.8,vr*.9,vr*1.6); } // placa do pesado
  if(!dead && bkind==='granadeiro'){ // dois canistros redondos nas costas
    game.ctx.fillStyle='#3a2415'; game.ctx.beginPath(); game.ctx.arc(-vr*.82,-vr*.48,4.6,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.arc(-vr*.82,vr*.48,4.6,0,TAU); game.ctx.fill();
    game.ctx.strokeStyle='rgba(255,122,69,.95)'; game.ctx.lineWidth=1.8; game.ctx.beginPath(); game.ctx.arc(-vr*.82,-vr*.48,4.6,0,TAU); game.ctx.stroke(); game.ctx.beginPath(); game.ctx.arc(-vr*.82,vr*.48,4.6,0,TAU); game.ctx.stroke();
  }
  if(!dead && bkind==='suporte'){ // antena de rádio + cruz no torso
    game.ctx.strokeStyle='rgba(129,140,248,.95)'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.moveTo(-vr*.4,-vr*.55); game.ctx.lineTo(-vr*1.05,-vr*1.15); game.ctx.stroke();
    game.ctx.fillStyle='#a5b4fc'; game.ctx.beginPath(); game.ctx.arc(-vr*1.05,-vr*1.15,2.6,0,TAU); game.ctx.fill();
    game.ctx.strokeStyle='rgba(255,255,255,.8)'; game.ctx.lineWidth=2.4; game.ctx.beginPath(); game.ctx.moveTo(-2,-6); game.ctx.lineTo(-2,6); game.ctx.moveTo(-8,0); game.ctx.lineTo(4,0); game.ctx.stroke();
  }
  if(!dead){ game.ctx.fillStyle='rgba(255,59,78,.85)'; game.ctx.fillRect(3,-8.5,3.4,5); } // faixa de identificação
  // braços até a arma
  game.ctx.strokeStyle=dead?'#3a4150':skin[0]; game.ctx.lineWidth=5; game.ctx.lineCap='round';
  game.ctx.beginPath(); game.ctx.moveTo(4,-9); game.ctx.lineTo(13,-3.4); game.ctx.stroke();
  game.ctx.beginPath(); game.ctx.moveTo(4,9); game.ctx.lineTo(16,3); game.ctx.stroke();
  // arma (miniatura real do tipo que o bot carrega; DMR com cano maior)
  game.ctx.save(); game.ctx.translate(11,0); paintWeapon(game.ctx,b.weapon,bkind==='atirador'?.72:bkind==='pesado'?.6:.52); game.ctx.restore();
  if(!dead && b.reloading>0){ game.ctx.rotate(-b.angle); game.ctx.fillStyle='#ffd27a'; game.ctx.font='900 12px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('↻',0,-vr-6); game.ctx.rotate(b.angle); } // bot recarregando = janela aberta
  // mãos + cabeça com capacete e visor
  game.ctx.fillStyle='#e8b58c'; game.ctx.beginPath(); game.ctx.arc(13,-3.2,3.1,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.arc(16,2.8,3.1,0,TAU); game.ctx.fill();
  game.ctx.fillStyle='#e8b58c'; game.ctx.beginPath(); game.ctx.arc(3,0,7.6,0,TAU); game.ctx.fill();
  game.ctx.fillStyle=dead?'#111':skin[2]; game.ctx.beginPath(); game.ctx.arc(2.4,0,7,Math.PI*.55,Math.PI*1.95); game.ctx.lineTo(2.4,0); game.ctx.closePath(); game.ctx.fill();
  game.ctx.fillStyle=dead?'#222':'#ff3b4e'; game.ctx.beginPath(); game.ctx.arc(6.8,0,3.1,0,TAU); game.ctx.fill(); // visor
  // flash de dano: o bot pisca branco por ~80ms ao tomar tiro
  // (_hitFlashT é marcado em damage(), jogo.js)
  if(!dead && b._hitFlashT>performance.now()){ game.ctx.globalAlpha=.75; game.ctx.fillStyle='#ffffff'; game.ctx.beginPath(); game.ctx.arc(0,0,vr,0,TAU); game.ctx.fill(); game.ctx.globalAlpha=1; }
  game.ctx.restore();
  if(!dead){ // mini barra de vida quando ferido
    if(b.hp<b.maxhp){ game.ctx.fillStyle='rgba(0,0,0,.6)'; game.ctx.fillRect(b.x-16,b.y-26,32,4); game.ctx.fillStyle=game.settings.colorblind?'#fbbf24':'#ff3b4e'; game.ctx.fillRect(b.x-16,b.y-26,32*clamp(b.hp/b.maxhp,0,1),4); }
    // marcador de FORMA por arquétipo, acima do bot: quadrado=pesado,
    // triângulo=atirador, divisas=rusher, losango=padrão,
    // círculo+ponto=granadeiro, cruz=suporte (não depende de cor)
    game.ctx.save(); game.ctx.translate(b.x,b.y-40); game.ctx.strokeStyle=game.settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind]; game.ctx.lineWidth=2.6; game.ctx.beginPath();
    if(bkind==='pesado'){ game.ctx.rect(-7,-7,14,14); }
    else if(bkind==='atirador'){ game.ctx.moveTo(0,-8); game.ctx.lineTo(8,7); game.ctx.lineTo(-8,7); game.ctx.closePath(); }
    else if(bkind==='rusher'){ game.ctx.moveTo(-8,-5); game.ctx.lineTo(0,1); game.ctx.lineTo(8,-5); game.ctx.moveTo(-8,2); game.ctx.lineTo(0,8); game.ctx.lineTo(8,2); }
    else if(bkind==='granadeiro'){ game.ctx.arc(0,0,7.5,0,TAU); }
    else if(bkind==='suporte'){ game.ctx.moveTo(0,-8); game.ctx.lineTo(0,8); game.ctx.moveTo(-8,0); game.ctx.lineTo(8,0); }
    else { game.ctx.moveTo(0,-8); game.ctx.lineTo(7,0); game.ctx.lineTo(0,8); game.ctx.lineTo(-7,0); game.ctx.closePath(); }
    game.ctx.stroke();
    if(bkind==='granadeiro'){ game.ctx.fillStyle=game.settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind]; game.ctx.beginPath(); game.ctx.arc(0,0,2.4,0,TAU); game.ctx.fill(); }
    game.ctx.restore();
    // Telegráfia da granada: círculo de impacto no ponto travado,
    // pulsando e fechando conforme a preparação avança.
    if(b.grenadeWindupT>0){
      const k=1-Math.max(0,Math.min(1,b.grenadeWindupT/900));
      const pulse=.55+.45*Math.sin(performance.now()/70);
      game.ctx.fillStyle='rgba(255,59,78,'+(.05+.04*pulse)+')'; game.ctx.beginPath(); game.ctx.arc(b.grenadeTx,b.grenadeTy,92,0,TAU); game.ctx.fill();
      game.ctx.strokeStyle='rgba(255,59,78,'+(.65+.35*pulse)+')'; game.ctx.lineWidth=2.6; game.ctx.beginPath(); game.ctx.arc(b.grenadeTx,b.grenadeTy,92,0,TAU); game.ctx.stroke();
      game.ctx.strokeStyle='rgba(255,176,32,.9)'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(b.grenadeTx,b.grenadeTy,92*(1-k)+6,0,TAU); game.ctx.stroke();
      game.ctx.fillStyle='rgba(255,59,78,.95)'; game.ctx.beginPath(); game.ctx.arc(b.grenadeTx,b.grenadeTy,3.2,0,TAU); game.ctx.fill();
    }
    if(b.isDecoy){ game.ctx.strokeStyle='rgba(167,139,250,.9)'; game.ctx.lineWidth=2.4; game.ctx.beginPath(); game.ctx.arc(b.x,b.y,b.r+9,0,TAU); game.ctx.stroke(); }
    else if(b.isMinion){ game.ctx.strokeStyle='rgba(255,176,32,.9)'; game.ctx.lineWidth=2.4; game.ctx.beginPath(); game.ctx.arc(b.x,b.y,b.r+9,0,TAU); game.ctx.stroke(); }
    if(b.markT>0) drawLinceMark(b.x,b.y,b.r+11,b.markT);
    if(b.routT>0){ game.ctx.font='900 15px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('🏳',b.x,b.y-52); }
    else if(b.morale!=null&&b.morale<40&&b.morale>0&&b.state==='engage'){ game.ctx.fillStyle='#e2e8f0'; game.ctx.font='900 15px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('~',b.x,b.y-52); }
    else if(b.state==='engage'){ game.ctx.fillStyle=game.settings.colorblind?'#fbbf24':'#ff3b4e'; game.ctx.font='900 15px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('!',b.x,b.y-52); }
    else if(b.state==='alert'||(b.suspicion||0)>=0.35){ game.ctx.fillStyle='#ffb020'; game.ctx.font='900 15px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('?',b.x,b.y-52); }
    // Portador do Keycard: brilho dourado discreto (🔑 pulsante) acima
    // do bot — é o único sinal de quem destrava a sala trancada.
    if(b.keycard){
      const kp=.6+Math.sin(performance.now()/160)*.4;
      game.ctx.fillStyle='rgba(255,210,122,'+kp+')'; game.ctx.font='900 15px Inter'; game.ctx.textAlign='center';
      game.ctx.fillText('🔑',b.x,b.y-64);
    }
  }
}
/* Marca do Lince: losango duplo em volta do inimigo — FORMA além de
   cor (branco + roxo; âmbar no modo daltônico), apagando com o tempo. */
function drawLinceMark(x,y,mr,markT){
  const ma=clamp(markT/2500,0,1);
  game.ctx.lineWidth=2.6; game.ctx.strokeStyle='rgba(255,255,255,'+(.35+.6*ma)+')';
  game.ctx.beginPath(); game.ctx.moveTo(x,y-mr); game.ctx.lineTo(x+mr,y); game.ctx.lineTo(x,y+mr); game.ctx.lineTo(x-mr,y); game.ctx.closePath(); game.ctx.stroke();
  game.ctx.lineWidth=1.6; game.ctx.strokeStyle=game.settings.colorblind?('rgba(251,191,36,'+(.9*ma)+')'):('rgba(192,132,252,'+(.9*ma)+')');
  const r2=mr+4;
  game.ctx.beginPath(); game.ctx.moveTo(x,y-r2); game.ctx.lineTo(x+r2,y); game.ctx.lineTo(x,y+r2); game.ctx.lineTo(x-r2,y); game.ctx.closePath(); game.ctx.stroke();
}
/* Torreta Sentinela do Engenheiro (mesmo desenho do renderer Pixi). */
function drawTurret(){
  const t=game.turret; if(!t) return;
  const g=game.ctx;
  g.fillStyle='rgba(0,0,0,.45)'; g.beginPath(); g.ellipse(t.x+3,t.y+5,17,9,0,0,TAU); g.fill();
  g.strokeStyle='#713f12'; g.lineWidth=3; g.lineCap='round'; g.beginPath();
  for(let i=0;i<3;i++){ const a=i*TAU/3+0.5; g.moveTo(t.x,t.y); g.lineTo(t.x+Math.cos(a)*16,t.y+Math.sin(a)*16); }
  g.stroke();
  g.fillStyle='#854d0e'; g.beginPath(); g.arc(t.x,t.y,13,0,TAU); g.fill();
  g.strokeStyle='#38bdf8'; g.lineWidth=2; g.beginPath(); g.arc(t.x,t.y,13,0,TAU); g.stroke();
  const ca=Math.cos(t.angle), sa=Math.sin(t.angle);
  g.strokeStyle='#1f2937'; g.lineWidth=6; g.beginPath(); g.moveTo(t.x,t.y); g.lineTo(t.x+ca*24,t.y+sa*24); g.stroke();
  g.fillStyle='#a16207'; g.beginPath(); g.arc(t.x,t.y,8,0,TAU); g.fill();
  g.fillStyle=t.target?'#ff3b4e':'#38bdf8'; g.beginPath(); g.arc(t.x+ca*5,t.y+sa*5,3,0,TAU); g.fill();
  const frac=clamp(t.ttl/t.max,0,1);
  g.strokeStyle='rgba(0,0,0,.55)'; g.lineWidth=3; g.beginPath(); g.arc(t.x,t.y,19,0,TAU); g.stroke();
  g.strokeStyle='#38bdf8'; g.beginPath(); g.arc(t.x,t.y,19,-Math.PI/2,-Math.PI/2+frac*TAU); g.stroke();
}
function drawPlayer(){
  const p=game.player, hpal=effectiveHeroPalette(p.hero||game.selectedHero);
  /* Rastro cinético da Flecha: as imagens-fantasma ficam ATRÁS do corpo,
     desenhadas antes de qualquer coisa do jogador. */
  drawAfterimages();
  game.ctx.save(); game.ctx.translate(p.x,p.y);
  game.ctx.fillStyle='rgba(0,0,0,.45)'; game.ctx.beginPath(); game.ctx.ellipse(3,5,p.r+3,p.r-1,0,0,TAU); game.ctx.fill();
  if(p.adrenT>0){ game.ctx.strokeStyle='rgba(46,224,111,.7)'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(0,0,p.r+6+Math.sin(performance.now()/90)*2,0,TAU); game.ctx.stroke(); }
  if(p.camoT>0){ game.ctx.globalAlpha=.42; game.ctx.strokeStyle='rgba(163,230,53,.85)'; game.ctx.lineWidth=2;
    for(let i=0;i<4;i++){ const a0=i*Math.PI/2+performance.now()/600; game.ctx.beginPath(); game.ctx.arc(0,0,p.r+8,a0,a0+0.9); game.ctx.stroke(); } }
  if(p.rollT>0){ game.ctx.rotate(p.rollT*18); if(p.camoT<=0) game.ctx.globalAlpha=.92; }
  if(game.spawnProt>0){ game.ctx.strokeStyle='rgba(34,211,238,.7)'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(0,0,p.r+7+Math.sin(performance.now()/120)*2,0,TAU); game.ctx.stroke(); }
  game.ctx.rotate(p.angle);
  { const _psq=squashScale(p,performance.now()); game.ctx.scale(_psq.x,_psq.y); }
  const step=Math.sin(p.stepPhase||0)*3.2;
  // botas (alternam ao andar) — sob o corpo, como antes
  game.ctx.fillStyle='#0d1512'; game.ctx.beginPath(); game.ctx.ellipse(-3,-7.5+step*.4,4.6,3.2,0,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.ellipse(-3,7.5-step*.4,4.6,3.2,0,0,TAU); game.ctx.fill();
  // porte do herói: Muralha maior, Flecha mais enxuto — o sprite
  // assado (96x96, raio pal.r) é escalado para o raio em campo (vr)
  const vr=p.r*((hpal.r||34)/34);
  const spr=heroSprite(p.hero||game.selectedHero), sc=vr/(hpal.r||34);
  game.ctx.drawImage(spr.img,-48*sc,-48*sc,96*sc,96*sc);
  if(p.armor>0){ game.ctx.strokeStyle='rgba(34,211,238,.75)'; game.ctx.lineWidth=2; game.ctx.beginPath(); game.ctx.arc(0,0,vr-1.5,-.7,.7); game.ctx.stroke(); } // brilho do colete extra
  /* Escudo hexagonal da Muralha: arco frontal de ~110° (3 segmentos com
     folga entre eles), orientado para a mira — substitui o círculo liso.
     As faíscas ao bloquear um tiro já existem em damage() (jogo.js). */
  if(p.shieldT>0){
    game.ctx.fillStyle='rgba(34,211,238,.10)';
    game.ctx.beginPath(); game.ctx.moveTo(0,0); game.ctx.arc(0,0,vr+10,-0.96,0.96); game.ctx.closePath(); game.ctx.fill();
    game.ctx.lineWidth=6; game.ctx.strokeStyle='rgba(34,211,238,.25)';
    game.ctx.beginPath(); game.ctx.arc(0,0,vr+10,-0.96,0.96); game.ctx.stroke();
    game.ctx.lineWidth=2.5; game.ctx.strokeStyle='rgba(190,242,255,.95)';
    game.ctx.beginPath();
    for(const [a0,a1] of [[-0.96,-0.33],[-0.26,0.26],[0.33,0.96]]){ game.ctx.moveTo(Math.cos(a0)*(vr+10),Math.sin(a0)*(vr+10)); game.ctx.arc(0,0,vr+10,a0,a1); }
    game.ctx.stroke();
  }
  // braços
  game.ctx.strokeStyle=hpal.torso; game.ctx.lineWidth=5; game.ctx.lineCap='round';
  game.ctx.beginPath(); game.ctx.moveTo(4,-9); game.ctx.lineTo(13,-3.4); game.ctx.stroke();
  game.ctx.beginPath(); game.ctx.moveTo(4,9); game.ctx.lineTo(16,3); game.ctx.stroke();
  // arma atual com recuo: volta alguns px para trás no instante do tiro
  const recT=p.lastShot?clamp(1-(performance.now()-p.lastShot)/90,0,1):0;
  const rec=recT*((WEAPONS[p.weapon]&&WEAPONS[p.weapon].kick)||2)*1.4;
  game.ctx.save(); game.ctx.translate(11-rec,0); paintWeapon(game.ctx,p.weapon,.55,weaponSkinPalette()); game.ctx.restore();
  // mãos (a cabeça/capacete/visor já vêm no sprite assado)
  game.ctx.fillStyle='#f2c09a'; game.ctx.beginPath(); game.ctx.arc(13,-3.2,3.1,0,TAU); game.ctx.fill(); game.ctx.beginPath(); game.ctx.arc(16,2.8,3.1,0,TAU); game.ctx.fill();
  if(p.reloading>0){ game.ctx.rotate(-p.angle); game.ctx.fillStyle='#ffb020'; game.ctx.font='700 11px Inter'; game.ctx.textAlign='center'; game.ctx.fillText('RECARREGANDO',0,-26); }
  game.ctx.restore();
  if(p.reloading>0 && p.reloadTotal){ // arco de recarga em volta do personagem: a janela de vulnerabilidade, legível sem olhar o HUD
    const rp=clamp(1-p.reloading/p.reloadTotal,0,1);
    game.ctx.strokeStyle='rgba(0,0,0,.55)'; game.ctx.lineWidth=4; game.ctx.beginPath(); game.ctx.arc(p.x,p.y,p.r+13,0,TAU); game.ctx.stroke();
    game.ctx.strokeStyle='#ffb020'; game.ctx.lineWidth=4; game.ctx.beginPath(); game.ctx.arc(p.x,p.y,p.r+13,-Math.PI/2,-Math.PI/2+rp*TAU); game.ctx.stroke();
  }
  // retícula
  if(!game.isTouch){ const mx=game.mouse.x,my=game.mouse.y; game.ctx.strokeStyle=p.autoTarget?'rgba(255,59,78,.95)':'rgba(255,255,255,.85)'; game.ctx.lineWidth=1.6;
    game.ctx.beginPath(); game.ctx.arc(mx,my,game.player.aiming?7:11,0,TAU); game.ctx.stroke();
    game.ctx.beginPath(); game.ctx.moveTo(mx,my-16); game.ctx.lineTo(mx,my-6); game.ctx.moveTo(mx,my+6); game.ctx.lineTo(mx,my+16); game.ctx.moveTo(mx-16,my); game.ctx.lineTo(mx-6,my); game.ctx.moveTo(mx+6,my); game.ctx.lineTo(mx+16,my); game.ctx.stroke(); }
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
  const spr=heroSprite('flecha');
  for(const s of game.afterimages){
    if(s.ttl<=0) continue;
    const a=clamp(s.ttl/s.max,0,1)*.25;
    game.ctx.save(); game.ctx.translate(s.x,s.y); game.ctx.rotate(s.angle);
    game.ctx.globalAlpha=a; game.ctx.fillStyle='#22d3ee';
    game.ctx.beginPath(); game.ctx.ellipse(0,0,game.player.r*1.15,game.player.r*.85,0,0,TAU); game.ctx.fill();
    game.ctx.globalAlpha=a;
    game.ctx.drawImage(spr.img,-48*sc,-48*sc,96*sc,96*sc);
    game.ctx.restore();
  }
  game.ctx.globalAlpha=1;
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
const _playerConePts2=[]; // polígono do cone do jogador (tint reutiliza)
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
  if(keys.length>=48){ const oldSpr=coneSpriteCache[keys[0]]; delete coneSpriteCache[keys[0]]; }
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
/* Escuridão + cones de tiro (visão = cone da arma, sem lanterna) */
function drawDarkness(shx,shy){
  const ox=-game.cam.x+shx, oy=-game.cam.y+shy;
  game.dctx.clearRect(0,0,game.W,game.H);
  game.dctx.fillStyle= hasModifier('dark') ? 'rgba(1,2,5,0.988)' : 'rgba(2,3,7,0.965)'; game.dctx.fillRect(0,0,game.W,game.H);
  game.dctx.globalCompositeOperation='destination-out';
  const cut=(sx,sy,r,a0,a1,strong,pts)=>{
    const g=game.dctx.createRadialGradient(sx,sy,10,sx,sy,r);
    g.addColorStop(0,'rgba(0,0,0,'+strong+')'); g.addColorStop(.65,'rgba(0,0,0,'+(strong*.75)+')'); g.addColorStop(1,'rgba(0,0,0,0)');
    game.dctx.save();
    if(pts && pts.length>=6){ // oclusão: a luz para na parede/caixote
      game.dctx.beginPath();
      game.dctx.moveTo(pts[0]+ox,pts[1]+oy);
      for(let i=2;i<pts.length;i+=2) game.dctx.lineTo(pts[i]+ox,pts[i+1]+oy);
      game.dctx.closePath(); game.dctx.clip();
    }
    game.dctx.fillStyle=g; game.dctx.beginPath(); game.dctx.moveTo(sx,sy); game.dctx.arc(sx,sy,r,a0,a1); game.dctx.closePath(); game.dctx.fill();
    game.dctx.restore();
  };
  const clipPts=(pts)=>{
    game.dctx.beginPath();
    game.dctx.moveTo(pts[0]+ox,pts[1]+oy);
    for(let i=2;i<pts.length;i+=2) game.dctx.lineTo(pts[i]+ox,pts[i+1]+oy);
    game.dctx.closePath(); game.dctx.clip();
  };
  const _visA=[], _visB=[];
  // ILUMINAÇÃO DO CONE SEM NENHUMA LINHA: luz difusa de verdade — o alpha
  // cai suavemente (smoothstep) ao se afastar do eixo do cone, somado a
  // uma queda radial longa; não existe borda definida em direção nenhuma,
  // só o brilho que apaga aos poucos. A forma vem do sprite cacheado
  // (coneSprite): um drawImage girado por cone, em vez das fatias com
  // gradiente recalculadas a cada frame. O recorte de oclusão
  // (visibilityPolygon) só corta onde parede/caixote bloqueia.
  // visão ao redor do jogador (curta, em todas as direções)
  const surround=hasModifier('dark')?62:86;
  cut(game.player.x+ox,game.player.y+oy,surround,-Math.PI,Math.PI,.96,
    visibilityPolygon(game.player.x,game.player.y,surround,0,Math.PI,_visA));
  // cone de tiro do jogador — forma e alcance da arma equipada
  const pc=playerCone();
  visibilityPolygon(game.player.x,game.player.y,pc.range,game.player.angle,pc.half,_playerConePts2);
  game.dctx.save(); clipPts(_playerConePts2);
  drawConeSprite(game.dctx, coneSprite(pc.range,pc.half,'0,0,0',1), game.player.x+ox, game.player.y+oy, pc.range, game.player.angle);
  game.dctx.restore();
  // cones de tiro dos bots — cada um com a forma da arma dele, também
  // ocluídos; bot longe da tela é pulado (visual idêntico)
  for(const b of game.bots){ if(b.dead)continue;
    const bc=(typeof botCone==='function')?botCone(b):coneFor(b.weapon,false); // disjuntor desligado encolhe o cone visível do bot
    const sx=b.x+ox, sy=b.y+oy, reach=Math.max(bc.range,90);
    if(sx<-reach||sy<-reach||sx>game.W+reach||sy>game.H+reach) continue;
    if(b.isBoss && b.cloakT>0){ cut(sx,sy,34,-Math.PI,Math.PI,.35,visibilityPolygon(b.x,b.y,34,0,Math.PI,_visA)); continue; } // Fantasma camuflada quase some no escuro
    const bSurround=b.isBoss?74:58;
    cut(sx,sy,bSurround,-Math.PI,Math.PI,.85,visibilityPolygon(b.x,b.y,bSurround,0,Math.PI,_visA));
    visibilityPolygon(b.x,b.y,bc.range,b.angle,bc.half,_visB);
    game.dctx.save(); clipPts(_visB);
    drawConeSprite(game.dctx, coneSprite(bc.range,bc.half,'0,0,0',.92), sx, sy, bc.range, b.angle);
    game.dctx.restore();
  }
  // clarões e brilhos
  for(const f of game.flashes){ const s=f.r*(f.ttl/f.max); cut(f.x+ox,f.y+oy,s,-Math.PI,Math.PI,.95); }
  for(const p of game.pickups) cut(p.x+ox,p.y+oy,40,-Math.PI,Math.PI,.55);
  if(game.extract) cut(game.extract.x+ox,game.extract.y+oy,120,-Math.PI,Math.PI,.8);
  if(game.hostage) cut(game.hostage.x+ox,game.hostage.y+oy,52,-Math.PI,Math.PI,.6);
  if(game.defendPoint) cut(game.defendPoint.x+ox,game.defendPoint.y+oy,95,-Math.PI,Math.PI,.75);
  for(const ci of game.collectItems){ if(!ci.taken) cut(ci.x+ox,ci.y+oy,46,-Math.PI,Math.PI,.6); }
  for(const c of (typeof game.lootCrates!=='undefined'?game.lootCrates:[])){ if(!c.opened) cut(c.x+ox,c.y+oy,52,-Math.PI,Math.PI,.62); }
  // painéis táticos têm uma luzinha própria: dá para achar o disjuntor e
  // a tubulação no escuro sem revelar mais nada ao redor
  for(const p of (typeof game.mapProps!=='undefined'?game.mapProps:[])){ cut(p.x+ox,p.y+oy,p.type==='breaker'?44:36,-Math.PI,Math.PI,.6); }
  // A porta trancada também tem uma luzinha própria: dá para achar a
  // sala no escuro sem revelar o que tem dentro.
  if(typeof game.lockedRoom!=='undefined' && game.lockedRoom && !game.lockedRoom.opened){ const d=game.lockedRoom.door; cut(d.x+d.w/2+ox,d.y+d.h/2+oy,64,-Math.PI,Math.PI,.6); }
  if(typeof game.gates!=='undefined') for(const gt of game.gates){ if(!gt.opened) cut(gt.x+ox,gt.y+oy,72,-Math.PI,Math.PI,.6); }
  // Rua à Noite: postes acesos criam bolsões de luz fixos no mapa
  if(game.currentMapId==='rua'){ for(let lx=420; lx<game.WORLD.w; lx+=760) for(let ly=300; ly<game.WORLD.h; ly+=620){ cut(lx+ox,ly+oy,120,-Math.PI,Math.PI,.5); } }
  // Laboratório: luz fria fraca no corredor central
  if(game.currentMapId==='lab'){ cut(game.WORLD.w/2+ox,game.WORLD.h/2+oy,170,-Math.PI,Math.PI,.28); }
  game.dctx.globalCompositeOperation='source-over';
  game.ctx.drawImage(game.dark,0,0,game.W,game.H);
  /* Luz do visor no escuro: um ponto de luz (r ~18) na cor do visor do
     herói, centrado na boca do capacete — o capacete brilha sutilmente
     na escuridão, sem revelar nada ao redor. Um gradiente radial por
     frame, só enquanto o jogador está vivo. */
  if(game.player && !game.player.dead && typeof heroVisorColor==='function'){
    const vc=heroVisorColor(game.player.hero||game.selectedHero);
    const vx=game.player.x+ox+Math.cos(game.player.angle)*7, vy=game.player.y+oy+Math.sin(game.player.angle)*7;
    const vg=game.ctx.createRadialGradient(vx,vy,1,vx,vy,18);
    vg.addColorStop(0,hexA(vc,.5)); vg.addColorStop(1,hexA(vc,0));
    game.ctx.fillStyle=vg; game.ctx.beginPath(); game.ctx.arc(vx,vy,18,0,TAU); game.ctx.fill();
    game.ctx.fillStyle=hexA(vc,.9); game.ctx.beginPath(); game.ctx.arc(vx,vy,2.6,0,TAU); game.ctx.fill();
  }
  // Tingimento quente da luz do cone — também SEM fatia dura e também via
  // sprite cacheado (antes: mais 30 fatias com gradiente em composite
  // 'overlay' por frame). O cone inteiro continua sendo só iluminação
  // que apaga aos poucos, sem borda, sem arco e sem contorno. A
  // intensidade vem das Configurações e a luz esquenta/clareia de leve
  // por um instante quando um inimigo entra no cone.
  const coneOp=(typeof game.settings!=='undefined' && typeof game.settings.coneOpacity==='number')?game.settings.coneOpacity:.55;
  const pulse=game.conePulseT>0?clamp(game.conePulseT/300,0,1):0; // pulso curto quando um inimigo ENTRA no cone
  const locked=!!(game.player.autoTarget && !game.player.autoTarget.dead);
  const baseA=0.02+coneOp*0.07+pulse*0.05+(locked?0.02:0);
  game.ctx.save(); game.ctx.translate(ox,oy);
  if(_playerConePts2.length>=6){ game.ctx.beginPath(); game.ctx.moveTo(_playerConePts2[0],_playerConePts2[1]);
    for(let i=2;i<_playerConePts2.length;i+=2) game.ctx.lineTo(_playerConePts2[i],_playerConePts2[i+1]);
    game.ctx.closePath(); game.ctx.clip(); }
  game.ctx.globalCompositeOperation='overlay';
  game.ctx.globalAlpha=clamp(baseA*1.35,0,.22);
  const tintSpr=coneSprite(pc.range,pc.half, locked?'255,170,150':'255,205,130', .55);
  game.ctx.translate(game.player.x,game.player.y); game.ctx.rotate(game.player.angle);
  game.ctx.drawImage(tintSpr,-pc.range,-pc.range,pc.range*2,pc.range*2);
  game.ctx.restore();
  // LASER DO BOSS SNIPER (Fantasma): desenhado DEPOIS da escuridão
  // (em coordenadas de tela), senão a escuridão o esconderia — e o
  // jogador precisa VÊ-LO para rolar no timing certo. Linha fina
  // vermelha pulsante na direção travada, com brilho e ponto na boca.
  drawBossTelegraphs2d(ox,oy);
  for(const b of game.bots){
    if(b.isBoss && !b.dead && b.laserT>0){
      const a=b.laserAng||b.angle, len=720;
      const lp=.45+Math.sin(performance.now()/60)*.3;
      game.ctx.strokeStyle='rgba(255,59,78,'+lp+')'; game.ctx.lineWidth=2;
      game.ctx.beginPath(); game.ctx.moveTo(b.x+ox,b.y+oy); game.ctx.lineTo(b.x+Math.cos(a)*len+ox, b.y+Math.sin(a)*len+oy); game.ctx.stroke();
      game.ctx.strokeStyle='rgba(255,59,78,.16)'; game.ctx.lineWidth=7;
      game.ctx.beginPath(); game.ctx.moveTo(b.x+ox,b.y+oy); game.ctx.lineTo(b.x+Math.cos(a)*len+ox, b.y+Math.sin(a)*len+oy); game.ctx.stroke();
      game.ctx.fillStyle='#ff3b4e'; game.ctx.beginPath(); game.ctx.arc(b.x+Math.cos(a)*30+ox, b.y+Math.sin(a)*30+oy, 4, 0, TAU); game.ctx.fill();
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
