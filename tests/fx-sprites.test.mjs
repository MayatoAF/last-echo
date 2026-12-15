import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FX_SHEETS, fxFrameIndex, fxFrameRect, spawnSpriteFx, stepSpriteFx }
  from '../assets/js/render/fx-sprites.js';

describe('efeitos pixel (Pixelbolt)', () => {
  it('folhas embutidas com geometria coerente', () => {
    for (const [kind, s] of Object.entries(FX_SHEETS)) {
      assert.ok(s.src.startsWith('data:image/png;base64,'), kind);
      assert.ok(s.frames > 1 && s.cols >= 1, kind);
      const last = fxFrameRect(s, s.frames - 1);
      assert.ok(last.x + last.w <= s.cols * s.frameW, kind);
    }
    assert.equal(FX_SHEETS.explosion.frames, 32);
  });
  it('frame pelo tempo: início, meio e fim sem sair da folha', () => {
    assert.equal(fxFrameIndex(0, 620, 32), 0);
    assert.equal(fxFrameIndex(310, 620, 32), 16);
    assert.equal(fxFrameIndex(620, 620, 32), 31);
    assert.equal(fxFrameIndex(9999, 620, 32), 31);
    assert.equal(fxFrameIndex(-50, 620, 32), 0);
  });
  it('spawn respeita o teto e ignora tipo desconhecido', () => {
    const list = [];
    for (let i = 0; i < 40; i++) spawnSpriteFx(list, 'explosion', 0, 0, {});
    assert.ok(list.length <= 24);
    assert.equal(spawnSpriteFx(list, 'nao-existe', 0, 0, {}), null);
  });
  it('delay segura o nascimento e ttl encerra o efeito', () => {
    const list = [];
    spawnSpriteFx(list, 'smoke', 0, 0, { duration: 500, delay: 280 });
    stepSpriteFx(list, 280);
    assert.equal(list.length, 1);
    assert.equal(list[0].ttl, 500);
    stepSpriteFx(list, 500);
    assert.equal(list.length, 0);
  });
});
