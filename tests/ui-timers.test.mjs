/* Testes dos timers pausáveis (engine/ui-timers.js) com relógio
   falso injetado — sem DOM, sem esperar tempo real. Cobrem o
   mecanismo que segura banner/killfeed/dano/spawn do boss/game
   over na pausa. Rodar: npm test */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createUiTimers } from '../assets/js/engine/ui-timers.js';

/* Relógio falso: advance(ms) move o tempo e dispara os
   setTimeout vencidos, na ordem de vencimento. */
function fakeClock() {
  let now = 0, nextId = 1;
  const pending = new Map(); // id -> {fn, at}
  return {
    now: () => now,
    setTimeout: (fn, ms) => { const id = nextId++; pending.set(id, { fn, at: now + ms }); return id; },
    clearTimeout: (id) => pending.delete(id),
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let best = null;
        for (const [id, t] of pending) if (t.at <= target && (!best || t.at < best.t.at)) best = { id, t };
        if (!best) break;
        pending.delete(best.id);
        now = best.t.at;
        best.t.fn();
      }
      now = target;
    },
  };
}
function setup() {
  const clock = fakeClock();
  return { clock, timers: createUiTimers(clock) };
}

describe('ui-timers: registro único de timers pausáveis', () => {
  it('fora da pausa dispara no prazo e sai do registro', () => {
    const { clock, timers } = setup();
    let fired = 0;
    timers.newTimer(() => fired++, 1000);
    clock.advance(999);
    assert.equal(fired, 0);
    clock.advance(1);
    assert.equal(fired, 1);
    assert.equal(timers.size, 0);
  });

  it('pausar segura o tempo restante; retomar dispara com o que faltava', () => {
    const { clock, timers } = setup();
    let fired = 0;
    timers.newTimer(() => fired++, 2400); // banner
    clock.advance(400);
    timers.pause();
    clock.advance(60000); // pausa longa: nada vence
    assert.equal(fired, 0);
    timers.resume();
    clock.advance(1999);
    assert.equal(fired, 0);
    clock.advance(1); // 400 + 2000 = 2400 de tempo rodando
    assert.equal(fired, 1);
  });

  it('timer criado durante a pausa só conta depois de retomar', () => {
    const { clock, timers } = setup();
    let fired = 0;
    timers.pause();
    timers.newTimer(() => fired++, 650);
    clock.advance(10000);
    assert.equal(fired, 0);
    timers.resume();
    clock.advance(650);
    assert.equal(fired, 1);
  });

  it('cancelar durante a pausa NÃO dispara ao retomar (armadilha do _cancelUiTimer)', () => {
    const { clock, timers } = setup();
    let fired = 0;
    const t = timers.newTimer(() => fired++, 1400, 'gameplay');
    clock.advance(300);
    timers.pause();        // timer segurado, sem id armado
    timers.cancelTimer(t); // cancelamento com o timer segurado
    timers.resume();
    clock.advance(10000);
    assert.equal(fired, 0);
    assert.equal(timers.size, 0);
  });

  it('cancelar fora da pausa também não dispara; cancelar null é seguro', () => {
    const { clock, timers } = setup();
    let fired = 0;
    const t = timers.newTimer(() => fired++, 500);
    timers.cancelTimer(t);
    timers.cancelTimer(null);
    clock.advance(5000);
    assert.equal(fired, 0);
  });

  it('reset cancela os de gameplay e retoma os de UI segurados', () => {
    const { clock, timers } = setup();
    const fired = [];
    timers.newTimer(() => fired.push('boss'), 1400, 'gameplay');
    timers.newTimer(() => fired.push('dano'), 650); // ui
    clock.advance(200);
    timers.pause();
    timers.reset(); // troca de tela/missão com timers segurados
    clock.advance(10000);
    assert.deepEqual(fired, ['dano']); // gameplay nunca; UI retomou e venceu
    assert.equal(timers.paused, false);
    assert.equal(timers.size, 0);
  });

  it('reset fora da pausa cancela gameplay e não mexe nos de UI armados', () => {
    const { clock, timers } = setup();
    const fired = [];
    timers.newTimer(() => fired.push('gameover'), 650, 'gameplay');
    timers.newTimer(() => fired.push('feed'), 2700);
    timers.reset();
    clock.advance(10000);
    assert.deepEqual(fired, ['feed']);
  });

  it('hooks de reset rodam antes do cancelamento (jogo.js limpa banner/feed)', () => {
    const { clock, timers } = setup();
    const fired = [];
    const banner = timers.newTimer(() => fired.push('banner'), 2400);
    timers.onReset(() => timers.cancelTimer(banner));
    timers.pause();
    timers.reset();
    clock.advance(10000);
    assert.deepEqual(fired, []);
  });

  it('pause/resume repetidos são no-op; timer novo após reset nasce despausado', () => {
    const { clock, timers } = setup();
    let fired = 0;
    timers.pause(); timers.pause();
    timers.newTimer(() => fired++, 100);
    timers.resume(); timers.resume();
    clock.advance(100);
    assert.equal(fired, 1);
    timers.pause();
    timers.reset();
    timers.newTimer(() => fired++, 100); // missão nova: não nasce congelado
    clock.advance(100);
    assert.equal(fired, 2);
  });
});
