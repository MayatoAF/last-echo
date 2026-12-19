import { loadSettings, persistSettings, dbgWarn } from './systems/save.js'; // dbgWarn: erros de persistência viram warn em modo debug (le_debug='1')
import { rngNow } from './engine/rng.js';
import { game } from './store.js';
import { shotHearingRadius, abilityCdFor, abilityEffectMult, ABILITY_UPGRADE_MAX, ABILITY_UPGRADE_UNLOCK, normalizeHeroStats } from './systems/hero-rules.js';
import { BOSSES, bossForMission, bossEncounterFor } from './entities/bosses.js'; // definições/variantes/fase 2/telegráfia: lógica pura (Frente 3)
import { baseLineage, validateLineage, evolveLineage, fitnessOf } from './entities/evolved-traits.js'; // evolução contínua dos bots: lógica pura, persistência aqui
/* Last Echo — DADOS (módulo): setup da tela, helpers, configurações do
   aparelho, armas, raridades, habilidades, upgrades, heróis/XP, missões e
   recompensas (dados). A serialização/validação do localStorage vive em
   systems/save.js (schema v: 2) — daqui só se importa loadSettings e
   persistSettings. */
/* ============ SETUP ============ */
const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const dark = document.createElement('canvas'), dctx = dark.getContext('2d');
game.W=0; game.H=0; game.DPR=1;
/* Teto de resolução menor no celular (1.5x): menos overdraw, frame mais estável. */
function resize(){
  game.DPR=Math.min(devicePixelRatio||1, matchMedia('(pointer:coarse)').matches?1.5:2);
  // No navegador do celular (ex.: GitHub Pages no Chrome/Safari) a barra de
  // endereço aparece/some e MUDA a altura visível SEM mudar o layout: usar
  // só innerHeight dessincronizava canvas e HUD (HUD ancorado no rodapé do
  // layout, jogo na área visível). visualViewport é a área REALMENTE
  // visível — canvas, #app (via --app-h) e os dois joysticks passam a
  // medir a mesma tela.
  const vv=window.visualViewport;
  game.W=Math.round(vv?vv.width:innerWidth); game.H=Math.round(vv?vv.height:innerHeight);
  if(game.W<50||game.H<50){ game.W=innerWidth; game.H=innerHeight; }
  cv.width=game.W*game.DPR; cv.height=game.H*game.DPR; dark.width=game.W; dark.height=game.H; ctx.setTransform(game.DPR,0,0,game.DPR,0,0);
  document.documentElement.style.setProperty('--app-h',game.H+'px');
}
addEventListener('resize',resize);
if(window.visualViewport) window.visualViewport.addEventListener('resize',resize);
addEventListener('orientationchange',()=>setTimeout(resize,80));
resize();

const TAU=Math.PI*2;
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const angDiff=(a,b)=>{let d=(a-b)%TAU; if(d>Math.PI)d-=TAU; if(d<-Math.PI)d+=TAU; return d;};
/* rand/randi leem a fonte de rng.js: por padrão é Math.random; o
   Contrato Diário instala um gerador com seed durante o genMap. */
const rand=(a,b)=>a+rngNow()*(b-a);
const randi=(a,b)=>Math.floor(rand(a,b+1));

/* ============ CONFIGURAÇÕES + SAVES (neste aparelho) ============ */
game.settings=loadSettings({sound:true,shake:true,lightOn:true,difficulty:1,hudScale:1,coneOpacity:.55,stickScale:1,colorblind:false,vibration:true,minimap:true,evolvedBots:false});
game.pendingNextMission=null; game.pendingSaved=false;

/* ============ DADOS ============ */
const WEAPONS={
  pistol:{name:'Pistola P9', dmg:24, rof:270, mag:12, spread:2.6, auto:false, pellets:1, reload:950, reserve:Infinity, speed:980, kick:2, range:430, half:.46, coneDesc:'Cone médio e equilibrado'},
  smg:{name:'SMG Vetta', dmg:14, rof:88, mag:32, spread:5.2, auto:true, pellets:1, reload:1300, reserve:160, speed:1000, kick:1.2, range:360, half:.58, coneDesc:'Cone curto e bem aberto'},
  rifle:{name:'Fuzil AR-7', dmg:27, rof:135, mag:30, spread:3.1, auto:true, pellets:1, reload:1500, reserve:120, speed:1150, kick:2, range:500, half:.38, coneDesc:'Cone longo e fechado'},
  shotgun:{name:'Escopeta M870', dmg:11, rof:820, mag:6, spread:11, auto:false, pellets:7, reload:1900, reserve:36, speed:880, kick:6, range:250, half:.75, coneDesc:'Cone curto e largo'},
  dmr:{name:'DMR Longshot', dmg:72, rof:880, mag:5, spread:.6, auto:false, pellets:1, reload:1800, reserve:25, speed:1400, kick:5, range:680, half:.20, coneDesc:'Cone estreito e comprido'},
  dual:{name:'Pistolas Duplas V9', dmg:16, rof:140, mag:24, spread:4.6, auto:true, pellets:2, reload:1250, reserve:168, speed:1020, kick:1.4, range:430, half:.50, coneDesc:'Cone médio · dois canos ao mesmo tempo'},
  launcher:{name:'Lança-Granadas GL-6', dmg:14, rof:950, mag:4, spread:1.2, auto:false, pellets:1, reload:2200, reserve:16, speed:720, kick:6, range:540, half:.34, coneDesc:'Cone médio-fechado · projétil explosivo', expl:{radius:105,dmg:62}},
};
/* ============ RARIDADES DE ARMA ============
   Toda arma encontrada no chão (ou dropada) rola uma raridade que muda
   dano, pente, cadência e recarga ENQUANTO você a segura. A arma que
   você larga no chão guarda a raridade dela para quando pegar de volta. */
const RARITIES={
  comum:{name:'Comum',color:'#9fb2c8',dmg:1,mag:1,rof:1,reload:1},
  rara:{name:'Rara',color:'#2563eb',dmg:1.18,mag:1.2,rof:.94,reload:.92},
  lendaria:{name:'Lendária',color:'#ffb020',dmg:1.42,mag:1.35,rof:.86,reload:.85},
};
/* rollRarity/rollAttachment leem rngNow() (não Math.random direto):
   fora do Contrato Diário a fonte padrão É Math.random, então o
   comportamento não muda; dentro da geração das caixas de loot do
   contrato (spawnLootCrates com seed) eles viram determinísticos. */
function rollRarity(){ const r=rngNow(); return r<.10?'lendaria': r<.34?'rara':'comum'; }
/* ============ ACESSÓRIOS DE ARMA (attachments) ============
   Além da raridade, cada arma dropada pode vir com UM acessório.
   Ele fica gravado na arma (no chão, no HUD e no save via carriedLoadout)
   e muda comportamento real, sem trocar dano base nem cone sem linhas. */
const ATTACHMENTS={
  none:{id:'none',name:'Sem acessório',icon:'·',desc:'Arma de fábrica, sem acessório.'},
  silencer:{id:'silencer',name:'Silenciador',icon:'🔇',desc:'Disparos ouvidos a −60% de distância pelos bots.'},
  laser:{id:'laser',name:'Mira Laser',icon:'🔴',desc:'Cone fecha bem mais rápido ao mirar fechado (Shift).'},
  extmag:{id:'extmag',name:'Carregador Estendido',icon:'🎒',desc:'+35% de capacidade do pente.'},
  quick:{id:'quick',name:'Pente Rápido',icon:'⚡',desc:'Recarga 28% mais rápida.'},
};
function rollAttachment(){ const r=rngNow(); if(r<.48) return 'none'; const pool=['silencer','laser','extmag','quick']; return pool[Math.floor(rngNow()*pool.length)]; }
function attachmentOf(e){ if(!e) return ATTACHMENTS.none; const id=e.attachment||'none'; return ATTACHMENTS[id]||ATTACHMENTS.none; }
/* Raio de audição do tiro: silenciador ×0,4 (como sempre) e, para o
   Furtivo, ×0,55 adicional — os dois multiplicam (hero-rules.js). */
function hearingRadiusFor(e){ return shotHearingRadius(e && e.hero, e && e.attachment); }
/* Cone de tiro/visão de cada arma: range = alcance do cone (e das balas),
   half = metade do ângulo de abertura. Mirar fechado (Shift / alavanca
   direita parcial) alonga o cone e fecha o ângulo, como no original. */
function coneFor(key, aiming){
  const w=WEAPONS[key]||WEAPONS.pistol;
  let range=w.range, half=w.half;
  if(aiming){ range*=1.18; half*=.72; }
  return {range:range, half:half};
}
/* Cone com fechamento GRADUAL: blend 0 = cone aberto normal, 1 = mirar
   fechado completo. O jogador anima o blend em playerUpdate; a Mira
   Laser acelera essa animação (ver aimCloseRate). Sem linhas: continua
   sendo só a forma difusa de sempre, só muda o ritmo da transição. */
function coneForBlend(key, blend){
  const w=WEAPONS[key]||WEAPONS.pistol;
  const b=clamp(blend||0,0,1);
  return {range:w.range*(1+0.18*b), half:w.half*(1-0.28*b)};
}
function aimCloseRate(e){ return (e && e.attachment==='laser') ? 7.5 : 3.8; }
function targetInCone(ex,ey,angle,tx,ty,cone,closeR){
  const d=Math.hypot(tx-ex,ty-ey);
  if(d>cone.range) return false;
  if(d<(closeR||0)) return true; // bem do lado: sente a presença em qualquer direção
  const toT=Math.atan2(ty-ey,tx-ex);
  return Math.abs(angDiff(toT,angle))<cone.half;
}
const DIFFS=[
  {name:'Recruta', eHp:.75, eDmg:.6, eAcc:1.9, eSpeed:.85, eReact:520},
  {name:'Operador', eHp:1, eDmg:1, eAcc:1.25, eSpeed:1, eReact:340},
  {name:'Fantasma', eHp:1.25, eDmg:1.35, eAcc:.8, eSpeed:1.12, eReact:200},
];
game.diffIdx=(typeof game.settings!=='undefined' && typeof game.settings.difficulty==='number')? game.settings.difficulty : 1;
/* ============ HABILIDADES, UPGRADES E BOSSES ============ */
const ABILITIES={
  grenade:{name:'Granada Frag',icon:'💣',cd:11000,desc:'Arremessa uma granada na direção da mira: explosão com 95 de dano em área. Ótima contra grupos e o boss.'},
  shield:{name:'Escudo Tático',icon:'🛡️',cd:14000,desc:'Bolha invencível por 3 segundos. Ative no meio do tiroteio ou na investida do boss.'},
  emp:{name:'Pulso EMP',icon:'⚡',cd:15000,desc:'Onda que atordoa todos os bots (e o boss) num raio de 260 por 2,8s — eles param de andar e atirar.'},
  adren:{name:'Adrenalina',icon:'💉',cd:16000,desc:'Por 5s: +45% de velocidade e cadência de tiro muito mais rápida. Para limpar a sala ou fugir.'},
  camo:{name:'Camuflagem',icon:'🌫️',cd:18000,desc:'Some por 3,5s: os bots perdem você de vista e a última posição conhecida (investigam onde você sumiu). Atirar quebra a camuflagem; o boss não é enganado.'},
  turret:{name:'Torreta Sentinela',icon:'🤖',cd:20000,desc:'Posiciona uma torreta por 12s que atira sozinha no inimigo mais próximo com linha de visão (alcance 380). Uma por vez — usar de novo reposiciona.'},
};
game.selectedAbility=(game.settings && game.settings.ability && ABILITIES[game.settings.ability])?game.settings.ability:'grenade';
/* ============ HERÓIS, NÍVEL E XP ============
   Cada herói tem uma PASSIVA própria. XP vem de abates (+25), do boss
   (+150) e da missão cumprida (+80); subir de nível libera heróis,
   habilidades e trilhas de aprimoramento (campo unlock de cada um) e
   dá +4 de vida máxima por nível. */
const HEROES={
  operador:{name:'Operador',icon:'🎖️',unlock:1,hp:0,speedMult:1,armor:0,rollMult:1,coneMult:1,coneHalfMult:1,desc:'Equilibrado, sem bônus nem penalidade. Regra: cada abate corta 1,5s da recarga da Granada Frag.'},
  flecha:{name:'Flecha',icon:'💨',unlock:2,hp:-10,speedMult:1.16,armor:0,rollMult:.65,coneMult:1,coneHalfMult:1,desc:'Passiva: +16% de velocidade e rolamento 35% mais rápido. Regra: rolar CONCLUI a recarga em andamento. Custa −10 de vida máxima.'},
  muralha:{name:'Muralha',icon:'🧱',unlock:3,hp:45,speedMult:.93,armor:40,rollMult:1.15,coneMult:1,coneHalfMult:1,desc:'Passiva: +45 de vida máxima e começa cada missão com 40 de colete. Regra: parado e sem tomar dano há 4s, o colete regenera até 40. Custa −7% de velocidade e rolamento um pouco mais lento.'},
  lince:{name:'Lince',icon:'👁️',unlock:4,hp:0,speedMult:1,armor:0,rollMult:1,coneMult:1.15,coneHalfMult:1.14,desc:'Passiva: cone de tiro 15% mais longo e 14% mais aberto em TODAS as armas. Regra: inimigo dentro do cone fica MARCADO (colchetes) por 2,5s após sair dele.'},
  furtivo:{name:'Furtivo',icon:'🥷',unlock:6,hp:-5,speedMult:1.07,armor:0,rollMult:.85,coneMult:1,coneHalfMult:1,desc:'Passiva: os bots ouvem seus tiros e passos a −45% de distância (com silenciador, quase nada). +7% de velocidade. Custa −5 de vida máxima.'},
  engenheiro:{name:'Engenheiro',icon:'🛠️',unlock:8,hp:10,speedMult:.97,armor:20,rollMult:1.05,coneMult:1,coneHalfMult:1,desc:'Passiva: +10 de vida máxima e começa cada missão com 20 de colete — a torreta segura a posição enquanto você flanqueia. Custa −3% de velocidade.'},
};
game.selectedHero='operador';
/* Habilidade FIXA de cada herói — não se escolhe mais: trocar o herói
   troca a habilidade junto. */
const HERO_ABILITY={operador:'grenade', flecha:'adren', muralha:'shield', lince:'emp', furtivo:'camo', engenheiro:'turret'};
const HERO_COLORS={
  operador:{torso:'#14532d',inner:'#166534',helm:'#0f766e',visor:'#facc15',pack:'#0b3d2e',r:34},
  flecha:{torso:'#0e7490',inner:'#155e75',helm:'#164e63',visor:'#22d3ee',pack:'#083344',r:32},
  muralha:{torso:'#7c2d12',inner:'#9a3412',helm:'#431407',visor:'#ffb020',pack:'#450a0a',r:40},
  lince:{torso:'#4c1d95',inner:'#5b21b6',helm:'#2e1065',visor:'#e879f9',pack:'#1e1b4b',r:33},
  furtivo:{torso:'#2b3648',inner:'#3f4c63',helm:'#1c2534',visor:'#a3e635',pack:'#141c29',r:31},
  engenheiro:{torso:'#854d0e',inner:'#a16207',helm:'#713f12',visor:'#38bdf8',pack:'#422006',r:35},
};
function heroAbilityKey(hk){ return HERO_ABILITY[hk]||'grenade'; }
function syncAbilityToHero(){ game.selectedAbility=heroAbilityKey(game.selectedHero); try{ if(!game.isDailyRun) game.settings.ability=game.selectedAbility; }catch(e){ dbgWarn('dados',e); } }
game.heroBrowseKey='operador'; // herói MOSTRADO no carrossel (pode ser um bloqueado, só para ver as stats)
const MAX_LEVEL=10;
game.playerLevel=1; game.playerXp=0;
function xpForLevel(l){ return Math.round(110*Math.pow(l,1.35)); }
function unlocksAtLevel(l){ const out=[]; for(const k of Object.keys(HEROES)) if(HEROES[k].unlock===l) out.push('herói '+HEROES[k].name); for(const d of UPGRADE_DEFS) if((d.unlock||1)===l) out.push('aprimoramento '+d.name); return out; }
function gainXp(n){ if(game.playerLevel>=MAX_LEVEL) return; game.playerXp+=n; let leveled=false; while(game.playerLevel<MAX_LEVEL && game.playerXp>=xpForLevel(game.playerLevel)){ game.playerXp-=xpForLevel(game.playerLevel); game.playerLevel++; leveled=true; } if(leveled) onLevelUp(); persistProgression(); }
function onLevelUp(){ const un=unlocksAtLevel(game.playerLevel); if(!sfx.play('levelUp',{volume:.85})){ beep(660,.1,.13,'sine'); setTimeout(()=>beep(990,.14,.13,'sine'),90); } feed('⭐ NÍVEL '+game.playerLevel+'!'+(un.length?' Liberou: '+un.join(', '):'')); showBanner('⭐ Nível '+game.playerLevel, un.length?('Novo: '+un.join(' · ')):'+4 de vida máxima'); if(game.player && !game.player.dead){ game.player.maxhp+=4; game.player.hp=Math.min(game.player.maxhp,game.player.hp+10); } }
function rollCdTotal(){ const h=HEROES[game.selectedHero]; return Math.round(2200*((h&&h.rollMult)||1)); }
const UPGRADE_DEFS=[
  {key:'dmg',name:'Dano',desc:'+15% de dano por nível em todas as armas',max:3},
  {key:'rof',name:'Cadência',desc:'Dispara 12% mais rápido por nível',max:3},
  {key:'mag',name:'Pente estendido',desc:'+30% de munição no pente por nível',max:3},
  {key:'reload',name:'Recarga rápida',desc:'Recarrega 16% mais rápido por nível',max:3},
  {key:'ability',name:'Habilidade aprimorada',desc:'Recarga da habilidade −12% e efeito +15% por nível (vale para o herói atual)',max:ABILITY_UPGRADE_MAX},
];
UPGRADE_DEFS[0].unlock=1; UPGRADE_DEFS[1].unlock=3; UPGRADE_DEFS[2].unlock=2; UPGRADE_DEFS[3].unlock=4; UPGRADE_DEFS[4].unlock=ABILITY_UPGRADE_UNLOCK;
game.upgrades={dmg:0,rof:0,mag:0,reload:0,ability:0};
/* Recarga/efeito EFETIVOS da habilidade do herói atual, já com o
   aprimoramento de habilidade (systems/hero-rules.js). */
function abilityUpgradeLvl(){ return Math.max(0,Math.min(ABILITY_UPGRADE_MAX,(game.upgrades&&game.upgrades.ability)|0)); }
function abilityCdTotal(abKey){ const ab=ABILITIES[abKey||game.selectedAbility]; return ab?abilityCdFor(ab.cd,abilityUpgradeLvl()):0; }
function abilityEffect(){ return abilityEffectMult(abilityUpgradeLvl()); }
game.upgradePoints=0;
try{ if(game.settings && game.settings.upgrades) game.upgrades=Object.assign(game.upgrades,game.settings.upgrades); if(game.settings && typeof game.settings.upgradePoints==='number') game.upgradePoints=game.settings.upgradePoints; if(game.settings && game.settings.hero && HEROES[game.settings.hero]) game.selectedHero=game.settings.hero; if(game.settings && typeof game.settings.level==='number') game.playerLevel=clamp(Math.round(game.settings.level),1,MAX_LEVEL); if(game.settings && typeof game.settings.xp==='number') game.playerXp=Math.max(0,Math.round(game.settings.xp)); }catch(e){ dbgWarn('dados',e); }
function persistProgression(){ if(game._newGamePreview) return; /* preview do Novo Jogo não grava: voltar sem iniciar mantém a progressão */ try{ game.settings.upgrades=Object.assign({},game.upgrades); game.settings.upgradePoints=game.upgradePoints; /* herói/habilidade travados do Contrato Diário não viram os salvos da campanha */ if(!game.isDailyRun){ game.settings.ability=game.selectedAbility; game.settings.hero=game.selectedHero; } game.settings.level=game.playerLevel; game.settings.xp=game.playerXp; persistSettings(); }catch(e){ dbgWarn('dados',e); } }
/* Jogo NOVO = campanha nova: aprimoramentos e pontos são DESTA campanha.
   Sem zerar aqui, o jogo novo herdava os upgrades/pontos do save carregado
   (eles vivem nas configurações do aparelho e o loadSave os injeta nas
   variáveis globais). Os saves em si guardam cópia própria e não mudam. */
function resetCampaignProgression(){ game.upgrades={dmg:0,rof:0,mag:0,reload:0,ability:0}; game.upgradePoints=0; game.playerLevel=1; game.playerXp=0; game.selectedHero='operador'; game.heroBrowseKey='operador'; syncAbilityToHero(); persistProgression(); }
function getEffWeapon(key){
  const base=WEAPONS[key]; if(!base) return base;
  const rar=(game.player&&game.player.weapon===key&&RARITIES[game.player.rarity])?RARITIES[game.player.rarity]:null;
  const att=(game.player&&game.player.weapon===key)?(game.player.attachment||'none'):'none';
  const rofMult=Math.pow(0.88,game.upgrades.rof||0)*(game.player&&game.player.adrenT>0?0.62:1)*(rar?rar.rof:1);
  const magMult=(rar?rar.mag:1)*(1+0.30*(game.upgrades.mag||0))*(att==='extmag'?1.35:1);
  const reloadMult=(rar?rar.reload:1)*Math.pow(0.84,game.upgrades.reload||0)*(att==='quick'?0.72:1);
  return {name:base.name,dmg:Math.round(base.dmg*(rar?rar.dmg:1)*(1+0.15*(game.upgrades.dmg||0))),rof:Math.max(45,base.rof*rofMult),mag:Math.max(1,Math.round(base.mag*magMult)),spread:base.spread,auto:base.auto,pellets:base.pellets,reload:Math.round(base.reload*reloadMult),reserve:base.reserve,speed:base.speed,kick:base.kick,range:base.range,half:base.half,coneDesc:base.coneDesc,expl:base.expl||null,attachment:att};
}
/* BOSSES/bossForMission vêm de entities/bosses.js (lógica pura da
   Frente 3: variante por ciclo, fase 2 e telegráfia padronizada). */
game.missionPhase='clear'; // clear -> boss -> extract
game.bossRef=null;
game.grenades=[];

/* ============ MODOS E MISSÕES ============
   Campanha: as missões se alternam entre 4 objetivos (Eliminação é o
   fluxo clássico com boss; os outros três abrem a extração ao cumprir
   o objetivo). Da Missão 2 em diante, cada missão tem 1 modificador.
   Sobrevivência: modo separado, ondas infinitas de bots (boss a cada
   5 ondas), modificador novo por onda e recorde guardado no aparelho
   junto das configurações (mesmo armazenamento que o jogo já usa). */
const MISSION_TYPES={
  elim:{name:'Eliminação',icon:'🎯',desc:'Elimine todos os bots e o boss para liberar a extração.'},
  rescue:{name:'Resgate de refém',icon:'🧑',desc:'Encontre o refém, liberte-o e leve-o até a extração.'},
  defend:{name:'Defesa de ponto',icon:'🛡️',desc:'Proteja o terminal até o cronômetro zerar. Se ele cair, a missão falha.'},
  collect:{name:'Coleta de itens',icon:'📦',desc:'Colete todos os itens de inteligência no mapa e extraia.'},
};
function missionTypeFor(n){ const order=['elim','rescue','defend','collect']; return order[(((n-1)%order.length)+order.length)%order.length]; }
const MODIFIER_LIST=[
  {id:'dark',name:'Apagão',icon:'🌑',desc:'Mapa bem mais escuro · seu cone fica 22% mais curto'},
  {id:'fast',name:'Bots acelerados',icon:'⚡',desc:'Bots 35% mais rápidos e reagindo bem mais depressa'},
  {id:'novest',name:'Sem colete',icon:'🚫',desc:'Sem colete nesta missão · kits de colete viram pontos'},
];
function modifierForMission(n){ if(!n||n<2) return null; return MODIFIER_LIST[(n-2)%MODIFIER_LIST.length]; }
function modifierForWave(w){ if(!w||w<2) return null; return MODIFIER_LIST[(w-2)%MODIFIER_LIST.length]; }
game.gameMode='campaign'; // 'campaign' | 'survival'
game.missionType='elim';
game.activeModifier=null;
function hasModifier(id){ return !!game.activeModifier && game.activeModifier.id===id; }
game.hostage=null; // {x,y,r,rescued,stepPhase,angle}
game.defendPoint=null; // {x,y,r,hp,maxhp}
game.defendTimer=0; game.defendReinforceT=0;
game.collectItems=[]; game.collectTotal=0; game.collectGot=0;
game.survivalWave=0; game.survivalBetweenT=0; // >0 = contagem entre ondas
game.survivalRecord={wave:0,kills:0,score:0};
try{ if(game.settings && game.settings.survivalRecord && typeof game.settings.survivalRecord==='object'){ game.survivalRecord={wave:Math.max(0,game.settings.survivalRecord.wave|0),kills:Math.max(0,game.settings.survivalRecord.kills|0),score:Math.max(0,game.settings.survivalRecord.score|0)}; } }catch(e){ dbgWarn('dados',e); }
function persistSurvivalRecord(){ try{ game.settings.survivalRecord={wave:game.survivalRecord.wave,kills:game.survivalRecord.kills,score:game.survivalRecord.score}; persistSettings(); }catch(e){ dbgWarn('dados',e); } }
/* ============ EVOLUÇÃO CONTÍNUA DOS BOTS (v66) ============
   A linhagem vive nas settings do aparelho (settings.evoLineage,
   schema em evolved-traits.js) — NÃO é save de campanha: Contrato
   Diário evolui a linhagem como qualquer missão, sem gravar save.
   Só evolui com o interruptor ligado; desligado, nada é lido nem
   gravado e a IA é a de sempre. Boss e minion/clone ficam fora. */
function getLineage(){ try{ return validateLineage(game.settings && game.settings.evoLineage); }catch(e){ dbgWarn('dados',e); return baseLineage(); } }
function persistLineage(lin){ try{ game.settings.evoLineage=validateLineage(lin); persistSettings(); }catch(e){ dbgWarn('dados',e); } }
function resetLineage(){ persistLineage(baseLineage()); return getLineage(); }
/* Avalia os bots da missão/onda que acabou e gera a próxima
   geração. Cada bot entra uma vez só (_evoCounted): onda limpa +
   game over na onda seguinte não reavalia quem já contou, e
   missionComplete + gameOver não evoluem duas vezes os mesmos.
   Devolve a nova geração (número) ou null se não evoluiu. */
function evolveBotsFromMatch(){
  try{
    if(!game.settings || !game.settings.evolvedBots) return null;
    const evaluated=[];
    for(const b of (game.bots||[])){
      if(!b || b.isBoss || b.isMinion || !b.traits || b._evoCounted) continue;
      b._evoCounted=true;
      evaluated.push({ traits:b.traits, fitness:fitnessOf({
        dmg:b._evoDmg||0, combatT:b._evoCombatT||0,
        killedPlayer:!!b._evoKilledPlayer, alive:!b.dead,
        hpFrac:b.maxhp?Math.max(0,b.hp)/b.maxhp:0 }) });
    }
    if(evaluated.length<2) return null;
    const before=getLineage();
    const after=evolveLineage(before,evaluated);
    if(after.generation===before.generation) return null;
    persistLineage(after);
    return after.generation;
  }catch(e){ dbgWarn('dados',e); return null; }
}
function modifierSpeedMult(){ return hasModifier('fast')?1.35:1; }

/* ============ RECOMPENSAS: SKINS, ESTATÍSTICAS E CONQUISTAS ============
   Skins de personagem e de arma desbloqueiam ao COMPLETAR missões:
   bestMission = maior missão concluída, guardado no aparelho junto das
   configurações (sobrevive a campanhas novas, como o recorde da
   sobrevivência). As estatísticas da missão (disparos, acertos, dano
   causado/sofrido, tempo, fontes de dano no boss) vivem em missionStats,
   zeradas a cada spawnMission, e alimentam a tela de Missão Cumprida e
   as conquistas. Conquistas desbloqueadas e contadores vitalícios
   (abates e bosses) também ficam guardados no aparelho. */
const HERO_SKINS=[
  {id:'padrao',name:'Verde Operador',unlock:0,desc:'O uniforme verde clássico de sempre.',torso:'#14532d',inner:'#166534',pack:'#0b3d2e',helm:'#0f766e',visor:'#facc15',stripe:'#ffb020'},
  {id:'noturno',name:'Noturno',unlock:2,desc:'Cinza-ardósia e visor ciano, para operações discretas.',torso:'#1e293b',inner:'#334155',pack:'#0b1220',helm:'#111827',visor:'#22d3ee',stripe:'#22d3ee'},
  {id:'deserto',name:'Deserto',unlock:4,desc:'Areia e couro para o calor do meio-dia.',torso:'#92600f',inner:'#b7792f',pack:'#5f3d08',helm:'#78520f',visor:'#fde68a',stripe:'#facc15'},
  {id:'artico',name:'Ártico',unlock:6,desc:'Branco-gelo com detalhes em azul.',torso:'#cbd5e1',inner:'#e2e8f0',pack:'#94a3b8',helm:'#f1f5f9',visor:'#38bdf8',stripe:'#38bdf8'},
  {id:'comandante',name:'Comandante',unlock:8,desc:'Preto com dourado — patente máxima em campo.',torso:'#17130a',inner:'#292008',pack:'#0c0a05',helm:'#1c1917',visor:'#ffb020',stripe:'#ffb020'},
  {id:'neon',name:'Neon',unlock:10,desc:'Roxo elétrico e ciano: impossível passar despercebido.',torso:'#4c1d95',inner:'#5b21b6',pack:'#2e1065',helm:'#3b0764',visor:'#22d3ee',stripe:'#e879f9'},
];
const WEAPON_SKINS=[
  {id:'padrao',name:'Fábrica',unlock:0,desc:'O acabamento padrão de fábrica.',steel:'#d7dee9',dark:'#2b3648',grip:'#171e2a',wood:'#b7792f',accent:'#ffb020'},
  {id:'carbono',name:'Carbono',unlock:3,desc:'Preto fosco de fibra de carbono, com detalhe ciano.',steel:'#4b5563',dark:'#111827',grip:'#030712',wood:'#1f2937',accent:'#22d3ee'},
  {id:'dourada',name:'Dourada',unlock:5,desc:'Banho de ouro por cima de tudo.',steel:'#f5c542',dark:'#8a6d1f',grip:'#3a2c07',wood:'#8a5a1d',accent:'#fff3c4'},
  {id:'selva',name:'Selva',unlock:7,desc:'Verde-oliva de camuflagem pesada.',steel:'#7d8f5a',dark:'#3f4a2a',grip:'#26331a',wood:'#6b4f22',accent:'#a3e635'},
  {id:'neon',name:'Neon',unlock:9,desc:'Roxo profundo com detalhes em ciano.',steel:'#c4b5fd',dark:'#4c1d95',grip:'#1e1b4b',wood:'#312e81',accent:'#22d3ee'},
];
const ACHIEVEMENTS=[
  {id:'primeira',icon:'🏅',name:'Primeira extração',desc:'Complete qualquer missão da campanha.'},
  {id:'intocavel',icon:'🛡️',name:'Intocável',desc:'Complete uma missão sem tomar dano.'},
  {id:'escopeta',icon:'🔫',name:'Só de escopeta',desc:'Derrote um boss causando dano nele apenas com a Escopeta M870.'},
  {id:'precisao',icon:'🎯',name:'Tiro certeiro',desc:'Complete uma missão com precisão de 70% ou mais (mínimo de 30 projéteis disparados).'},
  {id:'relampago',icon:'⚡',name:'Relâmpago',desc:'Complete uma missão em menos de 90 segundos.'},
  {id:'cacador',icon:'👑',name:'Caçador de bosses',desc:'Derrote 5 bosses no total (campanha ou sobrevivência).'},
  {id:'veterano',icon:'🎖️',name:'Veterano',desc:'Complete a Missão 10.'},
  {id:'sobrevivente',icon:'🌊',name:'Sobrevivente',desc:'Alcance a Onda 5 na Sobrevivência.'},
  {id:'lendario',icon:'🌟',name:'Mão lendária',desc:'Pegue uma arma de raridade Lendária.'},
];
const ACH_BY_ID={}; for(const a of ACHIEVEMENTS) ACH_BY_ID[a.id]=a;
game.selectedHeroSkin='padrao'; game.selectedWeaponSkin='padrao'; game.bestMission=0;
game.achievements={}; game.lifetime={kills:0,bosses:0};
try{
  if(game.settings.heroSkin && HERO_SKINS.some(s=>s.id===game.settings.heroSkin)) game.selectedHeroSkin=game.settings.heroSkin;
  if(game.settings.weaponSkin && WEAPON_SKINS.some(s=>s.id===game.settings.weaponSkin)) game.selectedWeaponSkin=game.settings.weaponSkin;
  if(typeof game.settings.bestMission==='number') game.bestMission=Math.max(0,Math.round(game.settings.bestMission));
  if(game.settings.achievements && typeof game.settings.achievements==='object') game.achievements=game.settings.achievements;
  if(game.settings.lifetime && typeof game.settings.lifetime==='object') game.lifetime={kills:Math.max(0,game.settings.lifetime.kills|0),bosses:Math.max(0,game.settings.lifetime.bosses|0)};
}catch(e){ dbgWarn('dados',e); }
function persistRewards(){ try{ game.settings.heroSkin=game.selectedHeroSkin; game.settings.weaponSkin=game.selectedWeaponSkin; game.settings.bestMission=game.bestMission; game.settings.achievements=game.achievements; game.settings.lifetime=game.lifetime; persistSettings(); }catch(e){ dbgWarn('dados',e); } }
function heroSkinPalette(){ return HERO_SKINS.find(s=>s.id===game.selectedHeroSkin)||HERO_SKINS[0]; }
function weaponSkinPalette(){ return WEAPON_SKINS.find(s=>s.id===game.selectedWeaponSkin)||WEAPON_SKINS[0]; }
/* Paleta EFETIVA do operador para um herói: é ESTA que a miniatura da
   seleção e o desenho dentro da missão usam — as duas precisam ser a
   mesma, senão trocar de herói muda a habilidade mas não a aparência.
   Sem skin de recompensa equipada (ou na padrão), valem as cores do
   próprio herói (HERO_COLORS, as da miniatura). Com uma skin equipada,
   ela recolore o uniforme (torso, interno e mochila), mas o capacete e
   o visor mantêm as cores do herói e o porte (r) é sempre o dele —
   trocar de herói continua visível em campo mesmo de skin. */
function effectiveHeroPalette(heroKey){
  const base=HERO_COLORS[heroKey]||HERO_COLORS.operador;
  if(game.selectedHeroSkin && game.selectedHeroSkin!=='padrao'){
    const s=heroSkinPalette();
    return {torso:s.torso,inner:s.inner,pack:s.pack,helm:base.helm,visor:base.visor,stripe:base.visor,r:base.r};
  }
  return {torso:base.torso,inner:base.inner,pack:base.pack,helm:base.helm,visor:base.visor,stripe:base.visor,r:base.r};
}
/* Estatísticas por herói (medição local, Frente 1): contadores
   vitalícios no aparelho (settings.heroStats), fora do save de
   campanha — sobrevivem a campanhas novas, como conquistas/recordes.
   O que conta está documentado em systems/hero-rules.js; quem
   registra é jogo.js/telas.js, quem exibe é o carrossel (telas.js). */
game.heroStats=normalizeHeroStats(game.settings.heroStats, Object.keys(HEROES));
function persistHeroStats(){ try{ game.settings.heroStats=game.heroStats; persistSettings(); }catch(e){ dbgWarn('dados',e); } }
game.missionStats=null; game.recentUnlocks=[];
function resetMissionStats(){ game.missionStats={shots:0,hits:0,dmgDealt:0,dmgTaken:0,kills:0,silentKills:0,time:0,bossSources:{}}; }
resetMissionStats();
function fmtMissionTime(sec){ sec=Math.max(0,Math.round(sec)); return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'); }
function unlockAchievement(id){
  const a=ACH_BY_ID[id]; if(!a||game.achievements[id]) return;
  game.achievements[id]=Date.now(); persistRewards(); game.recentUnlocks.push(a);
  feed('🏆 Conquista desbloqueada: '+a.name);
  showBanner('🏆 '+a.name, a.desc);
  beep(880,.09,.12,'sine'); setTimeout(()=>beep(1174,.13,.12,'sine'),90);
}

/* ============ CONTRATO DIÁRIO (Daily Run) ============
   Missão única por dia: a seed é a data local YYYY-MM-DD. Dela saem,
   deterministicamente, o mapa (genMap com seed), o herói, a arma
   inicial e o modificador — travados, iguais para todos no mesmo dia.
   Histórico (melhor tempo/pontuação por dia) fica nas configurações
   do aparelho, junto dos outros recordes. 100% offline. */
function dailyDateStr(d){ const dt=d||new Date(); return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0'); }
function hashSeedStr(s){ let h=2166136261; const str=String(s||''); for(let i=0;i<str.length;i++){ h^=str.charCodeAt(i); h=Math.imul(h,16777619); } return h>>>0; }
function dailyConfigFor(dateStr){
  const seed=dateStr||dailyDateStr();
  const h=hashSeedStr('lastecho-daily-'+seed);
  /* Os 6 heróis entram no sorteio — inclusive Furtivo/Engenheiro.
     Se o herói do dia ainda estiver bloqueado na campanha, ele vale
     só no contrato (regra que já existia: contrato não é campanha e
     não desbloqueia o herói). Mapa/arma/modificador/loot seguem a
     mesma seed de antes; só o herói do dia muda de mapeamento. */
  const heroKeys=Object.keys(HEROES), wpool=['pistol','smg','rifle','shotgun','dmr','dual'];
  const themes=['galpao','rua','lab'];
  return { seed:seed, date:seed,
    hero:heroKeys[h%heroKeys.length],
    weapon:wpool[Math.floor(h/7)%wpool.length],
    theme:themes[Math.floor(h/13)%themes.length],
    modifier:(h%4===3)?null:MODIFIER_LIST[Math.floor(h/29)%MODIFIER_LIST.length] };
}
game.isDailyRun=false; game.dailyConfig=null;
game.dailyHistory={};
try{ if(game.settings && game.settings.dailyHistory && typeof game.settings.dailyHistory==='object') game.dailyHistory=game.settings.dailyHistory; }catch(e){ dbgWarn('dados',e); }
function dailyRecordFor(dateStr){ const d=dateStr||dailyDateStr(); return game.dailyHistory[d]||null; }
function recordDailyResult(dateStr, timeSec, scoreVal, completed){
  const d=dateStr||dailyDateStr();
  const prev=game.dailyHistory[d]||{attempts:0,completed:false,bestTime:0,bestScore:0};
  const rec={attempts:(prev.attempts||0)+1, completed:!!(prev.completed||completed),
    bestTime: completed ? ((prev.bestTime>0)?Math.min(prev.bestTime,Math.round(timeSec)):Math.round(timeSec)) : (prev.bestTime||0),
    bestScore: Math.max(prev.bestScore||0, Math.round(scoreVal||0))};
  game.dailyHistory[d]=rec;
  try{ game.settings.dailyHistory=game.dailyHistory; persistSettings(); }catch(e){ dbgWarn('dados',e); }
  return rec;
}

Object.assign(globalThis,{TAU,clamp,dist,angDiff,rand,randi,resize,WEAPONS,RARITIES,rollRarity,ATTACHMENTS,rollAttachment,attachmentOf,hearingRadiusFor,coneFor,coneForBlend,aimCloseRate,targetInCone,DIFFS,ABILITIES,HEROES,HERO_ABILITY,HERO_COLORS,heroAbilityKey,syncAbilityToHero,xpForLevel,unlocksAtLevel,gainXp,onLevelUp,rollCdTotal,UPGRADE_DEFS,persistProgression,resetCampaignProgression,getEffWeapon,BOSSES,bossForMission,bossEncounterFor,MISSION_TYPES,missionTypeFor,MODIFIER_LIST,modifierForMission,modifierForWave,hasModifier,persistSurvivalRecord,getLineage,resetLineage,evolveBotsFromMatch,modifierSpeedMult,HERO_SKINS,WEAPON_SKINS,ACHIEVEMENTS,ACH_BY_ID,persistRewards,persistHeroStats,abilityUpgradeLvl,abilityCdTotal,abilityEffect,heroSkinPalette,weaponSkinPalette,effectiveHeroPalette,resetMissionStats,fmtMissionTime,unlockAchievement,MAX_LEVEL,dailyDateStr,hashSeedStr,dailyConfigFor,dailyRecordFor,recordDailyResult});
/* Canvas do jogo no store: os outros módulos leem game.cv/game.ctx
   (canvas #game) e game.dark/game.dctx (canvas de escuridão, usado
   pelo renderer 2D). Aqui eles continuam consts locais — resize()
   usa os locais. */
game.cv=cv; game.ctx=ctx;
game.dark=dark; game.dctx=dctx;
