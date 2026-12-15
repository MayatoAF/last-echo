import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneBands, zoneForY, zoneSplit, gateShouldOpen, survivalZonesUnlocked } from '../assets/js/systems/zones.js';

test('zoneBands: 3 faixas que cobrem a altura sem buraco', () => {
  const bands = zoneBands(2700);
  assert.equal(bands.length, 3);
  assert.equal(bands[2].y0, 0);
  assert.equal(bands[0].y1, 2700);
  assert.equal(bands[1].y0, bands[2].y1);
  assert.equal(bands[0].y0, bands[1].y1);
});

test('zoneForY: spawn embaixo é área 0, topo é área 2', () => {
  assert.equal(zoneForY(2600, 2700), 0);
  assert.equal(zoneForY(1350, 2700), 1);
  assert.equal(zoneForY(100, 2700), 2);
});

test('zoneSplit: soma exata e pelo menos 1 por área', () => {
  for (let n = 3; n <= 20; n++) {
    const [a, b, c] = zoneSplit(n);
    assert.equal(a + b + c, n, `n=${n}`);
    assert.ok(a >= 1 && b >= 1 && c >= 1, `n=${n} -> ${a},${b},${c}`);
  }
  assert.deepEqual(zoneSplit(5), [2, 2, 1]);
  assert.deepEqual(zoneSplit(16), [6, 6, 4]);
  assert.deepEqual(zoneSplit(0), [0, 0, 0]);
  assert.deepEqual(zoneSplit(2), [2, 0, 0]);
});

test('gateShouldOpen: só abre sem bot comum vivo da área', () => {
  const bots = [
    { zone: 0, dead: false },
    { zone: 1, dead: false },
  ];
  assert.equal(gateShouldOpen(bots, 0), false);
  bots[0].dead = true;
  assert.equal(gateShouldOpen(bots, 0), true);
  assert.equal(gateShouldOpen(bots, 1), false);
  // boss/minion não seguram o portão; área vazia abre (nunca trava)
  assert.equal(gateShouldOpen([{ zone: 2, dead: false, isBoss: true }], 2), true);
  assert.equal(gateShouldOpen([], 0), true);
});

test('survivalZonesUnlocked: áreas abrem nas ondas 3 e 6', () => {
  assert.equal(survivalZonesUnlocked(1), 1);
  assert.equal(survivalZonesUnlocked(2), 1);
  assert.equal(survivalZonesUnlocked(3), 2);
  assert.equal(survivalZonesUnlocked(5), 2);
  assert.equal(survivalZonesUnlocked(6), 3);
  assert.equal(survivalZonesUnlocked(20), 3);
});

import { zoneRoleFor, ZONE_ROLES, ELITE_HP_MULT } from '../assets/js/systems/zones.js';
test('papel da área do meio por faixa do sorteio', () => {
  assert.equal(zoneRoleFor(0), 'elite');
  assert.equal(zoneRoleFor(0.29), 'elite');
  assert.equal(zoneRoleFor(0.30), 'tesouro');
  assert.equal(zoneRoleFor(0.59), 'tesouro');
  assert.equal(zoneRoleFor(0.60), 'santuario');
  assert.equal(zoneRoleFor(0.84), 'santuario');
  assert.equal(zoneRoleFor(0.85), 'combate');
  assert.equal(zoneRoleFor(1), 'combate');
  for (const r of ['entrada','combate','elite','tesouro','santuario','boss'])
    assert.ok(ZONE_ROLES[r] && ZONE_ROLES[r].name, r);
  assert.ok(ELITE_HP_MULT > 1);
});
