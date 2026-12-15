/* Last Echo — HÁPTICA (padrões puros, testáveis).
   navigator.vibrate é binário (motor liga/desliga, sem intensidade):
   intensidade se simula por PWM — pulso curto com pausa lê mais fraco
   que pulso sólido. Números na linha dos presets do web-haptics
   (MIT, estudado; implementação própria). Respeita settings.vibration. */
export const HAPTIC_PATTERNS = {
  shot:    [8],                    // toque seco do disparo
  kill:    [18],                   // abate comum
  hurt:    [35],                   // dano sofrido (pesado)
  pickup:  [8, 40, 8],             // coleta: dois toques leves
  bossKill:[30, 60, 45],           // sucesso ascendente
  explode: [45, 30, 25],           // explosão perto
  gate:    [15, 50, 25],           // portão abrindo
};
/* Throttle por padrão: tiro automático não pode virar buzz contínuo. */
const _last = {};
export function hapticAllowed(name, now, gapMs = 90) {
  if (now - (_last[name] || -1e9) < gapMs) return false;
  _last[name] = now;
  return true;
}
export function haptic(game, name, now = performance.now()) {
  if (!game || (game.settings && game.settings.vibration === false)) return false;
  const pat = HAPTIC_PATTERNS[name];
  if (!pat || typeof navigator === 'undefined' || !navigator.vibrate) return false;
  if (!hapticAllowed(name, now, name === 'shot' ? 120 : 90)) return false;
  try { navigator.vibrate(pat); return true; } catch (e) { return false; }
}
