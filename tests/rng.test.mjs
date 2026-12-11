/* Testes de engine/rng.js: o gerador determinístico do Contrato Diário
   e a troca/restauração da fonte. Rodar: node --test tests/*.test.mjs */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const rng = await import('../assets/js/engine/rng.js');

describe('mulberry32', () => {
  it('mesma seed gera a mesma sequência', () => {
    const a = rng.mulberry32(20261210);
    const b = rng.mulberry32(20261210);
    for (let i = 0; i < 50; i++) assert.equal(a(), b());
  });
  it('seeds diferentes geram sequências diferentes', () => {
    const a = rng.mulberry32(1);
    const b = rng.mulberry32(2);
    let diff = 0;
    for (let i = 0; i < 20; i++) if (a() !== b()) diff++;
    assert.ok(diff > 15);
  });
  it('valores sempre em [0,1)', () => {
    const g = rng.mulberry32(42);
    for (let i = 0; i < 1000; i++) { const v = g(); assert.ok(v >= 0 && v < 1); }
  });
});

describe('setRng / rngNow', () => {
  it('instala a fonte com seed e restaura o padrão com setRng(null)', () => {
    rng.setRng(rng.mulberry32(7));
    const first = rng.rngNow();
    rng.setRng(rng.mulberry32(7));
    assert.equal(rng.rngNow(), first); // determinístico enquanto instalado
    rng.setRng(null);
    const a = rng.rngNow(), b = rng.rngNow();
    assert.ok(a >= 0 && a < 1 && b >= 0 && b < 1);
  });
  it('setRng com valor não-função volta ao padrão', () => {
    rng.setRng('nada');
    assert.ok(rng.rngNow() >= 0 && rng.rngNow() < 1);
    rng.setRng(null);
  });
});
