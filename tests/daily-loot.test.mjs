/* Testes do loot determinístico do Contrato Diário: spawnLootCrates
   com a seed do dia gera as MESMAS caixas (posições e conteúdo) em
   toda geração, e seed diferente gera caixas diferentes. Sem seed,
   continua aleatório. Rodar: node --test tests/*.test.mjs

   mapa.js lê helpers de outros módulos via globalThis (rand/randi/
   freeSpot/solidAt/rollRarity/rollAttachment/hashSeedStr — API
   pública documentada no store.js). Aqui eles são substituídos por
   versões fiéis às de dados.js/jogo.js, todas lendo rngNow(), para
   exercitar o spawnLootCrates/rollLootKind REAIS de mapa.js sem
   precisar do DOM. Que rollRarity/rollAttachment reais leem rngNow
   (e não Math.random) é conferido por leitura do fonte de dados.js
   no último teste — dados.js exige document/canvas e não importa
   em Node. A prova de ponta a ponta no jogo real é o probe em
   ~/workspace/pwtest/. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const rng = await import('../assets/js/engine/rng.js');

// --- stubs fiéis aos helpers reais, instalados ANTES de importar mapa.js
globalThis.TAU = Math.PI * 2;
globalThis.rand = (a, b) => a + rng.rngNow() * (b - a);
globalThis.randi = (a, b) => Math.floor(globalThis.rand(a, b + 1));
globalThis.hashSeedStr = (s) => { // idêntico ao de dados.js
  let h = 2166136261; const str = String(s || '');
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
globalThis.rollRarity = () => { const r = rng.rngNow(); return r < .10 ? 'lendaria' : r < .34 ? 'rara' : 'comum'; };
globalThis.rollAttachment = () => {
  const r = rng.rngNow(); if (r < .48) return 'none';
  const pool = ['silencer', 'laser', 'extmag', 'quick'];
  return pool[Math.floor(rng.rngNow() * pool.length)];
};
// Mundo fixo e vazio: freeSpot/solidAt determinísticos dados o RNG e
// o mundo (no jogo real o mundo do contrato também é determinístico,
// via genMap com seed). solidAt rejeita uma faixa para exercitar o
// caminho de rejeição do spawnLootCrates.
const WORLD = { w: 2400, h: 1800 };
globalThis.solidAt = (x, y) => x > 1000 && x < 1200; // "parede" vertical
globalThis.freeSpot = (minD) => {
  for (let i = 0; i < 200; i++) {
    const x = globalThis.rand(90, WORLD.w - 90), y = globalThis.rand(90, WORLD.h - 90);
    if (Math.hypot(x - WORLD.w / 2, y - (WORLD.h - 260)) < minD) continue;
    if (!globalThis.solidAt(x, y, 20)) return { x, y };
  }
  return { x: 200, y: 200 };
};

await import('../assets/js/mapa.js'); // publica spawnLootCrates/rollLootKind em globalThis
const { game, spawnLootCrates } = globalThis;
game.WORLD = WORLD;

const snapshot = () => game.lootCrates.map((c) => ({
  x: c.x, y: c.y, kind: c.kind, weapon: c.weapon,
  rarity: c.rarity, attachment: c.attachment, bob: c.bob,
}));

describe('loot do Contrato Diário (spawnLootCrates com seed)', () => {
  it('mesma seed gera caixas idênticas (posições e conteúdo)', () => {
    spawnLootCrates(6, '2026-12-11');
    const a = snapshot();
    spawnLootCrates(6, '2026-12-11');
    assert.deepEqual(snapshot(), a);
    assert.ok(a.length > 0, 'nenhuma caixa gerada');
  });
  it('seed diferente gera caixas diferentes', () => {
    spawnLootCrates(6, '2026-12-11');
    const a = snapshot();
    spawnLootCrates(6, '2026-12-12');
    assert.notDeepEqual(snapshot(), a);
  });
  it('a fonte padrão é restaurada depois (try/finally): sem seed, volta a ser aleatório', () => {
    spawnLootCrates(6, '2026-12-11');
    const seeded = snapshot();
    spawnLootCrates(6); // sem seed: Math.random
    const r1 = snapshot();
    spawnLootCrates(6);
    const r2 = snapshot();
    assert.notDeepEqual(r1, r2, 'sem seed deveria variar entre gerações');
    spawnLootCrates(6, '2026-12-11');
    assert.deepEqual(snapshot(), seeded, 'seed continua reproduzível depois de gerações aleatórias');
  });
  it('rollRarity/rollAttachment/rollLootKind reais leem rngNow, não Math.random', () => {
    const dados = readFileSync(join(ROOT, 'assets/js/dados.js'), 'utf8');
    const mapa = readFileSync(join(ROOT, 'assets/js/mapa.js'), 'utf8');
    assert.match(dados, /function rollRarity\(\)\{ const r=rngNow\(\);/);
    assert.match(dados, /function rollAttachment\(\)\{ const r=rngNow\(\);/);
    assert.match(mapa, /function rollLootKind\(\)\{\s*\n\s*const r=rngNow\(\);/);
  });
});
