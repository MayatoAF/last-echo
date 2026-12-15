/* Last Echo — MORAL DE ESQUADRÃO (entities/morale.js, puro).
   Dois estágios: vacilante (luta pior) e fuga (recua). Freios
   estudados do sand_stratagem (sem licença; implementação própria):
   perda de vizinho com teto por janela e piso para quem está
   saudável e não foi atingido — chacina não debanda tudo de uma vez. */
export const MORALE_MAX = 100;
export const WAVER_BELOW = 40;
export const ALLY_DEATH_HIT = 34;
export const NEIGHBOUR_CAP_5S = 55;
export const HEALTHY_FLOOR = 25;
export function moraleAfterAllyDeath(morale, recentNeighbourLoss, hpFrac, attackedRecently) {
  const room = Math.max(0, NEIGHBOUR_CAP_5S - recentNeighbourLoss);
  const hit = Math.min(ALLY_DEATH_HIT, room);
  let next = morale - hit;
  if (hpFrac > 0.6 && !attackedRecently) next = Math.max(HEALTHY_FLOOR, next);
  return { morale: Math.max(0, next), applied: morale - Math.max(0, next) };
}
export function moraleAfterDamage(morale, dmg, maxhp) {
  // Proporcional à fração de HP: perder metade da vida = −27,5.
  // (Antes era −0,35/pt fixo: fuga exigia 129 de dano e nunca saía.)
  return Math.max(0, morale - 55 * dmg / Math.max(1, maxhp || 100));
}
export function isWavering(morale) { return morale != null && morale < WAVER_BELOW && morale > 0; }
export function shouldRout(morale, isBoss, archetype) {
  return morale != null && morale <= 0 && !isBoss && archetype !== 'rusher';
}
