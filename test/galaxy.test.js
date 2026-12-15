import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { generateGalaxy, MIN_PLANET_DISTANCE } from '../server/game/galaxy.js';

const content = loadContent();

function galaxy(seed = 'AZUL-ZORRO-42') {
  return generateGalaxy(seed, content.galaxyNames, {
    planetCount: 5,
    biomes: content.planets
  });
}

test('galaxy generation is deterministic and different seeds change it', () => {
  assert.deepEqual(galaxy(), galaxy());
  assert.notDeepEqual(galaxy('AZUL-ZORRO-42'), galaxy('ROJO-LOBO-17'));
});

test('galaxy playable planets use unique valid biomes and unique names', () => {
  const result = galaxy();
  const playable = result.planets.filter(planet => !planet.decorative);
  assert.equal(playable.length, 5);
  assert.equal(new Set(playable.map(planet => planet.biomeId)).size, playable.length);
  assert.ok(playable.every(planet => content.planets.some(biome => biome.id === planet.biomeId)));
  assert.equal(new Set(result.planets.map(planet => planet.name)).size, result.planets.length);
  assert.ok(result.planets.some(planet => planet.decorative));
  assert.ok(result.stars.length >= 1 && result.stars.length <= 3);
  for (const planet of result.planets) {
    const source = content.galaxyNames.planetNames.find(entry => (typeof entry === 'string' ? entry : entry.name) === planet.name);
    if (source && typeof source === 'object' && source.biome) assert.equal(planet.biomeId, source.biome);
  }
});

test('galaxy planets are separated by the minimum distance', () => {
  const { planets } = galaxy();
  for (let first = 0; first < planets.length; first += 1) {
    for (let second = first + 1; second < planets.length; second += 1) {
      const a = planets[first].position;
      const b = planets[second].position;
      const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      assert.ok(distance >= MIN_PLANET_DISTANCE, `${planets[first].id} and ${planets[second].id} overlap.`);
    }
  }
});

test('reuses names with Roman numerals when a name list is exhausted', () => {
  const result = generateGalaxy('repeat-name', {
    starNames: ['Sol'],
    planetNames: ['Nube'],
    moonNames: ['Luna']
  }, {
    planetCount: 2,
    biomes: content.planets
  });
  assert.equal(new Set(result.planets.map(planet => planet.name)).size, result.planets.length);
  assert.ok(result.planets.some(planet => / II$/.test(planet.name)));
});
