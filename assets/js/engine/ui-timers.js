/* Last Echo — TIMERS PAUSÁVEIS (engine/ui-timers.js): registro
   único de timers com prazo que seguram o tempo restante na pausa.
   Todo timer criado se registra sozinho; pausar/retomar/resetar
   opera sobre o registro inteiro — não há lista manual para
   esquecer de atualizar. O "porquê" completo está em
   docs/decisoes.md (Timers pausáveis). Sem DOM: o relógio é
   injetável para teste em Node (tests/ui-timers.test.mjs). */

export function createUiTimers(clock){
  const now = clock && clock.now ? clock.now : () => performance.now();
  const setT = clock && clock.setTimeout ? clock.setTimeout : (fn, ms) => setTimeout(fn, ms);
  const clearT = clock && clock.clearTimeout ? clock.clearTimeout : (id) => clearTimeout(id);

  const registry = new Set(); // todos os timers vivos (armados ou segurados)
  const resetHooks = [];      // ex.: jogo.js limpa banner/feed no reset
  let paused = false;

  function arm(t){
    t.started = now();
    t.id = setT(() => { t.id = null; fire(t); }, t.remaining);
  }
  function fire(t){
    if (t.cancelled || !t.fn) return; // cancelado na pausa nunca dispara
    const fn = t.fn;
    t.fn = null;
    registry.delete(t);
    fn();
  }
  function hold(t){
    if (t.id != null){
      clearT(t.id);
      t.id = null;
      t.remaining = Math.max(0, t.remaining - (now() - t.started));
    }
  }
  function resume(t){
    if (t.cancelled || !t.fn || t.id != null) return;
    if (t.remaining > 0) arm(t); else fire(t);
  }
  function cancel(t){
    if (!t) return;
    if (t.id != null){ clearT(t.id); t.id = null; }
    t.cancelled = true; // marcado: mesmo segurado na pausa, não rearma
    t.fn = null;
    registry.delete(t);
  }

  return {
    /* kind: 'ui' (banner, feed, dano — no reset, se estava pausado,
       retoma com o tempo restante) ou 'gameplay' (spawn do boss,
       game over — no reset é CANCELADO, nunca dispara na missão
       seguinte). */
    newTimer(fn, ms, kind){
      const t = { fn, remaining: ms, started: 0, id: null, kind: kind || 'ui', cancelled: false };
      registry.add(t);
      if (!paused) arm(t);
      return t;
    },
    cancelTimer: cancel,
    pause(){
      if (paused) return;
      paused = true;
      for (const t of registry) hold(t);
    },
    resume(){
      if (!paused) return;
      paused = false;
      for (const t of [...registry]) resume(t);
    },
    /* Troca de tela/missão: hooks rodam primeiro (jogo.js cancela
       banner/feed e limpa o DOM), timers de gameplay pendentes são
       cancelados e o estado segurado é desfeito — timers de UI que
       sobraram retomam com o tempo restante. */
    reset(){
      const wasPaused = paused;
      paused = false;
      for (const hook of resetHooks) hook();
      for (const t of [...registry]) if (t.kind === 'gameplay') cancel(t);
      if (wasPaused) for (const t of [...registry]) resume(t);
    },
    onReset(hook){ resetHooks.push(hook); },
    get paused(){ return paused; },
    get size(){ return registry.size; },
  };
}

/* Instância do jogo (relógio real). jogo.js/telas.js importam
   daqui — sem typeof, sem globalThis. */
const uiTimers = createUiTimers();
export const newUiTimer = (fn, ms, kind) => uiTimers.newTimer(fn, ms, kind);
export const cancelUiTimer = (t) => uiTimers.cancelTimer(t);
export const pauseUiTimers = () => uiTimers.pause();
export const resumeUiTimers = () => uiTimers.resume();
export const resetUiTimers = () => uiTimers.reset();
export const onUiTimersReset = (hook) => uiTimers.onReset(hook);
