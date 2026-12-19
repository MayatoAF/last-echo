/* Last Echo — IA DOS BOTS (entities/bot-ai.js): máquina de estados
   (patrol/passeio, alert/investigação, engage/flanqueamento, recarga via
   startReload, e o comportamento próprio do Boss) + steering com sensores
   de quina (whiskers) e detector de travamento com unstuck. */
import { game } from '../store.js';
import { createBrain, tuningFor, queueReport, deliverReports, ageBrain,
  clusterSquads, assignSquad, observePlayer, adaptations, idealDistance, roleForBot } from './squad-ai.js';
import { ARCHETYPES, archetypeOf, BOT_SPEED_CAP, GRENADE, grenadierCanThrow, suspicionFillSeconds, SUSPICION_DECAY_PER_SEC, SHADOW_RANGE_MULT, SHADOW_SUSPICION_MULT, inShadowZone } from './archetypes.js';
import { buildFlowField, sampleFlow, FLOW_CELL, FLOW_REBUILD_MS } from './flow-field.js';
import { leadFactor, leadPoint } from './lead.js';
import { shouldRout, isWavering } from './morale.js';
import { traitOf, pickFromLineage } from './evolved-traits.js';
import { bossEncounterFor, bossHpFor, shouldEnterPhase2, TELEGRAPH_MS,
  summonCountFor, summonCapFor, SHOCKWAVE, inShockwaveBand, VENOM, BOSS_HIT_DMG } from './bosses.js';

/* ============ IA DE ESQUADRÃO: ligação com o jogo ============
   A lógica pura (rádio, formação, aprendizado) vive em squad-ai.js;
   aqui fica o tick espaçado (decisão a cada 150ms, não todo frame),
   a observação do jogador e os eventos (tiro ouvido, morte). O
   estado da missão vive em game.ai e zera a cada spawnMission. */
let _aiNextId=1;
game.ai=createBrain(game.diffIdx||1);
function resetSquadAI(){ game.ai=createBrain(game.diffIdx||1); game.flowField=null; }
function aiBrain(){ if(!game.ai) resetSquadAI(); return game.ai; }

/* Tiro do jogador ouvido (alertBots em jogo.js delega para cá): quem
   está dentro do raio de audição (silenciador já reduz) investiga a
   posição APROXIMADA do tiro e relata por rádio com atraso — a
   informação se espalha por proximidade, não pelo mapa todo. */
/* Bot numa área ainda BLOQUEADA está selado pelo portão: não ouve
   tiro, não recebe alerta de morte/rádio e não forma esquadrão com
   quem está fora — ele só entra no jogo quando a área abre. */
function botSealed(b){
  return !!(b && typeof b.zone==='number' && game.zones && game.zones[b.zone] && !game.zones[b.zone].unlocked);
}
function aiHearShot(x,y,r){
  const brain=aiBrain(), tun=tuningFor(brain.diffIdx);
  for(const b of game.bots){
    if(b.dead||b.isBoss||b.isMinion||botSealed(b)) continue;
    const d=Math.hypot(b.x-x,b.y-y);
    if(d>=r) continue;
    if(b.state==='engage'){ b.alertT=Math.max(b.alertT,3000); continue; }
    if(b.intel && b.intel.kind==='heard' && brain.t-b.intel.t<800){ b.alertT=Math.max(b.alertT,4000); continue; }
    const ja=rand(0,TAU), jd=rand(0,tun.jitter)*(0.4+0.6*(d/r));
    const ix=x+Math.cos(ja)*jd, iy=y+Math.sin(ja)*jd;
    b.intel={x:ix,y:iy,conf:0.55,t:brain.t,kind:'heard'};
    b.lastSeen={x:ix,y:iy}; b.state='alert'; b.alertT=4000; b.waitT=Math.max(b.waitT||0,900);
    queueReport(brain,b,ix,iy,0.5,'heard');
  }
}

/* Bot comum morto: vizinhos próximos são alertados. Abate silencioso
   só denuncia o corpo para quem está bem perto; abate normal revela
   a direção aproximada do tiro fatal. Mortes recentes alimentam a
   decisão de recuo do esquadrão. */
function aiOnBotKilled(t,fromPlayer,silent){
  const brain=aiBrain(), tun=tuningFor(brain.diffIdx);
  brain.recentDeaths.push(brain.t);
  if(!fromPlayer||!game.player) return;
  const radius=silent?190:520;
  const bx=silent?t.x:game.player.x, by=silent?t.y:game.player.y;
  for(const b of game.bots){
    if(b.dead||b.isBoss||b.isMinion||b===t||botSealed(b)) continue;
    if(Math.hypot(b.x-t.x,b.y-t.y)>radius) continue;
    const ja=rand(0,TAU), jd=silent?rand(0,40):rand(0,tun.jitter);
    const ix=bx+Math.cos(ja)*jd, iy=by+Math.sin(ja)*jd;
    if(b.state!=='engage'){
      b.intel={x:ix,y:iy,conf:silent?0.4:0.8,t:brain.t,kind:'death'};
      b.lastSeen={x:ix,y:iy}; b.state='alert'; b.alertT=Math.max(b.alertT||0,4200); b.waitT=Math.max(b.waitT||0,900);
    } else b.alertT=Math.max(b.alertT,3500);
  }
  queueReport(brain,t,bx,by,silent?0.35:0.75,'death');
}

/* Tick de decisão do esquadrão (150ms): envelhece/entrega rádio,
   observa hábitos do jogador (só com conhecimento dele), forma
   esquadrões e atribui papéis/pontos. Movimento e tiro continuam
   por frame em botUpdate, lendo b.ai. */
function aiTick(dt){
  const brain=aiBrain();
  brain.tickAcc=(brain.tickAcc||0)+dt;
  if(brain.tickAcc<0.15) return;
  const step=brain.tickAcc; brain.tickAcc=0;
  ageBrain(brain,game.bots,step*1000);
  deliverReports(brain,game.bots.filter(b=>!botSealed(b))); // rádio não atravessa portão fechado
  if(!game.player||game.player.dead) return;
  // Conhecimento atual: alguém em combate ou com informação fresca.
  let known=false, kx=0, ky=0, kn=0;
  for(const b of game.bots){
    if(b.dead||b.isBoss||b.isMinion||botSealed(b)) continue;
    if(b.state==='engage'||(b.intel&&brain.t-b.intel.t<2500)){ known=true; kx+=b.x; ky+=b.y; kn++; }
  }
  const p=game.player, prev=brain.sample;
  let fleeAngle=null;
  if(prev&&known&&kn>0){
    const vx=(p.x-prev.x)/step, vy=(p.y-prev.y)/step, spd=Math.hypot(vx,vy);
    if(spd>95){
      const ax=p.x-kx/kn, ay=p.y-ky/kn, al=Math.hypot(ax,ay)||1;
      if((vx*ax+vy*ay)/(spd*al)>0.35) fleeAngle=Math.atan2(vy,vx);
    }
  }
  observePlayer(brain,{
    known, x:p.x, y:p.y,
    weaponRange:(WEAPONS[p.weapon]||{}).range||430,
    rolledEvent:p.rollT>0&&!brain.prevRolling,
    hpFrac:p.maxhp?p.hp/p.maxhp:1, fleeAngle,
  },step*1000);
  brain.prevRolling=p.rollT>0;
  brain.sample={x:p.x,y:p.y};
  // Avisos únicos quando uma adaptação "liga" (feedback legível).
  const ad=adaptations(brain); brain.noted=brain.noted||{};
  const notes=[['camp',ad.camp>=0.55,'📻 Eles perceberam seu ponto — vão flanquear!'],
    ['roll',ad.roll>=0.75,'📻 Eles estão antecipando seu rolamento!'],
    ['short',ad.shortRange>=0.6,'📻 Eles recuaram: sua arma é de perto!'],
    ['flee',ad.flee>0,'📻 Eles vão cortar seu caminho de fuga!']];
  for(const [k,on,msg] of notes) if(on&&!brain.noted[k]){ brain.noted[k]=true; if(typeof feed==='function') feed(msg); }
  // Esquadrões e formação. Na defesa de ponto, quem não está em
  // combate continua indo ao terminal (comportamento próprio).
  const defendClear=game.gameMode==='campaign'&&game.missionType==='defend'&&game.missionPhase==='clear';
  const inSquad=new Set();
  for(const squad of clusterSquads(game.bots.filter(b=>!botSealed(b)))){
    if(defendClear&&!squad.some(b=>b.state==='engage')) continue;
    let target=null,bestT=-1;
    for(const b of squad) if(b.intel&&b.intel.t>bestT){ bestT=b.intel.t; target=b.intel; }
    if(!target){ let cx=0,cy=0; for(const b of squad){cx+=b.x;cy+=b.y;} target={x:cx/squad.length,y:cy/squad.length}; }
    assignSquad(brain,squad,target);
    for(const b of squad){ inSquad.add(b); b.ai.squadSize=squad.length; }
    // Separação suave: ninguém empilha no mesmo ponto.
    for(const b of squad){
      let sx=0,sy=0;
      for(const o of squad){
        if(o===b) continue;
        const dx=b.x-o.x, dy=b.y-o.y, d=Math.hypot(dx,dy);
        if(d>0.01&&d<68){ sx+=dx/d*(68-d)/68; sy+=dy/d*(68-d)/68; }
      }
      b._sepX=sx; b._sepY=sy;
    }
  }
  for(const b of game.bots) if(!inSquad.has(b)&&!b.isBoss&&!b.isMinion){ b.ai=null; b._sepX=0; b._sepY=0; }
}

/* Camuflagem do Furtivo ativada: quebra o contato do esquadrão.
   Relatos de rádio ainda não entregues são descartados e cada bot
   comum perde a informação (intel) e a última posição REAL — quem
   estava em combate/investigação passa a investigar o ponto onde o
   jogador sumiu, por tempo curto, e depois volta a patrulhar. O
   rádio não é desligado: relatos NOVOS (tiro ouvido, novo contato
   visual após a camuflagem) funcionam como sempre. Boss ignora. */
function aiBreakContact(x,y){
  const brain=aiBrain();
  brain.reports.length=0;
  for(const b of game.bots){
    if(b.dead||b.isBoss||b.isMinion) continue;
    // Preparação de granada em andamento é cancelada: o alvo sumiu.
    if(b.grenadeWindupT>0){ b.grenadeWindupT=0; b.grenadeCd=Math.max(b.grenadeCd||0,GRENADE.cancelCdMs); }
    b.intel=null;
    if(b.state==='engage'||b.state==='alert'){
      b.state='alert'; b.lastSeen={x:x,y:y};
      b.alertT=Math.min(Math.max(b.alertT||0,1800),2600);
      b.react=0;
    }
  }
}

/* Spawn de bot comum por ARQUÉTIPO (Frente 2): corpo (vida/raio/
   velocidade), arma e comportamento base vêm de archetypes.js;
   dificuldade e multiplicador da missão/onda escalam por cima.
   spec = {archetype, weapon} da composição (jogo.js). */
function spawnBot(spec,hpMult,speedMult,minDist,zone){
  const D=DIFFS[game.diffIdx];
  const arch=(spec&&ARCHETYPES[spec.archetype])?spec.archetype:'padrao';
  const def=archetypeOf(arch);
  const wk=(spec&&WEAPONS[spec.weapon])?spec.weapon:def.weapons[0];
  const s=freeSpot(minDist||560, zone);
  const hp=Math.round(rand(def.hp[0],def.hp[1])*D.eHp*(hpMult||1));
  const speed=Math.min(BOT_SPEED_CAP, rand(def.speed[0],def.speed[1])*D.eSpeed*(speedMult||1)*modifierSpeedMult());
  const b={x:s.x,y:s.y,r:def.r,hp:hp,maxhp:hp,angle:rand(0,TAU),
    archetype:arch, weapon:wk, mag:WEAPONS[wk].mag, reloading:0, lastShot:rand(0,400), burst:0, burstWait:0,
    state:'patrol', tx:s.x, ty:s.y, waitT:rand(0,1500), lastSeen:null, alertT:0, react:0, suspicion:0, intel:null, ai:null, radioT:0, markT:0, _aiId:_aiNextId++, _sepX:0, _sepY:0, strafe:Math.random()<.5?1:-1, strafeT:0,
    grenadeCd:rand(GRENADE.initialCdMs[0],GRENADE.initialCdMs[1]), grenadeWindupT:0, grenadeTx:0, grenadeTy:0,
    speed:speed, dead:false, stepPhase:rand(0,TAU),
    variant:randi(0,2), isMinion:false, isDecoy:false, zone:(typeof zone==='number'?zone:null), stuckT:0, targetT:0, lastPX:s.x, lastPY:s.y, sampleT:0, avoidT:0, avoidAng:0};
  /* Bots evoluídos: genoma sorteado da linhagem do aparelho
     (geração 0 = 3 personalidades base; depois evolui contra o
     jogador — dados.js/evolveBotsFromMatch). _evo* é o placar do
     bot pra fitness no fim da missão/onda. Desligado: sem traits,
     IA de sempre. */
  if(game.settings && game.settings.evolvedBots){
    b.traits=pickFromLineage(typeof getLineage==='function'?getLineage():null);
    b._evoDmg=0; b._evoCombatT=0; b._evoKilledPlayer=false; b._evoCounted=false;
  }
  game.bots.push(b); return b;
}

function spawnBoss(){
  /* Encontro resolvido pela lógica pura (bosses.js): campanha pelo
     número da missão, sobrevivência rotacionando a cada 5 ondas.
     Ciclo 2+ = VARIANTE (habilidade nova + nome próprio), ciclo 3+ =
     variante intensificada. A vida segue a fórmula de sempre. */
  const enc=bossEncounterFor(game.gameMode, game.mission, game.survivalWave);
  const def=enc.def, D=DIFFS[game.diffIdx];
  // Campanha/Contrato: o boss espera na área final (já desbloqueada
  // quando ele entra). Sobrevivência: nas áreas abertas da onda.
  const s=freeSpot(620, game.gameMode==='survival'?undefined:2);
  const hp=bossHpFor(def, enc.hpNumber, game.diffIdx);
  const b={x:s.x,y:s.y,r:23,hp:hp,maxhp:hp,angle:rand(0,TAU),weapon:def.weapon,mag:WEAPONS[def.weapon].mag,reloading:0,lastShot:0,burst:0,burstWait:0,
    state:'engage',tx:s.x,ty:s.y,waitT:0,lastSeen:{x:game.player.x,y:game.player.y},alertT:99999,react:0,intel:null,ai:null,radioT:0,markT:0,_aiId:_aiNextId++,strafe:1,strafeT:0,speed:def.speed*D.eSpeed,dead:false,stepPhase:0,variant:0,
    stuckT:0,targetT:0,lastPX:s.x,lastPY:s.y,sampleT:0,avoidT:0,avoidAng:0,isBoss:true,bossDef:def,
    bossCycle:enc.cycle, bossTier:enc.tier, displayName:enc.displayName,
    abilityCd:2400, variantCd:5200, actionCd:1400, abilityT:0, cloakT:0, shieldT:0, stunT:0,
    chargeDx:0, chargeDy:0, chargeKind:null, chargeChain:false,
    laserT:0, laserCd:2200, laserAng:0, laserChain:false,
    tele:null, phase2:false, _jugAlt:false};
  game.bots.push(b); game.bossRef=b; game.missionPhase='boss';
  const bh=document.getElementById('bossHud'); if(bh) bh.classList.add('on');
  document.getElementById('bossName').textContent='👑 '+enc.displayName; // epíteto já diz que é variante; banner anuncia
  document.getElementById('bossSub').textContent=def.special+' · '+def.abilityName+': '+def.desc+(enc.isVariant?(' '+def.variant.desc):'');
  showBanner(enc.isVariant?('⚠ BOSS VARIANTE: '+enc.displayName):('⚠ BOSS: '+def.name),
    enc.isVariant?(def.variant.abilityName+' — '+def.variant.desc):(def.special+' — elimine-o para liberar a extração!'));
  feed('👑 BOSS apareceu: '+enc.displayName+(enc.isVariant?' (variante do ciclo '+enc.cycle+')':''));
  if(!sfx.play('bossIntro',{volume:.9})){ beep(140,.35,.18,'sawtooth'); setTimeout(()=>beep(110,.4,.18,'sawtooth'),220); }
  updateHUD();
}

/* ============ TELEGRÁFIA PADRONIZADA DOS BOSSES (Frente 3) ============
   Todo golpe forte passa por startBossTele(): o boss PARA, a área de
   impacto fica desenhada (renderers, depois da escuridão — mesmo
   padrão visual para todos: área vermelha pulsante + anel âmbar
   fechando), o aviso sonoro/feed dispara, e só quando o tempo acaba
   o golpe executa (executeBossTele). A posição/direção fica TRAVADA
   no início: sair da área sempre escapa, rolar também. EMP durante a
   telegráfia cancela o golpe (janela de reação). Pausar segura o
   tempo restante porque o timer anda no dt do update (só em play). */
function bossWarn(txt){
  feed(txt);
  beep(880,.09,.12,'square'); setTimeout(()=>beep(880,.09,.12,'square'),240);
}
function startBossTele(b,kind,opts){
  const o=opts||{};
  b.tele={kind:kind, t:TELEGRAPH_MS[kind], total:TELEGRAPH_MS[kind],
    x:o.x!=null?o.x:b.x, y:o.y!=null?o.y:b.y, r:o.r||0, innerR:o.innerR||0,
    ang:o.ang!=null?o.ang:b.angle, len:o.len||0, width:o.width||0,
    half:o.half||0, points:o.points||null};
  b.angle=b.tele.ang;
  if(kind==='laser'||kind==='doubleLaser'){ b.laserT=b.tele.t; b.laserAng=b.tele.ang; }
  const msgs={
    charge:'⚠ '+b.displayName+' vai investir — saia do retângulo!',
    ram:'⚠ '+b.displayName+' vai investir com a placa — saia do retângulo largo!',
    laser:'🎯 Laser da Fantasma travado em você — role para o lado!',
    doubleLaser:'🎯 Segundo laser da Fantasma — role de novo!',
    dash:'🐍 A Víbora vai dar dash para o círculo — prepare-se!',
    doubleDash:'🐍 Segundo dash da Víbora — círculo marcado!',
    grenade:'💣 O Titã marcou os círculos — saia deles!',
    barrage:'💣 BARRAGEM do Titã — saia dos círculos em cruz!',
    shockwave:'🌋 Onda de choque vindo — cole nele ou saia do anel!',
    clones:'👻 Clones da Fantasma nascendo nos círculos!',
    venom:'🧪 Veneno vindo no círculo — não pise na poça!',
    summon:'👑 O Titã está chamando minions nos círculos!',
    doubleCharge:'⚠ Segunda investida do Bruto — saia do retângulo!',
    fan:'🛡️ Leque de supressão vindo — saia do setor!',
  };
  bossWarn(msgs[kind]||('⚠ '+b.displayName+' preparando um golpe!'));
  if(kind==='charge'||kind==='doubleCharge'||kind==='ram') beep(180,.25,.15,'sawtooth');
}
function bossMinionsAlive(decoy){
  return game.bots.filter(o=>!o.dead&&o.isMinion&&(decoy?o.isDecoy:!o.isDecoy)).length;
}
function spawnBossMinion(b,x,y,decoy){
  const spec=decoy?{archetype:'atirador',weapon:'dmr'}
    :(Math.random()<.5?{archetype:'rusher',weapon:'shotgun'}:{archetype:'padrao',weapon:'smg'});
  const m=spawnBot(spec,1,1,0);
  const f=freeNear(x,y,m.r); if(f){ m.x=f.x; m.y=f.y; } else { m.x=x; m.y=y; }
  m.isMinion=true; m.isDecoy=!!decoy; m.keycard=false;
  m.state='engage'; m.lastSeen={x:game.player.x,y:game.player.y}; m.alertT=99999; m.react=600;
  m.angle=Math.atan2(game.player.y-m.y,game.player.x-m.x);
  m.grenadeCd=99999;
  if(decoy){ m.hp=m.maxhp=46; m.speed=122; }
  spawnParts(m.x,m.y,10,decoy?'#a78bfa':'#ffb020',180,320);
  return m;
}
function executeBossTele(b){
  const tele=b.tele; b.tele=null; b.actionCd=900;
  const D=DIFFS[game.diffIdx], p=game.player;
  if(!p||p.dead) return;
  const kind=tele.kind;
  if(kind==='charge'||kind==='doubleCharge'||kind==='ram'){
    const speed=kind==='ram'?430:560;
    b.chargeDx=Math.cos(tele.ang); b.chargeDy=Math.sin(tele.ang); b.angle=tele.ang;
    b.chargeKind=kind; b.abilityT=Math.round((tele.len/speed)*1000);
    b.chargeChain=(kind==='charge'&&b.phase2);
    beep(140,.2,.16,'sawtooth');
  }
  else if(kind==='laser'||kind==='doubleLaser'){
    b.laserT=0; fireBossShot(b);
    if(kind==='laser'&&b.phase2){
      b.laserChain=true; b.actionCd=0;
      startBossTele(b,'doubleLaser',{ang:Math.atan2(p.y-b.y,p.x-b.x)});
    } else { b.laserChain=false; b.laserCd=b.phase2?3400:4200; }
  }
  else if(kind==='dash'||kind==='doubleDash'){
    b.x=tele.x; b.y=tele.y; collide(b);
    if(solidAt(b.x,b.y,b.r-2)){ const f=freeNear(b.x,b.y,b.r); if(f){b.x=f.x;b.y=f.y;} }
    b.angle=Math.atan2(p.y-b.y,p.x-b.x); b.burst=0; b.burstWait=0; b.react=99999;
    spawnParts(b.x,b.y,8,'#2ee06f',150,260);
    if(kind==='dash'&&b.phase2){
      b.actionCd=0;
      const a2=Math.atan2(p.y-b.y,p.x-b.x)+(b.strafe>0?-1.9:1.9);
      const lx=clamp(b.x+Math.cos(a2)*150,50,game.WORLD.w-50), ly=clamp(b.y+Math.sin(a2)*150,50,game.WORLD.h-50);
      const f2=freeNear(lx,ly,b.r);
      startBossTele(b,'doubleDash',{x:f2?f2.x:lx,y:f2?f2.y:ly,r:44,ang:Math.atan2(p.y-b.y,p.x-b.x)});
    }
  }
  else if(kind==='grenade'||kind==='barrage'){
    for(const pt of tele.points){
      game.grenades.push({x:b.x,y:b.y,tx:pt.x,ty:pt.y,sx:b.x,sy:b.y,t:0,dur:550,
        vx:0,vy:0,fuse:550,fromPlayer:false,r:7,blastR:105,
        dmg:Math.round(38*D.eDmg),enemyGrenade:true,owner:null}); // boss fora da evolução
    }
    beep(420,.1,.12);
  }
  else if(kind==='shockwave'){
    game.radiusFx.push({x:tele.x,y:tele.y,r:tele.r,ttl:460,max:460});
    spawnParts(tele.x,tele.y,22,'#ff7a45',380,520); noise(.3,.4,500);
    if(game.settings.shake!==false) game.cam.shake=Math.min(game.cam.shake+6,12);
    const d=Math.hypot(p.x-tele.x,p.y-tele.y);
    if(inShockwaveBand(d,tele.r)&&p.rollT<=0&&p.shieldT<=0){
      game.damageDirWorld=Math.atan2(tele.y-p.y,tele.x-p.x);
      damage(p,Math.round(BOSS_HIT_DMG.shockwave*D.eDmg),false);
    }
  }
  else if(kind==='clones'||kind==='summon'){
    for(const pt of tele.points) spawnBossMinion(b,pt.x,pt.y,kind==='clones');
    feed(kind==='clones'?'👻 Clones em campo — os translúcidos são os falsos!':'👑 Minions do Titã em campo!');
  }
  else if(kind==='venom'){
    if(!game.bossPools) game.bossPools=[];
    for(const pt of tele.points){
      game.bossPools.push({x:pt.x,y:pt.y,r:VENOM.r,ttl:VENOM.ttlMs,max:VENOM.ttlMs,tickT:0});
      spawnParts(pt.x,pt.y,14,'#2ee06f',200,420);
    }
    while(game.bossPools.length>4) game.bossPools.shift();
    noise(.2,.25,900);
  }
  else if(kind==='fan'){
    const angs=[]; for(let i=0;i<5;i++) angs.push(tele.ang-0.42+i*0.21);
    if(typeof fireBossProjectiles==='function')
      fireBossProjectiles(b,angs,Math.round(BOSS_HIT_DMG.fanBullet*D.eDmg),980,'rifle');
  }
}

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
    const x=clamp(b.x+Math.cos(a)*d,70,game.WORLD.w-70), y=clamp(b.y+Math.sin(a)*d,70,game.WORLD.h-70);
    if(solidAt(x,y,20)) continue;
    // caminho plausível: pontos intermediários não podem estar dentro de parede
    let ok=true;
    for(let t=.25;t<1;t+=.25){ if(solidAt(b.x+(x-b.x)*t, b.y+(y-b.y)*t, 14)){ ok=false; break; } }
    if(ok) return {x,y};
  }
  for(let i=0;i<40;i++){ const s=freeSpot(0, typeof b.zone==='number'?b.zone:undefined); if(!solidAt(s.x,s.y,20)) return s; }
  return {x:b.x,y:b.y};
}
function freeNear(x,y,r){
  if(!solidAt(x,y,r)) return {x,y};
  for(let d=24; d<=120; d+=16) for(let a=0;a<TAU;a+=Math.PI/6){
    const nx=clamp(x+Math.cos(a)*d,r,game.WORLD.w-r), ny=clamp(y+Math.sin(a)*d,r,game.WORLD.h-r);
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


/* Flow field (ideia do overrun, implementação própria em flow-field.js):
   reconstruído no máximo 3x/s a partir das últimas posições CONHECIDAS
   dos bots em engage/alert — nunca da posição real sem contato, e bot
   selado/patrulha não entra nem lê. Só substitui a direção quando o
   caminho reto ao alvo está bloqueado; com visão, nada muda. */
function ensureFlowField(){
  const now=aiBrain().t;
  const cur=game.flowField;
  if(cur && now>=cur.t && now-cur.t<FLOW_REBUILD_MS) return cur.field;
  const sources=[];
  for(const o of game.bots){
    if(o.dead||o.isBoss||botSealed(o)) continue;
    if(o.state!=='engage'&&o.state!=='alert') continue;
    const tp=o.intel||o.lastSeen;
    if(tp) sources.push({x:tp.x,y:tp.y});
  }
  const field=sources.length?buildFlowField({w:game.WORLD.w,h:game.WORLD.h,cell:FLOW_CELL,
    solid:(x,y)=>!!solidAt(x,y,15),sources}):null;
  game.flowField={t:now,field};
  return field;
}

function damageDefendPoint(dmg){
  if(!game.defendPoint||game.defendPoint.hp<=0||game.state!=='play') return;
  game.defendPoint.hp-=dmg;
  if(game.settings.shake!==false) game.cam.shake=Math.min(game.cam.shake+2,8);
  if(game.defendPoint.hp<=0){
    game.defendPoint.hp=0;
    spawnParts(game.defendPoint.x,game.defendPoint.y,30,'#ffb020',320,560); spawnParts(game.defendPoint.x,game.defendPoint.y,16,'#ff4658',240,460); noise(.35,.5,600);
    if(game.settings.shake!==false) game.cam.shake=Math.min(game.cam.shake+8,12);
    feed('💥 O terminal foi destruído!');
    showBanner('💥 Terminal destruído','A defesa falhou…');
    scheduleGameOver();
  }
  refreshObjective();
}

/* ============ IA DOS BOTS ============ */
/* Cone EFETIVO do bot: perto de um disjuntor desligado (12s), o alcance
   cai para 55% — é a janela tática que o sabotador abre. O vapor bloqueia
   a visão dos dois lados via losBlockedFull. */
function botCone(b){
  const cone=coneFor(b.weapon,false);
  if(typeof breakerSuppresses==='function' && breakerSuppresses(b.x,b.y)) cone.range*=0.55;
  // Zona de sombra: jogador dentro dela só é visto de mais perto
  // (boss não é enganado, como na camuflagem).
  if(!b.isBoss && game.player && inShadowZone(game.shadowZones,game.player.x,game.player.y)) cone.range*=SHADOW_RANGE_MULT;
  return cone;
}
function botSeesPlayer(b){
  // Camuflagem do Furtivo: bot comum não enxerga o jogador camuflado
  // (só de muito perto, <110px — mesma regra da Fantasma camuflada).
  // O boss não é enganado. Audição continua valendo (tiro quebra a
  // camuflagem; passos próximos ainda denunciam a área).
  if(game.player && game.player.camoT>0 && !b.isBoss && dist(b,game.player)>110) return false;
  // O bot só enxerga — e portanto só atira — com o jogador DENTRO do cone
  // de tiro da arma DELE: escopeta precisa chegar perto, DMR pega de longe
  // mas só numa faixa estreita. Sem lanterna, sem visão fora do cone.
  if(losBlockedFull(b.x,b.y,game.player.x,game.player.y)) return false;
  return targetInCone(b.x,b.y,b.angle,game.player.x,game.player.y,botCone(b),80);
}
function botUpdate(b,dt){
  if(b.dead) return;
  /* Fitness da evolução contínua: tempo em combate (engage). */
  if(b.traits && b.state==='engage') b._evoCombatT=(b._evoCombatT||0)+dt;
  const D=DIFFS[game.diffIdx];
  if(b.reloading>0){ b.reloading-=dt*1000; if(b.reloading<=0){ const need=WEAPONS[b.weapon].mag-b.mag, take=Math.min(need, 999); b.mag+=take; } }
  if(b.stunT>0){ b.stunT-=dt*1000;
    // EMP no meio da preparação: a granada NÃO sai (janela de reação).
    if(b.grenadeWindupT>0){ b.grenadeWindupT=0; b.grenadeCd=Math.max(b.grenadeCd||0,GRENADE.cancelCdMs); }
    // EMP durante a telegráfia do boss cancela o golpe forte.
    if(b.isBoss&&b.tele){ b.tele=null; b.laserT=0; b.chargeChain=false; b.actionCd=1600;
      b.abilityCd=Math.max(b.abilityCd||0,2200); b.variantCd=Math.max(b.variantCd||0,3000);
      if(b.bossDef&&b.bossDef.laser) b.laserCd=Math.max(b.laserCd||0,2600);
      feed('⚡ EMP cancelou o golpe do boss!'); }
    if(Math.random()<dt*8) spawnParts(b.x+rand(-10,10),b.y-12,1,'#22d3ee',60,200); return; }
  if(b.isBoss){
    if(b.cloakT>0)b.cloakT-=dt*1000; if(b.shieldT>0)b.shieldT-=dt*1000;
    const dp=dist(b,game.player);
    /* FASE 2 (Frente 3): abaixo de 50% de HP, UMA vez — transformação
       visível (cor/forma/tamanho nos renderers), +25% de velocidade,
       habilidades mais frequentes E um padrão de ataque novo próprio
       de cada boss (bossDef.phase2.pattern), sempre telegrafado. */
    if(shouldEnterPhase2(b.hp,b.maxhp,b.phase2)){
      b.phase2=true; b.speed*=1.25;
      b.abilityCd=Math.min(b.abilityCd,1200); b.variantCd=Math.min(b.variantCd,2400);
      showBanner('👑 '+b.displayName+' — FASE 2', b.bossDef.phase2.name+': '+b.bossDef.phase2.desc);
      feed('👑 '+b.displayName+' entrou na FASE 2 — '+b.bossDef.phase2.name+'!');
      const bs=document.getElementById('bossSub');
      if(bs) bs.textContent=b.bossDef.phase2.name+': '+b.bossDef.phase2.desc;
      spawnParts(b.x,b.y,24,b.bossDef.phase2Color,320,560);
      game.radiusFx.push({x:b.x,y:b.y,r:90,ttl:520,max:520});
      if(!sfx.play('horrorSting',{volume:.85})){ beep(220,.25,.16,'sawtooth'); setTimeout(()=>beep(330,.3,.16,'sawtooth'),180); }
    }
    /* Telegráfia em andamento: boss parado, mira/área travada. Só
       executa quando o tempo acaba (executeBossTele). */
    if(b.tele){
      b.tele.t-=dt*1000; b.angle=b.tele.ang;
      if(b.tele.kind==='laser'||b.tele.kind==='doubleLaser') b.laserT=Math.max(0,b.tele.t);
      if(b.tele.t<=0) executeBossTele(b);
      return;
    }
    /* Investida em andamento (Bruto/Juggernaut variante). */
    if(b.abilityT>0){
      const spd=b.chargeKind==='ram'?430:560;
      b.abilityT-=dt*1000; b.x+=b.chargeDx*spd*dt; b.y+=b.chargeDy*spd*dt; collide(b); b.stepPhase+=dt*16;
      const hitR=b.chargeKind==='ram'?54:44;
      if(game.player && !game.player.dead && dist(b,game.player)<hitR && game.player.rollT<=0 && game.player.shieldT<=0){
        game.damageDirWorld=Math.atan2(b.y-game.player.y,b.x-game.player.x);
        damage(game.player,Math.round((b.chargeKind==='ram'?BOSS_HIT_DMG.ram:BOSS_HIT_DMG.charge)*D.eDmg),false);
        b.abilityT=0; b.chargeChain=false;
      }
      if(b.abilityT<=0 && b.chargeChain && !game.player.dead){
        b.chargeChain=false;
        const a=Math.atan2(game.player.y-b.y,game.player.x-b.x);
        startBossTele(b,'doubleCharge',{ang:a,len:clamp(dist(b,game.player)+130,240,520),width:76});
      }
      return;
    }
    /* Cooldowns: fase 2 acelera a habilidade base (como sempre);
       variante e trava de ação têm relógio próprio para os golpes
       fortes não empilharem um atrás do outro. */
    b.abilityCd-=dt*1000*(b.phase2?1.8:1);
    b.variantCd-=dt*1000; b.actionCd-=dt*1000;
    if(b.bossDef.laser) b.laserCd-=dt*1000;
    if(!game.player.dead && b.actionCd<=0){
      const p=game.player, toP=Math.atan2(p.y-b.y,p.x-b.x);
      const los=!losBlockedFull(b.x,b.y,p.x,p.y);
      /* 1) Habilidade da VARIANTE (ciclo 2+), quando pronta. */
      if(b.bossTier>0 && b.variantCd<=0){
        const vk=b.bossDef.variant.ability;
        if(vk==='shockwave' && dp<320){
          b.variantCd=6200;
          startBossTele(b,'shockwave',{x:b.x,y:b.y,r:b.bossTier>=2?205:SHOCKWAVE.outerR,innerR:SHOCKWAVE.innerR,ang:toP});
          return;
        }
        if(vk==='clones' && dp<780 && bossMinionsAlive(true)<summonCapFor(b.bossTier)){
          b.variantCd=15000;
          const pts=[]; const n=summonCountFor(b.bossTier);
          for(let i=0;i<n;i++){ const a=toP+(i-(n-1)/2)*1.15;
            pts.push({x:clamp(b.x+Math.cos(a)*150,60,game.WORLD.w-60),y:clamp(b.y+Math.sin(a)*150,60,game.WORLD.h-60)}); }
          startBossTele(b,'clones',{points:pts,r:36,ang:toP});
          return;
        }
        if(vk==='ram' && dp>110 && dp<500 && los){
          b.variantCd=7000;
          startBossTele(b,'ram',{ang:toP,len:clamp(dp+140,280,560),width:b.bossTier>=2?128:112});
          return;
        }
        if(vk==='venom' && dp<520 && los){
          b.variantCd=7000;
          const pts=[{x:p.x,y:p.y}];
          if(b.bossTier>=2){ const a=rand(0,TAU);
            pts.push({x:clamp(p.x+Math.cos(a)*170,60,game.WORLD.w-60),y:clamp(p.y+Math.sin(a)*170,60,game.WORLD.h-60)}); }
          startBossTele(b,'venom',{points:pts,r:VENOM.r,ang:toP});
          return;
        }
        if(vk==='summon' && bossMinionsAlive(false)<summonCapFor(b.bossTier)){
          b.variantCd=15000;
          const pts=[]; const n=summonCountFor(b.bossTier);
          for(let i=0;i<n;i++){ const a=toP+Math.PI+(i-(n-1)/2)*1.3;
            pts.push({x:clamp(b.x+Math.cos(a)*170,60,game.WORLD.w-60),y:clamp(b.y+Math.sin(a)*170,60,game.WORLD.h-60)}); }
          startBossTele(b,'summon',{points:pts,r:36,ang:toP});
          return;
        }
      }
      /* 2) Laser da Fantasma (na fase 2 vira tiro duplo). */
      if(b.bossDef.laser && b.laserCd<=0 && dp<720 && los){
        b.state='engage';
        startBossTele(b,'laser',{ang:toP});
        return;
      }
      /* 3) Habilidade base (na fase 2, o padrão novo entra nela). */
      if(b.abilityCd<=0){
        const kind=b.bossDef.ability;
        if(kind==='charge' && dp<460 && dp>80 && los){
          b.abilityCd=3600;
          startBossTele(b,'charge',{ang:toP,len:clamp(dp+130,240,520),width:76});
          return;
        }
        if(kind==='cloak'){
          b.cloakT=3000; b.abilityCd=6500; b.actionCd=600;
          const t=pickPatrolTarget(b); const f=freeNear(t.x,t.y,b.r); if(f){b.x=f.x;b.y=f.y;}
          feed('👻 Fantasma sumiu!');
        }
        else if(kind==='shield'){
          /* Fase 2 do Juggernaut: alterna escudo e leque de supressão. */
          if(b.phase2 && b._jugAlt && dp<500 && los){
            b._jugAlt=false; b.abilityCd=5200;
            startBossTele(b,'fan',{ang:toP,len:460,half:0.46});
            return;
          }
          b._jugAlt=true; b.shieldT=2500; b.abilityCd=b.phase2?4200:6000; b.actionCd=600;
          feed('🛡️ Juggernaut levantou o escudo');
        }
        else if(kind==='dash' && dp<470){
          b.abilityCd=2300;
          const side=Math.random()<.5?1:-1; b.strafe=side;
          const a=toP+side*1.5;
          const lx=clamp(b.x+Math.cos(a)*150,50,game.WORLD.w-50), ly=clamp(b.y+Math.sin(a)*150,50,game.WORLD.h-50);
          const f=freeNear(lx,ly,b.r);
          startBossTele(b,'dash',{x:f?f.x:lx,y:f?f.y:ly,r:44,ang:toP});
          return;
        }
        else if(kind==='grenade' && dp>130 && dp<740){
          b.abilityCd=4600;
          let pts;
          if(b.phase2){ /* barragem em cruz ao redor do jogador */
            const base=rand(0,TAU); pts=[];
            for(let i=0;i<4;i++){ const a=base+i*Math.PI/2;
              pts.push({x:clamp(p.x+Math.cos(a)*98,60,game.WORLD.w-60),y:clamp(p.y+Math.sin(a)*98,60,game.WORLD.h-60)}); }
            startBossTele(b,'barrage',{points:pts,r:105,ang:toP});
          } else {
            const a=rand(0,TAU);
            pts=[{x:p.x,y:p.y},
              {x:clamp(p.x+Math.cos(a)*125,60,game.WORLD.w-60),y:clamp(p.y+Math.sin(a)*125,60,game.WORLD.h-60)}];
            startBossTele(b,'grenade',{points:pts,r:105,ang:toP});
          }
          return;
        }
      }
    }
  }
  const sees=botSeesPlayer(b);
  // Defesa de ponto: sem ver o jogador, o bot vai direto ao terminal e,
  // ao chegar perto, bate nele em vez de patrulhar sem rumo.
  if(game.gameMode==='campaign' && game.missionType==='defend' && game.defendPoint && game.missionPhase==='clear' && !sees && !b.isBoss){
    const dp2=Math.hypot(game.defendPoint.x-b.x,game.defendPoint.y-b.y);
    if(dp2<64){
      b.angle=Math.atan2(game.defendPoint.y-b.y,game.defendPoint.x-b.x);
      b.pointHitT=(b.pointHitT||0)+dt*1000;
      if(b.pointHitT>650){ b.pointHitT=0; damageDefendPoint(10); spawnParts(game.defendPoint.x+rand(-16,16),game.defendPoint.y+rand(-16,16),3,'#ffb020',120,220); }
      b.lastPX=b.x; b.lastPY=b.y; b.sampleT=0;
      return;
    }
    if(b.state==='patrol'||b.state==='alert'){ b.tx=game.defendPoint.x; b.ty=game.defendPoint.y; b.waitT=0; b.targetT=0; }
  }
  if(b.isBoss){ b.state='engage'; b.suspicion=1; b.lastSeen={x:game.player.x,y:game.player.y}; b.alertT=99999; b.react=(b.react||0)+dt*1000; }
  else if(sees && b.state!=='engage'){
    // Medidor de suspeita: contato visual novo enche por distância e
    // centro do cone; engage e rádio só em 100% (badge ? a partir de 35%).
    const cone=botCone(b), d=dist(b,game.player);
    const toP=Math.atan2(game.player.y-b.y,game.player.x-b.x);
    const angleFrac=cone.half>0?Math.abs(angDiff(toP,b.angle))/cone.half:0;
    const shadowMult=(!b.isBoss&&inShadowZone(game.shadowZones,game.player.x,game.player.y))?SHADOW_SUSPICION_MULT:1;
    b.suspicion=Math.min(1,(b.suspicion||0)+dt*traitOf(b,'suspicionMult')/(suspicionFillSeconds(d/cone.range,angleFrac)*shadowMult));
    b.lastSeen={x:game.player.x,y:game.player.y};
    if(b.suspicion>=1){ b.react=0; b.state='engage'; b.alertT=3500; }
  }
  else if(sees){
    // Dead reckoning (overrun): guarda a velocidade vista do jogador
    // para extrapolar a última posição quando perder contato.
    if(b._seenT!=null && aiBrain().t>b._seenT){
      const sdt=(aiBrain().t-b._seenT)/1000;
      const ivx=(game.player.x-b._seenX)/sdt, ivy=(game.player.y-b._seenY)/sdt;
      b._seenVx=b._seenVx==null?ivx:b._seenVx+(ivx-b._seenVx)*0.35;
      b._seenVy=b._seenVy==null?ivy:b._seenVy+(ivy-b._seenVy)*0.35;
    }
    b._seenX=game.player.x; b._seenY=game.player.y; b._seenT=aiBrain().t; b._dr=0;
    b.suspicion=1;
    b.state='engage'; b.lastSeen={x:game.player.x,y:game.player.y}; b.alertT=3500; b.react=(b.react||0)+dt*1000;
    // Rádio: relata a posição vista aos próximos (com atraso na
    // entrega — ver squad-ai.js). Throttle para não inundar a fila.
    if(b.state==='engage'){
      const brain=aiBrain();
      b.intel={x:game.player.x,y:game.player.y,conf:1,t:brain.t,kind:'seen'};
      b.radioT-=dt*1000;
      if(b.radioT<=0){ b.radioT=(b.archetype==='suporte'?550:900); queueReport(brain,b,game.player.x,game.player.y,1,'seen'); }
    }
  } else if(b.state==='engage'){
    // Sem visão: persegue para onde o jogador IA (metade da velocidade
    // vista, teto de 260px de extrapolação), não onde ele estava.
    if(b.lastSeen && (b._seenVx||b._seenVy) && (b._dr||0)<260){
      const step=Math.min(260-(b._dr||0), Math.hypot(b._seenVx,b._seenVy)*0.5*dt);
      const vl=Math.hypot(b._seenVx,b._seenVy)||1;
      b.lastSeen={x:clamp(b.lastSeen.x+b._seenVx/vl*step,40,game.WORLD.w-40),
                  y:clamp(b.lastSeen.y+b._seenVy/vl*step,40,game.WORLD.h-40)};
      b._dr=(b._dr||0)+step;
    }
    b.alertT-=dt*1000;
    b.react=Math.max(0,(b.react||0)-dt*600); // decai gradualmente ao perder visão
    if(b.alertT<=0){ b.state='alert'; b.react=0; }
  } else {
    b.react=0;
    b.suspicion=Math.max(0,(b.suspicion||0)-dt*SUSPICION_DECAY_PER_SEC);
  }

  /* GRANADEIRO (Frente 2): cooldown próprio; vendo o jogador a
     220–500px, entra em preparação telegrafada de 900ms PARADO
     (círculo no ponto alvo, aviso no feed/som) e só então lança —
     o ponto fica travado no início, sair do círculo sempre escapa.
     Um bombardeio por vez no mapa. A decisão pura é
     grenadierCanThrow (archetypes.js); o voo/explosão reusam
     game.grenades/explodeAt (jogo.js). */
  let grenadeHold=false;
  if(b.archetype==='granadeiro' && !b.isBoss){
    if(b.grenadeCd>0) b.grenadeCd-=dt*1000;
    if(b.grenadeWindupT>0){
      grenadeHold=true;
      b.grenadeWindupT-=dt*1000;
      if(b.grenadeWindupT<=0){
        b.grenadeWindupT=0; b.grenadeCd=GRENADE.cooldownMs;
        game.grenades.push({x:b.x,y:b.y,tx:b.grenadeTx,ty:b.grenadeTy,
          sx:b.x,sy:b.y,t:0,dur:GRENADE.flightMs,
          vx:0,vy:0,fuse:GRENADE.flightMs,fromPlayer:false,r:7,
          blastR:GRENADE.blastR,dmg:Math.round(GRENADE.dmg*D.eDmg),enemyGrenade:true,owner:b}); // dono p/ fitness
        if(dist(b,game.player)<620) beep(520,.09,.12);
      }
    } else if(grenadierCanThrow({archetype:b.archetype,sees:sees,suspicion:b.suspicion||0,engaged:b.state==='engage',dist:dist(b,game.player),
        cdMs:b.grenadeCd,windupMs:b.grenadeWindupT,stunned:b.stunT>0,dead:b.dead,
        playerDead:!game.player||game.player.dead,
        othersWindingUp:game.bots.filter(o=>o!==b&&!o.dead&&o.grenadeWindupT>0).length})){
      b.grenadeWindupT=GRENADE.windupMs;
      b.grenadeTx=game.player.x; b.grenadeTy=game.player.y; // ponto TRAVADO
      grenadeHold=true;
      feed('💣 Granadeiro preparando uma granada — saia do círculo!');
      beep(760,.1,.13,'square'); setTimeout(()=>beep(760,.1,.13,'square'),260);
    }
  }

  let mx=0,my=0,desired=null,aimDesired=null,moveTarget=null;
  if(b.state==='engage' && b.lastSeen){
    // Alvo do movimento: posição VISTA ou última conhecida (intel) —
    // sem visão, o bot persegue a informação, não o jogador real.
    const tp=sees?game.player:(b.intel||b.lastSeen); moveTarget=tp;
    const d=Math.hypot(tp.x-b.x,tp.y-b.y);
    desired=Math.atan2(tp.y-b.y,tp.x-b.x);
    // Aprendizado: rolamento frequente vira mira antecipada na
    // direção do rolamento (teto pelo nível aprendido; o disparo
    // continua exigindo o jogador dentro do cone).
    // Liderança parcial: mira no ponto previsto, movimento continua
    // radial ao jogador real. Boss e granadeiro fora (ponto travado
    // é o desenho deles); trava de disparo segue no jogador real.
    if(sees&&!b.isBoss&&b.archetype!=='granadeiro'&&(b._seenVx||b._seenVy)){
      const lp=leadPoint(b.x,b.y,game.player.x,game.player.y,b._seenVx||0,b._seenVy||0,
        (WEAPONS[b.weapon]||{}).speed, Math.min(1,leadFactor(game.diffIdx)*traitOf(b,'leadMult')));
      aimDesired=Math.atan2(lp.y-b.y,lp.x-b.x);
    }
    if(sees&&game.player.rollT>0&&!b.isBoss){
      const ad=adaptations(aiBrain());
      if(ad.roll>0.4) aimDesired=Math.atan2(game.player.y+game.player.rollDirY*120*ad.roll-b.y,
                                         game.player.x+game.player.rollDirX*120*ad.roll-b.x);
    }
    b.strafeT-=dt*1000; if(b.strafeT<=0){ b.strafe*=-1; b.strafeT=rand(600,1400)*traitOf(b,'strafePeriodMult'); }
    const ai=b.ai, coord=tuningFor(game.diffIdx).coord;
    const ideal = (ai?ai.ideal:idealDistance(roleForBot(b),b.weapon,null,b.archetype))*traitOf(b,'idealMult');
    if(ai&&(ai.order==='retreat'||ai.order==='intercept'||ai.order==='flank')&&ai.squadSize>1){
      // Ordens de esquadrão: ir ao ponto de formação (pinça/recuo/
      // interceptação), mirando no alvo enquanto se move.
      const fx=ai.tx-b.x, fy=ai.ty-b.y, fd=Math.hypot(fx,fy);
      if(fd>36){ mx=fx/fd; my=fy/fd; }
      else { mx=Math.cos(desired+Math.PI/2)*b.strafe*.4; my=Math.sin(desired+Math.PI/2)*b.strafe*.4; }
    } else if(ai&&ai.order==='hold'&&ai.squadSize>1){
      // Cobertura: segura a posição (só ajusta a distância) e atira.
      // Atirador segurando posição RECUA de verdade se o jogador cola.
      let radial = d>ideal+70?0.7 : d<ideal-70?(b.archetype==='atirador'&&d<340?-1.15:-0.7) : 0;
      mx=Math.cos(desired)*radial + Math.cos(desired+Math.PI/2)*b.strafe*.3*traitOf(b,'strafeMult');
      my=Math.sin(desired)*radial + Math.sin(desired+Math.PI/2)*b.strafe*.3*traitOf(b,'strafeMult');
    } else {
      // Radial por arquétipo: rusher quase não recua (cola), atirador
      // recua forte para manter os ~460px, o resto como sempre.
      const back = b.archetype==='rusher'?-0.35 : b.archetype==='atirador'?-1.15 : -0.8;
      // Kite em arco (overrun): atirador pressionado recua DE LADO,
      // não em linha reta para dentro da parede.
      const strafeAmt = b.archetype==='atirador' ? (d<ideal-50?0.95:0.35) : 0.55;
      let radial = d>ideal+50?1 : d<ideal-50?back*traitOf(b,'backMult') : 0;
      mx=Math.cos(desired)*radial + Math.cos(desired+Math.PI/2)*b.strafe*strafeAmt*traitOf(b,'strafeMult');
      my=Math.sin(desired)*radial + Math.sin(desired+Math.PI/2)*b.strafe*strafeAmt*traitOf(b,'strafeMult');
      // Puxão suave para o ponto de formação (não empilhar, manter arco).
      if(ai&&ai.squadSize>1){
        const fx=ai.tx-b.x, fy=ai.ty-b.y, fd=Math.hypot(fx,fy);
        if(fd>30){ mx+=fx/fd*0.55*coord; my+=fy/fd*0.55*coord; }
      }
    }
    if(b._sepX||b._sepY){ mx+=b._sepX*0.8; my+=b._sepY*0.8; }
    // atira — SÓ com o jogador dentro do cone da arma do bot (botSeesPlayer
    // já garante ângulo + alcance do cone; aqui é a trava final do disparo)
    if(!grenadeHold && !(b.routT>0) && sees && b.react>D.eReact*traitOf(b,'reactMult')*(hasModifier('fast')?0.55:1)*(isWavering(b.morale)?1.5:1) && targetInCone(b.x,b.y,b.angle,game.player.x,game.player.y,botCone(b),80) && !losBlockedFull(b.x,b.y,game.player.x,game.player.y)){
      if(b.burstWait>0){ b.burstWait-=dt*1000; }
      else { shoot(b,false); b.burst++; const w=WEAPONS[b.weapon], maxBurst=w.auto?randi(3,6):1; if(b.burst>=maxBurst){ b.burst=0; b.burstWait=rand(380,800)*traitOf(b,'burstPauseMult')/ (game.diffIdx===2?1.5:1); } }
    }
    if(b.mag===0) startReload(b);
  } else if(b.state==='alert' && b.lastSeen){
    // Investigação distribuída: em esquadrão, cada um vai ao seu
    // ponto do arco em torno da posição relatada (não empilham no
    // mesmo lugar); sozinho, vai direto ao ponto.
    const ai=b.ai;
    const gx=(ai&&ai.squadSize>1)?ai.tx:b.lastSeen.x; moveTarget={x:gx,y:(ai&&ai.squadSize>1)?ai.ty:b.lastSeen.y};
    const gy=(ai&&ai.squadSize>1)?ai.ty:b.lastSeen.y;
    desired=Math.atan2(b.lastSeen.y-b.y,b.lastSeen.x-b.x);
    const d=Math.hypot(gx-b.x,gy-b.y);
    if(d>40){ const ga=Math.atan2(gy-b.y,gx-b.x); mx=Math.cos(ga); my=Math.sin(ga); }
    else { // chegou e não achou: varre o cone de um lado ao outro
      // em vez de congelar olhando para o ponto vazio (overrun).
      b.waitT-=dt*1000; b.searchA=(b.searchA||0)+dt*1.6*(b.strafe||1);
      desired=Math.atan2(b.lastSeen.y-b.y,b.lastSeen.x-b.x)+Math.sin(b.searchA)*1.15;
      if(b.waitT<=0){ b.state='patrol'; b.waitT=0; } }
    if(b._sepX||b._sepY){ mx+=b._sepX*0.8; my+=b._sepY*0.8; }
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
  if(sees && b.state!=='engage' && (b.suspicion||0)>=0.35) desired=Math.atan2(game.player.y-b.y,game.player.x-b.x);
  if(grenadeHold){ mx=0; my=0; desired=Math.atan2(b.grenadeTy-b.y,b.grenadeTx-b.x); }
  // Moral zerada: foge do jogador por 4s sem atirar, depois volta
  // vacilante (45). Boss e rusher não fogem.
  if(b.morale==null) b.morale=100;
  if(b.routT>0){ b.routT-=dt*1000; if(b.routT<=0) b.morale=45; }
  else if(shouldRout(b.morale,b.isBoss,b.archetype)){
    b.routT=4000; feed('🏳️ Um inimigo quebrou e está fugindo!');
  }
  if(b.routT>0){
    const away=Math.atan2(b.y-game.player.y,b.x-game.player.x);
    mx=Math.cos(away); my=Math.sin(away); desired=away; aimDesired=null;
  } else if(b.state!=='engage') b.morale=Math.min(100,b.morale+dt*1.5);
  { const face=aimDesired!==null?aimDesired:desired; if(face!==null) b.angle+=clamp(angDiff(face,b.angle),-dt*4.2,dt*4.2); }
  if(b.avoidT>0) b.avoidT-=dt*1000;
  const ml=Math.hypot(mx,my);
  const wantsMove = ml>0.05 || b.avoidT>0;
  if(wantsMove){
    let vx=mx, vy=my;
    if(ml>0.05){ const l=Math.max(1,ml); vx=mx/l; vy=my/l; }
    else { vx=Math.cos(b.avoidAng); vy=Math.sin(b.avoidAng); }
    // Sem visão e com parede no caminho reto: segue o flow field até a
    // última posição conhecida em vez de deslizar na parede (whiskers
    // continuam como rede de segurança por cima).
    if(!sees && !b.isBoss && moveTarget && b.avoidT<=0 &&
       (b.state==='engage'||b.state==='alert') &&
       losBlockedFull(b.x,b.y,moveTarget.x,moveTarget.y)){
      const dir=sampleFlow(ensureFlowField(),b.x,b.y);
      if(dir){ vx=dir.x; vy=dir.y; }
    }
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


export { aiBreakContact, spawnBot, spawnBoss, startBossTele, executeBossTele, pickPatrolTarget, freeNear, steerAround, unstuckBot, damageDefendPoint, botSeesPlayer, botCone, botUpdate, resetSquadAI, aiTick, aiHearShot, aiOnBotKilled };
Object.assign(globalThis,{botSealed,aiBreakContact,spawnBot,spawnBoss,startBossTele,executeBossTele,pickPatrolTarget,freeNear,steerAround,unstuckBot,damageDefendPoint,botSeesPlayer,botCone,botUpdate,resetSquadAI,aiTick,aiHearShot,aiOnBotKilled});
