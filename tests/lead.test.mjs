import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadFactor, leadPoint } from '../assets/js/entities/lead.js';

test('fator por dificuldade', () => {
  assert.equal(leadFactor(0), 0.35);
  assert.equal(leadFactor(1), 0.55);
  assert.equal(leadFactor(2), 0.75);
  assert.equal(leadFactor(9), 0.75);
});
test('liderança projeta pela velocidade e tempo de voo', () => {
  // alvo a 980px, bala 980px/s = 1s de voo; alvo anda 200px/s de lado
  const full = leadPoint(0, 0, 980, 0, 0, 200, 980, 1);
  assert.equal(full.y, 200);
  const partial = leadPoint(0, 0, 980, 0, 0, 200, 980, 0.55);
  assert.ok(Math.abs(partial.y - 110) < 0.001);
  assert.deepEqual(leadPoint(0, 0, 100, 50, 10, 10, 0, 0.55), { x: 100, y: 50 });
});
