/* Testes da IA de esquadrão (entities/squad-ai.js): comunicação por
   rádio com alcance/atraso/expiração, papéis e formação (pinça,
   cobertura, recuo, interceptador), aprendizado com teto e reset.
   Lógica pura — sem DOM. Rodar: npm test */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_TUNING, tuningFor, roleForWeapon, idealDistance, createBrain,
  queueReport, deliverReports, ageBrain, clusterSquads,
  adaptations, observePlayer, assignSquad, orderWithHysteresis, ORDER_DWELL_MS,
} from '../assets/js/entities/squad-ai.js';

let nextId = 1;
function bot(x, y, weapon, extra) {
  return Object.assign({
    _aiId: nextId++, x, y, weapon: weapon || 'rifle',
    hp: 80, maxhp: 80, dead: false, isBoss: false,
    state: 'patrol', alertT: 0, waitT: 0, intel: null, lastSeen: null, ai: null,
  }, extra || {});
}

describe('papéis e distância ideal', () => {
  it('papel vem do tipo de arma', () => {
    assert.equal(roleForWeapon('shotgun'), 'tank');
    assert.equal(roleForWeapon('launcher'), 'tank');
    assert.equal(roleForWeapon('smg'), 'rush');
    assert.equal(roleForWeapon('dual'), 'rush');
    assert.equal(roleForWeapon('dmr'), 'sniper');
    assert.equal(roleForWeapon('rifle'), 'std');
    assert.equal(roleForWeapon('pistol'), 'std');
  });
  it('arma curta do jogador afasta quem não é tanque', () => {
    const adapt = { shortRange: 1 };
    assert.ok(idealDistance('std', 'rifle', adapt) > idealDistance('std', 'rifle', null) + 100);
    assert.ok(idealDistance('tank', 'shotgun', adapt) < idealDistance('std', 'rifle', adapt));
    assert.ok(idealDistance('sniper', 'dmr', null) >= 430);
  });
  it('dificuldade escala inteligência, não números de combate', () => {
    assert.ok(AI_TUNING[2].radio > AI_TUNING[0].radio);
    assert.ok(AI_TUNING[2].delay < AI_TUNING[0].delay);
    assert.ok(AI_TUNING[2].learn > AI_TUNING[0].learn);
    assert.ok(AI_TUNING[2].coord > AI_TUNING[0].coord);
    assert.equal(tuningFor(99), AI_TUNING[2]);
    assert.equal(tuningFor(-1), AI_TUNING[0]);
  });
});

describe('comunicação por rádio', () => {
  it('vizinho próximo recebe e investiga; bot longe não sabe', () => {
    const brain = createBrain(1);
    const spotter = bot(0, 0);
    const near = bot(300, 0);
    const far = bot(2000, 0);
    queueReport(brain, spotter, 500, 500, 1, 'seen');
    // Antes do atraso, ninguém recebe (não é instantâneo).
    assert.equal(deliverReports(brain, [spotter, near, far]), 0);
    assert.equal(near.intel, null);
    ageBrain(brain, [spotter, near, far], AI_TUNING[1].delay + 10);
    assert.equal(deliverReports(brain, [spotter, near, far]), 1);
    assert.equal(near.state, 'alert');
    assert.deepEqual([near.intel.x, near.intel.y], [500, 500]);
    assert.equal(far.intel, null);
    assert.equal(far.state, 'patrol');
    assert.equal(spotter.intel, null); // quem relatou não recebe de si
  });
  it('confiança cai com a distância e informação expira', () => {
    const brain = createBrain(1);
    const spotter = bot(0, 0);
    const close = bot(50, 0);
    const edge = bot(AI_TUNING[1].radio - 10, 0);
    queueReport(brain, spotter, 100, 100, 1, 'seen');
    ageBrain(brain, [], AI_TUNING[1].delay + 10);
    deliverReports(brain, [spotter, close, edge]);
    assert.ok(close.intel.conf > edge.intel.conf);
    ageBrain(brain, [close, edge], AI_TUNING[1].ttl + 10);
    assert.equal(close.intel, null);
    assert.equal(edge.intel, null);
  });
  it('boss não recebe relato nem entra em esquadrão', () => {
    const brain = createBrain(2);
    const spotter = bot(0, 0, 'rifle', { state: 'engage' });
    const boss = bot(100, 0, 'rifle', { isBoss: true, state: 'engage' });
    queueReport(brain, spotter, 10, 10, 1, 'seen');
    ageBrain(brain, [], AI_TUNING[2].delay + 10);
    assert.equal(deliverReports(brain, [spotter, boss]), 0);
    assert.equal(clusterSquads([spotter, boss]).length, 1);
    assert.equal(clusterSquads([spotter, boss])[0].length, 1);
  });
});

describe('esquadrões e formação', () => {
  it('agrupa alertas próximos em cadeia, ignora patrulha', () => {
    const a = bot(0, 0, 'rifle', { state: 'engage' });
    const b = bot(400, 0, 'smg', { state: 'alert' });
    const c = bot(800, 0, 'dmr', { state: 'alert' }); // cadeia a-b-c
    const loner = bot(3000, 0, 'rifle', { state: 'patrol' });
    const squads = clusterSquads([a, b, c, loner]);
    assert.equal(squads.length, 1);
    assert.equal(squads[0].length, 3);
  });
  it('pinça: rushes em lados opostos, tanque na frente, atirador atrás', () => {
    const brain = createBrain(2);
    const target = { x: 1000, y: 1000 };
    const squad = [
      bot(500, 900, 'shotgun', { state: 'engage' }),
      bot(500, 1000, 'smg', { state: 'engage' }),
      bot(500, 1100, 'smg', { state: 'engage' }),
      bot(420, 1000, 'dmr', { state: 'engage' }),
    ];
    assignSquad(brain, squad, target);
    const rushes = squad.filter((b) => b.ai.role === 'rush');
    assert.equal(rushes.length, 2);
    assert.notEqual(Math.sign(rushes[0].ai.ty - target.y), Math.sign(rushes[1].ai.ty - target.y),
      'rushes devem flanquear por lados opostos do alvo');
    const tank = squad.find((b) => b.ai.role === 'tank');
    const sniper = squad.find((b) => b.ai.role === 'sniper');
    const dTank = Math.hypot(tank.ai.tx - target.x, tank.ai.ty - target.y);
    const dSniper = Math.hypot(sniper.ai.tx - target.x, sniper.ai.ty - target.y);
    assert.ok(dTank < dSniper, 'tanque mais perto que o atirador');
    assert.equal(sniper.ai.order, 'hold');
    // Ninguém empilhado no mesmo ponto de formação.
    const pts = new Set(squad.map((b) => Math.round(b.ai.tx) + ',' + Math.round(b.ai.ty)));
    assert.equal(pts.size, squad.length);
  });
  it('grupo perdendo recua junto; grupo saudável não', () => {
    const brain = createBrain(1);
    const target = { x: 1000, y: 1000 };
    const hurt = [
      bot(600, 1000, 'rifle', { state: 'engage', hp: 15 }),
      bot(620, 1050, 'smg', { state: 'engage', hp: 20 }),
      bot(580, 950, 'rifle', { state: 'engage', hp: 18 }),
    ];
    assignSquad(brain, hurt, target);
    assert.ok(hurt.every((b) => b.ai.order === 'retreat'));
    assert.ok(hurt.every((b) => b.ai.tx < 600), 'reagrupamento para longe do alvo');
    const brain2 = createBrain(1);
    const healthy = [
      bot(600, 1000, 'rifle', { state: 'engage' }),
      bot(620, 1050, 'smg', { state: 'engage' }),
    ];
    assignSquad(brain2, healthy, target);
    assert.ok(healthy.every((b) => b.ai.order !== 'retreat'));
  });
  it('mortes recentes com grupo pequeno também disparam recuo', () => {
    const brain = createBrain(1);
    brain.recentDeaths = [0, 100];
    brain.t = 500;
    const squad = [
      bot(600, 1000, 'rifle', { state: 'engage', hp: 40 }),
      bot(640, 1040, 'smg', { state: 'engage', hp: 42 }),
    ];
    assignSquad(brain, squad, { x: 1000, y: 1000 });
    assert.ok(squad.every((b) => b.ai.order === 'retreat'));
  });
});

describe('aprendizado dentro da missão', () => {
  it('camping acumula só quando conhecido e tem teto', () => {
    const brain = createBrain(1);
    const obs = { known: true, x: 500, y: 500, weaponRange: 430, hpFrac: 1, fleeAngle: null };
    for (let i = 0; i < 40; i++) observePlayer(brain, obs, 250); // 10s parado
    assert.ok(adaptations(brain).camp > 0.8);
    assert.ok(adaptations(brain).camp <= 1);
    // Sem conhecimento (ninguém viu/ouviu), não aprende nada.
    const blind = createBrain(2);
    for (let i = 0; i < 40; i++) observePlayer(blind, { ...obs, known: false }, 250);
    assert.equal(adaptations(blind).camp, 0);
    // Mudar de área derruba o hábito.
    observePlayer(brain, { ...obs, x: 1500, y: 1500 }, 250);
    assert.ok(adaptations(brain).camp < 0.4);
  });
  it('rolamento frequente e arma curta viram adaptação', () => {
    const brain = createBrain(2); // difícil aprende rápido
    for (let i = 0; i < 3; i++) {
      observePlayer(brain, { known: true, x: i * 200, y: 0, weaponRange: 250, rolledEvent: true, hpFrac: 1, fleeAngle: null }, 250);
    }
    const ad = adaptations(brain);
    assert.ok(ad.roll >= 1);
    assert.ok(ad.shortRange > 0);
    // Fácil aprende bem mais devagar com as mesmas observações.
    const easy = createBrain(0);
    for (let i = 0; i < 3; i++) {
      observePlayer(easy, { known: true, x: i * 200, y: 0, weaponRange: 250, rolledEvent: true, hpFrac: 1, fleeAngle: null }, 250);
    }
    assert.ok(adaptations(easy).roll < ad.roll);
  });
  it('fuga repetida pela mesma direção gera interceptador', () => {
    const brain = createBrain(1);
    for (let i = 0; i < 4; i++) {
      observePlayer(brain, { known: true, x: 1000 + i * 180, y: 1000, weaponRange: 430, hpFrac: 0.3, fleeAngle: 0 }, 250);
    }
    const ad = adaptations(brain);
    assert.equal(ad.fleeOctant, 0); // fugindo para leste (+x)
    assert.ok(ad.flee > 0);
    const squad = [
      bot(600, 1000, 'smg', { state: 'engage' }),
      bot(620, 1060, 'rifle', { state: 'engage' }),
      bot(580, 940, 'shotgun', { state: 'engage' }),
    ];
    assignSquad(brain, squad, { x: 1200, y: 1000 });
    const cut = squad.find((b) => b.ai.order === 'intercept');
    assert.ok(cut, 'alguém deve cortar o caminho de fuga');
    assert.ok(cut.ai.tx > 1200, 'interceptador à frente da fuga (leste do alvo)');
  });
  it('brain novo (missão nova) zera o aprendizado', () => {
    const brain = createBrain(2);
    for (let i = 0; i < 40; i++) {
      observePlayer(brain, { known: true, x: 500, y: 500, weaponRange: 250, rolledEvent: i % 5 === 0, hpFrac: 0.3, fleeAngle: 0 }, 250);
    }
    assert.ok(adaptations(brain).camp > 0);
    const fresh = createBrain(2);
    const ad = adaptations(fresh);
    assert.deepEqual([ad.camp, ad.roll, ad.shortRange, ad.flee, ad.fleeOctant], [0, 0, 0, 0, -1]);
    assert.equal(fresh.reports.length, 0);
  });
});

describe('histerese de ordem (overrun)', () => {
  it('ordem nova espera o tempo mínimo; recuo troca na hora', () => {
    const prev = { order: 'advance', orderSince: 1000 };
    assert.equal(orderWithHysteresis(prev, 'hold', 1000 + ORDER_DWELL_MS - 1), 'advance');
    assert.equal(orderWithHysteresis(prev, 'hold', 1000 + ORDER_DWELL_MS), 'hold');
    assert.equal(orderWithHysteresis(prev, 'retreat', 1001), 'retreat');
    assert.equal(orderWithHysteresis({ order: 'retreat', orderSince: 1000 }, 'advance', 1001), 'advance');
    assert.equal(orderWithHysteresis(null, 'flank', 0), 'flank');
  });
});
