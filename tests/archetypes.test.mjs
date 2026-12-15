/* Testes dos arquétipos de bot + escala de missão (Frente 2):
   stats por arquétipo, mapeamento arquétipo→papel, composição por
   missão/onda, telegráfia/cooldown do granadeiro, rádio do suporte
   e determinismo da composição do Contrato Diário.
   Lógica pura — sem DOM. Rodar: npm test */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCHETYPES, ARCHETYPE_KEYS, archetypeOf, roleForArchetype, BOT_SPEED_CAP,
  SUPORTE_RADIO, radioParamsFor, GRENADE, grenadierCanThrow,
  missionHpMult, compositionCounts, compositionTotal, weaponForArchetype,
  missionComposition, waveTargetCount, waveHpMult, waveComposition,
  reinforceComposition, DAILY_COMPOSITION_MISSION,
} from '../assets/js/entities/archetypes.js';
import {
  AI_TUNING, createBrain, queueReport, deliverReports, ageBrain,
  roleForBot, idealDistance, clusterSquads, assignSquad,
} from '../assets/js/entities/squad-ai.js';
import { mulberry32 } from '../assets/js/engine/rng.js';

const seeded = (seed) => mulberry32(seed);

describe('stats por arquétipo', () => {
  it('existem os 6 arquétipos, padrão incluso', () => {
    assert.deepEqual([...ARCHETYPE_KEYS].sort(),
      ['atirador', 'granadeiro', 'padrao', 'pesado', 'rusher', 'suporte']);
  });
  it('rusher: escopeta, rápido, frágil, cola no jogador', () => {
    const r = ARCHETYPES.rusher;
    assert.deepEqual(r.weapons, ['shotgun']);
    assert.ok(r.hp[1] < ARCHETYPES.padrao.hp[0], 'mais frágil que o padrão');
    assert.ok(r.speed[0] > ARCHETYPES.padrao.speed[1], 'mais rápido que o padrão');
    assert.ok(r.ideal <= 140, 'aproxima muito');
    assert.ok(r.r < ARCHETYPES.padrao.r, 'corpo menor');
  });
  it('atirador: DMR, mantém distância, vida média-baixa', () => {
    const a = ARCHETYPES.atirador;
    assert.deepEqual(a.weapons, ['dmr']);
    assert.ok(a.ideal >= 430, 'ideal longe');
    assert.ok(a.hp[1] <= ARCHETYPES.padrao.hp[1], 'vida média-baixa');
  });
  it('pesado: muita vida, devagar, raio maior', () => {
    const p = ARCHETYPES.pesado;
    assert.ok(p.hp[0] >= 2 * ARCHETYPES.padrao.hp[1], 'pelo menos 2x a vida do padrão');
    assert.ok(p.speed[1] < ARCHETYPES.padrao.speed[0], 'mais devagar que o padrão');
    assert.ok(p.r > ARCHETYPES.padrao.r, 'raio maior');
  });
  it('granadeiro e suporte ficam atrás da linha (ideal maior que o padrão)', () => {
    assert.ok(ARCHETYPES.granadeiro.ideal > ARCHETYPES.padrao.ideal);
    assert.ok(ARCHETYPES.suporte.ideal > ARCHETYPES.padrao.ideal);
  });
  it('teto de velocidade impede rusher de passar do jogador (235)', () => {
    // Pior caso: rusher máximo × Fantasma (1,12) × acelerados (1,35).
    assert.ok(ARCHETYPES.rusher.speed[1] * 1.12 * 1.35 > BOT_SPEED_CAP);
    assert.ok(BOT_SPEED_CAP < 235);
  });
  it('archetypeOf cai para padrão em chave inválida', () => {
    assert.equal(archetypeOf('nada'), ARCHETYPES.padrao);
    assert.equal(archetypeOf(null), ARCHETYPES.padrao);
  });
});

describe('mapeamento arquétipo → papel do esquadrão', () => {
  it('pesado=tanque, rusher=rush, atirador=atirador, resto=padrão', () => {
    assert.equal(roleForArchetype('pesado'), 'tank');
    assert.equal(roleForArchetype('rusher'), 'rush');
    assert.equal(roleForArchetype('atirador'), 'sniper');
    assert.equal(roleForArchetype('padrao'), 'std');
    assert.equal(roleForArchetype('granadeiro'), 'std');
    assert.equal(roleForArchetype('suporte'), 'std');
  });
  it('roleForBot usa arquétipo; sem arquétipo, a arma (legado)', () => {
    assert.equal(roleForBot({ archetype: 'rusher', weapon: 'shotgun' }), 'rush'); // não tanque!
    assert.equal(roleForBot({ archetype: 'pesado', weapon: 'rifle' }), 'tank');
    assert.equal(roleForBot({ weapon: 'shotgun' }), 'tank');
    assert.equal(roleForBot({ weapon: 'dmr' }), 'sniper');
  });
  it('distância ideal vem do arquétipo e o aprendizado afasta pouco o rusher', () => {
    assert.equal(idealDistance('rush', 'shotgun', null, 'rusher'), 120);
    assert.equal(idealDistance('sniper', 'dmr', null, 'atirador'), 460);
    const adapt = { shortRange: 1 };
    assert.ok(idealDistance('rush', 'shotgun', adapt, 'rusher') <= 170, 'rusher continua colando');
    assert.ok(idealDistance('std', 'rifle', adapt, 'padrao') >= 400, 'padrão recua de arma curta');
    // Sem arquétipo, comportamento antigo intacto.
    assert.ok(idealDistance('sniper', 'dmr', null) >= 430);
  });
  it('esquadrão misto: pesado na frente, atirador atrás segurando, pinça do rusher', () => {
    const brain = createBrain(1);
    const mk = (id, archetype, weapon, x, y) => ({
      _aiId: id, archetype, weapon, x, y, hp: 100, maxhp: 100,
      dead: false, isBoss: false, state: 'engage', alertT: 3000, waitT: 0,
      intel: { x: 0, y: 0, conf: 1, t: 0, kind: 'seen' }, lastSeen: { x: 0, y: 0 }, ai: null,
    });
    const squad = [
      mk(1, 'pesado', 'rifle', 300, 0),
      mk(2, 'rusher', 'shotgun', 320, 60),
      mk(3, 'atirador', 'dmr', 500, -40),
      mk(4, 'suporte', 'pistol', 380, 90),
    ];
    assignSquad(brain, squad, { x: 0, y: 0 });
    const byArch = Object.fromEntries(squad.map((b) => [b.archetype, b.ai]));
    assert.equal(byArch.pesado.role, 'tank');
    assert.equal(byArch.rusher.role, 'rush');
    assert.equal(byArch.rusher.order, 'flank');
    assert.equal(byArch.atirador.role, 'sniper');
    assert.equal(byArch.atirador.order, 'hold');
    assert.equal(byArch.suporte.role, 'std');
    const distTo = (ai) => Math.hypot(ai.tx, ai.ty);
    assert.ok(distTo(byArch.pesado) < distTo(byArch.atirador), 'pesado forma na frente do atirador');
    assert.ok(distTo(byArch.rusher) <= 140, 'rusher forma colado no alvo');
    assert.ok(distTo(byArch.suporte) > distTo(byArch.pesado), 'suporte forma atrás');
  });
});

describe('composição por missão (escala menos linear)', () => {
  it('missão 1 simples: só padrão + rusher, 9 bots (v30: mapa em 3 áreas)', () => {
    const c = compositionCounts(1);
    assert.deepEqual(c, { padrao: 6, rusher: 3 });
    assert.equal(compositionTotal(c), 9);
  });
  it('arquétipos entram gradualmente, um por vez', () => {
    assert.ok(compositionCounts(2).atirador >= 1, 'atirador na missão 2');
    assert.equal(compositionCounts(2).pesado || 0, 0);
    assert.ok(compositionCounts(3).suporte >= 1, 'suporte na missão 3');
    assert.equal(compositionCounts(3).granadeiro || 0, 0);
    assert.ok(compositionCounts(4).pesado >= 1, 'pesado na missão 4');
    assert.equal(compositionCounts(4).granadeiro || 0, 0);
    assert.ok(compositionCounts(5).granadeiro >= 1, 'granadeiro na missão 5');
  });
  it('total cresce sem parede e trava em 32 (v30)', () => {
    let prev = compositionTotal(compositionCounts(1));
    for (let n = 2; n <= 30; n++) {
      const total = compositionTotal(compositionCounts(n));
      assert.ok(total >= prev, `missão ${n} não encolhe`);
      assert.ok(total - prev <= 2, `missão ${n} sem salto de parede`);
      assert.ok(total <= 32, `missão ${n} dentro do teto de performance`);
      prev = total;
    }
    assert.equal(compositionTotal(compositionCounts(10)), 27);
    assert.equal(compositionTotal(compositionCounts(15)), 32);
    assert.equal(compositionTotal(compositionCounts(30)), 32);
  });
  it('área atual nunca vazia: toda missão tem bots de sobra nas 3 áreas (v30)', () => {
    // zoneSplit ~40/35/25: missão 1 = [4,3,2], missão 10 = [11,9,7].
    for (let n = 1; n <= 10; n++) {
      const total = compositionTotal(compositionCounts(n));
      assert.ok(total >= 9, `missão ${n} com pelo menos 9 bots`);
      assert.ok(Math.round(total * 0.25) >= 2, `missão ${n}: área final com pelo menos 2`);
    }
  });
  it('tetos por arquétipo especial nas missões altas', () => {
    for (let n = 11; n <= 30; n++) {
      const c = compositionCounts(n);
      assert.ok(c.pesado <= 4 && c.granadeiro <= 4 && c.suporte <= 3, `missão ${n}`);
      assert.ok(c.padrao >= 6, 'padrão continua existindo');
    }
  });
  it('vida escala mais suave que o linear antigo (1 + missão×0,06)', () => {
    assert.equal(missionHpMult(1), 1);
    for (const n of [2, 5, 10, 15]) {
      assert.ok(missionHpMult(n) < 1 + n * 0.06, `missão ${n} mais suave`);
      assert.ok(missionHpMult(n) > 1, 'mas ainda escala');
    }
  });
  it('armas coerentes com o arquétipo (drop coerente)', () => {
    const rng = seeded(7);
    for (let n = 1; n <= 12; n++) {
      for (const spec of missionComposition(n, rng)) {
        assert.ok(ARCHETYPES[spec.archetype].weapons.includes(spec.weapon),
          `${spec.archetype} com ${spec.weapon} na missão ${n}`);
      }
    }
    assert.equal(weaponForArchetype('rusher', 9, rng), 'shotgun');
    assert.equal(weaponForArchetype('atirador', 9, rng), 'dmr');
    // Padrão sem lançador antes da missão 6.
    for (let i = 0; i < 200; i++) assert.notEqual(weaponForArchetype('padrao', 3, rng), 'launcher');
  });
  it('composição embaralhada: nem sempre padrão primeiro', () => {
    const firsts = new Set();
    for (let seed = 1; seed <= 30; seed++) firsts.add(missionComposition(8, seeded(seed))[0].archetype);
    assert.ok(firsts.size > 1);
  });
});

describe('sobrevivência: ondas usam a mesma composição', () => {
  it('onda 1 = missão 1 (9 bots), alvo cresce e trava em 32 (v30)', () => {
    assert.equal(waveComposition(1, seeded(3)).length, 9);
    assert.ok(waveTargetCount(2) > waveTargetCount(1));
    assert.equal(waveTargetCount(5), 21);
    assert.equal(waveTargetCount(30), 32);
    for (let w = 2; w <= 15; w++) assert.equal(waveComposition(w, seeded(w)).length, waveTargetCount(w));
  });
  it('arquétipos especiais entram nas ondas como nas missões', () => {
    const has = (w, arch) => waveComposition(w, seeded(11)).some((s) => s.archetype === arch);
    assert.ok(!has(1, 'pesado') && !has(1, 'granadeiro'));
    assert.ok(has(5, 'granadeiro'));
    assert.ok(has(4, 'pesado'));
  });
  it('vida da onda mais suave que o antigo 1 + onda×0,09', () => {
    assert.equal(waveHpMult(1), 1);
    assert.ok(waveHpMult(10) < 1 + 10 * 0.09);
    assert.ok(waveHpMult(20) > waveHpMult(10));
  });
  it('reforço da defesa: 4 bots sem pesado/granadeiro', () => {
    for (const n of [1, 4, 9]) {
      const comp = reinforceComposition(n, seeded(n));
      assert.equal(comp.length, 4);
      assert.ok(comp.every((s) => s.archetype !== 'pesado' && s.archetype !== 'granadeiro'));
    }
  });
});

describe('granadeiro: telegráfia e cooldown', () => {
  const base = {
    archetype: 'granadeiro', sees: true, suspicion: 1, engaged: true, dist: 380, cdMs: 0,
    windupMs: 0, stunned: false, dead: false, playerDead: false, othersWindingUp: 0,
  };
  it('lança vendo o jogador a distância média, fora de cooldown', () => {
    assert.equal(grenadierCanThrow(base), true);
  });
  it('não lança sem ver, perto demais, longe demais ou em cooldown', () => {
    assert.equal(grenadierCanThrow({ ...base, sees: false }), false);
    assert.equal(grenadierCanThrow({ ...base, dist: GRENADE.minDist - 1 }), false);
    assert.equal(grenadierCanThrow({ ...base, dist: GRENADE.maxDist + 1 }), false);
    assert.equal(grenadierCanThrow({ ...base, cdMs: 100 }), false);
    assert.equal(grenadierCanThrow({ ...base, windupMs: 400 }), false);
    assert.equal(grenadierCanThrow({ ...base, stunned: true }), false);
    assert.equal(grenadierCanThrow({ ...base, archetype: 'padrao' }), false);
  });
  it('um bombardeio por vez: outro preparando bloqueia', () => {
    assert.equal(grenadierCanThrow({ ...base, othersWindingUp: 1 }), false);
  });
  it('telegráfia dá tempo de fuga e dano é equilibrado', () => {
    assert.ok(GRENADE.windupMs >= 800, 'preparação legível');
    assert.ok(GRENADE.windupMs + GRENADE.flightMs >= 1300, 'tempo total de fuga');
    assert.ok(GRENADE.dmg < 38, 'menos que a granada do Titã');
    assert.ok(GRENADE.blastR < 105, 'raio menor que o do Titã/jogador');
    assert.ok(GRENADE.cooldownMs >= 6000, 'não spamma');
    assert.ok(GRENADE.initialCdMs[0] >= 2000, 'primeiro lançamento não é imediato');
  });
});

describe('suporte: rádio melhor, sem telepatia', () => {
  let nextId = 1;
  const bot = (x, y, archetype) => ({
    _aiId: nextId++, x, y, archetype, weapon: 'pistol', hp: 70, maxhp: 70,
    dead: false, isBoss: false, state: 'patrol', alertT: 0, waitT: 0,
    intel: null, lastSeen: null, ai: null,
  });
  it('parâmetros: atraso menor, alcance maior, resto neutro', () => {
    assert.ok(SUPORTE_RADIO.delayMult < 1 && SUPORTE_RADIO.rangeMult > 1);
    assert.deepEqual(radioParamsFor('padrao'), { delayMult: 1, rangeMult: 1, relayConfMult: 1 });
  });
  it('relato do suporte chega antes e alcança mais longe', () => {
    const tun = AI_TUNING[1];
    // Aliado a 700px: fora do rádio comum (570), dentro do do suporte (826).
    const brain = createBrain(1);
    const sup = bot(0, 0, 'suporte'), far = bot(700, 0, 'padrao'), tooFar = bot(1500, 0, 'padrao');
    queueReport(brain, sup, 100, 100, 1, 'seen');
    ageBrain(brain, [sup, far, tooFar], tun.delay * SUPORTE_RADIO.delayMult + 10);
    assert.equal(deliverReports(brain, [sup, far, tooFar]), 1, 'entregou antes do atraso comum');
    assert.ok(far.intel, 'aliado a 700px recebeu do suporte');
    assert.equal(tooFar.intel, null, 'quem está longe demais continua sem saber');
  });
  it('relato comum não alcança 700px (controle)', () => {
    const brain = createBrain(1);
    const plain = bot(0, 0, 'padrao'), far = bot(700, 0, 'padrao');
    queueReport(brain, plain, 100, 100, 1, 'seen');
    ageBrain(brain, [plain, far], AI_TUNING[1].delay + 10);
    assert.equal(deliverReports(brain, [plain, far]), 0);
    assert.equal(far.intel, null);
  });
  it('relay: suporte repete uma vez para quem está ao redor dele', () => {
    const brain = createBrain(1);
    const spotter = bot(0, 0, 'padrao');
    const sup = bot(500, 0, 'suporte');       // dentro do rádio do spotter
    const beyond = bot(1050, 0, 'padrao');    // fora do spotter, dentro do suporte
    const farAway = bot(2200, 0, 'padrao');   // fora de todos
    const bots = [spotter, sup, beyond, farAway];
    queueReport(brain, spotter, 200, 200, 1, 'seen');
    ageBrain(brain, bots, AI_TUNING[1].delay + 10);
    deliverReports(brain, bots);
    assert.ok(sup.intel, 'suporte recebeu');
    assert.equal(beyond.intel, null, 'relay ainda não chegou (tem atraso)');
    ageBrain(brain, bots, AI_TUNING[1].delay * SUPORTE_RADIO.delayMult + 10);
    deliverReports(brain, bots);
    assert.ok(beyond.intel, 'relay alcançou o aliado além do spotter');
    assert.equal(farAway.intel, null, 'sem telepatia global');
    assert.equal(brain.reports.length, 0, 'relay não gera nova cadeia');
  });
});

describe('contrato diário: composição determinística por seed', () => {
  it('mesma seed = mesma composição (arquétipos e armas, na ordem)', () => {
    const a = missionComposition(DAILY_COMPOSITION_MISSION, seeded(20261211));
    const b = missionComposition(DAILY_COMPOSITION_MISSION, seeded(20261211));
    assert.deepEqual(a, b);
    assert.equal(a.length, 11);
    assert.ok(a.some((s) => s.archetype === 'atirador'));
  });
  it('seeds diferentes embaralham diferente (não é lista fixa)', () => {
    const orders = new Set();
    for (let seed = 1; seed <= 20; seed++) {
      orders.add(missionComposition(DAILY_COMPOSITION_MISSION, seeded(seed))
        .map((s) => s.archetype + ':' + s.weapon).join(','));
    }
    assert.ok(orders.size > 5);
  });
});

import { suspicionFillSeconds, SUSPICION_BADGE_AT, SUSPICION_DECAY_PER_SEC } from '../assets/js/entities/archetypes.js';
describe('medidor de suspeita', () => {
  it('números aprovados: perto/centro, meio, longe/centro, longe/borda', () => {
    assert.ok(Math.abs(suspicionFillSeconds(0.2, 0) - 0.33) < 0.02);
    assert.ok(Math.abs(suspicionFillSeconds(0.5, 0) - 0.57) < 0.02);
    assert.ok(Math.abs(suspicionFillSeconds(0.9, 0) - 0.96) < 0.02);
    assert.ok(Math.abs(suspicionFillSeconds(0.9, 1) - 1.41) < 0.02);
  });
  it('monotônico em distância e ângulo, limitado nas bordas', () => {
    assert.ok(suspicionFillSeconds(0.8, 0) > suspicionFillSeconds(0.2, 0));
    assert.ok(suspicionFillSeconds(0.5, 1) > suspicionFillSeconds(0.5, 0));
    assert.equal(suspicionFillSeconds(-1, -1), suspicionFillSeconds(0, 0));
    assert.equal(suspicionFillSeconds(2, 2), suspicionFillSeconds(1, 1));
  });
  it('badge a 35% e decaimento some em até 2 s', () => {
    assert.equal(SUSPICION_BADGE_AT, 0.35);
    assert.ok(1 / SUSPICION_DECAY_PER_SEC <= 2);
  });
});

describe('granadeiro espera o medidor de suspeita', () => {
  const base = { archetype: 'granadeiro', sees: true, dist: 350, cdMs: 0, windupMs: 0, stunned: false, dead: false, playerDead: false, othersWindingUp: 0 };
  it('suspeita parcial não lança, cheia lança', () => {
    assert.equal(grenadierCanThrow({ ...base, suspicion: 0.64, engaged: false }), false);
    assert.equal(grenadierCanThrow({ ...base, suspicion: 1, engaged: false }), true);
  });
  it('engage por som/rádio lança sem medidor', () => {
    assert.equal(grenadierCanThrow({ ...base, suspicion: 0, engaged: true }), true);
  });
});

import { inShadowZone, SHADOW_RANGE_MULT, DECOY } from '../assets/js/entities/archetypes.js';
describe('zonas de sombra e isca (game-dna)', () => {
  it('inShadowZone acerta dentro/fora e tolera ausência', () => {
    const zones = [{ x: 100, y: 100, w: 200, h: 150 }];
    assert.equal(inShadowZone(zones, 150, 150), true);
    assert.equal(inShadowZone(zones, 50, 150), false);
    assert.equal(inShadowZone(null, 150, 150), false);
    assert.ok(SHADOW_RANGE_MULT < 1 && DECOY.perMission === 2);
  });
});
