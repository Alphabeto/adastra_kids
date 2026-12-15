import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, validateContent } from '../server/game/content.js';

function copyContent(content) {
  return JSON.parse(JSON.stringify(content));
}

test('loads the placeholder catalogue and freezes it', () => {
  const content = loadContent();
  assert.equal(content.characters.length, 10);
  assert.equal(content.classes.length, 5);
  assert.equal(content.planets.length, 6);
  assert.equal(content.galaxyNames.planetNames.length, 24);
  assert.ok(Object.isFrozen(content));
  assert.ok(Object.isFrozen(content.characters[0]));
});

test('rejects duplicate identifiers', () => {
  const content = copyContent(loadContent());
  content.classes.push({ ...content.classes[0] });
  assert.throws(() => validateContent(content), /id duplicado/);
});

test('rejects unknown cross-file references', () => {
  const content = copyContent(loadContent());
  content.characters[0].class = 'clase_inexistente';
  assert.throws(() => validateContent(content), /clase desconocida/);
});

test('rejects duplicate, invalid, or insufficient galaxy names', () => {
  const content = copyContent(loadContent());
  content.galaxyNames.planetNames[1] = 'Zorbia';
  assert.throws(() => validateContent(content), /planeta duplicado/);

  const tooFew = copyContent(loadContent());
  tooFew.galaxyNames.planetNames = tooFew.galaxyNames.planetNames.slice(0, 7);
  assert.throws(() => validateContent(tooFew), /al menos 8 nombres/);

  const invalidBiome = copyContent(loadContent());
  invalidBiome.galaxyNames.planetNames[0].biome = 'bioma_inexistente';
  assert.throws(() => validateContent(invalidBiome), /bioma desconocido/);
});
