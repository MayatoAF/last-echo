import { startLoop } from './engine/loop.js';
import { newUiTimer, cancelUiTimer, onUiTimersReset } from './engine/ui-timers.js';
import { game } from './store.js';
import { stepHearingRadius, operadorCdAfterKill, flechaRollFinishesReload, muralhaRegenTick,
  linceMarkTick, camoDurationFor, turretDurationFor, turretDmgFor, TURRET_RANGE, TURRET_ROF,
  recordHeroStat } from './systems/hero-rules.js';
import { missionComposition, missionHpMult, waveComposition, waveHpMult,
  reinforceComposition, DAILY_COMPOSITION_MISSION } from './entities/archetypes.js';
import { mulberry32 } from './engine/rng.js';
import { spawnSpriteFx, stepSpriteFx } from './render/fx-sprites.js';
import { requestHitStop, squash, motionScale, HITSTOP_KILL_MS, HITSTOP_BOSS_MS, SQUASH_HIT_AMP, SQUASH_ROLL_AMP } from './engine/juice.js';
import { zoneSplit, survivalZonesUnlocked, ELITE_HP_MULT, revealAround } from './systems/zones.js';
import { haptic } from './engine/haptics.js';
import { moraleAfterAllyDeath, moraleAfterDamage, isWavering } from './entities/morale.js';
import { traitOf } from './entities/evolved-traits.js';
/* Last Echo — JOGO (módulo): estado da partida, jogador, spawn de missão,
   sobrevivência, combate, fluxo de objetivos e HUD. O loop principal vive
   em engine/loop.js, a IA em entities/bot-ai.js, a renderização em
   render/renderer.js e o input em input/controls.js — este módulo importa
   o loop e publica suas funções em globalThis para os demais módulos. */
/* ============ ESTADO ============ */
/* Estado compartilhado da partida: vive no objeto exportado `game`
   (store.js), inicializado aqui, o módulo dono — os demais módulos
   leem/escrevem game.X, sem mudar nenhuma regra. */
game.WORLD={w:2600,h:1900};
game.state='menu'; // menu | play | pause | over
game.walls=[]; game.crates=[]; game.decals=[];
game.player=null; game.bots=[]; game.bullets=[]; game.parts=[]; game.pickups=[]; game.flashes=[]; game.floaters=[]; game.tracers=[]; game.spriteFx=[]; // efeitos pixel animados (fx-sprites.js) // rastros de tiro: linha curta e rápida atrás da bala, ~70ms
game.cam={x:0,y:0,shake:0};
game.mission=1; game.totalKills=0; game.score=0; game.extract=null; game.missionDone=false;
game.spawnProt=0;
game.turret=null; // Torreta Sentinela do Engenheiro (uma por vez; ver updateTurret)
game._playT=0; // relógio de jogo em segundos (só avança em play; pausa não conta)
game._runHero=null; game._runEnded=true; game._heroStatsPersistT=0; // estatísticas por herói da partida atual
game.conePulseT=0; game.prevAutoTarget=null; game.damageDirWorld=null; game.radiusFx=[];
game.bossPools=[]; // poças de veneno da Víbora variante (Frente 3)
/* Rastro cinético da Flecha: 6 slots pré-alocados (sem alocação por
   frame), reutilizados em anel. Cada slot: posição/ângulo do jogador
   no instante da gravação + ttl. Gravado em playerUpdate() durante
   Adrenalina ou rolamento; desenhado em drawAfterimages() (renderer). */
game.afterimages=[];
for(let i=0;i<6;i++) game.afterimages.push({x:0,y:0,angle:0,ttl:0,max:300});
game._aiNext=0;
game.mapBannerUntil=0; // banner do mapa: só nos primeiros segundos da missão
/* ============ REPLAY TÁTICO (resumo pós-missão) ============
   Durante a missão, a rota do jogador é amostrada (~1 ponto por
   segundo) e cada abate / morte do boss é registrado com a posição.
   Na tela de Missão Cumprida, telas.js desenha tudo num mini-mapa
   estático (paredes simplificadas + rota + marcadores). Resetado a
   cada spawnMission; a extração é anotada em missionComplete(). */
game.missionReplay=null; // {route:[],kills:[],bossDeath,extract,t,world:{w,h},walls:[]}
/* Referências DOM cacheadas uma vez (módulos ES são diferidos: o DOM já
   existe quando este módulo avalia) — refreshObjective não faz mais
   getElementById a cada chamada. */
const elObjective=document.getElementById('objective');
const elMapBanner=document.getElementById('mapBanner');
game.vitalsShownUntil=0; game.lastVitalsHp=null; game.lastVitalsAr=null;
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
game.carriedLoadout=null; // {weapon, rarity, attachment} | null = pistola inicial
function snapshotCarriedLoadout(){
  if(!game.player) return null;
  return {weapon:game.player.weapon, rarity:game.player.rarity||'comum', attachment:game.player.attachment||'none'};
}
function decodeCarriedLoadout(raw){
  if(!raw||typeof raw!=='object'||!WEAPONS[raw.weapon]) return null;
  return {weapon:raw.weapon, rarity:RARITIES[raw.rarity]?raw.rarity:'comum', attachment:ATTACHMENTS[raw.attachment]?raw.attachment:'none'};
}

function makePlayer(){
  const lo=(game.carriedLoadout&&WEAPONS[game.carriedLoadout.weapon])?game.carriedLoadout:null;
  const startWeapon=lo?lo.weapon:'pistol';
  const startRarity=lo?(RARITIES[lo.rarity]?lo.rarity:'comum'):'comum';
  const startAtt=lo?(ATTACHMENTS[lo.attachment]?lo.attachment:'none'):'none';
  // Pente cheio calculado COM raridade + acessório carregados: getEffWeapon
  // lê os dois de `player`, que ainda é null neste momento da criação.
  const baseW=WEAPONS[startWeapon], rarObj=RARITIES[startRarity]||RARITIES.comum;
  const fullMag=Math.round(baseW.mag*rarObj.mag*(1+0.30*(game.upgrades.mag||0))*(startAtt==='extmag'?1.35:1));
  const hero=HEROES[game.selectedHero]||HEROES.operador;
  const maxhp=100+(hero.hp||0)+Math.max(0,game.playerLevel-1)*4; // passiva do herói + bônus de nível
  return {x:game.WORLD.w/2,y:game.WORLD.h-260,r:15,hp:maxhp,maxhp:maxhp,armor:hero.armor||0,angle:-Math.PI/2,
    weapon:startWeapon, mag:fullMag, reserve:baseW.reserve, reloading:0, lastShot:0,
    aiming:false, aimBlend:0, speed:Math.round(235*(hero.speedMult||1)), dead:false, stepT:0, stepPhase:0, swapCd:0, autoTarget:null,
    decoysLeft:2,rollT:0,rollCd:0,rollDirX:0,rollDirY:-1,abilityCd:0,shieldT:0,adrenT:0,camoT:0,_lastDmgT:-99,_stillT:0,_stepNoiseT:0,rarity:startRarity,attachment:startAtt,hero:game.selectedHero};
}
function newWeaponState(key){ const w=getEffWeapon(key); return {mag:w.mag, reserve:w.reserve}; }

/* ============ SPAWN ============ */
/* freeSpot(minD, zone): zone = número (só naquela área), 'any'
   (qualquer área, inclusive bloqueada — loot/props) ou omitido
   (só nas áreas JÁ desbloqueadas: nada essencial nasce atrás de
   portão fechado). As áreas são faixas horizontais contíguas a
   partir de baixo, então "desbloqueado" = y abaixo da fronteira
   da maior área aberta. */
function freeSpot(minD, zone){
  const bands=(typeof game.zones!=='undefined'&&game.zones.length)?game.zones:null;
  let yLo=90, yHi=game.WORLD.h-90;
  if(bands && zone!=='any'){
    if(typeof zone==='number' && bands[zone]){ yLo=bands[zone].y0+70; yHi=bands[zone].y1-70; }
    else { const open=bands.filter(z=>z.unlocked); if(open.length) yLo=Math.min(...open.map(z=>z.y0))+70; }
  }
  for(let i=0;i<240;i++){
    const x=rand(90,game.WORLD.w-90), y=rand(yLo,Math.max(yLo+10,yHi));
    // Nada nasce DENTRO da sala trancada (só entra quem tem o keycard):
    // sem isso um bot, o refém ou o terminal podiam ficar inalcançáveis.
    if(typeof game.lockedRoom!=='undefined' && game.lockedRoom && !game.lockedRoom.opened){
      const rr=game.lockedRoom.room;
      if(x>rr.x && x<rr.x+rr.w && y>rr.y && y<rr.y+rr.h) continue;
    }
    if(game.player && Math.hypot(x-game.player.x,y-game.player.y)<minD) continue;
    const p={x,y,r:16}; if(!solidAt(x,y,20)) return {x,y};
  }
  return {x:game.WORLD.w/2,y:clamp((yLo+yHi)/2,90,game.WORLD.h-90)};
}
function openExtraction(){
  if(game.extract) return;
  const s2=freeSpot(200);
  const openTop=(typeof game.zones!=='undefined'&&game.zones.length)?Math.min(...game.zones.filter(z=>z.unlocked).map(z=>z.y0)):0;
  game.extract={x:clamp(game.player.x+rand(-500,500),120,game.WORLD.w-120), y:clamp(game.player.y-420,openTop+120,game.WORLD.h-120), r:44};
  if(solidAt(game.extract.x,game.extract.y,50)){ game.extract.x=s2.x; game.extract.y=s2.y; }
  game.missionPhase='extract'; game.missionDone=true;
  refreshObjective(); updateHUD();
}
function spawnMission(n){
  const daily = !!game.isDailyRun && game.dailyConfig;
  game.currentMapId = daily ? game.dailyConfig.theme : (game.gameMode==='survival' ? proceduralTheme() : mapForMission(n));
  genMap(game.currentMapId, daily ? game.dailyConfig.seed : undefined);
  buildWorldCache(); // cenário estático rasterizado 1x por missão (ver RENDER)
  // Replay tático desta missão: rota zerada, paredes simplificadas
  // fotografadas agora (a porta trancada entra como parede comum).
  game.missionReplay={route:[],kills:[],bossDeath:null,extract:null,t:0,world:{w:game.WORLD.w,h:game.WORLD.h},walls:game.walls.map(w=>({x:w.x,y:w.y,w:w.w,h:w.h}))};
  // Tipo de objetivo e modificador ANTES de criar o jogador: o cone
  // (Apagão) e o colete inicial (Sem Colete) dependem deles.
  if(daily){ game.missionType='elim'; game.activeModifier=game.dailyConfig.modifier||null; }
  else if(game.gameMode==='survival'){ game.missionType='elim'; game.activeModifier=modifierForWave(game.survivalWave); }
  else { game.missionType=missionTypeFor(n); game.activeModifier=modifierForMission(n); }
  game.player=null; game.player=makePlayer(); // null antes: getEffWeapon não pode ler a raridade da missão anterior
  if(hasModifier('novest')) game.player.armor=0;
  game.turret=null; game.bots=[]; if(typeof resetSquadAI==='function') resetSquadAI(); for(const ob of game.bullets) releaseBullet(ob); game.bullets=[]; for(const op of game.parts) releasePart(op); game.parts=[]; game.tracers=[]; game.pickups=[]; game.flashes=[]; game.floaters=[]; game.spriteFx=[]; game.grenades=[]; game.decoys=[]; game.bossRef=null; game.bossPools=[]; game.missionPhase='clear'; game.footstepRipples=[]; for(const s of game.afterimages) s.ttl=0;
  game.hostage=null; game.defendPoint=null; game.defendTimer=0; game.defendReinforceT=0; game.collectItems=[]; game.collectTotal=0; game.collectGot=0; game.survivalBetweenT=0;
  const bh=document.getElementById('bossHud'); if(bh) bh.classList.remove('on');
  resetMissionStats(); game.recentUnlocks=[]; // estatísticas e conquistas DESTA missão/onda começam do zero
  // Estatísticas por herói: cada missão/partida iniciada conta 1
  // "jogada" para o herói da partida (ondas da Sobrevivência não
  // passam por aqui; reiniciar conta como nova tentativa).
  game._runHero=game.player.hero; game._runEnded=false;
  recordHeroStat(game.heroStats, game._runHero, 'played'); persistHeroStats();
  game.extract=null; game.missionDone=false; game.spawnProt=2.2;
  game.explored=new Set();
  // Composição por arquétipos (Frente 2, entities/archetypes.js):
  // quantos e quais bots vêm da curva de missão — arquétipos novos
  // entram um por vez e a vida escala mais suave que o linear antigo.
  // No Contrato Diário a composição é sorteada com a seed do dia
  // (mesmos inimigos para todo mundo), como mapa/herói/arma/loot.
  // Sobrevivência onda 1 = composição da missão 1 (fácil); as ondas
  // seguintes usam waveComposition em spawnSurvivalWave.
  /* Bots distribuídos pelas 3 áreas (zoneSplit): o jogador enfrenta
     uma área de cada vez e o portão abre ao limpá-la. Defesa de
     ponto é a exceção: tudo aberto e bots no mapa todo, porque os
     atacantes precisam chegar ao terminal. */
  const isDefend = game.gameMode==='campaign' && game.missionType==='defend';
  if(isDefend && typeof unlockZoneTo==='function') unlockZoneTo(2,false);
  if(game.gameMode==='survival' && typeof unlockZoneTo==='function') unlockZoneTo(2,false);
  const spawnSpread=(specs,hpMult)=>{
    if(isDefend){ for(const spec of specs) spawnBot(spec,hpMult,1,560,'any'); return; }
    const split=zoneSplit(specs.length); let idx=0;
    const midRole=(game.zones&&game.zones[1]&&game.zones[1].role)||'combate';
    for(let z=0;z<3;z++) for(let k=0;k<split[z];k++)
      spawnBot(specs[idx++],(z===1&&midRole==='elite')?hpMult*ELITE_HP_MULT:hpMult,1,560,z);
  };
  if(daily){
    const rng=mulberry32(hashSeedStr(game.dailyConfig.seed+'-bots')||1);
    spawnSpread(missionComposition(DAILY_COMPOSITION_MISSION,rng), missionHpMult(DAILY_COMPOSITION_MISSION));
  } else {
    spawnSpread(missionComposition(n), missionHpMult(n));
  }
  // pickups iniciais: SÓ suprimentos (kit, munição, colete) — NENHUMA arma
  // solta pelo mapa. Arma nova só vem de duas fontes: drop de inimigo
  // eliminado (ver kill(), incl. a arma do boss) e caixa de loot aberta
  // (ver openLootCrate()). Sem colete no mapa quando o modificador proíbe.
  let kinds=['medkit','ammo','armor','medkit','ammo','armor'];
  if(hasModifier('novest')) kinds=kinds.map(k=>k==='armor'?'medkit':k);
  for(const k of kinds){ const s=freeSpot(260); game.pickups.push(makePickup(k,s.x,s.y)); }
  // PORTA TRANCADA: um dos bots comuns nasce carregando o Keycard
  // (brilho dourado 🔑 sobre ele). Abatê-lo abre a sala trancada —
  // ver kill() → unlockKeycardDoor(). O boss nunca carrega o cartão.
  if(typeof game.lockedRoom!=='undefined' && game.lockedRoom && !game.lockedRoom.opened){
    const carriers=game.bots.filter(b=>!b.dead && !b.isBoss);
    if(carriers.length){ carriers[randi(0,carriers.length-1)].keycard=true; feed('🔑 Um dos bots carrega um Keycard — procure o brilho dourado sobre ele'); }
  }
  // Entidades do objetivo da missão
  if(game.gameMode==='campaign'){
    if(game.missionType==='rescue'){
      const s=freeSpot(760,2); // refém na área final: atravessar o mapa é a missão
      game.hostage={x:s.x,y:s.y,r:14,rescued:false,stepPhase:0,angle:rand(0,TAU)};
    } else if(game.missionType==='defend'){
      let px=game.WORLD.w/2, py=game.WORLD.h-520; const f=freeNear(px,py,40); if(f){ px=f.x; py=f.y; } // terminal perto do spawn (área 0)
      game.defendPoint={x:px,y:py,r:34,hp:320,maxhp:320};
      game.defendTimer=75; game.defendReinforceT=18;
      for(const b of game.bots){ b.tx=px; b.ty=py; }
    } else if(game.missionType==='collect'){
      game.collectTotal=5;
      // Itens espalhados: 2 na área do meio, 3 na final (nenhum na inicial)
      for(let i=0;i<game.collectTotal;i++){ const s=freeSpot(340,i<2?1:2); game.collectItems.push({x:s.x,y:s.y,r:13,bob:rand(0,TAU),taken:false}); }
    }
  }
  spawnLootCrates(game.gameMode==='survival'?5:6, daily ? game.dailyConfig.seed : undefined);
  // Papel da área do meio: tesouro = +2 caixas nela; santuário = +2 suprimentos nela
  { const midRole=(game.zones&&game.zones[1]&&game.zones[1].role)||'combate';
    if(midRole==='tesouro' && !isDefend && !daily){
      for(let li=0;li<2;li++){ const ls=freeSpot(300,1);
        if(!solidAt(ls.x,ls.y,22)){ const kind=rollLootKind();
          const c={x:ls.x,y:ls.y,r:17,opened:false,kind:kind,bob:rand(0,TAU),weapon:null,rarity:'comum',attachment:'none'};
          if(kind==='weapon'){ const pool=['smg','rifle','shotgun','dmr','dual','launcher','pistol'];
            c.weapon=pool[randi(0,pool.length-1)]; c.rarity=rollRarity(); c.attachment=rollAttachment(); }
          game.lootCrates.push(c); } }
    } else if(midRole==='santuario' && !isDefend && !daily){
      for(const k of ['medkit','ammo']){ const sp=freeSpot(260,1); game.pickups.push(makePickup(k,sp.x,sp.y)); }
    } }
  game.radiusFx=[];
  game.swapCandidate=null; syncSwapButton();
  // Banner do mapa: aparece só na abertura da missão e some em ~3s —
  // ele NÃO pode ficar flutuando no meio da tela durante o jogo.
  const mb=document.getElementById('mapBanner'); if(mb){ const th=mapTheme(); mb.textContent=th.icon+' '+th.name; mb.style.display='block'; game.mapBannerUntil=performance.now()+3000; }
  const hi=document.getElementById('hearIndicator'); if(hi) hi.classList.remove('on');
  updateHUD(); refreshObjective();
  if(typeof musicStart==='function') musicStart(game.currentMapId); /* trilha do tema da missão (Contrato usa o tema do dia) */
  const typeDef=MISSION_TYPES[game.missionType];
  const modTxt=game.activeModifier?(' · '+game.activeModifier.icon+' '+game.activeModifier.name):'';
  if(daily){
    const dh=HEROES[game.dailyConfig.hero]||HEROES.operador;
    showBanner('📅 Contrato Diário — '+game.dailyConfig.date, dh.icon+' '+dh.name+' · '+WEAPONS[game.dailyConfig.weapon].name+' · '+mapTheme().name+(game.activeModifier?(' · '+game.activeModifier.icon+' '+game.activeModifier.name):' · Sem modificador'));
    feed('📅 Contrato Diário '+game.dailyConfig.date+' — herói, arma, mapa, loot e inimigos travados pela seed do dia');
  } else if(game.gameMode==='survival'){
    showBanner('🌊 Onda '+game.survivalWave+' · '+mapTheme().name, 'Sobrevivência em '+mapTheme().icon+' '+mapTheme().name+' — elimine todos os bots da onda'+(game.activeModifier?(' · '+game.activeModifier.icon+' '+game.activeModifier.name+': '+game.activeModifier.desc):''));
  } else {
    showBanner('Missão '+n+' — '+mapTheme().name, mapTheme().icon+' Mapa procedural gerado para esta missão · '+typeDef.name+': '+typeDef.desc+modTxt+(game.carriedLoadout&&WEAPONS[game.carriedLoadout.weapon]&&n>1?(' · Arma carregada: '+WEAPONS[game.carriedLoadout.weapon].name):''));
    feed(mapTheme().icon+' Mapa procedural: '+mapTheme().name+' · '+typeDef.icon+' Missão '+n+': '+typeDef.name+(game.activeModifier?(' · '+game.activeModifier.icon+' Modificador: '+game.activeModifier.name):''));
    if(game.missionType!=='defend') feed('🚪 Mapa em 3 áreas: limpe os bots da área atual para abrir o portão da próxima');
    feed('📦 6 caixas de loot espalhadas — encoste para abrir');
  }
}
/* ============ SOBREVIVÊNCIA: ondas seguintes ============
   A onda 1 nasce em spawnMission (mapa e jogador novos). Da onda 2 em
   diante o mapa e o jogador ficam: só entram bots novos, o modificador
   troca, e o jogador recupera um pouco de vida e a munição da arma. */
function spawnSurvivalWave(){
  game.survivalWave++;
  if(game.survivalWave>=5) unlockAchievement('sobrevivente');
  game.activeModifier=modifierForWave(game.survivalWave);
  if(hasModifier('novest')) game.player.armor=0;
  game.bots=game.bots.filter(b=>!b.dead); game.bossRef=null; game.bossPools=[]; game.missionPhase='clear'; game.missionDone=false; game.extract=null;
  const bh=document.getElementById('bossHud'); if(bh) bh.classList.remove('on');
  // Mesma composição da campanha (onda w ≈ missão w) com total maior;
  // vida mais suave que o antigo 1+onda×0,09 (ver archetypes.js).
  /* Sobrevivência: portões sempre abertos (ver zones.js). */
  if(typeof unlockZoneTo==='function') unlockZoneTo(survivalZonesUnlocked(game.survivalWave)-1, true);
  const comp=waveComposition(game.survivalWave);
  const count=comp.length;
  const hpMult=waveHpMult(game.survivalWave);
  for(const spec of comp) spawnBot(spec, hpMult, 1+Math.min(.25,game.survivalWave*.015), 520);
  if(game.survivalWave%5===0) spawnBoss(); // boss da onda: usa o ciclo de bosses da campanha
  // Se a sala trancada ainda estiver fechada e nenhum portador do
  // Keycard estiver vivo, um bot da onda assume o cartão.
  if(typeof game.lockedRoom!=='undefined' && game.lockedRoom && !game.lockedRoom.opened && !game.bots.some(b=>!b.dead && b.keycard)){
    const carriers=game.bots.filter(b=>!b.dead && !b.isBoss);
    if(carriers.length) carriers[randi(0,carriers.length-1)].keycard=true;
  }
  game.player.hp=Math.min(game.player.maxhp, game.player.hp+30);
  const ew=getEffWeapon(game.player.weapon); game.player.mag=ew.mag; if(game.player.reserve!==Infinity) game.player.reserve+=ew.mag;
  const s=freeSpot(280); game.pickups.push(makePickup(Math.random()<.5?'medkit':'ammo',s.x,s.y));
  // 2 caixas de loot novas por onda, sem apagar as fechadas que sobraram
  { for(let li=0;li<2;li++){ const ls=freeSpot(300); if(!solidAt(ls.x,ls.y,22)){ const kind=rollLootKind(); const c={x:ls.x,y:ls.y,r:17,opened:false,kind:kind,bob:rand(0,TAU),weapon:null,rarity:'comum',attachment:'none'}; if(kind==='weapon'){ const pool=['smg','rifle','shotgun','dmr','dual','launcher']; c.weapon=pool[randi(0,pool.length-1)]; c.rarity=rollRarity(); c.attachment=rollAttachment(); } game.lootCrates.push(c); } } }
  game.spawnProt=1.2;
  showBanner('🌊 Onda '+game.survivalWave, game.activeModifier?('Modificador: '+game.activeModifier.icon+' '+game.activeModifier.name+' — '+game.activeModifier.desc):'Elimine todos os bots da onda');
  feed('🌊 Onda '+game.survivalWave+' — '+count+' bot(s)'+(game.survivalWave%5===0?' + BOSS':''));
  refreshObjective(); updateHUD();
}
function startSurvivalGame(){
  audio(); clearDailyRun(); game.gameMode='survival'; game.survivalWave=1; game.totalKills=0; game.score=0; game.pendingNextMission=null; game.pendingSaved=false;
  hideAllOverlays();
  $('hud').classList.add('on'); document.body.classList.add('playing'); game.state='play'; spawnMission(1);
}
/* ============ CONTRATO DIÁRIO: início ============
   Herói, arma inicial e modificador vêm TRAVADOS da seed do dia —
   o herói do contrato vale mesmo se ainda estiver bloqueado na
   campanha (é um contrato, não a campanha). Não mexe em saves v2
   nem na progressão da campanha: pontos/XP seguem as regras normais. */
/* Saída do Contrato Diário: desfaz o estado travado do dia (herói,
   arma carregada, próxima missão pendente) para nada vazar para a
   campanha/sobrevivência. O herói volta ao salvo nas configurações
   se estiver liberado no nível atual; senão, Operador. */
function clearDailyRun(){
  if(!game.isDailyRun && !game.dailyConfig) return;
  game.isDailyRun=false; game.dailyConfig=null;
  game.pendingNextMission=null; game.pendingSaved=false;
  game.carriedLoadout=null;
  const savedHero=game.settings && game.settings.hero;
  game.selectedHero=(savedHero && HEROES[savedHero] && game.playerLevel>=HEROES[savedHero].unlock)?savedHero:'operador';
  game.heroBrowseKey=game.selectedHero; syncAbilityToHero();
}
function startDailyRun(){
  audio();
  const cfg=dailyConfigFor(dailyDateStr());
  game.dailyConfig=cfg; game.isDailyRun=true; game.gameMode='campaign'; game.mission=1; game.totalKills=0; game.score=0;
  game.pendingNextMission=null; game.pendingSaved=false;
  game.selectedHero=cfg.hero; game.heroBrowseKey=cfg.hero; syncAbilityToHero();
  game.carriedLoadout={weapon:cfg.weapon, rarity:'comum', attachment:'none'};
  if(typeof game.settings.difficulty==='number') game.diffIdx=game.settings.difficulty;
  hideAllOverlays();
  $('hud').classList.add('on'); document.body.classList.add('playing'); game.state='play'; spawnMission(1);
}
/* ============ OBJETIVO VISÍVEL NO TOPO ============
   A pílula #objective, que antes só aparecia na extração, agora mostra
   o objetivo atual o tempo todo: tipo de missão, progresso, tempo da
   defesa, onda da sobrevivência e o modificador ativo. */
let _lastObjKey=null; // dirty checking do objetivo: último texto renderizado
function refreshObjective(){
  const el=elObjective; if(!el) return;
  if(game.state!=='play'||!game.player){ if(el.style.display!=='none') el.style.display='none'; return; }
  let txt='';
  const modTag=game.activeModifier?(' · '+game.activeModifier.icon+' '+game.activeModifier.name):'';
  if(game.gameMode==='survival'){
    const alive=game.bots.filter(b=>!b.dead).length;
    txt = game.survivalBetweenT>0 ? ('🌊 Onda '+game.survivalWave+' limpa! Próxima em '+Math.ceil(game.survivalBetweenT)+'s')
      : ('🌊 Onda '+game.survivalWave+' · '+alive+' inimigos · Rec. onda '+Math.max(game.survivalRecord.wave,game.survivalWave)+modTag);
  } else if(game.missionType==='rescue'){
    txt = !game.hostage ? '🧑 Encontre o refém' : !game.hostage.rescued ? '🧑 Liberte o refém!' : game.extract ? '🧑 Leve o refém à extração!' : '🧑 Refém livre — extração!';
  } else if(game.missionType==='defend'){
    if(game.missionPhase==='extract') txt='🟢 Terminal salvo! Extraia!';
    else if(game.defendPoint) txt='🛡️ Terminal '+Math.max(0,Math.ceil(game.defendPoint.hp/game.defendPoint.maxhp*100))+'% · '+Math.max(0,Math.ceil(game.defendTimer))+'s'+modTag;
  } else if(game.missionType==='collect'){
    txt = game.missionPhase==='extract' ? '🟢 Itens prontos! Extraia!' : ('📦 Itens: '+game.collectGot+'/'+game.collectTotal+modTag);
  } else { // eliminação (fluxo clássico)
    if(game.missionPhase==='extract') txt='🟢 Vá para a extração!';
    else if(game.missionPhase==='boss'||game.missionPhase==='bossIncoming') txt='👑 Derrote o BOSS!'+modTag;
    else { const alive=game.bots.filter(b=>!b.dead&&!b.isBoss).length;
      const areaNow=(typeof zoneUnlockedCount==='function')?zoneUnlockedCount():1;
      txt='🎯 Bots restantes: '+alive+' · Área '+areaNow+'/3'+modTag; }
  }
  const unopened=(typeof game.lootCrates!=='undefined')?game.lootCrates.filter(c=>!c.opened).length:0;
  const fullTxt=txt+(unopened?(' · 📦 '+unopened+' loot'):'');
  if(fullTxt!==_lastObjKey){ _lastObjKey=fullTxt; el.textContent=fullTxt; } // só toca no DOM se mudou
  // BUG DO HUD: refreshObjective é chamado a cada 200ms e FORÇAVA o banner
  // do mapa de volta a display:block — a pílula "🏭 Galpão / 🌃 Rua" ficava
  // flutuando pra sempre no meio da tela (top:180px), por cima do cone.
  // Agora ele só fica visível dentro da janela de abertura da missão.
  const mb2=elMapBanner; if(mb2 && performance.now()>game.mapBannerUntil && mb2.style.display!=='none') mb2.style.display='none';
  const modOn = !!game.activeModifier && game.gameMode==='campaign' && game.missionType!=='elim' || !!game.activeModifier && game.missionPhase!=='extract';
  if(el._modOn!==modOn){ el._modOn=modOn; el.classList.toggle('mod', modOn); }
  if(el.style.display!=='block') el.style.display='block';
}
function makePickup(kind,x,y){
  const p={x,y,kind,r:13,bob:rand(0,TAU),lockT:0,needLeave:false};
  if(kind.startsWith('weapon:')){ p.weapon=kind.split(':')[1]; p.rarity=rollRarity(); p.attachment=rollAttachment(); }
  return p;
}
function makeDroppedWeapon(wk,px,py,faceAngle,rarity,attachment){
  // Arma largada na troca: nasce LONGE do jogador (não encostada nele) e
  // travada até ele se afastar — sem isso ela era recolhida no frame
  // seguinte, trocava de volta, e ficava piscando/tremendo ao redor dele.
  const tries=[faceAngle,faceAngle+2.4,faceAngle-2.4,faceAngle+Math.PI,faceAngle+1.2,faceAngle-1.2,0,Math.PI/2,Math.PI,-Math.PI/2];
  for(const a of tries){
    const x=clamp(px+Math.cos(a)*56,40,game.WORLD.w-40), y=clamp(py+Math.sin(a)*56,40,game.WORLD.h-40);
    if(Math.hypot(x-px,y-py)<44) continue;
    if(solidAt(x,y,16)) continue;
    const p=makePickup('weapon:'+wk,x,y); p.rarity=rarity||'comum'; p.attachment=attachment||'none'; p.lockT=1200; p.needLeave=true; return p;
  }
  const p=makePickup('weapon:'+wk,clamp(px+56,40,game.WORLD.w-40),py); p.rarity=rarity||'comum'; p.attachment=attachment||'none'; p.lockT=1200; p.needLeave=true; return p;
}

/* ============ BOSS / ROLAMENTO / HABILIDADES ============ */
/* Caixote destrutível: dano acumulado quebra e abre a cobertura.
   Usado por bala e explosão — invalida caches uma vez por quebra. */
function damageCrate(ci,dmg,fromPlayer){
  const c=game.crates[ci]; if(!c) return false;
  c.hp=(c.hp==null?60:c.hp)-dmg;
  if(c.hp>0) return false;
  game.crates.splice(ci,1); game.solidsCache=null;
  if(typeof buildWallGrid==='function') buildWallGrid();
  if(typeof buildWorldCache==='function') buildWorldCache();
  spawnParts(c.x+c.w/2,c.y+c.h/2,16,'#c9a86a',160,420);
  spawnSpriteFx(game.spriteFx,'dust',c.x+c.w/2,c.y+c.h/2,{size:110,h:41,duration:460,alpha:.7});
  if(fromPlayer) game.score+=15;
  return true;
}
function explodeAt(x,y,radius,dmg,fromPlayer,source,owner){
  if(game.player && Math.hypot(game.player.x-x,game.player.y-y)<520) haptic(game,'explode');
  game.flashes.push({x:x,y:y,r:radius*1.5,ttl:160,max:160,angle:0,cone:6});
  game.radiusFx.push({x:x,y:y,r:radius,ttl:420,max:420});
  spawnParts(x,y,14,'#ffb020',340,520); spawnParts(x,y,8,'#ff7a45',240,420);
  // Efeito pixel (Pixelbolt): bola de fogo no tamanho do raio de dano
  // + fumaça escura que fica depois — leitura de cima, sem cobrir o cone.
  spawnSpriteFx(game.spriteFx,'explosion',x,y,{size:radius*2.2,duration:620});
  spawnSpriteFx(game.spriteFx,'smoke',x,y,{size:radius*1.7,duration:950,delay:280,alpha:.55});
  if(game.settings.shake!==false) game.cam.shake=Math.min(game.cam.shake+7,12);
  sfx.explosion(radius>100,x,y);
  for(let ci=game.crates.length-1;ci>=0;ci--){ const c=game.crates[ci];
    if(Math.hypot(c.x+c.w/2-x,c.y+c.h/2-y)<radius+Math.max(c.w,c.h)/2) damageCrate(ci,dmg,fromPlayer); }
  if(fromPlayer){ for(const b of game.bots){ if(!b.dead && Math.hypot(b.x-x,b.y-y)<radius+b.r) damage(b,dmg,true,source); } }
  else if(game.player && !game.player.dead && Math.hypot(game.player.x-x,game.player.y-y)<radius+game.player.r){ if(game.player.rollT<=0 && game.player.shieldT<=0){ game.damageDirWorld=Math.atan2(y-game.player.y,x-game.player.x); damage(game.player,dmg,false,null,owner); } }
}
/* Estatísticas por herói: encerra a partida atual contando o evento
   ('completed' ao extrair, 'deaths' ao morrer) uma única vez. Sair
   para o menu no meio não chama isto: a missão já contou como jogada
   e o tempo já foi somado ao vivo (updateTimers). */
function heroStatEvent(event){
  if(game._runEnded||!game._runHero) return;
  game._runEnded=true;
  recordHeroStat(game.heroStats, game._runHero, event); persistHeroStats();
}
function finishReload(e){
  const w=getEffWeapon(e.weapon);
  const need=w.mag-e.mag;
  const take=e.reserve===Infinity?need:Math.min(need,e.reserve);
  e.mag+=take; if(e.reserve!==Infinity)e.reserve-=take;
  e.reloading=0; updateHUD();
}
function doRoll(){
  if(!game.player||game.player.dead||game.state!=='play') return;
  if(game.player.rollCd>0||game.player.rollT>0) return;
  const v=inputVec(); let dx=v.x, dy=v.y;
  if(Math.hypot(dx,dy)<0.1){ dx=Math.cos(game.player.angle); dy=Math.sin(game.player.angle); }
  const l=Math.hypot(dx,dy)||1; game.player.rollDirX=dx/l; game.player.rollDirY=dy/l;
  game.player.rollT=0.34; game.player.rollCd=rollCdTotal();
  if(game.settings.shake!==false) squash(game.player,SQUASH_ROLL_AMP*motionScale(game),performance.now());
  // Flecha: rolar CONCLUI a recarga em andamento. Os outros heróis
  // cancelam a recarga ao rolar, como sempre foi.
  if(flechaRollFinishesReload(game.player.hero, game.player.reloading)){ finishReload(game.player); feed('💨 Rolamento concluiu a recarga!'); }
  else game.player.reloading=0;
  // Rolamento faz barulho (um pouco mais que o passo; Furtivo, menos)
  alertBots(game.player.x,game.player.y,Math.round(stepHearingRadius(game.player.hero,false)*1.5));
  sfx.pickup(); spawnParts(game.player.x,game.player.y,8,'#22d3ee',140,260);
  spawnSpriteFx(game.spriteFx,'dust',game.player.x,game.player.y,{size:88,h:33,duration:430,alpha:.8,rot:Math.atan2(game.player.rollDirY,game.player.rollDirX)});
}
/* Isca sonora (game-dna): consumível, 2 por missão. Arremessa na
   direção da mira; ao pousar pulsa ruído 4x e quem ouve investiga
   o ponto da isca (aiHearShot), não o jogador. Bot em engage não
   abandona o combate por isca — ela é ferramenta de stealth. */
function throwDecoy(){
  if(!game.player||game.player.dead||game.state!=='play') return;
  if((game.player.decoysLeft||0)<=0){ if(!sfx.play('deny',{volume:.6})) beep(300,.06,.08); feed('🔊 Sem iscas sonoras'); return; }
  game.player.decoysLeft--;
  const a=game.player.angle;
  const tx=clamp(game.player.x+Math.cos(a)*340,50,game.WORLD.w-50);
  const ty=clamp(game.player.y+Math.sin(a)*340,50,game.WORLD.h-50);
  const free=(typeof freeNear==='function')?freeNear(tx,ty,14):null;
  game.decoys=game.decoys||[];
  game.decoys.push({x:free?free.x:tx,y:free?free.y:ty,pulses:4,pulseT:0,ttl:4200});
  feed('🔊 Isca sonora arremessada ('+game.player.decoysLeft+' restantes)');
  beep(880,.07,.1,'sine');
}
function useAbility(){
  if(!game.player||game.player.dead||game.state!=='play') return;
  if(game.player.abilityCd>0){ if(!sfx.play('deny',{volume:.6})) beep(300,.06,.08); return; }
  const ab=ABILITIES[game.selectedAbility]; if(!ab) return;
  game.player.abilityCd=abilityCdTotal(); // recarga já com o aprimoramento de habilidade
  const eff=abilityEffect(); // efeito +15% por nível do aprimoramento
  if(game.selectedAbility==='grenade'){
    game.radiusFx.push({x:game.player.x+Math.cos(game.player.angle)*250,y:game.player.y+Math.sin(game.player.angle)*250,r:105,ttl:480,max:480});
    game.grenades.push({x:game.player.x+Math.cos(game.player.angle)*22,y:game.player.y+Math.sin(game.player.angle)*22,vx:Math.cos(game.player.angle)*640,vy:Math.sin(game.player.angle)*640,fuse:620,fromPlayer:true,r:7,dmg:Math.round(95*eff)});
    beep(500,.07,.12);
  } else if(game.selectedAbility==='shield'){ game.player.shieldT=Math.round(3000*eff); sfx.play('shieldOn',{volume:.8}); feed('🛡️ Escudo Tático ativo — '+(game.player.shieldT/1000).toFixed(1).replace('.',',')+'s invencível'); beep(720,.12,.13,'sine'); }
  else if(game.selectedAbility==='emp'){
    const empR=Math.round(280*eff), empStun=Math.round(2800*eff);
    game.radiusFx.push({x:game.player.x,y:game.player.y,r:empR,ttl:520,max:520,type:'emp'});
    game.flashes.push({x:game.player.x,y:game.player.y,r:empR+20,ttl:220,max:220,angle:0,cone:6});
    let hit=0; for(const b of game.bots){ if(!b.dead && Math.hypot(b.x-game.player.x,b.y-game.player.y)<empR){ b.stunT=empStun; hit++; spawnParts(b.x,b.y,8,'#22d3ee',160,300); } }
    // Pulso EMP do Lince também apaga disjuntores no raio: a ala fica
    // com o cone dos bots reduzido por 12s (mesma regra do toque/tiro).
    let brk=0; for(const p of (typeof game.mapProps!=='undefined'?game.mapProps:[])){ if(p.type==='breaker' && Math.hypot(p.x-game.player.x,p.y-game.player.y)<empR+20 && triggerBreaker(p,true)) brk++; }
    feed(hit?('⚡ EMP: '+hit+' inimigo(s) atordoado(s)'):'⚡ EMP lançado — ninguém no raio'); if(!sfx.play('zap',{volume:.85})) noise(.25,.3,2400,'highpass');
    if(brk) feed('⚡ EMP apagou '+brk+' disjuntor(es) — cone dos bots reduzido na ala por 12s');
  } else if(game.selectedAbility==='adren'){ game.player.adrenT=Math.round(5000*eff); sfx.play('speedUp',{volume:.8}); feed('💉 Adrenalina! Velocidade e cadência ↑ por '+(game.player.adrenT/1000).toFixed(1).replace('.',',')+'s'); beep(880,.1,.12,'sine'); }
  else if(game.selectedAbility==='camo'){
    game.player.camoT=camoDurationFor(abilityUpgradeLvl());
    if(typeof aiBreakContact==='function') aiBreakContact(game.player.x,game.player.y);
    spawnParts(game.player.x,game.player.y,10,'#a3e635',120,320);
    sfx.play('whoosh',{volume:.7}); feed('🌫️ Camuflagem! Eles perderam você — atirar quebra o efeito'); beep(440,.12,.1,'sine');
  } else if(game.selectedAbility==='turret'){
    // Posiciona à frente do jogador (se o ponto estiver dentro de
    // parede/caixa, nasce no pé dele). Uma por vez: reusar reposiciona.
    let tx=game.player.x+Math.cos(game.player.angle)*38, ty=game.player.y+Math.sin(game.player.angle)*38;
    if(solidAt(tx,ty,16)){ tx=game.player.x; ty=game.player.y; }
    const dur=turretDurationFor(abilityUpgradeLvl());
    game.turret={x:tx,y:ty,r:14,angle:game.player.angle,ttl:dur,max:dur,cd:0,scanT:0,target:null,dmg:turretDmgFor(abilityUpgradeLvl())};
    spawnParts(tx,ty,10,'#38bdf8',140,300);
    sfx.play('ratchet',{volume:.8}); feed('🤖 Torreta Sentinela posicionada — '+(dur/1000)+'s de cobertura'); beep(660,.1,.12,'square');
  }
  updateHUD();
}

/* ============ COMBATE ============ */
function startReload(e){
  const w=e===game.player?getEffWeapon(e.weapon):WEAPONS[e.weapon];
  if(e.reloading>0||e.mag>=w.mag||e.reserve===0) return;
  e.reloading=w.reload; e.reloadTotal=w.reload; if(e===game.player) sfx.reload();
}
/* ============ BOSS SNIPER — TIRO DO LASER ============
   Disparado por bot-ai.js quando o laser da Fantasma termina de
   mirar (~1s). Um único projétil de DMR rápido, com dano de boss,
   exatamente na direção travada no início da mira — por isso rolar
   para o lado no momento certo desvia. Usa o pool de projéteis. */
function spawnTracer(x,y,vx,vy,from){
  // Rastro de tiro: segmento curto que viaja na velocidade da bala e
  // some em ~70ms. Teto de 48 simultâneos (o mais velho sai) — sem
  // pool dedicado porque o volume é baixo e a vida é curtíssima.
  if(game.tracers.length>=48) game.tracers.shift();
  game.tracers.push({x:x,y:y,vx:vx,vy:vy,ttl:70,max:70,from:from});
}
function fireBossShot(b){
  if(!b || b.dead || !game.player) return;
  const a=b.laserAng||b.angle;
  const bl=obtainBullet();
  bl.x=b.x+Math.cos(a)*26; bl.y=b.y+Math.sin(a)*26;
  bl.vx=Math.cos(a)*1500; bl.vy=Math.sin(a)*1500;
  bl.turret=false; bl.dmg=(b.bossDef&&b.bossDef.laserDmg?b.bossDef.laserDmg:38)*DIFFS[game.diffIdx].eDmg;
  bl.from='b'; bl.wk='dmr'; bl.life=900; bl.expl=null; bl.fast=true; bl.owner=null; // boss fora da evolução
  game.bullets.push(bl); spawnTracer(bl.x,bl.y,bl.vx,bl.vy,'b');
  game.flashes.push({x:b.x+Math.cos(a)*30,y:b.y+Math.sin(a)*30,r:120,ttl:60,max:60,angle:a,cone:.5});
  sfx.eshot(b.x,b.y); spawnParts(b.x+Math.cos(a)*26,b.y+Math.sin(a)*26,3,'#ff3b4e',200,240);
}
/* Projéteis especiais do boss (leque de supressão do Juggernaut na
   fase 2): direções e dano vêm da telegráfia já executada em
   bot-ai.js — aqui só nascem no pool, como o tiro do laser. */
function fireBossProjectiles(b,angles,dmg,speed,wk){
  if(!b||b.dead) return;
  for(const a of angles){
    const bl=obtainBullet();
    bl.x=b.x+Math.cos(a)*28; bl.y=b.y+Math.sin(a)*28;
    bl.vx=Math.cos(a)*speed; bl.vy=Math.sin(a)*speed;
    bl.turret=false; bl.dmg=dmg; bl.from='b'; bl.wk=wk||'rifle'; bl.owner=null; // boss fora da evolução
    bl.life=620; bl.expl=null; bl.fast=true;
    game.bullets.push(bl); spawnTracer(bl.x,bl.y,bl.vx,bl.vy,'b');
  }
  game.flashes.push({x:b.x+Math.cos(b.angle)*30,y:b.y+Math.sin(b.angle)*30,r:110,ttl:60,max:60,angle:b.angle,cone:.8});
  sfx.eshot(b.x,b.y); spawnParts(b.x+Math.cos(b.angle)*28,b.y+Math.sin(b.angle)*28,4,'#22d3ee',200,240);
}
function shoot(e,isPlayer){
  const w=isPlayer?getEffWeapon(e.weapon):WEAPONS[e.weapon], now=performance.now();
  const dmgMult=isPlayer?1:(e.isBoss?1.45:1);
  if(now-e.lastShot<w.rof||e.reloading>0) return;
  if(e.mag<=0){ if(isPlayer){ sfx.empty(); startReload(e);} else startReload(e); e.lastShot=now; return; }
  e.lastShot=now; e.mag--;
  if(isPlayer && e.camoT>0){ e.camoT=0; feed('🌫️ O tiro quebrou a camuflagem!'); }
  if(isPlayer && game.missionStats) game.missionStats.shots+=w.pellets; // estatística de precisão da missão
  const aimErr = isPlayer ? (game.player.aiming?.45:(playerMoving()?1.5:1)) : DIFFS[game.diffIdx].eAcc*traitOf(e,'accMult')*(isWavering(e.morale)?1.6:1);
  const coneRange=(isPlayer?coneFor(e.weapon,game.player.aiming):coneFor(e.weapon,false)).range;
  for(let i=0;i<w.pellets;i++){
    const sp=(Math.random()+Math.random()-1)*w.spread*aimErr*Math.PI/180;
    const a=e.angle+sp;
    const bl=obtainBullet(); // objeto do pool: reutilizado, sem alocação por tiro
    bl.x=e.x+Math.cos(e.angle)*20; bl.y=e.y+Math.sin(e.angle)*20; bl.vx=Math.cos(a)*w.speed; bl.vy=Math.sin(a)*w.speed;
    bl.dmg=w.dmg*rand(.85,1.15)*(isPlayer?1:DIFFS[game.diffIdx].eDmg*dmgMult); bl.from=isPlayer?'p':'b'; bl.wk=e.weapon; bl.owner=isPlayer?null:e; // dono p/ fitness da evolução contínua bl.life=(coneRange/w.speed)*1000;
    bl.expl=w.expl?{r:w.expl.radius,dmg:Math.round(w.expl.dmg*(isPlayer?1:DIFFS[game.diffIdx].eDmg*dmgMult))}:null; bl.turret=false;
    // Projéteis rápidos (DMR, speed >= 1300) e os do boss usam colisão
    // CONTÍNUA (segmento vs parede) no update — os demais, ponto final.
    bl.fast = e.weapon==='dmr' || w.speed>=1300 || !!e.isBoss;
    game.bullets.push(bl); spawnTracer(bl.x,bl.y,bl.vx,bl.vy,isPlayer?'p':'b');
  }
  game.flashes.push({x:e.x+Math.cos(e.angle)*26,y:e.y+Math.sin(e.angle)*26,r:w.pellets>1?130:95,ttl:55,max:55,angle:e.angle,cone:.5});
  spawnParts(e.x+Math.cos(e.angle)*24,e.y+Math.sin(e.angle)*24,1,'#ffd27a',140,180);
  if(isPlayer){ if(game.settings.shake!==false) game.cam.shake=Math.min(game.cam.shake+w.kick,9); sfx.shot(e.weapon); haptic(game,'shot'); alertBots(e.x,e.y,hearingRadiusFor(e)); if(e.mag===0) startReload(e); }
  else if(dist(e,game.player)<560) sfx.eshot(e.x,e.y);
}
function playerMoving(){ return Math.hypot(inputVec().x,inputVec().y)>0.1; }
function alertBots(x,y,r){
  // Quem ouve o tiro investiga a posição aproximada e relata por
  // rádio (entities/bot-ai.js + squad-ai.js); silenciador já reduziu r.
  if(typeof aiHearShot==='function'){ aiHearShot(x,y,r); return; }
  for(const b of game.bots){ if(!b.dead && Math.hypot(b.x-x,b.y-y)<r && b.state!=='engage'){ b.state='alert'; b.lastSeen={x,y}; b.alertT=4000; } }
}
function damage(target,dmg,fromPlayer,source,attacker){
  if(target.dead) return;
  if(target===game.player && game.spawnProt>0) return;
  if(target===game.player && (game.player.rollT>0 || game.player.shieldT>0)){ spawnParts(target.x,target.y,4,'#22d3ee',140,220); return; }
  if(target.isBoss && target.shieldT>0){ spawnParts(target.x,target.y,4,'#22d3ee',140,220); return; }
  if(target.isBoss && target.cloakT>0) dmg*=0.55;
  // JUGGERNAUT — BLINDAGEM FRONTAL: o boss só toma dano total pelas
  // costas ou enquanto estiver atordoado (EMP). De frente, o dano é
  // reduzido a 25%. O aviso em floater é limitado (1 por ~1s) para
  // não poluir a tela a cada tiro.
  if(target.isBoss && target.bossDef && target.bossDef.frontArmor && target.shieldT<=0 && fromPlayer && game.player && !game.player.dead){
    const toP=Math.atan2(game.player.y-target.y,game.player.x-target.x);
    const front=Math.abs(angDiff(toP,target.angle))<1.15;
    if(target.stunT>0){
      dmg*=2;
      if(!target._critNoteT || performance.now()-target._critNoteT>900){ target._critNoteT=performance.now(); game.floaters.push({x:target.x,y:target.y-30,txt:'💥 CRÍTICO (EMP)!',ttl:900,color:'#7bf0a8'}); }
    } else if(front){
      dmg*=0.25;
      if(!target._armorNoteT || performance.now()-target._armorNoteT>1200){ target._armorNoteT=performance.now(); game.floaters.push({x:target.x,y:target.y-30,txt:'🛡️ Blindagem frontal!',ttl:800,color:'#8b9bb0'}); }
    } else {
      dmg*=2;
      if(!target._critNoteT || performance.now()-target._critNoteT>900){ target._critNoteT=performance.now(); game.floaters.push({x:target.x,y:target.y-30,txt:'💥 CRÍTICO pelas costas!',ttl:900,color:'#ffd27a'}); }
    }
  }
  // Estatísticas da missão: dano causado/sofrido e a FONTE de cada dano
  // no boss (a conquista "Só de escopeta" exige fonte única 'shotgun').
  // Dano negado (rolamento, escudo, proteção de spawn) retorna antes
  // daqui e NÃO conta como dano sofrido.
  if(game.missionStats){
    if(fromPlayer && target!==game.player){ game.missionStats.dmgDealt+=dmg; if(target.isBoss) game.missionStats.bossSources[source||'outro']=true; }
    if(target===game.player) game.missionStats.dmgTaken+=dmg;
  }
  target._lastSrc=source||null;
  if(target===game.player) game.player._lastDmgT=game._playT;
  let rest=dmg;
  if(target.armor>0){ const absorbed=Math.min(target.armor, dmg*.65); target.armor-=absorbed; rest=dmg-absorbed; }
  target.hp-=rest;
  spawnParts(target.x,target.y,4,'#ff4658',190,300);
  // FLASH DE DANO: o inimigo pisca branco por ~80ms ao tomar tiro
  // (renderer.js lê _hitFlashT em drawAgent) — feedback de acerto
  // instantâneo, sem partícula nova.
  if(target!==game.player) target._hitFlashT=performance.now()+80;
  // NÚMERO DE DANO flutuante: reaproveita o sistema de floaters que
  // já existe (crítico, XP, etc.). Teto de 8 simultâneos para a
  // escopeta (7 projéteis) não poluir a tela a cada disparo.
  if(fromPlayer && target!==game.player){
    if(game.settings.shake!==false) squash(target,SQUASH_HIT_AMP*motionScale(game),performance.now());
    let dmgCount=0; for(const f of game.floaters) if(f.dmg) dmgCount++;
    if(dmgCount<8) game.floaters.push({x:target.x+rand(-6,6),y:target.y-24,txt:String(Math.max(1,Math.round(rest))),ttl:650,color:'#ffd27a',dmg:true});
  }
  if(target===game.player){ sfx.hurt(); document.getElementById('dmgVin').style.boxShadow='inset 0 0 120px rgba(255,30,50,.30)';
    cancelUiTimer(_dmgVinTimer); _dmgVinTimer=newUiTimer(()=>{ _dmgVinTimer=null; document.getElementById('dmgVin').style.boxShadow='inset 0 0 120px rgba(255,30,50,0)'; },130); if(game.settings.shake!==false) game.cam.shake=Math.min(game.cam.shake+4,10); }
  else { showHit(); if(fromPlayer && !target.isMinion) game.score+=5; } // clone/minion não rende nem ponto de acerto
  if(target===game.player){ showDamageDirection(); haptic(game,'hurt'); }
  if(fromPlayer && target!==game.player && !target.isBoss){
    target.morale=moraleAfterDamage(target.morale??100,rest*traitOf(target,'moraleSens'),target.maxhp); target._attackedT=performance.now();
  }
  /* Fitness da evolução contínua: dano ao jogador e o abate dele
     contam pro bot dono do tiro/granada (boss sem traits, fora). */
  if(target===game.player && attacker && attacker.traits){
    attacker._evoDmg=(attacker._evoDmg||0)+dmg;
    if(target.hp<=0) attacker._evoKilledPlayer=true;
  }
  if(target.hp<=0) kill(target,fromPlayer);
}
function kill(t,fromPlayer){
  t.dead=true; t.hp=0;
  // Moral: aliado caindo perto derruba a moral de quem viu (com teto).
  if(t!==game.player && !t.isMinion){
    const now=performance.now();
    for(const b of game.bots){ if(b===t||b.dead||b.isBoss) continue;
      if(Math.hypot(b.x-t.x,b.y-t.y)>520) continue;
      b._moraleLog=(b._moraleLog||[]).filter(e=>now-e.t<5000);
      const recent=b._moraleLog.reduce((a,e)=>a+e.v,0);
      const r=moraleAfterAllyDeath(b.morale??100,recent,b.hp/(b.maxhp||b.hp||1),now-(b._attackedT||0)<6000);
      b.morale=Math.max(0,(b.morale??100)-r.applied*traitOf(b,'moraleSens')); if(r.applied>0) b._moraleLog.push({t:now,v:r.applied});
    }
  }
  spawnParts(t.x,t.y,12,'#ff4658',260,520); spawnParts(t.x,t.y,5,'#cbd5e1',200,400);
  // REPLAY TÁTICO: registra onde o abate aconteceu (e onde o boss caiu).
  if(t!==game.player && game.missionReplay){
    game.missionReplay.kills.push({x:Math.round(t.x),y:Math.round(t.y),boss:!!t.isBoss});
    if(t.isBoss) game.missionReplay.bossDeath={x:Math.round(t.x),y:Math.round(t.y)};
  }
  // PORTA TRANCADA: abater o portador do Keycard destrava a sala e
  // faz aparecer o loot garantido dentro dela (ver mapa.js).
  if(t.keycard && typeof unlockKeycardDoor==='function'){ unlockKeycardDoor(); }
  if(t===game.player){ gameOver(); return; }
  /* Clones da Fantasma variante / minions do Titã variante: morrem
     sem XP, pontos ou drop (não são farm) e sem disparar o fluxo de
     fim de área — quem manda no objetivo continua sendo o boss. Na
     Sobrevivência, a onda só limpa quando eles também caem. */
  if(fromPlayer && game.settings.shake!==false) requestHitStop(game,t.isBoss?HITSTOP_BOSS_MS:HITSTOP_KILL_MS,performance.now());
  if(fromPlayer) haptic(game,t.isBoss?'bossKill':'kill');
  if(t.isMinion){
    spawnParts(t.x,t.y,10,t.isDecoy?'#a78bfa':'#ffb020',240,420);
    feed(t.isDecoy?'👻 Clone dissipado':'👑 Minion eliminado');
    if(game.gameMode==='survival'){ checkSurvivalWaveClear(); updateHUD(); }
    return;
  }
  // Operador: cada abate corta 1,5s da recarga da granada.
  if(fromPlayer && game.player && game.player.hero==='operador' && game.player.abilityCd>0){
    game.player.abilityCd=operadorCdAfterKill(game.player.abilityCd);
  }
  // Contadores vitalícios + conquistas ligadas a abates
  game.lifetime.kills++; if(fromPlayer && game.missionStats) game.missionStats.kills++;
  if(t.isBoss){
    game.lifetime.bosses++;
    if(game.missionStats){ const srcs=Object.keys(game.missionStats.bossSources); if(srcs.length===1 && srcs[0]==='shotgun') unlockAchievement('escopeta'); }
    if(game.lifetime.bosses>=5) unlockAchievement('cacador');
  }
  persistRewards();
  if(t.isBoss){
    game.totalKills++; game.score+=600; sfx.kill(); feed('👑 BOSS ELIMINADO!  +600'); gainXp(150); game.floaters.push({x:t.x,y:t.y-30,txt:'+150 XP',ttl:1100,color:'#ffd27a'});
    const bh=document.getElementById('bossHud'); if(bh) bh.classList.remove('on');
    game.pickups.push(makePickup('medkit',t.x+18,t.y)); game.pickups.push(makePickup('ammo',t.x-18,t.y)); const bw=makePickup('weapon:'+t.weapon,t.x,t.y+20); bw.rarity=Math.random()<.45?'lendaria':'rara'; game.pickups.push(bw); // arma do boss: sempre Rara ou Lendária
    game.bossRef=null;
    if(game.gameMode==='survival'){
      showBanner('Boss eliminado!','A onda continua — limpe o resto');
      checkSurvivalWaveClear(); updateHUD(); return;
    }
    showBanner('Boss eliminado!','Área liberada — vá para a extração');
    openExtraction(); updateHUD(); return;
  }
  // ABATE SILENCIOSO: pelas costas (jogador fora do cone do bot) ou sem
  // nenhum outro bot em combate = bônus de pontos (x1,5) e XP extra,
  // com aviso no feed. Vale só para abates do jogador em bots comuns.
  let silent=false;
  if(fromPlayer && game.player){
    const toP=Math.atan2(game.player.y-t.y,game.player.x-t.x);
    const bcone=(typeof botCone==='function')?botCone(t):coneFor(t.weapon,false);
    const behind=Math.abs(angDiff(toP,t.angle))>bcone.half;
    const othersAlerted=game.bots.some(b=>!b.dead && b!==t && b.state==='engage');
    silent = (behind || !othersAlerted) && t._lastSrc!=='torreta'; // abate da torreta não é silencioso
  }
  if(silent){
    if(game.missionStats) game.missionStats.silentKills++;
    game.totalKills++; game.score+=150; sfx.kill(); feed('🤫 Abate Silencioso! +150 · XP extra'); gainXp(40); game.floaters.push({x:t.x,y:t.y-26,txt:'🤫 SILENCIOSO +40 XP',ttl:1000,color:'#7bf0a8'});
  } else {
    game.totalKills++; game.score+=100; sfx.kill(); feed('☠ Bot eliminado  +100'); gainXp(25); game.floaters.push({x:t.x,y:t.y-26,txt:'+25 XP',ttl:900,color:'#7dd7f5'});
  }
  // Esquadrão: vizinhos próximos são alertados da morte (abate
  // silencioso denuncia bem menos — ver aiOnBotKilled).
  if(typeof aiOnBotKilled==='function') aiOnBotKilled(t,fromPlayer,silent);
  // Áreas: limpar os bots da área atual abre o portão da próxima
  // (vale eliminação, resgate, coleta e Contrato; defesa já nasce
  // aberta e sobrevivência abre por onda).
  if(typeof checkZoneUnlocks==='function') checkZoneUnlocks();
  // drops
  const roll=Math.random();
  if(roll<.30) game.pickups.push(makePickup('ammo',t.x+rand(-14,14),t.y+rand(-14,14)));
  else if(roll<.42) game.pickups.push(makePickup('medkit',t.x,t.y));
  else if(roll<.50) game.pickups.push(makePickup('weapon:'+t.weapon,t.x,t.y));
  // Sobrevivência: onda limpa (sem boss vivo) abre a contagem p/ a próxima.
  if(game.gameMode==='survival'){ checkSurvivalWaveClear(); updateHUD(); return; }
  // Defesa de ponto: se a onda de atacantes acabar antes do tempo, vem reforço.
  if(game.missionType==='defend' && game.missionPhase==='clear'){
    const anyAlive=game.bots.some(b=>!b.dead);
    if(!anyAlive && game.defendTimer>0){
      feed('🛡️ Reforços inimigos a caminho do terminal!');
      for(const spec of reinforceComposition(game.mission)) spawnBot(spec, missionHpMult(game.mission), 1, 620, 'any');
      for(const b of game.bots){ if(!b.dead){ b.tx=game.defendPoint.x; b.ty=game.defendPoint.y; } }
    }
    updateHUD(); return;
  }
  // Resgate/Coleta: matar todos os bots NÃO chama boss — o objetivo é outro.
  if(game.missionType!=='elim'){ updateHUD(); return; }
  // Todos os bots comuns caíram? NÃO extrai ainda: o BOSS entra agora.
  // A extração só abre depois que o boss morre (ver branch isBoss acima).
  const commonAlive=game.bots.some(b=>!b.dead && !b.isBoss);
  if(!commonAlive && game.missionPhase==='clear' && !game.bossRef){
    showBanner('Área limpa...','Algo grande está vindo. Prepare-se!');
    feed('⚠ Todos os bots eliminados — o BOSS está vindo!');
    scheduleBossSpawn();
    game.missionPhase='bossIncoming';
  }
  updateHUD();
}
function defendSuccess(){
  if(game.missionPhase!=='clear') return;
  game.score+=300; gainXp(60); game.floaters.push({x:game.defendPoint.x,y:game.defendPoint.y-40,txt:'+60 XP · Terminal salvo!',ttl:1200,color:'#7bf0a8'});
  showBanner('🛡️ Terminal salvo!','Você segurou o ponto — vá para a extração');
  feed('🛡️ Defesa concluída! +300 pontos');
  sfx.extract();
  openExtraction();
}
function checkSurvivalWaveClear(){
  if(game.gameMode!=='survival'||game.state!=='play') return;
  if(game.survivalBetweenT>0) return;
  if(game.bots.some(b=>!b.dead)) return;
  game.survivalBetweenT=3.2; game.score+=150;
  if(game.survivalWave>game.survivalRecord.wave){ game.survivalRecord.wave=game.survivalWave; }
  if(game.totalKills>game.survivalRecord.kills) game.survivalRecord.kills=game.totalKills;
  if(Math.round(game.score)>game.survivalRecord.score) game.survivalRecord.score=Math.round(game.score);
  persistSurvivalRecord();
  /* Evolução contínua: onda limpa = próxima geração já vale na
     onda seguinte (e persiste na linhagem do aparelho). */
  { const gen=(typeof evolveBotsFromMatch==='function')?evolveBotsFromMatch():null;
    if(gen!==null) feed('🧬 Os bots evoluíram — geração '+gen+' na próxima onda'); }
  showBanner('🌊 Onda '+game.survivalWave+' limpa!','+150 · Respire: a próxima onda vem em instantes');
  feed('🌊 Onda '+game.survivalWave+' limpa! Recorde: onda '+game.survivalRecord.wave);
  refreshObjective();
}
/* ============ TIMERS PAUSÁVEIS (UI COSMÉTICA + GAMEPLAY) ============
   Mecanismo em engine/ui-timers.js (registro único, relógio
   injetável); o "porquê" está em docs/decisoes.md. Banner, killfeed,
   indicador/vinheta de dano, spawn do boss e game over seguram o
   tempo restante na pausa; no reset (troca de tela/missão) banner e
   feed são limpos e os de gameplay são cancelados. Timers de som
   NÃO passam por aqui. */
onUiTimersReset(()=>{ clearBanner(); clearFeed(); });
let _bossSpawnTimer=null;
let _gameOverTimer=null;
function scheduleBossSpawn(){
  cancelUiTimer(_bossSpawnTimer);
  _bossSpawnTimer=newUiTimer(()=>{ _bossSpawnTimer=null; if(game.state==='play' && game.missionPhase==='bossIncoming' && !game.bossRef) spawnBoss(); },1400,'gameplay');
}
function scheduleGameOver(){
  cancelUiTimer(_gameOverTimer);
  _gameOverTimer=newUiTimer(()=>{ _gameOverTimer=null; if(game.state==='play') gameOver(); },650,'gameplay');
}
let dmgDirTimer=null;
let _dmgVinTimer=null;
function showDamageDirection(){
  if(game.damageDirWorld===null||!game.player) return;
  const el=document.getElementById('dmgDir'); if(!el) return;
  const rel=game.damageDirWorld-game.player.angle; // 0 = na frente (direção da mira)
  el.style.transform='rotate('+rel+'rad)';
  el.classList.add('on');
  cancelUiTimer(dmgDirTimer);
  dmgDirTimer=newUiTimer(()=>{ dmgDirTimer=null; el.classList.remove('on'); },650);
}
function showHit(){ const h=document.getElementById('hitmark'); h.style.opacity=1; h.style.transition='none'; requestAnimationFrame(()=>{ h.style.transition='opacity .25s'; h.style.opacity=0; }); sfx.hit(); }
/* Timer do banner guardado: um banner novo cancela o anterior (antes,
   o timer do primeiro escondia o segundo antes da hora); na pausa o
   tempo restante é segurado (pauseUiTimers) e na troca de tela o
   pendente é cancelado via clearBanner()/resetUiTimers(). */
let _bannerTimer=null;
function clearBanner(){ cancelUiTimer(_bannerTimer); _bannerTimer=null; const b=document.getElementById('banner'); if(b) b.style.display='none'; }
function feed(txt){ const f=document.getElementById('killfeed'); const d=document.createElement('div'); d.className='kf'; d.textContent=txt; f.appendChild(d); d._t=newUiTimer(()=>d.remove(),2700); while(f.children.length>4){ const old=f.firstChild; cancelUiTimer(old._t); old.remove(); } }
/* Cancela os timers do feed e limpa a lista (troca de tela; na pausa
   os itens são SEGURADOS por pauseUiTimers, não limpos). */
function clearFeed(){ const f=document.getElementById('killfeed'); if(!f) return; for(const d of f.children){ cancelUiTimer(d._t); } f.replaceChildren(); }
function spawnParts(x,y,n,color,spd,life){ if(game.parts.length>240){ const ex=game.parts.splice(0,game.parts.length-240); for(const ep of ex) releasePart(ep); } for(let i=0;i<n;i++){ const a=rand(0,TAU),s=rand(spd*.3,spd); const p=obtainPart(); p.x=x; p.y=y; p.vx=Math.cos(a)*s; p.vy=Math.sin(a)*s; p.ttl=rand(life*.5,life); p.max=life; p.color=color; p.size=rand(1.5,3.4); game.parts.push(p); } }
function showBanner(h,p){ const b=document.getElementById('banner'); document.getElementById('bannerH').textContent=h; document.getElementById('bannerP').textContent=p; b.style.display='block'; cancelUiTimer(_bannerTimer); _bannerTimer=newUiTimer(()=>{ _bannerTimer=null; b.style.display='none'; },2400); }

/* ============ PLAYER ============ */
/* ============ DISPARO AUTOMÁTICO ============
   Igual ao Bullet Echo original: não há lanterna nem botão de tiro.
   O que existe é o CONE DE TIRO da arma equipada — ele é ao mesmo tempo
   o campo de visão e o campo de disparo, e muda com a arma: escopeta
   curta e larga, DMR estreita e comprida, e assim por diante. Quando um
   inimigo entra nesse cone (sem parede no meio), a arma dispara sozinha
   na cadência dela. Fora do cone, ninguém atira: nem você, nem os bots. */
function playerCone(){ const c=coneForBlend(game.player.weapon, game.player.aimBlend||0); const h=HEROES[game.selectedHero]; if(h){ c.range*=h.coneMult||1; c.half*=h.coneHalfMult||1; } if(hasModifier('dark')) c.range*=.78; return c; }
function enemyInView(b){
  if(!b || b.dead) return false;
  if(b.isBoss && b.cloakT>0 && dist(game.player,b)>110) return false; // Fantasma camuflada não é travada de longe
  if(losBlockedFull(game.player.x,game.player.y,b.x,b.y)) return false; // parede OU nuvem de vapor no caminho
  return targetInCone(game.player.x,game.player.y,game.player.angle,b.x,b.y,playerCone(),80);
}
function findAutoTarget(dt){
  let best=null, bestD=Infinity;
  const lince=game.player.hero==='lince';
  for(const b of game.bots){
    const inView=enemyInView(b);
    // Lince: inimigo dentro do cone fica marcado (2,5s após sair).
    // Aproveita a varredura que o tiro automático já faz — sem custo novo.
    if(lince) b.markT=linceMarkTick(b.markT||0, inView && !b.dead, (dt||0)*1000);
    if(inView){ const d=dist(game.player,b); if(d<bestD){ bestD=d; best=b; } }
  }
  return best;
}
function playerUpdate(dt){
  if(game.player && !game.player.dead && typeof shadowAt==='function'){
    const inSh=shadowAt(game.player.x,game.player.y);
    if(inSh && !game.player._inShadow) feed('🌑 Zona de sombra — bots te veem de mais perto');
    game.player._inShadow=inSh;
  }
  if(game.player.dead) return;
  if(game.spawnProt>0) game.spawnProt-=dt;
  if(game.player.rollCd>0)game.player.rollCd-=dt*1000; if(game.player.abilityCd>0)game.player.abilityCd-=dt*1000;
  if(game.player.shieldT>0)game.player.shieldT-=dt*1000; if(game.player.adrenT>0)game.player.adrenT-=dt*1000; if(game.player.camoT>0)game.player.camoT-=dt*1000;
  if(game.player.reloading>0){ game.player.reloading-=dt*1000; if(game.player.reloading<=0) finishReload(game.player); }
  const intent=getIntent(game.player,game.cam); // input/controls.js: intenção unificada (moveVec, aimAngle, aiming) — uma só chamada por frame
  game.player.aiming = intent.aiming;
  // Fechamento gradual do cone: o blend anda até 1 (mirando fechado) ou
  // volta a 0 na velocidade da arma — Mira Laser fecha bem mais rápido.
  { const target=game.player.aiming?1:0, rate=aimCloseRate(game.player)*dt;
    game.player.aimBlend = (game.player.aimBlend||0) + clamp(target-(game.player.aimBlend||0), -rate, rate); }
  // Disjuntor por toque: encostar num painel ligado desliga a ala por 12s
  for(const p of (typeof game.mapProps!=='undefined'?game.mapProps:[])){
    if(p.type==='breaker' && Math.hypot(p.x-game.player.x,p.y-game.player.y)<game.player.r+p.r+4) triggerBreaker(p,false);
  }
  const v=intent.moveVec;
  if(game.player.rollT>0){
    game.player.rollT-=dt; moveWithCollision(game.player,game.player.rollDirX*620*dt,game.player.rollDirY*620*dt); game.player.stepPhase+=dt*22;
    spawnParts(game.player.x,game.player.y,1,'#22d3ee',60,180);
  } else {
    const spd=game.player.speed*(game.player.aiming?.55:1)*(game.player.adrenT>0?1.45:1);
    moveWithCollision(game.player,v.x*spd*dt,v.y*spd*dt);
  }
  if(Math.hypot(v.x,v.y)>0.1){
    game.player.stepPhase+=dt*10;
    // Poeira de passo: 1 partícula minúscula a cada ~280ms de caminhada
    // (throttle por tempo, não por passo — sem gerar sem parar). Usa o
    // pool de partículas que já existe; some rápido, sem poluir.
    if(!game.player._dustT || performance.now()-game.player._dustT>280){ game.player._dustT=performance.now(); spawnParts(game.player.x,game.player.y,1,'#9aa7b8',26,320); }
  }
  // Muralha: parado (sem input e sem rolar) acumula tempo parado;
  // sem dano há 4s + parado há 1,5s, o colete regenera até 40.
  const movingNow=Math.hypot(v.x,v.y)>0.1||game.player.rollT>0;
  game.player._stillT=movingNow?0:(game.player._stillT||0)+dt;
  if(game.player.hero==='muralha'){
    game.player.armor=muralhaRegenTick(game.player.armor,dt,game._playT-(game.player._lastDmgT==null?-99:game.player._lastDmgT),game.player._stillT,hasModifier('novest'));
  }
  // Passos do jogador fazem barulho: bot perto investiga a área e
  // relata por rádio (raio curto; Furtivo e mirar fechado reduzem).
  if(movingNow && game.player.rollT<=0){
    game.player._stepNoiseT=(game.player._stepNoiseT||0)-dt;
    if(game.player._stepNoiseT<=0){ game.player._stepNoiseT=0.45; alertBots(game.player.x,game.player.y,stepHearingRadius(game.player.hero,game.player.aiming)); }
  }
  // Rastro cinético da Flecha: grava a posição a cada ~40ms durante a
  // Adrenalina ou o rolamento, no slot mais velho do anel (sem alocar).
  if(game.player.hero==='flecha' && (game.player.adrenT>0 || game.player.rollT>0)){
    const now=performance.now();
    if(now-(game.player._aiT||0)>=40){ game.player._aiT=now; const s=game.afterimages[game._aiNext]; game._aiNext=(game._aiNext+1)%game.afterimages.length; s.x=game.player.x; s.y=game.player.y; s.angle=game.player.angle; s.ttl=300; s.max=300; }
  }
  // mira: controls.js resolve joystick/mouse para um único ângulo
  const aimNow=intent.aimAngle;
  if(aimNow!==null) game.player.angle=aimNow;
  // tiro AUTOMÁTICO: inimigo no campo de visão = arma atirando sozinha.
  // Vale para TODAS as armas (inclusive pistola, escopeta e DMR, que eram
  // semiautomáticas no clique): quem limita o ritmo é a cadência (rof)
  // de cada uma, checada dentro de shoot(). Clique do mouse e empurrar a
  // alavanca direita até o fim NÃO atiram mais — só apontam a mira/cone.
  game.player.autoTarget=game.player.rollT>0?null:findAutoTarget(dt);
  if(game.player.autoTarget && game.player.autoTarget!==game.prevAutoTarget){ game.conePulseT=300; sfx.dry(); }
  game.prevAutoTarget=game.player.autoTarget;
  if(game.player.autoTarget){
    // Assistência de mira: com o alvo travado dentro do cone, o jogador
    // vira rápido na direção dele, para os disparos automáticos acertarem
    // o inimigo que entrou na visão (e não o ar ao lado dele).
    const toT=Math.atan2(game.player.autoTarget.y-game.player.y, game.player.autoTarget.x-game.player.x);
    game.player.angle+=clamp(angDiff(toT,game.player.angle),-dt*11,dt*11);
    shoot(game.player,true);
  }
  if(game.player.swapCd>0) game.player.swapCd-=dt*1000;
  // pickups de SUPRIMENTO (kit/colete/munição): encostar pega, como sempre.
  // ARMA no chão NÃO troca mais sozinha: vira candidata do botão TROCAR
  // (syncSwapButton) e só troca no toque — passar por cima não faz nada.
  let swapCand=null, swapCandD=Infinity;
  for(let i=game.pickups.length-1;i>=0;i--){ const p=game.pickups[i];
    const pd=Math.hypot(p.x-game.player.x,p.y-game.player.y);
    if(p.needLeave && pd>=80 && p.lockT<=0) p.needLeave=false; // arma recém-largada só vira candidata depois de se afastar DE VERDADE (nasce a 56px; limiar > 56)
    if(p.kind.startsWith('weapon:')){
      if(p.lockT<=0 && !p.needLeave && game.player.swapCd<=0 && pd<game.player.r+p.r+30 && pd<swapCandD){ swapCand=p; swapCandD=pd; }
      continue;
    }
    if(pd<game.player.r+p.r+4){ applyPickup(p); swapPop(game.pickups,i); } }
  if(game.swapCandidate!==swapCand){ game.swapCandidate=swapCand; syncSwapButton(); }
  // resgate: encostar no refém liberta; ele passa a seguir o jogador
  if(game.hostage && !game.hostage.rescued && Math.hypot(game.hostage.x-game.player.x,game.hostage.y-game.player.y)<game.player.r+game.hostage.r+6){
    game.hostage.rescued=true; sfx.pickup(); game.score+=150;
    feed('🧑 Refém libertado! Leve-o até a extração');
    showBanner('🧑 Refém livre!','Ele vai te seguir — chegue à extração COM ele');
    gainXp(40); openExtraction(); updateHUD();
  }
  // coleta de itens de inteligência
  for(const ci of game.collectItems){
    if(ci.taken) continue;
    if(Math.hypot(ci.x-game.player.x,ci.y-game.player.y)<game.player.r+ci.r+4){
      ci.taken=true; game.collectGot++; sfx.pickup(); game.score+=60;
      game.floaters.push({x:ci.x,y:ci.y-18,txt:'📦 Item '+game.collectGot+'/'+game.collectTotal,ttl:950,color:'#ffd27a'});
      feed('📦 Item de inteligência '+game.collectGot+'/'+game.collectTotal);
      if(game.collectGot>=game.collectTotal){ gainXp(50); showBanner('📦 Todos os itens!','Coleta completa — vá para a extração'); openExtraction(); }
      refreshObjective(); updateHUD();
    }
  }
  // extração (no resgate, só vale com o refém por perto)
  if(game.extract && Math.hypot(game.extract.x-game.player.x,game.extract.y-game.player.y)<game.extract.r){
    if(game.gameMode==='campaign' && game.missionType==='rescue' && game.hostage && game.hostage.rescued && Math.hypot(game.hostage.x-game.player.x,game.hostage.y-game.player.y)>120){
      if(!game.player._hostageWarnT || performance.now()-game.player._hostageWarnT>1800){ game.player._hostageWarnT=performance.now(); game.floaters.push({x:game.player.x,y:game.player.y-30,txt:'Traga o refém até aqui!',ttl:1000,color:'#ffb020'}); feed('🧑 O refém precisa estar com você na extração!'); }
    } else missionComplete();
  }
  // câmera
  game.cam.x=clamp(game.player.x-game.W/2,0,Math.max(0,game.WORLD.w-game.W)); game.cam.y=clamp(game.player.y-game.H/2,0,Math.max(0,game.WORLD.h-game.H));
  if(game.WORLD.w<game.W) game.cam.x=(game.WORLD.w-game.W)/2; if(game.WORLD.h<game.H) game.cam.y=(game.WORLD.h-game.H)/2;
  game.cam.shake*=Math.pow(.001,dt); if(game.cam.shake<.05)game.cam.shake=0;
}
/* Botão TROCAR contextual: aparece perto do polegar direito quando há
   uma arma no chão ao alcance, mostrando nome + raridade dela. Tocar
   troca (a atual cai no chão, como antes); sair de cima esconde. */
game.swapCandidate=null;
function syncSwapButton(){
  const btn=document.getElementById('btnSwap'); if(!btn) return;
  const p=game.swapCandidate;
  const show=!!(p && game.state==='play' && game.player && !game.player.dead);
  btn.classList.toggle('on',show);
  if(show){
    const rar=RARITIES[p.rarity||'comum']||RARITIES.comum;
    const label='⇄ TROCAR\n'+WEAPONS[p.weapon].name+(p.rarity&&p.rarity!=='comum'?' ★ '+rar.name:'');
    if(btn._swapLabel!==label){ btn._swapLabel=label; btn.textContent=label; btn.style.borderColor=rar.color; btn.setAttribute('aria-label','Trocar para '+WEAPONS[p.weapon].name+' ('+rar.name+')'); }
  }
}
function swapWeapon(){
  const p=game.swapCandidate;
  if(!p || game.state!=='play' || !game.player || game.player.dead) return;
  const i=game.pickups.indexOf(p); if(i<0){ game.swapCandidate=null; syncSwapButton(); return; }
  swapPop(game.pickups,i);
  game.swapCandidate=null;
  applyPickup(p); // mesma regra de sempre (raridade/acessório/munição), só muda o gatilho: o toque
  syncSwapButton();
}
function applyPickup(p){
  haptic(game,'pickup');
  sfx.pickup();
  spawnSpriteFx(game.spriteFx,'sparkle',game.player.x,game.player.y,{size:76,duration:440});
  if(p.kind==='medkit'){ if(game.player.hp>=game.player.maxhp) { game.floaters.push({x:p.x,y:p.y-18,txt:'VIDA CHEIA',ttl:900,color:'#8b9bb0'}); return; } game.player.hp=Math.min(game.player.maxhp,game.player.hp+40); feed('✚ Kit médico +40'); }
  else if(p.kind==='armor'){ if(hasModifier('novest')){ game.score+=50; game.floaters.push({x:p.x,y:p.y-18,txt:'🚫 SEM COLETE · +50',ttl:900,color:'#ffd27a'}); feed('🚫 Modificador Sem Colete: kit virou +50 pontos'); } else { game.player.armor=Math.min(100,game.player.armor+50); feed('🛡 Colete +50'); } }
  else if(p.kind==='ammo'){ if(game.player.reserve!==Infinity) game.player.reserve+=Math.round(getEffWeapon(game.player.weapon).mag*1.5); else game.player.mag=getEffWeapon(game.player.weapon).mag; feed('🎒 Munição recarregada'); }
  else if(p.kind.startsWith('weapon:')){
    const wk=p.weapon;
    if(wk!==game.player.weapon){
      const old=game.player.weapon, oldRarity=game.player.rarity||'comum', oldAtt=game.player.attachment||'none';
      game.pickups.push(makeDroppedWeapon(old, game.player.x, game.player.y, game.player.angle, oldRarity, oldAtt));
      game.player.weapon=wk; game.player.rarity=p.rarity||'comum'; game.player.attachment=p.attachment||'none'; const s=newWeaponState(wk); game.player.mag=s.mag; game.player.reserve=s.reserve; game.player.reloading=0; game.player.swapCd=700;
      const rr=RARITIES[game.player.rarity]||RARITIES.comum;
      const at=ATTACHMENTS[game.player.attachment]||ATTACHMENTS.none;
      feed('🔫 '+WEAPONS[wk].name+(game.player.rarity!=='comum'?' ★ '+rr.name:'')+(game.player.attachment!=='none'?(' · '+at.icon+' '+at.name):'')+' — '+WEAPONS[wk].coneDesc.toLowerCase());
    }
    else {
      // Mesmo TIPO de arma: se a do chão tem raridade MAIOR, você fica
      // com a melhor. Antes este ramo tratava qualquer arma igual como
      // munição e DESCARTAVA a do chão — pegar uma Lendária do mesmo
      // tipo da sua Rara (ex.: o fuzil do boss) fazia a Lendária sumir
      // e você continuava com a Rara.
      const tier={comum:0,rara:1,lendaria:2};
      const groundRarity=p.rarity||'comum', curRarity=game.player.rarity||'comum';
      if((tier[groundRarity]||0)>(tier[curRarity]||0)){
        game.player.rarity=groundRarity; if(p.attachment && p.attachment!=='none') game.player.attachment=p.attachment; const s=newWeaponState(wk); game.player.mag=s.mag; game.player.reloading=0; game.player.swapCd=700;
        const rr=RARITIES[groundRarity]||RARITIES.comum;
        feed('🔫 '+WEAPONS[wk].name+' ★ '+rr.name+' — raridade melhorada!');
      } else if(p.attachment && p.attachment!=='none' && (!game.player.attachment || game.player.attachment==='none')){
        game.player.attachment=p.attachment; const s=newWeaponState(wk); if(game.player.mag>s.mag) game.player.mag=s.mag; game.player.swapCd=700;
        const at=ATTACHMENTS[p.attachment]||ATTACHMENTS.none;
        feed('🔧 Acessório acoplado: '+at.icon+' '+at.name+' — '+at.desc);
      } else { game.player.reserve = game.player.reserve===Infinity?Infinity:game.player.reserve+WEAPONS[wk].mag; feed('🎒 Munição de '+WEAPONS[wk].name); }
    }
    if((game.player.rarity||'comum')==='lendaria') unlockAchievement('lendario');
  }
  game.score+=10; updateHUD();
}

/* ============ LOOP ============ */
/* ============ LOOP ============ */
/* update() dividido (antes eram ~130 linhas misturando timers, som,
   objetivos, balas e efeitos): cada parte virou uma função com um
   único assunto, chamada na MESMA ordem de antes — sem mudar
   comportamento. */
function updateTimers(dt){
  game._playT+=dt;
  if(game.missionStats) game.missionStats.time+=dt; // tempo da missão (pausa não conta: update só roda em play)
  // Tempo jogado por herói: soma ao vivo e grava a cada ~5s (se o
  // aparelho fechar no meio, perde no máximo esses segundos).
  if(game._runHero && game.player && !game.player.dead){
    recordHeroStat(game.heroStats, game._runHero, 'time', dt);
    game._heroStatsPersistT+=dt;
    if(game._heroStatsPersistT>=5){ game._heroStatsPersistT=0; persistHeroStats(); }
  }
  // REPLAY TÁTICO: amostra a posição do jogador ~1x por segundo.
  if(game.player && !game.player.dead && game.missionReplay){
    game.missionReplay.t+=dt;
    if(game.missionReplay.t>=1){ game.missionReplay.t=0; game.missionReplay.route.push({x:Math.round(game.player.x),y:Math.round(game.player.y)}); }
  }
  if(game.conePulseT>0) game.conePulseT-=dt*1000;
  for(let i=game.radiusFx.length-1;i>=0;i--){ game.radiusFx[i].ttl-=dt*1000; if(game.radiusFx[i].ttl<=0) swapPop(game.radiusFx,i); }
  for(const s of game.afterimages){ if(s.ttl>0) s.ttl-=dt*1000; } // rastro cinético: cada fantasma some em ~300ms
  // Nuvens de vapor: 8s bloqueando a visão dos dois lados, depois dissipam
  if(typeof game.steamClouds!=='undefined') for(let i=game.steamClouds.length-1;i>=0;i--){ game.steamClouds[i].ttl-=dt*1000; if(game.steamClouds[i].ttl<=0) swapPop(game.steamClouds,i); }
  if(typeof game.mapProps!=='undefined') for(const p of game.mapProps) p.bob+=dt*3;
}
let _hearEls=null;
/* Indicador de passos: getElementById cacheado (mesmo padrão do
   _hudText) — antes eram duas buscas no DOM por frame. */
function hearEls(){ if(!_hearEls) _hearEls={hi:document.getElementById('hearIndicator'),ht:document.getElementById('hearTxt')}; return _hearEls; }
function updateAudioCues(dt){
  // === Passos audíveis + indicador de proximidade ===
  // Bot andando perto faz som mesmo FORA do cone; o indicador mostra
  // a direção geral. Bot parado ou morto não faz barulho.
  if(game.player && !game.player.dead){
    let nearest=null, nearestD=Infinity, nearestDx=0;
    for(const b of game.bots){
      if(b.dead) continue;
      const d=Math.hypot(b.x-game.player.x,b.y-game.player.y);
      // passo = a fase do andar cruzou um pico (ele realmente se moveu)
      const sp=Math.sin(b.stepPhase||0);
      if(b._prevStepSin===undefined) b._prevStepSin=sp;
      const stepped = (b._prevStepSin<=0 && sp>0) || (b._prevStepSin>=0 && sp<0);
      b._prevStepSin=sp;
      if(stepped && d<390){
        const vol=clamp(1-d/390,0,1); const pan=clamp((b.x-game.player.x)/300,-1,1);
        playFootstep(.04+vol*.30, pan);
        if(d<340) game.footstepRipples.push({x:b.x,y:b.y,r:8,ttl:520,max:520});
        // Poeira de passo do bot: 1 partícula por bot a cada ~420ms, só
        // quando ele está perto o bastante para ser ouvido.
        if(!b._dustT || performance.now()-b._dustT>420){ b._dustT=performance.now(); spawnParts(b.x,b.y,1,'#9aa7b8',24,300); }
      }
      if(d<nearestD){ nearestD=d; nearest=b; nearestDx=b.x-game.player.x; }
    }
    const {hi,ht}=hearEls();
    if(hi && ht){
      const inView = nearest ? enemyInView(nearest) : false;
      if(nearest && nearestD<300 && !inView && game.state==='play'){
        const dir = Math.abs(nearestDx)<40 ? 'bem perto de você' : (nearestDx<0?'à sua esquerda':'à sua direita');
        const prox = nearestD<110?'MUITO perto':nearestD<200?'perto':'se aproximando';
        ht.textContent='Passos '+prox+' — '+dir;
        hi.classList.add('on');
      } else hi.classList.remove('on');
    }
    // === Caixas de loot: encostar abre ===
    for(const c of game.lootCrates){
      if(c.opened) continue; c.bob+=dt*3;
      if(Math.hypot(c.x-game.player.x,c.y-game.player.y)<game.player.r+c.r+6) openLootCrate(c);
    }
  }
  for(let i=game.footstepRipples.length-1;i>=0;i--){ const r=game.footstepRipples[i]; r.ttl-=dt*1000; r.r+=dt*46; if(r.ttl<=0) swapPop(game.footstepRipples,i); }
}
function updateMissionTimers(dt){
  // Modificador Sem Colete: colete fica zerado a missão/onda inteira
  if(hasModifier('novest') && game.player && game.player.armor>0) game.player.armor=0;
  // Sobrevivência: contagem entre ondas
  if(game.gameMode==='survival' && game.survivalBetweenT>0){
    game.survivalBetweenT-=dt;
    if(game.survivalBetweenT<=0 && game.state==='play' && game.player && !game.player.dead) spawnSurvivalWave();
  }
  // Defesa de ponto: cronômetro da defesa
  if(game.gameMode==='campaign' && game.missionType==='defend' && game.defendPoint && game.missionPhase==='clear' && game.state==='play'){
    game.defendTimer-=dt;
    if(game.defendTimer<=0){ game.defendTimer=0; defendSuccess(); }
  }
  // Refém livre: segue o jogador de perto (e para se estiver colado)
  if(game.hostage && game.hostage.rescued && game.player && !game.player.dead){
    const hd=Math.hypot(game.player.x-game.hostage.x,game.player.y-game.hostage.y);
    if(hd>44){
      const ha=Math.atan2(game.player.y-game.hostage.y,game.player.x-game.hostage.x);
      game.hostage.x+=Math.cos(ha)*182*dt; game.hostage.y+=Math.sin(ha)*182*dt;
      game.hostage.angle=ha; game.hostage.stepPhase+=dt*11; collide(game.hostage);
    }
  }
  for(const ci of game.collectItems) ci.bob+=dt*3;
}
function updateBullets(dt){
  /* Grid do frame (physics.js): cada bala consulta só os bots e
     props próximos, em vez de varrer todos por bala. */
  dynBuild(game.bots, typeof game.mapProps!=='undefined'?game.mapProps:[]);
  // balas
  for(let i=game.bullets.length-1;i>=0;i--){ const bl=game.bullets[i];
    const prevX=bl.x, prevY=bl.y;
    bl.x+=bl.vx*dt; bl.y+=bl.vy*dt; bl.life-=dt*1000;
    let dead=bl.life<=0, hitWall=false;
    // Objetos táticos: tiro em tubulação/extintor solta o vapor; tiro no
    // disjuntor desliga a ala (o toque e o EMP do Lince fazem o mesmo).
    if(!dead && typeof game.mapProps!=='undefined'){
      /* Só os props próximos (grid do frame) — antes, TODOS por bala. */
      const near=dynNear(dynProps,bl.x,bl.y,48,_dynOut);
      for(const p of near){
        if(Math.hypot(p.x-bl.x,p.y-bl.y)<p.r+3){
          if(p.type==='steam'){ if(triggerSteam(p)) dead=true; }
          else if(p.type==='breaker'){ if(triggerBreaker(p,false)) dead=true; }
          if(dead) break;
        }
      }
    }
    if(!dead){
      // Cobertura destrutível (steel-siege): caixote tem hp e quebra,
      // abrindo linha de tiro/movimento. Parede continua indestrutível.
      for(let ci=game.crates.length-1;ci>=0;ci--){ const c=game.crates[ci];
        if(bl.x>c.x&&bl.x<c.x+c.w&&bl.y>c.y&&bl.y<c.y+c.h){
          dead=true; hitWall=true;
          spawnParts(bl.x,bl.y,4,'#c9a86a',90,300);
          damageCrate(ci,bl.dmg,bl.from==='p');
          break;
        }
      }
    }
    if(!dead){
      // Colisão com parede: projéteis rápidos (DMR/boss) testam o
      // SEGMENTO posição anterior -> atual contra as paredes (via grid
      // espacial em losBlocked) — numa queda de frame eles andam dezenas
      // de px por passo e o teste só do ponto final atravessava parede
      // fina (tunneling). Os demais mantêm o teste de ponto de sempre.
      dead = bl.fast ? losBlocked(prevX,prevY,bl.x,bl.y) : !!solidAt(bl.x,bl.y,2);
      if(dead) hitWall=true;
    }
    if(!dead){
      if(bl.from==='p'){ const near=dynNear(dynBots,bl.x,bl.y,48,_dynOut); for(const b of near){ if(!b.dead && Math.hypot(b.x-bl.x,b.y-bl.y)<b.r+3){ if(game.missionStats && !bl.turret) game.missionStats.hits++; damage(b,bl.dmg,true,bl.wk); dead=true; break; } } }
      else if(!game.player.dead && Math.hypot(game.player.x-bl.x,game.player.y-bl.y)<game.player.r+3){ game.damageDirWorld=Math.atan2(-bl.vy,-bl.vx); damage(game.player,bl.dmg,false,null,bl.owner); dead=true; }
    }
    if(dead){ if(bl.expl) explodeAt(bl.x,bl.y,bl.expl.r,bl.expl.dmg,bl.from==='p',bl.wk,bl.owner);
      // Poeira de impacto: bala que morre NA PAREDE solta poeira
      // cinza (3 partículas lentas); no alvo ou no fim do alcance,
      // continua a faísca amarela de antes.
      else if(hitWall) spawnParts(bl.x,bl.y,3,'#aab4c0',60,260);
      else spawnParts(bl.x,bl.y,2,'#ffd27a',90,140);
      swapPop(game.bullets,i); releaseBullet(bl); }
  }
}
function updateFx(dt){
  if(game.player && !game.player.dead){ if(!game.explored) game.explored=new Set(); revealAround(game.explored,game.player.x,game.player.y); }
  /* Poças de veneno da Víbora variante: dano por tick em quem pisar
     (rolar/escudo evitam o tick, via damage()). Vida curta e teto de
     poças em bot-ai.js — sem custo relevante por frame. */
  if(game.bossPools) for(let i=game.bossPools.length-1;i>=0;i--){ const pool=game.bossPools[i];
    pool.ttl-=dt*1000;
    if(pool.ttl<=0){ swapPop(game.bossPools,i); continue; }
    if(game.player && !game.player.dead && Math.hypot(game.player.x-pool.x,game.player.y-pool.y)<pool.r){
      pool.tickT-=dt*1000;
      if(pool.tickT<=0){ pool.tickT=500; damage(game.player,3.5*DIFFS[game.diffIdx].eDmg,false); }
    } else pool.tickT=0;
  }
  // Rastros de tiro: avançam na velocidade da bala e somem em ~70ms
  for(let i=game.tracers.length-1;i>=0;i--){ const t=game.tracers[i]; t.x+=t.vx*dt; t.y+=t.vy*dt; t.ttl-=dt*1000; if(t.ttl<=0) swapPop(game.tracers,i); }
  for(let i=game.parts.length-1;i>=0;i--){ const p=game.parts[i]; p.x+=p.vx*dt; p.y+=p.vy*dt; p.vx*=.92; p.vy*=.92; p.ttl-=dt*1000; if(p.ttl<=0){ swapPop(game.parts,i); releasePart(p); } }
  for(let i=game.flashes.length-1;i>=0;i--){ game.flashes[i].ttl-=dt*1000; if(game.flashes[i].ttl<=0) swapPop(game.flashes,i); }
  stepSpriteFx(game.spriteFx, dt*1000);
  if(game.decoys) for(let i=game.decoys.length-1;i>=0;i--){ const d=game.decoys[i];
    d.ttl-=dt*1000; d.pulseT-=dt*1000;
    if(d.pulses>0&&d.pulseT<=0){ d.pulses--; d.pulseT=900;
      alertBots(d.x,d.y,620); beep(1180,.09,.14,'square');
      game.footstepRipples.push({x:d.x,y:d.y,r:10,ttl:700,max:700}); }
    if(d.ttl<=0) swapPop(game.decoys,i); }
  for(let i=game.floaters.length-1;i>=0;i--){ game.floaters[i].ttl-=dt*1000; game.floaters[i].y-=22*dt; if(game.floaters[i].ttl<=0) swapPop(game.floaters,i); }
  for(const p of game.pickups){ p.bob+=dt*3; if(p.lockT>0) p.lockT-=dt*1000; }
  for(let i=game.grenades.length-1;i>=0;i--){ const g=game.grenades[i];
    if(g.enemyGrenade){
      // Granada do granadeiro: voo em arco até o ponto TELEGRAFADO
      // (tx,ty) — interpola a posição, o círculo de impacto é
      // desenhado pelos renderers durante preparação e voo.
      g.t+=dt*1000; const k=Math.min(1,g.t/g.dur);
      g.x=g.sx+(g.tx-g.sx)*k; g.y=g.sy+(g.ty-g.sy)*k; g.fuse=g.dur-g.t;
      if(k>=1){ explodeAt(g.tx,g.ty,g.blastR||92,g.dmg||34,false,null,g.owner); swapPop(game.grenades,i); }
      continue;
    }
    g.x+=g.vx*dt; g.y+=g.vy*dt; g.vx*=.96; g.vy*=.96; g.fuse-=dt*1000; if(solidAt(g.x,g.y,4)){ g.vx*=-.4; g.vy*=-.4; }
    if(g.fuse<=0){ explodeAt(g.x,g.y,105,g.fromPlayer?(g.dmg||95):38,g.fromPlayer,g.fromPlayer?'granada':null,g.owner); swapPop(game.grenades,i); } }}
/* Torreta Sentinela do Engenheiro: entidade única e estática.
   Aquisição de alvo em tick espaçado (120ms); entre ticks ela só
   gira para o alvo guardado e atira no ritmo dela, com projéteis do
   pool (sem alocação por frame nem textura nova — o desenho é
   primitiva reutilizada nos dois renderers). Só atira com linha de
   visão livre; o tiro faz barulho na posição dela (bots investigam
   a torreta, não o jogador). Dano conta como do jogador para
   pontos/XP, mas não entra na precisão nem vira abate silencioso. */
function updateTurret(dt){
  const t=game.turret; if(!t) return;
  t.ttl-=dt*1000;
  if(t.ttl<=0){ spawnParts(t.x,t.y,8,'#38bdf8',120,260); game.turret=null; feed('🤖 Torreta recolhida'); return; }
  t.scanT-=dt*1000;
  if(t.scanT<=0){
    t.scanT=0.12;
    let best=null,bestD=TURRET_RANGE;
    for(const b of game.bots){
      if(b.dead) continue;
      const d=Math.hypot(b.x-t.x,b.y-t.y);
      if(d<bestD && !losBlockedFull(t.x,t.y,b.x,b.y)){ bestD=d; best=b; }
    }
    t.target=best;
  }
  if(t.target && (t.target.dead || Math.hypot(t.target.x-t.x,t.target.y-t.y)>TURRET_RANGE+30)) t.target=null;
  if(t.cd>0) t.cd-=dt*1000;
  if(t.target){
    const want=Math.atan2(t.target.y-t.y,t.target.x-t.x);
    t.angle+=clamp(angDiff(want,t.angle),-dt*9,dt*9);
    if(t.cd<=0 && Math.abs(angDiff(want,t.angle))<0.12 && !losBlockedFull(t.x,t.y,t.target.x,t.target.y)){
      t.cd=TURRET_ROF;
      const bl=obtainBullet();
      bl.x=t.x+Math.cos(t.angle)*18; bl.y=t.y+Math.sin(t.angle)*18;
      bl.vx=Math.cos(t.angle)*1020; bl.vy=Math.sin(t.angle)*1020;
      bl.dmg=t.dmg*rand(.9,1.1); bl.from='p'; bl.wk='torreta'; bl.turret=true; bl.owner=null;
      bl.life=(TURRET_RANGE/1020)*1000; bl.expl=null; bl.fast=false;
      game.bullets.push(bl); spawnTracer(bl.x,bl.y,bl.vx,bl.vy,'p');
      game.flashes.push({x:t.x+Math.cos(t.angle)*20,y:t.y+Math.sin(t.angle)*20,r:70,ttl:50,max:50,angle:t.angle,cone:.5});
      alertBots(t.x,t.y,320);
      if(dist(t,game.player)<560) sfx.eshot(t.x,t.y);
    }
  }
}
function update(dt){
  updateTimers(dt);
  playerUpdate(dt);
  if(typeof aiTick==='function') aiTick(dt); // decisão de esquadrão (150ms)
  for(const b of game.bots) botUpdate(b,dt);
  updateTurret(dt);
  updateAudioCues(dt);
  updateMissionTimers(dt);
  updateBullets(dt);
  updateFx(dt);
}

/* ============ HUD / FLUXO ============ */
globalThis.$=id=>document.getElementById(id);

/* Recarga visual DENTRO dos botões ROLAR / HAB.: a .cd-fill sobe de
   baixo para cima conforme a recarga avança; enquanto enche o botão
   fica esmaecido (.is-charging) e, ao completar, volta à cor viva
   com brilho (.is-ready). Chamado todo frame no loop p/ animação suave. */
/* Escreve duas linhas num label (ícone + texto) sem HTML concatenado: só
   reconstrói o DOM quando a chave muda (dirty checking igual ao de
   antes — o ícone é constante e o texto é número/rótulo). */
function setLabel2(el,line1,line2){
  const key=line1+'\n'+line2;
  if(el._lk===key) return;
  el._lk=key;
  el.textContent='';
  el.appendChild(document.createTextNode(line1));
  el.appendChild(document.createElement('br'));
  el.appendChild(document.createTextNode(line2));
}
function syncCooldownButtons(){
  const dc=$('decoyCount'); if(dc){ const n=game.player?(game.player.decoysLeft||0):2; if(dc._n!==n){ dc._n=n; dc.textContent=n; } }
  const ab=ABILITIES[game.selectedAbility];
  const ba=$('btnAbility'), af=$('abilityFill'), al=$('abilityLabel');
  if(ba&&ab){
    const cd=game.player?game.player.abilityCd:0, ready=cd<=0;
    const prog=ready?1:clamp(1-cd/abilityCdTotal(),0,1);
    // dirty checking: style/classe/atributo só mudam quando o valor muda
    if(af){ const hs=(prog*100).toFixed(1)+'%'; if(af._lh!==hs){ af._lh=hs; af.style.height=hs; } }
    if(al) setLabel2(al,ab.icon,ready?'HAB.':Math.ceil(cd/1000)+'s');
    if(ba._rdy!==ready){ ba._rdy=ready; ba.classList.toggle('is-ready',ready); ba.classList.toggle('is-charging',!ready); }
    const aria='Habilidade especial: '+ab.name+(ready?' — pronta':' — recarregando '+(cd/1000).toFixed(1)+' segundos');
    if(ba._aria!==aria){ ba._aria=aria; ba.setAttribute('aria-label',aria); }
  }
  const br=$('btnRoll'), rf=$('rollFill'), rl=$('rollLabel');
  if(br){
    const cd=game.player?game.player.rollCd:0, rolling=!!(game.player&&game.player.rollT>0), ready=cd<=0;
    const prog=ready?1:clamp(1-cd/rollCdTotal(),0,1);
    if(rf){ const hs=(prog*100).toFixed(1)+'%'; if(rf._lh!==hs){ rf._lh=hs; rf.style.height=hs; } }
    if(rl) setLabel2(rl,'⟲',rolling?'ROLANDO':ready?'ROLAR':(cd/1000).toFixed(1)+'s');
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
  if(!game.player)return;
  // Vida e colete: anéis em volta do joystick esquerdo + números
  const hpNow=Math.max(0,Math.ceil(game.player.hp)), arNow=Math.round(game.player.armor);
  const hpFrac=clamp(game.player.hp/game.player.maxhp,0,1), arFrac=clamp(game.player.armor/100,0,1);
  const hpRing=$('hpRing'), arRing=$('arRing');
  const hpStroke = game.settings.colorblind ? (game.player.hp<30 ? '#f59e0b' : '#38bdf8') : (game.player.hp<30 ? '#ff3b4e' : '#2ee06f');
  _hudStyle(hpRing,'strokeDashoffset',(HP_RING_C*(1-hpFrac)).toFixed(1));
  _hudStyle(hpRing,'stroke',hpStroke);
  _hudStyle(arRing,'strokeDashoffset',(AR_RING_C*(1-arFrac)).toFixed(1));
  if(game.settings.colorblind) _hudStyle(arRing,'stroke','#e879f9');
  _hudText('hpTxt',hpNow); _hudText('arTxt',arNow);
  _hudText('hpTxtPc',hpNow); _hudText('arTxtPc',arNow);
  _hudClass($('hpTxtPc'),'low',game.player.hp<30);
  _hudClass($('hpPill'),'low',game.player.hp<30);
  // Números dos anéis: só surgem quando vida/colete mudam (e somem ~1,6s depois)
  const vrEl=$('vitalsRing');
  if(game.lastVitalsHp===null || hpNow!==game.lastVitalsHp || arNow!==game.lastVitalsAr){
    game.lastVitalsHp=hpNow; game.lastVitalsAr=arNow; game.vitalsShownUntil=performance.now()+1600;
    if(vrEl && !vrEl.classList.contains('show-nums')) vrEl.classList.add('show-nums');
  } else if(performance.now()>game.vitalsShownUntil){
    if(vrEl && vrEl.classList.contains('show-nums')) vrEl.classList.remove('show-nums');
  }
  const bossAlive=game.bossRef && !game.bossRef.dead;
  if(bossAlive){
    _hudStyle($('bossBar'),'width',clamp(game.bossRef.hp/game.bossRef.maxhp*100,0,100).toFixed(1)+'%');
    _hudText('bossHpTxt',Math.max(0,Math.ceil(game.bossRef.hp))+' HP');
  }
  refreshObjective();
  syncCooldownButtons();
  // Topo: só a miniatura da arma + contagem de balas (+ nome e raridade da arma).
  // A miniatura só é redesenhada quando arma/skin/raridade mudam de verdade.
  const rar=RARITIES[game.player.rarity||'comum']||RARITIES.comum;
  const thumbKey=game.player.weapon+'|'+(game.player.rarity||'comum')+'|'+game.selectedWeaponSkin;
  if(_hudC.thumb!==thumbKey){ _hudC.thumb=thumbKey; drawWeaponThumb($('wThumb'),game.player.weapon); }
  const rt=$('rarityTxt'); if(rt){ _hudText('rarityTxt',WEAPONS[game.player.weapon].name+' · '+rar.name); _hudStyle(rt,'color',rar.color); }
  const at=ATTACHMENTS[game.player.attachment||'none']||ATTACHMENTS.none;
  _hudText('attachTxt', game.player.attachment && game.player.attachment!=='none' ? (at.icon+' '+at.name) : '');
  const wt=$('wThumb'); if(wt) _hudStyle(wt,'borderColor',rar.color);
  _hudText('magTxt',game.player.mag);
  _hudText('resTxt',game.player.reserve===Infinity?'∞':game.player.reserve);
  _hudClass($('ammoBox'),'low', game.player.mag<=Math.ceil(getEffWeapon(game.player.weapon).mag*.25));
  _hudStyle($('reloadHint'),'display',game.player.reloading>0?'block':'none');
  // Mini-mapa ao vivo: redesenho no intervalo do HUD (200ms), não por frame
  if(typeof drawMinimap==='function') drawMinimap();
}
setInterval(()=>{ if(game.state==='play') updateHUD(); },200);

/* Publica a API deste módulo para os demais (telas, IA, renderer, controls)
   e arranca o loop principal (engine/loop.js: rAF + dt com clamp de 0.05 +
   pausa automática ao trocar de aba). */
Object.assign(globalThis,{heroStatEvent,finishReload,updateTurret,snapshotCarriedLoadout,decodeCarriedLoadout,makePlayer,newWeaponState,freeSpot,openExtraction,spawnMission,spawnSurvivalWave,startSurvivalGame,startDailyRun,clearDailyRun,refreshObjective,makePickup,makeDroppedWeapon,explodeAt,fireBossShot,fireBossProjectiles,doRoll,useAbility,throwDecoy,startReload,shoot,playerMoving,alertBots,damage,kill,defendSuccess,checkSurvivalWaveClear,showDamageDirection,showHit,feed,clearFeed,spawnParts,showBanner,clearBanner,scheduleBossSpawn,scheduleGameOver,playerCone,enemyInView,findAutoTarget,playerUpdate,applyPickup,swapWeapon,syncSwapButton,update,updateTimers,updateAudioCues,updateMissionTimers,updateBullets,updateFx,hearEls,syncCooldownButtons,updateHUD});
startLoop(update, draw);
