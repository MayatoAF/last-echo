/* Last Echo — PERSONALIDADES EVOLUÍDAS (entities/evolved-traits.js,
   puro): traços de comportamento dos bots obtidos por evolução
   offline sobre a IA de regra existente — ideia do neuro-tanks
   (chri-loco, MIT; método estudado, implementação própria, ver
   CREDITS.md). Cada traço é um MULTIPLICADOR sobre um número que a
   IA já usa (distância ideal, strafe, reação, pausa de rajada,
   liderança, recuo, moral, suspeita, dispersão). Traço ausente ou
   igual a 1 reproduz o comportamento de sempre: sem personalidade
   aplicada, nada muda.

   Os genomas abaixo saíram do harness em last-echo-evolucao/
   (simulador headless simplificado do combate + algoritmo genético
   com currículo e avaliação em arenas nunca vistas no treino).
   Eles NÃO substituem a IA de esquadrão/moral/liderança — só
   temperam os números dela, gerando esquadrões menos previsíveis.
   Ligado por Configurações → Jogo → "Bots evoluídos" (desligado
   por padrão); quem aplica é spawnBot (bot-ai.js), um genoma por
   bot sorteado entre as personalidades. */
export const TRAIT_DEFS = [
  // [chave, mínimo, máximo]
  ['idealMult', 0.70, 1.40],
  ['strafeMult', 0.20, 2.00],
  ['strafePeriodMult', 0.40, 2.20],
  ['reactMult', 0.55, 1.70],
  ['burstPauseMult', 0.45, 1.90],
  ['leadMult', 0.00, 1.70],
  ['backMult', 0.20, 1.90],
  ['moraleSens', 0.35, 2.20],
  ['suspicionMult', 0.55, 1.90],
  ['accMult', 0.60, 1.70],
];
export const TRAIT_KEYS = TRAIT_DEFS.map(d => d[0]);

/* Genomas campeões da evolução offline (2026-12-18). Números de
   avaliação e método: last-echo-evolucao/resultados/evolucao.json.
   No teste final (200 partidas, arenas mais densas, seeds nunca
   vistas) os três fizeram 19,5–22% de vitórias contra 8% da IA
   atual nas mesmas partidas, com dano médio 45–48 contra 27 —
   a evolução saturou os genes de força (reação, pausa, liderança,
   suspeita), ou seja: ligado, é também um degrau de dificuldade,
   não só personalidade. Quem decide ligar é o jogador. */
export const EVOLVED_PERSONALITIES = [
  { name: 'Pressão', traits: { idealMult: 0.979, strafeMult: 1.37, strafePeriodMult: 0.4, reactMult: 0.611, burstPauseMult: 0.45, leadMult: 1.622, backMult: 0.2, moraleSens: 0.35, suspicionMult: 1.9, accMult: 0.788 } },
  { name: 'Cerco', traits: { idealMult: 0.988, strafeMult: 1.664, strafePeriodMult: 1.49, reactMult: 0.55, burstPauseMult: 0.6, leadMult: 1.485, backMult: 0.634, moraleSens: 0.769, suspicionMult: 1.786, accMult: 0.838 } },
  { name: 'Vaivém', traits: { idealMult: 0.893, strafeMult: 1.892, strafePeriodMult: 0.4, reactMult: 0.559, burstPauseMult: 0.5, leadMult: 1.545, backMult: 1.671, moraleSens: 0.471, suspicionMult: 1.887, accMult: 0.6 } },
];

export function clampTraits(t) {
  const out = {};
  for (const [k, lo, hi] of TRAIT_DEFS) {
    const v = t && typeof t[k] === 'number' && Number.isFinite(t[k]) ? t[k] : 1;
    out[k] = Math.min(hi, Math.max(lo, v));
  }
  return out;
}
/* Lê um traço do bot; sem personalidade, o padrão é 1 (neutro). */
export function traitOf(bot, key) {
  const t = bot && bot.traits;
  const v = t ? t[key] : null;
  return (typeof v === 'number' && Number.isFinite(v)) ? v : 1;
}
/* Sorteia uma personalidade para o bot (rng injetável p/ teste).
   Sem personalidades ou desligado, devolve null = IA de sempre. */
export function pickPersonality(rng) {
  if (!EVOLVED_PERSONALITIES.length) return null;
  const r = typeof rng === 'function' ? rng : Math.random;
  const p = EVOLVED_PERSONALITIES[Math.min(EVOLVED_PERSONALITIES.length - 1,
    Math.floor(r() * EVOLVED_PERSONALITIES.length))];
  return clampTraits(p.traits);
}
