/* Last Echo — TRILHA SONORA ADAPTATIVA (módulo): música 100% procedural
   via WebAudio, zero arquivo de áudio, offline. Scheduler com lookahead
   sobre o relógio do AudioContext; camadas (base/combate/boss) com
   crossfade de ganhos. Identidade por tema de mapa; a camada segue o
   estado da missão (exploração → combate → boss → extração).
   A lógica pura (tema/camada/notas) é exportada e testável em Node;
   o motor só liga quando há AudioContext (gesto do usuário). */
import { game } from './store.js';
import { audio, masterOut, getNoiseBuf } from './audio.js';
import { dbgWarn } from './systems/save.js';

/* ============ LÓGICA PURA (testável) ============ */
/* Temas: raiz MIDI, andamento, progressão (raiz do acorde em semitons
   relativos + qualidade) e timbres. Galpão = metálico lento; Rua =
   synthwave escuro com arpejo; Lab = eletrônico frio e espaçado. */
export const MUSIC_THEMES = {
  galpao: { bpm: 74, root: 38, prog: [[0,'min'],[0,'min'],[-4,'maj'],[-2,'maj']],
            padWave: 'triangle', bassWave: 'square', arpWave: 'square', arp: 'metal' },
  rua:    { bpm: 92, root: 45, prog: [[0,'min'],[-4,'maj'],[3,'maj'],[-2,'maj']],
            padWave: 'sawtooth', bassWave: 'sawtooth', arpWave: 'square', arp: 'arp' },
  lab:    { bpm: 68, root: 48, prog: [[0,'min'],[3,'maj'],[-2,'maj'],[-4,'maj']],
            padWave: 'sine', bassWave: 'sine', arpWave: 'sine', arp: 'ping' },
};
export function musicThemeFor(mapId){ return MUSIC_THEMES[mapId] || MUSIC_THEMES.galpao; }
export function midiFreq(m){ return 440 * Math.pow(2, (m - 69) / 12); }
/* Notas do acorde do compasso: raiz, terça (menor/maior) e quinta. */
export function chordNotes(theme, bar){
  const [off, qual] = theme.prog[((bar % theme.prog.length) + theme.prog.length) % theme.prog.length];
  const r = theme.root + off;
  return [r, r + (qual === 'min' ? 3 : 4), r + 7];
}
/* Camada musical a partir de um retrato do estado do jogo. */
export function musicLayerFor(s){
  if(!s) return 'off';
  if(s.state === 'menu') return 'menu';
  if(s.state !== 'play') return 'off';
  if(s.missionPhase === 'extract') return 'extract';
  /* Boss só com boss vivo (ou a caminho): na Sobrevivência a fase
     continua 'boss' após ele morrer, até o spawn da próxima onda —
     a camada não pode ficar tocando o drone no respiro. */
  if(s.missionPhase === 'bossIncoming' || s.bossAlive) return 'boss';
  if((s.engaged|0) > 0 || s.recentCombat) return 'combat';
  return 'explore';
}
/* Alvos de ganho por camada (crossfade suave, sem corte seco). */
export const LAYER_GAINS = {
  off:     { base: 0,    combat: 0, boss: 0 },
  menu:    { base: 0.35, combat: 0, boss: 0 },
  explore: { base: 1,    combat: 0, boss: 0 },
  combat:  { base: 0.7,  combat: 1, boss: 0 },
  boss:    { base: 0.55, combat: 0.8, boss: 1 },
  extract: { base: 1,    combat: 0, boss: 0 },
};
export function musicVolumeFromSettings(settings){
  const v = settings && typeof settings.musicVolume === 'number' ? settings.musicVolume : 0.6;
  return Math.min(1, Math.max(0, v));
}

/* ============ MOTOR (WebAudio) ============ */
const M = {
  on: false, paused: false, themeId: 'galpao', layer: 'off', phase2: false,
  ac: null, master: null, gains: null, timer: null,
  step: 0, bar: 0, nextTime: 0, lastCombatAt: 0, nodes: 0,
};
function ensureGraph(){
  const ac = audio(); if(!ac) return null;
  if(M.ac === ac && M.master) return ac;
  try{
    M.ac = ac;
    M.master = ac.createGain();
    M.master.gain.value = musicVolumeFromSettings(game.settings) * 0.42;
    /* Filtro suave no master da música: segura o brilho para nunca
       competir com passos/tiros/telegráfia. */
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
    M.master.connect(lp); lp.connect(masterOut(ac));
    M.gains = {};
    for(const k of ['base','combat','boss']){
      const g = ac.createGain(); g.gain.value = 0; g.connect(M.master); M.gains[k] = g;
    }
  }catch(e){ dbgWarn('music: grafo falhou', e); return null; }
  return ac;
}
function applyLayerGains(fadeSec){
  if(!M.ac || !M.gains) return;
  const t = M.ac.currentTime, target = LAYER_GAINS[M.layer] || LAYER_GAINS.off;
  for(const k of ['base','combat','boss']){
    const g = M.gains[k].gain;
    try{ g.setTargetAtTime(target[k], t, (fadeSec || 1.2) / 3); }catch(e){ dbgWarn('music: ganho', e); }
  }
}
/* Nota simples com envelope; oscilador nasce, toca e morre (curto).
   Contagem de nós exposta para o probe provar que não vaza. */
function tone(freq, t, dur, vol, wave, dest, glideTo){
  const ac = M.ac; if(!ac || vol <= 0) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = wave || 'sine'; o.frequency.setValueAtTime(freq, t);
  if(glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + Math.min(0.03, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  M.nodes++; o.onended = () => { M.nodes--; try{ o.disconnect(); g.disconnect(); }catch(e){} };
}
function noiseHit(t, dur, vol, freq, type, dest){
  const ac = M.ac; if(!ac || vol <= 0) return;
  const buf = getNoiseBuf(ac); if(!buf) return;
  const src = ac.createBufferSource(); src.buffer = buf;
  src.loop = true; src.playbackRate.value = 0.7 + (M.step % 5) * 0.13;
  const f = ac.createBiquadFilter(); f.type = type || 'highpass'; f.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t); src.stop(t + dur + 0.05);
  M.nodes++; src.onended = () => { M.nodes--; try{ src.disconnect(); f.disconnect(); g.disconnect(); }catch(e){} };
}
/* Agenda um passo de 16 avos do compasso atual. */
function scheduleStep(step, bar, t, stepDur){
  const th = musicThemeFor(M.themeId);
  const notes = chordNotes(th, bar);
  const layer = M.layer;
  const barDur = stepDur * 16;
  /* --- Base: pad do acorde no início do compasso --- */
  if(step === 0){
    const padVol = layer === 'menu' ? 0.05 : 0.075;
    for(const n of notes) tone(midiFreq(n + 12), t, barDur * 1.05, padVol, th.padWave, M.gains.base);
    if(layer === 'extract'){ /* respiro: acorde maior de alívio por cima */
      const r = th.root + 12;
      for(const iv of [0, 4, 7, 12]) tone(midiFreq(r + iv), t, barDur * 1.6, 0.05, 'sine', M.gains.base);
    }
    if(layer === 'boss'){ /* drone grave do boss */
      tone(midiFreq(notes[0] - 12), t, barDur * 1.05, 0.16, 'sawtooth', M.gains.boss);
      tone(midiFreq(notes[0] - 11), t, barDur * 1.05, 0.05, 'sawtooth', M.gains.boss);
    }
  }
  /* --- Baixo pulsante (base) --- */
  const bassSteps = M.themeId === 'galpao' ? [0, 6, 8, 14] : [0, 8];
  if(layer !== 'menu' && layer !== 'extract' && bassSteps.includes(step))
    tone(midiFreq(notes[0] - 12), t, stepDur * 3.2, 0.20, th.bassWave, M.gains.base);
  if(layer === 'extract' && (step === 0 || step === 8))
    tone(midiFreq(notes[0] - 12), t, stepDur * 6, 0.12, 'sine', M.gains.base);
  /* --- Identidade do tema --- */
  if(th.arp === 'arp' && step % 2 === 0 && layer !== 'extract'){
    const seq = [0, 1, 2, 1, 0, 1, 2, 2];
    tone(midiFreq(notes[seq[(step / 2) | 0]] + 24), t, stepDur * 1.8, layer === 'menu' ? 0.035 : 0.055, th.arpWave, M.gains.base);
  } else if(th.arp === 'ping' && (step === 0 || step === 7 || step === 10)){
    tone(midiFreq(notes[step === 7 ? 2 : 1] + 24), t, stepDur * 5, 0.06, 'sine', M.gains.base);
  } else if(th.arp === 'metal' && (step === 4 || step === 12) && layer !== 'menu'){
    noiseHit(t, 0.09, 0.05, 3400, 'bandpass', M.gains.base);
    tone(midiFreq(notes[2] + 24) * 1.5, t, 0.12, 0.03, 'square', M.gains.base);
  }
  if(layer === 'extract' && step % 4 === 0){
    const seq = [0, 1, 2, 1];
    tone(midiFreq(notes[seq[step / 4]] + 24), t, stepDur * 3.5, 0.05, 'sine', M.gains.base);
  }
  /* --- Combate: percussão + baixo agressivo (camada combat) --- */
  if(step === 0 || step === 8 || (layer === 'boss' && (step === 6 || step === 14)))
    tone(120, t, 0.16, 0.5, 'sine', M.gains.combat, 42);               /* kick */
  if(step === 4 || step === 12)
    noiseHit(t, 0.11, 0.13, 1800, 'bandpass', M.gains.combat);          /* caixa */
  if(step % 4 === 2 || (M.phase2 && layer === 'boss' && step % 2 === 1))
    noiseHit(t, 0.04, 0.045, 7000, 'highpass', M.gains.combat);         /* chimbal */
  if([0, 3, 6, 8, 11, 14].includes(step))
    tone(midiFreq(notes[0] - 12), t, stepDur * 1.6, 0.16, 'sawtooth', M.gains.combat);
  /* --- Boss: toms graves marcando o compasso --- */
  if(step === 0 || step === 10)
    tone(88, t, 0.34, 0.34, 'sine', M.gains.boss, 50);
  if(M.phase2 && layer === 'boss' && step === 7)
    tone(98, t, 0.3, 0.3, 'sine', M.gains.boss, 54);
}
/* Retrato do estado para decidir a camada (poll barato no scheduler). */
function snapshot(){
  let engaged = 0;
  if(game.bots) for(const b of game.bots) if(!b.dead && !b.isBoss && b.state === 'engage') engaged++;
  if(engaged > 0) M.lastCombatAt = performance.now();
  const boss = game.bossRef && !game.bossRef.dead ? game.bossRef : null;
  return {
    state: game.state, missionPhase: game.missionPhase,
    engaged, recentCombat: performance.now() - M.lastCombatAt < 3500,
    bossAlive: !!boss, phase2: !!(boss && boss.phase2),
  };
}
function tick(){
  if(!M.on || M.paused) return;
  const ac = ensureGraph(); if(!ac) return;
  if(ac.state !== 'running'){ M.nextTime = 0; return; } /* sem gesto ainda: não empilha notas */
  const snap = snapshot();
  const layer = musicLayerFor(snap);
  if(layer !== M.layer){ M.layer = layer; applyLayerGains(layer === 'boss' ? 0.7 : 1.4); }
  M.phase2 = snap.phase2;
  const th = musicThemeFor(M.themeId);
  const bpm = th.bpm * (M.phase2 && M.layer === 'boss' ? 1.12 : 1);
  const stepDur = 60 / bpm / 4;
  if(!M.nextTime || M.nextTime < ac.currentTime - 0.1) M.nextTime = ac.currentTime + 0.06;
  while(M.nextTime < ac.currentTime + 0.28){
    scheduleStep(M.step, M.bar, M.nextTime, stepDur);
    M.nextTime += stepDur;
    M.step++; if(M.step >= 16){ M.step = 0; M.bar++; }
  }
}
function startScheduler(){
  if(M.timer) return;
  M.timer = setInterval(tick, 90);
  tick();
}
export function musicStart(themeId){
  if(themeId && MUSIC_THEMES[themeId]) M.themeId = themeId;
  M.on = true; M.paused = false; M.step = 0; M.bar = 0; M.nextTime = 0; M.lastCombatAt = 0;
  const ac = ensureGraph(); if(ac) applyLayerGains(0.8);
  startScheduler();
}
export function musicMenu(){
  /* Som desligado ou volume zerado: menu fica silencioso de verdade
     (e qualquer trilha anterior para, sem vazar camada). */
  if((game.settings && game.settings.sound === false) || musicVolumeFromSettings(game.settings) <= 0){ musicStop(); return; }
  M.themeId = 'rua'; /* base synthwave bem discreta no menu */
  M.on = true; M.paused = false; M.nextTime = 0;
  if(ensureGraph()) applyLayerGains(1.6);
  startScheduler();
}
export function musicStop(){
  M.on = false; M.layer = 'off';
  if(M.timer){ clearInterval(M.timer); M.timer = null; }
  applyLayerGains(0.5);
}
export function musicPause(){
  if(!M.on) return;
  M.paused = true;
  if(M.timer){ clearInterval(M.timer); M.timer = null; }
  /* Congela: ganhos descem rápido; notas já agendadas (≤0,28s) morrem. */
  if(M.ac && M.gains){
    const t = M.ac.currentTime;
    for(const k of ['base','combat','boss']){
      const g = M.gains[k].gain;
      try{ g.setTargetAtTime(0, t, 0.06); }catch(e){}
    }
  }
}
export function musicResume(){
  if(!M.on) return;
  M.paused = false; M.nextTime = 0; /* retoma do agora, sem atropelar */
  applyLayerGains(0.9);
  startScheduler();
}
export function musicSetVolume(){
  if(M.master && M.ac){
    const t = M.ac.currentTime;
    try{ M.master.gain.setTargetAtTime(musicVolumeFromSettings(game.settings) * 0.42, t, 0.05); }catch(e){}
  }
  if(game.settings && game.settings.sound !== false && musicVolumeFromSettings(game.settings) > 0 && !M.on && game.state === 'menu') musicMenu();
}
/* Estado para probe/diagnóstico (sem expor nós). */
export function musicDebugState(){
  return { on: M.on, paused: M.paused, theme: M.themeId, layer: M.layer, phase2: M.phase2,
           step: M.step, bar: M.bar, nodes: M.nodes,
           gains: M.gains ? { base: M.gains.base.gain.value, combat: M.gains.combat.gain.value, boss: M.gains.boss.gain.value } : null,
           master: M.master ? M.master.gain.value : null,
           acState: M.ac ? M.ac.state : null };
}
/* Primeira abertura: o navegador bloqueia áudio antes de um gesto,
   então a base do menu liga no primeiro toque/clique (audio() retoma
   o AudioContext dentro do gesto). Se som/volume estiverem desligados
   nesse gesto, ligar depois em Configurações já chama musicMenu via
   musicSetVolume — por isso o listener é de uso único. */
if(typeof document !== 'undefined'){
  document.addEventListener('pointerdown', () => {
    if(game.state === 'menu' && !(game.settings && game.settings.sound === false)
       && musicVolumeFromSettings(game.settings) > 0){
      audio(); musicMenu();
    }
  }, { once: true });
}
Object.assign(globalThis, { musicStart, musicMenu, musicStop, musicPause, musicResume, musicSetVolume, musicDebugState });
