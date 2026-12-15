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
import { buildWalzerSong } from './music-songs.js';

/* ============ LÓGICA PURA (testável) ============ */
/* Temas: raiz MIDI, andamento, progressão (raiz do acorde em semitons
   relativos + qualidade) e timbres. Synthwave nos três (pedido do Mayato): galpão escuro e
   pesado, rua clássico, lab frio — mesmos andamentos do Walzer. */
export const MUSIC_THEMES = {
  galpao: { bpm: 88, root: 38, prog: [[0,'min'],[0,'min'],[-4,'maj'],[-2,'maj']],
            padWave: 'sawtooth', bassWave: 'square', arpWave: 'square', arp: 'metal' },
  rua:    { bpm: 104, root: 45, prog: [[0,'min'],[-4,'maj'],[3,'maj'],[-2,'maj']],
            padWave: 'sawtooth', bassWave: 'sawtooth', arpWave: 'square', arp: 'arp' },
  lab:    { bpm: 96, root: 48, prog: [[0,'min'],[3,'maj'],[-2,'maj'],[-4,'maj']],
            padWave: 'sawtooth', bassWave: 'sine', arpWave: 'sine', arp: 'ping' },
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
/* Intensidade do Walzer por camada: menu/explore só base+arp leve,
   combat entra bateria+lead, boss quase tudo, extract respiro. */
export const LAYER_INTENSITY = {
  off: 0, menu: 0.1, explore: 0.28, extract: 0.32, combat: 0.65, boss: 0.95,
};
export function musicIntensityFor(layer, phase2){
  const v = LAYER_INTENSITY[layer];
  if(typeof v !== 'number') return 0;
  return layer === 'boss' && phase2 ? 1 : v;
}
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

/* ============ MOTOR WALZER (principal) ============
   Trilha tocada pelo motor Walzer (WASM em AudioWorklet, vendor
   local em assets/vendor/walzer — offline, samples locais). A
   camada do jogo vira intensidade (LAYER_INTENSITY). Se qualquer
   etapa falhar (import, worklet, WASM, sample), cai para a trilha
   procedural acima sem quebrar o jogo — importante no celular. */
const W = { player: null, mod: null, gain: null, ready: false, loading: null,
            failed: false, themeId: null, poll: null, intensity: 0 };
function walzerBase(){ return new URL('../vendor/walzer/', import.meta.url).href; }
function currentIntensity(){
  const snap = snapshot();
  M.layer = musicLayerFor(snap); M.phase2 = snap.phase2;
  return musicIntensityFor(M.layer, M.phase2);
}
function walzerPoll(){
  if(!W.ready || !M.on || M.paused) return;
  const v = currentIntensity();
  if(Math.abs(v - W.intensity) > 0.001){
    W.intensity = v;
    try{ W.player.setIntensity(v); }catch(e){ dbgWarn('music: setIntensity', e); }
  }
}
function startWalzerPoll(){
  if(W.poll) return;
  W.poll = setInterval(walzerPoll, 250); walzerPoll();
}
function proceduralStart(){
  const ac = ensureGraph(); if(ac) applyLayerGains(0.8);
  startScheduler();
}
async function tryWalzer(){
  if(W.failed){ proceduralStart(); return; }
  if(W.ready && W.player){
    try{
      if(W.themeId !== M.themeId){
        W.themeId = M.themeId;
        await W.player.update(buildWalzerSong(W.mod, M.themeId));
      }
      W.intensity = currentIntensity();
      W.player.setIntensity(W.intensity);
      if(!M.paused) await W.player.resume();
      startWalzerPoll();
      return;
    }catch(e){ dbgWarn('music: walzer update falhou, fallback procedural', e); walzerFail(); return; }
  }
  if(W.loading) return; /* ao terminar, relê M.themeId/M.on atuais */
  W.loading = (async () => {
    const ac = audio(); if(!ac) throw new Error('sem AudioContext');
    M.ac = ac;
    const mod = await import('../vendor/walzer/index.js');
    W.mod = mod;
    if(!W.gain){
      W.gain = ac.createGain();
      W.gain.gain.value = musicVolumeFromSettings(game.settings) * 0.55;
      W.gain.connect(masterOut(ac));
    }
    const base = walzerBase();
    const player = new mod.Player({
      base, audio: base + 'audio/', cache: false,
      context: ac, output: W.gain, intensity: currentIntensity(),
    });
    W.player = player; W.themeId = M.themeId;
    await player.load(buildWalzerSong(mod, M.themeId));
    if(player.missing && player.missing.length)
      throw new Error('samples faltando: ' + player.missing.join(','));
    if(player.warnings && player.warnings.length)
      dbgWarn('music: walzer warnings', player.warnings);
    W.ready = true;
    if(M.on && !M.paused){
      /* tema pode ter trocado durante o load */
      if(W.themeId !== M.themeId){ W.themeId = M.themeId; await player.update(buildWalzerSong(mod, M.themeId)); }
      W.intensity = currentIntensity(); player.setIntensity(W.intensity);
      await player.play();
      startWalzerPoll();
    }
  })();
  try{
    await Promise.race([W.loading, new Promise((_, rej) =>
      setTimeout(() => rej(new Error('walzer load timeout')), 10000))]);
  }catch(e){
    dbgWarn('music: walzer falhou, fallback procedural', e);
    walzerFail();
  }finally{ W.loading = null; }
}
function walzerFail(){
  W.failed = true; W.ready = false;
  if(W.poll){ clearInterval(W.poll); W.poll = null; }
  if(W.player){ try{ W.player.dispose(); }catch(e){} W.player = null; }
  if(M.on && !M.paused) proceduralStart();
}

export function musicStart(themeId){
  if(themeId && MUSIC_THEMES[themeId]) M.themeId = themeId;
  M.on = true; M.paused = false; M.step = 0; M.bar = 0; M.nextTime = 0; M.lastCombatAt = 0;
  tryWalzer();
}
export function musicMenu(){
  if((game.settings && game.settings.sound === false) || musicVolumeFromSettings(game.settings) <= 0){ musicStop(); return; }
  M.themeId = 'rua';
  M.on = true; M.paused = false; M.nextTime = 0;
  tryWalzer();
}
export function musicStop(){
  M.on = false; M.layer = 'off';
  if(M.timer){ clearInterval(M.timer); M.timer = null; }
  if(W.poll){ clearInterval(W.poll); W.poll = null; }
  if(W.ready && W.player){ try{ W.player.pause(); }catch(e){} }
  applyLayerGains(0.5);
}
export function musicPause(){
  if(!M.on) return;
  M.paused = true;
  if(M.timer){ clearInterval(M.timer); M.timer = null; }
  if(W.ready && W.player){ try{ W.player.pause(); }catch(e){} }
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
  M.paused = false; M.nextTime = 0;
  if(W.ready && W.player){
    try{ W.player.resume(); startWalzerPoll(); }catch(e){ walzerFail(); }
  } else if(W.failed){ applyLayerGains(0.9); startScheduler(); }
  else tryWalzer();
}
export function musicSetVolume(){
  if(W.gain){
    try{ W.gain.gain.setTargetAtTime(musicVolumeFromSettings(game.settings) * 0.55,
      (W.gain.context || {}).currentTime || 0, 0.05); }catch(e){}
  }
  if(M.master && M.ac){
    const t = M.ac.currentTime;
    try{ M.master.gain.setTargetAtTime(musicVolumeFromSettings(game.settings) * 0.42, t, 0.05); }catch(e){}
  }
  if(game.settings && game.settings.sound !== false && musicVolumeFromSettings(game.settings) > 0 && !M.on && game.state === 'menu') musicMenu();
}
/* Estado para probe/diagnóstico (sem expor nós). */
export function musicDebugState(){
  return { on: M.on, paused: M.paused, theme: M.themeId, layer: M.layer, phase2: M.phase2,
           engine: W.ready ? 'walzer' : (W.failed ? 'procedural' : 'loading'), intensity: W.intensity,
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
