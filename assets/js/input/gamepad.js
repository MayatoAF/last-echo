/* Last Echo — CONTROLE FÍSICO (Gamepad API, implementação própria;
   desenho estudado do engagefully, MIT). Polling por frame alimenta
   a mesma intenção dos joysticks touch: stick esquerdo move, direito
   mira. Botões: A rolar · B isca · X recarregar · Y trocar arma ·
   RB/RT habilidade · LT mira fina · Start pausa. */
export const PAD_DEADZONE = 0.18;
/* Deadzone radial com reescala: fora dela, magnitude vai de 0 a 1
   sem salto — e o sinal de cada eixo é preservado. */
export function applyDeadzone(x, y, dz = PAD_DEADZONE) {
  const mag = Math.hypot(x, y);
  if (mag < dz) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - dz) / (1 - dz));
  return { x: x / mag * scaled, y: y / mag * scaled };
}
export const PAD_BUTTONS = { roll: 0, decoy: 1, reload: 2, swap: 3, ability: 5, abilityAlt: 7, aim: 6, pause: 9 };
export function pressedEdges(prev, buttons) {
  const out = [];
  for (const [name, idx] of Object.entries(PAD_BUTTONS)) {
    const now = !!(buttons[idx] && buttons[idx].pressed);
    if (now && !prev[name]) out.push(name);
    prev[name] = now;
  }
  return out;
}
export function pollGamepad(game, actions) {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return false;
  let pad = null;
  for (const p of navigator.getGamepads()) if (p && p.connected) { pad = p; break; }
  if (!pad) { game.padConnected = false; return false; }
  if (!game.padConnected) {
    game.padConnected = true;
    if (typeof globalThis.feed === 'function') globalThis.feed('🎮 Controle conectado');
  }
  const L = applyDeadzone(pad.axes[0] || 0, pad.axes[1] || 0);
  const R = applyDeadzone(pad.axes[2] || 0, pad.axes[3] || 0);
  if (L.x || L.y) { game.joy.L.x = L.x; game.joy.L.y = L.y; game.padActive = true; }
  else if (game.padActive && game.joy.L.id === null) { game.joy.L.x = 0; game.joy.L.y = 0; }
  if (R.x || R.y) { game.joy.R.x = R.x; game.joy.R.y = R.y; game.padActive = true; }
  else if (game.padActive && game.joy.R.id === null) { game.joy.R.x = 0; game.joy.R.y = 0; }
  game.padAim = !!(pad.buttons[PAD_BUTTONS.aim] && pad.buttons[PAD_BUTTONS.aim].pressed);
  if (!game._padPrev) game._padPrev = {};
  for (const name of pressedEdges(game._padPrev, pad.buttons)) {
    if (name === 'abilityAlt') { if (actions.ability) actions.ability(); }
    else if (actions[name]) actions[name]();
  }
  return true;
}
