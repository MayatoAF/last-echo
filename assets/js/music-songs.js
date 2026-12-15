/* Last Echo — MÚSICAS DO WALZER (módulo): as três trilhas por tema
   de mapa, escritas na linguagem do Walzer (vendor/walzer, MIT).
   Cada música é um loop de 8 compassos com grupos de intensidade:
   base sempre, arp a partir de 0.2, bateria a partir de 0.35 e
   lead/extra a partir de 0.5 — quem decide a intensidade é a
   camada do jogo (music.js). Só usa presets sintetizados e a
   bateria uzu-drumkit (Unlicense) vendorizada localmente, para
   funcionar offline no PWA. Recebe o módulo do Walzer por
   parâmetro para não importar o vendor estaticamente (fallback). */
export function buildWalzerSong(W, themeId){
  const { chord, note, sound, song, stack } = W;
  if(themeId === 'rua'){
    /* Rua à Noite: synthwave escuro em Lá menor, 92 bpm (mesma
       identidade da trilha procedural; ideias do Kanal Neon). */
    const changes = '<Am F C G Am F C E>';
    const pad = chord(changes).voicing().sound('pad').gain(0.035).room(0.45).duck(0.4, 0.18);
    const bass = chord(changes).rootNotes(2).struct('x x x x x x x x')
      .sound('sawtooth').lpf(720).gain(0.16).duck(0.35, 0.12);
    const arp = chord(changes).voicing().anchor('e5').arp('0 2 1 3 2 1 0 2 0 2 1 3 2 1 3 2')
      .sound('sawtooth').lpf(2600).gain(0.045).delay(0.22).room(0.25);
    const kick = sound('bd ~ ~ ~ bd ~ ~ ~').gain(0.85);
    const snare = sound('~ ~ sd ~ ~ ~ sd ~').gain(0.5).room(0.35);
    const hats = sound('~ hh ~ hh ~ hh ~ [hh oh]').gain(0.28).hpf(6000);
    const lead = note('<[e5 ~ c5 ~] [d5 ~ b4 ~] [a4 ~ c5 ~] [b4 ~ g#4 ~] [e5 ~ c5 ~] [d5 ~ f5 ~] [e5 ~ d5 ~] [b4 ~ g#4 ~]>')
      .sound('lead').gain(0.05).room(0.4).delay(0.2);
    return song({ title: 'Last Echo — Rua à Noite', bpm: 92, bars: 8, seed: 7,
      master: { gain: 0.9, ceiling: -1 } },
      { pad, bass, 0.2: { arp }, 0.35: { kick, snare, hats }, 0.5: { lead } });
  }
  if(themeId === 'lab'){
    /* Laboratório: eletrônico frio e espaçado em Dó menor, 68 bpm. */
    const changes = '<Cm Eb Bb Ab Cm Eb Bb G>';
    const pad = chord(changes).voicing().sound('pad').gain(0.03).room(0.55).lpf(1600);
    const bass = chord(changes).rootNotes(2).struct('x ~ ~ ~ ~ ~ x ~')
      .sound('sub').gain(0.24);
    const arp = chord(changes).voicing().anchor('g5').arp('3 ~ 1 ~ 2 ~ 1 ~')
      .sound('bell').gain(0.05).delay(0.3).room(0.5);
    const kick = sound('bd ~ ~ ~ ~ ~ bd ~').gain(0.7).lpf(900);
    const rim = sound('~ ~ rim ~ ~ ~ rim ~').gain(0.4).room(0.45);
    const hats = sound('hh ~ ~ hh ~ hh ~ ~').gain(0.16).hpf(8000);
    const lead = note('<[g5 ~ ~ eb5] [~ ~ d5 ~] [c5 ~ ~ g4] [~ ~ bb4 ~] [g5 ~ ~ eb5] [~ ~ d5 ~] [c5 ~ ~ b4] [~ ~ ~ ~]>')
      .sound('glass').gain(0.06).room(0.55).delay(0.28);
    return song({ title: 'Last Echo — Laboratório', bpm: 68, bars: 8, seed: 13,
      master: { gain: 0.9, ceiling: -1 } },
      { pad, bass, 0.2: { arp }, 0.35: { kick, rim, hats }, 0.5: { lead } });
  }
  /* Galpão Industrial: metálico e lento em Ré menor, 74 bpm. */
  const changes = '<Dm Dm Bb C Dm Dm Bb A>';
  const pad = chord(changes).voicing().sound('pad').gain(0.04).room(0.4).lpf(1500).duck(0.35, 0.2);
  const bass = chord(changes).rootNotes(2).struct('x ~ ~ x ~ ~ x ~')
    .sound('bass').gain(0.24).duck(0.3, 0.14);
  const arp = stack(
    chord(changes).voicing().anchor('d5').arp('0 ~ 2 ~ 1 ~ 3 ~')
      .sound('pluck').gain(0.05).delay(0.24).room(0.35),
    sound('~ ~ rim ~ ~ ~ rim ~').gain(0.22).room(0.4),
  );
  const kick = sound('bd ~ ~ bd ~ ~ bd ~').gain(0.9);
  const snare = sound('~ ~ sd ~ ~ ~ sd ~').gain(0.55).room(0.4);
  const hats = sound('hh ~ hh ~ hh ~ hh hh').gain(0.22).hpf(7000);
  const toms = sound('<~ ~ ~ ~ ~ ~ ~ [lt mt ht ~]>').gain(0.5).room(0.4);
  const lead = note('<[d5 ~ ~ f5] [~ a5 ~ g5] [f5 ~ ~ e5] [~ d5 ~ ~] [d5 ~ ~ f5] [~ a5 ~ g5] [f5 ~ e5 ~] [c#5 ~ ~ ~]>')
    .sound('lead').gain(0.045).room(0.45).delay(0.22);
  return song({ title: 'Last Echo — Galpão Industrial', bpm: 74, bars: 8, seed: 3,
    master: { gain: 0.9, ceiling: -1 } },
    { pad, bass, 0.2: { arp }, 0.35: { kick, snare, hats }, 0.5: { lead, toms } });
}
export const WALZER_THEMES = ['galpao', 'rua', 'lab'];
