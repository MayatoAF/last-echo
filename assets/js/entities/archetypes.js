/* Last Echo — ARQUÉTIPOS DE BOT + ESCALA DE MISSÃO (entities/archetypes.js,
   Frente 2 da revisão de design): lógica PURA dos 6 arquétipos de bot
   comum (corpo, arma, distância ideal, papel no esquadrão, rádio do
   suporte, granada do granadeiro) e da curva de composição por missão/
   onda. Sem DOM e sem store — importável em Node
   (tests/archetypes.test.mjs), como squad-ai.js e hero-rules.js.
   Quem liga isto ao jogo: bot-ai.js (spawn e comportamento),
   squad-ai.js (papel/distância/rádio), jogo.js (composição no spawn)
   e os renderers (silhueta/cor/marcador por arquétipo). Bosses ficam
   fora: arquétipo é só de bot comum. O "porquê" dos números e a
   tabela missão→composição: docs/decisoes.md.

   Antes desta frente todo bot comum tinha o mesmo corpo (vida 55–85,
   raio 15, velocidade 105–130) e só mudava a arma — o "tipo" era só
   silhueta/cor. Agora o arquétipo define o corpo e o comportamento
   base; o papel do esquadrão (squad-ai.js) continua valendo por cima:
   pesado = tanque (frente), rusher = rush (pinça), atirador =
   atirador (atrás, segurando), padrão/granadeiro/suporte = padrão
   (flancos internos) — granadeiro e suporte com distância ideal
   maior, então na prática ficam atrás da linha de frente. */

/* Números BASE (antes de dificuldade e do multiplicador de missão):
   hp/speed são faixas sorteadas no spawn; a dificuldade continua
   multiplicando vida/velocidade (DIFFS em dados.js) e a inteligência
   continua escalando no squad-ai — arquétipo não muda dano da arma.
   ideal = distância de combate preferida; shortAdapt = quanto a
   distância ideal aumenta quando o esquadrão aprende que o jogador
   usa arma curta (rusher quase não recua: o trabalho dele é colar). */
export const ARCHETYPES = {
  padrao: {
    name: 'Padrão', role: 'std',
    hp: [60, 80], speed: [108, 128], r: 15,
    weapons: ['pistol', 'smg', 'rifle', 'dual', 'launcher'],
    ideal: 280, shortAdapt: 130,
    desc: 'Base de tudo: vida, velocidade e distância médias; a arma varia com a missão.',
  },
  rusher: {
    name: 'Rusher', role: 'rush',
    hp: [38, 50], speed: [158, 178], r: 13,
    weapons: ['shotgun'],
    ideal: 120, shortAdapt: 40,
    desc: 'Escopeta, rápido e frágil: cola no jogador (ideal 120) e morre com 2 tiros de pistola.',
  },
  atirador: {
    name: 'Atirador', role: 'sniper',
    hp: [48, 62], speed: [100, 118], r: 14,
    weapons: ['dmr'],
    ideal: 460, shortAdapt: 60,
    desc: 'DMR de longe (ideal 460): recua se o jogador aproxima; vida média-baixa.',
  },
  pesado: {
    name: 'Pesado', role: 'tank',
    hp: [175, 215], speed: [72, 86], r: 19,
    weapons: ['rifle', 'launcher'],
    ideal: 230, shortAdapt: 45,
    desc: 'Muita vida, devagar e grande (raio 19): a ameaça de frente do esquadrão.',
  },
  granadeiro: {
    name: 'Granadeiro', role: 'std',
    hp: [58, 74], speed: [102, 120], r: 15,
    weapons: ['rifle'],
    ideal: 340, shortAdapt: 110,
    desc: 'Fuzil + granada telegrafada: pune quem fica parado no mesmo ponto.',
  },
  suporte: {
    name: 'Suporte', role: 'std',
    hp: [62, 78], speed: [108, 126], r: 15,
    weapons: ['pistol', 'smg'],
    ideal: 330, shortAdapt: 110,
    desc: 'Rádio melhor: relata mais rápido, mais longe e repete o relato dos aliados.',
  },
};
export const ARCHETYPE_KEYS = Object.keys(ARCHETYPES);
export function archetypeOf(key) { return ARCHETYPES[key] || ARCHETYPES.padrao; }
export function roleForArchetype(key) { return archetypeOf(key).role; }

/* Teto de velocidade de bot comum: rusher (178) × Fantasma (1,12) ×
   modificador "Bots acelerados" (1,35) passaria da velocidade base do
   jogador (235) e colaria sem dar chance de fuga. O teto mantém o
   rusher assustador sem virar perseguição impossível. */
export const BOT_SPEED_CAP = 210;

/* ============ SUPORTE: RÁDIO (sem telepatia global) ============
   O suporte NÃO sabe de tudo: ele só melhora o rádio que já existe.
   Relatos DELE chegam com 45% do atraso e alcançam 45% mais longe
   (a partir da posição dele, como qualquer relato — quem está além
   disso continua sem saber). E quando um relato chega NELE, ele
   repete (relay) uma única vez para os aliados ao redor dele, com o
   atraso curto dele e confiança um pouco menor — a informação anda
   um salto a mais, não o mapa todo. Relato repetido não é repetido
   de novo (flag relayed), então não há cadeia infinita. */
export const SUPORTE_RADIO = { delayMult: 0.45, rangeMult: 1.45, relayConfMult: 0.9 };
export function radioParamsFor(archetypeKey) {
  return archetypeKey === 'suporte' ? SUPORTE_RADIO : { delayMult: 1, rangeMult: 1, relayConfMult: 1 };
}

/* ============ GRANADEIRO: GRANADA TELEGRAFADA ============
   A granada dele é um aviso, não uma surpresa: 900ms de preparação
   parado (círculo de impacto visível no ponto alvo + aviso no feed/
   som) e ~550ms de voo até o ponto TRAVADO no início da preparação
   — sair do círculo é sempre possível, ficar parado é que pune.
   Dano 34 (× dificuldade) em raio 92: menos que a granada do Titã
   (38/105) e bem menos que a do jogador (95). Cooldown próprio de
   6,5s e no máximo UMA preparação por vez no mapa inteiro (dois
   granadeiros não sincronizam o bombardeio). Só lança vendo o
   jogador (cone + LOS, a mesma regra do tiro), a 220–500px: perto
   demais não lança (seria inevitável e suicida), longe demais o
   aviso não se lê. */
export const GRENADE = {
  windupMs: 900,       // preparação telegrafada, parado e vulnerável
  flightMs: 550,       // voo até o ponto travado
  cooldownMs: 6500,    // cooldown próprio, por granadeiro
  initialCdMs: [2800, 4600], // primeiro lançamento nunca é imediato
  blastR: 92,
  dmg: 34,             // × DIFFS.eDmg na hora de lançar
  minDist: 220,
  maxDist: 500, // dentro do cone do fuzil dele (500): só lança vendo
  cancelCdMs: 2200,    // preparação cancelada (EMP/camuflagem): espera curta
};
/* Decisão pura de lançar. ctx: {archetype, sees, suspicion, engaged,
   dist, cdMs, windupMs, stunned, dead, playerDead, othersWindingUp}.
   Medidor de suspeita (v31): contato visual novo só vira granada com
   o medidor cheio; engage por som/rádio não passa pelo medidor. */
export function grenadierCanThrow(ctx) {
  if (!ctx || ctx.archetype !== 'granadeiro') return false;
  if (ctx.dead || ctx.stunned || ctx.playerDead) return false;
  if (!ctx.sees) return false;               // só vendo o jogador
  if (!ctx.engaged && (ctx.suspicion || 0) < 1) return false; // espera o medidor encher
  if (ctx.windupMs > 0 || ctx.cdMs > 0) return false;
  if (ctx.othersWindingUp > 0) return false; // um bombardeio por vez
  return ctx.dist >= GRENADE.minDist && ctx.dist <= GRENADE.maxDist;
}

/* ============ ESCALA DE MISSÃO: COMPOSIÇÃO ============
   A dificuldade cresce mais pela COMPOSIÇÃO (quantos e quais
   arquétipos) do que pela vida: o multiplicador de vida ficou mais
   suave que o linear antigo (1 + missão×0,06; missão 10 era 1,60 e
   agora é ~1,32) porque pesado/granadeiro/atirador já endurecem a
   missão. Arquétipos entram um por vez, sem parede: missão 1 só
   padrão+rusher, atirador na 2, suporte na 3, pesado na 4,
   granadeiro na 5; depois disso a mistura engrossa devagar.

   v30 (mapas maiores em 3 áreas, v29): a curva antiga (5→16 bots)
   foi desenhada para o mapa pequeno; espalhada pelas 3 áreas, a
   missão 1 virava [2,2,1] e a área atual parecia vazia (feedback do
   jogador). Totais quase dobraram (9→27, teto 32 da missão 15 em
   diante) sem inflar vida/dano: como o portão só abre ao limpar a
   área, o simultâneo ativo é ~40% do total (área 0 da missão 10 =
   11 bots; o resto está selado atrás dos portões, patrulhando).
   Tetos dos especiais subiram junto (pesado/granadeiro ≤4,
   suporte ≤3) para o aumento não virar só bot padrão. Tabela
   completa em docs/decisoes.md. */
export function missionHpMult(n) {
  const m = Math.max(1, n | 0);
  return 1 + Math.min(m - 1, 12) * 0.035 + Math.max(0, m - 13) * 0.02;
}
/* Cotas exatas por missão (1–10). Da 11 em diante: +1 bot por missão
   (rusher/atirador/pesado/granadeiro em rodízio, respeitando os
   tetos) até o total travar em 32 na missão 15 — daí em diante só a
   vida escala. */
const COMPOSITION_TABLE = [
  null,
  { padrao: 6, rusher: 3 },                                                    // 1: 9
  { padrao: 6, rusher: 3, atirador: 2 },                                       // 2: 11
  { padrao: 6, rusher: 4, atirador: 2, suporte: 1 },                          // 3: 13
  { padrao: 6, rusher: 4, atirador: 2, pesado: 1, suporte: 2 },               // 4: 15
  { padrao: 6, rusher: 4, atirador: 3, pesado: 1, granadeiro: 1, suporte: 2 },// 5: 17
  { padrao: 6, rusher: 5, atirador: 3, pesado: 2, granadeiro: 1, suporte: 2 },// 6: 19
  { padrao: 6, rusher: 6, atirador: 3, pesado: 2, granadeiro: 2, suporte: 2 },// 7: 21
  { padrao: 6, rusher: 6, atirador: 4, pesado: 2, granadeiro: 2, suporte: 3 },// 8: 23
  { padrao: 6, rusher: 7, atirador: 4, pesado: 3, granadeiro: 2, suporte: 3 },// 9: 25
  { padrao: 7, rusher: 7, atirador: 4, pesado: 3, granadeiro: 3, suporte: 3 },// 10: 27
];
export function compositionCounts(n) {
  const m = Math.max(1, n | 0);
  if (m < COMPOSITION_TABLE.length) return Object.assign({}, COMPOSITION_TABLE[m]);
  const counts = Object.assign({}, COMPOSITION_TABLE[10]);
  const additions = ['rusher', 'atirador', 'pesado', 'granadeiro', 'rusher'];
  const extra = Math.min(m - 10, additions.length);
  for (let i = 0; i < extra; i++) counts[additions[i]]++;
  return counts;
}
export function compositionTotal(counts) {
  let t = 0;
  for (const k of Object.keys(counts)) t += counts[k] || 0;
  return t;
}

/* Arma de cada arquétipo na missão n. Fixa para rusher/atirador/
   granadeiro (a arma É a identidade — e o drop, coerente); padrão
   varia por faixa de missão (lançador só da 6 em diante e raro);
   pesado ganha lançador às vezes da missão 7; suporte troca a
   pistola por SMG da missão 5. rng: função () => [0,1). */
export function weaponForArchetype(key, n, rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const m = Math.max(1, n | 0);
  switch (key) {
    case 'rusher': return 'shotgun';
    case 'atirador': return 'dmr';
    case 'granadeiro': return 'rifle';
    case 'pesado': return (m >= 7 && r() < 0.25) ? 'launcher' : 'rifle';
    case 'suporte': return (m >= 5 && r() < 0.5) ? 'smg' : 'pistol';
    default: { // padrao
      const pool = m < 2 ? ['pistol', 'pistol', 'smg', 'smg']
        : m < 4 ? ['pistol', 'smg', 'smg', 'rifle', 'rifle']
        : m < 6 ? ['pistol', 'smg', 'rifle', 'rifle', 'dual']
        : ['smg', 'rifle', 'rifle', 'dual', 'dual', 'launcher'];
      return pool[Math.min(pool.length - 1, Math.floor(r() * pool.length))];
    }
  }
}

/* Composição da missão como lista embaralhada de {archetype, weapon}.
   O embaralhamento importa: sem ele os primeiros spawns seriam
   sempre padrão e o pesado nasceria sempre no mesmo "lugar da fila".
   Com rng com seed (Contrato Diário) a lista é determinística. */
export function missionComposition(n, rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const counts = compositionCounts(n);
  const list = [];
  for (const key of ARCHETYPE_KEYS) {
    for (let i = 0; i < (counts[key] || 0); i++) {
      list.push({ archetype: key, weapon: weaponForArchetype(key, n, r) });
    }
  }
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
  }
  return list;
}

/* ============ SOBREVIVÊNCIA: ONDAS ============
   Mesma composição da campanha (onda w ≈ missão w), com total maior
   (a onda é o modo inteiro, não uma fase): alvo min(9 + (w−1)×3, 32)
   — onda 1 é a composição da missão 1 (9 bots; nasce no
   spawnMission), da 2 em diante entram reforços até o alvo (onda 5
   = 21 + boss, onda 9 em diante trava em 32). Os reforços rodiziam
   padrão/rusher/atirador/suporte respeitando a entrada gradual
   (atirador da onda 2, suporte da 3, suporte ≤3) — pesado/granadeiro
   de reforço viraria parede, os da composição base já bastam. Boss
   a cada 5 ondas continua fora daqui (jogo.js). Vida também mais
   suave que o antigo 1 + onda×0,09. */
export function waveTargetCount(w) {
  return Math.min(9 + (Math.max(1, w | 0) - 1) * 3, 32);
}
export function waveHpMult(w) {
  const m = Math.max(1, w | 0);
  return m <= 10 ? 1 + (m - 1) * 0.055 : 1.495 + Math.log2(m - 9) * 0.22;
}
export function waveComposition(w, rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const list = missionComposition(w, r);
  const target = waveTargetCount(w);
  const counts = {};
  for (const spec of list) counts[spec.archetype] = (counts[spec.archetype] || 0) + 1;
  const rotation = ['padrao', 'rusher', 'atirador', 'padrao', 'rusher', 'suporte'];
  let i = 0;
  while (list.length < target) {
    let key = rotation[i++ % rotation.length];
    if (key === 'atirador' && w < 2) key = 'padrao';
    if (key === 'suporte' && (w < 3 || (counts.suporte || 0) >= 3)) key = 'rusher';
    counts[key] = (counts[key] || 0) + 1;
    list.push({ archetype: key, weapon: weaponForArchetype(key, w, r) });
  }
  return list.slice(0, target);
}

/* Reforços da Defesa de ponto: 4 bots sem arquétipo especial pesado
   (o terminal já é o alvo; granadeiro/pesado de reforço seria parede).
   Da missão 4 entra um atirador no quarteto. */
export function reinforceComposition(n, rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const keys = (n | 0) >= 4 ? ['padrao', 'rusher', 'atirador', 'rusher'] : ['padrao', 'padrao', 'rusher', 'rusher'];
  return keys.map((key) => ({ archetype: key, weapon: weaponForArchetype(key, n, r) }));
}

/* Contrato Diário: composição de "missão 2" (11 bots, já com atirador)
   sorteada com a seed do dia — mesmo mapa/herói/arma/loot E mesmos
   inimigos para todo mundo no dia. Quem passa o rng com seed é
   jogo.js (mulberry32 de hashSeedStr(seed + '-bots')). */
export const DAILY_COMPOSITION_MISSION = 2;

/* Medidor de suspeita (ideia do game-dna vision-cones, números do
   Mayato 2026-12-14): tempo até encher conforme fração da distância
   no cone e desvio do centro. Perto/centro ~0,33 s; longe/borda ~1,41 s. */
export function suspicionFillSeconds(distFrac, angleFrac) {
  const d = Math.min(1, Math.max(0, distFrac || 0));
  const a = Math.min(1, Math.max(0, angleFrac || 0));
  return 0.22 + 0.85 * Math.pow(d, 1.3) + 0.45 * a * a;
}
export const SUSPICION_BADGE_AT = 0.35;
export const SUSPICION_DECAY_PER_SEC = 0.5;

/* Zonas de sombra (ideia do game-dna): jogador dentro de uma zona de
   sombra é visto de mais perto e a suspeita enche mais devagar.
   Boss não é enganado (mesma regra da camuflagem). */
export const SHADOW_RANGE_MULT = 0.62;
export const SHADOW_SUSPICION_MULT = 1.8;
export function inShadowZone(zones, x, y) {
  if (!zones) return false;
  for (const z of zones) if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return true;
  return false;
}
/* Isca sonora (game-dna): consumível que atrai investigação. */
export const DECOY = { perMission: 2, throwPx: 340, hearRadius: 620, pulses: 4, pulseMs: 900 };
