/* Teste de paridade dos renderers (Pixi vs Canvas 2D): os dois têm
   que expor a MESMA API pública — é o que permite o fallback trocar
   de renderer sem tocar no resto do jogo. Se um dia um renderer
   ganhar uma função nova, este teste falha até o outro ganhar também
   (ou até a lista ser atualizada de propósito, com o doc
   tests/RENDERER_PARITY.md). Rodar: node --test tests/*.test.mjs */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const pixiSrc = readFileSync(join(root, 'assets/js/render/renderer.js'), 'utf8');
const d2Src = readFileSync(join(root, 'assets/js/render/renderer2d.js'), 'utf8');

function apiFrom(src, re) {
  const m = src.match(re);
  assert.ok(m, 'lista de API não encontrada no fonte');
  return m[1].split(',').map((s) => s.trim()).filter(Boolean).sort();
}

const EXPECTED = [
  'blitWorldCache', 'buildWorldCache', 'coneSprite', 'draw', 'drawAgent',
  'drawConeSprite', 'drawDarkness', 'drawMemoryOutlines', 'drawMinimap',
  'drawPlayer', 'roundRect',
];

describe('paridade de API entre renderer.js (Pixi) e renderer2d.js (Canvas 2D)', () => {
  it('os dois exportam exatamente a mesma lista', () => {
    const pixi = apiFrom(pixiSrc, /Object\.assign\(globalThis,\{([^}]+)\}\);?\s*$/);
    const d2 = apiFrom(d2Src, /export \{([^}]+)\};/);
    assert.deepEqual(pixi, EXPECTED);
    assert.deepEqual(d2, EXPECTED);
    assert.deepEqual(pixi, d2);
  });
  it('cada função da API existe como function nos dois arquivos', () => {
    for (const name of EXPECTED) {
      assert.ok(new RegExp(`function ${name}\\b`).test(pixiSrc), `renderer.js sem function ${name}`);
      assert.ok(new RegExp(`function ${name}\\b`).test(d2Src), `renderer2d.js sem function ${name}`);
    }
  });
  it('os dois leem game.settings.colorblind (modo daltônico nos dois)', () => {
    assert.ok(pixiSrc.includes('game.settings.colorblind'), 'renderer.js sem leitura de colorblind');
    assert.ok(d2Src.includes('game.settings.colorblind'), 'renderer2d.js sem leitura de colorblind');
  });
});
