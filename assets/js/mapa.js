"use strict";
/* Last Echo — MAPA: temas, geração procedural do mapa, caixas de loot, passos dos bots,
   colisão/LOS e miniaturas das armas. */
/* ============ MUNDO E IMERSÃO: MAPAS, PASSOS E LOOT ============
   3 temas de mapa, cada um com paleta, piso, paredes e obstáculos
   próprios. O jogador escolhe o mapa inicial; as missões seguintes
   rodam na ordem galpao -> rua -> lab -> galpao... */
const MAP_THEMES={
  galpao:{id:'galpao',name:'Galpão Industrial',icon:'🏭',desc:'Prateleiras altas e contêineres. Corredores largos, cobertura pesada no centro.',floor:'#12100c',floorAlt:'rgba(255,190,60,.028)',grid:'rgba(255,200,90,.045)',wall:'#3a3325',wallTop:'#574d33',wallBot:'#241f14',crate:'#6b4f22',crateLine:'#8a6a2f',ambient:'galpao'},
  rua:{id:'rua',name:'Rua à Noite',icon:'🌃',desc:'Asfalto molhado, carros abandonados e becos. Postes criam bolsões de luz no escuro.',floor:'#0a0f16',floorAlt:'rgba(120,180,255,.03)',grid:'rgba(150,190,255,.04)',wall:'#2b3442',wallTop:'#3f4f66',wallBot:'#171d27',crate:'#3d4a3a',crateLine:'#5a6e52',ambient:'rua'},
  lab:{id:'lab',name:'Laboratório',icon:'🧪',desc:'Salas pequenas, bancadas e divisórias de vidro. Muitos cantos, emboscada em toda porta.',floor:'#0c1210',floorAlt:'rgba(80,255,200,.026)',grid:'rgba(120,255,210,.04)',wall:'#234038',wallTop:'#356557',wallBot:'#14251f',crate:'#2e4a44',crateLine:'#4a7a6e',ambient:'lab'},
};
const MAP_ORDER=['galpao','rua','lab'];
let selectedMapId='galpao'; // legado: não é mais usado para escolher mapa
let currentMapId='galpao';
let campaignMapSeed=Math.floor(Math.random()*99991);
function mapTheme(){ return MAP_THEMES[currentMapId]||MAP_THEMES.galpao; }
/* Mapa PROCEDURAL: não se escolhe. Cada missão sorteia um tema diferente
   da anterior (ordem embaralhada pela semente da campanha) e o genMap
   monta corredores, salas e coberturas novos na hora. */
function mapForMission(n){
  const order=MAP_ORDER.slice();
  // embaralha a ordem com a semente da campanha (determinístico dentro da campanha)
  let s=campaignMapSeed||7;
  for(let i=order.length-1;i>0;i--){ s=(s*1103515245+12345)%2147483648; const j=s%(i+1); const t=order[i]; order[i]=order[j]; order[j]=t; }
  return order[Math.max(0,(n||1)-1)%order.length];
}
function proceduralTheme(){ return MAP_ORDER[randi(0,MAP_ORDER.length-1)]; }
let lootCrates=[]; // {x,y,r,opened,kind,weapon,rarity,bob}
let footstepRipples=[]; // {x,y,r,ttl,max}
let lastStepSfxT=0;
function rollLootKind(){
  const r=Math.random();
  if(r<.30) return 'weapon';
  if(r<.55) return 'medkit';
  if(r<.72) return 'points';
  if(r<.86) return 'ammo';
  return 'armor';
}
function spawnLootCrates(count){
  lootCrates=[];
  const n=count||6;
  for(let i=0;i<n;i++){
    const s=freeSpot(300);
    if(solidAt(s.x,s.y,22)) continue;
    const kind=rollLootKind();
    const c={x:s.x,y:s.y,r:17,opened:false,kind:kind,bob:rand(0,TAU),weapon:null,rarity:'comum'};
    if(kind==='weapon'){ const pool=['smg','rifle','shotgun','dmr','dual','launcher','pistol']; c.weapon=pool[randi(0,pool.length-1)]; c.rarity=rollRarity(); }
    lootCrates.push(c);
  }
}
function openLootCrate(c){
  if(c.opened) return; c.opened=true;
  sfx.pickup(); noise(.18,.28,900); spawnParts(c.x,c.y,16,'#ffb020',220,420); spawnParts(c.x,c.y,8,'#ffe9a8',160,300);
  if(c.kind==='weapon' && c.weapon){
    const p=makePickup('weapon:'+c.weapon,c.x,c.y+6); p.rarity=c.rarity||'comum'; pickups.push(p);
    feed('📦 Caixa de loot: '+WEAPONS[c.weapon].name+'!');
    floaters.push({x:c.x,y:c.y-26,txt:'📦 '+WEAPONS[c.weapon].name,ttl:1100,color:'#ffd27a'});
  } else if(c.kind==='medkit'){
    pickups.push(makePickup('medkit',c.x,c.y+6)); feed('📦 Caixa de loot: kit médico!'); floaters.push({x:c.x,y:c.y-26,txt:'📦 KIT MÉDICO',ttl:1000,color:'#7bf0a8'});
  } else if(c.kind==='armor'){
    if(hasModifier('novest')){ score+=120; floaters.push({x:c.x,y:c.y-26,txt:'+120 PONTOS',ttl:1000,color:'#ffd27a'}); feed('📦 Caixa de loot: +120 pontos (sem colete no mapa)'); }
    else { pickups.push(makePickup('armor',c.x,c.y+6)); feed('📦 Caixa de loot: colete!'); floaters.push({x:c.x,y:c.y-26,txt:'📦 COLETE',ttl:1000,color:'#7dd7f5'}); }
  } else if(c.kind==='ammo'){
    pickups.push(makePickup('ammo',c.x,c.y+6)); feed('📦 Caixa de loot: munição!'); floaters.push({x:c.x,y:c.y-26,txt:'📦 MUNIÇÃO',ttl:1000,color:'#e8eef6'});
  } else { // points
    const pts=randi(120,220); score+=pts; feed('📦 Caixa de loot: +'+pts+' pontos!'); floaters.push({x:c.x,y:c.y-26,txt:'+'+pts+' PONTOS',ttl:1100,color:'#ffd27a'}); gainXp(10);
  }
  updateHUD();
}
/* Passos dos bots: ruído curto e grave, volume pela distância.
   Chamado pela IA quando o bot anda; limitado globalmente para
   não virar uma massa de ruído com muitos bots por perto. */
function playFootstep(vol, pan){
  if(settings.sound===false) return;
  const now=performance.now(); if(now-lastStepSfxT<120) return; lastStepSfxT=now; // throttle de passos: ~120ms
  const ac=audio(); if(!ac) return;
  try{
    const t=ac.currentTime, dur=.09, buf=getNoiseBuf(ac); if(!buf) return;
    const src=ac.createBufferSource(); src.buffer=buf;
    const f=ac.createBiquadFilter(); f.type='lowpass'; f.frequency.value=420;
    const g=ac.createGain(); g.gain.setValueAtTime(Math.max(.015,Math.min(.34,vol)),t); g.gain.exponentialRampToValueAtTime(.001,t+dur);
    let node=g;
    if(typeof ac.createStereoPanner==='function' && typeof pan==='number'){ const p=ac.createStereoPanner(); p.pan.value=clamp(pan,-.85,.85); g.connect(p); node=p; }
    src.connect(f); f.connect(g); node.connect(masterOut(ac));
    src.start(); try{ src.stop(t+dur+.05); }catch(e){}
  }catch(e){ noise(.07,Math.max(.02,Math.min(.2,vol)),380); }
}

/* ============ MAPA ============ */
function rectFree(x,y,w,h,pad){ return !walls.some(r=> x-pad<r.x+r.w && x+w+pad>r.x && y-pad<r.y+r.h && y+h+pad>r.y); }
/* ============ MINIATURAS DAS ARMAS ============
   Silhueta top-down desenhada por tipo — usada no HUD, no menu (arsenal)
   e nas armas caídas no chão, para cada arma ser reconhecível de relance. */
function paintWeapon(g,key,s,pal){
  s=s||1; g.save(); g.scale(s,s); g.lineJoin='round'; g.lineCap='round';
  const P0=pal||WEAPON_SKINS[0]; // sem paleta = acabamento de fábrica
  const steel=P0.steel, dark=P0.dark, grip=P0.grip, wood=P0.wood, accent=P0.accent;
  const R=(x,y,w,h,c)=>{ g.fillStyle=c; g.fillRect(x,y,w,h); };
  const P=(pts,c)=>{ g.fillStyle=c; g.beginPath(); g.moveTo(pts[0],pts[1]); for(let i=2;i<pts.length;i+=2)g.lineTo(pts[i],pts[i+1]); g.closePath(); g.fill(); };
  if(key==='pistol'){
    R(-13,-3.5,20,7,steel); R(5,-2.2,11,4.4,dark); R(14,-1.2,4,2.4,'#0b0f16');
    P([-11,3,-4,3,-2,11,-8,11],grip); R(-13,-5.5,15,2,accent); g.fillStyle='#0b0f16'; g.beginPath(); g.arc(-6,-.5,1.6,0,TAU); g.fill();
  } else if(key==='smg'){
    R(-17,-4,30,8,dark); R(11,-2.6,15,5.2,steel); R(24,-1.4,5,2.8,'#0b0f16'); R(-21,-2.5,5,5,grip);
    P([0,4,7,4,9,15,2,15],grip); R(-8,-8,10,3.4,steel); R(3,-7,3,3,accent);
  } else if(key==='rifle'){
    R(-20,-3.6,34,7.2,dark); R(12,-2.4,20,4.8,steel); R(30,-1.3,6,2.6,'#0b0f16'); P([-26,-2.5,-20,-3.5,-20,3.5,-27,5],grip);
    P([-1,3.5,6,3.5,9,15,1,15],grip); R(-6,-8.5,12,3.6,steel); R(-1,-10.5,3.4,3,'#0b0f16'); g.fillStyle=accent; g.beginPath(); g.arc(.7,-9,1.3,0,TAU); g.fill();
  } else if(key==='shotgun'){
    R(-19,-4.4,32,8.8,'#3a4558'); R(11,-3.2,22,6.4,steel); R(31,-1.6,5,3.2,'#0b0f16'); P([-27,-3,-19,-4.4,-19,4.4,-28,6],wood);
    R(6,4.6,13,4.2,wood); R(-10,-7,9,3,dark);
  } else if(key==='dual'){
    for(const oy of [-8.5,8.5]){ R(-14,oy-3,20,6,steel); R(4,oy-1.8,11,3.6,dark); R(13,oy-1,4,2,'#0b0f16'); P([-12,oy+3,-5,oy+3,-3,oy+10,-9,oy+10],grip); }
    R(-14,-13.5,13,2.2,accent);
  } else if(key==='launcher'){
    R(-19,-4.6,27,9.2,dark); R(6,-6.6,21,13.2,steel); R(25,-4.2,5.5,8.4,'#0b0f16');
    g.fillStyle='#0b0f16'; g.beginPath(); g.arc(15,0,4.2,0,TAU); g.fill();
    P([-3,4.6,4,4.6,7,15,0,15],grip); R(-24,-2.6,5.5,5.2,grip); R(-8,-9.4,11,3.2,accent);
  } else { /* dmr */
    R(-19,-3.2,30,6.4,dark); R(9,-1.9,27,3.8,steel); R(34,-1,5,2,'#0b0f16'); P([-26,-2.4,-19,-3.2,-19,3.2,-27,4.6],grip);
    P([-2,3.2,4,3.2,6,12,0,12],grip); R(-7,-9,15,4,steel); g.fillStyle='#0b0f16'; g.fillRect(-4,-11.5,9,3); g.fillStyle='#22d3ee'; g.beginPath(); g.arc(-.5,-10,1.5,0,TAU); g.fill();
    g.strokeStyle=dark; g.lineWidth=1.6; g.beginPath(); g.moveTo(22,3); g.lineTo(27,9); g.moveTo(22,3); g.lineTo(17,9); g.stroke();
  }
  g.restore();
}
function drawWeaponThumb(canvas,key,pal){
  if(!canvas) return; const g=canvas.getContext('2d'); const w=canvas.width,h=canvas.height;
  g.clearRect(0,0,w,h); g.save(); g.translate(w/2,h/2);
  const sc = key==='pistol'? Math.min(w,h)/26 : Math.min(w,h)/34;
  paintWeapon(g,key,sc,pal||weaponSkinPalette()); g.restore();
}

/* Cache da lista de sólidos (paredes + caixas): solidAt/collide/losBlocked
   são chamados centenas de vezes por frame (IA, balas, patrulha) e faziam
   walls.concat(crates) — uma alocação nova por chamada — gerando coleta de
   lixo constante e microtravamentos. O mapa só muda no genMap: cacheia lá. */
let solidsCache=null;
function solids(){ if(!solidsCache) solidsCache=walls.concat(crates); return solidsCache; }
function genMap(themeId){
  solidsCache=null;
  const theme=MAP_THEMES[themeId]||MAP_THEMES.galpao;
  // Tamanho procedural: cada mapa nasce com dimensões um pouco diferentes
  WORLD.w=randi(23,28)*100; WORLD.h=randi(17,20)*100;
  // Estilo procedural desta geração: 0 corredores, 1 salas, 2 aberto
  const procStyle=randi(0,2);
  walls=[]; crates=[]; decals=[];
  for(let i=0;i<150;i++) decals.push({x:rand(40,WORLD.w-40),y:rand(40,WORLD.h-40),r:rand(2,9),a:rand(.04,.13),k:randi(0,2)});
  // Detalhes de piso por tema (faixas de rua, manchas do galpão, etc. ficam no draw)
  if(themeId==='rua'){ for(let i=0;i<26;i++) decals.push({x:rand(60,WORLD.w-60),y:rand(60,WORLD.h-60),r:rand(10,26),a:rand(.05,.10),k:0}); }
  const T=26; // espessura parede
  walls.push({x:0,y:0,w:WORLD.w,h:T},{x:0,y:WORLD.h-T,w:WORLD.w,h:T},{x:0,y:0,w:T,h:WORLD.h},{x:WORLD.w-T,y:0,w:T,h:WORLD.h});
  const cx=WORLD.w/2, cy=WORLD.h-260;
  function tryWall(x,y,w,h,pad){
    const r={x:x,y:y,w:w,h:h};
    if(Math.abs(r.x+r.w/2-cx)<230 && Math.abs(r.y+r.h/2-cy)<230) return false;
    if(!rectFree(r.x,r.y,r.w,r.h,pad||54)) return false;
    walls.push(r); return true;
  }
  let tries=0;
  // Densidade procedural: estilo sorteado muda quantas paredes o mapa tem
  const densBonus = procStyle===1?8 : procStyle===2?-5 : 0;
  if(themeId==='lab'){
    while(walls.length<42+densBonus && tries<700){ tries++; const horiz=Math.random()<.5, len=rand(150,360), x=rand(110,WORLD.w-110-(horiz?len:T)), y=rand(110,WORLD.h-110-(horiz?T:len)); tryWall(x,y,horiz?len:T,horiz?T:len,44); }
  } else if(themeId==='rua'){
    while(walls.length<30+densBonus && tries<500){ tries++;
      if(Math.random()<.42){ const w=rand(180,340), h=rand(120,240), x=rand(110,WORLD.w-110-w), y=rand(110,WORLD.h-110-h); tryWall(x,y,w,h,70); }
      else { const horiz=Math.random()<.5, len=rand(200,460), x=rand(110,WORLD.w-110-(horiz?len:T)), y=rand(110,WORLD.h-110-(horiz?T:len)); tryWall(x,y,horiz?len:T,horiz?T:len,54); }
    }
  } else {
    while(walls.length<26+densBonus && tries<400){ tries++; const horiz=Math.random()<.5, len=rand(280,620), x=rand(120,WORLD.w-120-(horiz?len:T)), y=rand(120,WORLD.h-120-(horiz?T:len)); tryWall(x,y,horiz?len:T,horiz?T:len,62); }
  }
  // Estrutura central procedural: cruz, anel ou bloco — sorteada por mapa
  if(procStyle===0){ tryWall(cx-160,cy-320,320,T,40); tryWall(cx-T/2,cy-320,T,300,40); }
  else if(procStyle===1){ tryWall(cx-220,cy-260,440,T,40); tryWall(cx-220,cy+40,150,T,40); tryWall(cx+70,cy+40,150,T,40); tryWall(cx-220,cy-260,T,300,40); tryWall(cx+220-T,cy-260,T,300,40); }
  // Obstáculos / cobertura por tema (são os `crates` sólidos de sempre,
  // com tamanho e desenho próprios de cada mapa no render)
  tries=0;
  const crateCount = (themeId==='galpao'?20 : themeId==='rua'?14 : 18) + randi(-3,4);
  const sizeFor=()=> themeId==='galpao'? randi(52,96) : themeId==='rua'? randi(64,110) : randi(40,64);
  while(crates.length<crateCount && tries<420){
    tries++;
    const s=sizeFor(), w2= themeId==='rua'? s*rand(1.4,1.9) : s, h2=s;
    const x=rand(90,WORLD.w-90-w2), y=rand(90,WORLD.h-90-h2);
    if(Math.hypot(x-WORLD.w/2,y-(WORLD.h-260))<220) continue;
    if(!rectFree(x,y,w2,h2,26)) continue;
    crates.push({x:x,y:y,w:w2,h:h2,hp:60,kind:themeId});
  }
  // Validação de conectividade (grade 80x80 a partir do spawn, cx/cy):
  // remove paredes internas que isolam setores inteiros do mapa.
  // Nunca remove paredes de borda; se a BFS já alcança >90% das células
  // livres, não remove nada. No máximo 2 passes, 1 parede por passe,
  // revalidando com BFS a cada remoção. solidsCache já é null desde o
  // início de genMap, então a remoção aqui não deixa cache velho.
  // Limite conhecido: a grade considera só `walls` (crates não entram).
  (function(){
    const CELL=80, cols=Math.ceil(WORLD.w/CELL), rows=Math.ceil(WORLD.h/CELL);
    const scx=Math.floor(cx/CELL), scy=Math.floor(cy/CELL);
    const isBorder=(w)=> w.x<=0||w.y<=0||w.x+w.w>=WORLD.w||w.y+w.h>=WORLD.h;
    const cellBlocked=(gx,gy)=>{ const px=gx*CELL+CELL/2, py=gy*CELL+CELL/2;
      return walls.some(w=> px>w.x&&px<w.x+w.w&&py>w.y&&py<w.y+w.h); };
    const bfs=()=>{
      const seen=new Set([scy*cols+scx]), q=[[scx,scy]];
      let free=0, reach=0;
      for(let gy=0;gy<rows;gy++) for(let gx=0;gx<cols;gx++) if(!cellBlocked(gx,gy)) free++;
      while(q.length){ const cur=q.shift(); reach++;
        for(const d of [[1,0],[-1,0],[0,1],[0,-1]]){
          const nx=cur[0]+d[0], ny=cur[1]+d[1];
          if(nx<0||ny<0||nx>=cols||ny>=rows) continue;
          const k=ny*cols+nx;
          if(seen.has(k)||cellBlocked(nx,ny)) continue;
          seen.add(k); q.push([nx,ny]);
        }
      }
      return {seen:seen, free:free, reach:reach};
    };
    for(let pass=0;pass<2;pass++){
      const res=bfs();
      if(res.free===0||res.reach/res.free>0.9) return;
      let removed=false;
      for(let i=0;i<walls.length;i++){
        const w=walls[i];
        if(isBorder(w)) continue;
        const gx0=Math.floor(w.x/CELL), gx1=Math.floor((w.x+w.w-1)/CELL);
        const gy0=Math.floor(w.y/CELL), gy1=Math.floor((w.y+w.h-1)/CELL);
        let allUnreached=true;
        for(let gy=gy0;gy<=gy1&&allUnreached;gy++)
          for(let gx=gx0;gx<=gx1;gx++)
            if(res.seen.has(gy*cols+gx)){ allUnreached=false; break; }
        if(!allUnreached) continue;
        let touchesReached=false;
        for(let gy=gy0-1;gy<=gy1+1&&!touchesReached;gy++)
          for(let gx=gx0-1;gx<=gx1+1;gx++){
            if(gx<0||gy<0||gx>=cols||gy>=rows) continue;
            if(gx>=gx0&&gx<=gx1&&gy>=gy0&&gy<=gy1) continue;
            if(res.seen.has(gy*cols+gx)){ touchesReached=true; break; }
          }
        if(!touchesReached) continue;
        walls.splice(i,1); removed=true; break; // 1 parede por passe
      }
      if(!removed) return;
    }
  })();
  buildWallGrid();
}
/* ============ GRID ESPACIAL DE PAREDES (performance) ============
   Grade de células de 100px sobre os sólidos (paredes + caixas),
   construída junto com o mapa em genMap. losBlocked, solidAt, collide
   e a colisão contínua de projéteis consultam SÓ as células que
   intersectam o retângulo da consulta, em vez de varrer todas as
   paredes do mapa a cada teste (centenas de testes por frame). */
const GRID_CELL=100;
let wallGrid=null, wallGridCols=0, wallGridRows=0;
const _gridSeen=[]; let _gridStamp=0;
const _gridOut=[]; // array de trabalho reutilizado (não aninhar consultas)
function buildWallGrid(){
  solidsCache=null;
  const all=solids();
  wallGridCols=Math.max(1,Math.ceil(WORLD.w/GRID_CELL)); wallGridRows=Math.max(1,Math.ceil(WORLD.h/GRID_CELL));
  wallGrid=new Map();
  for(let i=0;i<all.length;i++){
    const s=all[i];
    const gx0=clamp(Math.floor(s.x/GRID_CELL),0,wallGridCols-1), gx1=clamp(Math.floor((s.x+s.w-1)/GRID_CELL),0,wallGridCols-1);
    const gy0=clamp(Math.floor(s.y/GRID_CELL),0,wallGridRows-1), gy1=clamp(Math.floor((s.y+s.h-1)/GRID_CELL),0,wallGridRows-1);
    for(let gy=gy0;gy<=gy1;gy++) for(let gx=gx0;gx<=gx1;gx++){
      const k=gy*wallGridCols+gx; let arr=wallGrid.get(k); if(!arr){ arr=[]; wallGrid.set(k,arr); }
      arr.push(i);
    }
  }
  _gridSeen.length=all.length;
}
/* Preenche `out` (reutilizado) com os sólidos únicos das células que
   intersectam o retângulo (x0,y0)-(x1,y1). Sem grid (mapa ainda não
   gerado), cai para a lista completa — comportamento idêntico ao antigo. */
function solidsInRect(x0,y0,x1,y1,out){
  out.length=0;
  const all=solids();
  if(!wallGrid){ for(const s of all) out.push(s); return out; }
  _gridStamp++;
  const gx0=clamp(Math.floor(Math.min(x0,x1)/GRID_CELL),0,wallGridCols-1), gx1=clamp(Math.floor(Math.max(x0,x1)/GRID_CELL),0,wallGridCols-1);
  const gy0=clamp(Math.floor(Math.min(y0,y1)/GRID_CELL),0,wallGridRows-1), gy1=clamp(Math.floor(Math.max(y0,y1)/GRID_CELL),0,wallGridRows-1);
  for(let gy=gy0;gy<=gy1;gy++) for(let gx=gx0;gx<=gx1;gx++){
    const arr=wallGrid.get(gy*wallGridCols+gx); if(!arr) continue;
    for(const i of arr){ if(_gridSeen[i]!==_gridStamp){ _gridSeen[i]=_gridStamp; out.push(all[i]); } }
  }
  return out;
}
function solidAt(x,y,r){
  const near=solidsInRect(x-r,y-r,x+r,y+r,_gridOut);
  for(const s of near){ if(x+r>s.x && x-r<s.x+s.w && y+r>s.y && y-r<s.y+s.h) return s; }
  return null;
}
function collide(e){
  // Margem de 1 raio extra na consulta: o empurrão de um sólido pode
  // encostar a entidade num vizinho — ele precisa estar na lista.
  const m=e.r+2;
  const near=solidsInRect(e.x-m-e.r,e.y-m-e.r,e.x+m+e.r,e.y+m+e.r,_gridOut).slice();
  for(const s of near){
    const nx=clamp(e.x,s.x,s.x+s.w), ny=clamp(e.y,s.y,s.y+s.h);
    const dx=e.x-nx, dy=e.y-ny, d2=dx*dx+dy*dy;
    if(d2 < e.r*e.r){
      if(d2===0){ e.y=s.y-e.r-0.1; continue; }
      const d=Math.sqrt(d2); e.x=nx+dx/d*e.r; e.y=ny+dy/d*e.r;
    }
  }
  e.x=clamp(e.x,e.r,WORLD.w-e.r); e.y=clamp(e.y,e.r,WORLD.h-e.r);
}
function losBlocked(x1,y1,x2,y2){
  // Só os sólidos das células sob a caixa do segmento podem cruzá-lo.
  const near=solidsInRect(x1,y1,x2,y2,_gridOut);
  for(const s of near){
    // segmento vs retângulo (amostragem fina é suficiente p/ paredes grossas + teste de interseção)
    if(segRect(x1,y1,x2,y2,s)) return true;
  }
  return false;
}
function segRect(x1,y1,x2,y2,r){
  if(x1>r.x&&x1<r.x+r.w&&y1>r.y&&y1<r.y+r.h) return true;
  if(x2>r.x&&x2<r.x+r.w&&y2>r.y&&y2<r.y+r.h) return true;
  return segSeg(x1,y1,x2,y2,r.x,r.y,r.x+r.w,r.y)||segSeg(x1,y1,x2,y2,r.x+r.w,r.y,r.x+r.w,r.y+r.h)||
         segSeg(x1,y1,x2,y2,r.x+r.w,r.y+r.h,r.x,r.y+r.h)||segSeg(x1,y1,x2,y2,r.x,r.y+r.h,r.x,r.y);
}
function segSeg(x1,y1,x2,y2,x3,y3,x4,y4){
  const d=(x2-x1)*(y4-y3)-(y2-y1)*(x4-x3); if(d===0)return false;
  const t=((x3-x1)*(y4-y3)-(y3-y1)*(x4-x3))/d, u=((x3-x1)*(y2-y1)-(y3-y1)*(x2-x1))/d;
  return t>=0&&t<=1&&u>=0&&u<=1;
}
