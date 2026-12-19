/* Testes das personalidades evoluídas (entities/evolved-traits.js):
   traço ausente é neutro (IA de sempre), clamp respeita as faixas
   da evolução e o sorteio só devolve genoma válido. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TRAIT_DEFS, TRAIT_KEYS, EVOLVED_PERSONALITIES,
  clampTraits, traitOf, pickPersonality } from '../assets/js/entities/evolved-traits.js';

describe('personalidades evoluídas', () => {
  it('bot sem traits lê 1 (neutro) em todos os traços', () => {
    for (const k of TRAIT_KEYS) {
      assert.equal(traitOf(null, k), 1);
      assert.equal(traitOf({}, k), 1);
      assert.equal(traitOf({ traits: null }, k), 1);
      assert.equal(traitOf({ traits: { [k]: 'x' } }, k), 1);
    }
  });
  it('clampTraits prende cada traço na faixa e completa o que falta com 1', () => {
    const c = clampTraits({ idealMult: 99, accMult: 0.01, leadMult: -5 });
    assert.equal(c.idealMult, 1.40);
    assert.equal(c.accMult, 0.60);
    assert.equal(c.leadMult, 0);
    assert.equal(c.strafeMult, 1);
    for (const [k, lo, hi] of TRAIT_DEFS) assert.ok(c[k] >= lo && c[k] <= hi, k);
  });
  it('toda personalidade embarcada tem os 10 traços dentro da faixa', () => {
    assert.ok(EVOLVED_PERSONALITIES.length >= 1, 'sem genoma embarcado');
    for (const p of EVOLVED_PERSONALITIES) {
      assert.ok(p.name, 'personalidade sem nome');
      for (const [k, lo, hi] of TRAIT_DEFS) {
        assert.equal(typeof p.traits[k], 'number', `${p.name}.${k}`);
        assert.ok(p.traits[k] >= lo && p.traits[k] <= hi, `${p.name}.${k}=${p.traits[k]}`);
      }
    }
  });
  it('pickPersonality devolve cópia válida e não muta o original', () => {
    const a = pickPersonality(() => 0);
    const b = pickPersonality(() => 0.999);
    assert.ok(a && b);
    a.idealMult = 0.7;
    assert.notEqual(EVOLVED_PERSONALITIES[0].traits.idealMult, 0.7);
    for (const k of TRAIT_KEYS) assert.equal(typeof b[k], 'number');
  });
  it('nenhum traço mexe em dano ou vida (só comportamento)', () => {
    for (const k of TRAIT_KEYS) assert.ok(!/dmg|hp|vida|dano/i.test(k), k);
  });
});
