/* Last Echo — ÁUDIO (módulo): sons sintetizados via WebAudio (tiros, passos
   usam noise/beep daqui). Compressor master, buffer de ruído único e
   throttle por tipo de som — Fase 1 de performance, sem mudança de timbre. */
import { game } from './store.js';

import { dbgWarn } from './systems/save.js'; // erros de áudio viram warn em modo debug (le_debug='1')
/* ============ AUDIO (sintetizado) ============ */
let AC=null;
function audio(){ if(game.settings && game.settings.sound===false) return null; if(!AC){ try{AC=new (window.AudioContext||window.webkitAudioContext)();}catch(e){ dbgWarn('audio: AudioContext falhou',e); } } if(AC&&AC.state==='suspended')AC.resume(); return AC; }
/* Saída master: TODOS os efeitos passam por um DynamicsCompressorNode
   antes do destino — com vários bots atirando juntos, sem ele a soma
   dos ganhos estoura (clipping/distorção). Criado uma vez por contexto. */
function masterOut(ac){
  if(!ac) return null;
  if(ac._masterOut) return ac._masterOut;
  try{
    const comp=ac.createDynamicsCompressor();
    comp.threshold.value=-18; comp.knee.value=24; comp.ratio.value=8; comp.attack.value=.003; comp.release.value=.25;
    comp.connect(ac.destination); ac._masterOut=comp; return comp;
  }catch(e){ dbgWarn('audio: masterOut falhou',e); return ac.destination; }
}
/* Buffer de ruído branco ÚNICO por contexto (1s), gerado na primeira
   utilização e reutilizado por todos os sons de ruído (tiros, passos,
   explosões). Antes, cada som alocava e preenchia um AudioBuffer novo. */
export function sfxVolumeFromSettings(settings){
  const v = settings && typeof settings.sfxVolume === 'number' ? settings.sfxVolume : 0.8;
  return Math.min(1, Math.max(0, v));
}
/* Ganho dos EFEITOS (seletor nas Configurações): 80% = nível de sempre,
   100% um pouco acima. Música tem ganho próprio e não passa por aqui. */
function sfxOut(ac){
  if(!ac) return null;
  if(ac._sfxOut) return ac._sfxOut;
  try{
    const g=ac.createGain(); g.gain.value=sfxVolumeFromSettings(game.settings)*1.25;
    g.connect(masterOut(ac)); ac._sfxOut=g; return g;
  }catch(e){ dbgWarn('audio: sfxOut falhou',e); return masterOut(ac); }
}
function sfxSetVolume(){
  const ac=AC; if(!ac || !ac._sfxOut) return;
  try{ ac._sfxOut.gain.setTargetAtTime(sfxVolumeFromSettings(game.settings)*1.25, ac.currentTime, 0.03); }catch(e){}
}
function getNoiseBuf(ac){
  if(!ac) return null;
  if(ac._noiseBuf) return ac._noiseBuf;
  try{
    const len=ac.sampleRate|0, buf=ac.createBuffer(1,len,ac.sampleRate), d=buf.getChannelData(0);
    for(let i=0;i<len;i++) d[i]=Math.random()*2-1;
    ac._noiseBuf=buf; return buf;
  }catch(e){ dbgWarn('audio: getNoiseBuf falhou',e); return null; }
}
/* Throttle por tipo de som: em cadência alta (SMG/fuzil, vários bots),
   o mesmo efeito repetido a cada poucos ms só gasta CPU de áudio e
   vira massa sonora. Retorna false quando o som deve ser pulado. */
const _sfxLast={};
function sfxThrottle(key,ms){
  const n=performance.now();
  if(_sfxLast[key] && n-_sfxLast[key]<ms) return false;
  _sfxLast[key]=n; return true;
}
function noise(dur,vol,freq,type){
  const ac=audio(); if(!ac)return;
  const t=ac.currentTime, buf=getNoiseBuf(ac); if(!buf) return;
  const src=ac.createBufferSource(); src.buffer=buf;
  const f=ac.createBiquadFilter(); f.type=type||'lowpass'; f.frequency.value=freq||1200;
  const g=ac.createGain(); g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(.001,t+dur);
  src.connect(f); f.connect(g); g.connect(sfxOut(ac)); src.start(); try{ src.stop(t+dur+.05); }catch(e){ dbgWarn('audio: src.stop falhou',e); }
}
function beep(freq,dur,vol,type){
  const ac=audio(); if(!ac)return; const t=ac.currentTime;
  const o=ac.createOscillator(), g=ac.createGain(); o.type=type||'square'; o.frequency.value=freq;
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(.001,t+dur);
  o.connect(g); g.connect(sfxOut(ac)); o.start(); o.stop(t+dur);
}
/* ============ plinkfx (sons como código, CC0) ============
   Carrega assíncrono do vendor; até lá (ou se falhar) os sons
   sintetizados antigos assumem. Um só cooldown: o do plinkfx
   (35 ms, o mesmo do throttle antigo) — sem os dois brigando. */
let PF = null, pfFailed = false;
function pfLoad(){
  if(PF || pfFailed) return;
  Promise.all([
    import('../vendor/plinkfx/core.js'),
    import('../vendor/plinkfx/sounds.js'),
  ]).then(([core, sounds]) => {
    const ac = audio(); if(!ac) { pfFailed = true; return; }
    core.useContext(ac, sfxOut(ac));
    PF = { core, sounds };
    try{ core.preload([sounds.gunshot, sounds.shotgun, sounds.enemyHit, sounds.enemyDie, sounds.hurt, sounds.reload], 2); }catch(e){ dbgWarn('plinkfx preload', e); }
  }).catch(e => { pfFailed = true; dbgWarn('plinkfx falhou, sons antigos assumem', e); });
}
function pf(name, opts){
  if(!PF) { pfLoad(); return false; }
  const snd = PF.sounds[name]; if(!snd) return false;
  if(game.settings && game.settings.sound===false) return true;
  const ac = audio(); if(!ac) return true;
  try{ PF.core.useContext(ac, sfxOut(ac)); PF.core.play(snd, Object.assign({ cooldown: 0.035 }, opts||{})); return true; }
  catch(e){ dbgWarn('plinkfx play', e); return false; }
}
export function sfxEngine(){ return PF ? 'plinkfx' : (pfFailed ? 'fallback' : 'loading'); }
/* Pan/volume pela posição em relação ao jogador (tiros inimigos,
   passos de bot): esquerda/direita na tela, some com a distância. */
export function panVolFor(x, y, range){
  const pl = game.player; if(!pl) return { pan: 0, volume: 0.5 };
  const dx = x - pl.x, dy = y - pl.y, d = Math.hypot(dx, dy), r = range || 560;
  return { pan: Math.max(-0.85, Math.min(0.85, dx / 300)), volume: Math.max(0, Math.min(1, 1 - d / r)) };
}
const SHOT_SOUND = { pistol:['gunshot',1.1], dual:['gunshot',1.15], rifle:['gunshot',0.95],
  smg:['machineGun',1], shotgun:['shotgun',1], dmr:['cannon',1.2], launcher:['grenadeLaunch',1] };
const STEP_SOUND = { galpao:'stepMetal', rua:'stepGravel', lab:'stepStone' };
const sfx={
  play(name, opts){ return pf(name, opts); },
  shot(w){ const m = SHOT_SOUND[w] || SHOT_SOUND.pistol;
    if(pf(m[0], { rate: m[1], volume: 0.9 })) return;
    if(!sfxThrottle('shot:'+w,35)) return; noise(w==='shotgun'?.22:.11, w==='shotgun'?.5:.32, w==='dmr'?900:1500); },
  eshot(x, y){ const pv = (typeof x==='number') ? panVolFor(x, y, 620) : { pan:0, volume:0.45 };
    if(pf('gunshot', { rate: 0.9, pan: pv.pan, volume: 0.25 + pv.volume*0.55 })) return;
    if(!sfxThrottle('eshot',35)) return; noise(.1,.10,1100); },
  hit(crit){ if(pf(crit ? 'crit' : 'enemyHit', { volume: 0.7 })) return; beep(220,.05,.12,'square'); },
  kill(){ if(pf('enemyDie', { volume: 0.85 })){ pf('bodyFall', { volume: 0.35, delay: 0.08 }); return; }
    beep(520,.09,.14,'square'); setTimeout(()=>beep(780,.12,.14,'square'),70); },
  hurt(){ if(pf('hurt', { volume: 0.9 })) return; noise(.15,.25,500); },
  reload(){ if(pf('reload', { volume: 0.8 })) return; beep(300,.05,.1); setTimeout(()=>beep(420,.05,.1),160); },
  pickup(kind){ const n = kind==='ammo' ? 'ammo' : kind==='heal' ? 'heal' : kind==='key' ? 'key' : 'pickup';
    if(pf(n, { volume: 0.8 })) return;
    beep(660,.07,.12,'sine'); setTimeout(()=>beep(990,.09,.12,'sine'),60); },
  empty(){ if(pf('dryFire', { volume: 0.7 })) return; beep(1400,.04,.07); },
  dry(){ beep(1350,.035,.06,'square'); }, // tique seco mantido: telegráfia do cone
  step(themeId, pan, volume){ const n = STEP_SOUND[themeId] || 'stepStone';
    return pf(n, { pan: pan||0, volume: Math.max(0.05, Math.min(0.8, volume==null?0.4:volume)), cooldown: 0.09 }); },
  explosion(big, x, y){ const pv = (typeof x==='number') ? panVolFor(x, y, 800) : { pan:0, volume:0.8 };
    if(pf(big ? 'explosionBig' : 'explosion', { pan: pv.pan, volume: 0.3 + pv.volume*0.7 })) return;
    noise(.3,.45,700); },
  extract(){ if(pf('levelComplete', { volume: 0.85 })) return;
    [523,659,784,1046].forEach((f,i)=>setTimeout(()=>beep(f,.16,.13,'sine'),i*110)); }
};

Object.assign(globalThis,{audio,masterOut,getNoiseBuf,sfxThrottle,noise,beep,sfx,panVolFor,sfxEngine});
export { audio, masterOut, getNoiseBuf, noise, beep, sfx, sfxSetVolume };
Object.assign(globalThis, { sfxSetVolume });
