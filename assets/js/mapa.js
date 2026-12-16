/* Last Echo — MAPA (módulo): temas, geração procedural do mapa, caixas de
   loot, passos dos bots e miniaturas das armas. A física (colisão contra o
   grid espacial e raycasting de visão/tiro) vive em engine/physics.js. */
import { game } from './store.js';

import { setRng, mulberry32, rngNow } from './engine/rng.js';
import { zoneBands, gateShouldOpen, zoneRoleFor, ZONE_ROLES } from './systems/zones.js';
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
game.currentMapId='galpao';
game.campaignMapSeed=Math.floor(Math.random()*99991);
function mapTheme(){ return MAP_THEMES[game.currentMapId]||MAP_THEMES.galpao; }
/* Mapa PROCEDURAL: não se escolhe. Cada missão sorteia um tema diferente
   da anterior (ordem embaralhada pela semente da campanha) e o genMap
   monta corredores, salas e coberturas novos na hora. */
function mapForMission(n){
  const order=MAP_ORDER.slice();
  // embaralha a ordem com a semente da campanha (determinístico dentro da campanha)
  let s=game.campaignMapSeed||7;
  for(let i=order.length-1;i>0;i--){ s=(s*1103515245+12345)%2147483648; const j=s%(i+1); const t=order[i]; order[i]=order[j]; order[j]=t; }
  return order[Math.max(0,(n||1)-1)%order.length];
}
function proceduralTheme(){ return MAP_ORDER[randi(0,MAP_ORDER.length-1)]; }
game.lootCrates=[]; // {x,y,r,opened,kind,weapon,rarity,bob}
/* ============ OBJETOS TÁTICOS DO MAPA: DISJUNTORES E VAPOR ============
   mapProps: objetos estáticos espalhados pelo genMap.
   - breaker (disjuntor): desligado por toque do jogador, tiro ou pulso
     EMP do Lince → por 12s os bots num raio de 430 têm o cone reduzido.
   - steam (extintor/tubulação): ao ser baleado, solta uma nuvem densa
     por 8s que bloqueia a linha de visão dos DOIS lados (steamClouds).
   steamClouds vive aqui porque nasce do mapa; a física de visão
   consulta via steamBlocksSegment (engine/physics.js). */
game.mapProps=[]; // {x,y,r,type:'breaker'|'steam',offUntil,coolUntil,bob}
game.steamClouds=[]; // {x,y,r,ttl,max}
function spawnMapProps(){
  game.mapProps=[]; game.steamClouds=[];
  const place=(type,count)=>{
    for(let i=0;i<count;i++){
      const s=freeSpot(340,'any');
      if(solidAt(s.x,s.y,26)) continue;
      if(game.mapProps.some(p=>Math.hypot(p.x-s.x,p.y-s.y)<190)) continue;
      game.mapProps.push({x:s.x,y:s.y,r:type==='breaker'?16:14,type:type,offUntil:0,coolUntil:0,bob:rand(0,TAU)});
    }
  };
  place('breaker',3); place('steam',4);
}
function triggerBreaker(p, silent){
  const now=performance.now();
  if(!p || p.offUntil>now || p.coolUntil>now) return false;
  p.offUntil=now+12000; p.coolUntil=now+15000;
  if(!silent){ feed('⚡ Disjuntor desligado — cone dos bots reduzido nesta ala por 12s'); showBanner('⚡ Disjuntor desligado','Bots nesta ala enxergam bem menos por 12s — aproveite a janela'); if(!sfx.play('shutdown',{volume:.85})) noise(.2,.3,300); else sfx.play('staticBurst',{volume:.4,delay:.15}); }
  spawnParts(p.x,p.y,10,'#22d3ee',180,320);
  return true;
}
function triggerSteam(p){
  const now=performance.now();
  if(!p || p.coolUntil>now) return false;
  p.coolUntil=now+16000;
  game.steamClouds.push({x:p.x,y:p.y,r:96,ttl:8000,max:8000});
  feed('💨 Vapor liberado — visão bloqueada dos dois lados por 8s');
  noise(.35,.3,900,'highpass'); spawnParts(p.x,p.y,14,'#cbd5e1',150,420);
  return true;
}
function breakerSuppresses(bx,by){
  const now=performance.now();
  for(const p of game.mapProps){ if(p.type==='breaker' && p.offUntil>now && Math.hypot(bx-p.x,by-p.y)<430) return true; }
  return false;
}
game.shadowZones=[];
function shadowAt(x,y){ for(const z of game.shadowZones||[]) if(x>=z.x&&x<=z.x+z.w&&y>=z.y&&y<=z.y+z.h) return true; return false; }
game.footstepRipples=[]; // {x,y,r,ttl,max}
let lastStepSfxT=0;
function rollLootKind(){
  const r=rngNow(); // fonte trocável: determinístico sob a seed do Contrato Diário
  if(r<.30) return 'weapon';
  if(r<.55) return 'medkit';
  if(r<.72) return 'points';
  if(r<.86) return 'ammo';
  return 'armor';
}
/* seedStr opcional (Contrato Diário): as caixas nascem sob um
   mulberry32 derivado da seed do dia ('<seed>-loot', sequência
   própria para não depender de quantos sorteios o genMap fez) —
   mesmas posições e mesmo conteúdo para todos no mesmo dia.
   try/finally restaura a fonte padrão sempre; Math.random global
   nunca é tocado. Sem seedStr, loot aleatório como sempre.
   Escopo contido: só a GERAÇÃO das caixas — IA, combate e drops
   durante a partida continuam aleatórios. */
function spawnLootCrates(count, seedStr){
  if(seedStr) setRng(mulberry32(hashSeedStr(seedStr+'-loot')||1));
  try{
  game.lootCrates=[];
  const n=count||6;
  for(let i=0;i<n;i++){
    const s=freeSpot(300,'any'); // loot espalhado por TODAS as áreas: recompensa explorar as novas
    if(solidAt(s.x,s.y,22)) continue;
    const kind=rollLootKind();
    const c={x:s.x,y:s.y,r:17,opened:false,kind:kind,bob:rand(0,TAU),weapon:null,rarity:'comum',attachment:'none'};
    if(kind==='weapon'){ const pool=['smg','rifle','shotgun','dmr','dual','launcher','pistol']; c.weapon=pool[randi(0,pool.length-1)]; c.rarity=rollRarity(); c.attachment=rollAttachment(); }
    game.lootCrates.push(c);
  }
  }finally{ if(seedStr) setRng(null); }
}
function openLootCrate(c){
  if(c.opened) return; c.opened=true; c.openedAt=performance.now();
  if(!sfx.play('crateBreak',{volume:.85})) noise(.18,.28,900); sfx.play('lootRare',{volume:.5,delay:.12}); spawnParts(c.x,c.y,16,'#ffb020',220,420); spawnParts(c.x,c.y,8,'#ffe9a8',160,300);
  if(c.kind==='weapon' && c.weapon){
    const p=makePickup('weapon:'+c.weapon,c.x,c.y+6); p.rarity=c.rarity||'comum'; p.attachment=c.attachment||'none'; game.pickups.push(p);
    feed('📦 Caixa de loot: '+WEAPONS[c.weapon].name+'!');
    game.floaters.push({x:c.x,y:c.y-26,txt:'📦 '+WEAPONS[c.weapon].name,ttl:1100,color:'#ffd27a'});
  } else if(c.kind==='medkit'){
    game.pickups.push(makePickup('medkit',c.x,c.y+6)); feed('📦 Caixa de loot: kit médico!'); game.floaters.push({x:c.x,y:c.y-26,txt:'📦 KIT MÉDICO',ttl:1000,color:'#7bf0a8'});
  } else if(c.kind==='armor'){
    if(hasModifier('novest')){ game.score+=120; game.floaters.push({x:c.x,y:c.y-26,txt:'+120 PONTOS',ttl:1000,color:'#ffd27a'}); feed('📦 Caixa de loot: +120 pontos (sem colete no mapa)'); }
    else { game.pickups.push(makePickup('armor',c.x,c.y+6)); feed('📦 Caixa de loot: colete!'); game.floaters.push({x:c.x,y:c.y-26,txt:'📦 COLETE',ttl:1000,color:'#7dd7f5'}); }
  } else if(c.kind==='ammo'){
    game.pickups.push(makePickup('ammo',c.x,c.y+6)); feed('📦 Caixa de loot: munição!'); game.floaters.push({x:c.x,y:c.y-26,txt:'📦 MUNIÇÃO',ttl:1000,color:'#e8eef6'});
  } else { // points
    const pts=randi(120,220); game.score+=pts; feed('📦 Caixa de loot: +'+pts+' pontos!'); game.floaters.push({x:c.x,y:c.y-26,txt:'+'+pts+' PONTOS',ttl:1100,color:'#ffd27a'}); gainXp(10);
  }
  updateHUD();
}
/* Passos dos bots: ruído curto e grave, volume pela distância.
   Chamado pela IA quando o bot anda; limitado globalmente para
   não virar uma massa de ruído com muitos bots por perto. */
function playFootstep(vol, pan){
  if(game.settings.sound===false) return;
  const now=performance.now(); if(now-lastStepSfxT<120) return; lastStepSfxT=now; // throttle de passos: ~120ms
  if(sfx.step(game.currentMapId, pan, .15+vol*1.4)) return; // plinkfx por tema, com pan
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
function rectFree(x,y,w,h,pad){ return !game.walls.some(r=> x-pad<r.x+r.w && x+w+pad>r.x && y-pad<r.y+r.h && y+h+pad>r.y); }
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

/* ============ SALA TRANCADA + KEYCARD ============
   Sala fechada num canto livre; paredes locked:true (BFS e
   freeSpot respeitam); Keycard abre a porta e o loot garantido.
   Detalhes: docs/decisoes.md. */
game.lockedRoom=null; // {room:{x,y,w,h}, door:{x,y,w,h}, opened:false}
function spawnLockedRoom(){
  game.lockedRoom=null;
  const RW=320, RH=240;
  const cands=[{x:90,y:90},{x:game.WORLD.w-90-RW,y:90},{x:90,y:game.WORLD.h-90-RH},{x:game.WORLD.w-90-RW,y:game.WORLD.h-90-RH}];
  const cx=game.WORLD.w/2, cy=game.WORLD.h-260; // ponto de spawn do jogador
  for(const c of cands){
    if(Math.hypot(c.x+RW/2-cx, c.y+RH/2-cy)<560) continue;
    if(!rectFree(c.x,c.y,RW,RH,40)) continue;
    // Nunca colada num portão de área: a sala não pode selar a passagem
    if(game.gates && game.gates.some(g=>Math.hypot(g.x-(c.x+RW/2), g.y-(c.y+RH/2))<430)) continue;
    const T=26, gapW=64, gx=c.x+RW/2-gapW/2;
    const mk=(x,y,w,h)=>{ const r={x:x,y:y,w:w,h:h,locked:true}; game.walls.push(r); return r; };
    mk(c.x,c.y,RW,T);                 // norte
    mk(c.x,c.y+T,T,RH-T);             // oeste
    mk(c.x+RW-T,c.y+T,T,RH-T);        // leste
    mk(c.x,c.y+RH-T,gx-c.x,T);        // sul — esquerda da porta
    mk(gx+gapW,c.y+RH-T,c.x+RW-(gx+gapW),T); // sul — direita da porta
    const door={x:gx,y:c.y+RH-T,w:gapW,h:T,locked:true};
    game.walls.push(door);
    game.lockedRoom={room:{x:c.x,y:c.y,w:RW,h:RH}, door:door, opened:false};
    return true;
  }
  return false;
}
function unlockKeycardDoor(){
  if(!game.lockedRoom || game.lockedRoom.opened) return false;
  game.lockedRoom.opened=true;
  const di=game.walls.indexOf(game.lockedRoom.door); if(di>=0) game.walls.splice(di,1);
  game.solidsCache=null; buildWallGrid(); // grid espacial precisa refletir a porta removida
  if(typeof buildWorldCache==='function') buildWorldCache(); // cenário recacheado sem a porta
  sfx.play('accessGranted',{volume:.85}); sfx.play('doorHeavy',{volume:.6,delay:.25}); feed('🔑 Keycard usado! A sala trancada foi aberta — dentro há uma arma Rara/Lendária e um colete pesado');
  showBanner('🔑 Sala trancada aberta!','Arma Rara/Lendária + colete pesado lá dentro');
  const rc=game.lockedRoom.room;
  const bw=makePickup('weapon:'+['smg','rifle','shotgun','dmr','dual'][randi(0,4)], rc.x+rc.w/2, rc.y+rc.h/2-20);
  bw.rarity=Math.random()<.5?'lendaria':'rara'; bw.attachment=rollAttachment(); game.pickups.push(bw);
  game.pickups.push(makePickup('armor', rc.x+rc.w/2, rc.y+rc.h/2+24));
  spawnParts(rc.x+rc.w/2, rc.y+rc.h/2, 16, '#ffb020', 220, 420);
  return true;
}

/* ============ ÁREAS DO MAPA + PORTÕES ============
   O mapa nasceu maior e dividido em 3 áreas horizontais (systems/
   zones.js): área 0 embaixo (spawn, aberta), áreas 1 e 2 atrás de
   divisórias com um portão cada. O portão é uma parede comum
   (gate:true) — bloqueia movimento, tiro e luz do cone exatamente
   como qualquer parede, sem código especial de física. Abrir =
   remover a parede, reconstruir grid + cenário (mesmo caminho da
   porta do Keycard). Desbloqueio: limpar os bots da área atual
   (campanha/Contrato, via checkZoneUnlocks no kill) ou atingir a
   onda certa (Sobrevivência, via unlockZoneTo). Defesa de ponto
   nasce com tudo aberto: o terminal não pode ficar longe do jogador
   nem os atacantes presos atrás de portão. */
game.zones=[]; // [{y0,y1,unlocked}]
game.gates=[]; // [{wall,fromZone,toZone,opened,x,y}]
function buildZones(){
  const bands=zoneBands(game.WORLD.h);
  const midRole=(typeof zoneRoleFor==='function')?zoneRoleFor(rand(0,1)):'combate';
  game.zones=bands.map((b,i)=>({y0:b.y0,y1:b.y1,unlocked:i===0,
    role:i===0?'entrada':i===2?'boss':midRole}));
  game.gates=[];
  const T=26, gapW=110;
  for(let i=0;i<2;i++){
    const y=bands[i].y0; // fronteira entre a área i e a i+1
    const gx=Math.round(rand(game.WORLD.w*0.18, game.WORLD.w*0.82-gapW));
    const mk=(x,w,gate)=>{ const r={x:x,y:y-T/2,w:w,h:T,locked:true,zoneWall:true,gate:!!gate}; game.walls.push(r); return r; };
    mk(0,gx,false);
    const gateWall=mk(gx,gapW,true);
    mk(gx+gapW,game.WORLD.w-(gx+gapW),false);
    game.gates.push({wall:gateWall,fromZone:i,toZone:i+1,opened:false,x:gx+gapW/2,y:y});
  }
}
function unlockGate(g, announce){
  if(!g || g.opened) return false;
  g.opened=true;
  if(game.zones[g.toZone]) game.zones[g.toZone].unlocked=true;
  const wi=game.walls.indexOf(g.wall); if(wi>=0) game.walls.splice(wi,1);
  game.solidsCache=null; buildWallGrid();
  if(typeof buildWorldCache==='function') buildWorldCache();
  if(announce){
    const role=(game.zones[g.toZone]&&game.zones[g.toZone].role)||'combate';
    const rd=(typeof ZONE_ROLES!=='undefined'&&ZONE_ROLES[role])||{icon:'🚪',name:'Área '+(g.toZone+1)};
    feed('🚪 Nova área desbloqueada! '+rd.icon+' '+rd.name+' — o portão se abriu');
    showBanner(rd.icon+' '+rd.name, role==='elite'?'Bots mais duros nesta área — avance com cuidado'
      : role==='tesouro'?'Caixas de loot extras escondidas nesta área'
      : role==='santuario'?'Suprimentos extras nesta área — respire e reabasteça'
      : role==='boss'?'Área final — o boss e a extração estão aqui'
      : 'A área '+(g.toZone+1)+' do mapa está aberta — avance com cuidado');
    if(!sfx.play('doorHeavy',{volume:.8})){ beep(520,.12,.14,'square'); setTimeout(()=>beep(780,.16,.14,'square'),130); }
    spawnParts(g.x,g.y,18,'#22d3ee',240,460);
  }
  if(typeof refreshObjective==='function') refreshObjective();
  return true;
}
/* Abre todos os portões até a área `zone` (inclusive). Usado pela
   Defesa (tudo aberto) e pela Sobrevivência (por onda). */
function unlockZoneTo(zone, announce){
  let openedAny=false;
  for(const g of game.gates) if(g.toZone<=zone && unlockGate(g,announce)) openedAny=true;
  return openedAny;
}
/* Campanha/Contrato: portão abre ao limpar os bots da área atual.
   Chamado a cada abate (kill em jogo.js) — barato: 2 portões. */
function checkZoneUnlocks(){
  if(game.gameMode==='survival'){ unlockZoneTo(2,false); return; } // sobrevivência: tudo aberto
  for(const g of game.gates){
    if(!g.opened && gateShouldOpen(game.bots,g.fromZone)) unlockGate(g,true);
  }
}
function zoneUnlockedCount(){ return (game.zones||[]).filter(z=>z.unlocked).length; }

function genMap(themeId, seedStr){
  game.solidsCache=null;
  if(typeof clearWallGrid==='function') clearWallGrid();
  // Seed opcional (Contrato Diário): instala um gerador determinístico
  // (mulberry32 a partir do hash da data) SÓ durante esta geração,
  // dentro de try/finally — o resto do jogo continua aleatório como
  // sempre, e o Math.random global nunca é tocado (antes ele era
  // substituído e só restaurado no fim: uma exceção no meio deixava
  // o jogo inteiro com random determinístico).
  if(seedStr) setRng(mulberry32(hashSeedStr(seedStr)||1));
  try{
  const theme=MAP_THEMES[themeId]||MAP_THEMES.galpao;
  // Tamanho procedural: mapa MAIOR que o antigo (2300–2800 × 1700–2000),
  // dividido em 3 áreas com portões — cada área tem ~o tamanho de um
  // mapa antigo inteiro, e o jogador só enfrenta uma de cada vez.
  game.WORLD.w=randi(30,36)*100; game.WORLD.h=randi(25,29)*100;
  // Estilo procedural desta geração: 0 corredores, 1 salas, 2 aberto
  const procStyle=randi(0,2);
  game.walls=[]; game.crates=[]; game.decals=[];
  for(let i=0;i<260;i++) game.decals.push({x:rand(40,game.WORLD.w-40),y:rand(40,game.WORLD.h-40),r:rand(2,9),a:rand(.04,.13),k:randi(0,2)});
  // Detalhes de piso por tema (faixas de rua, manchas do galpão, etc. ficam no draw)
  if(themeId==='rua'){ for(let i=0;i<26;i++) game.decals.push({x:rand(60,game.WORLD.w-60),y:rand(60,game.WORLD.h-60),r:rand(10,26),a:rand(.05,.10),k:0}); }
  const T=26; // espessura parede
  game.walls.push({x:0,y:0,w:game.WORLD.w,h:T},{x:0,y:game.WORLD.h-T,w:game.WORLD.w,h:T},{x:0,y:0,w:T,h:game.WORLD.h},{x:game.WORLD.w-T,y:0,w:T,h:game.WORLD.h});
  // Divisórias + portões das áreas ANTES das paredes aleatórias:
  // rectFree (com pad) mantém paredes/caixas longe das divisórias,
  // então sempre há corredor ao longo delas e o portão nunca nasce selado.
  buildZones();
  const cx=game.WORLD.w/2, cy=game.WORLD.h-260;
  // Corredor livre ao redor de cada portão: nenhuma parede/caixa
  // nasce colada na aproximação, senão o portão abre mas a passagem
  // nasce estrangulada (visto em probe: LOS bloqueado a 120px).
  const nearGate=(x,y,w,h)=>game.gates.some(g=> x<g.x+95 && x+w>g.x-95 && y<g.y+135 && y+h>g.y-135);
  function tryWall(x,y,w,h,pad){
    const r={x:x,y:y,w:w,h:h};
    if(nearGate(r.x,r.y,r.w,r.h)) return false;
    if(Math.abs(r.x+r.w/2-cx)<230 && Math.abs(r.y+r.h/2-cy)<230) return false;
    if(!rectFree(r.x,r.y,r.w,r.h,pad||54)) return false;
    game.walls.push(r); return true;
  }
  let tries=0;
  // Densidade procedural: estilo sorteado muda quantas paredes o mapa tem
  const densBonus = procStyle===1?8 : procStyle===2?-5 : 0;
  // Contagens proporcionais à área nova (~1,9× a antiga, já contando
  // bordas + divisórias): mesma densidade de cobertura por área.
  if(themeId==='lab'){
    while(game.walls.length<76+densBonus && tries<1400){ tries++; const horiz=rand(0,1)<.5, len=rand(150,360), x=rand(110,game.WORLD.w-110-(horiz?len:T)), y=rand(110,game.WORLD.h-110-(horiz?T:len)); tryWall(x,y,horiz?len:T,horiz?T:len,44); }
  } else if(themeId==='rua'){
    while(game.walls.length<56+densBonus && tries<1000){ tries++;
      if(rand(0,1)<.42){ const w=rand(180,340), h=rand(120,240), x=rand(110,game.WORLD.w-110-w), y=rand(110,game.WORLD.h-110-h); tryWall(x,y,w,h,70); }
      else { const horiz=rand(0,1)<.5, len=rand(200,460), x=rand(110,game.WORLD.w-110-(horiz?len:T)), y=rand(110,game.WORLD.h-110-(horiz?T:len)); tryWall(x,y,horiz?len:T,horiz?T:len,54); }
    }
  } else {
    while(game.walls.length<48+densBonus && tries<800){ tries++; const horiz=rand(0,1)<.5, len=rand(280,620), x=rand(120,game.WORLD.w-120-(horiz?len:T)), y=rand(120,game.WORLD.h-120-(horiz?T:len)); tryWall(x,y,horiz?len:T,horiz?T:len,62); }
  }
  // Estrutura central procedural: cruz, anel ou bloco — sorteada por mapa
  if(procStyle===0){ tryWall(cx-160,cy-320,320,T,40); tryWall(cx-T/2,cy-320,T,300,40); }
  else if(procStyle===1){ tryWall(cx-220,cy-260,440,T,40); tryWall(cx-220,cy+40,150,T,40); tryWall(cx+70,cy+40,150,T,40); tryWall(cx-220,cy-260,T,300,40); tryWall(cx+220-T,cy-260,T,300,40); }
  // Sala trancada do Keycard: nasce depois da estrutura central e
  // antes das caixas, para que rectFree já leve as paredes dela em
  // conta e nenhuma caixa nasça na porta.
  spawnLockedRoom();
  // Obstáculos / cobertura por tema (são os `crates` sólidos de sempre,
  // com tamanho e desenho próprios de cada mapa no render)
  tries=0;
  const crateCount = (themeId==='galpao'?34 : themeId==='rua'?24 : 30) + randi(-3,4);
  const sizeFor=()=> themeId==='galpao'? randi(52,96) : themeId==='rua'? randi(64,110) : randi(40,64);
  while(game.crates.length<crateCount && tries<760){
    tries++;
    const s=sizeFor(), w2= themeId==='rua'? s*rand(1.4,1.9) : s, h2=s;
    const x=rand(90,game.WORLD.w-90-w2), y=rand(90,game.WORLD.h-90-h2);
    if(Math.hypot(x-game.WORLD.w/2,y-(game.WORLD.h-260))<220) continue;
    if(nearGate(x,y,w2,h2)) continue;
    if(!rectFree(x,y,w2,h2,26)) continue;
    game.crates.push({x:x,y:y,w:w2,h:h2,hp:60,kind:themeId});
  }
  // Zonas de sombra: manchas escuras onde o jogador é visto de mais
  // perto e a suspeita enche devagar (game-dna). Longe do spawn.
  game.shadowZones=[];
  for(let i=0,tries2=0;i<5&&tries2<120;tries2++){
    const w=rand(260,430), h=rand(190,310);
    const x=rand(90,game.WORLD.w-90-w), y=rand(90,game.WORLD.h-90-h);
    if(Math.hypot(x+w/2-cx,y+h/2-cy)<380) continue;
    if(solidAt(x+w/2,y+h/2,30)) continue;
    game.shadowZones.push({x,y,w,h}); i++;
  }
  // Validação de conectividade (grade 80x80 a partir do spawn, cx/cy):
  // remove paredes internas que isolam setores inteiros do mapa.
  // Nunca remove paredes de borda; se a BFS já alcança >90% das células
  // livres, não remove nada. No máximo 2 passes, 1 parede por passe,
  // revalidando com BFS a cada remoção. solidsCache já é null desde o
  // início de genMap, então a remoção aqui não deixa cache velho.
  // Limite conhecido: a grade considera só `walls` (crates não entram).
  (function(){
    const CELL=80, cols=Math.ceil(game.WORLD.w/CELL), rows=Math.ceil(game.WORLD.h/CELL);
    const scx=Math.floor(cx/CELL), scy=Math.floor(cy/CELL);
    const isBorder=(w)=> w.x<=0||w.y<=0||w.x+w.w>=game.WORLD.w||w.y+w.h>=game.WORLD.h;
    const cellBlocked=(gx,gy)=>{ const px=gx*CELL+CELL/2, py=gy*CELL+CELL/2;
      // Divisórias/portões de área são ignorados: a validação é do mapa
      // com os portões ABERTOS (fechados, eles isolam de propósito).
      return game.walls.some(w=> !w.zoneWall && px>w.x&&px<w.x+w.w&&py>w.y&&py<w.y+w.h); };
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
      for(let i=0;i<game.walls.length;i++){
        const w=game.walls[i];
        if(isBorder(w)) continue;
        if(w.locked) continue; // paredes da sala trancada: nunca removidas — a sala é fechada de propósito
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
        game.walls.splice(i,1); removed=true; break; // 1 parede por passe
      }
      if(!removed) return;
    }
  })();
  buildWallGrid();
  spawnMapProps(); // disjuntores + tubulações de vapor desta geração
  }finally{ setRng(null); } // devolve a fonte padrão (Math.random) sempre, mesmo com exceção
}

Object.assign(globalThis,{buildZones,unlockGate,unlockZoneTo,checkZoneUnlocks,zoneUnlockedCount,MAP_THEMES,MAP_ORDER,mapTheme,mapForMission,proceduralTheme,rollLootKind,spawnLootCrates,openLootCrate,playFootstep,rectFree,paintWeapon,drawWeaponThumb,genMap,spawnMapProps,triggerBreaker,triggerSteam,breakerSuppresses,shadowAt,spawnLockedRoom,unlockKeycardDoor});
