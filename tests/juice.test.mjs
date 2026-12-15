import test from 'node:test';
import assert from 'node:assert/strict';
import { requestHitStop, hitStopActive, squash, squashScale,
  HITSTOP_KILL_MS, HITSTOP_BOSS_MS, HITSTOP_MAX_MS, HITSTOP_GAP_MS, SQUASH_MS } from '../assets/js/engine/juice.js';

test('hit-stop congela e solta no tempo pedido', () => {
  const g = {};
  assert.equal(requestHitStop(g, HITSTOP_KILL_MS, 1000), true);
  assert.equal(hitStopActive(g, 1000 + HITSTOP_KILL_MS - 1), true);
  assert.equal(hitStopActive(g, 1000 + HITSTOP_KILL_MS), false);
});

test('hit-stop não empilha além do teto nem gagueja em rajada', () => {
  const g = {};
  requestHitStop(g, HITSTOP_BOSS_MS, 0);
  requestHitStop(g, HITSTOP_BOSS_MS, 50); // dentro da janela: teto segura
  assert.ok(g.hitStopUntil <= HITSTOP_MAX_MS);
  // logo depois de soltar, o intervalo mínimo bloqueia o próximo
  assert.equal(requestHitStop(g, HITSTOP_KILL_MS, HITSTOP_MAX_MS + 10), false);
  assert.equal(requestHitStop(g, HITSTOP_KILL_MS, HITSTOP_MAX_MS + HITSTOP_GAP_MS), true);
});

test('squash comprime no eixo do corpo e volta ao normal', () => {
  const e = {};
  assert.deepEqual(squashScale(e, 0), { x: 1, y: 1 });
  squash(e, 0.16, 1000);
  const mid = squashScale(e, 1000 + SQUASH_MS / 2);
  assert.ok(mid.x < 1 && mid.y > 1, JSON.stringify(mid));
  assert.deepEqual(squashScale(e, 1000 + SQUASH_MS), { x: 1, y: 1 });
});
