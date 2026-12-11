/* Teste PONTA A PONTA do loot determinístico do Contrato Diário:
   gera a missão do dia duas vezes completas com a mesma seed —
   genMap real (mapa + sala trancada), spawn do jogador real
   (makePlayer) e spawnLootCrates real com o freeSpot real de
   jogo.js (distância mínima do jogador + sala trancada) e o
   solidAt real da física — e confirma caixas idênticas em
   posições e conteúdo. Seed de outro dia gera caixas diferentes.
   Complementa daily-loot.test.mjs, que usa freeSpot falso num
   mundo vazio: aqui o determinismo é provado sobre o mapa real,
   que é do que ele depende (jogador nasce sempre em
   WORLD.w/2, WORLD.h-260 e a sala trancada nasce sob a seed).
   Bots/pickups do spawnMission ficam de fora de propósito: usam a
   fonte aleatória padrão e não consomem a sequência '<seed>-loot'
   nem entram no freeSpot das caixas. Rodar: npm test

   Stubs mínimos de DOM só para os módulos avaliarem em Node
   (dados.js pega o canvas #game e chama resize() na carga;
   jogo.js cacheia 3 elementos). Nenhuma lógica do jogo é falsa. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const elStub = () => ({
  width: 0, height: 0, style: {}, textContent: '', className: '',
  classList: { add() {}, remove() {}, contains: () => false },
  getContext: () => ({ setTransform() {} }),
  appendChild() {}, replaceChildren() {}, remove() {},
  children: [], firstChild: null,
});
globalThis.document = {
  getElementById: () => elStub(),
  createElement: () => elStub(),
  documentElement: { style: { setProperty() {} } },
  addEventListener() {},
  hidden: false,
};
globalThis.window = { visualViewport: null };
globalThis.addEventListener = () => {};
globalThis.innerWidth = 800;
globalThis.innerHeight = 1400;
globalThis.devicePixelRatio = 1;
globalThis.matchMedia = () => ({ matches: false });
globalThis.requestAnimationFrame = () => 0; // startLoop agenda, nunca roda
/* jogo.js tem um setInterval de HUD (200ms) na carga; unref para
   ele não segurar o processo do Node depois dos testes. */
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...args) => {
  const h = realSetInterval(fn, ms, ...args);
  if (h && h.unref) h.unref();
  return h;
};
globalThis.draw = () => {}; // publicado pelo renderer; jogo.js passa ao loop
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

// Mesma ordem de avaliação do main.js (sem áudio/controles/render/telas,
// que a geração da missão não usa).
await import('../assets/js/dados.js');
await import('../assets/js/engine/physics.js');
await import('../assets/js/mapa.js');
await import('../assets/js/jogo.js');
const { game, dailyConfigFor, genMap, makePlayer, spawnLootCrates } = globalThis;

/* A sequência do spawnMission que decide as caixas do contrato:
   config do dia -> genMap com seed -> jogador no spawn -> loot. */
function generateDaily(dateStr) {
  const cfg = dailyConfigFor(dateStr);
  genMap(cfg.theme, cfg.seed);
  game.player = null;
  game.player = makePlayer();
  spawnLootCrates(6, cfg.seed);
  return {
    theme: cfg.theme,
    world: { ...game.WORLD },
    player: { x: game.player.x, y: game.player.y },
    lockedRoom: game.lockedRoom
      ? { room: { ...game.lockedRoom.room }, door: { ...game.lockedRoom.door } }
      : null,
    walls: game.walls.map((w) => [w.x, w.y, w.w, w.h]),
    crates: game.lootCrates.map((c) => ({
      x: c.x, y: c.y, kind: c.kind, weapon: c.weapon,
      rarity: c.rarity, attachment: c.attachment, bob: c.bob,
    })),
  };
}

describe('loot do Contrato Diário ponta a ponta (mapa real)', () => {
  it('mesma seed gera missão idêntica: mapa, sala trancada, spawn e caixas', () => {
    const a = generateDaily('2026-12-11');
    const b = generateDaily('2026-12-11');
    assert.ok(a.crates.length > 0, 'nenhuma caixa gerada');
    assert.deepEqual(b, a);
  });

  it('seed de outro dia gera caixas diferentes', () => {
    const a = generateDaily('2026-12-11');
    const b = generateDaily('2026-12-12');
    assert.notDeepEqual(b.crates, a.crates);
  });

  it('nenhuma caixa nasce dentro da sala trancada nem colada no spawn', () => {
    for (const date of ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']) {
      const g = generateDaily(date);
      for (const c of g.crates) {
        assert.ok(Math.hypot(c.x - g.player.x, c.y - g.player.y) >= 300,
          `${date}: caixa a menos de 300px do spawn`);
        if (g.lockedRoom) {
          const r = g.lockedRoom.room;
          assert.ok(!(c.x > r.x && c.x < r.x + r.w && c.y > r.y && c.y < r.y + r.h),
            `${date}: caixa dentro da sala trancada`);
        }
      }
    }
  });
});
