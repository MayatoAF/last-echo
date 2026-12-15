import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HAPTIC_PATTERNS, hapticAllowed } from '../assets/js/engine/haptics.js';
import { revealAround, isExplored, EXPLORE_CELL } from '../assets/js/systems/zones.js';

test('padrões hápticos existem e são curtos', () => {
  for (const k of ['shot','kill','hurt','pickup','bossKill','explode','gate']) {
    assert.ok(Array.isArray(HAPTIC_PATTERNS[k]), k);
    const total = HAPTIC_PATTERNS[k].reduce((a,b)=>a+b,0);
    assert.ok(total <= 200, k+' longo demais: '+total);
  }
  assert.ok(HAPTIC_PATTERNS.hurt[0] > HAPTIC_PATTERNS.shot[0]);
});
test('throttle háptico segura repetição', () => {
  assert.equal(hapticAllowed('shot', 1000, 120), true);
  assert.equal(hapticAllowed('shot', 1050, 120), false);
  assert.equal(hapticAllowed('shot', 1200, 120), true);
});
test('exploração do minimapa revela ao redor e não longe', () => {
  const set = new Set();
  const added = revealAround(set, 1000, 1000, 460);
  assert.ok(added > 10);
  assert.equal(isExplored(set, 1000, 1000), true);
  assert.equal(isExplored(set, 1000 + EXPLORE_CELL*8, 1000), false);
  assert.equal(revealAround(set, 1000, 1000, 460), 0); // já revelado
});
