import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDiag, recordFrame, diagSummary, summarize } from '../assets/js/engine/diag.js';

test('percentis escondem menos que a média', () => {
  const frames = Array(990).fill(8.3).concat(Array(10).fill(80));
  const s = summarize(frames);
  assert.equal(s.p50, 8.3);
  assert.ok(s.p99 >= 80 || s.worst === 80);
  assert.equal(s.worst, 80);
});
test('travada entra no top com contexto, troca de aba não', () => {
  const d = createDiag();
  recordFrame(d, 8, { mission: 3, bots: 9 });
  recordFrame(d, 120, { mission: 3, bots: 9 });
  recordFrame(d, 5000, { mission: 3, bots: 9 });
  const sum = diagSummary(d, { version: 'Versão v49' });
  assert.equal(sum.hitches.length, 1);
  assert.equal(sum.hitches[0].ms, 120);
  assert.equal(sum.hitches[0].bots, 9);
});
