"use strict";
/* Last Echo — JOGO: estado, jogador, spawn, sobrevivência, input, combate, IA dos bots,
   loop principal, render e HUD. */
/* ============ ESTADO ============ */
const WORLD={w:2600,h:1900};
let state='menu'; // menu | play | pause | over
let walls=[], crates=[], decals=[];
let player=null, bots=[], bullets=[], parts=[], pickups=[], flashes=[], floaters=[];
let cam={x:0,y:0,shake:0};
let mission=1, totalKills=0, score=0, extract=null, missionDone=false;
let lastT=0, spawnProt=0;
let conePulseT=0, prevAutoTarget=null, damageDirWorld=null, radiusFx=[];
let mapBannerUntil=0; // banner do mapa: só nos primeiros segundos da missão
let tutStep=-1, tutT=0, tutStartAngle=0;
let vitalsShownUntil=0, lastVitalsHp=null, lastVitalsAr=null;
/* ============ POOLS DE OBJETOS (performance) ============
   Projéteis e partículas nascem e morrem toda hora; em vez de criar um
   objeto novo por tiro/impacto (pressão no GC = microtravamentos em
   sessões longas), objetos mortos voltam ao pool e são reutilizados.
   Remoção das listas usa swap-and-pop (O(1)) onde a ordem não importa. */
const bulletPool=[], partPool=[];
function obtainBullet(){ return bulletPool.pop()||{}; }
function releaseBullet(b){ if(bulletPool.length<400) bulletPool.push(b); }
function obtainPart(){ return partPool.pop()||{}; }
function releasePart(p){ if(partPool.length<600) partPool.push(p); }
function swapPop(arr,i){ arr[i]=arr[arr.length-1]; arr.pop(); }
/* ============ ARMA CARREGADA ENTRE MISSÕES ============
   A arma que o jogador está segurando ao extrair VAI JUNTO para a
   próxima missão — com a raridade dela. Sem isso, o drop do boss
   (sempre Raro/Lendário) era perdido: toda missão nova recriava o
   jogador com a Pistola P9 comum. carriedLoadout é atualizado na
   extração (missionComplete), restaurado no spawn e gravado no save.
   Recomeçar a missão pelo pause volta à arma de ENTRADA da missão
   (carriedLoadout só muda na extração), e Novo Jogo zera tudo. */
let carriedLoadout=null; // {weapon, rarity} | null = pistola inicial
function snapshotCarriedLoadout(){
  if(!player) return null;
  return {weapon:player.weapon, rarity:player.rarity||'comum'};
}
function decodeCarriedLoadout(raw){
  if(!raw||typeof raw!=='object'||!WEAPONS[raw.weapon]) return null;
  return {weapon:raw.weapon, rarity:RARITIES[raw.rarity]?raw.rarity:'comum'};
}

function makePlayer(){
  const lo=(carriedLoadout&&WEAPONS[carriedLoadout.weapon])?carriedLoadout:null;
  const startWeapon=lo?lo.weapon:'pistol';
  const startRarity=lo?(RARITIES[lo.rarity]?lo.rarity:'comum'):'comum';
  // Pente cheio calculado COM a raridade carregada: getEffWeapon lê a
  // raridade de `player`, que ainda é null neste momento da criação.
  const baseW=WEAPONS[startWeapon], rarObj=RARITIES[startRarity]||RARITIES.comum;
  const fullMag=Math.round(baseW.mag*rarObj.mag*(1+0.30*(upgrades.mag||0)));
  const hero=HEROES[selectedHero]||HEROES.operador;
  const maxhp=100+(hero.hp||0)+Math.max(0,playerLevel-1)*4; // passiva do herói + bônus de nível
  return {x:WORLD.w/2,y:WORLD.h-260,r:15,hp:maxhp,maxhp:maxhp,armor:hero.armor||0,angle:-Math.PI/2,
    weapon:startWeapon, mag:fullMag, reserve:baseW.reserve, reloading:0, lastShot:0,
    aiming:false, speed:Math.round(235*(hero.speedMult||1)), dead:false, stepT:0, stepPhase:0, swapCd:0, autoTarget:null,
    rollT:0,rollCd:0,rollDirX:0,rollDirY:-1,abilityCd:0,shieldT:0,adrenT:0,rarity:startRarity,hero:selectedHero};
}
function newWeaponState(key){ const w=getEffWeapon(key); return {mag:w.mag, reserve:w.reserve}; }

/* ============ SPAWN ============ */
function freeSpot(minD){
  for(let i=0;i<200;i++){
    const x=rand(90,WORLD.w-90), y=rand(90,WORLD.h-90);
    if(player && Math.hypot(x-player.x,y-player.y)<minD) continue;
    const p={x,y,r:16}; if(!solidAt(x,y,20)) return {x,y};
  }
  return {x:200,y:200};
}
function spawnBot(wk,hpMult,speedMult,minDist){
  const D=DIFFS[diffIdx];
  const s=freeSpot(minDist||560);
  const b={x:s.x,y:s.y,r:15,hp:Math.round(rand(55,85)*D.eHp*(hpMult||1)),maxhp:85,angle:rand(0,TAU),
    weapon:wk, mag:WEAPONS[wk].mag, reloading:0, lastShot:rand(0,400), burst:0, burstWait:0,
    state:'patrol', tx:s.x, ty:s.y, waitT:rand(0,1500), lastSeen:null, alertT:0, react:0, strafe:Math.random()<.5?1:-1, strafeT:0,
    speed:rand(105,130)*D.eSpeed*(speedMult||1)*modifierSpeedMult(), dead:false, stepPhase:rand(0,TAU),
    variant:randi(0,2), stuckT:0, targetT:0, lastPX:s.x, lastPY:s.y, sampleT:0, avoidT:0, avoidAng:0};
  bots.push(b); return b;
}
function openExtraction(){
  if(extract) return;
  const s2=freeSpot(200);
  extract={x:clamp(player.x+rand(-500,500),120,WORLD.w-120), y:clamp(player.y-420,120,WORLD.h-120), r:44};
  if(solidAt(extract.x,extract.y,50)){ extract.x=s2.x; extract.y=s2.y; }
  missionPhase='extract'; missionDone=true;
  refreshObjective(); updateHUD();
}
function spawnMission(n){
  currentMapId = gameMode==='survival' ? proceduralTheme() : mapForMission(n);
  genMap(currentMapId);
  buildWorldCache(); // cenário estático rasterizado 1x por missão (ver RENDER)
  // Tipo de objetivo e modificador ANTES de criar o jogador: o cone
  // (Apagão) e o colete inicial (Sem Colete) dependem deles.
  if(gameMode==='survival'){ missionType='elim'; activeModifier=modifierForWave(survivalWave); }
  else { missionType=missionTypeFor(n); activeModifier=modifierForMission(n); }
  player=null; player=makePlayer(); // null antes: getEffWeapon não pode ler a raridade da missão anterior
  if(hasModifier('novest')) player.armor=0;
  bots=[]; for(const ob of bullets) releaseBullet(ob); bullets=[]; for(const op of parts) releasePart(op); parts=[]; pickups=[]; flashes=[]; floaters=[]; grenades=[]; bossRef=null; missionPhase='clear'; footstepRipples=[];
  hostage=null; defendPoint=null; defendTimer=0; defendReinforceT=0; collectItems=[]; collectTotal=0; collectGot=0; survivalBetweenT=0;
  const bh=document.getElementById('bossHud'); if(bh) bh.classList.remove('on');
  resetMissionStats(); recentUnlocks=[]; // estatísticas e conquistas DESTA missão/onda começam do zero
  extract=null; missionDone=false; spawnProt=2.2;
  const count=Math.min(4+n*2, 16);
  const wpool=['pistol','pistol','smg','smg','rifle','shotgun','rifle','dmr','dual','dual','launcher'];
  for(let i=0;i<count;i++){
    const wk = n<2 ? (i<2?'smg':'pistol') : wpool[randi(0, Math.min(wpool.length-1, 2+n))];
    spawnBot(wk, 1+n*.06, 1, 560);
  }
  // pickups iniciais: SÓ suprimentos (kit, munição, colete) — NENHUMA arma
  // solta pelo mapa. Arma nova só vem de duas fontes: drop de inimigo
  // eliminado (ver kill(), incl. a arma do boss) e caixa de loot aberta
  // (ver openLootCrate()). Sem colete no mapa quando o modificador proíbe.
  let kinds=['medkit','ammo','armor','medkit','ammo','armor'];
  if(hasModifier('novest')) kinds=kinds.map(k=>k==='armor'?'medkit':k);
  for(const k of kinds){ const s=freeSpot(260); pickups.push(makePickup(k,s.x,s.y)); }
  // Entidades do objetivo da missão
  if(gameMode==='campaign'){
    if(missionType==='rescue'){
      const s=freeSpot(760);
      hostage={x:s.x,y:s.y,r:14,rescued:false,stepPhase:0,angle:rand(0,TAU)};
    } else if(missionType==='defend'){
      let px=WORLD.w/2, py=WORLD.h/2; const f=freeNear(px,py,40); if(f){ px=f.x; py=f.y; }
      defendPoint={x:px,y:py,r:34,hp:320,maxhp:320};
      defendTimer=75; defendReinforceT=18;
      for(const b of bots){ b.tx=px; b.ty=py; }
    } else if(missionType==='collect'){
      collectTotal=5;
      for(let i=0;i<collectTotal;i++){ const s=freeSpot(340); collectItems.push({x:s.x,y:s.y,r:13,bob:rand(0,TAU),taken:false}); }
    }
  }
  spawnLootCrates(gameMode==='survival'?5:6);
  radiusFx=[];
  if(!settings.tutorialDone){ tutStep=0; tutT=0; tutStartAngle=player.angle; } else tutStep=-1;
  const tt0=document.getElementById('tutorialTip'); if(tt0){ tt0.classList.remove('on'); tt0.textContent=''; }
  // Banner do mapa: aparece só na abertura da missão e some em ~3s —
  // ele NÃO pode ficar flutuando no meio da tela durante o jogo.
  const mb=document.getElementById('mapBanner'); if(mb){ const th=mapTheme(); mb.textContent=th.icon+' '+th.name; mb.style.display='block'; mapBannerUntil=performance.now()+3000; }
  const hi=document.getElementById('hearIndicator'); if(hi) hi.classList.remove('on');
  updateHUD(); refreshObjective();
  const typeDef=MISSION_TYPES[missionType];
  const modTxt=activeModifier?(' · '+activeModifier.icon+' '+activeModifier.name):'';
  if(gameMode==='survival'){
    showBanner('🌊 Onda '+survivalWave+' · '+mapTheme().name, 'Sobrevivência em '+mapTheme().icon+' '+mapTheme().name+' — elimine todos os bots da onda'+(activeModifier?(' · '+activeModifier.icon+' '+activeModifier.name+': '+activeModifier.desc):''));
  } else {
    showBanner('Missão '+n+' — '+mapTheme().name, mapTheme().icon+' Mapa procedural gerado para esta missão · '+typeDef.name+': '+typeDef.desc+modTxt+(carriedLoadout&&WEAPONS[carriedLoadout.weapon]&&n>1?(' · Arma carregada: '+WEAPONS[carriedLoadout.weapon].name):''));
    feed(mapTheme().icon+' Mapa procedural: '+mapTheme().name+' · '+typeDef.icon+' Missão '+n+': '+typeDef.name+(activeModifier?(' · '+activeModifier.icon+' Modificador: '+activeModifier.name):''));
    feed('📦 6 caixas de loot espalhadas — encoste para abrir');
  }
}
/* ============ SOBREVIVÊNCIA: ondas seguintes ============
   A onda 1 nasce em spawnMission (mapa e jogador novos). Da onda 2 em
   diante o mapa e o jogador ficam: só entram bots novos, o modificador
   troca, e o jogador recupera um pouco de vida e a munição da arma. */
function spawnSurvivalWave(){
  survivalWave++;
  if(survivalWave>=5) unlockAchievement('sobrevivente');
  activeModifier=modifierForWave(survivalWave);
  if(hasModifier('novest')) player.armor=0;
  bots=bots.filter(b=>!b.dead); bossRef=null; missionPhase='clear'; missionDone=false; extract=null;
  const bh=document.getElementById('bossHud'); if(bh) bh.classList.remove('on');
  const wpool=['pistol','smg','smg','rifle','shotgun','rifle','dmr','dual','launcher'];
  const count=Math.min(3+survivalWave*2, 20);
  const hpMult = survivalWave<=10 ? (1+survivalWave*0.09) : (1.9 + Math.log2(survivalWave-9)*0.32);
  for(let i=0;i<count;i++) spawnBot(wpool[randi(0, Math.min(wpool.length-1, 2+survivalWave))], hpMult, 1+Math.min(.25,survivalWave*.015), 520);
  if(survivalWave%5===0) spawnBoss(); // boss da onda: usa o ciclo de bosses da campanha
  player.hp=Math.min(player.maxhp, player.hp+30);
  const ew=getEffWeapon(player.weapon); player.mag=ew.mag; if(player.reserve!==Infinity) player.reserve+=ew.mag;
  const s=freeSpot(280); pickups.push(makePickup(Math.random()<.5?'medkit':'ammo',s.x,s.y));
  // 2 caixas de loot novas por onda, sem apagar as fechadas que sobraram
  { const before=lootCrates.length; for(let li=0;li<2;li++){ const ls=freeSpot(300); if(!solidAt(ls.x,ls.y,22)){ const kind=rollLootKind(); const c={x:ls.x,y:ls.y,r:17,opened:false,kind:kind,bob:rand(0,TAU),weapon:null,rarity:'comum'}; if(kind==='weapon'){ const pool=['smg','rifle','shotgun','dmr','dual','launcher']; c.weapon=pool[randi(0,pool.length-1)]; c.rarity=rollRarity(); } lootCrates.push(c); } } if(lootCrates.length===before){} }
  spawnProt=1.2;
  showBanner('🌊 Onda '+survivalWave, activeModifier?('Modificador: '+activeModifier.icon+' '+activeModifier.name+' — '+activeModifier.desc):'Elimine todos os bots da onda');
  feed('🌊 Onda '+survivalWave+' — '+count+' bot(s)'+(survivalWave%5===0?' + BOSS':''));
  refreshObjective(); updateHUD();
}
function startSurvivalGame(){
  audio(); gameMode='survival'; survivalWave=1; totalKills=0; score=0; pendingNextMission=null; pendingSaved=false;
  hideAllOverlays();
  $('hud').classList.add('on'); document.body.classList.add('playing'); state='play'; spawnMission(1);
}
/* ============ OBJETIVO VISÍVEL NO TOPO ============
   A pílula #objective, que antes só aparecia na extração, agora mostra
   o objetivo atual o tempo todo: tipo de missão, progresso, tempo da
   defesa, onda da sobrevivência e o modificador ativo. */
let _lastObjKey=null; // dirty checking do objetivo: último texto renderizado
function refreshObjective(){
  const el=document.getElementById('objective'); if(!el) return;
  if(state!=='play'||!player){ if(el.style.display!=='none') el.style.display='none'; return; }
  let txt='';
  const modTag=activeModifier?(' · '+activeModifier.icon+' '+activeModifier.name):'';
  if(gameMode==='survival'){
    const alive=bots.filter(b=>!b.dead).length;
    txt = survivalBetweenT>0 ? ('🌊 Onda '+survivalWave+' limpa! Próxima em '+Math.ceil(survivalBetweenT)+'s…')
      : ('🌊 Onda '+survivalWave+' · Inimigos: '+alive+' · Recorde: onda '+Math.max(survivalRecord.wave,survivalWave)+modTag);
  } else if(missionType==='rescue'){
    txt = !hostage ? '🧑 Encontre o refém' : !hostage.rescued ? '🧑 Liberte o refém — encoste nele!' : extract ? '🧑 Leve o refém até a extração!' : '🧑 Refém livre — siga para a extração';
  } else if(missionType==='defend'){
    if(missionPhase==='extract') txt='🟢 Terminal salvo! Vá para a extração!';
    else if(defendPoint) txt='🛡️ Terminal '+Math.max(0,Math.ceil(defendPoint.hp/defendPoint.maxhp*100))+'% · '+Math.max(0,Math.ceil(defendTimer))+'s — proteja o ponto!'+modTag;
  } else if(missionType==='collect'){
    txt = missionPhase==='extract' ? '🟢 Itens coletados! Vá para a extração!' : ('📦 Itens de inteligência: '+collectGot+'/'+collectTotal+modTag);
  } else { // eliminação (fluxo clássico)
    if(missionPhase==='extract') txt='🟢 Vá para a zona de extração!';
    else if(missionPhase==='boss'||missionPhase==='bossIncoming') txt='👑 Derrote o BOSS para liberar a extração!'+modTag;
    else { const alive=bots.filter(b=>!b.dead&&!b.isBoss).length; txt='🎯 Elimine os bots: '+alive+' restante(s) · depois o BOSS'+modTag; }
  }
  const unopened=(typeof lootCrates!=='undefined')?lootCrates.filter(c=>!c.opened).length:0;
  const fullTxt=txt+(unopened?(' · 📦 '+unopened+' loot'):'');
  if(fullTxt!==_lastObjKey){ _lastObjKey=fullTxt; el.textContent=fullTxt; } // só toca no DOM se mudou
  // BUG DO HUD: refreshObjective é chamado a cada 200ms e FORÇAVA o banner
  // do mapa de volta a display:block — a pílula "🏭 Galpão / 🌃 Rua" ficava
  // flutuando pra sempre no meio da tela (top:180px), por cima do cone.
  // Agora ele só fica visível dentro da janela de abertura da missão.
  const mb2=document.getElementById('mapBanner'); if(mb2 && performance.now()>mapBannerUntil && mb2.style.display!=='none') mb2.style.display='none';
  const modOn = !!activeModifier && gameMode==='campaign' && missionType!=='elim' || !!activeModifier && missionPhase!=='extract';
  if(el._modOn!==modOn){ el._modOn=modOn; el.classList.toggle('mod', modOn); }
  if(el.style.display!=='block') el.style.display='block';
}
function makePickup(kind,x,y){
  const p={x,y,kind,r:13,bob:rand(0,TAU),lockT:0,needLeave:false};
  if(kind.startsWith('weapon:')){ p.weapon=kind.split(':')[1]; p.rarity=rollRarity(); }
  return p;
}
function makeDroppedWeapon(wk,px,py,faceAngle,rarity){
  // Arma largada na troca: nasce LONGE do jogador (não encostada nele) e
  // travada até ele se afastar — sem isso ela era recolhida no frame
  // seguinte, trocava de volta, e ficava piscando/tremendo ao redor dele.
  const tries=[faceAngle,faceAngle+2.4,faceAngle-2.4,faceAngle+Math.PI,faceAngle+1.2,faceAngle-1.2,0,Math.PI/2,Math.PI,-Math.PI/2];
  for(const a of tries){
    const x=clamp(px+Math.cos(a)*56,40,WORLD.w-40), y=clamp(py+Math.sin(a)*56,40,WORLD.h-40);
    if(Math.hypot(x-px,y-py)<44) continue;
    if(solidAt(x,y,16)) continue;
    const p=makePickup('weapon:'+wk,x,y); p.rarity=rarity||'comum'; p.lockT=1200; p.needLeave=true; return p;
  }
  const p=makePickup('weapon:'+wk,clamp(px+56,40,WORLD.w-40),py); p.rarity=rarity||'comum'; p.lockT=1200; p.needLeave=true; return p;
}

/* ============ BOSS / ROLAMENTO / HABILIDADES ============ */
function spawnBoss(){
  const bn=(typeof gameMode!=='undefined' && gameMode==='survival')?survivalWave:mission;
  const def=bossForMission(bn), D=DIFFS[diffIdx];
  const s=freeSpot(620);
  const hp=Math.round(def.hp*(0.85+bn*0.14)* (diffIdx===0?0.8:diffIdx===2?1.25:1));
  const b={x:s.x,y:s.y,r:23,hp:hp,maxhp:hp,angle:rand(0,TAU),weapon:def.weapon,mag:WEAPONS[def.weapon].mag,reloading:0,lastShot:0,burst:0,burstWait:0,
    state:'engage',tx:s.x,ty:s.y,waitT:0,lastSeen:{x:player.x,y:player.y},alertT:99999,react:0,strafe:1,strafeT:0,speed:def.speed*D.eSpeed,dead:false,stepPhase:0,variant:0,
    stuckT:0,targetT:0,lastPX:s.x,lastPY:s.y,sampleT:0,avoidT:0,avoidAng:0,isBoss:true,bossDef:def,abilityCd:2600,abilityT:0,cloakT:0,shieldT:0,stunT:0,chargeDx:0,chargeDy:0};
  bots.push(b); bossRef=b; missionPhase='boss';
  const bh=document.getElementById('bossHud'); if(bh) bh.classList.add('on');
  document.getElementById('bossName').textContent='👑 '+def.name+' — '+def.title;
  document.getElementById('bossSub').textContent=def.special+' · '+def.abilityName+': '+def.desc;
  showBanner('⚠ BOSS: '+def.name, def.special+' — elimine-o para liberar a extração!');
  feed('👑 BOSS apareceu: '+def.name);
  beep(140,.35,.18,'sawtooth'); setTimeout(()=>beep(110,.4,.18,'sawtooth'),220);
  updateHUD();
}
function explodeAt(x,y,radius,dmg,fromPlayer,source){
  flashes.push({x:x,y:y,r:radius*1.5,ttl:160,max:160,angle:0,cone:6});
  radiusFx.push({x:x,y:y,r:radius,ttl:420,max:420});
  spawnParts(x,y,14,'#ffb020',340,520); spawnParts(x,y,8,'#ff7a45',240,420);
  if(settings.shake!==false) cam.shake=Math.min(cam.shake+7,12);
  noise(.3,.45,700);
  if(fromPlayer){ for(const b of bots){ if(!b.dead && Math.hypot(b.x-x,b.y-y)<radius+b.r) damage(b,dmg,true,source); } }
  else if(player && !player.dead && Math.hypot(player.x-x,player.y-y)<radius+player.r){ if(player.rollT<=0 && player.shieldT<=0){ damageDirWorld=Math.atan2(y-player.y,x-player.x); damage(player,dmg,false); } }
}
function doRoll(){
  if(!player||player.dead||state!=='play') return;
  if(player.rollCd>0||player.rollT>0) return;
  const v=inputVec(); let dx=v.x, dy=v.y;
  if(Math.hypot(dx,dy)<0.1){ dx=Math.cos(player.angle); dy=Math.sin(player.angle); }
  const l=Math.hypot(dx,dy)||1; player.rollDirX=dx/l; player.rollDirY=dy/l;
  player.rollT=0.34; player.rollCd=rollCdTotal(); player.reloading=0;
  sfx.pickup(); spawnParts(player.x,player.y,8,'#22d3ee',140,260);
}
function useAbility(){
  if(!player||player.dead||state!=='play') return;
  if(player.abilityCd>0){ beep(300,.06,.08); return; }
  const ab=ABILITIES[selectedAbility]; if(!ab) return;
  player.abilityCd=ab.cd;
  if(selectedAbility==='grenade'){
    radiusFx.push({x:player.x+Math.cos(player.angle)*250,y:player.y+Math.sin(player.angle)*250,r:105,ttl:480,max:480});
    grenades.push({x:player.x+Math.cos(player.angle)*22,y:player.y+Math.sin(player.angle)*22,vx:Math.cos(player.angle)*640,vy:Math.sin(player.angle)*640,fuse:620,fromPlayer:true,r:7});
    beep(500,.07,.12);
  } else if(selectedAbility==='shield'){ player.shieldT=3000; feed('🛡️ Escudo Tático ativo — 3s invencível'); beep(720,.12,.13,'sine'); }
  else if(selectedAbility==='emp'){
    radiusFx.push({x:player.x,y:player.y,r:280,ttl:520,max:520});
    flashes.push({x:player.x,y:player.y,r:300,ttl:220,max:220,angle:0,cone:6});
    let hit=0; for(const b of bots){ if(!b.dead && Math.hypot(b.x-player.x,b.y-player.y)<280){ b.stunT=2800; hit++; spawnParts(b.x,b.y,8,'#22d3ee',160,300); } }
    feed(hit?('⚡ EMP: '+hit+' inimigo(s) atordoado(s)'):'⚡ EMP lançado — ninguém no raio'); noise(.25,.3,2400,'highpass');
  } else if(selectedAbility==='adren'){ player.adrenT=5000; feed('💉 Adrenalina! Velocidade e cadência ↑ por 5s'); beep(880,.1,.12,'sine'); }
  updateHUD();
}

/* ============ INPUT ============ */
const keys={}; let mouse={x:W/2,y:H/3,down:false};
addEventListener('keydown',e=>{
  const k=(e.key||'').toLowerCase(), code=(e.code||'').toLowerCase();
  const typing = document.activeElement && document.activeElement.tagName==='INPUT';
  if(typing){ if(k==='enter' && state==='complete'){ document.activeElement.blur(); } return; }
  keys[k]=true; if(code) keys[code]=true;
  if(k.startsWith('arrow')||k===' ') e.preventDefault();
  if(e.repeat) return;
  if(k==='enter' && state==='complete'){ goNextMission(); return; }
  if(k==='enter' && state==='over'){ if(gameMode==='survival') startSurvivalGame(); else startGame(); return; }
  if(k==='enter' && state==='menu'){ const ng=document.getElementById('newGameScreen'); if(ng && ng.style.display!=='none' && !ng.classList.contains('hidden')) startGame(); else if(typeof openScreen==='function') openScreen('newgame'); return; }
  if(state==='play'){
    if(k===' '||code==='space'){ doRoll(); }
    if(k==='q'||code==='keyq'){ useAbility(); }
    if(k==='r') startReload(player);
    if(k==='p'||e.key==='Escape') pauseGame();
  } else if(state==='pause' && (k==='p'||e.key==='Escape')) resumeGame();
});
addEventListener('keyup',e=>{ const k=(e.key||'').toLowerCase(), code=(e.code||'').toLowerCase(); keys[k]=false; if(code) keys[code]=false; });
addEventListener('blur',()=>{ for(const k in keys) keys[k]=false; mouse.down=false; });
addEventListener('pointermove',e=>{ if(e.pointerType==='mouse'||!e.pointerType){ mouse.x=e.clientX; mouse.y=e.clientY; } });
cv.addEventListener('pointerdown',e=>{ if(e.pointerType==='mouse'){ mouse.down=true; mouse.x=e.clientX; mouse.y=e.clientY; audio(); } });
document.getElementById('stage').addEventListener('pointerdown',e=>{ if(e.pointerType==='mouse'){ mouse.down=true; mouse.x=e.clientX; mouse.y=e.clientY; audio(); } });
addEventListener('pointerup',e=>{ if(e.pointerType==='mouse') mouse.down=false; });
cv.addEventListener('contextmenu',e=>e.preventDefault());

/* Touch joysticks */
const isTouch = matchMedia('(pointer:coarse)').matches;
if(isTouch) document.body.classList.add('touch');
const joy={L:{x:0,y:0,id:null},R:{x:0,y:0,id:null}};
function bindStick(id,key){
  const el=document.getElementById(id), nub=el.querySelector('.nub');
  // Cada alavanca guarda o SEU pointerId: o fim/cancelamento de um dedo
  // nunca apaga o outro, e segurar uma direção mantém o valor até soltar.
  // touch-action:none (no CSS) + preventDefault impedem o navegador de
  // roubar o gesto (scroll/zoom) e disparar pointercancel — era isso que
  // fazia "segurar esquerda" virar um toque só e o 2º toque ser ignorado.
  function apply(clientX,clientY){
    const r=el.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2;
    let dx=clientX-cx, dy=clientY-cy; const d=Math.hypot(dx,dy), m=r.width/2-8;
    if(d>m){ dx*=m/d; dy*=m/d; }
    joy[key].x=dx/m; joy[key].y=dy/m;
    nub.style.transform='translate(calc(-50% + '+dx+'px), calc(-50% + '+dy+'px))';
  }
  function clear(){
    joy[key].id=null; joy[key].x=0; joy[key].y=0;
    nub.style.transform='translate(-50%,-50%)';
  }
  el.addEventListener('pointerdown',e=>{
    e.preventDefault(); e.stopPropagation();
    if(joy[key].id!==null) return; // já tem um dedo nesta alavanca
    joy[key].id=e.pointerId;
    try{ el.setPointerCapture(e.pointerId); }catch(err){}
    audio(); apply(e.clientX,e.clientY);
  },{passive:false});
  el.addEventListener('pointermove',e=>{
    if(joy[key].id!==e.pointerId) return;
    e.preventDefault(); apply(e.clientX,e.clientY);
  },{passive:false});
  // Rede de segurança na janela: mesmo que o dedo deslize para fora da
  // alavanca (ou a captura falhe no webview), o movimento continua sendo
  // lido enquanto o MESMO pointer estiver ativo, sem afetar o outro stick.
  addEventListener('pointermove',e=>{
    if(joy[key].id===e.pointerId) apply(e.clientX,e.clientY);
  },{passive:true});
  let touchId=null;
  const end=e=>{ if(joy[key].id===e.pointerId){ joy[key].id=null; if(touchId===null) clear(); else joy[key].id=null; } };
  el.addEventListener('pointerup',end);
  el.addEventListener('pointercancel',end);
  addEventListener('pointerup',end);
  addEventListener('pointercancel',end);
  // Fallback por Touch Events (identificador próprio por dedo) para
  // webviews que não entregam o 2º Pointer Event de forma confiável.
  el.addEventListener('touchstart',e=>{
    e.preventDefault(); e.stopPropagation();
    if(touchId!==null) return;
    const t=e.changedTouches[0]; if(!t) return;
    touchId=t.identifier; audio(); apply(t.clientX,t.clientY);
  },{passive:false});
  el.addEventListener('touchmove',e=>{
    e.preventDefault();
    for(const t of e.changedTouches){ if(t.identifier===touchId) apply(t.clientX,t.clientY); }
  },{passive:false});
  const tend=e=>{
    for(const t of e.changedTouches){
      if(t.identifier===touchId){ touchId=null; if(joy[key].id===null) clear(); }
    }
  };
  el.addEventListener('touchend',tend);
  el.addEventListener('touchcancel',tend);
}
bindStick('stickL','L'); bindStick('stickR','R');
document.getElementById('btnReload').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); if(player) startReload(player); },{passive:false});
document.getElementById('btnRoll').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); doRoll(); },{passive:false});
document.getElementById('btnAbility').addEventListener('pointerdown',e=>{ e.preventDefault(); e.stopPropagation(); useAbility(); },{passive:false});

/* ============ COMBATE ============ */
function startReload(e){
  const w=isPlayerWeapon(e)?getEffWeapon(e.weapon):WEAPONS[e.weapon];
  if(e.reloading>0||e.mag>=w.mag||e.reserve===0) return;
  e.reloading=w.reload; e.reloadTotal=w.reload; if(e===player) sfx.reload();
}
function isPlayerWeapon(e){ return e===player; }
function shoot(e,isPlayer){
  const w=isPlayer?getEffWeapon(e.weapon):WEAPONS[e.weapon], now=performance.now();
  const dmgMult=isPlayer?1:(e.isBoss?1.45:1);
  if(now-e.lastShot<w.rof||e.reloading>0) return;
  if(e.mag<=0){ if(isPlayer){ sfx.empty(); startReload(e);} else startReload(e); e.lastShot=now; return; }
  e.lastShot=now; e.mag--;
  if(isPlayer && missionStats) missionStats.shots+=w.pellets; // estatística de precisão da missão
  const aimErr = isPlayer ? (player.aiming?.45:(playerMoving()?1.5:1)) : DIFFS[diffIdx].eAcc;
  const coneRange=(isPlayer?coneFor(e.weapon,player.aiming):coneFor(e.weapon,false)).range;
  for(let i=0;i<w.pellets;i++){
    const sp=(Math.random()+Math.random()-1)*w.spread*aimErr*Math.PI/180;
    const a=e.angle+sp;
    const bl=obtainBullet(); // objeto do pool: reutilizado, sem alocação por tiro
    bl.x=e.x+Math.cos(e.angle)*20; bl.y=e.y+Math.sin(e.angle)*20; bl.vx=Math.cos(a)*w.speed; bl.vy=Math.sin(a)*w.speed;
    bl.dmg=w.dmg*rand(.85,1.15)*(isPlayer?1:DIFFS[diffIdx].eDmg*dmgMult); bl.from=isPlayer?'p':'b'; bl.wk=e.weapon; bl.life=(coneRange/w.speed)*1000;
    bl.expl=w.expl?{r:w.expl.radius,dmg:Math.round(w.expl.dmg*(isPlayer?1:DIFFS[diffIdx].eDmg*dmgMult))}:null;
    // Projéteis rápidos (DMR, speed >= 1300) e os do boss usam colisão
    // CONTÍNUA (segmento vs parede) no update — os demais, ponto final.
    bl.fast = e.weapon==='dmr' || w.speed>=1300 || !!e.isBoss;
    bullets.push(bl);
  }
  flashes.push({x:e.x+Math.cos(e.angle)*26,y:e.y+Math.sin(e.angle)*26,r:w.pellets>1?130:95,ttl:55,max:55,angle:e.angle,cone:.5});
  spawnParts(e.x+Math.cos(e.angle)*24,e.y+Math.sin(e.angle)*24,1,'#ffd27a',140,180);
  if(isPlayer){ if(settings.shake!==false) cam.shake=Math.min(cam.shake+w.kick,9); sfx.shot(e.weapon); alertBots(e.x,e.y,620); if(e.mag===0) startReload(e); }
  else if(dist(e,player)<560) sfx.eshot();
}
function playerMoving(){ return Math.hypot(inputVec().x,inputVec().y)>0.1; }
function alertBots(x,y,r){
  for(const b of bots){ if(!b.dead && Math.hypot(b.x-x,b.y-y)<r && b.state!=='engage'){ b.state='alert'; b.lastSeen={x,y}; b.alertT=4000; } }
}
function damage(target,dmg,fromPlayer,source){
  if(target.dead) return;
  if(target===player && spawnProt>0) return;
  if(target===player && (player.rollT>0 || player.shieldT>0)){ spawnParts(target.x,target.y,4,'#22d3ee',140,220); return; }
  if(target.isBoss && target.shieldT>0){ spawnParts(target.x,target.y,4,'#22d3ee',140,220); return; }
  if(target.isBoss && target.cloakT>0) dmg*=0.55;
  // Estatísticas da missão: dano causado/sofrido e a FONTE de cada dano
  // no boss (a conquista "Só de escopeta" exige fonte única 'shotgun').
  // Dano negado (rolamento, escudo, proteção de spawn) retorna antes
  // daqui e NÃO conta como dano sofrido.
  if(missionStats){
    if(fromPlayer && target!==player){ missionStats.dmgDealt+=dmg; if(target.isBoss) missionStats.bossSources[source||'outro']=true; }
    if(target===player) missionStats.dmgTaken+=dmg;
  }
  let rest=dmg;
  if(target.armor>0){ const absorbed=Math.min(target.armor, dmg*.65); target.armor-=absorbed; rest=dmg-absorbed; }
  target.hp-=rest;
  spawnParts(target.x,target.y,4,'#ff4658',190,300);
  if(target===player){ sfx.hurt(); document.getElementById('dmgVin').style.boxShadow='inset 0 0 120px rgba(255,30,50,.30)';
    setTimeout(()=>document.getElementById('dmgVin').style.boxShadow='inset 0 0 120px rgba(255,30,50,0)',130); if(settings.shake!==false) cam.shake=Math.min(cam.shake+4,10); }
  else { showHit(); if(fromPlayer) score+=5; }
  if(target===player){ showDamageDirection(); if(settings.vibration!==false && navigator.vibrate){ try{ navigator.vibrate(25); }catch(e){} } }
  if(target.hp<=0) kill(target,fromPlayer);
}
function kill(t,fromPlayer){
  t.dead=true; t.hp=0;
  spawnParts(t.x,t.y,12,'#ff4658',260,520); spawnParts(t.x,t.y,5,'#cbd5e1',200,400);
  if(t===player){ gameOver(); return; }
  // Contadores vitalícios + conquistas ligadas a abates
  lifetime.kills++; if(fromPlayer && missionStats) missionStats.kills++;
  if(t.isBoss){
    lifetime.bosses++;
    if(missionStats){ const srcs=Object.keys(missionStats.bossSources); if(srcs.length===1 && srcs[0]==='shotgun') unlockAchievement('escopeta'); }
    if(lifetime.bosses>=5) unlockAchievement('cacador');
  }
  persistRewards();
  if(t.isBoss){
    totalKills++; score+=600; sfx.kill(); feed('👑 BOSS ELIMINADO!  +600'); gainXp(150); floaters.push({x:t.x,y:t.y-30,txt:'+150 XP',ttl:1100,color:'#ffd27a'});
    const bh=document.getElementById('bossHud'); if(bh) bh.classList.remove('on');
    pickups.push(makePickup('medkit',t.x+18,t.y)); pickups.push(makePickup('ammo',t.x-18,t.y)); const bw=makePickup('weapon:'+t.weapon,t.x,t.y+20); bw.rarity=Math.random()<.45?'lendaria':'rara'; pickups.push(bw); // arma do boss: sempre Rara ou Lendária
    bossRef=null;
    if(gameMode==='survival'){
      showBanner('Boss eliminado!','A onda continua — limpe o resto');
      checkSurvivalWaveClear(); updateHUD(); return;
    }
    showBanner('Boss eliminado!','Área liberada — vá para a extração');
    openExtraction(); updateHUD(); return;
  }
  totalKills++; score+=100; sfx.kill(); feed('☠ Bot eliminado  +100'); gainXp(25); floaters.push({x:t.x,y:t.y-26,txt:'+25 XP',ttl:900,color:'#7dd7f5'});
  // drops
  const roll=Math.random();
  if(roll<.30) pickups.push(makePickup('ammo',t.x+rand(-14,14),t.y+rand(-14,14)));
  else if(roll<.42) pickups.push(makePickup('medkit',t.x,t.y));
  else if(roll<.50) pickups.push(makePickup('weapon:'+t.weapon,t.x,t.y));
  // Sobrevivência: onda limpa (sem boss vivo) abre a contagem p/ a próxima.
  if(gameMode==='survival'){ checkSurvivalWaveClear(); updateHUD(); return; }
  // Defesa de ponto: se a onda de atacantes acabar antes do tempo, vem reforço.
  if(missionType==='defend' && missionPhase==='clear'){
    const anyAlive=bots.some(b=>!b.dead);
    if(!anyAlive && defendTimer>0){
      feed('🛡️ Reforços inimigos a caminho do terminal!');
      const wpool=['pistol','smg','rifle','shotgun'];
      for(let i=0;i<3;i++) spawnBot(wpool[randi(0,wpool.length-1)], 1+mission*.06, 1, 620);
      for(const b of bots){ if(!b.dead){ b.tx=defendPoint.x; b.ty=defendPoint.y; } }
    }
    updateHUD(); return;
  }
  // Resgate/Coleta: matar todos os bots NÃO chama boss — o objetivo é outro.
  if(missionType!=='elim'){ updateHUD(); return; }
  // Todos os bots comuns caíram? NÃO extrai ainda: o BOSS entra agora.
  // A extração só abre depois que o boss morre (ver branch isBoss acima).
  const commonAlive=bots.some(b=>!b.dead && !b.isBoss);
  if(!commonAlive && missionPhase==='clear' && !bossRef){
    showBanner('Área limpa...','Algo grande está vindo. Prepare-se!');
    feed('⚠ Todos os bots eliminados — o BOSS está vindo!');
    setTimeout(()=>{ if(state==='play' && missionPhase==='bossIncoming' && !bossRef) spawnBoss(); },1400);
    missionPhase='bossIncoming';
  }
  updateHUD();
}
function defendSuccess(){
  if(missionPhase!=='clear') return;
  score+=300; gainXp(60); floaters.push({x:defendPoint.x,y:defendPoint.y-40,txt:'+60 XP · Terminal salvo!',ttl:1200,color:'#7bf0a8'});
  showBanner('🛡️ Terminal salvo!','Você segurou o ponto — vá para a extração');
  feed('🛡️ Defesa concluída! +300 pontos');
  sfx.extract();
  openExtraction();
}
function checkSurvivalWaveClear(){
  if(gameMode!=='survival'||state!=='play') return;
  if(survivalBetweenT>0) return;
  if(bots.some(b=>!b.dead)) return;
  survivalBetweenT=3.2; score+=150;
  if(survivalWave>survivalRecord.wave){ survivalRecord.wave=survivalWave; }
  if(totalKills>survivalRecord.kills) survivalRecord.kills=totalKills;
  if(Math.round(score)>survivalRecord.score) survivalRecord.score=Math.round(score);
  persistSurvivalRecord();
  showBanner('🌊 Onda '+survivalWave+' limpa!','+150 · Respire: a próxima onda vem em instantes');
  feed('🌊 Onda '+survivalWave+' limpa! Recorde: onda '+survivalRecord.wave);
  refreshObjective();
}
let dmgDirTimer=null;
function showDamageDirection(){
  if(damageDirWorld===null||!player) return;
  const el=document.getElementById('dmgDir'); if(!el) return;
  const rel=damageDirWorld-player.angle; // 0 = na frente (direção da mira)
  el.style.transform='rotate('+rel+'rad)';
  el.classList.add('on');
  if(dmgDirTimer) clearTimeout(dmgDirTimer);
  dmgDirTimer=setTimeout(()=>el.classList.remove('on'),650);
}
const TUT_STEPS=[
  '🧭 Gire a mira — o cone da sua arma é a sua visão. Fora dele, só contornos fracos do cenário.',
  '🎯 Inimigo dentro do cone = tiro automático. A iluminação clareia de leve e um tique seco confirma o engajamento.',
  '⚠ Os cones dos bots revelam onde eles estão olhando. Não cruze um cone de frente — flanqueie pela cobertura.'
];
function tutorialUpdate(dt){
  const el=document.getElementById('tutorialTip'); if(!el) return;
  if(tutStep<0||!player){ el.classList.remove('on'); return; }
  tutT+=dt;
  el.textContent=TUT_STEPS[tutStep]; el.classList.add('on');
  let advance=false;
  if(tutStep===0 && (Math.abs(angDiff(player.angle,tutStartAngle))>0.7 || tutT>7)) advance=true;
  else if(tutStep===1 && (player.autoTarget || tutT>8)) advance=true;
  else if(tutStep===2 && tutT>7) advance=true;
  if(advance){
    tutStep++; tutT=0;
    if(tutStep>=TUT_STEPS.length){ tutStep=-1; settings.tutorialDone=true; persistSettings(); el.classList.remove('on'); }
  }
}
function showHit(){ const h=document.getElementById('hitmark'); h.style.opacity=1; h.style.transition='none'; requestAnimationFrame(()=>{ h.style.transition='opacity .25s'; h.style.opacity=0; }); sfx.hit(); }
function feed(txt){ const f=document.getElementById('killfeed'); const d=document.createElement('div'); d.className='kf'; d.textContent=txt; f.appendChild(d); setTimeout(()=>d.remove(),2700); while(f.children.length>4)f.firstChild.remove(); }
function spawnParts(x,y,n,color,spd,life){ if(parts.length>240){ const ex=parts.splice(0,parts.length-240); for(const ep of ex) releasePart(ep); } for(let i=0;i<n;i++){ const a=rand(0,TAU),s=rand(spd*.3,spd); const p=obtainPart(); p.x=x; p.y=y; p.vx=Math.cos(a)*s; p.vy=Math.sin(a)*s; p.ttl=rand(life*.5,life); p.max=life; p.color=color; p.size=rand(1.5,3.4); parts.push(p); } }
function showBanner(h,p){ const b=document.getElementById('banner'); document.getElementById('bannerH').textContent=h; document.getElementById('bannerP').textContent=p; b.style.display='block'; setTimeout(()=>b.style.display='none',2400); }

/* ============ IA DOS BOTS — navegação anti-travamento ============
   O bug: o alvo de patrulha podia cair DENTRO de uma parede (ou atrás
   dela) e o desvio antigo só empurrava o bot de lado — ele andava contra
   a parede para sempre. Correção em 3 camadas:
   1) alvo de patrulha só em ponto livre, com o caminho amostrado;
   2) direção testada em leque (0°, ±35°, ±70°, ±110°, 180°) até achar
      uma passagem livre antes de andar;
   3) detector de travamento: se quer andar e quase não sai do lugar,
      abandona o alvo, gira para o lado oposto e, em último caso, é
      reposicionado no ponto livre mais próximo. */
function pickPatrolTarget(b){
  for(let i=0;i<28;i++){
    const a=rand(0,TAU), d=rand(180,560);
    const x=clamp(b.x+Math.cos(a)*d,70,WORLD.w-70), y=clamp(b.y+Math.sin(a)*d,70,WORLD.h-70);
    if(solidAt(x,y,20)) continue;
    // caminho plausível: pontos intermediários não podem estar dentro de parede
    let ok=true;
    for(let t=.25;t<1;t+=.25){ if(solidAt(b.x+(x-b.x)*t, b.y+(y-b.y)*t, 14)){ ok=false; break; } }
    if(ok) return {x,y};
  }
  for(let i=0;i<40;i++){ const s=freeSpot(0); if(!solidAt(s.x,s.y,20)) return s; }
  return {x:b.x,y:b.y};
}
function freeNear(x,y,r){
  if(!solidAt(x,y,r)) return {x,y};
  for(let d=24; d<=120; d+=16) for(let a=0;a<TAU;a+=Math.PI/6){
    const nx=clamp(x+Math.cos(a)*d,r,WORLD.w-r), ny=clamp(y+Math.sin(a)*d,r,WORLD.h-r);
    if(!solidAt(nx,ny,r)) return {x:nx,y:ny};
  }
  return null;
}
function steerAround(b,mx,my){
  const base=Math.atan2(my,mx), mag=Math.hypot(mx,my);
  if(b.avoidT>0){ const a=b.avoidAng; return {x:Math.cos(a)*mag,y:Math.sin(a)*mag}; }
  const probe=b.r+34;
  const freeAt=(ang)=>!solidAt(b.x+Math.cos(ang)*probe, b.y+Math.sin(ang)*probe, b.r+2)
                    && !solidAt(b.x+Math.cos(ang)*(probe*0.55), b.y+Math.sin(ang)*(probe*0.55), b.r);
  if(freeAt(base)) return {x:Math.cos(base)*mag,y:Math.sin(base)*mag};
  // Escolhe primeiro o lado (esquerda ou direita) com mais espaço livre
  const sidePref = (b.strafe||1) >= 0 ? 1 : -1;
  const offsets=[0.55*sidePref, -0.55*sidePref, 1.05*sidePref, -1.05*sidePref, 1.65*sidePref, -1.65*sidePref, Math.PI];
  for(const off of offsets){
    const a=base+off;
    if(freeAt(a)) return {x:Math.cos(a)*mag,y:Math.sin(a)*mag};
  }
  return {x:0,y:0};
}
function unstuckBot(b){
  const back=b.angle+Math.PI+rand(-.6,.6);
  b.avoidAng=back; b.avoidT=rand(450,750);
  if(b.state==='patrol'){ const t=pickPatrolTarget(b); b.tx=t.x; b.ty=t.y; b.targetT=0; b.waitT=0; }
  if(b.state==='alert'){ b.state='patrol'; const t=pickPatrolTarget(b); b.tx=t.x; b.ty=t.y; }
  // último recurso: se continua encaixado numa parede/caixa, solta no ponto livre mais perto
  if(solidAt(b.x,b.y,b.r-2)){ const f=freeNear(b.x,b.y,b.r); if(f){ b.x=f.x; b.y=f.y; } }
  b.stuckT=0; b.lastPX=b.x; b.lastPY=b.y; b.sampleT=0;
}

function damageDefendPoint(dmg){
  if(!defendPoint||defendPoint.hp<=0||state!=='play') return;
  defendPoint.hp-=dmg;
  if(settings.shake!==false) cam.shake=Math.min(cam.shake+2,8);
  if(defendPoint.hp<=0){
    defendPoint.hp=0;
    spawnParts(defendPoint.x,defendPoint.y,30,'#ffb020',320,560); spawnParts(defendPoint.x,defendPoint.y,16,'#ff4658',240,460); noise(.35,.5,600);
    if(settings.shake!==false) cam.shake=Math.min(cam.shake+8,12);
    feed('💥 O terminal foi destruído!');
    showBanner('💥 Terminal destruído','A defesa falhou…');
    setTimeout(()=>{ if(state==='play') gameOver(); },650);
  }
  refreshObjective();
}

/* ============ IA DOS BOTS ============ */
function botSeesPlayer(b){
  // O bot só enxerga — e portanto só atira — com o jogador DENTRO do cone
  // de tiro da arma DELE: escopeta precisa chegar perto, DMR pega de longe
  // mas só numa faixa estreita. Sem lanterna, sem visão fora do cone.
  if(losBlocked(b.x,b.y,player.x,player.y)) return false;
  const cone=coneFor(b.weapon,false);
  return targetInCone(b.x,b.y,b.angle,player.x,player.y,cone,80);
}
function botUpdate(b,dt){
  if(b.dead) return;
  const D=DIFFS[diffIdx], w=WEAPONS[b.weapon];
  if(b.reloading>0){ b.reloading-=dt*1000; if(b.reloading<=0){ const need=w.mag-b.mag, take=Math.min(need, 999); b.mag+=take; } }
  if(b.stunT>0){ b.stunT-=dt*1000; if(Math.random()<dt*8) spawnParts(b.x+rand(-10,10),b.y-12,1,'#22d3ee',60,200); return; }
  if(b.isBoss){
    if(b.cloakT>0)b.cloakT-=dt*1000; if(b.shieldT>0)b.shieldT-=dt*1000;
    b.abilityCd-=dt*1000;
    const dp=dist(b,player);
    if(b.abilityT>0){ // investida do Bruto em andamento
      b.abilityT-=dt*1000; b.x+=b.chargeDx*560*dt; b.y+=b.chargeDy*560*dt; collide(b); b.stepPhase+=dt*16;
      if(player && !player.dead && dp<44 && player.rollT<=0 && player.shieldT<=0){ damageDirWorld=Math.atan2(b.y-player.y,b.x-player.x); damage(player,22,false); b.abilityT=0; }
      return;
    }
    if(b.abilityCd<=0 && !player.dead){
      const kind=b.bossDef.ability;
      if(kind==='charge' && dp<430 && dp>70){ const a=Math.atan2(player.y-b.y,player.x-b.x); b.chargeDx=Math.cos(a); b.chargeDy=Math.sin(a); b.angle=a; b.abilityT=620; b.abilityCd=3400; showBanner('⚠ '+b.bossDef.name+' vai investir!','Role para o lado!'); beep(180,.2,.15,'sawtooth'); return; }
      if(kind==='cloak'){ b.cloakT=3000; b.abilityCd=6500; const t=pickPatrolTarget(b); const f=freeNear(t.x,t.y,b.r); if(f){b.x=f.x;b.y=f.y;} feed('👻 Fantasma sumiu!'); }
      else if(kind==='shield'){ b.shieldT=2500; b.abilityCd=6000; feed('🛡️ Juggernaut levantou o escudo'); }
      else if(kind==='dash'){ const a=Math.atan2(player.y-b.y,player.x-b.x)+(Math.random()<.5?1.5:-1.5); b.x+=Math.cos(a)*130; b.y+=Math.sin(a)*130; collide(b); if(solidAt(b.x,b.y,b.r-2)){const f=freeNear(b.x,b.y,b.r); if(f){b.x=f.x;b.y=f.y;}} b.abilityCd=2100; spawnParts(b.x,b.y,8,'#2ee06f',150,260); }
      else if(kind==='grenade'){ for(let gi=0;gi<2;gi++) grenades.push({x:b.x,y:b.y,vx:(player.x-b.x)*1.15+rand(-70,70),vy:(player.y-b.y)*1.15+rand(-70,70),fuse:780,fromPlayer:false,r:7}); b.abilityCd=4200; feed('💣 Titã lançou granadas! Saia daí!'); beep(420,.1,.12); }
    }
  }
  const sees=botSeesPlayer(b);
  // Defesa de ponto: sem ver o jogador, o bot vai direto ao terminal e,
  // ao chegar perto, bate nele em vez de patrulhar sem rumo.
  if(gameMode==='campaign' && missionType==='defend' && defendPoint && missionPhase==='clear' && !sees && !b.isBoss){
    const dp2=Math.hypot(defendPoint.x-b.x,defendPoint.y-b.y);
    if(dp2<64){
      b.angle=Math.atan2(defendPoint.y-b.y,defendPoint.x-b.x);
      b.pointHitT=(b.pointHitT||0)+dt*1000;
      if(b.pointHitT>650){ b.pointHitT=0; damageDefendPoint(10); spawnParts(defendPoint.x+rand(-16,16),defendPoint.y+rand(-16,16),3,'#ffb020',120,220); }
      b.lastPX=b.x; b.lastPY=b.y; b.sampleT=0;
      return;
    }
    if(b.state==='patrol'||b.state==='alert'){ b.tx=defendPoint.x; b.ty=defendPoint.y; b.waitT=0; b.targetT=0; }
  }
  if(b.isBoss){ b.state='engage'; b.lastSeen={x:player.x,y:player.y}; b.alertT=99999; b.react=(b.react||0)+dt*1000; }
  else if(sees){
    if(b.state!=='engage') b.react=0; // reseta o tempo de reação a cada novo contato visual
    b.state='engage'; b.lastSeen={x:player.x,y:player.y}; b.alertT=3500; b.react=(b.react||0)+dt*1000;
  } else if(b.state==='engage'){
    b.alertT-=dt*1000;
    b.react=Math.max(0,(b.react||0)-dt*600); // decai gradualmente ao perder visão
    if(b.alertT<=0){ b.state='alert'; b.react=0; }
  } else {
    b.react=0;
  }

  let mx=0,my=0,desired=null;
  if(b.state==='engage' && b.lastSeen){
    const d=dist(b,player);
    desired=Math.atan2(player.y-b.y,player.x-b.x);
    b.strafeT-=dt*1000; if(b.strafeT<=0){ b.strafe*=-1; b.strafeT=rand(600,1400); }
    const ideal = b.weapon==='shotgun'?170 : b.weapon==='dmr'?430 : 280;
    let radial = d>ideal+50?1 : d<ideal-50?-0.8 : 0;
    mx=Math.cos(desired)*radial + Math.cos(desired+Math.PI/2)*b.strafe*.55;
    my=Math.sin(desired)*radial + Math.sin(desired+Math.PI/2)*b.strafe*.55;
    // atira — SÓ com o jogador dentro do cone da arma do bot (botSeesPlayer
    // já garante ângulo + alcance do cone; aqui é a trava final do disparo)
    if(sees && b.react>D.eReact*(hasModifier('fast')?0.55:1) && targetInCone(b.x,b.y,b.angle,player.x,player.y,coneFor(b.weapon,false),80) && !losBlocked(b.x,b.y,player.x,player.y)){
      if(b.burstWait>0){ b.burstWait-=dt*1000; }
      else { shoot(b,false); b.burst++; const maxBurst=w.auto?randi(3,6):1; if(b.burst>=maxBurst){ b.burst=0; b.burstWait=rand(380,800)/ (diffIdx===2?1.5:1); } }
    }
    if(b.mag===0) startReload(b);
  } else if(b.state==='alert' && b.lastSeen){
    desired=Math.atan2(b.lastSeen.y-b.y,b.lastSeen.x-b.x);
    const d=Math.hypot(b.lastSeen.x-b.x,b.lastSeen.y-b.y);
    if(d>40){ mx=Math.cos(desired); my=Math.sin(desired); }
    else { b.waitT-=dt*1000; desired+=dt*.9; if(b.waitT<=0){ b.state='patrol'; b.waitT=0; } }
    b.alertT-=dt*1000; if(b.alertT<=0) b.state='patrol';
  } else { // patrulha
    if(b.waitT>0){ b.waitT-=dt*1000; desired=b.angle+dt*.5; }
    else{
      if(solidAt(b.tx,b.ty,20) || b.targetT>7000){ const t=pickPatrolTarget(b); b.tx=t.x; b.ty=t.y; b.targetT=0; }
      const d=Math.hypot(b.tx-b.x,b.ty-b.y);
      if(d<30){ const t=pickPatrolTarget(b); b.tx=t.x; b.ty=t.y; b.targetT=0; b.waitT=rand(400,1800); }
      else { desired=Math.atan2(b.ty-b.y,b.tx-b.x); mx=Math.cos(desired)*.7; my=Math.sin(desired)*.7; b.targetT+=dt*1000; }
    }
  }
  if(desired!==null) b.angle+=clamp(angDiff(desired,b.angle),-dt*4.2,dt*4.2);
  if(b.avoidT>0) b.avoidT-=dt*1000;
  const ml=Math.hypot(mx,my);
  const wantsMove = ml>0.05 || b.avoidT>0;
  if(wantsMove){
    let vx=mx, vy=my;
    if(ml>0.05){ const l=Math.max(1,ml); vx=mx/l; vy=my/l; }
    else { vx=Math.cos(b.avoidAng); vy=Math.sin(b.avoidAng); }
    const st=steerAround(b,vx,vy); vx=st.x; vy=st.y;
    const vl=Math.hypot(vx,vy);
    if(vl>0.05){ b.x+=vx*b.speed*dt; b.y+=vy*b.speed*dt; collide(b); b.stepPhase+=dt*9; }
  }
  // detector de travamento: queria andar, mas em ~0,8s andou quase nada
  if(wantsMove){
    b.sampleT+=dt*1000;
    if(b.sampleT>=800){
      const moved=Math.hypot(b.x-b.lastPX,b.y-b.lastPY);
      if(moved<7){ b.stuckT++; unstuckBot(b); }
      else { b.stuckT=0; b.lastPX=b.x; b.lastPY=b.y; b.sampleT=0; }
    }
  } else { b.lastPX=b.x; b.lastPY=b.y; b.sampleT=0; }
}

/* ============ PLAYER ============ */
function inputVec(){
  let x=0,y=0;
  if(keys['w']||keys['arrowup']||keys['keyw'])y-=1; if(keys['s']||keys['arrowdown']||keys['keys'])y+=1;
  if(keys['a']||keys['arrowleft']||keys['keya'])x-=1; if(keys['d']||keys['arrowright']||keys['keyd'])x+=1;
  if(Math.abs(joy.L.x)>.12||Math.abs(joy.L.y)>.12){ x=joy.L.x; y=joy.L.y; }
  const l=Math.hypot(x,y); if(l>1){x/=l;y/=l;}
  return {x,y};
}
/* ============ DISPARO AUTOMÁTICO ============
   Igual ao Bullet Echo original: não há lanterna nem botão de tiro.
   O que existe é o CONE DE TIRO da arma equipada — ele é ao mesmo tempo
   o campo de visão e o campo de disparo, e muda com a arma: escopeta
   curta e larga, DMR estreita e comprida, e assim por diante. Quando um
   inimigo entra nesse cone (sem parede no meio), a arma dispara sozinha
   na cadência dela. Fora do cone, ninguém atira: nem você, nem os bots. */
function playerCone(){ const c=coneFor(player.weapon, player.aiming); const h=HEROES[selectedHero]; if(h){ c.range*=h.coneMult||1; c.half*=h.coneHalfMult||1; } if(hasModifier('dark')) c.range*=.78; return c; }
function viewRange(){ return playerCone().range; }
function viewHalf(){ return playerCone().half; }
function enemyInView(b){
  if(!b || b.dead) return false;
  if(b.isBoss && b.cloakT>0 && dist(player,b)>110) return false; // Fantasma camuflada não é travada de longe
  if(losBlocked(player.x,player.y,b.x,b.y)) return false;
  return targetInCone(player.x,player.y,player.angle,b.x,b.y,playerCone(),80);
}
function findAutoTarget(){
  let best=null, bestD=Infinity;
  for(const b of bots){ if(enemyInView(b)){ const d=dist(player,b); if(d<bestD){ bestD=d; best=b; } } }
  return best;
}
function playerUpdate(dt){
  if(player.dead) return;
  if(spawnProt>0) spawnProt-=dt;
  if(player.rollCd>0)player.rollCd-=dt*1000; if(player.abilityCd>0)player.abilityCd-=dt*1000;
  if(player.shieldT>0)player.shieldT-=dt*1000; if(player.adrenT>0)player.adrenT-=dt*1000;
  if(player.reloading>0){ player.reloading-=dt*1000; if(player.reloading<=0){ const w=getEffWeapon(player.weapon); const need=w.mag-player.mag; const take=player.reserve===Infinity?need:Math.min(need,player.reserve); player.mag+=take; if(player.reserve!==Infinity)player.reserve-=take; updateHUD(); } }
  player.aiming = !!keys['shift'] || (Math.hypot(joy.R.x,joy.R.y)>.25 && Math.hypot(joy.R.x,joy.R.y)<.75);
  const v=inputVec();
  if(player.rollT>0){
    player.rollT-=dt; player.x+=player.rollDirX*620*dt; player.y+=player.rollDirY*620*dt; collide(player); player.stepPhase+=dt*22;
    spawnParts(player.x,player.y,1,'#22d3ee',60,180);
  } else {
    const spd=player.speed*(player.aiming?.55:1)*(player.adrenT>0?1.45:1);
    player.x+=v.x*spd*dt; player.y+=v.y*spd*dt; collide(player);
  }
  if(Math.hypot(v.x,v.y)>0.1) player.stepPhase+=dt*10;
  // mira
  if(Math.hypot(joy.R.x,joy.R.y)>.2){ player.angle=Math.atan2(joy.R.y,joy.R.x); }
  else if(!isTouch){ player.angle=Math.atan2(mouse.y-(player.y-cam.y), mouse.x-(player.x-cam.x)); }
  // tiro AUTOMÁTICO: inimigo no campo de visão = arma atirando sozinha.
  // Vale para TODAS as armas (inclusive pistola, escopeta e DMR, que eram
  // semiautomáticas no clique): quem limita o ritmo é a cadência (rof)
  // de cada uma, checada dentro de shoot(). Clique do mouse e empurrar a
  // alavanca direita até o fim NÃO atiram mais — só apontam a mira/cone.
  player.autoTarget=player.rollT>0?null:findAutoTarget();
  if(player.autoTarget && player.autoTarget!==prevAutoTarget){ conePulseT=300; sfx.dry(); }
  prevAutoTarget=player.autoTarget;
  if(player.autoTarget){
    // Assistência de mira: com o alvo travado dentro do cone, o jogador
    // vira rápido na direção dele, para os disparos automáticos acertarem
    // o inimigo que entrou na visão (e não o ar ao lado dele).
    const toT=Math.atan2(player.autoTarget.y-player.y, player.autoTarget.x-player.x);
    player.angle+=clamp(angDiff(toT,player.angle),-dt*11,dt*11);
    shoot(player,true);
  }
  if(player.swapCd>0) player.swapCd-=dt*1000;
  // pickups
  for(let i=pickups.length-1;i>=0;i--){ const p=pickups[i];
    const pd=Math.hypot(p.x-player.x,p.y-player.y);
    if(p.needLeave && pd>=80 && p.lockT<=0) p.needLeave=false; // só libera depois de se afastar DE VERDADE: a arma largada nasce a 56px, então o limiar tem que ser MAIOR que 56 — com 48 ela já nascia liberada e andar pra frente trocava de volta pra arma antiga, perdendo a recém-pega
    if(p.lockT>0 || p.needLeave) continue; // arma recém-largada não é recolhida na hora
    if(p.kind.startsWith('weapon:') && player.swapCd>0) continue;
    if(pd<player.r+p.r+4){ applyPickup(p); swapPop(pickups,i); } }
  // resgate: encostar no refém liberta; ele passa a seguir o jogador
  if(hostage && !hostage.rescued && Math.hypot(hostage.x-player.x,hostage.y-player.y)<player.r+hostage.r+6){
    hostage.rescued=true; sfx.pickup(); score+=150;
    feed('🧑 Refém libertado! Leve-o até a extração');
    showBanner('🧑 Refém livre!','Ele vai te seguir — chegue à extração COM ele');
    gainXp(40); openExtraction(); updateHUD();
  }
  // coleta de itens de inteligência
  for(const ci of collectItems){
    if(ci.taken) continue;
    if(Math.hypot(ci.x-player.x,ci.y-player.y)<player.r+ci.r+4){
      ci.taken=true; collectGot++; sfx.pickup(); score+=60;
      floaters.push({x:ci.x,y:ci.y-18,txt:'📦 Item '+collectGot+'/'+collectTotal,ttl:950,color:'#ffd27a'});
      feed('📦 Item de inteligência '+collectGot+'/'+collectTotal);
      if(collectGot>=collectTotal){ gainXp(50); showBanner('📦 Todos os itens!','Coleta completa — vá para a extração'); openExtraction(); }
      refreshObjective(); updateHUD();
    }
  }
  // extração (no resgate, só vale com o refém por perto)
  if(extract && Math.hypot(extract.x-player.x,extract.y-player.y)<extract.r){
    if(gameMode==='campaign' && missionType==='rescue' && hostage && hostage.rescued && Math.hypot(hostage.x-player.x,hostage.y-player.y)>120){
      if(!player._hostageWarnT || performance.now()-player._hostageWarnT>1800){ player._hostageWarnT=performance.now(); floaters.push({x:player.x,y:player.y-30,txt:'Traga o refém até aqui!',ttl:1000,color:'#ffb020'}); feed('🧑 O refém precisa estar com você na extração!'); }
    } else missionComplete();
  }
  // câmera
  cam.x=clamp(player.x-W/2,0,Math.max(0,WORLD.w-W)); cam.y=clamp(player.y-H/2,0,Math.max(0,WORLD.h-H));
  if(WORLD.w<W) cam.x=(WORLD.w-W)/2; if(WORLD.h<H) cam.y=(WORLD.h-H)/2;
  cam.shake*=Math.pow(.001,dt); if(cam.shake<.05)cam.shake=0;
}
function applyPickup(p){
  sfx.pickup();
  if(p.kind==='medkit'){ if(player.hp>=player.maxhp) { floaters.push({x:p.x,y:p.y-18,txt:'VIDA CHEIA',ttl:900,color:'#8b9bb0'}); return; } player.hp=Math.min(player.maxhp,player.hp+40); feed('✚ Kit médico +40'); }
  else if(p.kind==='armor'){ if(hasModifier('novest')){ score+=50; floaters.push({x:p.x,y:p.y-18,txt:'🚫 SEM COLETE · +50',ttl:900,color:'#ffd27a'}); feed('🚫 Modificador Sem Colete: kit virou +50 pontos'); } else { player.armor=Math.min(100,player.armor+50); feed('🛡 Colete +50'); } }
  else if(p.kind==='ammo'){ if(player.reserve!==Infinity) player.reserve+=Math.round(getEffWeapon(player.weapon).mag*1.5); else player.mag=getEffWeapon(player.weapon).mag; feed('🎒 Munição recarregada'); }
  else if(p.kind.startsWith('weapon:')){
    const wk=p.weapon;
    if(wk!==player.weapon){
      const old=player.weapon, oldRarity=player.rarity||'comum';
      pickups.push(makeDroppedWeapon(old, player.x, player.y, player.angle, oldRarity));
      player.weapon=wk; player.rarity=p.rarity||'comum'; const s=newWeaponState(wk); player.mag=s.mag; player.reserve=s.reserve; player.reloading=0; player.swapCd=700;
      const rr=RARITIES[player.rarity]||RARITIES.comum;
      feed('🔫 '+WEAPONS[wk].name+(player.rarity!=='comum'?' ★ '+rr.name:'')+' — '+WEAPONS[wk].coneDesc.toLowerCase());
    }
    else {
      // Mesmo TIPO de arma: se a do chão tem raridade MAIOR, você fica
      // com a melhor. Antes este ramo tratava qualquer arma igual como
      // munição e DESCARTAVA a do chão — pegar uma Lendária do mesmo
      // tipo da sua Rara (ex.: o fuzil do boss) fazia a Lendária sumir
      // e você continuava com a Rara.
      const tier={comum:0,rara:1,lendaria:2};
      const groundRarity=p.rarity||'comum', curRarity=player.rarity||'comum';
      if((tier[groundRarity]||0)>(tier[curRarity]||0)){
        player.rarity=groundRarity; const s=newWeaponState(wk); player.mag=s.mag; player.reloading=0; player.swapCd=700;
        const rr=RARITIES[groundRarity]||RARITIES.comum;
        feed('🔫 '+WEAPONS[wk].name+' ★ '+rr.name+' — raridade melhorada!');
      } else { player.reserve = player.reserve===Infinity?Infinity:player.reserve+WEAPONS[wk].mag; feed('🎒 Munição de '+WEAPONS[wk].name); }
    }
    if((player.rarity||'comum')==='lendaria') unlockAchievement('lendario');
  }
  score+=10; updateHUD();
}

/* ============ LOOP ============ */
function update(dt){
  if(missionStats) missionStats.time+=dt; // tempo da missão (pausa não conta: update só roda em play)
  if(conePulseT>0) conePulseT-=dt*1000;
  for(let i=radiusFx.length-1;i>=0;i--){ radiusFx[i].ttl-=dt*1000; if(radiusFx[i].ttl<=0) swapPop(radiusFx,i); }
  tutorialUpdate(dt);
  playerUpdate(dt);
  for(const b of bots) botUpdate(b,dt);
  // === Passos audíveis + indicador de proximidade ===
  // Bot andando perto faz som mesmo FORA do cone; o indicador mostra
  // a direção geral. Bot parado ou morto não faz barulho.
  if(player && !player.dead){
    let nearest=null, nearestD=Infinity, nearestDx=0;
    for(const b of bots){
      if(b.dead) continue;
      const d=Math.hypot(b.x-player.x,b.y-player.y);
      // passo = a fase do andar cruzou um pico (ele realmente se moveu)
      const sp=Math.sin(b.stepPhase||0);
      if(b._prevStepSin===undefined) b._prevStepSin=sp;
      const stepped = (b._prevStepSin<=0 && sp>0) || (b._prevStepSin>=0 && sp<0);
      b._prevStepSin=sp;
      if(stepped && d<390){
        const vol=clamp(1-d/390,0,1); const pan=clamp((b.x-player.x)/300,-1,1);
        playFootstep(.04+vol*.30, pan);
        if(d<340) footstepRipples.push({x:b.x,y:b.y,r:8,ttl:520,max:520});
      }
      if(d<nearestD){ nearestD=d; nearest=b; nearestDx=b.x-player.x; }
    }
    const hi=document.getElementById('hearIndicator'), ht=document.getElementById('hearTxt');
    if(hi && ht){
      const inView = nearest ? enemyInView(nearest) : false;
      if(nearest && nearestD<300 && !inView && state==='play'){
        const dir = Math.abs(nearestDx)<40 ? 'bem perto de você' : (nearestDx<0?'à sua esquerda':'à sua direita');
        const prox = nearestD<110?'MUITO perto':nearestD<200?'perto':'se aproximando';
        ht.textContent='Passos '+prox+' — '+dir;
        hi.classList.add('on');
      } else hi.classList.remove('on');
    }
    // === Caixas de loot: encostar abre ===
    for(const c of lootCrates){
      if(c.opened) continue; c.bob+=dt*3;
      if(Math.hypot(c.x-player.x,c.y-player.y)<player.r+c.r+6) openLootCrate(c);
    }
  }
  for(let i=footstepRipples.length-1;i>=0;i--){ const r=footstepRipples[i]; r.ttl-=dt*1000; r.r+=dt*46; if(r.ttl<=0) swapPop(footstepRipples,i); }
  // Modificador Sem Colete: colete fica zerado a missão/onda inteira
  if(hasModifier('novest') && player && player.armor>0) player.armor=0;
  // Sobrevivência: contagem entre ondas
  if(gameMode==='survival' && survivalBetweenT>0){
    survivalBetweenT-=dt;
    if(survivalBetweenT<=0 && state==='play' && player && !player.dead) spawnSurvivalWave();
  }
  // Defesa de ponto: cronômetro da defesa
  if(gameMode==='campaign' && missionType==='defend' && defendPoint && missionPhase==='clear' && state==='play'){
    defendTimer-=dt;
    if(defendTimer<=0){ defendTimer=0; defendSuccess(); }
  }
  // Refém livre: segue o jogador de perto (e para se estiver colado)
  if(hostage && hostage.rescued && player && !player.dead){
    const hd=Math.hypot(player.x-hostage.x,player.y-hostage.y);
    if(hd>44){
      const ha=Math.atan2(player.y-hostage.y,player.x-hostage.x);
      hostage.x+=Math.cos(ha)*182*dt; hostage.y+=Math.sin(ha)*182*dt;
      hostage.angle=ha; hostage.stepPhase+=dt*11; collide(hostage);
    }
  }
  for(const ci of collectItems) ci.bob+=dt*3;
  // balas
  for(let i=bullets.length-1;i>=0;i--){ const bl=bullets[i];
    const prevX=bl.x, prevY=bl.y;
    bl.x+=bl.vx*dt; bl.y+=bl.vy*dt; bl.life-=dt*1000;
    let dead=bl.life<=0;
    if(!dead){
      // Colisão com parede: projéteis rápidos (DMR/boss) testam o
      // SEGMENTO posição anterior -> atual contra as paredes (via grid
      // espacial em losBlocked) — numa queda de frame eles andam dezenas
      // de px por passo e o teste só do ponto final atravessava parede
      // fina (tunneling). Os demais mantêm o teste de ponto de sempre.
      dead = bl.fast ? losBlocked(prevX,prevY,bl.x,bl.y) : !!solidAt(bl.x,bl.y,2);
    }
    if(!dead){
      if(bl.from==='p'){ for(const b of bots){ if(!b.dead && Math.hypot(b.x-bl.x,b.y-bl.y)<b.r+3){ if(missionStats) missionStats.hits++; damage(b,bl.dmg,true,bl.wk); dead=true; break; } } }
      else if(!player.dead && Math.hypot(player.x-bl.x,player.y-bl.y)<player.r+3){ damageDirWorld=Math.atan2(-bl.vy,-bl.vx); damage(player,bl.dmg,false); dead=true; }
    }
    if(dead){ if(bl.expl) explodeAt(bl.x,bl.y,bl.expl.r,bl.expl.dmg,bl.from==='p',bl.wk); else spawnParts(bl.x,bl.y,2,'#ffd27a',90,140); swapPop(bullets,i); releaseBullet(bl); }
  }
  for(let i=parts.length-1;i>=0;i--){ const p=parts[i]; p.x+=p.vx*dt; p.y+=p.vy*dt; p.vx*=.92; p.vy*=.92; p.ttl-=dt*1000; if(p.ttl<=0){ swapPop(parts,i); releasePart(p); } }
  for(let i=flashes.length-1;i>=0;i--){ flashes[i].ttl-=dt*1000; if(flashes[i].ttl<=0) swapPop(flashes,i); }
  for(let i=floaters.length-1;i>=0;i--){ floaters[i].ttl-=dt*1000; floaters[i].y-=22*dt; if(floaters[i].ttl<=0) swapPop(floaters,i); }
  for(const p of pickups){ p.bob+=dt*3; if(p.lockT>0) p.lockT-=dt*1000; }
  for(let i=grenades.length-1;i>=0;i--){ const g=grenades[i]; g.x+=g.vx*dt; g.y+=g.vy*dt; g.vx*=.96; g.vy*=.96; g.fuse-=dt*1000; if(solidAt(g.x,g.y,4)){ g.vx*=-.4; g.vy*=-.4; }
    if(g.fuse<=0){ explodeAt(g.x,g.y,105,g.fromPlayer?95:38,g.fromPlayer,g.fromPlayer?'granada':null); swapPop(grenades,i); } }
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
  worldCache=document.createElement('canvas'); worldCache.width=WORLD.w; worldCache.height=WORLD.h;
  const g=worldCacheCtx=worldCache.getContext('2d');
  // chão — por tema de mapa: cor base, placas e detalhes próprios
  g.fillStyle=th.floor; g.fillRect(0,0,WORLD.w,WORLD.h);
  for(let tx=0; tx<WORLD.w; tx+=80) for(let ty=0; ty<WORLD.h; ty+=80){
    if(((tx/80)+(ty/80))%2===0){ g.fillStyle=th.floorAlt; g.fillRect(tx,ty,80,80); }
  }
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
  for(const c of lootCrates){ const bobY=c.opened?0:Math.sin(c.bob)*2.5;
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
  // extração
  if(extract){ const pulse=1+Math.sin(performance.now()/300)*.06;
    ctx.strokeStyle='#2ee06f'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(extract.x,extract.y,extract.r*pulse,0,TAU); ctx.stroke();
    ctx.fillStyle='rgba(46,224,111,.12)'; ctx.beginPath(); ctx.arc(extract.x,extract.y,extract.r*pulse,0,TAU); ctx.fill();
    ctx.fillStyle='#2ee06f'; ctx.font='700 26px Inter'; ctx.textAlign='center'; ctx.fillText('⬆',extract.x,extract.y+9);
    ctx.font='700 12px "Chakra Petch"'; ctx.fillText('EXTRAÇÃO',extract.x,extract.y+extract.r+18); }
  // pickups
  for(const p of pickups){ const bobY=Math.sin(p.bob)*3;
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
      if(p.rarity&&p.rarity!=='comum'){ ctx.font='700 8px "Chakra Petch"'; ctx.fillText('★ '+RARITIES[p.rarity].name.toUpperCase(),0,-20); } }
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
  for(const ci of collectItems){ if(ci.taken) continue; const bobY=Math.sin(ci.bob)*3;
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
  // corpos
  for(const b of bots) if(b.dead) drawAgent(b,true);
  for(const b of bots) if(!b.dead) drawAgent(b,false);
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
  for(const g of grenades){ const blink=g.fuse<260?(Math.sin(performance.now()/40)>0?'#ff3b4e':'#ffb020'):'#ffb020'; ctx.fillStyle='#1f2937'; ctx.beginPath(); ctx.arc(g.x,g.y,7,0,TAU); ctx.fill(); ctx.fillStyle=blink; ctx.beginPath(); ctx.arc(g.x,g.y,3,0,TAU); ctx.fill(); ctx.strokeStyle='rgba(255,59,78,.5)'; ctx.beginPath(); ctx.arc(g.x,g.y,16+Math.sin(performance.now()/90)*3,0,TAU); ctx.stroke(); }
  // balas
  ctx.fillStyle='#ffe9a8';
  for(const bl of bullets){ ctx.beginPath(); ctx.arc(bl.x,bl.y,1.7,0,TAU); ctx.fill(); ctx.strokeStyle='rgba(255,200,60,.35)'; ctx.lineWidth=1; ctx.beginPath(); ctx.moveTo(bl.x,bl.y); ctx.lineTo(bl.x-bl.vx*.016,bl.y-bl.vy*.016); ctx.stroke(); }
  // raios de habilidade/explosão marcados no chão: anel claro que esvazia
  for(const rf of radiusFx){ const a=clamp(rf.ttl/rf.max,0,1); ctx.strokeStyle='rgba(255,209,102,'+(0.25+a*0.55)+')'; ctx.lineWidth=2; ctx.setLineDash([10,7]); ctx.beginPath(); ctx.arc(rf.x,rf.y,rf.r,0,TAU); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle='rgba(255,176,32,'+(a*0.05)+')'; ctx.beginPath(); ctx.arc(rf.x,rf.y,rf.r,0,TAU); ctx.fill(); }
  // partículas
  for(const p of parts){ ctx.globalAlpha=clamp(p.ttl/p.max,0,1); ctx.fillStyle=p.color; ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size); }
  ctx.globalAlpha=1;
  for(const f of floaters){ ctx.globalAlpha=clamp(f.ttl/900,0,1); ctx.fillStyle=f.color; ctx.font='700 13px Inter'; ctx.textAlign='center'; ctx.fillText(f.txt,f.x,f.y); }
  ctx.globalAlpha=1;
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
  if(!dead){ ctx.strokeStyle=settings.colorblind?'rgba(251,191,36,1)':'rgba(255,160,170,1)'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(0,0,vr,0,TAU); ctx.stroke(); }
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
  ctx.restore();
  if(!dead){ // mini barra de vida quando ferido
    if(b.hp<b.maxhp){ ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(b.x-16,b.y-26,32,4); ctx.fillStyle=settings.colorblind?'#fbbf24':'#ff3b4e'; ctx.fillRect(b.x-16,b.y-26,32*clamp(b.hp/b.maxhp,0,1),4); }
    // marcador de FORMA por tipo, acima do bot: quadrado=tanque,
    // triângulo=atirador, divisas=rush, losango=padrão (não depende de cor)
    ctx.save(); ctx.translate(b.x,b.y-40); ctx.strokeStyle=settings.colorblind?'#fbbf24':'#ff8a96'; ctx.lineWidth=2.6; ctx.beginPath();
    if(bkind==='tank'){ ctx.rect(-7,-7,14,14); }
    else if(bkind==='sniper'){ ctx.moveTo(0,-8); ctx.lineTo(8,7); ctx.lineTo(-8,7); ctx.closePath(); }
    else if(bkind==='rush'){ ctx.moveTo(-8,-5); ctx.lineTo(0,1); ctx.lineTo(8,-5); ctx.moveTo(-8,2); ctx.lineTo(0,8); ctx.lineTo(8,2); }
    else { ctx.moveTo(0,-8); ctx.lineTo(7,0); ctx.lineTo(0,8); ctx.lineTo(-7,0); ctx.closePath(); }
    ctx.stroke(); ctx.restore();
    if(b.state==='engage'){ ctx.fillStyle=settings.colorblind?'#fbbf24':'#ff3b4e'; ctx.font='900 15px Inter'; ctx.textAlign='center'; ctx.fillText('!',b.x,b.y-52); }
    else if(b.state==='alert'){ ctx.fillStyle='#ffb020'; ctx.font='900 15px Inter'; ctx.textAlign='center'; ctx.fillText('?',b.x,b.y-52); }
  }
}
function drawPlayer(){
  const p=player, hpal=effectiveHeroPalette(p.hero||selectedHero); ctx.save(); ctx.translate(p.x,p.y);
  ctx.fillStyle='rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(3,5,p.r+3,p.r-1,0,0,TAU); ctx.fill();
  if(p.shieldT>0){ ctx.strokeStyle='rgba(34,211,238,.95)'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(0,0,p.r+10,0,TAU); ctx.stroke(); ctx.fillStyle='rgba(34,211,238,.13)'; ctx.beginPath(); ctx.arc(0,0,p.r+10,0,TAU); ctx.fill(); }
  if(p.adrenT>0){ ctx.strokeStyle='rgba(46,224,111,.7)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,p.r+6+Math.sin(performance.now()/90)*2,0,TAU); ctx.stroke(); }
  if(p.rollT>0){ ctx.rotate(p.rollT*18); ctx.globalAlpha=.92; }
  if(spawnProt>0){ ctx.strokeStyle='rgba(34,211,238,.7)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,p.r+7+Math.sin(performance.now()/120)*2,0,TAU); ctx.stroke(); }
  ctx.rotate(p.angle);
  const step=Math.sin(p.stepPhase||0)*3.2;
  // botas
  ctx.fillStyle='#0d1512'; ctx.beginPath(); ctx.ellipse(-3,-7.5+step*.4,4.6,3.2,0,0,TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(-3,7.5-step*.4,4.6,3.2,0,0,TAU); ctx.fill();
  // mochila com antena — cores da paleta efetiva do herói em campo
  ctx.fillStyle=hpal.pack; roundRect(-16,-8,8,16,3); ctx.fill();
  ctx.strokeStyle=hpal.visor; ctx.lineWidth=1.4; ctx.beginPath(); ctx.moveTo(-14,-6); ctx.lineTo(-19,-11); ctx.stroke();
  // porte do herói, igual ao da miniatura: Muralha maior, Flecha mais enxuto
  const vr=p.r*((hpal.r||34)/34), vsc=vr/p.r, shOff=10.5*vsc, shR=6.6*vsc;
  // ombros
  ctx.fillStyle=hpal.torso; ctx.beginPath(); ctx.arc(0,-shOff,shR,0,TAU); ctx.fill(); ctx.beginPath(); ctx.arc(0,shOff,shR,0,TAU); ctx.fill();
  // torso: colete com placas e faixa, nas cores do herói (e da skin equipada)
  ctx.beginPath(); ctx.arc(0,0,vr,0,TAU); ctx.fill();
  ctx.fillStyle=hpal.inner; ctx.beginPath(); ctx.arc(-1,0,Math.max(4,vr-4.5),0,TAU); ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,.16)'; ctx.lineWidth=1.2; ctx.beginPath(); ctx.arc(-1,0,Math.max(2,vr-8.5),0,TAU); ctx.stroke();
  ctx.fillStyle=hpal.stripe; ctx.fillRect(2,-9*vsc,3.6,5.4);
  if(p.armor>0){ ctx.strokeStyle='rgba(34,211,238,.75)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,0,vr-1.5,-.7,.7); ctx.stroke(); } // brilho do colete extra
  // braços
  ctx.strokeStyle=hpal.torso; ctx.lineWidth=5; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(4,-9); ctx.lineTo(13,-3.4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4,9); ctx.lineTo(16,3); ctx.stroke();
  // arma atual (miniatura real, com a skin de arma equipada)
  ctx.save(); ctx.translate(11,0); paintWeapon(ctx,p.weapon,.55,weaponSkinPalette()); ctx.restore();
  // mãos + cabeça: capacete e visor nas cores do herói — bem diferente dos bots
  ctx.fillStyle='#f2c09a'; ctx.beginPath(); ctx.arc(13,-3.2,3.1,0,TAU); ctx.fill(); ctx.beginPath(); ctx.arc(16,2.8,3.1,0,TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(3,0,7.6,0,TAU); ctx.fill();
  ctx.fillStyle=hpal.helm; ctx.beginPath(); ctx.arc(2.4,0,7,Math.PI*.55,Math.PI*1.95); ctx.lineTo(2.4,0); ctx.closePath(); ctx.fill();
  ctx.fillStyle=hpal.visor; ctx.beginPath(); ctx.arc(6.8,0,3.2,0,TAU); ctx.fill();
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
    const bc=coneFor(b.weapon,false);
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
  // Rua à Noite: postes acesos criam bolsões de luz fixos no mapa
  if(currentMapId==='rua'){ for(let lx=420; lx<WORLD.w; lx+=760) for(let ly=300; ly<WORLD.h; ly+=620){ cut(lx+ox,ly+oy,120,-Math.PI,Math.PI,.5); } }
  // Laboratório: luz fria fraca no corredor central
  if(currentMapId==='lab'){ cut(WORLD.w/2+ox,WORLD.h/2+oy,170,-Math.PI,Math.PI,.28); }
  dctx.globalCompositeOperation='source-over';
  ctx.drawImage(dark,0,0,W,H);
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
}

/* ============ HUD / FLUXO ============ */
const $=id=>document.getElementById(id);

/* Recarga visual DENTRO dos botões ROLAR / HAB.: a .cd-fill sobe de
   baixo para cima conforme a recarga avança; enquanto enche o botão
   fica esmaecido (.is-charging) e, ao completar, volta à cor viva
   com brilho (.is-ready). Chamado todo frame no loop p/ animação suave. */
function syncCooldownButtons(){
  const ab=ABILITIES[selectedAbility];
  const ba=$('btnAbility'), af=$('abilityFill'), al=$('abilityLabel');
  if(ba&&ab){
    const cd=player?player.abilityCd:0, ready=cd<=0;
    const prog=ready?1:clamp(1-cd/ab.cd,0,1);
    // dirty checking: style/classe/atributo só mudam quando o valor muda
    if(af){ const hs=(prog*100).toFixed(1)+'%'; if(af._lh!==hs){ af._lh=hs; af.style.height=hs; } }
    if(al){ const html=ab.icon+'<br>'+(ready?'HAB.':Math.ceil(cd/1000)+'s'); if(al.innerHTML!==html) al.innerHTML=html; }
    if(ba._rdy!==ready){ ba._rdy=ready; ba.classList.toggle('is-ready',ready); ba.classList.toggle('is-charging',!ready); }
    const aria='Habilidade especial: '+ab.name+(ready?' — pronta':' — recarregando '+(cd/1000).toFixed(1)+' segundos');
    if(ba._aria!==aria){ ba._aria=aria; ba.setAttribute('aria-label',aria); }
  }
  const br=$('btnRoll'), rf=$('rollFill'), rl=$('rollLabel');
  if(br){
    const cd=player?player.rollCd:0, rolling=!!(player&&player.rollT>0), ready=cd<=0;
    const prog=ready?1:clamp(1-cd/rollCdTotal(),0,1);
    if(rf){ const hs=(prog*100).toFixed(1)+'%'; if(rf._lh!==hs){ rf._lh=hs; rf.style.height=hs; } }
    if(rl){ const html='⟲<br>'+(rolling?'ROLANDO':ready?'ROLAR':(cd/1000).toFixed(1)+'s'); if(rl.innerHTML!==html) rl.innerHTML=html; }
    if(br._rdy!==ready){ br._rdy=ready; br.classList.toggle('is-ready',ready); br.classList.toggle('is-charging',!ready); }
  }
}
const HP_RING_C=446.1, AR_RING_C=383.3; // circunferências dos anéis do joystick (r=71 e r=61)
/* Dirty checking COMPLETO do HUD: updateHUD roda em intervalo de 200ms
   e em eventos de combate; cada escrita no DOM (textContent, style,
   classList, redraw da miniatura) só acontece quando o valor difere do
   último renderizado, guardado em _hudC. Sem isso, cada chamada forçava
   recálculo de estilo/layout à toa, várias vezes por segundo. */
const _hudC={};
function _hudText(id,v){ const el=$(id); if(el && _hudC['t:'+id]!==v){ _hudC['t:'+id]=v; el.textContent=v; } }
function _hudStyle(el,prop,v){ if(el && (!el._hc || el._hc[prop]!==v)){ (el._hc=el._hc||{})[prop]=v; el.style[prop]=v; } }
function _hudClass(el,cls,on){ if(el){ const k='c:'+cls; if(!el._hc || el._hc[k]!==on){ (el._hc=el._hc||{})[k]=on; el.classList.toggle(cls,!!on); } } }
function updateHUD(){
  if(!player)return;
  // Vida e colete: anéis em volta do joystick esquerdo + números
  const hpNow=Math.max(0,Math.ceil(player.hp)), arNow=Math.round(player.armor);
  const hpFrac=clamp(player.hp/player.maxhp,0,1), arFrac=clamp(player.armor/100,0,1);
  const hpRing=$('hpRing'), arRing=$('arRing');
  const hpStroke = settings.colorblind ? (player.hp<30 ? '#f59e0b' : '#38bdf8') : (player.hp<30 ? '#ff3b4e' : '#2ee06f');
  _hudStyle(hpRing,'strokeDashoffset',(HP_RING_C*(1-hpFrac)).toFixed(1));
  _hudStyle(hpRing,'stroke',hpStroke);
  _hudStyle(arRing,'strokeDashoffset',(AR_RING_C*(1-arFrac)).toFixed(1));
  if(settings.colorblind) _hudStyle(arRing,'stroke','#e879f9');
  _hudText('hpTxt',hpNow); _hudText('arTxt',arNow);
  _hudText('hpTxtPc',hpNow); _hudText('arTxtPc',arNow);
  _hudClass($('hpTxtPc'),'low',player.hp<30);
  _hudClass($('hpPill'),'low',player.hp<30);
  // Números dos anéis: só surgem quando vida/colete mudam (e somem ~1,6s depois)
  const vrEl=$('vitalsRing');
  if(lastVitalsHp===null || hpNow!==lastVitalsHp || arNow!==lastVitalsAr){
    lastVitalsHp=hpNow; lastVitalsAr=arNow; vitalsShownUntil=performance.now()+1600;
    if(vrEl && !vrEl.classList.contains('show-nums')) vrEl.classList.add('show-nums');
  } else if(performance.now()>vitalsShownUntil){
    if(vrEl && vrEl.classList.contains('show-nums')) vrEl.classList.remove('show-nums');
  }
  const bossAlive=bossRef && !bossRef.dead;
  if(bossAlive){
    _hudStyle($('bossBar'),'width',clamp(bossRef.hp/bossRef.maxhp*100,0,100).toFixed(1)+'%');
    _hudText('bossHpTxt',Math.max(0,Math.ceil(bossRef.hp))+' HP');
  }
  refreshObjective();
  syncCooldownButtons();
  // Topo: só a miniatura da arma + contagem de balas (+ nome e raridade da arma).
  // A miniatura só é redesenhada quando arma/skin/raridade mudam de verdade.
  const rar=RARITIES[player.rarity||'comum']||RARITIES.comum;
  const thumbKey=player.weapon+'|'+(player.rarity||'comum')+'|'+selectedWeaponSkin;
  if(_hudC.thumb!==thumbKey){ _hudC.thumb=thumbKey; drawWeaponThumb($('wThumb'),player.weapon); }
  const rt=$('rarityTxt'); if(rt){ _hudText('rarityTxt',WEAPONS[player.weapon].name+' · '+rar.name); _hudStyle(rt,'color',rar.color); }
  const wt=$('wThumb'); if(wt) _hudStyle(wt,'borderColor',rar.color);
  _hudText('magTxt',player.mag);
  _hudText('resTxt',player.reserve===Infinity?'∞':player.reserve);
  _hudClass($('ammoBox'),'low', player.mag<=Math.ceil(getEffWeapon(player.weapon).mag*.25));
  _hudStyle($('reloadHint'),'display',player.reloading>0?'block':'none');
}
setInterval(()=>{ if(state==='play') updateHUD(); },200);

function loop(t){
  requestAnimationFrame(loop);
  const dt=Math.min(.033,(t-lastT)/1000||0); lastT=t;
  if(state==='play'){ update(dt); syncCooldownButtons(); draw(); }
}
requestAnimationFrame(loop);
