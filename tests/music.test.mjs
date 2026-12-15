/* Trilha adaptativa: lógica pura (temas, camadas, notas, volume). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_THEMES, musicThemeFor, midiFreq, chordNotes, musicLayerFor, LAYER_GAINS, musicVolumeFromSettings } from '../assets/js/music.js';

test('temas dos 3 mapas existem com identidade própria', () => {
  for (const id of ['galpao', 'rua', 'lab']) {
    const th = MUSIC_THEMES[id];
    assert.ok(th && th.bpm > 50 && th.prog.length === 4, id);
  }
  assert.notEqual(MUSIC_THEMES.galpao.bpm, MUSIC_THEMES.rua.bpm);
  assert.equal(musicThemeFor('inexistente'), MUSIC_THEMES.galpao);
});

test('midiFreq e acordes da progressão', () => {
  assert.ok(Math.abs(midiFreq(69) - 440) < 0.001);
  const th = MUSIC_THEMES.rua;
  assert.deepEqual(chordNotes(th, 0), [45, 48, 52]);       // Am
  assert.deepEqual(chordNotes(th, 1), [41, 45, 48]);       // F
  assert.deepEqual(chordNotes(th, 4), chordNotes(th, 0));  // ciclo
  assert.deepEqual(chordNotes(th, -1), chordNotes(th, 3));
});

test('camada segue o estado da missão', () => {
  assert.equal(musicLayerFor({ state: 'menu' }), 'menu');
  assert.equal(musicLayerFor({ state: 'over' }), 'off');
  assert.equal(musicLayerFor({ state: 'pause' }), 'off');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'clear', engaged: 0 }), 'explore');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'clear', engaged: 2 }), 'combat');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'clear', engaged: 0, recentCombat: true }), 'combat');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'bossIncoming', engaged: 0 }), 'boss');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'boss', bossAlive: true, engaged: 0 }), 'boss');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'clear', bossAlive: true, engaged: 3 }), 'boss');
  /* Sobrevivência: boss morreu mas a fase segue 'boss' até a próxima
     onda — a camada volta a combate/exploração, sem drone no respiro. */
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'boss', bossAlive: false, engaged: 0 }), 'explore');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'boss', bossAlive: false, engaged: 2 }), 'combat');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'boss', bossAlive: false, engaged: 0, recentCombat: true }), 'combat');
  assert.equal(musicLayerFor({ state: 'play', missionPhase: 'extract', engaged: 3 }), 'extract');
});

test('ganhos por camada: combate/boss sobem, menu discreto, off zera', () => {
  assert.equal(LAYER_GAINS.off.base + LAYER_GAINS.off.combat + LAYER_GAINS.off.boss, 0);
  assert.ok(LAYER_GAINS.menu.base < LAYER_GAINS.explore.base);
  assert.equal(LAYER_GAINS.explore.combat, 0);
  assert.ok(LAYER_GAINS.combat.combat > LAYER_GAINS.explore.combat);
  assert.ok(LAYER_GAINS.boss.boss > 0 && LAYER_GAINS.boss.combat > 0);
  assert.equal(LAYER_GAINS.extract.combat + LAYER_GAINS.extract.boss, 0);
});

test('volume da música: padrão discreto e clamp', () => {
  assert.equal(musicVolumeFromSettings(null), 0.75);
  assert.equal(musicVolumeFromSettings({}), 0.75);
  assert.equal(musicVolumeFromSettings({ musicVolume: 0 }), 0);
  assert.equal(musicVolumeFromSettings({ musicVolume: 2 }), 1);
  assert.equal(musicVolumeFromSettings({ musicVolume: -1 }), 0);
});

import { LAYER_INTENSITY, musicIntensityFor } from '../assets/js/music.js';
test('intensidade do Walzer: menu/explore baixas, combat média, boss alta, extract baixa-média', () => {
    assert.equal(musicIntensityFor('off'), 0);
    assert.ok(musicIntensityFor('menu') < 0.2);
    assert.ok(musicIntensityFor('explore') >= 0.2 && musicIntensityFor('explore') < 0.35);
    assert.ok(musicIntensityFor('extract') > musicIntensityFor('explore'));
    assert.ok(musicIntensityFor('extract') < musicIntensityFor('combat'));
    assert.ok(musicIntensityFor('combat') >= 0.5 && musicIntensityFor('combat') < 0.9);
    assert.ok(musicIntensityFor('boss') >= 0.9);
});
test('boss fase 2 vai a 1; camada desconhecida é 0', () => {
    assert.equal(musicIntensityFor('boss', true), 1);
    assert.equal(musicIntensityFor('nada'), 0);
    for (const v of Object.values(LAYER_INTENSITY)) assert.ok(v >= 0 && v <= 1);
});

import { SYNTHWAVE_BPM, WALZER_THEMES } from '../assets/js/music-songs.js';
test('synthwave nos 3 temas: andamentos do gênero, rua o clássico mais rápido', () => {
  assert.deepEqual([...WALZER_THEMES].sort(), ['galpao', 'lab', 'rua']);
  for (const id of WALZER_THEMES) {
    assert.ok(SYNTHWAVE_BPM[id] >= 85 && SYNTHWAVE_BPM[id] <= 115, id);
    assert.equal(MUSIC_THEMES[id].bpm, SYNTHWAVE_BPM[id], id + ' fallback no mesmo andamento');
  }
  assert.ok(SYNTHWAVE_BPM.rua > SYNTHWAVE_BPM.lab && SYNTHWAVE_BPM.lab > SYNTHWAVE_BPM.galpao);
});
