/* Testes de save.js: migração de schema, validação, teto de saves e
   falha de gravação (storage cheio/bloqueado). Rodar: node --test tests/*.test.mjs */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../assets/js/store.js';

/* localStorage falso (Map), com chave para simular quota/bloqueio. */
function makeStorage() {
  const m = new Map();
  let throwing = false;
  return {
    store: m,
    set throwing(v) { throwing = v; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { if (throwing) throw new Error('QuotaExceededError (simulado)'); m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
  };
}
const storage = makeStorage();
globalThis.localStorage = storage;

const save = await import('../assets/js/systems/save.js');

beforeEach(() => { storage.store.clear(); storage.throwing = false; });

describe('migrateSaveRecord', () => {
  it('v1 (sem campo v) vira v2 mantendo os campos', () => {
    const out = save.migrateSaveRecord({ name: 'Missão 1', mission: 2, score: 100 });
    assert.equal(out.v, 2);
    assert.equal(out.name, 'Missão 1');
    assert.equal(out.mission, 2);
  });
  it('v2 passa direto; versão futura não é inventada', () => {
    assert.equal(save.migrateSaveRecord({ v: 2, mission: 3 }).v, 2);
    assert.equal(save.migrateSaveRecord({ v: 99, mission: 3 }).v, 99);
  });
  it('não-objeto devolve null', () => {
    assert.equal(save.migrateSaveRecord(null), null);
    assert.equal(save.migrateSaveRecord('x'), null);
  });
});

describe('validateSaveRecord', () => {
  it('aceita save v1 e carimba v2; normaliza missão e campos', () => {
    const out = save.validateSaveRecord({ name: 'Teste', mission: 1.6, score: NaN });
    assert.equal(out.v, 2);
    assert.equal(out.mission, 2);
    assert.equal(out.score, 0);
    assert.ok(typeof out.id === 'string' && out.id.length > 0);
  });
  it('rejeita missão inválida', () => {
    assert.equal(save.validateSaveRecord({ name: 'x', mission: 0 }), null);
    assert.equal(save.validateSaveRecord({ name: 'x', mission: 'abc' }), null);
    assert.equal(save.validateSaveRecord(null), null);
  });
  it('sem nome usa "Missão N" como padrão', () => {
    const out = save.validateSaveRecord({ mission: 3 });
    assert.equal(out.name, 'Missão 3');
  });
});

describe('persistSaves / loadSaves', () => {
  it('grava e lê de volta; devolve true', () => {
    assert.equal(save.persistSaves([{ v: 2, name: 'A', mission: 1 }]), true);
    const back = save.loadSaves();
    assert.equal(back.length, 1);
    assert.equal(back[0].name, 'A');
  });
  it('teto de MAX_SAVES: os mais antigos saem', () => {
    const many = [];
    for (let i = 1; i <= save.MAX_SAVES + 3; i++) many.push({ v: 2, name: 'S' + i, mission: i, savedAt: i });
    assert.equal(save.persistSaves(many), true);
    const back = save.loadSaves();
    assert.equal(back.length, save.MAX_SAVES);
    assert.equal(back[0].name, 'S4'); // S1..S3 saíram
    assert.equal(back[back.length - 1].name, 'S' + (save.MAX_SAVES + 3));
  });
  it('storage que recusa: persistSaves devolve false e nada some', () => {
    assert.equal(save.persistSaves([{ v: 2, name: 'A', mission: 1 }]), true);
    storage.throwing = true;
    assert.equal(save.persistSaves([{ v: 2, name: 'B', mission: 2 }]), false);
    storage.throwing = false;
    assert.equal(save.loadSaves()[0].name, 'A'); // o antigo continua lá
  });
  it('JSON corrompido no storage vira lista vazia, sem quebrar', () => {
    storage.store.set(save.SAVES_KEY, '{quebrado');
    assert.deepEqual(save.loadSaves(), []);
  });
});

describe('Contrato Diário não salva campanha', () => {
  it('canSaveCampaignProgress recusa durante o contrato', () => {
    assert.equal(save.canSaveCampaignProgress(true), false);
    assert.equal(save.canSaveCampaignProgress(false), true);
    assert.equal(save.canSaveCampaignProgress(undefined), true);
  });
  it('createSaveRecord com origem daily devolve null (nada grava)', () => {
    assert.equal(save.createSaveRecord({ origin: 'daily', name: 'Contrato', mission: 2 }), null);
    const ok = save.createSaveRecord({ origin: 'campaign', name: 'Campanha', mission: 2 });
    assert.equal(ok.mission, 2);
    assert.equal(ok.v, 2);
  });
});

describe('persistSettings', () => {
  it('devolve true ao gravar e false com storage bloqueado', () => {
    game.settings = { sound: true };
    assert.equal(save.persistSettings(), true);
    storage.throwing = true;
    assert.equal(save.persistSettings(), false);
  });
});
