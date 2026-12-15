/* Last Echo — LIDERANÇA DE MIRA (entities/lead.js, puro).
   Bot mira onde o jogador VAI estar quando a bala chegar, com fator
   parcial por dificuldade: total mataria a esquiva (bala lenta em
   relação ao jogador), zero era imunidade andando de lado.
   Fórmula estudada do xuner-armor (sem licença; implementação própria). */
export const LEAD_BY_DIFF = [0.35, 0.55, 0.75]; // Recruta · Operador · Fantasma
export function leadFactor(diffIdx) {
  return LEAD_BY_DIFF[Math.max(0, Math.min(2, diffIdx | 0))];
}
export function leadPoint(bx, by, tx, ty, tvx, tvy, bulletSpeed, factor) {
  if (!bulletSpeed || !factor) return { x: tx, y: ty };
  const t = Math.hypot(tx - bx, ty - by) / bulletSpeed;
  return { x: tx + tvx * t * factor, y: ty + tvy * t * factor };
}
