/* Last Echo — JUICE (engine/juice.js): hit-stop e squash.
   Ideia da auditoria do make-it-juicy (MIT): muda como o jogo
   responde, nunca o que ele faz — regra, dano e timing de gameplay
   intactos. Tudo atrás da configuração de shake existente: shake
   desligado, juice desligado. Funções puras, testáveis. */

export const HITSTOP_KILL_MS = 35;   // abate comum: 2 frames a 60 Hz
export const HITSTOP_BOSS_MS = 90;   // boss: o momento grande
export const HITSTOP_MAX_MS = 90;    // teto: nunca congela mais que isso
export const HITSTOP_GAP_MS = 140;   // intervalo mínimo entre hit-stops
export const SQUASH_MS = 180;        // duração da deformação
export const SQUASH_HIT_AMP = 0.16;  // bot tomando tiro
export const SQUASH_ROLL_AMP = 0.20; // jogador rolando

/* Pede um hit-stop. Não empilha: vale o maior pedido dentro da
   janela, e um novo só entra depois do intervalo mínimo — rajada
   de abates (escopeta) vira um congelamento só, não gagueira. */
export function motionScale(state){
  const m = state && state.settings ? state.settings.motion : undefined;
  return typeof m === 'number' ? Math.max(0, Math.min(1, m)) : 1;
}
export function requestHitStop(state, ms, nowMs){
  ms = ms * motionScale(state);
  if(!state || !(ms > 0)) return false;
  const until = state.hitStopUntil || 0;
  if(nowMs < until){ // já congelando: só estende até o teto
    const cap = (state.hitStopStart ?? nowMs) + HITSTOP_MAX_MS;
    const want = Math.min(nowMs + ms, cap);
    if(want > until){ state.hitStopUntil = want; return true; }
    return false;
  }
  if(nowMs - (state.hitStopLastEnd || -Infinity) < HITSTOP_GAP_MS) return false;
  state.hitStopStart = nowMs;
  state.hitStopUntil = nowMs + Math.min(ms, HITSTOP_MAX_MS);
  state.hitStopLastEnd = state.hitStopUntil;
  return true;
}

export function hitStopActive(state, nowMs){
  return !!state && nowMs < (state.hitStopUntil || 0);
}

/* Marca a entidade para deformar a partir de agora. O desenho lê
   _squashAt/_squashAmp e calcula a escala; sem estado para decair. */
export function squash(entity, amp, nowMs){
  if(!entity) return;
  entity._squashAt = nowMs;
  entity._squashAmp = amp;
}

/* Escala do squash: comprime no eixo do corpo (x, direção que
   encara) e estica no perpendicular (y), com seno amortecido —
   entra e sai suave, volume aproximadamente preservado. */
export function squashScale(entity, nowMs){
  if(!entity || !entity._squashAt) return { x: 1, y: 1 };
  const t = (nowMs - entity._squashAt) / SQUASH_MS;
  if(t < 0 || t >= 1) return { x: 1, y: 1 };
  const s = (entity._squashAmp || SQUASH_HIT_AMP) * Math.sin(Math.PI * t) * (1 - t * 0.4);
  return { x: 1 - s, y: 1 + s * 0.8 };
}
