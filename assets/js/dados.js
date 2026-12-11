import { loadSettings, persistSettings, dbgWarn } from './systems/save.js'; // dbgWarn: erros de persistência viram warn em modo debug (le_debug='1')
import { rngNow } from './engine/rng.js';
/* Last Echo — DADOS (módulo): setup da tela, helpers, configurações do
   aparelho, armas, raridades, habilidades, upgrades, heróis/XP, missões e
   recompensas (dados). A serialização/validação do localStorage vive em
   systems/save.js (schema v: 2) — daqui só se importa loadSettings e
   persistSettings. */
/* ============ SETUP ============ */
const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const dark = document.createElement('canvas'), dctx = dark.getContext('2d');
globalThis.W=0; globalThis.H=0; globalThis.DPR=1;
/* Teto de resolução menor no celular (1.5x): menos overdraw, frame mais estável. */
function resize(){
  DPR=Math.min(devicePixelRatio||1, matchMedia('(pointer:coarse)').matches?1.5:2);
  // No navegador do celular (ex.: GitHub Pages no Chrome/Safari) a barra de
  // endereço aparece/some e MUDA a altura visível SEM mudar o layout: usar
  // só innerHeight dessincronizava canvas e HUD (HUD ancorado no rodapé do
  // layout, jogo na área visível). visualViewport é a área REALMENTE
  // visível — canvas, #app (via --app-h) e os dois joysticks passam a
  // medir a mesma tela.
  const vv=window.visualViewport;
  W=Math.round(vv?vv.width:innerWidth); H=Math.round(vv?vv.height:innerHeight);
  if(W<50||H<50){ W=innerWidth; H=innerHeight; }
  cv.width=W*DPR; cv.height=H*DPR; dark.width=W; dark.height=H; ctx.setTransform(DPR,0,0,DPR,0,0);
  document.documentElement.style.setProperty('--app-h',H+'px');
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
globalThis.settings=loadSettings({sound:true,shake:true,lightOn:true,difficulty:1,hudScale:1,coneOpacity:.55,stickScale:1,colorblind:false,vibration:true,tutorialDone:false,minimap:true});
globalThis.pendingNextMission=null; globalThis.pendingSaved=false;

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
  rara:{name:'Rara',color:'#38bdf8',dmg:1.18,mag:1.2,rof:.94,reload:.92},
  lendaria:{name:'Lendária',color:'#ffb020',dmg:1.42,mag:1.35,rof:.86,reload:.85},
};
function rollRarity(){ const r=Math.random(); return r<.10?'lendaria': r<.34?'rara':'comum'; }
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
function rollAttachment(){ const r=Math.random(); if(r<.48) return 'none'; const pool=['silencer','laser','extmag','quick']; return pool[Math.floor(Math.random()*pool.length)]; }
function attachmentOf(e){ if(!e) return ATTACHMENTS.none; const id=e.attachment||'none'; return ATTACHMENTS[id]||ATTACHMENTS.none; }
function hearingRadiusFor(e){ const base=620; return (e && e.attachment==='silencer') ? Math.round(base*0.4) : base; }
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
globalThis.diffIdx=(typeof settings!=='undefined' && typeof settings.difficulty==='number')? settings.difficulty : 1;
/* ============ HABILIDADES, UPGRADES E BOSSES ============ */
const ABILITIES={
  grenade:{name:'Granada Frag',icon:'💣',cd:11000,desc:'Arremessa uma granada na direção da mira: explosão com 95 de dano em área. Ótima contra grupos e o boss.'},
  shield:{name:'Escudo Tático',icon:'🛡️',cd:14000,desc:'Bolha invencível por 3 segundos. Ative no meio do tiroteio ou na investida do boss.'},
  emp:{name:'Pulso EMP',icon:'⚡',cd:15000,desc:'Onda que atordoa todos os bots (e o boss) num raio de 260 por 2,8s — eles param de andar e atirar.'},
  adren:{name:'Adrenalina',icon:'💉',cd:16000,desc:'Por 5s: +45% de velocidade e cadência de tiro muito mais rápida. Para limpar a sala ou fugir.'},
};
globalThis.selectedAbility=(settings && settings.ability && ABILITIES[settings.ability])?settings.ability:'grenade';
/* ============ HERÓIS, NÍVEL E XP ============
   Cada herói tem uma PASSIVA própria. XP vem de abates (+25), do boss
   (+150) e da missão cumprida (+80); subir de nível libera heróis,
   habilidades e trilhas de aprimoramento (campo unlock de cada um) e
   dá +4 de vida máxima por nível. */
const HEROES={
  operador:{name:'Operador',icon:'🎖️',unlock:1,hp:0,speedMult:1,armor:0,rollMult:1,coneMult:1,coneHalfMult:1,desc:'Equilibrado, sem bônus nem penalidade. O padrão confiável de sempre.'},
  flecha:{name:'Flecha',icon:'💨',unlock:2,hp:-10,speedMult:1.16,armor:0,rollMult:.65,coneMult:1,coneHalfMult:1,desc:'Passiva: +16% de velocidade e rolamento 35% mais rápido. Custa −10 de vida máxima.'},
  muralha:{name:'Muralha',icon:'🧱',unlock:3,hp:45,speedMult:.93,armor:40,rollMult:1.15,coneMult:1,coneHalfMult:1,desc:'Passiva: +45 de vida máxima e começa cada missão com 40 de colete. Custa −7% de velocidade e rolamento um pouco mais lento.'},
  lince:{name:'Lince',icon:'👁️',unlock:4,hp:0,speedMult:1,armor:0,rollMult:1,coneMult:1.15,coneHalfMult:1.14,desc:'Passiva: cone de tiro 15% mais longo e 14% mais aberto em TODAS as armas — enxerga (e atira) mais longe.'},
};
globalThis.selectedHero='operador';
/* Habilidade FIXA de cada herói — não se escolhe mais: trocar o herói
   troca a habilidade junto. */
const HERO_ABILITY={operador:'grenade', flecha:'adren', muralha:'shield', lince:'emp'};
const HERO_COLORS={
  operador:{torso:'#14532d',inner:'#166534',helm:'#0f766e',visor:'#facc15',pack:'#0b3d2e',r:34},
  flecha:{torso:'#0e7490',inner:'#155e75',helm:'#164e63',visor:'#22d3ee',pack:'#083344',r:32},
  muralha:{torso:'#7c2d12',inner:'#9a3412',helm:'#431407',visor:'#ffb020',pack:'#450a0a',r:40},
  lince:{torso:'#4c1d95',inner:'#5b21b6',helm:'#2e1065',visor:'#e879f9',pack:'#1e1b4b',r:33},
};
function heroAbilityKey(hk){ return HERO_ABILITY[hk]||'grenade'; }
function syncAbilityToHero(){ selectedAbility=heroAbilityKey(selectedHero); try{ settings.ability=selectedAbility; }catch(e){ dbgWarn('dados',e); } }
globalThis.heroBrowseKey='operador'; // herói MOSTRADO no carrossel (pode ser um bloqueado, só para ver as stats)
const MAX_LEVEL=10;
globalThis.playerLevel=1; globalThis.playerXp=0;
function xpForLevel(l){ return Math.round(110*Math.pow(l,1.35)); }
function unlocksAtLevel(l){ const out=[]; for(const k of Object.keys(HEROES)) if(HEROES[k].unlock===l) out.push('herói '+HEROES[k].name); for(const d of UPGRADE_DEFS) if((d.unlock||1)===l) out.push('aprimoramento '+d.name); return out; }
function gainXp(n){ if(playerLevel>=MAX_LEVEL) return; playerXp+=n; let leveled=false; while(playerLevel<MAX_LEVEL && playerXp>=xpForLevel(playerLevel)){ playerXp-=xpForLevel(playerLevel); playerLevel++; leveled=true; } if(leveled) onLevelUp(); persistProgression(); }
function onLevelUp(){ const un=unlocksAtLevel(playerLevel); beep(660,.1,.13,'sine'); setTimeout(()=>beep(990,.14,.13,'sine'),90); feed('⭐ NÍVEL '+playerLevel+'!'+(un.length?' Liberou: '+un.join(', '):'')); showBanner('⭐ Nível '+playerLevel, un.length?('Novo: '+un.join(' · ')):'+4 de vida máxima'); if(player && !player.dead){ player.maxhp+=4; player.hp=Math.min(player.maxhp,player.hp+10); } }
function rollCdTotal(){ const h=HEROES[selectedHero]; return Math.round(2200*((h&&h.rollMult)||1)); }
const UPGRADE_DEFS=[
  {key:'dmg',name:'Dano',desc:'+15% de dano por nível em todas as armas',max:3},
  {key:'rof',name:'Cadência',desc:'Dispara 12% mais rápido por nível',max:3},
  {key:'mag',name:'Pente estendido',desc:'+30% de munição no pente por nível',max:3},
  {key:'reload',name:'Recarga rápida',desc:'Recarrega 16% mais rápido por nível',max:3},
];
UPGRADE_DEFS[0].unlock=1; UPGRADE_DEFS[1].unlock=3; UPGRADE_DEFS[2].unlock=2; UPGRADE_DEFS[3].unlock=4;
globalThis.upgrades={dmg:0,rof:0,mag:0,reload:0};
globalThis.upgradePoints=0;
try{ if(settings && settings.upgrades) upgrades=Object.assign(upgrades,settings.upgrades); if(settings && typeof settings.upgradePoints==='number') upgradePoints=settings.upgradePoints; if(settings && settings.hero && HEROES[settings.hero]) selectedHero=settings.hero; if(settings && typeof settings.level==='number') playerLevel=clamp(Math.round(settings.level),1,MAX_LEVEL); if(settings && typeof settings.xp==='number') playerXp=Math.max(0,Math.round(settings.xp)); }catch(e){ dbgWarn('dados',e); }
function persistProgression(){ try{ settings.upgrades=Object.assign({},upgrades); settings.upgradePoints=upgradePoints; settings.ability=selectedAbility; settings.hero=selectedHero; settings.level=playerLevel; settings.xp=playerXp; persistSettings(); }catch(e){ dbgWarn('dados',e); } }
/* Jogo NOVO = campanha nova: aprimoramentos e pontos são DESTA campanha.
   Sem zerar aqui, o jogo novo herdava os upgrades/pontos do save carregado
   (eles vivem nas configurações do aparelho e o loadSave os injeta nas
   variáveis globais). Os saves em si guardam cópia própria e não mudam. */
function resetCampaignProgression(){ upgrades={dmg:0,rof:0,mag:0,reload:0}; upgradePoints=0; playerLevel=1; playerXp=0; selectedHero='operador'; heroBrowseKey='operador'; syncAbilityToHero(); persistProgression(); }
function getEffWeapon(key){
  const base=WEAPONS[key]; if(!base) return base;
  const rar=(player&&player.weapon===key&&RARITIES[player.rarity])?RARITIES[player.rarity]:null;
  const att=(player&&player.weapon===key)?(player.attachment||'none'):'none';
  const rofMult=Math.pow(0.88,upgrades.rof||0)*(player&&player.adrenT>0?0.62:1)*(rar?rar.rof:1);
  const magMult=(rar?rar.mag:1)*(1+0.30*(upgrades.mag||0))*(att==='extmag'?1.35:1);
  const reloadMult=(rar?rar.reload:1)*Math.pow(0.84,upgrades.reload||0)*(att==='quick'?0.72:1);
  return {name:base.name,dmg:Math.round(base.dmg*(rar?rar.dmg:1)*(1+0.15*(upgrades.dmg||0))),rof:Math.max(45,base.rof*rofMult),mag:Math.max(1,Math.round(base.mag*magMult)),spread:base.spread,auto:base.auto,pellets:base.pellets,reload:Math.round(base.reload*reloadMult),reserve:base.reserve,speed:base.speed,kick:base.kick,range:base.range,half:base.half,coneDesc:base.coneDesc,expl:base.expl||null,attachment:att};
}
const BOSSES=[
  {name:'BRUTO',title:'O Bruto da Escopeta',weapon:'shotgun',special:'Escopeta Devastadora',hp:520,speed:112,ability:'charge',abilityName:'Investida brutal',desc:'Avança em linha reta com velocidade enorme. Role para o lado quando ele rugir!',color:'#ff7a45'},
  {name:'FANTASMA',title:'A Fantasma',weapon:'dmr',special:'DMR Espectral',hp:430,speed:128,ability:'cloak',abilityName:'Camuflagem óptica',desc:'Some por 3s e reposiciona. Mira com um laser fino antes do tiro de DMR — role quando o laser travar em você.',color:'#a78bfa',laser:true,laserDmg:38},
  {name:'JUGGERNAUT',title:'O Juggernaut Blindado',weapon:'rifle',special:'Fuzil Fortaleza',hp:680,speed:92,ability:'shield',abilityName:'Escudo frontal',desc:'Levanta um escudo invencível por 2,5s. Blindado de frente: dano reduzido — ataque pelas costas ou após um EMP para dano crítico.',color:'#22d3ee',frontArmor:true},
  {name:'VÍBORA',title:'A Víbora Veloz',weapon:'smg',special:'SMG Veneno',hp:460,speed:152,ability:'dash',abilityName:'Dash lateral + rajada',desc:'Desvia para os lados sem parar e cospe rajadas de SMG. EMP nela funciona muito bem.',color:'#2ee06f'},
  {name:'TITÃ',title:'O Titã Artillheiro',weapon:'rifle',special:'Fuzil Titã + Granadas',hp:760,speed:98,ability:'grenade',abilityName:'Chuva de granadas',desc:'Arremessa granadas explosivas em você. Nunca fique parado no mesmo lugar.',color:'#ffb020'},
];
function bossForMission(n){ return BOSSES[(n-1)%BOSSES.length]; }
globalThis.missionPhase='clear'; // clear -> boss -> extract
globalThis.bossRef=null;
globalThis.grenades=[];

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
globalThis.gameMode='campaign'; // 'campaign' | 'survival'
globalThis.missionType='elim';
globalThis.activeModifier=null;
function hasModifier(id){ return !!activeModifier && activeModifier.id===id; }
globalThis.hostage=null; // {x,y,r,rescued,stepPhase,angle}
globalThis.defendPoint=null; // {x,y,r,hp,maxhp}
globalThis.defendTimer=0; globalThis.defendReinforceT=0;
globalThis.collectItems=[]; globalThis.collectTotal=0; globalThis.collectGot=0;
globalThis.survivalWave=0; globalThis.survivalBetweenT=0; // >0 = contagem entre ondas
globalThis.survivalRecord={wave:0,kills:0,score:0};
try{ if(settings && settings.survivalRecord && typeof settings.survivalRecord==='object'){ survivalRecord={wave:Math.max(0,settings.survivalRecord.wave|0),kills:Math.max(0,settings.survivalRecord.kills|0),score:Math.max(0,settings.survivalRecord.score|0)}; } }catch(e){ dbgWarn('dados',e); }
function persistSurvivalRecord(){ try{ settings.survivalRecord={wave:survivalRecord.wave,kills:survivalRecord.kills,score:survivalRecord.score}; persistSettings(); }catch(e){ dbgWarn('dados',e); } }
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
globalThis.selectedHeroSkin='padrao'; globalThis.selectedWeaponSkin='padrao'; globalThis.bestMission=0;
globalThis.achievements={}; globalThis.lifetime={kills:0,bosses:0};
try{
  if(settings.heroSkin && HERO_SKINS.some(s=>s.id===settings.heroSkin)) selectedHeroSkin=settings.heroSkin;
  if(settings.weaponSkin && WEAPON_SKINS.some(s=>s.id===settings.weaponSkin)) selectedWeaponSkin=settings.weaponSkin;
  if(typeof settings.bestMission==='number') bestMission=Math.max(0,Math.round(settings.bestMission));
  if(settings.achievements && typeof settings.achievements==='object') achievements=settings.achievements;
  if(settings.lifetime && typeof settings.lifetime==='object') lifetime={kills:Math.max(0,settings.lifetime.kills|0),bosses:Math.max(0,settings.lifetime.bosses|0)};
}catch(e){ dbgWarn('dados',e); }
function persistRewards(){ try{ settings.heroSkin=selectedHeroSkin; settings.weaponSkin=selectedWeaponSkin; settings.bestMission=bestMission; settings.achievements=achievements; settings.lifetime=lifetime; persistSettings(); }catch(e){ dbgWarn('dados',e); } }
function heroSkinPalette(){ return HERO_SKINS.find(s=>s.id===selectedHeroSkin)||HERO_SKINS[0]; }
function weaponSkinPalette(){ return WEAPON_SKINS.find(s=>s.id===selectedWeaponSkin)||WEAPON_SKINS[0]; }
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
  if(selectedHeroSkin && selectedHeroSkin!=='padrao'){
    const s=heroSkinPalette();
    return {torso:s.torso,inner:s.inner,pack:s.pack,helm:base.helm,visor:base.visor,stripe:base.visor,r:base.r};
  }
  return {torso:base.torso,inner:base.inner,pack:base.pack,helm:base.helm,visor:base.visor,stripe:base.visor,r:base.r};
}
globalThis.missionStats=null; globalThis.recentUnlocks=[];
function resetMissionStats(){ missionStats={shots:0,hits:0,dmgDealt:0,dmgTaken:0,kills:0,silentKills:0,time:0,bossSources:{}}; }
resetMissionStats();
function fmtMissionTime(sec){ sec=Math.max(0,Math.round(sec)); return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'); }
function unlockAchievement(id){
  const a=ACH_BY_ID[id]; if(!a||achievements[id]) return;
  achievements[id]=Date.now(); persistRewards(); recentUnlocks.push(a);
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
  const heroKeys=Object.keys(HEROES), wpool=['pistol','smg','rifle','shotgun','dmr','dual'];
  const themes=['galpao','rua','lab'];
  return { seed:seed, date:seed,
    hero:heroKeys[h%heroKeys.length],
    weapon:wpool[Math.floor(h/7)%wpool.length],
    theme:themes[Math.floor(h/13)%themes.length],
    modifier:(h%4===3)?null:MODIFIER_LIST[Math.floor(h/29)%MODIFIER_LIST.length] };
}
globalThis.isDailyRun=false; globalThis.dailyConfig=null;
globalThis.dailyHistory={};
try{ if(settings && settings.dailyHistory && typeof settings.dailyHistory==='object') dailyHistory=settings.dailyHistory; }catch(e){ dbgWarn('dados',e); }
function dailyRecordFor(dateStr){ const d=dateStr||dailyDateStr(); return dailyHistory[d]||null; }
function recordDailyResult(dateStr, timeSec, scoreVal, completed){
  const d=dateStr||dailyDateStr();
  const prev=dailyHistory[d]||{attempts:0,completed:false,bestTime:0,bestScore:0};
  const rec={attempts:(prev.attempts||0)+1, completed:!!(prev.completed||completed),
    bestTime: completed ? ((prev.bestTime>0)?Math.min(prev.bestTime,Math.round(timeSec)):Math.round(timeSec)) : (prev.bestTime||0),
    bestScore: Math.max(prev.bestScore||0, Math.round(scoreVal||0))};
  dailyHistory[d]=rec;
  try{ settings.dailyHistory=dailyHistory; persistSettings(); }catch(e){ dbgWarn('dados',e); }
  return rec;
}

Object.assign(globalThis,{cv,ctx,dark,dctx,TAU,clamp,dist,angDiff,rand,randi,resize,WEAPONS,RARITIES,rollRarity,ATTACHMENTS,rollAttachment,attachmentOf,hearingRadiusFor,coneFor,coneForBlend,aimCloseRate,targetInCone,DIFFS,ABILITIES,HEROES,HERO_ABILITY,HERO_COLORS,heroAbilityKey,syncAbilityToHero,xpForLevel,unlocksAtLevel,gainXp,onLevelUp,rollCdTotal,UPGRADE_DEFS,persistProgression,resetCampaignProgression,getEffWeapon,BOSSES,bossForMission,MISSION_TYPES,missionTypeFor,MODIFIER_LIST,modifierForMission,modifierForWave,hasModifier,persistSurvivalRecord,modifierSpeedMult,HERO_SKINS,WEAPON_SKINS,ACHIEVEMENTS,ACH_BY_ID,persistRewards,heroSkinPalette,weaponSkinPalette,effectiveHeroPalette,resetMissionStats,fmtMissionTime,unlockAchievement,MAX_LEVEL,dailyDateStr,hashSeedStr,dailyConfigFor,dailyRecordFor,recordDailyResult});
