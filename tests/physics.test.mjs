/* Last Echo — testes (Node, sem framework): physics.js, save.js,
   validateSaveRecord/migrateSaveRecord, rng.js e paridade dos dois
   renderers. Rodar com:  node --test tests/*.test.mjs
   (Node 18+; usa só o runner embutido node:test.) */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../assets/js/store.js';

/* O estado do jogo vive no objeto exportado `game` (store.js); os
   testes definem os campos que cada módulo espera antes de importar.
   `clamp` continua um helper global (publicado por dados.js no jogo),
   por isso segue em globalThis aqui. */
globalThis.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
game.WORLD = { w: 2600, h: 1900 };
game.walls = [];
game.crates = [];
game.steamClouds = [];

const phys = await import('../assets/js/engine/physics.js');

function wall(x, y, w, h) { return { x, y, w, h }; }

describe('physics: solidAt / solidsInRect / losBlocked', () => {
  it('solidAt acha a parede que contém o ponto e devolve null fora', () => {
    game.walls = [wall(100, 100, 50, 50)];
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    assert.equal(phys.solidAt(120, 120, 2), game.walls[0]);
    assert.equal(phys.solidAt(10, 10, 2), null);
    assert.equal(phys.solidAt(149, 149, 2), game.walls[0]);
    assert.equal(phys.solidAt(160, 160, 2), null); // fora do alcance do raio
  });
  it('solidsInRect só traz os sólidos do retângulo pedido', () => {
    game.walls = [wall(0, 0, 50, 50), wall(1000, 1000, 50, 50), wall(2000, 0, 50, 50)];
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    const out = [];
    phys.solidsInRect(0, 0, 60, 60, out);
    assert.equal(out.length, 1);
    assert.equal(out[0], game.walls[0]);
  });
  it('losBlocked: segmento que cruza a parede é bloqueado; livre passa', () => {
    game.walls = [wall(100, 90, 20, 20)];
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    assert.equal(phys.losBlocked(0, 100, 200, 100), true);
    assert.equal(phys.losBlocked(0, 0, 200, 0), false);
    assert.equal(phys.losBlocked(0, 100, 50, 100), false);
  });
});

describe('physics: collide', () => {
  it('empurra a entidade para fora da parede e prende no mundo', () => {
    game.walls = [wall(100, 100, 100, 100)];
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    const e = { x: 105, y: 150, r: 10 };
    phys.collide(e);
    assert.ok(e.x <= 100 - 10 + 0.01 || e.y <= 100 - 10 + 0.01 || e.x >= 200 + 10 - 0.01 || e.y >= 200 + 10 - 0.01,
      `entidade ainda dentro da parede: ${e.x},${e.y}`);
    const e2 = { x: -50, y: -50, r: 10 };
    phys.collide(e2);
    assert.equal(e2.x, 10);
    assert.equal(e2.y, 10);
  });
});

describe('physics: grid dinâmico (balas)', () => {
  it('dynNear só traz entidades próximas; longe fica de fora', () => {
    const bots = [
      { x: 100, y: 100, r: 15, dead: false },
      { x: 500, y: 500, r: 15, dead: false },
      { x: 110, y: 105, r: 15, dead: true },
    ];
    const props = [{ x: 105, y: 95, r: 16, type: 'breaker' }];
    phys.dynBuild(bots, props);
    const out = [];
    phys.dynNear(phys.dynBots, 100, 100, 48, out);
    assert.equal(out.length, 2); // o vivo perto e o morto perto (o filtro de dead é de quem chama)
    assert.ok(out.includes(bots[0]));
    const outP = [];
    phys.dynNear(phys.dynProps, 100, 100, 48, outP);
    assert.equal(outP.length, 1);
    assert.equal(outP[0], props[0]);
    const outFar = [];
    phys.dynNear(phys.dynBots, 2000, 2000, 48, outFar);
    assert.equal(outFar.length, 0);
  });
});

describe('physics: segRect/segSeg', () => {
  it('segmento dentro do retângulo e segmento que cruza a borda', () => {
    assert.equal(phys.segRect(0, 0, 10, 10, wall(2, 2, 4, 4)), true);
    assert.equal(phys.segRect(0, 0, 10, 0, wall(100, 100, 10, 10)), false);
    assert.equal(phys.segSeg(0, 0, 10, 10, 0, 10, 10, 0), true);
    assert.equal(phys.segSeg(0, 0, 10, 0, 0, 5, 10, 5), false);
  });
});

describe('physics: moveWithCollision (substeps, sem tunelamento)', () => {
  it('rolar com frame longo (31px) não atravessa parede de 26px', () => {
    // parede vertical x=200..226 (espessura real do jogo), jogador r=17
    // encostado na face esquerda; um frame de dt=0,05 no rolar = 31px
    game.walls = [wall(200, 0, 26, 600)];
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    const e = { x: 200 - 17, y: 300, r: 17 };
    for (let i = 0; i < 10; i++) phys.moveWithCollision(e, 31, 0); // frames longos seguidos
    assert.ok(e.x <= 200 - 17 + 0.01, `atravessou a parede: x=${e.x}`);
  });
  it('deslocamento livre chega inteiro ao destino (sem encurtar o rolar)', () => {
    game.walls = [];
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    const e = { x: 100, y: 100, r: 17 };
    phys.moveWithCollision(e, 31, 0);
    assert.ok(Math.abs(e.x - 131) < 1e-9, `x=${e.x}`);
    phys.moveWithCollision(e, 0, -31);
    assert.ok(Math.abs(e.y - 69) < 1e-9, `y=${e.y}`);
  });
  it('desliza ao longo da parede em diagonal sem entrar nela', () => {
    game.walls = [wall(200, 0, 26, 600)];
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    const e = { x: 200 - 17, y: 100, r: 17 };
    for (let i = 0; i < 10; i++) phys.moveWithCollision(e, 22, 22);
    assert.ok(e.x <= 200 - 17 + 0.01, `entrou na parede: x=${e.x}`);
    assert.ok(e.y > 250, `não deslizou: y=${e.y}`);
  });
});

describe('physics: visibilityPolygon (oclusão da luz do cone)', () => {
  function pointInPoly(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
      if (((yi > py) !== (yj > py)) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  it('ponto atrás da parede fica fora; na frente e na superfície, dentro; interior fora', () => {
    game.walls = [wall(200, 460, 26, 80)]; // parede vertical à frente do jogador
    game.crates = [];
    game.solidsCache = null;
    phys.buildWallGrid();
    const pts = phys.visibilityPolygon(100, 500, 430, 0, 0.5, []);
    assert.equal(pointInPoly(180, 500, pts), true);  // chão antes da parede: iluminado
    assert.equal(pointInPoly(201, 500, pts), true);  // superfície: penetração mínima (~1,5px)
    assert.equal(pointInPoly(213, 500, pts), false); // interior da parede: NÃO acende
    assert.equal(pointInPoly(300, 500, pts), false); // atrás da parede: sombra
    assert.equal(pointInPoly(420, 370, pts), true);  // ao lado, fora da sombra: iluminado
  });
  it('caixote também projeta sombra e o interior dele fica escuro', () => {
    game.walls = [];
    game.crates = [wall(200, 470, 60, 60)];
    game.solidsCache = null;
    phys.buildWallGrid();
    const pts = phys.visibilityPolygon(100, 500, 430, 0, 0.5, []);
    assert.equal(pointInPoly(201, 500, pts), true);  // superfície do caixote
    assert.equal(pointInPoly(230, 500, pts), false); // interior do caixote: escuro
    assert.equal(pointInPoly(320, 500, pts), false); // sombra atrás
  });
  it('sem sólidos, o setor inteiro está visível até o alcance', () => {
    game.walls = []; game.crates = []; game.solidsCache = null;
    phys.buildWallGrid();
    const pts = phys.visibilityPolygon(100, 500, 430, 0, 0.5, []);
    assert.equal(pointInPoly(500, 500, pts), true);
    assert.equal(pointInPoly(560, 500, pts), false); // além do alcance
  });
  it('círculo completo (brilho ao redor) também é ocluído', () => {
    game.walls = [wall(140, 400, 26, 200)];
    game.crates = []; game.solidsCache = null;
    phys.buildWallGrid();
    const pts = phys.visibilityPolygon(100, 500, 86, 0, Math.PI, []);
    assert.equal(pointInPoly(130, 500, pts), true);
    assert.equal(pointInPoly(180, 500, pts), false); // atrás da parede, mesmo perto
    assert.equal(pointInPoly(40, 500, pts), true);   // atrás do jogador, livre
  });
});
