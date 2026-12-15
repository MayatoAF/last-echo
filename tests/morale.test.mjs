import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moraleAfterAllyDeath, moraleAfterDamage, isWavering, shouldRout } from '../assets/js/entities/morale.js';

test('morte de aliado derruba, com teto por janela', () => {
  assert.equal(moraleAfterAllyDeath(100, 0, 0.3, true).morale, 66);
  assert.equal(moraleAfterAllyDeath(66, 55, 0.3, true).morale, 66); // teto atingido
});
test('saudável e não atingido tem piso', () => {
  assert.equal(moraleAfterAllyDeath(30, 0, 0.9, false).morale, 25);
  assert.equal(moraleAfterAllyDeath(30, 0, 0.9, true).morale, 0);
});
test('vacilante e fuga', () => {
  assert.ok(isWavering(39)); assert.ok(!isWavering(40)); assert.ok(!isWavering(0));
  assert.ok(shouldRout(0, false, 'padrao'));
  assert.ok(!shouldRout(0, true, 'padrao'));
  assert.ok(!shouldRout(0, false, 'rusher'));
  assert.equal(moraleAfterDamage(100, 50, 100), 72.5); // metade do HP = -27,5
});
