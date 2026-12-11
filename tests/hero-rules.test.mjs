/* Testes da Frente 1 (progressão e heróis + medição): regras puras em
   systems/hero-rules.js, camuflagem/quebra de contato em bot-ai.js e
   os números de desbloqueio em dados.js (lidos do fonte, como nos
   testes de paridade/SW — dados.js toca o DOM e não importa em Node).
   Rodar: node --test tests/*.test.mjs */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  shotHearingRadius, stepHearingRadius, abilityCdFor, abilityEffectMult,
  ABILITY_UPGRADE_MAX, ABILITY_UPGRADE_UNLOCK, operadorCdAfterKill,
  flechaRollFinishesReload, muralhaRegenTick, MURALHA_REGEN_CAP,
  linceMarkTick, LINCE_MARK_MS, camoDurationFor, turretDurationFor, turretDmgFor,
  normalizeHeroStats, recordHeroStat, fmtHeroTime,
} from '../assets/js/systems/hero-rules.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dadosSrc = readFileSync(join(root, 'assets/js/dados.js'), 'utf8');

describe('desbloqueio dos heróis novos (dados.js)', () => {
  it('Furtivo no nível 6 e Engenheiro no nível 8, com habilidade própria', () => {
    assert.match(dadosSrc, /furtivo:\{name:'Furtivo',icon:'[^']+',unlock:6,/);
    assert.match(dadosSrc, /engenheiro:\{name:'Engenheiro',icon:'[^']+',unlock:8,/);
    assert.match(dadosSrc, /furtivo:'camo', engenheiro:'turret'/);
    assert.match(dadosSrc, /camo:\{name:'Camuflagem',icon:'[^']+',cd:18000,/);
    assert.match(dadosSrc, /turret:\{name:'Torreta Sentinela',icon:'[^']+',cd:20000,/);
  });
  it('os 4 heróis atuais mantêm os níveis 1-4 (sem rebalancear)', () => {
    assert.match(dadosSrc, /operador:\{name:'Operador',icon:'[^']+',unlock:1,/);
    assert.match(dadosSrc, /flecha:\{name:'Flecha',icon:'[^']+',unlock:2,/);
    assert.match(dadosSrc, /muralha:\{name:'Muralha',icon:'[^']+',unlock:3,/);
    assert.match(dadosSrc, /lince:\{name:'Lince',icon:'[^']+',unlock:4,/);
  });
  it('Contrato Diário sorteia entre todos os heróis (Object.keys(HEROES))', () => {
    assert.match(dadosSrc, /const heroKeys=Object\.keys\(HEROES\)/);
  });
});

describe('audição do Furtivo', () => {
  it('tiro: base 620, silenciador ×0,4, Furtivo ×0,55, os dois multiplicam', () => {
    assert.equal(shotHearingRadius('operador', 'none'), 620);
    assert.equal(shotHearingRadius('operador', 'silencer'), 248);
    assert.equal(shotHearingRadius('furtivo', 'none'), 341);
    assert.equal(shotHearingRadius('furtivo', 'silencer'), 136);
  });
  it('passos: 130 andando, 65 Furtivo, metade mirando fechado', () => {
    assert.equal(stepHearingRadius('operador', false), 130);
    assert.equal(stepHearingRadius('furtivo', false), 65);
    assert.equal(stepHearingRadius('operador', true), 65);
    assert.equal(stepHearingRadius('furtivo', true), 33);
  });
});

describe('aprimoramento de habilidade', () => {
  it('recarga −12% por nível (multiplicativo), teto de 3 níveis', () => {
    assert.equal(abilityCdFor(11000, 0), 11000);
    assert.equal(abilityCdFor(11000, 1), 9680);
    assert.equal(abilityCdFor(11000, 3), Math.round(11000 * Math.pow(0.88, 3)));
    assert.equal(abilityCdFor(11000, 99), abilityCdFor(11000, ABILITY_UPGRADE_MAX));
    assert.equal(abilityCdFor(11000, -2), 11000);
  });
  it('efeito +15% por nível e desbloqueio no nível 5', () => {
    assert.equal(abilityEffectMult(0), 1);
    assert.equal(abilityEffectMult(2), 1.3);
    assert.equal(ABILITY_UPGRADE_UNLOCK, 5);
    assert.match(dadosSrc, /\{key:'ability',name:'Habilidade aprimorada'/);
  });
  it('duração/dano de camuflagem e torreta escalam com o aprimoramento', () => {
    assert.equal(camoDurationFor(0), 3500);
    assert.equal(camoDurationFor(3), Math.round(3500 * 1.45));
    assert.equal(turretDurationFor(0), 12000);
    assert.equal(turretDmgFor(0), 12);
    assert.equal(turretDmgFor(3), Math.round(12 * 1.45));
  });
});

describe('passivas com regra', () => {
  it('Operador: abate corta 1,5s da recarga, sem ficar negativo', () => {
    assert.equal(operadorCdAfterKill(11000), 9500);
    assert.equal(operadorCdAfterKill(1000), 0);
    assert.equal(operadorCdAfterKill(0), 0);
  });
  it('Flecha: só ela conclui a recarga ao rolar, e só se houver recarga', () => {
    assert.equal(flechaRollFinishesReload('flecha', 800), true);
    assert.equal(flechaRollFinishesReload('flecha', 0), false);
    assert.equal(flechaRollFinishesReload('operador', 800), false);
  });
  it('Muralha: regenera parado e sem dano, até o teto de 40', () => {
    assert.equal(muralhaRegenTick(10, 1, 10, 5, false), 16);        // 6/s
    assert.equal(muralhaRegenTick(38, 1, 10, 5, false), MURALHA_REGEN_CAP);
    assert.equal(muralhaRegenTick(80, 1, 10, 5, false), 80);        // acima do teto: kit manda
    assert.equal(muralhaRegenTick(10, 1, 2, 5, false), 10);         // tomou dano há pouco
    assert.equal(muralhaRegenTick(10, 1, 10, 0.5, false), 10);      // ainda se mexendo
    assert.equal(muralhaRegenTick(10, 1, 10, 5, true), 10);         // Sem Colete bloqueia
  });
  it('Lince: marca cheia no cone, conta para baixo fora dele', () => {
    assert.equal(linceMarkTick(0, true, 16), LINCE_MARK_MS);
    assert.equal(linceMarkTick(LINCE_MARK_MS, false, 1000), LINCE_MARK_MS - 1000);
    assert.equal(linceMarkTick(500, false, 1000), 0);
  });
});

describe('estatísticas por herói', () => {
  const KEYS = ['operador', 'flecha', 'furtivo'];
  it('normaliza lixo do storage sem quebrar (save/settings antigos)', () => {
    const st = normalizeHeroStats(null, KEYS);
    assert.deepEqual(st.operador, { played: 0, completed: 0, deaths: 0, timeSec: 0 });
    const st2 = normalizeHeroStats({ furtivo: { played: 3.9, completed: -1, deaths: 'x', timeSec: NaN } }, KEYS);
    assert.deepEqual(st2.furtivo, { played: 3, completed: 0, deaths: 0, timeSec: 0 });
    assert.deepEqual(st2.flecha, { played: 0, completed: 0, deaths: 0, timeSec: 0 });
  });
  it('conta jogada/concluída/morte/tempo por herói, sem vazar entre eles', () => {
    const st = normalizeHeroStats(null, KEYS);
    recordHeroStat(st, 'furtivo', 'played');
    recordHeroStat(st, 'furtivo', 'played');
    recordHeroStat(st, 'furtivo', 'completed');
    recordHeroStat(st, 'furtivo', 'deaths');
    recordHeroStat(st, 'furtivo', 'time', 95.5);
    recordHeroStat(st, 'operador', 'played');
    assert.deepEqual(st.furtivo, { played: 2, completed: 1, deaths: 1, timeSec: 95.5 });
    assert.deepEqual(st.operador, { played: 1, completed: 0, deaths: 0, timeSec: 0 });
    recordHeroStat(st, 'furtivo', 'evento-inventado');
    assert.equal(st.furtivo.played, 2);
  });
  it('formata o tempo jogado', () => {
    assert.equal(fmtHeroTime(45), '45s');
    assert.equal(fmtHeroTime(125), '2min05s');
    assert.equal(fmtHeroTime(3725), '1h02min');
  });
});

describe('camuflagem e quebra de contato (bot-ai.js)', () => {
  it('bot comum não enxerga camuflado de longe; de perto e o boss enxergam', async () => {
    const { game } = await import('../assets/js/store.js');
    globalThis.dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    globalThis.losBlockedFull = () => false;
    globalThis.targetInCone = () => true;
    globalThis.coneFor = () => ({ range: 430, half: 0.46 });
    const ai = await import('../assets/js/entities/bot-ai.js');
    game.player = { x: 0, y: 0, camoT: 3000 };
    assert.equal(ai.botSeesPlayer({ x: 300, y: 0, weapon: 'pistol' }), false);
    assert.equal(ai.botSeesPlayer({ x: 90, y: 0, weapon: 'pistol' }), true);
    assert.equal(ai.botSeesPlayer({ x: 300, y: 0, weapon: 'pistol', isBoss: true }), true);
    game.player.camoT = 0;
    assert.equal(ai.botSeesPlayer({ x: 300, y: 0, weapon: 'pistol' }), true);
  });
  it('aiBreakContact apaga intel/rádio e manda investigar o ponto do sumiço', async () => {
    const { game } = await import('../assets/js/store.js');
    const ai = await import('../assets/js/entities/bot-ai.js');
    ai.resetSquadAI();
    game.ai.reports.push({ x: 1, y: 1 });
    const engage = { dead: false, state: 'engage', intel: { x: 9, y: 9 }, lastSeen: { x: 9, y: 9 }, alertT: 3500, react: 300 };
    const patrol = { dead: false, state: 'patrol', intel: null, lastSeen: null, alertT: 0 };
    const boss = { dead: false, isBoss: true, state: 'engage', intel: { x: 9, y: 9 }, lastSeen: { x: 9, y: 9 }, alertT: 99999 };
    game.bots = [engage, patrol, boss];
    ai.aiBreakContact(100, 200);
    assert.equal(game.ai.reports.length, 0);
    assert.equal(engage.state, 'alert');
    assert.equal(engage.intel, null);
    assert.deepEqual(engage.lastSeen, { x: 100, y: 200 });
    assert.ok(engage.alertT <= 2600);
    assert.equal(patrol.state, 'patrol');
    assert.equal(boss.state, 'engage'); // boss não é enganado
  });
});
