/* Last Echo — IA DOS BOTS (entities/bot-ai.js): máquina de estados
   (patrol/passeio, alert/investigação, engage/flanqueamento, recarga via
   startReload, e o comportamento próprio do Boss) + steering com sensores
   de quina (whiskers) e detector de travamento com unstuck. */
import { game } from '../store.js';

function spawnBot(wk,hpMult,speedMult,minDist){
  const D=DIFFS[game.diffIdx];
  const s=freeSpot(minDist||560);
  const hp=Math.round(rand(55,85)*D.eHp*(hpMult||1));
  const b={x:s.x,y:s.y,r:15,hp:hp,maxhp:hp,angle:rand(0,TAU),
    weapon:wk, mag:WEAPONS[wk].mag, reloading:0, lastShot:rand(0,400), burst:0, burstWait:0,
    state:'patrol', tx:s.x, ty:s.y, waitT:rand(0,1500), lastSeen:null, alertT:0, react:0, strafe:Math.random()<.5?1:-1, strafeT:0,
    speed:rand(105,130)*D.eSpeed*(speedMult||1)*modifierSpeedMult(), dead:false, stepPhase:rand(0,TAU),
    variant:randi(0,2), stuckT:0, targetT:0, lastPX:s.x, lastPY:s.y, sampleT:0, avoidT:0, avoidAng:0};
  game.bots.push(b); return b;
}

function spawnBoss(){
  const bn=(typeof game.gameMode!=='undefined' && game.gameMode==='survival')?game.survivalWave:game.mission;
  const def=bossForMission(bn), D=DIFFS[game.diffIdx];
  const s=freeSpot(620);
  const hp=Math.round(def.hp*(0.85+bn*0.14)* (game.diffIdx===0?0.8:game.diffIdx===2?1.25:1));
  const b={x:s.x,y:s.y,r:23,hp:hp,maxhp:hp,angle:rand(0,TAU),weapon:def.weapon,mag:WEAPONS[def.weapon].mag,reloading:0,lastShot:0,burst:0,burstWait:0,
    state:'engage',tx:s.x,ty:s.y,waitT:0,lastSeen:{x:game.player.x,y:game.player.y},alertT:99999,react:0,strafe:1,strafeT:0,speed:def.speed*D.eSpeed,dead:false,stepPhase:0,variant:0,
    stuckT:0,targetT:0,lastPX:s.x,lastPY:s.y,sampleT:0,avoidT:0,avoidAng:0,isBoss:true,bossDef:def,abilityCd:2600,abilityT:0,cloakT:0,shieldT:0,stunT:0,chargeDx:0,chargeDy:0,laserT:0,laserCd:2200,laserAng:0,phase2:false};
  game.bots.push(b); game.bossRef=b; game.missionPhase='boss';
  const bh=document.getElementById('bossHud'); if(bh) bh.classList.add('on');
  document.getElementById('bossName').textContent='👑 '+def.name+' — '+def.title;
  document.getElementById('bossSub').textContent=def.special+' · '+def.abilityName+': '+def.desc;
  showBanner('⚠ BOSS: '+def.name, def.special+' — elimine-o para liberar a extração!');
  feed('👑 BOSS apareceu: '+def.name);
  beep(140,.35,.18,'sawtooth'); setTimeout(()=>beep(110,.4,.18,'sawtooth'),220);
  updateHUD();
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
  for(let i=0;i<40;i++){ const s=freeSpot(0); if(!solidAt(s.x,s.y,20)) return s; }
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
    setTimeout(()=>{ if(game.state==='play') gameOver(); },650);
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
  return cone;
}
function botSeesPlayer(b){
  // O bot só enxerga — e portanto só atira — com o jogador DENTRO do cone
  // de tiro da arma DELE: escopeta precisa chegar perto, DMR pega de longe
  // mas só numa faixa estreita. Sem lanterna, sem visão fora do cone.
  if(losBlockedFull(b.x,b.y,game.player.x,game.player.y)) return false;
  return targetInCone(b.x,b.y,b.angle,game.player.x,game.player.y,botCone(b),80);
}
function botUpdate(b,dt){
  if(b.dead) return;
  const D=DIFFS[game.diffIdx];
  if(b.reloading>0){ b.reloading-=dt*1000; if(b.reloading<=0){ const need=WEAPONS[b.weapon].mag-b.mag, take=Math.min(need, 999); b.mag+=take; } }
  if(b.stunT>0){ b.stunT-=dt*1000; if(Math.random()<dt*8) spawnParts(b.x+rand(-10,10),b.y-12,1,'#22d3ee',60,200); return; }
  if(b.isBoss){
    if(b.cloakT>0)b.cloakT-=dt*1000; if(b.shieldT>0)b.shieldT-=dt*1000;
    b.abilityCd-=dt*1000*(b.phase2?1.8:1); // fase 2: habilidades com cooldown bem menor
    const dp=dist(b,game.player);
    // FASE 2: abaixo de 50% de HP o boss enfurece — mais rápido e com
    // habilidades mais frequentes. Acontece uma vez por boss.
    if(!b.phase2 && b.hp>0 && b.hp/b.maxhp<0.5){
      b.phase2=true; b.speed*=1.25; b.abilityCd=Math.min(b.abilityCd,1200);
      showBanner('👑 '+b.bossDef.name+' — FASE 2','Enfurecido! Mais rápido e com habilidades mais frequentes');
      feed('👑 '+b.bossDef.name+' entrou na FASE 2 — cuidado!');
      beep(220,.25,.16,'sawtooth');
    }
    // LASER DA FANTASMA (Boss Sniper): antes do tiro de DMR ela trava
    // um laser fino no jogador por ~1s — o tiro só sai depois, e o
    // laser é a chance de rolar para fora da linha. Enquanto mira, ela
    // fica parada e não usa outra habilidade nem atira normal.
    if(b.bossDef.laser){
      if(b.laserCd>0) b.laserCd-=dt*1000;
      if(b.laserT>0){
        b.laserT-=dt*1000; b.angle=b.laserAng; // mira travada na posição do início
        if(b.laserT<=0){ fireBossShot(b); b.laserCd=b.phase2?2800:4200; }
        return;
      }
      if(b.laserCd<=0 && !game.player.dead && dp<720 && !losBlockedFull(b.x,b.y,game.player.x,game.player.y)){
        b.laserT=1000; b.laserAng=Math.atan2(game.player.y-b.y,game.player.x-b.x);
        b.state='engage';
        showBanner('🎯 '+b.bossDef.name+' está mirando!','Laser travado — ROLE agora!');
        feed('🎯 Laser da Fantasma travado em você — role para o lado!');
        beep(1200,.08,.1,'square'); setTimeout(()=>beep(1200,.08,.1,'square'),300);
        return;
      }
    }
    if(b.abilityT>0){ // investida do Bruto em andamento
      b.abilityT-=dt*1000; b.x+=b.chargeDx*560*dt; b.y+=b.chargeDy*560*dt; collide(b); b.stepPhase+=dt*16;
      if(game.player && !game.player.dead && dp<44 && game.player.rollT<=0 && game.player.shieldT<=0){ game.damageDirWorld=Math.atan2(b.y-game.player.y,b.x-game.player.x); damage(game.player,22,false); b.abilityT=0; }
      return;
    }
    if(b.abilityCd<=0 && !game.player.dead){
      const kind=b.bossDef.ability;
      if(kind==='charge' && dp<430 && dp>70){ const a=Math.atan2(game.player.y-b.y,game.player.x-b.x); b.chargeDx=Math.cos(a); b.chargeDy=Math.sin(a); b.angle=a; b.abilityT=620; b.abilityCd=3400; showBanner('⚠ '+b.bossDef.name+' vai investir!','Role para o lado!'); beep(180,.2,.15,'sawtooth'); return; }
      if(kind==='cloak'){ b.cloakT=3000; b.abilityCd=6500; const t=pickPatrolTarget(b); const f=freeNear(t.x,t.y,b.r); if(f){b.x=f.x;b.y=f.y;} feed('👻 Fantasma sumiu!'); }
      else if(kind==='shield'){ b.shieldT=2500; b.abilityCd=6000; feed('🛡️ Juggernaut levantou o escudo'); }
      else if(kind==='dash'){ const a=Math.atan2(game.player.y-b.y,game.player.x-b.x)+(Math.random()<.5?1.5:-1.5); b.x+=Math.cos(a)*130; b.y+=Math.sin(a)*130; collide(b); if(solidAt(b.x,b.y,b.r-2)){const f=freeNear(b.x,b.y,b.r); if(f){b.x=f.x;b.y=f.y;}} b.abilityCd=2100; spawnParts(b.x,b.y,8,'#2ee06f',150,260); }
      else if(kind==='grenade'){ for(let gi=0;gi<2;gi++) game.grenades.push({x:b.x,y:b.y,vx:(game.player.x-b.x)*1.15+rand(-70,70),vy:(game.player.y-b.y)*1.15+rand(-70,70),fuse:780,fromPlayer:false,r:7}); b.abilityCd=4200; feed('💣 Titã lançou granadas! Saia daí!'); beep(420,.1,.12); }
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
  if(b.isBoss){ b.state='engage'; b.lastSeen={x:game.player.x,y:game.player.y}; b.alertT=99999; b.react=(b.react||0)+dt*1000; }
  else if(sees){
    if(b.state!=='engage') b.react=0; // reseta o tempo de reação a cada novo contato visual
    b.state='engage'; b.lastSeen={x:game.player.x,y:game.player.y}; b.alertT=3500; b.react=(b.react||0)+dt*1000;
  } else if(b.state==='engage'){
    b.alertT-=dt*1000;
    b.react=Math.max(0,(b.react||0)-dt*600); // decai gradualmente ao perder visão
    if(b.alertT<=0){ b.state='alert'; b.react=0; }
  } else {
    b.react=0;
  }

  let mx=0,my=0,desired=null;
  if(b.state==='engage' && b.lastSeen){
    const d=dist(b,game.player);
    desired=Math.atan2(game.player.y-b.y,game.player.x-b.x);
    b.strafeT-=dt*1000; if(b.strafeT<=0){ b.strafe*=-1; b.strafeT=rand(600,1400); }
    const ideal = b.weapon==='shotgun'?170 : b.weapon==='dmr'?430 : 280;
    let radial = d>ideal+50?1 : d<ideal-50?-0.8 : 0;
    mx=Math.cos(desired)*radial + Math.cos(desired+Math.PI/2)*b.strafe*.55;
    my=Math.sin(desired)*radial + Math.sin(desired+Math.PI/2)*b.strafe*.55;
    // atira — SÓ com o jogador dentro do cone da arma do bot (botSeesPlayer
    // já garante ângulo + alcance do cone; aqui é a trava final do disparo)
    if(sees && b.react>D.eReact*(hasModifier('fast')?0.55:1) && targetInCone(b.x,b.y,b.angle,game.player.x,game.player.y,botCone(b),80) && !losBlockedFull(b.x,b.y,game.player.x,game.player.y)){
      if(b.burstWait>0){ b.burstWait-=dt*1000; }
      else { shoot(b,false); b.burst++; const w=WEAPONS[b.weapon], maxBurst=w.auto?randi(3,6):1; if(b.burst>=maxBurst){ b.burst=0; b.burstWait=rand(380,800)/ (game.diffIdx===2?1.5:1); } }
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


export { spawnBot, spawnBoss, pickPatrolTarget, freeNear, steerAround, unstuckBot, damageDefendPoint, botSeesPlayer, botCone, botUpdate };
Object.assign(globalThis,{spawnBot,spawnBoss,pickPatrolTarget,freeNear,steerAround,unstuckBot,damageDefendPoint,botSeesPlayer,botCone,botUpdate});
