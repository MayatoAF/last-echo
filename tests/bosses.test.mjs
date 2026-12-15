/* Testes dos bosses (Frente 3): variante por ciclo, fase 2 e
   telegráfia padronizada — lógica pura de entities/bosses.js.
   Rodar: node --test tests/*.test.mjs */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOSSES, bossForMission, bossCycleFor, variantTierForCycle,
  bossEncounterFor, bossHpFor, shouldEnterPhase2, strongAttacksFor,
  TELEGRAPH_MS, TELEGRAPH_MIN_MS, summonCountFor, summonCapFor,
  SHOCKWAVE, inShockwaveBand, VENOM,
} from '../assets/js/entities/bosses.js';

describe('bosses: ciclo missão -> boss (como sempre)', () => {
  it('missões 1-5 são Bruto, Fantasma, Juggernaut, Víbora, Titã', () => {
    assert.deepEqual([1, 2, 3, 4, 5].map((n) => bossForMission(n).name),
      ['BRUTO', 'FANTASMA', 'JUGGERNAUT', 'VÍBORA', 'TITÃ']);
  });
  it('missão 6 repete o Bruto; missão 0/negativa não quebra', () => {
    assert.equal(bossForMission(6).name, 'BRUTO');
    assert.equal(bossForMission(0).name, 'BRUTO');
  });
});

describe('bosses: variante por ciclo', () => {
  it('ciclo: 1-5 = 1, 6-10 = 2, 11-15 = 3', () => {
    assert.equal(bossCycleFor(1), 1);
    assert.equal(bossCycleFor(5), 1);
    assert.equal(bossCycleFor(6), 2);
    assert.equal(bossCycleFor(10), 2);
    assert.equal(bossCycleFor(11), 3);
    assert.equal(bossCycleFor(15), 3);
  });
  it('tier da variante tem teto (ciclo 4+ não vira parede)', () => {
    assert.equal(variantTierForCycle(1), 0);
    assert.equal(variantTierForCycle(2), 1);
    assert.equal(variantTierForCycle(3), 2);
    assert.equal(variantTierForCycle(9), 2);
  });
  it('ciclo 1: boss original, sem variante e sem epíteto', () => {
    const enc = bossEncounterFor('campaign', 1);
    assert.equal(enc.isVariant, false);
    assert.equal(enc.tier, 0);
    assert.equal(enc.displayName, 'BRUTO');
  });
  it('missão 6: Bruto volta VARIANTE com nome próprio', () => {
    const enc = bossEncounterFor('campaign', 6);
    assert.equal(enc.def.name, 'BRUTO');
    assert.equal(enc.cycle, 2);
    assert.equal(enc.tier, 1);
    assert.equal(enc.isVariant, true);
    assert.equal(enc.displayName, 'BRUTO SÍSMICO');
  });
  it('missão 11: variante intensificada (II), mesmo boss', () => {
    const enc = bossEncounterFor('campaign', 11);
    assert.equal(enc.def.name, 'BRUTO');
    assert.equal(enc.tier, 2);
    assert.equal(enc.displayName, 'BRUTO SÍSMICO II');
  });
  it('cada boss tem variante com habilidade nova e epíteto', () => {
    const abilities = BOSSES.map((b) => b.variant.ability);
    assert.deepEqual(abilities, ['shockwave', 'clones', 'ram', 'venom', 'summon']);
    for (const b of BOSSES) {
      assert.ok(b.variant.epithet.length > 2, b.name + ' sem epíteto');
      assert.ok(b.variant.desc.length > 20, b.name + ' sem descrição da variante');
      assert.notEqual(b.variant.ability, b.ability, b.name + ': variante igual à base');
    }
  });
  it('sobrevivência rotaciona os bosses a cada 5 ondas', () => {
    const names = [5, 10, 15, 20, 25].map((w) => bossEncounterFor('survival', 1, w).def.name);
    assert.deepEqual(names, ['BRUTO', 'FANTASMA', 'JUGGERNAUT', 'VÍBORA', 'TITÃ']);
    assert.equal(bossEncounterFor('survival', 1, 25).isVariant, false);
  });
  it('sobrevivência: onda 30 é o Bruto variante; vida escala pela onda', () => {
    const enc = bossEncounterFor('survival', 1, 30);
    assert.equal(enc.displayName, 'BRUTO SÍSMICO');
    assert.equal(enc.hpNumber, 30);
  });
  it('variante NÃO ganha vida extra (a novidade é a habilidade)', () => {
    const def = BOSSES[0];
    assert.equal(bossHpFor(def, 6, 1), Math.round(520 * (0.85 + 6 * 0.14)));
    assert.equal(bossHpFor(def, 1, 0), Math.round(520 * 0.99 * 0.8));
    assert.equal(bossHpFor(def, 1, 2), Math.round(520 * 0.99 * 1.25));
  });
  it('clones/minions: 2 no ciclo 2, 3 no ciclo 3, com teto de vivos', () => {
    assert.equal(summonCountFor(0), 0);
    assert.equal(summonCountFor(1), 2);
    assert.equal(summonCountFor(2), 3);
    assert.ok(summonCapFor(1) >= summonCountFor(1));
    assert.ok(summonCapFor(2) <= 4);
  });
});

describe('bosses: fase 2', () => {
  it('dispara abaixo de 50%, uma única vez', () => {
    assert.equal(shouldEnterPhase2(51, 100, false), false);
    assert.equal(shouldEnterPhase2(50, 100, false), false);
    assert.equal(shouldEnterPhase2(49, 100, false), true);
    assert.equal(shouldEnterPhase2(10, 100, true), false);
    assert.equal(shouldEnterPhase2(0, 100, false), false);
  });
  it('cada boss tem padrão de fase 2 próprio e transformação', () => {
    const patterns = BOSSES.map((b) => b.phase2.pattern);
    assert.deepEqual(patterns, ['doubleCharge', 'doubleLaser', 'fan', 'doubleDash', 'barrage']);
    assert.equal(new Set(patterns).size, 5);
    for (const b of BOSSES) {
      assert.ok(b.phase2.name.length > 3, b.name + ' sem nome de fase 2');
      assert.ok(b.phase2Color && b.phase2Color !== b.color, b.name + ' sem cor de fase 2');
      assert.ok(b.phase2Shape, b.name + ' sem forma de fase 2 (daltonismo)');
    }
    assert.equal(new Set(BOSSES.map((b) => b.phase2Shape)).size, 5);
  });
});

describe('bosses: telegráfia padronizada', () => {
  it('toda duração de telegráfia é >= mínimo (tempo de rolar/fugir)', () => {
    for (const [kind, ms] of Object.entries(TELEGRAPH_MS)) {
      assert.ok(ms >= TELEGRAPH_MIN_MS, kind + ' com telegráfia curta: ' + ms);
    }
    assert.ok(TELEGRAPH_MIN_MS >= 700);
  });
  it('todo golpe forte de todo boss (base, variante, fase 2) tem telegráfia', () => {
    for (const def of BOSSES) {
      for (const tier of [0, 1, 2]) {
        for (const phase2 of [false, true]) {
          const attacks = strongAttacksFor(def, tier, phase2);
          /* Juggernaut ciclo 1 fase 1: o golpe forte dele só existe
             na variante/fase 2 (a base é escudo, defesa). */
          if (tier > 0 || phase2) assert.ok(attacks.length >= 1, def.name + ' sem golpe forte listado');
          for (const a of attacks) {
            assert.ok(a.telegraphMs >= TELEGRAPH_MIN_MS,
              `${def.name} ${a.kind} (tier ${tier}, fase2 ${phase2}) sem telegráfia suficiente`);
          }
          if (tier > 0) assert.ok(attacks.some((a) => a.source === 'variant'));
          if (phase2) assert.ok(attacks.some((a) => a.source === 'phase2'));
        }
      }
    }
  });
  it('Víbora e Titã ganharam telegráfia nos golpes base', () => {
    const vibora = BOSSES.find((b) => b.id === 'vibora');
    const tita = BOSSES.find((b) => b.id === 'tita');
    assert.equal(strongAttacksFor(vibora, 0, false)[0].kind, 'dash');
    assert.equal(strongAttacksFor(tita, 0, false)[0].kind, 'grenade');
    assert.ok(TELEGRAPH_MS.dash >= TELEGRAPH_MIN_MS);
    assert.ok(TELEGRAPH_MS.grenade >= TELEGRAPH_MIN_MS);
  });
  it('onda de choque: colado escapa, no anel apanha, longe escapa', () => {
    assert.equal(inShockwaveBand(30), false);
    assert.equal(inShockwaveBand(SHOCKWAVE.innerR), true);
    assert.equal(inShockwaveBand(120), true);
    assert.equal(inShockwaveBand(SHOCKWAVE.outerR), true);
    assert.equal(inShockwaveBand(SHOCKWAVE.outerR + 40), false);
    assert.equal(inShockwaveBand(200, 205), true); // ciclo 3: anel maior
  });
  it('veneno: poça com vida curta e tick moderado', () => {
    assert.ok(VENOM.ttlMs <= 5000);
    assert.ok(VENOM.tickDmg * (VENOM.ttlMs / VENOM.tickMs) < 40);
  });
});

import { lintTelegraphs, escapeTimeMs, ESCAPE } from '../assets/js/entities/bosses.js';
import { GRENADE } from '../assets/js/entities/archetypes.js';
describe('checker de telegráfia (game-dna)', () => {
  it('nenhuma violação em boss, variante ou fase 2', () => {
    assert.deepEqual(lintTelegraphs(), []);
  });
  it('quem reage e rola sai da maior área antes do impacto mais rápido', () => {
    const fastest = Math.min(...Object.values(TELEGRAPH_MS));
    assert.ok(escapeTimeMs(ESCAPE.biggestCircleR) < fastest,
      'fuga em ' + Math.round(escapeTimeMs(ESCAPE.biggestCircleR)) + ' ms vs telegráfia de ' + fastest + ' ms');
    assert.ok(escapeTimeMs(0) === ESCAPE.reactionMs);
  });
  it('granadeiro comum também respeita o mínimo', () => {
    assert.ok(GRENADE.windupMs >= TELEGRAPH_MIN_MS);
  });
});
