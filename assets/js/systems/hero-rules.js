/* Last Echo — REGRAS DE HERÓI (systems/hero-rules.js): lógica PURA das
   passivas com regra própria, do aprimoramento de habilidade e das
   estatísticas por herói (Frente 1 da revisão de design). Sem DOM e
   sem store — importável em Node (tests/hero-rules.test.mjs), como
   squad-ai.js. Quem liga isto ao jogo: dados.js (números/descrições),
   jogo.js (efeitos em campo), bot-ai.js (camuflagem/audição) e
   telas.js (exibição). O "porquê" de cada regra: docs/decisoes.md. */

/* ============ AUDIÇÃO (Furtivo) ============
   Raio base do tiro: 620 (o mesmo de sempre). Silenciador: ×0,4 (o
   mesmo de sempre). Furtivo: ×0,55 ADICIONAL — os dois multiplicam
   (620 × 0,4 × 0,55 ≈ 136 com silenciador; 341 sem). Passos do
   jogador também fazem barulho (regra nova, raio curto): 130 andando,
   65 com o Furtivo, metade disso mirando fechado (anda devagar).
   Quem ouve investiga a posição aproximada e relata por rádio —
   o rádio do esquadrão continua valendo, só muda QUEM ouve. */
export const SHOT_HEARING_BASE = 620;
export const SILENCER_HEARING_MULT = 0.4;
export const FURTIVO_HEARING_MULT = 0.55;
export const STEP_HEARING_BASE = 130;
export function shotHearingRadius(heroKey, attachment){
  let r = SHOT_HEARING_BASE;
  if (attachment === 'silencer') r *= SILENCER_HEARING_MULT;
  if (heroKey === 'furtivo') r *= FURTIVO_HEARING_MULT;
  return Math.round(r);
}
export function stepHearingRadius(heroKey, aiming){
  let r = STEP_HEARING_BASE;
  if (heroKey === 'furtivo') r *= 0.5;
  if (aiming) r *= 0.5;
  return Math.round(r);
}

/* ============ APRIMORAMENTO DE HABILIDADE ============
   Trilha nova comprável com pontos (como dano/cadência/pente/recarga):
   cada nível corta a recarga da habilidade em 12% (multiplicativo,
   0,88^nível) e aumenta o EFEITO dela em 15% (duração/dano/raio,
   conforme a habilidade). Teto de 3 níveis, igual às outras trilhas;
   desbloqueia no nível 5 (as outras abrem nos níveis 1–4). */
export const ABILITY_UPGRADE_MAX = 3;
export const ABILITY_UPGRADE_UNLOCK = 5;
export function abilityCdFor(baseCd, lvl){
  const l = Math.max(0, Math.min(ABILITY_UPGRADE_MAX, lvl | 0));
  return Math.round(baseCd * Math.pow(0.88, l));
}
export function abilityEffectMult(lvl){
  const l = Math.max(0, Math.min(ABILITY_UPGRADE_MAX, lvl | 0));
  return 1 + 0.15 * l;
}

/* ============ PASSIVAS COM REGRA ============ */
/* Operador — "ritmo de combate": cada abate do jogador corta 1,5s da
   recarga da Granada Frag (nunca abaixo de zero; habilidade pronta
   não acumula crédito). */
export const OPERADOR_KILL_CD_CUT = 1500;
export function operadorCdAfterKill(abilityCd){
  return Math.max(0, (abilityCd || 0) - OPERADOR_KILL_CD_CUT);
}
/* Flecha — rolar CONCLUI a recarga em andamento (os outros heróis
   cancelam a recarga ao rolar, como sempre foi). Devolve true se
   havia recarga para concluir. */
export function flechaRollFinishesReload(heroKey, reloadingMs){
  return heroKey === 'flecha' && reloadingMs > 0;
}
/* Muralha — colete regenera parado: sem tomar dano há pelo menos 4s
   E sem se mover há pelo menos 1,5s, o colete volta a 6/s até o teto
   (o colete inicial dele, 40 — kit de colete continua levando a 100,
   a regeneração só repõe até 40). Modificador Sem Colete bloqueia. */
export const MURALHA_REGEN_DELAY = 4;    // s sem tomar dano
export const MURALHA_REGEN_STILL = 1.5;  // s sem se mover
export const MURALHA_REGEN_RATE = 6;     // colete por segundo
export const MURALHA_REGEN_CAP = 40;
export function muralhaRegenTick(armor, dt, sinceDamageSec, stillSec, blocked){
  if (blocked || armor >= MURALHA_REGEN_CAP) return armor;
  if (sinceDamageSec < MURALHA_REGEN_DELAY || stillSec < MURALHA_REGEN_STILL) return armor;
  return Math.min(MURALHA_REGEN_CAP, armor + MURALHA_REGEN_RATE * dt);
}
/* Lince — marca inimigos dentro do cone: enquanto o inimigo está no
   cone (com linha de visão), a marca fica cheia (2,5s); fora do cone
   ela conta para baixo e some. O marcador em campo é FORMA (colchetes
   nos cantos) além de cor — legível no modo daltônico. */
export const LINCE_MARK_MS = 2500;
export function linceMarkTick(markMs, inCone, dtMs){
  if (inCone) return LINCE_MARK_MS;
  return Math.max(0, (markMs || 0) - dtMs);
}
/* Furtivo — Camuflagem: 3,5s em que os bots comuns não enxergam o
   jogador (só de muito perto, <110px, como a Fantasma camuflada) e
   perdem a última posição conhecida (investigam o ponto onde ele
   sumiu). Atirar quebra a camuflagem. Boss não é enganado.
   Engenheiro — Torreta Sentinela: 12s de duração, alcance 380,
   12 de dano a cada 420ms no inimigo mais próximo com linha de
   visão. Os dois efeitos escalam com o aprimoramento de habilidade. */
export const CAMO_DURATION = 3500;
export const CAMO_SEE_RADIUS = 110;
export const TURRET_DURATION = 12000;
export const TURRET_RANGE = 380;
export const TURRET_DMG = 12;
export const TURRET_ROF = 420;
export function camoDurationFor(lvl){ return Math.round(CAMO_DURATION * abilityEffectMult(lvl)); }
export function turretDurationFor(lvl){ return Math.round(TURRET_DURATION * abilityEffectMult(lvl)); }
export function turretDmgFor(lvl){ return Math.round(TURRET_DMG * abilityEffectMult(lvl)); }

/* ============ ESTATÍSTICAS POR HERÓI (medição local) ============
   Contadores vitalícios por herói, guardados no aparelho (settings,
   fora do save de campanha — sobrevivem a campanhas novas, como o
   recorde da Sobrevivência e as conquistas). O que conta:
   - played (missões jogadas): +1 a cada missão/partida INICIADA
     (campanha, Contrato Diário e Sobrevivência contam 1 por partida;
     ondas seguintes da Sobrevivência não contam de novo; reiniciar a
     missão conta como nova tentativa).
   - completed (concluídas): +1 ao extrair (missão cumprida ou
     contrato cumprido). Sobrevivência nunca "conclui" (é infinita).
   - deaths (mortes): +1 quando o jogador morre (terminal destruído
     na defesa NÃO é morte do jogador).
   - timeSec (tempo jogado): segundos em jogo (pausa não conta),
     somados ao vivo e gravados periodicamente e ao encerrar a
     partida — sair para o menu no meio mantém o tempo e a missão
     jogada, sem concluir nem morrer.
   O herói contado é o herói da partida (no Contrato, o herói do dia,
   mesmo que ainda bloqueado na campanha). */
export function emptyHeroStat(){ return { played:0, completed:0, deaths:0, timeSec:0 }; }
export function normalizeHeroStats(raw, heroKeys){
  const out = {};
  for (const k of heroKeys){
    const s = (raw && typeof raw === 'object') ? raw[k] : null;
    const num = (v) => (typeof v === 'number' && isFinite(v) && v > 0) ? Math.floor(v) : 0;
    out[k] = { played: num(s && s.played), completed: num(s && s.completed),
               deaths: num(s && s.deaths), timeSec: num(s && s.timeSec) };
  }
  return out;
}
/* Registra um evento ('played' | 'completed' | 'deaths') ou soma tempo
   ('time', com segundos). Muta e devolve o objeto de estatísticas. */
export function recordHeroStat(stats, heroKey, event, seconds){
  if (!stats || !heroKey) return stats;
  if (!stats[heroKey]) stats[heroKey] = emptyHeroStat();
  const s = stats[heroKey];
  if (event === 'time') s.timeSec += Math.max(0, seconds || 0);
  else if (event === 'played' || event === 'completed' || event === 'deaths') s[event] += 1;
  return stats;
}
export function fmtHeroTime(sec){
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h > 0) return h + 'h' + String(m).padStart(2, '0') + 'min';
  if (m > 0) return m + 'min' + String(sec % 60).padStart(2, '0') + 's';
  return sec + 's';
}

Object.assign(globalThis, { SHOT_HEARING_BASE, SILENCER_HEARING_MULT, FURTIVO_HEARING_MULT, STEP_HEARING_BASE,
  shotHearingRadius, stepHearingRadius, ABILITY_UPGRADE_MAX, ABILITY_UPGRADE_UNLOCK, abilityCdFor, abilityEffectMult,
  OPERADOR_KILL_CD_CUT, operadorCdAfterKill, flechaRollFinishesReload,
  MURALHA_REGEN_DELAY, MURALHA_REGEN_STILL, MURALHA_REGEN_RATE, MURALHA_REGEN_CAP, muralhaRegenTick,
  LINCE_MARK_MS, linceMarkTick, CAMO_DURATION, CAMO_SEE_RADIUS, TURRET_DURATION, TURRET_RANGE, TURRET_DMG, TURRET_ROF,
  camoDurationFor, turretDurationFor, turretDmgFor, emptyHeroStat, normalizeHeroStats, recordHeroStat, fmtHeroTime });
