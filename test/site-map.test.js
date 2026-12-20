import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../server/game/content.js';
import { generateSiteMap, nextFocus } from '../server/game/site-map.js';

const placesCatalog = loadContent().places;

test('directional focus scores forward places and wraps past scenery', () => {
  const places = [
    { id: 'origin', x: 0.5, y: 0.5 },
    { id: 'diagonal', x: 0.6, y: 0.8 },
    { id: 'straight', x: 0.75, y: 0.5 },
    { id: 'scenery', x: 0.55, y: 0.5, types: ['scenery'] },
    { id: 'behind', x: 0.1, y: 0.55 },
    { id: 'near-behind', x: 0.3, y: 0.5 },
    { id: 'threshold', x: 0.52, y: 0.5, selectable: false }
  ];
  const before = structuredClone(places);
  assert.equal(nextFocus(places, 'origin', 'right'), 'straight');
  assert.equal(nextFocus(places, 'straight', 'right'), 'behind');
  assert.equal(nextFocus(places, 'origin', 'up'), 'diagonal');
  assert.deepEqual(places, before);
  assert.equal(nextFocus([{ id: 'only', x: 0, y: 0 }, { id: 'decoration', x: 1, y: 0, selectable: false }], 'only', 'right'), 'only');
  assert.equal(nextFocus([
    { id: 'center', x: 0, y: 0 },
    { id: 'threshold', x: 0.02, y: 0 },
    { id: 'beyond', x: 0.021, y: 0 }
  ], 'center', 'right'), 'beyond');
  assert.equal(nextFocus(places, 'origin', 'invalid'), 'origin');
});

test('site maps are deterministic, do not mutate the catalogue, and depend on location', () => {
  const catalog = structuredClone(placesCatalog);
  const before = structuredClone(catalog);
  const map = generateSiteMap('semilla', 123, 'Orbit', catalog);
  assert.deepEqual(map, generateSiteMap('semilla', 123, 'Orbit', catalog));
  assert.deepEqual(catalog, before);
  const coordinates = result => result.places.map(({ x, y }) => [x, y]);
  assert.notDeepEqual(coordinates(map), coordinates(generateSiteMap('semilla', 124, 'Orbit', catalog)));
  assert.notDeepEqual(coordinates(map), coordinates(generateSiteMap('otra semilla', 123, 'Orbit', catalog)));
  for (const place of map.places) {
    const source = catalog.Orbit.places.find(entry => entry.id === place.placeId);
    assert.ok(source);
    assert.equal(place.name, source.name);
    assert.equal(place.icon, source.icon);
    assert.deepEqual(place.types, source.types);
    assert.notEqual(place.types, source.types);
  }
  assert.equal(new Set(map.places.map(place => place.id)).size, map.places.length);
});

test('catalogued hidden places remain hidden without replacing required visible roles', () => {
  const catalog = structuredClone(placesCatalog);
  catalog.city.count = [8, 8];
  const source = catalog.city.places.find(place => place.id === 'cantina');
  source.hidden = true;
  const { places } = generateSiteMap('hidden', 123, 'city', catalog, {
    requiredRoles: ['encounter', 'informant', 'key', 'puzzle']
  });
  assert.equal(places.find(place => place.placeId === source.id).hidden, true);
  for (const role of ['encounter', 'informant', 'key', 'puzzle', 'service']) {
    assert.ok(places.some(place => !place.hidden && place.types.includes(role)), role);
  }
});

test('site maps stay within margins and maintain spacing across densities', () => {
  for (let count = 1; count <= 8; count += 1) {
    const catalog = structuredClone(placesCatalog);
    catalog.forest.count = [count, count];
    for (let seed = 0; seed < 100; seed += 1) {
      const { places } = generateSiteMap(seed, 42, 'forest', catalog);
      assert.equal(places.length, count);
      for (const [index, place] of places.entries()) {
        assert.ok(place.x >= 0.06 && place.x <= 0.94);
        assert.ok(place.y >= 0.06 && place.y <= 0.94);
        for (const other of places.slice(index + 1)) {
          assert.ok(Math.hypot(place.x - other.x, place.y - other.y) >= 0.2,
            `count=${count} seed=${seed}: ${place.id} overlaps ${other.id}`);
        }
      }
    }
  }
});

test('site maps respect counts, avoid duplicate names, and include available services', () => {
  for (const [type, catalogue] of Object.entries(placesCatalog)) {
    const counts = new Set();
    for (let seed = 0; seed < 100; seed += 1) {
      const { places } = generateSiteMap(seed, 99, type, placesCatalog);
      counts.add(places.length);
      assert.ok(places.length >= catalogue.count[0] && places.length <= catalogue.count[1]);
      assert.equal(new Set(places.map(place => place.name)).size, places.length);
      if (catalogue.places.some(place => place.types.includes('service'))) {
        assert.ok(places.some(place => place.types.includes('service')), `${type}: ${seed}`);
      }
    }
    assert.ok(counts.has(catalogue.count[0]) && counts.has(catalogue.count[1]), type);
  }
});

test('a single-place map selects a service when available', () => {
  const catalog = structuredClone(placesCatalog);
  catalog.city.count = [1, 1];
  for (let seed = 0; seed < 30; seed += 1) {
    const { places } = generateSiteMap(seed, 1, 'city', catalog);
    assert.equal(places.length, 1);
    assert.ok(places[0].types.includes('service'));
  }
});

test('duplicate catalogue names do not prevent service selection or produce duplicates', () => {
  const catalog = structuredClone(placesCatalog);
  catalog.Orbit.places[1].name = `  ${catalog.Orbit.places[0].name.toUpperCase()}  `;
  catalog.Orbit.count = [7, 8];
  for (let seed = 0; seed < 30; seed += 1) {
    const { places } = generateSiteMap(seed, 1, 'Orbit', catalog);
    assert.equal(places.length, 7);
    assert.equal(new Set(places.map(place => place.name.trim().normalize('NFC').toLowerCase())).size, 7);
    assert.ok(places.some(place => place.types.includes('service')));
  }
  catalog.Orbit.count = [8, 8];
  assert.throws(() => generateSiteMap('seed', 1, 'Orbit', catalog), /nombres distintos/);
});

test('unknown location types use the default catalogue', () => {
  const map = generateSiteMap('seed', 1, 'unknown', placesCatalog);
  const defaultIds = new Set(placesCatalog.default.places.map(place => place.id));
  assert.ok(map.places.every(place => defaultIds.has(place.placeId)));
  assert.throws(() => generateSiteMap('seed', 1, 'unknown', {}), /No hay catálogo/);
});
