/* Last Echo — LOOP (engine/loop.js): controle do requestAnimationFrame,
   deltaTime com clamping rigoroso (Math.min(dt, 0.05)) — uma queda brusca
   de FPS ou uma troca de aba nunca vira um passo gigante de simulação —
   e pausa automática quando a aba/janela some (visibilitychange). */
import { game } from '../store.js';
import { hitStopActive } from './juice.js';
import { createDiag, recordFrame, diagSummary } from './diag.js';

export function clampDeltaSeconds(nowMs, lastMs){
  return Math.min((nowMs - lastMs) / 1000 || 0, 0.05);
}
export function startLoop(update, draw){
  let lastT = 0;
  const diag = createDiag(); game.diag = diag;
  function frame(t){
    requestAnimationFrame(frame);
    const rawMs = lastT ? t - lastT : 0;
    const dt = clampDeltaSeconds(t, lastT);
    lastT = t;
    if (game.state === 'play' && rawMs > 0){
      recordFrame(diag, rawMs, { mission: game.mission || 0, bots: (game.bots||[]).filter(b=>!b.dead).length });
      if (t - diag.lastSave > 5000){
        diag.lastSave = t;
        try {
          const v = document.getElementById('appVersion');
          const sum = diagSummary(diag, { version: v ? v.textContent : '', renderer: game.rendererName || '' });
          if (sum) localStorage.setItem('le_diag', JSON.stringify(sum));
        } catch(e) {}
      }
    }
    if (game.state === 'play'){
      // hit-stop: simulação congela por milissegundos, desenho segue
      if (!hitStopActive(game, t)) update(dt);
      if (typeof globalThis.syncCooldownButtons === 'function') globalThis.syncCooldownButtons();
      draw();
    }
  }
  requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'play' && typeof globalThis.pauseGame === 'function') globalThis.pauseGame();
    lastT = performance.now(); // sem salto de dt ao voltar para a aba
  });
}
