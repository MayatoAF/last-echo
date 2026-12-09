"use strict";
/* Last Echo — ÁUDIO: sons sintetizados via WebAudio (tiros, passos usam noise/beep daqui). */
/* ============ AUDIO (sintetizado) ============ */
let AC=null;
function audio(){ if(settings && settings.sound===false) return null; if(!AC){ try{AC=new (window.AudioContext||window.webkitAudioContext)();}catch(e){} } if(AC&&AC.state==='suspended')AC.resume(); return AC; }
function noise(dur,vol,freq,type){
  const ac=audio(); if(!ac)return;
  const t=ac.currentTime, buf=ac.createBuffer(1,ac.sampleRate*dur,ac.sampleRate), d=buf.getChannelData(0);
  for(let i=0;i<d.length;i++) d[i]=(Math.random()*2-1)*(1-i/d.length);
  const src=ac.createBufferSource(); src.buffer=buf;
  const f=ac.createBiquadFilter(); f.type=type||'lowpass'; f.frequency.value=freq||1200;
  const g=ac.createGain(); g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(.001,t+dur);
  src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
}
function beep(freq,dur,vol,type){
  const ac=audio(); if(!ac)return; const t=ac.currentTime;
  const o=ac.createOscillator(), g=ac.createGain(); o.type=type||'square'; o.frequency.value=freq;
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(.001,t+dur);
  o.connect(g); g.connect(ac.destination); o.start(); o.stop(t+dur);
}
const sfx={
  shot(w){ noise(w==='shotgun'?.22:.11, w==='shotgun'?.5:.32, w==='dmr'?900:1500); },
  eshot(){ noise(.1,.10,1100); },
  hit(){ beep(220,.05,.12,'square'); },
  kill(){ beep(520,.09,.14,'square'); setTimeout(()=>beep(780,.12,.14,'square'),70); },
  hurt(){ noise(.15,.25,500); },
  reload(){ beep(300,.05,.1); setTimeout(()=>beep(420,.05,.1),160); },
  pickup(){ beep(660,.07,.12,'sine'); setTimeout(()=>beep(990,.09,.12,'sine'),60); },
  empty(){ beep(1400,.04,.07); },
  dry(){ beep(1350,.035,.06,'square'); }, // tique seco: inimigo entrou no cone / tiro automático engajou
  extract(){ [523,659,784,1046].forEach((f,i)=>setTimeout(()=>beep(f,.16,.13,'sine'),i*110)); }
};
