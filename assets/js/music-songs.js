/* Last Echo — MÚSICAS DO WALZER (módulo): SYNTHWAVE nos três temas
   de mapa e no menu (pedido do Mayato, 2026-12-14). Receita comum:
   bass pulsante em semicolcheias (sawtooth com filtro e ducking),
   pad supersaw com chorus, arp brilhante em semicolcheias, bateria
   eletrônica four-on-the-floor com snare gated e hats no contratempo,
   lead melancólico com vibrato e delay. Identidade por tema via
   tonalidade/andamento/timbre: galpão mais lento e escuro, rua o
   synthwave clássico, lab mais frio. A base (pad + bass pulsante)
   já soa synthwave sozinha — é o que toca no menu (intensidade
   0,10) e na exploração. Grupos de intensidade: base sempre, arp a
   partir de 0.2, bateria a partir de 0.35, lead a partir de 0.5 —
   quem decide é a camada do jogo (music.js). Só síntese e a bateria
   uzu-drumkit vendorizada (bd/sd/hh/oh/rim/lt/mt/ht + glass), para
   funcionar offline no PWA. Recebe o módulo do Walzer por parâmetro
   para não importar o vendor estaticamente (fallback procedural). */
function synthwave(W, cfg){
  const { chord, note, sound, song, stack } = W;
  const ch = cfg.changes;
  /* Pad supersaw: o colchão neon, com chorus e ducking no kick. */
  const pad = chord(ch).voicing().sound('supersaw')
    .unison(5).detune(0.18).spread(0.9).chorus(0.45)
    .adsr(0.4, 0.5, 0.8, 0.9).lpf(cfg.padLpf).hpf(220)
    .gain(cfg.padGain).room(0.45).duck(0.45, 0.16);
  /* Bass pulsante: semicolcheias na fundamental, filtro abrindo
     com envelope — o motor do synthwave. Acento no tempo forte. */
  const bass = chord(ch).rootNotes(2)
    .struct('x x x x x x x x x x x x x x x x')
    .accent('1 .55 .75 .55 1 .55 .75 .55 1 .55 .75 .55 1 .55 .8 .6')
    .sound('sawtooth').ftype('ladder').drive(1.15)
    .lpf(cfg.bassLpf).lpq(2.6).lpenv(1.7).lpdecay(0.09)
    .adsr(0.003, 0.12, 0.55, 0.04).gain(cfg.bassGain).duck(0.4, 0.12);
  /* Sub por baixo do pulso, só na fundamental do compasso. */
  const sub = chord(ch).rootNotes(1).struct('x ~ ~ ~ ~ ~ ~ ~')
    .sound('sub').gain(0.20);
  /* Arp brilhante em semicolcheias subindo e descendo o acorde. */
  const arp = chord(ch).voicing().anchor(cfg.arpAnchor)
    .arp('0 1 2 3 2 1 0 1 2 3 2 1 0 1 2 3')
    .sound(cfg.arpSound).unison(2).detune(0.06).spread(0.5)
    .lpf(cfg.arpLpf).adsr(0.003, 0.14, 0.15, 0.08)
    .gain(cfg.arpGain).delay(0.24).delaysync(3/16).delayfeedback(0.35)
    .room(0.28).pan(0.38).duck(0.25, 0.1);
  /* Bateria eletrônica: kick four-on-the-floor, snare gated nos
     tempos 2 e 4, hats no contratempo + semicolcheias baixinhas. */
  const kick = sound('bd bd bd bd').gain(0.95).lpf(3200);
  const snare = stack(
    sound('~ sd ~ sd').gain(0.62).gate(0.45).room(0.55).roomsize(0.9).bus(2),
    sound('~ rim ~ rim').gain(0.20).hpf(1800),
  );
  const hats = stack(
    sound('~ hh ~ hh ~ hh ~ oh').gain(0.34).hpf(6500),
    sound('hh*16').gain(0.10).hpf(8000).pan(0.62),
  );
  const toms = sound('<~ ~ ~ ~ ~ ~ ~ [ht mt lt ~]>').gain(0.45).room(0.4).bus(2);
  /* Lead melancólico: frases longas com vibrato, delay e reverb. */
  const lead = note(cfg.lead)
    .sound(cfg.leadSound).unison(2).detune(0.07).spread(0.45)
    .adsr(0.04, 0.25, 0.72, 0.35).vib(4.6, 0.12)
    .lpf(cfg.leadLpf).gain(cfg.leadGain)
    .delay(0.3).delaysync(3/8).delayfeedback(0.4).room(0.5).pan(0.56);
  return song({ title: cfg.title, bpm: cfg.bpm, bars: 8, seed: cfg.seed,
    master: { gain: 0.9, ceiling: -1,
      compressor: { threshold: -13, ratio: 2.4, attack: 0.015, release: 0.14 } } },
    { pad, bass, sub,
      0.2: { arp },
      0.35: { kick, snare, hats },
      0.5: { lead, toms } });
}

export function buildWalzerSong(W, themeId){
  if(themeId === 'rua'){
    /* Rua à Noite: synthwave clássico em Lá menor, 104 bpm.
       Am F C G — a progressão do neon. É também o tema do menu. */
    return synthwave(W, {
      title: 'Last Echo — Rua à Noite (synthwave)', bpm: 104, seed: 7,
      changes: '<Am F C G Am F C E>',
      padLpf: 2600, padGain: 0.034, bassLpf: 780, bassGain: 0.17,
      arpAnchor: 'e5', arpSound: 'sawtooth', arpLpf: 3400, arpGain: 0.042,
      leadSound: 'sawtooth', leadLpf: 3800, leadGain: 0.052,
      lead: '<[e5@3 ~ c5] [d5@3 ~ b4] [a4@2 c5@2] [b4@3 g#4] [e5@3 ~ c5] [d5@2 f5@2] [e5@3 d5] [b4@2 g#4@2]>',
    });
  }
  if(themeId === 'lab'){
    /* Laboratório: synthwave frio em Dó menor, 96 bpm — arp de
       pulso, lead de vidro, filtro mais fechado no pad. */
    return synthwave(W, {
      title: 'Last Echo — Laboratório (synthwave frio)', bpm: 96, seed: 13,
      changes: '<Cm Ab Eb Bb Cm Ab Eb G>',
      padLpf: 1900, padGain: 0.032, bassLpf: 640, bassGain: 0.16,
      arpAnchor: 'g5', arpSound: 'pulse', arpLpf: 3000, arpGain: 0.040,
      leadSound: 'glass', leadLpf: 4200, leadGain: 0.058,
      lead: '<[g5@3 ~ eb5] [d5@3 ~ bb4] [c5@2 eb5@2] [d5@3 b4] [g5@3 ~ eb5] [f5@2 ab5@2] [g5@3 f5] [d5@2 b4@2]>',
    });
  }
  /* Galpão Industrial: synthwave escuro e pesado em Ré menor,
     88 bpm — bass mais grave no filtro, pad abafado. */
  return synthwave(W, {
    title: 'Last Echo — Galpão Industrial (synthwave escuro)', bpm: 88, seed: 3,
    changes: '<Dm Bb F C Dm Bb F A>',
    padLpf: 1700, padGain: 0.036, bassLpf: 560, bassGain: 0.19,
    arpAnchor: 'd5', arpSound: 'sawtooth', arpLpf: 2600, arpGain: 0.038,
    leadSound: 'sawtooth', leadLpf: 3000, leadGain: 0.048,
    lead: '<[d5@3 ~ f5] [e5@3 ~ c#5] [d5@2 a4@2] [e5@3 c#5] [d5@3 ~ f5] [g5@2 f5@2] [e5@3 d5] [c#5@2 ~ ~]>',
  });
}
export const WALZER_THEMES = ['galpao', 'rua', 'lab'];
/* Andamentos synthwave por tema (testável, espelha o cfg acima). */
export const SYNTHWAVE_BPM = { galpao: 88, rua: 104, lab: 96 };
