import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, parseBackup } from '../assets/js/systems/save.js';

test('backup ida e volta preserva settings e saves', () => {
  const text = buildBackup({ level: 5, hero: 'lince' }, [{ mission: 4, name: 'Missão 4', savedAt: 1, score: 900 }]);
  const out = parseBackup(text);
  assert.equal(out.ok, true);
  assert.equal(out.settings.level, 5);
  assert.equal(out.saves[0].mission, 4);
});
test('backup editado falha no checksum', () => {
  const text = buildBackup({ level: 5 }, []).replace('level', 'leveX');
  const out = parseBackup(text);
  assert.equal(out.ok, false);
  assert.match(out.error, /checksum|danificado/);
});
test('arquivo estranho e versão futura são recusados', () => {
  assert.equal(parseBackup('{"foo":1}').ok, false);
  const future = JSON.parse(buildBackup({}, [])); future.version = 99;
  const out = parseBackup(JSON.stringify(future));
  assert.equal(out.ok, false);
  assert.match(out.error, /mais nova/);
});
