import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFlowField, sampleFlow } from '../assets/js/entities/flow-field.js';

// Parede vertical com uma porta embaixo: o campo tem que mandar descer.
const solid = (x, y) => x > 240 && x < 312 && y < 416;
const field = buildFlowField({ w: 520, h: 520, cell: 52, solid, sources: [{ x: 468, y: 78 }] });

test('bot atrás da parede é mandado para a porta, não contra a parede', () => {
  const dir = sampleFlow(field, 78, 78);
  assert.ok(dir, 'direção existe');
  assert.ok(dir.y > 0.3, `desce em direção à porta (y=${dir.y})`);
});

test('célula da fonte e célula bloqueada não têm direção', () => {
  assert.equal(sampleFlow(field, 468, 78), null);
  assert.equal(sampleFlow(field, 260, 78), null);
});

test('fonte dentro de parede nasce na célula livre vizinha', () => {
  const f = buildFlowField({ w: 520, h: 520, cell: 52, solid, sources: [{ x: 260, y: 78 }] });
  assert.ok(sampleFlow(f, 78, 78), 'campo vivo mesmo com fonte na parede');
});

test('sem fontes, campo vazio e sample null', () => {
  const f = buildFlowField({ w: 520, h: 520, cell: 52, solid, sources: [] });
  assert.equal(sampleFlow(f, 78, 78), null);
});
