import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDeadzone, pressedEdges } from '../assets/js/input/gamepad.js';
import { motionScale, requestHitStop } from '../assets/js/engine/juice.js';

test('deadzone radial preserva sinal e reescala', () => {
  assert.deepEqual(applyDeadzone(0.1, -0.1), { x: 0, y: 0 });
  const left = applyDeadzone(-1, 0);
  assert.ok(left.x < -0.99 && left.y === 0);
  const up = applyDeadzone(0, -0.5);
  assert.ok(up.y < 0 && up.y > -0.5); // reescalado, sem salto
});
test('botão dispara uma vez por aperto', () => {
  const prev = {};
  const btns = Array.from({ length: 10 }, () => ({ pressed: false }));
  btns[0].pressed = true;
  assert.deepEqual(pressedEdges(prev, btns), ['roll']);
  assert.deepEqual(pressedEdges(prev, btns), []);
  btns[0].pressed = false; pressedEdges(prev, btns);
  btns[0].pressed = true;
  assert.deepEqual(pressedEdges(prev, btns), ['roll']);
});
test('intensidade de movimento escala hit-stop', () => {
  assert.equal(motionScale({ settings: {} }), 1);
  assert.equal(motionScale({ settings: { motion: 0.5 } }), 0.5);
  const st = { settings: { motion: 0 } };
  assert.equal(requestHitStop(st, 90, 1000), false);
  const st2 = { settings: { motion: 0.5 } };
  assert.equal(requestHitStop(st2, 90, 1000), true);
  assert.equal(st2.hitStopUntil, 1045);
});
