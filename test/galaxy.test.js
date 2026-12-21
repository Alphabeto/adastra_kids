import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadContent } from '../server/game/content.js';
import { generateGalaxy, moveSelection, moveSystemSelection, SYSTEM_NEIGHBORHOOD_SIZE } from '../server/game/galaxy.js';
import {
  createPlanet,
  getPlanetRenderData,
  getSystemPlanetRenderData
} from '../public/screen/space/planet-factory.js';
import { createStar } from '../public/screen/space/star-factory.js';

const content = loadContent();

function galaxy(seed = 'AZUL-ZORRO-42') {
  return generateGalaxy(seed, content);
}

test('stars have bright opaque textured surfaces and color-matched additive halos', () => {
  const texture = new THREE.Texture();
  const textureCache = new Map([['/screen/space/images/stars/sun_surface.png', texture]]);
  for (const color of ['#ffad50', '#aaccff', '#012710', '#000000']) {
    const star = createStar(THREE, color, 0.2, textureCache);
    const glow = star.children[0];
    const source = new THREE.Color(color);
    const maximum = Math.max(source.r, source.g, source.b);
    assert.equal(star.material.map, texture);
    assert.equal(star.material.transparent, false);
    assert.equal(star.material.depthWrite, true);
    assert.equal(star.material.blending, THREE.NormalBlending);
    for (const channel of ['r', 'g', 'b']) {
      assert.ok(Math.abs(star.material.color[channel] - (maximum ? source[channel] / maximum : 0)) < 1e-10);
    }
    assert.deepEqual(glow.material.uniforms.uColor.value, star.material.color);
    assert.equal(glow.material.blending, THREE.AdditiveBlending);
    assert.equal(glow.material.depthTest, true);
    assert.equal(glow.material.depthWrite, false);
    assert.ok(glow.geometry.parameters.radius >= star.geometry.parameters.radius * 2.5);
    const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader };
    star.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /mix\(diffuseColor\.rgb, diffuse, 0\.65\)/);
    star.traverse(object => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
  }
  texture.dispose();
});

test('system neighborhood generation is deterministic and changes with the seed', () => {
  assert.deepEqual(galaxy(), galaxy());
  assert.notDeepEqual(galaxy('AZUL-ZORRO-42'), galaxy('ROJO-LOBO-17'));
});

test('map contains the seeded home system and its nearest systems with bodies', () => {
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

test('map bodies retain their source types and locations and receive textures', () => {
  const result = galaxy();
  const sourceBodyIds = new Set(result.systems.flatMap(system => system.planets.map(planet => planet.id)));
  assert.equal(result.planets.length, sourceBodyIds.size);
  for (const planet of result.planets) {
    assert.ok(planet.texture.endsWith('.jpg'));
    const sourceBody = content.adastra_bodies.find(body => body.id === planet.id);
    assert.equal(planet.type, sourceBody.type || null);
    const sourceLocations = content.adastra_locations.filter(location => location.body === planet.id);
    assert.deepEqual(planet.locations.map(location => location.id), sourceLocations.map(location => location.id));
  }
});

test('planet glow uses body types and falls back for missing or unknown types', () => {
  const planet = galaxy().planets[0];
  const renderData = getPlanetRenderData(planet);
  const textureCache = new Map([[planet.texture, new THREE.Texture()]]);
  const colors = [
    ['planet_jungle', 0x58c878],
    ['planet_lava', 0xf05a3c],
    ['planet_frozen', 0xe8f7ff],
    ['planet_ocean', 0x5ca9ef],
    [null, 0xb7b7b7],
    ['unknown', 0xb7b7b7]
  ];
  for (const [type, color] of colors) {
    const mesh = createPlanet(THREE, { ...renderData, type }, textureCache);
    assert.equal(mesh.children[0].material.color.getHex(), color);
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.children[0].geometry.dispose();
    mesh.children[0].material.dispose();
  }
  textureCache.get(planet.texture).dispose();
});

test('planet rendering preserves source offsets and radius proportionally', () => {
  const planet = galaxy().planets.find(entry => entry.radius < 2500);
  const renderData = getPlanetRenderData(planet);
  assert.deepEqual(renderData.renderPosition, {
    x: planet.position.x * 0.1,
    y: planet.position.y * 0.1,
    z: planet.position.z * 0.8
  });
  assert.equal(renderData.visualRadius, planet.radius * 0.0000015);
});

test('system planet layouts retain depth and keep every planet outside the star glow', () => {
  const minimumStarRadius = 0.36;
  for (const system of galaxy().systems) {
    const planets = getSystemPlanetRenderData(system.planets, minimumStarRadius);
    for (const planet of planets) {
      const distance = Math.hypot(
        planet.renderPosition.x,
        planet.renderPosition.y,
        planet.renderPosition.z
      );
      assert.ok(distance >= minimumStarRadius + planet.visualRadius + 0.03);
    }
  }

  const betaPlanets = content.adastra_bodies
    .filter(body => body.system === 2)
    .map(body => ({
      ...body,
      position: { x: body.x, y: body.y, z: body.z }
    }));
  const betaLayout = getSystemPlanetRenderData(betaPlanets, minimumStarRadius);
  const betaPlanet = betaLayout.find(planet => planet.name === 'Beta Draconis II');
  assert.notEqual(betaPlanet.renderPosition.z, 0);
  assert.ok(Math.hypot(
    betaPlanet.renderPosition.x,
    betaPlanet.renderPosition.y,
    betaPlanet.renderPosition.z
  ) > minimumStarRadius + betaPlanet.visualRadius);
  assert.ok(Math.max(...betaLayout.map(planet => Math.abs(planet.renderPosition.z))) >= 0.3);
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

test('galaxy navigation cycles complete groups in both directions', () => {
  const systems = [
    { id: 1, name: 'Alpha Cygni', position: { x: 0, y: 0 } },
    { id: 2, name: 'Alpha Andromedae', position: { x: 1, y: 1 } },
    { id: 3, name: 'Beta Cygni', position: { x: 2, y: 2 } },
    { id: 4, name: 'Beta Andromedae', position: { x: 3, y: 3 } },
    { id: 5, name: 'Alpha Canis Maioris', position: { x: 4, y: 4 } },
    { id: 6, name: 'Beta Canis Maioris', position: { x: 5, y: 5 } },
    { id: 7, name: 'Sirius', position: { x: 6, y: 6 } }
  ];
  const sequence = (start, direction) => {
    const ids = [start];
    for (let index = 0; index < systems.length; index += 1) {
      ids.push(moveSystemSelection(systems, ids[ids.length - 1], direction));
    }
    return ids;
  };
  assert.deepEqual(sequence(2, 'right'), [2, 4, 5, 6, 1, 3, 7, 2]);
  assert.deepEqual(sequence(2, 'left'), [2, 7, 3, 1, 6, 5, 4, 2]);
  assert.deepEqual(sequence(2, 'up'), [2, 4, 5, 6, 1, 3, 7, 2]);
  assert.deepEqual(sequence(2, 'down'), [2, 7, 3, 1, 6, 5, 4, 2]);
  assert.equal(moveSystemSelection(systems, 1, 'invalid'), 1);
  assert.equal(moveSystemSelection([], 1, 'right'), 1);
});

test('repeating a direction cycles every item in spatial order', () => {
  const items = [
    { id: 'center', position: { x: 0, y: 0, z: 0 } },
    { id: 'right', position: { x: 2, y: 0, z: 0 } },
    { id: 'upper', position: { x: 0, y: 3, z: 0 } },
    { id: 'left', position: { x: -1, y: 0, z: 0 } }
  ];
  let selectedId = 'center';
  const visited = new Set([selectedId]);
  selectedId = moveSelection(items, selectedId, 'right');
  visited.add(selectedId);
  for (let index = 0; index < items.length; index += 1) {
    selectedId = moveSelection(items, selectedId, 'right', 'system', true);
    visited.add(selectedId);
  }
  assert.deepEqual(visited, new Set(items.map(item => item.id)));
});
