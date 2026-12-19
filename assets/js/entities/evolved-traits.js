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
   bot sorteado da linhagem do aparelho (geração 0 = as 3
   personalidades; depois a linhagem evolui contra o jogador —
   ver EVOLUÇÃO CONTÍNUA no fim do arquivo). */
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

/* ============ EVOLUÇÃO CONTÍNUA NO APARELHO (v66) ============
   Pedido do usuário: os bots continuam evoluindo contra ELE. Ao fim
   de cada missão (e a cada onda da Sobrevivência), os bots que
   lutaram são avaliados (fitness), os melhores cruzam e os filhos
   sofrem mutação PEQUENA. A linhagem mora nas settings do aparelho
   (settings.evoLineage) e substitui o sorteio das 3 personalidades
   base nos spawns — a geração 0 É as 3 personalidades.
   Trava de justiça: mutação de poucos genes, ±2–8% por gene, e
   clampTraits sempre — nenhum gene sai da faixa da evolução
   offline, então a linhagem nunca vira parede além do teto que já
   existia na v65. Diversidade: 1 imigrante por geração (mutante de
   uma personalidade base) impede colapso num genoma só. */
export const LINEAGE_SCHEMA = 1;
export const LINEAGE_POPULATION = 9; // genomas guardados por geração
export const MUTATION_MAX = 0.08;    // teto da mutação por gene (±8%)

const round3 = v => Math.round(v * 1000) / 1000;
function cleanGenome(t) {
  const c = clampTraits(t), out = {};
  for (const k of TRAIT_KEYS) out[k] = round3(c[k]);
  return out;
}
/* Geração 0: as 3 personalidades campeãs da evolução offline. */
export function baseLineage() {
  return { v: LINEAGE_SCHEMA, generation: 0,
    genomes: EVOLVED_PERSONALITIES.map(p => cleanGenome(p.traits)) };
}
/* Valida o que veio do localStorage/backup: qualquer forma errada
   volta pra geração 0 em vez de quebrar o spawn. Genomas parciais
   são completados/clampados; lista vazia ou schema futuro = base. */
export function validateLineage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return baseLineage();
  if (raw.v !== LINEAGE_SCHEMA) return baseLineage();
  if (!Array.isArray(raw.genomes) || !raw.genomes.length) return baseLineage();
  const genomes = raw.genomes.slice(0, LINEAGE_POPULATION)
    .filter(g => g && typeof g === 'object' && !Array.isArray(g))
    .map(cleanGenome);
  if (!genomes.length) return baseLineage();
  const generation = (typeof raw.generation === 'number' && Number.isFinite(raw.generation))
    ? Math.max(0, Math.min(100000, Math.floor(raw.generation))) : 0;
  return { v: LINEAGE_SCHEMA, generation, genomes };
}
/* Sorteia um genoma da linhagem pro spawn (cópia clampada). */
export function pickFromLineage(lineage, rng) {
  const lin = validateLineage(lineage);
  const r = typeof rng === 'function' ? rng : Math.random;
  const g = lin.genomes[Math.min(lin.genomes.length - 1,
    Math.floor(r() * lin.genomes.length))];
  return clampTraits(g);
}
/* Fitness de um bot na missão/onda: dano causado ao jogador manda,
   tempo em combate conta menos, sobreviver com vida conta um pouco
   e abater o jogador pesa muito. Morrer rápido sem causar dano ≈ 0.
   stats = {dmg, combatT (s), killedPlayer, alive, hpFrac}. */
export function fitnessOf(stats) {
  const s = stats || {};
  const dmg = Math.max(0, Number(s.dmg) || 0);
  const combatT = Math.max(0, Number(s.combatT) || 0);
  const hpFrac = Math.max(0, Math.min(1, Number(s.hpFrac) || 0));
  return dmg * 1.0
    + Math.min(combatT, 90) * 0.35
    + (s.alive ? 6 + hpFrac * 10 : 0)
    + (s.killedPlayer ? 160 : 0);
}
/* Mutação pequena: cada gene tem 35% de chance de andar ±2–8%
   (multiplicativo; gene perto de zero anda aditivo pequeno pra não
   ficar preso). Resultado sempre dentro de TRAIT_DEFS. */
export function mutateGenome(traits, rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const out = clampTraits(traits);
  for (const k of TRAIT_KEYS) {
    if (r() >= 0.35) continue;
    const step = 0.02 + r() * (MUTATION_MAX - 0.02);
    const dir = r() < 0.5 ? -1 : 1;
    out[k] = Math.abs(out[k]) < 0.05
      ? out[k] + dir * step * 0.5
      : out[k] * (1 + dir * step);
  }
  return cleanGenome(out);
}
/* Crossover uniforme: cada gene vem de um dos pais. */
export function crossoverGenomes(a, b, rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const ca = clampTraits(a), cb = clampTraits(b), out = {};
  for (const k of TRAIT_KEYS) out[k] = r() < 0.5 ? ca[k] : cb[k];
  return cleanGenome(out);
}
/* Uma geração nova a partir dos bots avaliados.
   evaluated = [{traits, fitness}] (só bots com personalidade;
   boss/minion ficam fora quem chama). Sem avaliados suficientes,
   devolve a linhagem como está (geração não sobe à toa).
   Filhos: 1 elite (melhor, mutação mínima), 1 imigrante (mutante
   de personalidade base, diversidade) e o resto crossover de pais
   escolhidos por torneio entre os melhores + mutação pequena. */
export function evolveLineage(lineage, evaluated, rng) {
  const lin = validateLineage(lineage);
  const r = typeof rng === 'function' ? rng : Math.random;
  const pool = (Array.isArray(evaluated) ? evaluated : [])
    .filter(e => e && e.traits && typeof e.fitness === 'number' && Number.isFinite(e.fitness))
    .map(e => ({ traits: clampTraits(e.traits), fitness: e.fitness }))
    .sort((a, b) => b.fitness - a.fitness);
  if (pool.length < 2) return lin;
  const parents = pool.slice(0, Math.max(2, Math.ceil(pool.length / 2)));
  const pickParent = () => { // torneio de 2 entre os melhores
    const a = parents[Math.floor(r() * parents.length)];
    const b = parents[Math.floor(r() * parents.length)];
    return (a.fitness >= b.fitness ? a : b).traits;
  };
  const genomes = [];
  genomes.push(mutateGenome(pool[0].traits, r)); // elite com mutação pequena
  const base = EVOLVED_PERSONALITIES[Math.floor(r() * EVOLVED_PERSONALITIES.length)];
  genomes.push(mutateGenome(base.traits, r)); // imigrante: diversidade
  while (genomes.length < LINEAGE_POPULATION)
    genomes.push(mutateGenome(crossoverGenomes(pickParent(), pickParent(), r), r));
  return { v: LINEAGE_SCHEMA, generation: lin.generation + 1, genomes };
}
