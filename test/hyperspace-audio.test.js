import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('system entry plays the hyperspace sound once and restarts it on re-entry', () => {
  const source = readFileSync(new URL('../public/screen/space/space-scene.js', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?;\r?\n/gm, '')
    .replace('export class SpaceScene', 'class SpaceScene');
  const SpaceScene = runInNewContext(`${source}\nSpaceScene`, { console });
  const sounds = [];
  const effects = [];
  const scene = {
    mode: 'space_nav',
    geometrySeed: 'galaxy',
    navigationLevel: 'system',
    selectedSystemId: 'star',
    selectedPlanetId: null,
    selectedLocationId: null,
    travelKey: null,
    scene: { fog: { color: { set() {} } } },
    ambientLight: {},
    keyLight: {},
    starRoot: {},
    planetRoot: { rotation: { y: 0 } },
    labelsContainer: {},
    planetObjects: new Map(),
    hyperspaceAudio: {
      pause() { sounds.push('pause'); },
      set currentTime(value) { sounds.push(value); },
      play() { sounds.push('play'); return Promise.resolve(); }
    },
    updateSelection() {},
    updateStarPath() {},
    updateLocationMarkers() {},
    startHyperspace(duration) { effects.push(duration); },
    travelDuration: 2500
  };
  const update = params => SpaceScene.prototype.update.call(scene, {
    name: 'space_nav',
    params: { galaxy: { seed: 'galaxy' }, selectedSystemId: 'star', ...params }
  });

  update({ navigationLevel: 'planet', selectedPlanetId: 'planet' });
  update({ navigationLevel: 'planet', selectedPlanetId: 'planet' });
  update({ navigationLevel: 'location', selectedPlanetId: 'planet', travel: { planetId: 'planet', locationId: 'place' } });
  update({ navigationLevel: 'system' });
  update({ navigationLevel: 'planet', selectedPlanetId: 'planet' });

  assert.deepEqual(effects, [1000, 2500, 1000]);
  assert.deepEqual(sounds, ['pause', 0, 'play', 'pause', 0, 'play']);
});
