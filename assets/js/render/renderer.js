/* Last Echo — RENDER (render/renderer.js): pipeline de renderização em
   camadas — chão cacheado (worldCache) → loots/corpos → entidades →
   máscara de cone (escuridão + sprite difuso, sem linhas) → partículas e
   textos do canvas. A memória de cenário fora do cone usa cache próprio
   em meia resolução. */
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
  worldCache=document.createElement('canvas'); worldCache.width=WORLD.w; worldCache.height=WORLD.h;
  const g=worldCacheCtx=worldCache.getContext('2d');
  // chão — por tema de mapa: cor base, placas e detalhes próprios
  g.fillStyle=th.floor; g.fillRect(0,0,WORLD.w,WORLD.h);
  for(let tx=0; tx<WORLD.w; tx+=80) for(let ty=0; ty<WORLD.h; ty+=80){
    if(((tx/80)+(ty/80))%2===0){ g.fillStyle=th.floorAlt; g.fillRect(tx,ty,80,80); }
  }
  // VARIAÇÃO DO CHÃO PRÉ-ASSADA: manchas, rachaduras e poeira
  // desenhadas UMA VEZ aqui no cache do cenário — nunca por frame,
  // então o custo por frame continua sendo um único drawImage do
  // cache. O mapa para de parecer liso sem tocar no loop quente.
  // Contagens escalam com a área do mundo (~55 manchas em 2600x1900).
  const areaF=(WORLD.w*WORLD.h)/(2600*1900);
  for(let i=0;i<Math.round(55*areaF);i++){
    const sx=rand(30,WORLD.w-30), sy=rand(30,WORLD.h-30), sr=rand(18,70);
    g.fillStyle='rgba(0,0,0,'+rand(.03,.07).toFixed(3)+')';
    g.beginPath(); g.ellipse(sx,sy,sr,sr*rand(.4,.8),rand(0,TAU),0,TAU); g.fill();
  }
  for(let i=0;i<Math.round(22*areaF);i++){
    const sx=rand(30,WORLD.w-30), sy=rand(30,WORLD.h-30), sr=rand(20,60);
    g.fillStyle='rgba(255,255,255,'+rand(.015,.035).toFixed(3)+')';
    g.beginPath(); g.ellipse(sx,sy,sr,sr*rand(.4,.7),rand(0,TAU),0,TAU); g.fill();
  }
  g.strokeStyle='rgba(0,0,0,.10)'; g.lineWidth=1.5; g.beginPath();
  for(let i=0;i<Math.round(26*areaF);i++){
    let cx=rand(40,WORLD.w-40), cy=rand(40,WORLD.h-40), a=rand(0,TAU);
    g.moveTo(cx,cy);
    for(let s=0;s<3;s++){ const len=rand(8,20); a+=rand(-.9,.9); cx+=Math.cos(a)*len; cy+=Math.sin(a)*len; g.lineTo(cx,cy); }
  }
  g.stroke();
  g.fillStyle='rgba(0,0,0,.05)';
  for(let i=0;i<Math.round(120*areaF);i++){ g.fillRect(rand(20,WORLD.w-20),rand(20,WORLD.h-20),rand(1,2.4),rand(1,2.4)); }
  if(currentMapId==='rua'){
    g.fillStyle='rgba(255,200,60,.16)';
    for(let fx=400; fx<WORLD.w; fx+=800) for(let fy=30; fy<WORLD.h; fy+=90){ g.fillRect(fx-3,fy,6,44); }
    g.fillStyle='rgba(140,190,255,.02)';
    for(let bx=0; bx<WORLD.w; bx+=260) for(let by=0; by<WORLD.h; by+=260){ g.beginPath(); g.ellipse(bx+90,by+60,86,22,0,0,TAU); g.fill(); }
  } else if(currentMapId==='lab'){
    g.fillStyle='rgba(46,224,111,.05)'; g.fillRect(0,WORLD.h/2-3,WORLD.w,6);
  } else {
    g.fillStyle='rgba(255,176,32,.05)';
    for(let gy=320; gy<WORLD.h; gy+=520){ g.fillRect(0,gy,WORLD.w,5); }
    g.strokeStyle='rgba(255,176,32,.07)'; g.lineWidth=3; g.setLineDash([26,18]);
    g.beginPath(); g.moveTo(0,WORLD.h-180); g.lineTo(WORLD.w,WORLD.h-180); g.stroke(); g.setLineDash([]);
  }
  for(const d of decals){
    g.fillStyle='rgba(0,0,0,'+(d.a*.35)+')';
    if(d.k===0){ g.beginPath(); g.arc(d.x,d.y,d.r,0,TAU); g.fill(); }
    else if(d.k===1){ g.fillRect(d.x-d.r,d.y-1,d.r*2,2); }
    else { g.beginPath(); g.arc(d.x,d.y,d.r,0,TAU); g.strokeStyle='rgba(255,255,255,.05)'; g.stroke(); }
  }
  g.strokeStyle=th.grid; g.lineWidth=1; g.beginPath();
  for(let x=0;x<=WORLD.w;x+=80){ g.moveTo(x,0); g.lineTo(x,WORLD.h); }
  for(let y=0;y<=WORLD.h;y+=80){ g.moveTo(0,y); g.lineTo(WORLD.w,y); }
  g.stroke();
  // paredes e caixas — sombra projetada, topo iluminado e relevo
  for(const s of walls){ g.fillStyle='rgba(0,0,0,.4)'; g.fillRect(s.x+5,s.y+7,s.w,s.h); }
  for(const c of crates){ g.fillStyle='rgba(0,0,0,.38)'; g.fillRect(c.x+4,c.y+6,c.w,c.h); }
  for(const s of walls){
    const horiz=s.w>=s.h;
    g.fillStyle=th.wall; g.fillRect(s.x,s.y,s.w,s.h);
    g.fillStyle=th.wallTop; if(horiz) g.fillRect(s.x,s.y,s.w,7); else g.fillRect(s.x,s.y,7,s.h);
    g.fillStyle=th.wallBot; if(horiz) g.fillRect(s.x,s.y+s.h-5,s.w,5); else g.fillRect(s.x+s.w-5,s.y,5,s.h);
    if(currentMapId==='lab' && (s.w>120||s.h>120)){ g.fillStyle='rgba(140,240,210,.20)'; if(horiz) g.fillRect(s.x+8,s.y+s.h/2-2,s.w-16,4); else g.fillRect(s.x+s.w/2-2,s.y+8,4,s.h-16); }
    if(currentMapId==='rua' && s.w>100 && s.h>60){ g.strokeStyle='rgba(180,210,255,.22)'; g.lineWidth=2; g.strokeRect(s.x+5,s.y+5,s.w-10,s.h-10); }
    g.strokeStyle='rgba(120,160,210,.16)'; g.lineWidth=1; g.strokeRect(s.x+.5,s.y+.5,s.w-1,s.h-1);
    g.fillStyle='rgba(255,255,255,.13)';
    const n=Math.floor((horiz?s.w:s.h)/64);
    for(let i=1;i<=n;i++){ const px=horiz?s.x+i*64:s.x+s.w/2, py=horiz?s.y+s.h/2:s.y+i*64; g.beginPath(); g.arc(px,py,1.6,0,TAU); g.fill(); }
  }
  for(const c of crates){
    if(currentMapId==='rua'){
      g.fillStyle=th.crate; g.fillRect(c.x,c.y,c.w,c.h); g.fillStyle='#222b1e'; g.fillRect(c.x,c.y,c.w,6);
      g.strokeStyle=th.crateLine; g.lineWidth=2; g.strokeRect(c.x+3,c.y+3,c.w-6,c.h-6);
      g.fillStyle='rgba(170,210,255,.35)'; const gw=Math.min(34,c.w*.28); g.fillRect(c.x+c.w*.22,c.y+5,gw,c.h-10); g.fillRect(c.x+c.w*.68,c.y+5,gw*.7,c.h-10);
      g.fillStyle='#151a12'; g.fillRect(c.x+4,c.y+3,12,6); g.fillRect(c.x+c.w-16,c.y+3,12,6); g.fillRect(c.x+4,c.y+c.h-9,12,6); g.fillRect(c.x+c.w-16,c.y+c.h-9,12,6);
      g.fillStyle='rgba(255,220,120,.5)'; g.fillRect(c.x+c.w-5,c.y+6,3,6); g.fillRect(c.x+c.w-5,c.y+c.h-12,3,6);
    } else if(currentMapId==='lab'){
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
  memoryCache=document.createElement('canvas'); memoryCache.width=Math.ceil(WORLD.w*MEMORY_SCALE); memoryCache.height=Math.ceil(WORLD.h*MEMORY_SCALE);
  const m=memoryCacheCtx=memoryCache.getContext('2d'); m.scale(MEMORY_SCALE,MEMORY_SCALE);
  m.fillStyle='rgba(120,165,215,.07)'; m.strokeStyle='rgba(165,200,235,.48)'; m.lineWidth=2;
  m.beginPath(); for(const s of walls) m.rect(s.x,s.y,s.w,s.h); m.fill(); m.stroke();
  m.fillStyle='rgba(255,190,80,.06)'; m.strokeStyle='rgba(255,205,105,.55)';
  m.beginPath(); for(const c of crates) m.rect(c.x,c.y,c.w,c.h); m.fill(); m.stroke();
}
/* Recorte da viewport (com margem p/ o tremor de câmera) de um cache do
   tamanho do mundo, já dentro do contexto traduzido p/ coordenadas do mundo. */
function blitWorldCache(cache,scale){
  const mx=40;
  const sx=clamp(Math.floor(cam.x)-mx,0,WORLD.w-1), sy=clamp(Math.floor(cam.y)-mx,0,WORLD.h-1);
  const sw=clamp(Math.ceil(W+mx*2),1,WORLD.w-sx), sh=clamp(Math.ceil(H+mx*2),1,WORLD.h-sy);
  ctx.drawImage(cache, sx*scale, sy*scale, sw*scale, sh*scale, sx, sy, sw, sh);
}

/* ============ RENDER ============ */
/* Frustum culling simples: fora da viewport (+80px de margem) a entidade
   nem entra no canvas — evita chamadas de desenho fora da tela. */
function inView(x,y,m){ const mm=(typeof m==='number')?m:80; return x>=cam.x-mm && x<=cam.x+W+mm && y>=cam.y-mm && y<=cam.y+H+mm; }
function draw(){
  ctx.clearRect(0,0,W,H);
  const shx=rand(-cam.shake,cam.shake), shy=rand(-cam.shake,cam.shake);
  const ox=-cam.x+shx, oy=-cam.y+shy;
  ctx.save(); ctx.translate(ox,oy);
  // cenário estático (chão, detalhes, grade, paredes e coberturas):
  // recorte da viewport do cache rasterizado 1x por missão — nada de
  // redesenhar o piso e as paredes primitiva por primitiva por frame.
  if(worldCache && worldCache.width===WORLD.w && worldCache.height===WORLD.h) blitWorldCache(worldCache,1);
  else { ctx.fillStyle=mapTheme().floor; ctx.fillRect(cam.x-40,cam.y-40,W+80,H+80); }
  // ondas dos passos: anéis fracos na posição de quem anda por perto
  for(const r of footstepRipples){ const a=clamp(r.ttl/r.max,0,1)*.4; ctx.strokeStyle='rgba(125,215,245,'+a+')'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(r.x,r.y,r.r,0,TAU); ctx.stroke(); }
  // caixas de loot: caixa militar dourada pulsante (aberta fica apagada)
  for(const c of lootCrates){ if(!inView(c.x,c.y)) continue; const bobY=c.opened?0:Math.sin(c.bob)*2.5;
    ctx.save(); ctx.translate(c.x,c.y+bobY);
    ctx.fillStyle='rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(0,11,16,5,0,0,TAU); ctx.fill();
    if(c.opened){ ctx.globalAlpha=.38; ctx.fillStyle='#4a3a14'; roundRect(-16,-12,32,24,4); ctx.fill(); ctx.strokeStyle='#6b5518'; ctx.lineWidth=1.5; roundRect(-16,-12,32,24,4); ctx.stroke(); ctx.fillStyle='#8a6d1f'; ctx.font='700 9px "Chakra Petch"'; ctx.textAlign='center'; ctx.fillText('ABERTA',0,3); }
    else {
      const pulse=.6+Math.sin(c.bob*1.6)*.3;
      ctx.strokeStyle='rgba(255,176,32,'+pulse+')'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,22+Math.sin(c.bob*1.6)*2,0,TAU); ctx.stroke();
      ctx.fillStyle='#5a4310'; roundRect(-16,-12,32,24,4); ctx.fill(); ctx.strokeStyle='#ffb020'; ctx.lineWidth=1.8; roundRect(-16,-12,32,24,4); ctx.stroke();
      ctx.fillStyle='#ffb020'; ctx.fillRect(-16,-2,32,4); ctx.fillRect(-3,-12,6,24);
      ctx.fillStyle='#ffe9a8'; ctx.font='900 12px "Chakra Petch"'; ctx.textAlign='center'; ctx.fillText('?',0,-18);
      ctx.font='700 8px "Chakra Petch"'; ctx.fillText('LOOT',0,21);
    }
    ctx.restore(); }
  // objetos táticos do mapa: disjuntores (amarelo = ligado, vermelho
  // piscando = ala apagada) e tubulações/extintores de vapor
  if(typeof mapProps!=='undefined') for(const p of mapProps){
    if(!inView(p.x,p.y)) continue;
    ctx.save(); ctx.translate(p.x,p.y);
    ctx.fillStyle='rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(0,10,14,5,0,0,TAU); ctx.fill();
    if(p.type==='breaker'){
      const off=p.offUntil>performance.now();
      ctx.fillStyle= off?'#3f1d1d':'#2a2410'; roundRect(-13,-15,26,30,4); ctx.fill();
      ctx.strokeStyle= off?'#ff3b4e':'#ffb020'; ctx.lineWidth=1.8; roundRect(-13,-15,26,30,4); ctx.stroke();
      ctx.fillStyle= off?'#ff3b4e':'#ffd27a'; ctx.font='900 15px Inter'; ctx.textAlign='center';
      ctx.fillText('⚡',0,2);
      ctx.font='700 7.5px "Chakra Petch"'; ctx.fillText(off?'APAGADO':'DISJUNTOR',0,26);
      if(off){ ctx.strokeStyle='rgba(255,59,78,.35)'; ctx.lineWidth=1.5; ctx.beginPath(); ctx.arc(0,0,430*.18,0,TAU); ctx.stroke(); }
    } else {
      const cooling=p.coolUntil>performance.now();
      ctx.fillStyle= cooling?'#233043':'#3d2f16'; roundRect(-11,-13,22,26,5); ctx.fill();
      ctx.strokeStyle= cooling?'#5b7ba5':'#ffb020'; ctx.lineWidth=1.7; roundRect(-11,-13,22,26,5); ctx.stroke();
      ctx.fillStyle='#e8eef6'; ctx.font='900 12px Inter'; ctx.textAlign='center'; ctx.fillText('💨',0,1);
      ctx.fillStyle= cooling?'#8fb6dd':'#ffd27a'; ctx.font='700 7.5px "Chakra Petch"'; ctx.fillText('VAPOR',0,23);
    }
    ctx.restore();
  }
  // extração
  if(extract){ const pulse=1+Math.sin(performance.now()/300)*.06;
    ctx.strokeStyle='#2ee06f'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(extract.x,extract.y,extract.r*pulse,0,TAU); ctx.stroke();
    ctx.fillStyle='rgba(46,224,111,.12)'; ctx.beginPath(); ctx.arc(extract.x,extract.y,extract.r*pulse,0,TAU); ctx.fill();
    ctx.fillStyle='#2ee06f'; ctx.font='700 26px Inter'; ctx.textAlign='center'; ctx.fillText('⬆',extract.x,extract.y+9);
    ctx.font='700 12px "Chakra Petch"'; ctx.fillText('EXTRAÇÃO',extract.x,extract.y+extract.r+18); }
  // pickups
  for(const p of pickups){ if(!inView(p.x,p.y)) continue; const bobY=Math.sin(p.bob)*3;
    ctx.save(); ctx.translate(p.x,p.y+bobY);
    ctx.fillStyle='rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(0,10,13,5,0,0,TAU); ctx.fill();
    if(p.kind==='medkit'){ ctx.fillStyle='#e8eef6'; roundRect(-11,-11,22,22,5); ctx.fill(); ctx.fillStyle='#ff3b4e'; ctx.fillRect(-3,-8,6,16); ctx.fillRect(-8,-3,16,6); }
    else if(p.kind==='armor'){ ctx.fillStyle='#22d3ee'; roundRect(-11,-12,22,24,5); ctx.fill(); ctx.fillStyle='#0b3542'; ctx.fillRect(-6,-12,12,7); }
    else if(p.kind==='ammo'){ ctx.fillStyle='#8a6d1f'; roundRect(-11,-9,22,18,3); ctx.fill(); ctx.fillStyle='#ffb020'; ctx.fillRect(-11,-3,22,5); }
    else { // arma no chão: base + miniatura real da arma + nome, na cor da raridade
      const rc=(p.rarity&&RARITIES[p.rarity])?RARITIES[p.rarity].color:'#ffb020';
      ctx.fillStyle='rgba(10,15,24,.92)'; roundRect(-27,-15,54,30,7); ctx.fill(); ctx.strokeStyle=rc; ctx.lineWidth=1.4; roundRect(-27,-15,54,30,7); ctx.stroke();
      ctx.save(); ctx.translate(0,-2); paintWeapon(ctx,p.weapon,.62); ctx.restore();
      ctx.fillStyle=rc; ctx.font='700 8.5px "Chakra Petch"'; ctx.textAlign='center'; ctx.fillText(WEAPONS[p.weapon].name.toUpperCase(),0,12);
      if(p.rarity&&p.rarity!=='comum'){ ctx.font='700 8px "Chakra Petch"'; ctx.fillText('★ '+RARITIES[p.rarity].name.toUpperCase(),0,-20); }
      if(p.attachment&&p.attachment!=='none'&&ATTACHMENTS[p.attachment]){ ctx.fillStyle='#7dd7f5'; ctx.font='700 8px "Chakra Petch"'; ctx.fillText((ATTACHMENTS[p.attachment].icon+' '+ATTACHMENTS[p.attachment].name).toUpperCase(),0,23); } }
    ctx.restore(); }
  // terminal da defesa de ponto: base, anel pulsante e barra de vida
  if(defendPoint && gameMode==='campaign'){
    const dp=defendPoint, pulse=1+Math.sin(performance.now()/280)*.05;
    ctx.save(); ctx.translate(dp.x,dp.y);
    ctx.strokeStyle= missionPhase==='extract' ? '#2ee06f' : '#ffb020'; ctx.lineWidth=2.5;
    ctx.beginPath(); ctx.arc(0,0,dp.r*pulse,0,TAU); ctx.stroke();
    ctx.fillStyle='rgba(255,176,32,.10)'; ctx.beginPath(); ctx.arc(0,0,dp.r*pulse,0,TAU); ctx.fill();
    ctx.fillStyle='#1c2a3f'; roundRect(-17,-17,34,34,7); ctx.fill();
    ctx.strokeStyle='#3d5a80'; ctx.lineWidth=1.6; roundRect(-17,-17,34,34,7); ctx.stroke();
    ctx.fillStyle= missionPhase==='extract' ? '#2ee06f' : '#22d3ee'; ctx.font='700 17px Inter'; ctx.textAlign='center'; ctx.fillText('⌖',0,6);
    ctx.font='700 10.5px "Chakra Petch"'; ctx.fillText(missionPhase==='extract'?'SALVO':'TERMINAL',0,dp.r+15);
    ctx.restore();
    ctx.fillStyle='rgba(0,0,0,.65)'; ctx.fillRect(dp.x-30,dp.y-dp.r-14,60,6);
    ctx.fillStyle= dp.hp/dp.maxhp>.35 ? '#ffb020' : '#ff3b4e'; ctx.fillRect(dp.x-30,dp.y-dp.r-14,60*clamp(dp.hp/dp.maxhp,0,1),6);
    if(missionPhase==='clear'){ ctx.fillStyle='#e8eef6'; ctx.font='700 12px "Chakra Petch"'; ctx.textAlign='center'; ctx.fillText(Math.max(0,Math.ceil(defendTimer))+'s',dp.x,dp.y-dp.r-20); }
  }
  // itens de inteligência da coleta: maleta brilhante com pulso
  for(const ci of collectItems){ if(ci.taken) continue; if(!inView(ci.x,ci.y)) continue; const bobY=Math.sin(ci.bob)*3;
    ctx.save(); ctx.translate(ci.x,ci.y+bobY);
    ctx.strokeStyle='rgba(255,176,32,'+(.55+Math.sin(ci.bob*1.4)*.25)+')'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,17+Math.sin(ci.bob*1.4)*2,0,TAU); ctx.stroke();
    ctx.fillStyle='#3a2c07'; roundRect(-11,-8,22,16,3); ctx.fill(); ctx.strokeStyle='#ffb020'; ctx.lineWidth=1.6; roundRect(-11,-8,22,16,3); ctx.stroke();
    ctx.fillStyle='#ffb020'; ctx.fillRect(-11,-1.5,22,3); ctx.fillRect(-3,-8,6,4);
    ctx.restore(); }
  // refém: civil de camisa laranja, mãos para cima até ser libertado
  if(hostage){
    const hg=hostage; ctx.save(); ctx.translate(hg.x,hg.y);
    ctx.fillStyle='rgba(0,0,0,.42)'; ctx.beginPath(); ctx.ellipse(3,5,hg.r+3,hg.r-1,0,0,TAU); ctx.fill();
    ctx.rotate(hg.rescued?hg.angle:0);
    const hstep=hg.rescued?Math.sin(hg.stepPhase||0)*3:0;
    ctx.fillStyle='#26221e'; ctx.beginPath(); ctx.ellipse(-3,-7+hstep*.4,4.4,3,0,0,TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(-3,7-hstep*.4,4.4,3,0,0,TAU); ctx.fill();
    ctx.strokeStyle='#e07b39'; ctx.lineWidth=5; ctx.lineCap='round';
    if(hg.rescued){ ctx.beginPath(); ctx.moveTo(4,-9); ctx.lineTo(12,-4); ctx.stroke(); ctx.beginPath(); ctx.moveTo(4,9); ctx.lineTo(12,4); ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(2,-9); ctx.lineTo(-8,-15); ctx.stroke(); ctx.beginPath(); ctx.moveTo(2,9); ctx.lineTo(-8,15); ctx.stroke(); }
    ctx.fillStyle='#e07b39'; ctx.beginPath(); ctx.arc(0,0,hg.r,0,TAU); ctx.fill();
    ctx.fillStyle='#b85c22'; ctx.beginPath(); ctx.arc(-1,0,hg.r-4.5,0,TAU); ctx.fill();
    ctx.fillStyle='#f2c09a'; ctx.beginPath(); ctx.arc(3,0,7.4,0,TAU); ctx.fill();
    ctx.fillStyle='#4a3220'; ctx.beginPath(); ctx.arc(2.4,0,6.8,Math.PI*.55,Math.PI*1.95); ctx.lineTo(2.4,0); ctx.closePath(); ctx.fill();
    ctx.rotate(hg.rescued?-hg.angle:0);
    ctx.fillStyle= hg.rescued ? '#2ee06f' : '#ffb020'; ctx.font='900 11px "Chakra Petch"'; ctx.textAlign='center';
    ctx.fillText(hg.rescued?'REFÉM LIVRE':'🧑 REFÉM',0,-hg.r-9);
    ctx.restore();
  }
  // (paredes e coberturas já estão no worldCache, recortado acima)
  // Porta trancada da sala do Keycard: dourada com 🔒 enquanto
  // fechada (a porta em si já está no worldCache como parede comum;
  // isto é só a marcação). Ao abrir, some (cache reconstruído).
  if(typeof lockedRoom!=='undefined' && lockedRoom && !lockedRoom.opened){
    const d=lockedRoom.door;
    ctx.fillStyle='#2a1f08'; ctx.fillRect(d.x,d.y,d.w,d.h);
    ctx.strokeStyle='#ffb020'; ctx.lineWidth=2; ctx.strokeRect(d.x+1,d.y+1,d.w-2,d.h-2);
    ctx.fillStyle='#ffb020'; ctx.font='900 13px Inter'; ctx.textAlign='center';
    ctx.fillText('🔒', d.x+d.w/2, d.y+d.h/2+5);
  }
  // bots: um só passe (antes eram dois); corpos e vivos desenham na
  // ordem do array — a sobreposição eventual de um corpo sobre um bot
  // vivo é o único efeito colateral aceito desta fusão.
  for(const b of bots){ if(!inView(b.x,b.y)) continue; drawAgent(b,b.dead); }
  if(player) drawPlayer();
  // alvo travado pelo disparo automático: cantoneiras vermelhas no inimigo
  if(player && player.autoTarget && !player.autoTarget.dead){
    const t=player.autoTarget, rr=t.r+9, c=8, pulse=Math.sin(performance.now()/90)*1.5;
    ctx.strokeStyle=settings.colorblind?'rgba(255,176,32,.95)':'rgba(255,59,78,.95)'; ctx.lineWidth=2.4; ctx.beginPath();
    for(const [sx,sy] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      ctx.moveTo(t.x+sx*(rr+pulse), t.y+sy*(rr+pulse)-sy*c);
      ctx.lineTo(t.x+sx*(rr+pulse), t.y+sy*(rr+pulse));
      ctx.lineTo(t.x+sx*(rr+pulse)-sx*c, t.y+sy*(rr+pulse));
    }
    ctx.stroke();
  }
  // granadas no ar / no chão prestes a explodir
  for(const g of grenades){ if(!inView(g.x,g.y)) continue; const blink=g.fuse<260?(Math.sin(performance.now()/40)>0?'#ff3b4e':'#ffb020'):'#ffb020'; ctx.fillStyle='#1f2937'; ctx.beginPath(); ctx.arc(g.x,g.y,7,0,TAU); ctx.fill(); ctx.fillStyle=blink; ctx.beginPath(); ctx.arc(g.x,g.y,3,0,TAU); ctx.fill(); ctx.strokeStyle='rgba(255,59,78,.5)'; ctx.beginPath(); ctx.arc(g.x,g.y,16+Math.sin(performance.now()/90)*3,0,TAU); ctx.stroke(); }
  // balas
  ctx.fillStyle='#ffe9a8';
  for(const bl of bullets){ ctx.beginPath(); ctx.arc(bl.x,bl.y,1.7,0,TAU); ctx.fill(); ctx.strokeStyle='rgba(255,200,60,.35)'; ctx.lineWidth=1; ctx.beginPath(); ctx.moveTo(bl.x,bl.y); ctx.lineTo(bl.x-bl.vx*.016,bl.y-bl.vy*.016); ctx.stroke(); }
  // rastros de tiro: linha fina atrás da cabeça do rastro, que some
  // em ~70ms. Jogador = âmbar claro, inimigo = vermelho — dá para
  // ler de onde veio o tiro sem olhar para a bala.
  for(const t of tracers){
    const a=clamp(t.ttl/t.max,0,1);
    ctx.strokeStyle= t.from==='p' ? 'rgba(255,233,168,'+(a*.9)+')' : 'rgba(255,138,150,'+(a*.9)+')';
    ctx.lineWidth=2; ctx.beginPath();
    ctx.moveTo(t.x-t.vx*.05, t.y-t.vy*.05); ctx.lineTo(t.x,t.y); ctx.stroke();
  }
  // raios de habilidade/explosão marcados no chão: anel claro que esvazia
  for(const rf of radiusFx){
    if(rf.type==='emp'){
      /* Onda de choque EMP do Lince: 2 anéis concêntricos expandindo
         rápido + arcos elétricos em zigue-zague até os bots atordoados.
         O zigue-zague usa rand() por frame de propósito: o tremor é o
         que vende o arco elétrico. Máx. 6 arcos, sem alocação. */
      const pr=1-clamp(rf.ttl/rf.max,0,1), fa=(1-pr)*.9;
      ctx.lineWidth=2.5;
      ctx.strokeStyle='rgba(34,211,238,'+fa+')';
      ctx.beginPath(); ctx.arc(rf.x,rf.y,rf.r*(.3+.7*pr),0,TAU); ctx.stroke();
      ctx.strokeStyle='rgba(192,132,252,'+(fa*.8)+')';
      ctx.beginPath(); ctx.arc(rf.x,rf.y,rf.r*(.15+.7*pr),0,TAU); ctx.stroke();
      ctx.fillStyle='rgba(34,211,238,'+(fa*.06)+')';
      ctx.beginPath(); ctx.arc(rf.x,rf.y,rf.r*(.3+.7*pr),0,TAU); ctx.fill();
      let arcs=0;
      for(const b of bots){
        if(arcs>=6) break;
        if(b.dead || !(b.stunT>0)) continue;
        if(Math.hypot(b.x-rf.x,b.y-rf.y)>rf.r+40) continue;
        arcs++;
        ctx.strokeStyle='rgba(192,132,252,'+fa+')'; ctx.lineWidth=1.6;
        ctx.beginPath(); ctx.moveTo(rf.x,rf.y);
        for(let s=1;s<4;s++){
          const t=s/4;
          ctx.lineTo(rf.x+(b.x-rf.x)*t+rand(-14,14), rf.y+(b.y-rf.y)*t+rand(-14,14));
        }
        ctx.lineTo(b.x,b.y); ctx.stroke();
      }
      continue;
    }
    const a=clamp(rf.ttl/rf.max,0,1); ctx.strokeStyle='rgba(255,209,102,'+(0.25+a*0.55)+')'; ctx.lineWidth=2; ctx.setLineDash([10,7]); ctx.beginPath(); ctx.arc(rf.x,rf.y,rf.r,0,TAU); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle='rgba(255,176,32,'+(a*0.05)+')'; ctx.beginPath(); ctx.arc(rf.x,rf.y,rf.r,0,TAU); ctx.fill();
  }
  // partículas
  for(const p of parts){ ctx.globalAlpha=clamp(p.ttl/p.max,0,1); ctx.fillStyle=p.color; ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size); }
  ctx.globalAlpha=1;
  for(const f of floaters){ ctx.globalAlpha=clamp(f.ttl/900,0,1); ctx.fillStyle=f.color; ctx.font='700 13px Inter'; ctx.textAlign='center'; ctx.fillText(f.txt,f.x,f.y); }
  ctx.globalAlpha=1;
  // nuvens de vapor POR CIMA das entidades: nuvem densa esconde os dois
  // lados — quem está dentro/s atrás dela some para o outro lado (a
  // regra de visão losBlockedFull faz o bloqueio valer no combate).
  if(typeof steamClouds!=='undefined') for(const c of steamClouds){
    const fade=clamp(c.ttl/1400,0,1), a=.88*Math.min(1,fade+0.25);
    const grd=ctx.createRadialGradient(c.x,c.y,6,c.x,c.y,c.r);
    grd.addColorStop(0,'rgba(203,213,225,'+a+')'); grd.addColorStop(.62,'rgba(160,175,195,'+(a*.92)+')'); grd.addColorStop(1,'rgba(140,155,175,0)');
    ctx.fillStyle=grd; ctx.beginPath(); ctx.arc(c.x,c.y,c.r,0,TAU); ctx.fill();
    ctx.fillStyle='rgba(226,232,240,'+(a*.5)+')';
    ctx.beginPath(); ctx.arc(c.x-22,c.y-10,c.r*.42,0,TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(c.x+24,c.y+8,c.r*.38,0,TAU); ctx.fill();
  }
  ctx.restore();
  drawDarkness(shx,shy);
  drawMemoryOutlines(shx,shy);
}
/* Memória visual do cenário: FORA do cone o mapa continua escuro, mas
   paredes e coberturas ganham um contorno fraco para o jogador navegar
   sem tentativa e erro. Só geometria estática — inimigos, pickups e
   qualquer coisa viva continuam invisíveis fora do cone. */
function drawMemoryOutlines(shx,shy){
  const ox=-cam.x+shx, oy=-cam.y+shy;
  ctx.save(); ctx.translate(ox,oy);
  // preenchimento fantasma + contorno NÍTIDO: fora do cone o cenário tem
  // que ser legível de relance no celular, não um sussurro de 17% de alpha.
  // Os contornos vêm do memoryCache (rasterizado 1x por missão, em meia
  // resolução): por frame é só o recorte da viewport com drawImage.
  if(memoryCache) blitWorldCache(memoryCache,MEMORY_SCALE);
  ctx.restore();
}
function roundRect(x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }
const BOT_SKINS=[['#7c2d3e','#5b1f2c','#1f2937'],['#5b3a1e','#42300f','#23272f'],['#374151','#262c36','#111827']];
/* COR DE CONTORNO POR TIPO TÁTICO — a silhueta se lê pela COR antes
   da forma: tanque = vermelho, rush = amarelo, atirador = ciano,
   padrão = rosa. Só troca de strokeStyle, sem custo novo. No modo
   daltonismo as cores mudam para a paleta segura, e o marcador de
   forma acima do bot (quadrado/triângulo/divisas/losango) continua
   valendo como segundo canal — a leitura não depende só de cor. */
const KIND_OUTLINE={tank:'#ff3b4e',rush:'#ffb020',sniper:'#22d3ee',std:'#ff8a96'};
const KIND_OUTLINE_CB={tank:'#ff3b4e',rush:'#fbbf24',sniper:'#38bdf8',std:'#e879f9'};
function drawAgent(b,dead){
  if(b.isBoss && !dead){
    ctx.save(); ctx.translate(b.x,b.y);
    ctx.fillStyle='rgba(0,0,0,.5)'; ctx.beginPath(); ctx.ellipse(4,7,30,20,0,0,TAU); ctx.fill();
    if(b.cloakT>0) ctx.globalAlpha=.28;
    if(b.shieldT>0){ ctx.strokeStyle='rgba(34,211,238,.9)'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(0,0,36,0,TAU); ctx.stroke(); ctx.fillStyle='rgba(34,211,238,.12)'; ctx.beginPath(); ctx.arc(0,0,36,0,TAU); ctx.fill(); }
    ctx.rotate(b.angle);
    const bc=b.bossDef?b.bossDef.color:'#ff3b4e';
    ctx.fillStyle='#14100c'; ctx.beginPath(); ctx.ellipse(-4,-11,6,4,0,0,TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(-4,11,6,4,0,0,TAU); ctx.fill();
    ctx.fillStyle=bc; ctx.beginPath(); ctx.arc(0,0,23,0,TAU); ctx.fill();
    ctx.fillStyle='#111827'; ctx.beginPath(); ctx.arc(-2,0,17,0,TAU); ctx.fill();
    ctx.strokeStyle=bc; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(-2,0,12,0,TAU); ctx.stroke();
    ctx.strokeStyle=bc; ctx.lineWidth=6; ctx.lineCap='round'; ctx.beginPath(); ctx.moveTo(5,-13); ctx.lineTo(17,-4); ctx.stroke(); ctx.beginPath(); ctx.moveTo(5,13); ctx.lineTo(19,4); ctx.stroke();
    ctx.save(); ctx.translate(15,0); paintWeapon(ctx,b.weapon,.78); ctx.restore();
    ctx.fillStyle='#e8b58c'; ctx.beginPath(); ctx.arc(4,0,9,0,TAU); ctx.fill();
    ctx.fillStyle='#0b0f16'; ctx.beginPath(); ctx.arc(3,0,8.4,Math.PI*.55,Math.PI*1.95); ctx.lineTo(3,0); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#ff3b4e'; ctx.beginPath(); ctx.arc(8,0,4,0,TAU); ctx.fill();
    // flash de dano do boss (só fora da camuflagem — o flash não pode
    // revelar a Fantasma escondida)
    if(b.cloakT<=0 && b._hitFlashT>performance.now()){ ctx.globalAlpha=.75; ctx.fillStyle='#ffffff'; ctx.beginPath(); ctx.arc(0,0,23,0,TAU); ctx.fill(); ctx.globalAlpha=1; }
    ctx.rotate(-b.angle); ctx.fillStyle=bc; ctx.font='900 13px "Chakra Petch"'; ctx.textAlign='center'; ctx.fillText('👑 '+b.bossDef.name,0,-42);
    if(b.stunT>0){ ctx.fillStyle='#22d3ee'; ctx.font='900 16px Inter'; ctx.fillText('⚡ ATORDOADO',0,-56); }
    ctx.restore();
    ctx.fillStyle='rgba(0,0,0,.65)'; ctx.fillRect(b.x-30,b.y-36,60,6); ctx.fillStyle='#ff3b4e'; ctx.fillRect(b.x-30,b.y-36,60*clamp(b.hp/b.maxhp,0,1),6);
    return;
  }
  const skin=BOT_SKINS[b.variant%BOT_SKINS.length];
  // Tipo tático pela arma — lido pela SILHUETA antes da barra de vida:
  // escopeta/lança-granadas = TANQUE (largo, placa quadrada), SMG/duplas
  // = RUSH (enxuto, listras diagonais), DMR = ATIRADOR (estreito, cano
  // longo, triângulo), resto = padrão (losango).
  const bkind = (b.weapon==='shotgun'||b.weapon==='launcher') ? 'tank' : (b.weapon==='smg'||b.weapon==='dual') ? 'rush' : b.weapon==='dmr' ? 'sniper' : 'std';
  const vr = b.r * (bkind==='tank'?1.3 : bkind==='rush'?.82 : bkind==='sniper'?.94 : 1);
  ctx.save(); ctx.translate(b.x,b.y);
  if(b.stunT>0){ ctx.strokeStyle='rgba(34,211,238,.8)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,b.r+8,0,TAU); ctx.stroke(); }
  // sombra
  ctx.fillStyle='rgba(0,0,0,.42)'; ctx.beginPath(); ctx.ellipse(3,5,b.r+3,b.r-1,0,0,TAU); ctx.fill();
  if(dead){ ctx.rotate(b.angle+1.2); ctx.globalAlpha=.8; ctx.fillStyle='#3a1520'; ctx.beginPath(); ctx.arc(0,0,b.r+6,0,TAU); ctx.fill(); }
  ctx.rotate(b.angle);
  const step=Math.sin(b.stepPhase||0)*3.2;
  // botas (alternam ao andar)
  ctx.fillStyle='#14100c'; ctx.beginPath(); ctx.ellipse(-3,-7.5+step*.4,4.6,3.2,0,0,TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(-3,7.5-step*.4,4.6,3.2,0,0,TAU); ctx.fill();
  // mochila atrás
  ctx.fillStyle=dead?'#2b313c':skin[1]; roundRect(-15,-8,8,16,3); ctx.fill();
  // ombros / colete
  ctx.fillStyle=dead?'#4b5563':skin[0]; ctx.beginPath(); ctx.arc(0,-10.5,6.4,0,TAU); ctx.fill(); ctx.beginPath(); ctx.arc(0,10.5,6.4,0,TAU); ctx.fill();
  // torso blindado com placas — a FORMA muda por tipo
  if(bkind==='tank'){ ctx.fillRect(-vr*.62,-vr*1.02,vr*1.3,vr*2.04); }
  else if(bkind==='sniper'){ ctx.beginPath(); ctx.ellipse(1,0,vr*1.12,vr*.72,0,0,TAU); ctx.fill(); }
  ctx.beginPath(); ctx.arc(0,0,vr,0,TAU); ctx.fill();
  ctx.fillStyle=dead?'#374151':skin[1];
  if(bkind==='sniper'){ ctx.beginPath(); ctx.ellipse(0,0,Math.max(3,vr*1.02),Math.max(3,vr*.6),0,0,TAU); ctx.fill(); }
  else { ctx.beginPath(); ctx.arc(-1,0,Math.max(3,vr-4.5),0,TAU); ctx.fill(); }
  // contorno CLARO do inimigo: é o que separa o bot do cenário no cone
  // — e a COR dele diz o tipo de relance (ver KIND_OUTLINE acima)
  if(!dead){ ctx.strokeStyle=settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind]; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(0,0,vr,0,TAU); ctx.stroke(); }
  ctx.strokeStyle='rgba(255,255,255,.14)'; ctx.lineWidth=1.2; ctx.beginPath(); ctx.arc(-1,0,Math.max(2,vr-8),0,TAU); ctx.stroke();
  if(!dead && bkind==='rush'){ ctx.strokeStyle='rgba(255,220,120,1)'; ctx.lineWidth=2.8; ctx.beginPath(); ctx.moveTo(-vr*.5,-vr*.45); ctx.lineTo(vr*.35,vr*.45); ctx.moveTo(-vr*.15,-vr*.6); ctx.lineTo(vr*.7,vr*.3); ctx.stroke(); } // listras do rush
  if(!dead && bkind==='tank'){ ctx.strokeStyle='rgba(255,255,255,.65)'; ctx.lineWidth=2.2; ctx.strokeRect(-vr*.45,-vr*.8,vr*.9,vr*1.6); } // placa do tanque
  if(!dead){ ctx.fillStyle='rgba(255,59,78,.85)'; ctx.fillRect(3,-8.5,3.4,5); } // faixa de identificação
  // braços até a arma
  ctx.strokeStyle=dead?'#3a4150':skin[0]; ctx.lineWidth=5; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(4,-9); ctx.lineTo(13,-3.4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4,9); ctx.lineTo(16,3); ctx.stroke();
  // arma (miniatura real do tipo que o bot carrega; DMR com cano maior)
  ctx.save(); ctx.translate(11,0); paintWeapon(ctx,b.weapon,bkind==='sniper'?.72:bkind==='tank'?.6:.52); ctx.restore();
  if(!dead && b.reloading>0){ ctx.rotate(-b.angle); ctx.fillStyle='#ffd27a'; ctx.font='900 12px Inter'; ctx.textAlign='center'; ctx.fillText('↻',0,-vr-6); ctx.rotate(b.angle); } // bot recarregando = janela aberta
  // mãos + cabeça com capacete e visor
  ctx.fillStyle='#e8b58c'; ctx.beginPath(); ctx.arc(13,-3.2,3.1,0,TAU); ctx.fill(); ctx.beginPath(); ctx.arc(16,2.8,3.1,0,TAU); ctx.fill();
  ctx.fillStyle='#e8b58c'; ctx.beginPath(); ctx.arc(3,0,7.6,0,TAU); ctx.fill();
  ctx.fillStyle=dead?'#111':skin[2]; ctx.beginPath(); ctx.arc(2.4,0,7,Math.PI*.55,Math.PI*1.95); ctx.lineTo(2.4,0); ctx.closePath(); ctx.fill();
  ctx.fillStyle=dead?'#222':'#ff3b4e'; ctx.beginPath(); ctx.arc(6.8,0,3.1,0,TAU); ctx.fill(); // visor
  // flash de dano: o bot pisca branco por ~80ms ao tomar tiro
  // (_hitFlashT é marcado em damage(), jogo.js)
  if(!dead && b._hitFlashT>performance.now()){ ctx.globalAlpha=.75; ctx.fillStyle='#ffffff'; ctx.beginPath(); ctx.arc(0,0,vr,0,TAU); ctx.fill(); ctx.globalAlpha=1; }
  ctx.restore();
  if(!dead){ // mini barra de vida quando ferido
    if(b.hp<b.maxhp){ ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(b.x-16,b.y-26,32,4); ctx.fillStyle=settings.colorblind?'#fbbf24':'#ff3b4e'; ctx.fillRect(b.x-16,b.y-26,32*clamp(b.hp/b.maxhp,0,1),4); }
    // marcador de FORMA por tipo, acima do bot: quadrado=tanque,
    // triângulo=atirador, divisas=rush, losango=padrão (não depende de cor)
    ctx.save(); ctx.translate(b.x,b.y-40); ctx.strokeStyle=settings.colorblind?KIND_OUTLINE_CB[bkind]:KIND_OUTLINE[bkind]; ctx.lineWidth=2.6; ctx.beginPath();
    if(bkind==='tank'){ ctx.rect(-7,-7,14,14); }
    else if(bkind==='sniper'){ ctx.moveTo(0,-8); ctx.lineTo(8,7); ctx.lineTo(-8,7); ctx.closePath(); }
    else if(bkind==='rush'){ ctx.moveTo(-8,-5); ctx.lineTo(0,1); ctx.lineTo(8,-5); ctx.moveTo(-8,2); ctx.lineTo(0,8); ctx.lineTo(8,2); }
    else { ctx.moveTo(0,-8); ctx.lineTo(7,0); ctx.lineTo(0,8); ctx.lineTo(-7,0); ctx.closePath(); }
    ctx.stroke(); ctx.restore();
    if(b.state==='engage'){ ctx.fillStyle=settings.colorblind?'#fbbf24':'#ff3b4e'; ctx.font='900 15px Inter'; ctx.textAlign='center'; ctx.fillText('!',b.x,b.y-52); }
    else if(b.state==='alert'){ ctx.fillStyle='#ffb020'; ctx.font='900 15px Inter'; ctx.textAlign='center'; ctx.fillText('?',b.x,b.y-52); }
    // Portador do Keycard: brilho dourado discreto (🔑 pulsante) acima
    // do bot — é o único sinal de quem destrava a sala trancada.
    if(b.keycard){
      const kp=.6+Math.sin(performance.now()/160)*.4;
      ctx.fillStyle='rgba(255,210,122,'+kp+')'; ctx.font='900 15px Inter'; ctx.textAlign='center';
      ctx.fillText('🔑',b.x,b.y-64);
    }
  }
}
function drawPlayer(){
  const p=player, hpal=effectiveHeroPalette(p.hero||selectedHero);
  /* Rastro cinético da Flecha: as imagens-fantasma ficam ATRÁS do corpo,
     desenhadas antes de qualquer coisa do jogador. */
  drawAfterimages();
  ctx.save(); ctx.translate(p.x,p.y);
  ctx.fillStyle='rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(3,5,p.r+3,p.r-1,0,0,TAU); ctx.fill();
  if(p.adrenT>0){ ctx.strokeStyle='rgba(46,224,111,.7)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,p.r+6+Math.sin(performance.now()/90)*2,0,TAU); ctx.stroke(); }
  if(p.rollT>0){ ctx.rotate(p.rollT*18); ctx.globalAlpha=.92; }
  if(spawnProt>0){ ctx.strokeStyle='rgba(34,211,238,.7)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,p.r+7+Math.sin(performance.now()/120)*2,0,TAU); ctx.stroke(); }
  ctx.rotate(p.angle);
  const step=Math.sin(p.stepPhase||0)*3.2;
  // botas (alternam ao andar) — sob o corpo, como antes
  ctx.fillStyle='#0d1512'; ctx.beginPath(); ctx.ellipse(-3,-7.5+step*.4,4.6,3.2,0,0,TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(-3,7.5-step*.4,4.6,3.2,0,0,TAU); ctx.fill();
  // porte do herói: Muralha maior, Flecha mais enxuto — o sprite
  // assado (96x96, raio pal.r) é escalado para o raio em campo (vr)
  const vr=p.r*((hpal.r||34)/34);
  const spr=heroSprite(p.hero||selectedHero), sc=vr/(hpal.r||34);
  ctx.drawImage(spr.img,-48*sc,-48*sc,96*sc,96*sc);
  if(p.armor>0){ ctx.strokeStyle='rgba(34,211,238,.75)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,vr-1.5,-.7,.7); ctx.stroke(); } // brilho do colete extra
  /* Escudo hexagonal da Muralha: arco frontal de ~110° (3 segmentos com
     folga entre eles), orientado para a mira — substitui o círculo liso.
     As faíscas ao bloquear um tiro já existem em damage() (jogo.js). */
  if(p.shieldT>0){
    ctx.fillStyle='rgba(34,211,238,.10)';
    ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,vr+10,-0.96,0.96); ctx.closePath(); ctx.fill();
    ctx.lineWidth=6; ctx.strokeStyle='rgba(34,211,238,.25)';
    ctx.beginPath(); ctx.arc(0,0,vr+10,-0.96,0.96); ctx.stroke();
    ctx.lineWidth=2.5; ctx.strokeStyle='rgba(190,242,255,.95)';
    ctx.beginPath();
    for(const [a0,a1] of [[-0.96,-0.33],[-0.26,0.26],[0.33,0.96]]){ ctx.moveTo(Math.cos(a0)*(vr+10),Math.sin(a0)*(vr+10)); ctx.arc(0,0,vr+10,a0,a1); }
    ctx.stroke();
  }
  // braços
  ctx.strokeStyle=hpal.torso; ctx.lineWidth=5; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(4,-9); ctx.lineTo(13,-3.4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4,9); ctx.lineTo(16,3); ctx.stroke();
  // arma atual com recuo: volta alguns px para trás no instante do tiro
  const recT=p.lastShot?clamp(1-(performance.now()-p.lastShot)/90,0,1):0;
  const rec=recT*((WEAPONS[p.weapon]&&WEAPONS[p.weapon].kick)||2)*1.4;
  ctx.save(); ctx.translate(11-rec,0); paintWeapon(ctx,p.weapon,.55,weaponSkinPalette()); ctx.restore();
  // mãos (a cabeça/capacete/visor já vêm no sprite assado)
  ctx.fillStyle='#f2c09a'; ctx.beginPath(); ctx.arc(13,-3.2,3.1,0,TAU); ctx.fill(); ctx.beginPath(); ctx.arc(16,2.8,3.1,0,TAU); ctx.fill();
  if(p.reloading>0){ ctx.rotate(-p.angle); ctx.fillStyle='#ffb020'; ctx.font='700 11px Inter'; ctx.textAlign='center'; ctx.fillText('RECARREGANDO',0,-26); }
  ctx.restore();
  if(p.reloading>0 && p.reloadTotal){ // arco de recarga em volta do personagem: a janela de vulnerabilidade, legível sem olhar o HUD
    const rp=clamp(1-p.reloading/p.reloadTotal,0,1);
    ctx.strokeStyle='rgba(0,0,0,.55)'; ctx.lineWidth=4; ctx.beginPath(); ctx.arc(p.x,p.y,p.r+13,0,TAU); ctx.stroke();
    ctx.strokeStyle='#ffb020'; ctx.lineWidth=4; ctx.beginPath(); ctx.arc(p.x,p.y,p.r+13,-Math.PI/2,-Math.PI/2+rp*TAU); ctx.stroke();
  }
  // retícula
  if(!isTouch){ const mx=mouse.x,my=mouse.y; ctx.strokeStyle=p.autoTarget?'rgba(255,59,78,.95)':'rgba(255,255,255,.85)'; ctx.lineWidth=1.6;
    ctx.beginPath(); ctx.arc(mx,my,player.aiming?7:11,0,TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(mx,my-16); ctx.lineTo(mx,my-6); ctx.moveTo(mx,my+6); ctx.lineTo(mx,my+16); ctx.moveTo(mx-16,my); ctx.lineTo(mx-6,my); ctx.moveTo(mx+6,my); ctx.lineTo(mx+16,my); ctx.stroke(); }
}
/* Rastro cinético da Flecha: até 6 imagens-fantasma do corpo assado,
   gravadas a cada ~40ms enquanto a Adrenalina ou o rolamento duram.
   Cada uma vive ~300ms e some — o slot é reutilizado (sem alocação
   por frame). O brilho ciano por baixo do fantasma é o que tinge a
   silhueta de azul-ciano sem precisar retintar o sprite. */
function drawAfterimages(){
  if(!player || player.hero!=='flecha' || typeof afterimages==='undefined') return;
  const pal=effectiveHeroPalette('flecha');
  const vr=player.r*((pal.r||34)/34), sc=vr/(pal.r||34);
  const spr=heroSprite('flecha');
  for(const s of afterimages){
    if(s.ttl<=0) continue;
    const a=clamp(s.ttl/s.max,0,1)*.25;
    ctx.save(); ctx.translate(s.x,s.y); ctx.rotate(s.angle);
    ctx.globalAlpha=a; ctx.fillStyle='#22d3ee';
    ctx.beginPath(); ctx.ellipse(0,0,player.r*1.15,player.r*.85,0,0,TAU); ctx.fill();
    ctx.globalAlpha=a;
    ctx.drawImage(spr.img,-48*sc,-48*sc,96*sc,96*sc);
    ctx.restore();
  }
  ctx.globalAlpha=1;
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
function coneSprite(range,half,rgb,peak){
  const key=Math.round(range)+'|'+Math.round(half*200)+'|'+rgb+'|'+Math.round(peak*100);
  let spr=coneSpriteCache[key];
  if(spr) return spr;
  const keys=Object.keys(coneSpriteCache); if(keys.length>28) delete coneSpriteCache[keys[0]];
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
  const ox=-cam.x+shx, oy=-cam.y+shy;
  dctx.clearRect(0,0,W,H);
  dctx.fillStyle= hasModifier('dark') ? 'rgba(1,2,5,0.988)' : 'rgba(2,3,7,0.965)'; dctx.fillRect(0,0,W,H);
  dctx.globalCompositeOperation='destination-out';
  const cut=(sx,sy,r,a0,a1,strong)=>{
    const g=dctx.createRadialGradient(sx,sy,10,sx,sy,r);
    g.addColorStop(0,'rgba(0,0,0,'+strong+')'); g.addColorStop(.65,'rgba(0,0,0,'+(strong*.75)+')'); g.addColorStop(1,'rgba(0,0,0,0)');
    dctx.fillStyle=g; dctx.beginPath(); dctx.moveTo(sx,sy); dctx.arc(sx,sy,r,a0,a1); dctx.closePath(); dctx.fill();
  };
  // ILUMINAÇÃO DO CONE SEM NENHUMA LINHA: luz difusa de verdade — o alpha
  // cai suavemente (smoothstep) ao se afastar do eixo do cone, somado a
  // uma queda radial longa; não existe borda definida em direção nenhuma,
  // só o brilho que apaga aos poucos. A forma vem do sprite cacheado
  // (coneSprite): um drawImage girado por cone, em vez das fatias com
  // gradiente recalculadas a cada frame.
  // visão ao redor do jogador (curta, em todas as direções)
  cut(player.x+ox,player.y+oy,hasModifier('dark')?62:86,-Math.PI,Math.PI,.96);
  // cone de tiro do jogador — forma e alcance da arma equipada
  const pc=playerCone();
  drawConeSprite(dctx, coneSprite(pc.range,pc.half,'0,0,0',1), player.x+ox, player.y+oy, pc.range, player.angle);
  // cones de tiro dos bots — cada um com a forma da arma dele
  for(const b of bots){ if(b.dead)continue;
    if(b.isBoss && b.cloakT>0){ cut(b.x+ox,b.y+oy,34,-Math.PI,Math.PI,.35); continue; } // Fantasma camuflada quase some no escuro
    cut(b.x+ox,b.y+oy,b.isBoss?74:58,-Math.PI,Math.PI,.85);
    const bc=(typeof botCone==='function')?botCone(b):coneFor(b.weapon,false); // disjuntor desligado encolhe o cone visível do bot
    drawConeSprite(dctx, coneSprite(bc.range,bc.half,'0,0,0',.92), b.x+ox, b.y+oy, bc.range, b.angle);
  }
  // clarões e brilhos
  for(const f of flashes){ const s=f.r*(f.ttl/f.max); cut(f.x+ox,f.y+oy,s,-Math.PI,Math.PI,.95); }
  for(const p of pickups) cut(p.x+ox,p.y+oy,40,-Math.PI,Math.PI,.55);
  if(extract) cut(extract.x+ox,extract.y+oy,120,-Math.PI,Math.PI,.8);
  if(hostage) cut(hostage.x+ox,hostage.y+oy,52,-Math.PI,Math.PI,.6);
  if(defendPoint) cut(defendPoint.x+ox,defendPoint.y+oy,95,-Math.PI,Math.PI,.75);
  for(const ci of collectItems){ if(!ci.taken) cut(ci.x+ox,ci.y+oy,46,-Math.PI,Math.PI,.6); }
  for(const c of (typeof lootCrates!=='undefined'?lootCrates:[])){ if(!c.opened) cut(c.x+ox,c.y+oy,52,-Math.PI,Math.PI,.62); }
  // painéis táticos têm uma luzinha própria: dá para achar o disjuntor e
  // a tubulação no escuro sem revelar mais nada ao redor
  for(const p of (typeof mapProps!=='undefined'?mapProps:[])){ cut(p.x+ox,p.y+oy,p.type==='breaker'?44:36,-Math.PI,Math.PI,.6); }
  // A porta trancada também tem uma luzinha própria: dá para achar a
  // sala no escuro sem revelar o que tem dentro.
  if(typeof lockedRoom!=='undefined' && lockedRoom && !lockedRoom.opened){ const d=lockedRoom.door; cut(d.x+d.w/2+ox,d.y+d.h/2+oy,64,-Math.PI,Math.PI,.6); }
  // Rua à Noite: postes acesos criam bolsões de luz fixos no mapa
  if(currentMapId==='rua'){ for(let lx=420; lx<WORLD.w; lx+=760) for(let ly=300; ly<WORLD.h; ly+=620){ cut(lx+ox,ly+oy,120,-Math.PI,Math.PI,.5); } }
  // Laboratório: luz fria fraca no corredor central
  if(currentMapId==='lab'){ cut(WORLD.w/2+ox,WORLD.h/2+oy,170,-Math.PI,Math.PI,.28); }
  dctx.globalCompositeOperation='source-over';
  ctx.drawImage(dark,0,0,W,H);
  /* Luz do visor no escuro: um ponto de luz (r ~18) na cor do visor do
     herói, centrado na boca do capacete — o capacete brilha sutilmente
     na escuridão, sem revelar nada ao redor. Um gradiente radial por
     frame, só enquanto o jogador está vivo. */
  if(player && !player.dead && typeof heroVisorColor==='function'){
    const vc=heroVisorColor(player.hero||selectedHero);
    const vx=player.x+ox+Math.cos(player.angle)*7, vy=player.y+oy+Math.sin(player.angle)*7;
    const vg=ctx.createRadialGradient(vx,vy,1,vx,vy,18);
    vg.addColorStop(0,hexA(vc,.5)); vg.addColorStop(1,hexA(vc,0));
    ctx.fillStyle=vg; ctx.beginPath(); ctx.arc(vx,vy,18,0,TAU); ctx.fill();
    ctx.fillStyle=hexA(vc,.9); ctx.beginPath(); ctx.arc(vx,vy,2.6,0,TAU); ctx.fill();
  }
  // Tingimento quente da luz do cone — também SEM fatia dura e também via
  // sprite cacheado (antes: mais 30 fatias com gradiente em composite
  // 'overlay' por frame). O cone inteiro continua sendo só iluminação
  // que apaga aos poucos, sem borda, sem arco e sem contorno. A
  // intensidade vem das Configurações e a luz esquenta/clareia de leve
  // por um instante quando um inimigo entra no cone.
  const coneOp=(typeof settings!=='undefined' && typeof settings.coneOpacity==='number')?settings.coneOpacity:.55;
  const pulse=conePulseT>0?clamp(conePulseT/300,0,1):0; // pulso curto quando um inimigo ENTRA no cone
  const locked=!!(player.autoTarget && !player.autoTarget.dead);
  const baseA=0.02+coneOp*0.07+pulse*0.05+(locked?0.02:0);
  ctx.save(); ctx.translate(ox,oy); ctx.globalCompositeOperation='overlay';
  ctx.globalAlpha=clamp(baseA*1.35,0,.22);
  const tintSpr=coneSprite(pc.range,pc.half, locked?'255,170,150':'255,205,130', .55);
  ctx.translate(player.x,player.y); ctx.rotate(player.angle);
  ctx.drawImage(tintSpr,-pc.range,-pc.range,pc.range*2,pc.range*2);
  ctx.restore();
  // LASER DO BOSS SNIPER (Fantasma): desenhado DEPOIS da escuridão
  // (em coordenadas de tela), senão a escuridão o esconderia — e o
  // jogador precisa VÊ-LO para rolar no timing certo. Linha fina
  // vermelha pulsante na direção travada, com brilho e ponto na boca.
  for(const b of bots){
    if(b.isBoss && !b.dead && b.laserT>0){
      const a=b.laserAng||b.angle, len=720;
      const lp=.45+Math.sin(performance.now()/60)*.3;
      ctx.strokeStyle='rgba(255,59,78,'+lp+')'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(b.x+ox,b.y+oy); ctx.lineTo(b.x+Math.cos(a)*len+ox, b.y+Math.sin(a)*len+oy); ctx.stroke();
      ctx.strokeStyle='rgba(255,59,78,.16)'; ctx.lineWidth=7;
      ctx.beginPath(); ctx.moveTo(b.x+ox,b.y+oy); ctx.lineTo(b.x+Math.cos(a)*len+ox, b.y+Math.sin(a)*len+oy); ctx.stroke();
      ctx.fillStyle='#ff3b4e'; ctx.beginPath(); ctx.arc(b.x+Math.cos(a)*30+ox, b.y+Math.sin(a)*30+oy, 4, 0, TAU); ctx.fill();
    }
  }
}


/* ============ MINI-MAPA AO VIVO (HUD) ============
   Canvas pequeno (#minimap) no canto superior esquerdo do HUD,
   redesenhado no intervalo do HUD (200ms, em updateHUD) — não por
   frame, para não custar performance. Translúcido (fundo .55 + paredes
   e marcadores com alpha reduzido) e pointer-events:none (CSS): não
   atrapalha o jogo nem os controles de toque.
   Regra de visão — NADA de revelar patrulha: um inimigo só ganha
   marcador depois que o jogador já o enxergou (enemyInView: dentro do
   cone, sem parede/vapor no meio). O marcador tem memória curta (~6s
   após a última vez visto, apagando aos poucos) e some sozinho. A
   extração só aparece quando já existe (openExtraction, depois do
   objetivo/boss). Mostra também o jogador (ponto verde + risca da
   direção da mira), paredes/caixas simplificadas e o objetivo da
   missão (refém, terminal, itens de coleta). Funciona em campanha,
   Contrato Diário e Sobrevivência — em sobrevivência não há extração
   nem objetivo, então só aparecem jogador, paredes e inimigos vistos. */
let _mmCtx=null;
function drawMinimap(){
  const cv=document.getElementById('minimap'); if(!cv) return;
  const show = settings.minimap!==false && state==='play' && player && !player.dead && WORLD && WORLD.w>0 && WORLD.h>0;
  if(!show){
    if(cv.style.display!=='none'){ cv.style.display='none'; if(_mmCtx) _mmCtx.clearRect(0,0,cv.width,cv.height); }
    return;
  }
  if(cv.style.display!=='block') cv.style.display='block';
  if(!_mmCtx) _mmCtx=cv.getContext('2d');
  const g=_mmCtx, S=cv.width, pad=5, now=performance.now();
  const sc=Math.min((S-pad*2)/WORLD.w,(S-pad*2)/WORLD.h);
  const ox=(S-WORLD.w*sc)/2, oy=(S-WORLD.h*sc)/2;
  const X=x=>ox+x*sc, Y=y=>oy+y*sc;
  g.clearRect(0,0,S,S);
  g.fillStyle='rgba(5,8,13,.55)'; g.fillRect(0,0,S,S);
  // paredes simplificadas + caixas (só geometria estática, translúcida)
  g.fillStyle='rgba(165,200,235,.5)';
  for(const w of walls) g.fillRect(X(w.x),Y(w.y),Math.max(1,w.w*sc),Math.max(1,w.h*sc));
  g.fillStyle='rgba(255,205,105,.28)';
  for(const c of crates) g.fillRect(X(c.x),Y(c.y),Math.max(1,c.w*sc),Math.max(1,c.h*sc));
  // objetivo da missão (só o que existe na missão atual)
  if(hostage && !hostage.rescued){ g.fillStyle='#e07b39'; g.beginPath(); g.arc(X(hostage.x),Y(hostage.y),3.4,0,TAU); g.fill(); }
  if(defendPoint && missionPhase!=='extract'){ g.strokeStyle='#ffb020'; g.lineWidth=1.6; g.beginPath(); g.arc(X(defendPoint.x),Y(defendPoint.y),4,0,TAU); g.stroke(); }
  for(const ci of collectItems){ if(ci.taken) continue; g.fillStyle='#ffb020'; g.fillRect(X(ci.x)-2,Y(ci.y)-2,4,4); }
  // extração — SÓ quando já existe (objetivo/boss cumprido)
  if(extract){
    const pulse=1+Math.sin(now/280)*.12;
    g.strokeStyle='rgba(46,224,111,.95)'; g.lineWidth=2;
    g.beginPath(); g.arc(X(extract.x),Y(extract.y),5*pulse,0,TAU); g.stroke();
    g.fillStyle='#2ee06f'; g.beginPath(); g.arc(X(extract.x),Y(extract.y),2.2,0,TAU); g.fill();
  }
  // inimigos: só os JÁ VISTOS — marcador com memória curta (~6s)
  const enemyCol = settings.colorblind ? '#fbbf24' : '#ff3b4e';
  for(const b of bots){
    if(b.dead) continue;
    if(typeof enemyInView==='function' && enemyInView(b)) b._mmSeen=now;
    const age=now-(b._mmSeen||0);
    if(age>6000) continue;
    g.globalAlpha = age<4000 ? .95 : Math.max(.15, .95*(1-(age-4000)/2000));
    if(b.isBoss){
      g.fillStyle='#ffb020'; g.beginPath(); g.arc(X(b.x),Y(b.y),5,0,TAU); g.fill();
      g.strokeStyle=enemyCol; g.lineWidth=1.6; g.beginPath(); g.arc(X(b.x),Y(b.y),5,0,TAU); g.stroke();
    } else {
      g.fillStyle=enemyCol; g.beginPath(); g.arc(X(b.x),Y(b.y),3,0,TAU); g.fill();
    }
    g.globalAlpha=1;
  }
  // jogador: ponto verde + risca curta na direção da mira
  const px=X(player.x), py=Y(player.y), pcol= settings.colorblind ? '#38bdf8' : '#2ee06f';
  g.strokeStyle=pcol; g.lineWidth=1.8;
  g.beginPath(); g.moveTo(px,py); g.lineTo(px+Math.cos(player.angle)*9, py+Math.sin(player.angle)*9); g.stroke();
  g.fillStyle=pcol; g.beginPath(); g.arc(px,py,3.4,0,TAU); g.fill();
  g.strokeStyle='rgba(255,255,255,.85)'; g.lineWidth=1; g.beginPath(); g.arc(px,py,3.4,0,TAU); g.stroke();
}


export { buildWorldCache, blitWorldCache, draw, drawDarkness, drawMemoryOutlines, roundRect, drawAgent, drawPlayer, coneSprite, drawConeSprite, drawMinimap };
Object.assign(globalThis,{buildWorldCache,blitWorldCache,draw,drawDarkness,drawMemoryOutlines,roundRect,drawAgent,drawPlayer,coneSprite,drawConeSprite,drawMinimap});
