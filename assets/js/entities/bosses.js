/* Last Echo — BOSSES (entities/bosses.js): lógica PURA dos bosses
   (Frente 3), testável em Node sem DOM/store, como archetypes.js e
   squad-ai.js. Aqui vivem: as definições dos 5 bosses, a VARIANTE por
   ciclo (a partir do 2º ciclo cada boss volta com habilidade nova e
   nome próprio; o 3º ciclo intensifica, com teto), o padrão de ataque
   da FASE 2 de cada boss e a TELEGRÁFIA padronizada de cada golpe
   forte. A ligação com o campo (IA, dano, render) vive em bot-ai.js,
   jogo.js e nos renderers. O "porquê" está em docs/decisoes.md. */

/* Telegráfia padronizada: NENHUM golpe forte sai sem aviso visual
   prévio. O padrão é um só nos dois renderers (área de impacto
   vermelha pulsante + anel âmbar que fecha conforme o tempo acaba,
   desenhado DEPOIS da escuridão, como o laser da Fantasma) e a
   duração mínima é esta — tempo de sobra para rolar/fugir no celular
   (o rolamento dura 0,34s e anda ~210px). */
export const TELEGRAPH_MIN_MS = 750;

/* Duração da telegráfia de cada golpe forte (ms). Todas >= mínimo;
   o teste em tests/bosses.test.mjs trava isso. */
export const TELEGRAPH_MS = {
  charge: 850,        // investida do Bruto (retângulo travado)
  laser: 1000,        // tiro de DMR da Fantasma (laser travado, como sempre)
  dash: 750,          // dash lateral da Víbora (círculo de pouso)
  grenade: 900,       // granadas do Titã (círculos de impacto) + voo ~550ms
  shockwave: 900,     // variante do Bruto: onda de choque (anel)
  clones: 900,        // variante da Fantasma: clones (círculos de nascimento)
  ram: 900,           // variante do Juggernaut: investida blindada
  venom: 900,         // variante da Víbora: poça de veneno (círculo)
  summon: 900,        // variante do Titã: invocação (círculos de nascimento)
  doubleCharge: 750,  // fase 2 do Bruto: segunda investida (re-mira)
  doubleLaser: 800,   // fase 2 da Fantasma: segundo tiro de laser
  fan: 900,           // fase 2 do Juggernaut: leque de supressão (setor)
  doubleDash: 750,    // fase 2 da Víbora: segundo dash em V
  barrage: 1000,      // fase 2 do Titã: barragem de granadas em cruz
};

export const BOSSES = [
  { id: 'bruto', name: 'BRUTO', title: 'O Bruto da Escopeta', weapon: 'shotgun',
    special: 'Escopeta Devastadora', hp: 520, speed: 112, ability: 'charge',
    abilityName: 'Investida brutal',
    desc: 'Avança em linha reta com velocidade enorme. O retângulo vermelho mostra o caminho — role para o lado!',
    color: '#ff7a45', phase2Color: '#ff3b4e', phase2Shape: 'spikes',
    variant: { epithet: 'SÍSMICO', ability: 'shockwave', abilityName: 'Onda de choque',
      desc: 'Variante: bate no chão e manda um anel de choque — fique colado nele ou saia do anel; rolar também escapa.' },
    phase2: { pattern: 'doubleCharge', name: 'Investida dupla',
      desc: 'Fase 2: depois da primeira investida ele re-mira e investe de novo.' } },
  { id: 'fantasma', name: 'FANTASMA', title: 'A Fantasma', weapon: 'dmr',
    special: 'DMR Espectral', hp: 430, speed: 128, ability: 'cloak',
    abilityName: 'Camuflagem óptica',
    desc: 'Some por 3s e reposiciona. Mira com um laser fino antes do tiro de DMR — role quando o laser travar em você.',
    color: '#a78bfa', phase2Color: '#e879f9', phase2Shape: 'crown', laser: true, laserDmg: 38,
    variant: { epithet: 'GÊMEA', ability: 'clones', abilityName: 'Clones espectrais',
      desc: 'Variante: projeta clones translúcidos que atiram de DMR — os círculos mostram onde eles nascem.' },
    phase2: { pattern: 'doubleLaser', name: 'Tiro duplo espectral',
      desc: 'Fase 2: o laser dispara duas vezes, cada uma com a própria mira travada.' } },
  { id: 'juggernaut', name: 'JUGGERNAUT', title: 'O Juggernaut Blindado', weapon: 'rifle',
    special: 'Fuzil Fortaleza', hp: 680, speed: 92, ability: 'shield',
    abilityName: 'Escudo frontal',
    desc: 'Levanta um escudo invencível por 2,5s. Blindado de frente: dano reduzido — ataque pelas costas ou após um EMP para dano crítico.',
    color: '#22d3ee', phase2Color: '#38bdf8', phase2Shape: 'plates', frontArmor: true,
    variant: { epithet: 'ARÍETE', ability: 'ram', abilityName: 'Investida blindada',
      desc: 'Variante: investe com a placa frontal — retângulo largo e lento, dano pesado se pegar.' },
    phase2: { pattern: 'fan', name: 'Leque de supressão',
      desc: 'Fase 2: varre um setor à frente com um leque de tiros — saia do setor desenhado.' } },
  { id: 'vibora', name: 'VÍBORA', title: 'A Víbora Veloz', weapon: 'smg',
    special: 'SMG Veneno', hp: 460, speed: 152, ability: 'dash',
    abilityName: 'Dash lateral + rajada',
    desc: 'Desvia para os lados e cospe rajadas de SMG. O círculo mostra onde ela vai pousar. EMP nela funciona muito bem.',
    color: '#2ee06f', phase2Color: '#a3e635', phase2Shape: 'tail',
    variant: { epithet: 'PEÇONHENTA', ability: 'venom', abilityName: 'Poça de veneno',
      desc: 'Variante: cospe veneno no ponto marcado — a poça fica no chão queimando quem pisar.' },
    phase2: { pattern: 'doubleDash', name: 'Dash duplo em V',
      desc: 'Fase 2: o dash vira dois, em V, cada um com o círculo de pouso avisado.' } },
  { id: 'tita', name: 'TITÃ', title: 'O Titã Artillheiro', weapon: 'rifle',
    special: 'Fuzil Titã + Granadas', hp: 760, speed: 98, ability: 'grenade',
    abilityName: 'Chuva de granadas',
    desc: 'Arremessa granadas nos círculos marcados. Nunca fique parado dentro de um círculo.',
    color: '#ffb020', phase2Color: '#ff7a45', phase2Shape: 'mortars',
    variant: { epithet: 'COMANDANTE', ability: 'summon', abilityName: 'Invocação de minions',
      desc: 'Variante: chama minions nos círculos marcados — limpe-os ou foque o Titã.' },
    phase2: { pattern: 'barrage', name: 'Barragem em cruz',
      desc: 'Fase 2: a chuva vira barragem — quatro granadas em cruz ao redor de você.' } },
];

/* Boss da missão n (campanha/Contrato): o ciclo de 5 de sempre. */
export function bossForMission(n) {
  const m = Math.max(1, n | 0);
  return BOSSES[(m - 1) % BOSSES.length];
}

/* Ciclo do encontro: missões 1–5 = ciclo 1, 6–10 = ciclo 2 (variante),
   11–15 = ciclo 3 (variante intensificada), e assim por diante. */
export function bossCycleFor(n) {
  return Math.floor((Math.max(1, n | 0) - 1) / BOSSES.length) + 1;
}

/* Nível da variante: 0 = boss original (ciclo 1), 1 = variante
   (ciclo 2), 2 = variante intensificada (ciclo 3+). O teto no 2 é de
   propósito: ciclo 4+ não vira parede de dificuldade — a vida já
   escala com a missão/onda. */
export function variantTierForCycle(cycle) {
  return Math.max(0, Math.min(2, (cycle | 0) - 1));
}

/* Encontro de boss resolvido para um modo:
   - campanha/Contrato: número = missão (boss e ciclo pela missão);
   - sobrevivência: boss a cada 5 ondas ROTACIONA pelos 5 (onda 5 =
     1º encontro, 10 = 2º, ..., 30 = Bruto variante) em vez de ser
     sempre o Titã, como era quando o número da onda entrava direto
     no ciclo de 5. A vida continua escalando pela onda (hpNumber). */
export function bossEncounterFor(mode, mission, wave) {
  let n, hpNumber;
  if (mode === 'survival') {
    hpNumber = Math.max(1, wave | 0);
    n = Math.max(1, Math.round(hpNumber / 5));
  } else {
    n = Math.max(1, mission | 0);
    hpNumber = n;
  }
  const def = bossForMission(n);
  const cycle = bossCycleFor(n);
  const tier = variantTierForCycle(cycle);
  const displayName = tier > 0
    ? def.name + ' ' + def.variant.epithet + (tier > 1 ? ' II' : '')
    : def.name;
  return { def, index: (n - 1) % BOSSES.length, number: n, hpNumber,
    cycle, tier, isVariant: tier > 0, displayName };
}

/* Vida do boss: a fórmula de sempre (base × (0,85 + número×0,14) ×
   dificuldade). A variante NÃO ganha vida extra — a novidade é a
   habilidade, não um saco de pancadas maior. */
export function bossHpFor(def, hpNumber, diffIdx) {
  const mult = diffIdx === 0 ? 0.8 : diffIdx === 2 ? 1.25 : 1;
  return Math.round(def.hp * (0.85 + Math.max(1, hpNumber | 0) * 0.14) * mult);
}

/* Fase 2 dispara UMA vez, ao cruzar abaixo de 50% de vida. */
export function shouldEnterPhase2(hp, maxhp, already) {
  return !already && hp > 0 && maxhp > 0 && hp / maxhp < 0.5;
}

/* Golpes fortes de um boss num dado estado (tier da variante + fase):
   cada um com a duração da telegráfia. É a lista que o teste usa para
   travar "golpe forte sem telegráfia não existe". Habilidades
   defensivas (camuflagem, escudo) não são golpe e ficam fora; o tiro
   normal da arma segue a regra do cone, como sempre. */
export function strongAttacksFor(def, tier, phase2) {
  const out = [];
  const base = { charge: 'charge', laser: 'laser', dash: 'dash', grenade: 'grenade' };
  if (def.laser) out.push({ kind: 'laser', telegraphMs: TELEGRAPH_MS.laser, source: 'base' });
  else if (base[def.ability]) out.push({ kind: base[def.ability], telegraphMs: TELEGRAPH_MS[base[def.ability]], source: 'base' });
  if (tier > 0) out.push({ kind: def.variant.ability, telegraphMs: TELEGRAPH_MS[def.variant.ability], source: 'variant' });
  if (phase2) out.push({ kind: def.phase2.pattern, telegraphMs: TELEGRAPH_MS[def.phase2.pattern], source: 'phase2' });
  return out;
}

/* Quantos clones/minions a variante chama (ciclo 2 / ciclo 3+). */
export function summonCountFor(tier) { return tier >= 2 ? 3 : tier === 1 ? 2 : 0; }
/* Teto de minions/clones vivos ao mesmo tempo (performance + justiça). */
export function summonCapFor(tier) { return tier >= 2 ? 4 : 3; }

/* Onda de choque do Bruto variante: anel entre innerR e outerR em
   volta do ponto travado. Colado nele (< innerR) ou fora do anel,
   escapa; rolar/escudo também (quem aplica é jogo.js/bot-ai.js). */
export const SHOCKWAVE = { innerR: 58, outerR: 178, dmg: 26 };
export function inShockwaveBand(dist, outerR) {
  return dist >= SHOCKWAVE.innerR && dist <= (outerR || SHOCKWAVE.outerR);
}

/* Poça de veneno da Víbora variante: dano por tick enquanto pisar. */
export const VENOM = { r: 96, ttlMs: 4200, tickMs: 500, tickDmg: 3.5 };

/* Dano dos golpes fortes novos (antes do multiplicador de
   dificuldade): alto, mas todos evitáveis pela telegráfia. */
export const BOSS_HIT_DMG = {
  charge: 22,        // como sempre foi
  ram: 30,           // investida blindada: mais lenta e larga, bate mais
  fanBullet: 17,     // cada tiro do leque (5 tiros em setor)
  shockwave: SHOCKWAVE.dmg,
};

/* Checker de telegráfia (ideia do game-dna boss-telegraphs): prova
   automática, rodável em CI, de que (1) nenhum golpe forte de nenhum
   boss, variante ou fase 2 resolve antes do mínimo, e (2) um jogador
   que reage e rola sai da maior área circular antes do impacto,
   enquanto quem fica parado dentro é atingido. Retorna a lista de
   violações (vazia = justo). */
export const ESCAPE = { reactionMs: 200, rollSpeedPxS: 620, rollMs: 340, biggestCircleR: 105 };
export function escapeTimeMs(radiusPx) {
  const r = Math.max(0, radiusPx || 0);
  return ESCAPE.reactionMs + (r / ESCAPE.rollSpeedPxS) * 1000;
}
export function lintTelegraphs() {
  const violations = [];
  for (const [kind, ms] of Object.entries(TELEGRAPH_MS)) {
    if (!(ms >= TELEGRAPH_MIN_MS)) violations.push(kind + ': telegráfia de ' + ms + ' ms abaixo do mínimo de ' + TELEGRAPH_MIN_MS + ' ms');
  }
  for (const def of BOSSES) {
    for (const tier of [0, 1, 2]) {
      for (const phase2 of [false, true]) {
        const attacks = strongAttacksFor(def, tier, phase2);
        // Boss defensivo (Juggernaut base: escudo) pode não ter golpe forte
        // num estado — o checker só cobra os golpes que existem.
        for (const a of attacks) {
          if (!(a.telegraphMs >= TELEGRAPH_MIN_MS)) {
            violations.push(def.id + '/' + a.kind + ' (' + a.source + '): ' + a.telegraphMs + ' ms abaixo do mínimo');
          }
          if (escapeTimeMs(ESCAPE.biggestCircleR) >= a.telegraphMs) {
            violations.push(def.id + '/' + a.kind + ': sem tempo de rolar pra fora da maior área (' +
              Math.round(escapeTimeMs(ESCAPE.biggestCircleR)) + ' ms necessários, telegráfia de ' + a.telegraphMs + ' ms)');
          }
        }
      }
    }
  }
  return violations;
}
