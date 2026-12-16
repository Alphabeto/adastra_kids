import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { generateGalaxy, moveSelection, SYSTEM_NEIGHBORHOOD_SIZE } from '../server/game/galaxy.js';
import { getPlanetRenderData } from '../public/screen/space/planet-factory.js';

const content = loadContent();

function galaxy(seed = 'AZUL-ZORRO-42') {
  return generateGalaxy(seed, content);
}

test('system neighborhood generation is deterministic and changes with the seed', () => {
  assert.deepEqual(galaxy(), galaxy());
  assert.notDeepEqual(galaxy('AZUL-ZORRO-42'), galaxy('ROJO-LOBO-17'));
});

test('map contains the seeded home system and its 19 nearest systems with bodies', () => {
  const result = galaxy();
  const systemsWithBodies = new Set(content.adastra_bodies.map(body => body.system));
  assert.equal(result.systems.length, SYSTEM_NEIGHBORHOOD_SIZE);
  assert.equal(result.systems[0].id, result.homeSystemId);
  assert.equal(new Set(result.systems.map(system => system.id)).size, SYSTEM_NEIGHBORHOOD_SIZE);

  const home = content.adastra_systems.find(system => system.id === result.homeSystemId);
  const expectedNeighbors = content.adastra_systems
    .filter(system => system.id !== home.id && systemsWithBodies.has(system.id))
    .sort((first, second) => {
      const firstDistance = Math.hypot(first.x - home.x, first.y - home.y, first.z - home.z);
      const secondDistance = Math.hypot(second.x - home.x, second.y - home.y, second.z - home.z);
      return firstDistance - secondDistance || first.id - second.id;
    })
    .slice(0, SYSTEM_NEIGHBORHOOD_SIZE - 1);
  assert.deepEqual(result.systems.slice(1).map(system => system.id), expectedNeighbors.map(system => system.id));
});

test('map bodies retain their source locations and receive usable biome and texture data', () => {
  const result = galaxy();
  const sourceBodyIds = new Set(result.systems.flatMap(system => system.planets.map(planet => planet.id)));
  assert.equal(result.planets.length, sourceBodyIds.size);
  for (const planet of result.planets) {
    assert.ok(planet.texture.endsWith('.jpg'));
    assert.ok(content.planets.some(biome => biome.id === planet.biomeId));
    const sourceLocations = content.adastra_locations.filter(location => location.body === planet.id);
    assert.deepEqual(planet.locations.map(location => location.id), sourceLocations.map(location => location.id));
  }
});

test('planet rendering preserves source offsets and radius proportionally', () => {
  const planet = galaxy().planets.find(entry => entry.radius < 2500);
  const renderData = getPlanetRenderData(planet);
  assert.deepEqual(renderData.renderPosition, {
    x: planet.position.x * 0.02,
    y: planet.position.y * 0.02,
    z: planet.position.z * 0.02
  });
  assert.equal(renderData.visualRadius, planet.radius * 0.0000015);
});

test('directional selection moves to spatial neighbors and wraps at the map edge', () => {
  const items = [
    { id: 'center', position: { x: 0, y: 0, z: 0 } },
    { id: 'right', position: { x: 2, y: 0, z: 0 } },
    { id: 'upper', position: { x: 0, y: 3, z: 0 } },
    { id: 'left', position: { x: -1, y: 0, z: 0 } }
  ];
  assert.equal(moveSelection(items, 'center', 'right'), 'right');
  assert.equal(moveSelection(items, 'center', 'up'), 'upper');
  assert.equal(moveSelection(items, 'right', 'right'), 'left');
  assert.equal(moveSelection(items, 'center', 'invalid'), 'center');
});
