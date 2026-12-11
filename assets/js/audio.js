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
  src.connect(f); f.connect(g); g.connect(masterOut(ac)); src.start(); try{ src.stop(t+dur+.05); }catch(e){ dbgWarn('audio: src.stop falhou',e); }
}
function beep(freq,dur,vol,type){
  const ac=audio(); if(!ac)return; const t=ac.currentTime;
  const o=ac.createOscillator(), g=ac.createGain(); o.type=type||'square'; o.frequency.value=freq;
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(.001,t+dur);
  o.connect(g); g.connect(masterOut(ac)); o.start(); o.stop(t+dur);
}
const sfx={
  shot(w){ if(!sfxThrottle('shot:'+w,35)) return; noise(w==='shotgun'?.22:.11, w==='shotgun'?.5:.32, w==='dmr'?900:1500); },
  eshot(){ if(!sfxThrottle('eshot',35)) return; noise(.1,.10,1100); },
  hit(){ beep(220,.05,.12,'square'); },
  kill(){ beep(520,.09,.14,'square'); setTimeout(()=>beep(780,.12,.14,'square'),70); },
  hurt(){ noise(.15,.25,500); },
  reload(){ beep(300,.05,.1); setTimeout(()=>beep(420,.05,.1),160); },
  pickup(){ beep(660,.07,.12,'sine'); setTimeout(()=>beep(990,.09,.12,'sine'),60); },
  empty(){ beep(1400,.04,.07); },
  dry(){ beep(1350,.035,.06,'square'); }, // tique seco: inimigo entrou no cone / tiro automático engajou
  extract(){ [523,659,784,1046].forEach((f,i)=>setTimeout(()=>beep(f,.16,.13,'sine'),i*110)); }
};

Object.assign(globalThis,{audio,masterOut,getNoiseBuf,sfxThrottle,noise,beep,sfx});
export { audio, masterOut, getNoiseBuf, noise, beep, sfx };
