import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, validateContent } from '../server/game/content.js';
import { existsSync } from 'node:fs';

function copyContent(content) {
  return JSON.parse(JSON.stringify(content));
}

test('loads the character catalogue and freezes it', () => {
  const content = loadContent();
  assert.equal(content.characters.length, 10);
  assert.deepEqual(content.characters.map(character => character.name), [
    'Aldebaran', 'Cassiopea', 'Leia', 'Andromeda', 'Jupiter',
    'Nick', 'Phoenix', 'Sheng', 'Vertex', 'Vyper'
  ]);
  assert.ok(content.characters.every(character => character.image.startsWith('/img/character/')));
  assert.ok(content.characters.every(character => !Object.hasOwn(character, 'emoji')));
  assert.equal(content.classes.length, 5);
  assert.ok(content.adastra_bodies.length > 0);
  assert.equal(Object.hasOwn(content, 'planets'), false);
  assert.ok(Object.isFrozen(content));
  assert.ok(Object.isFrozen(content.characters[0]));
});

test('rejects duplicate identifiers', () => {
  const content = copyContent(loadContent());
  content.classes.push({ ...content.classes[0] });
  assert.throws(() => validateContent(content), /id duplicado/);
});

test('requires integer character identifiers while retaining string class identifiers', () => {
  const content = copyContent(loadContent());
  content.characters[0].id = '1';
  assert.throws(() => validateContent(content), /characters\.json\[0\]\.id debe ser un entero/);
});

test('rejects unknown cross-file references', () => {
  const content = copyContent(loadContent());
  content.characters[0].class = 'clase_inexistente';
  assert.throws(() => validateContent(content), /clase desconocida/);
});

test('validates source map references and coordinates', () => {
  const missingSystem = copyContent(loadContent());
  missingSystem.adastra_bodies[0].system = -1;
  assert.throws(() => validateContent(missingSystem), /sistema desconocido/);

  const missingBody = copyContent(loadContent());
  missingBody.adastra_locations[0].body = -1;
  assert.throws(() => validateContent(missingBody), /cuerpo desconocido/);

  const invalidCoordinate = copyContent(loadContent());
  invalidCoordinate.adastra_systems[0].x = Number.NaN;
  assert.throws(() => validateContent(invalidCoordinate), /x debe ser numérico/);
});

test('explicit NPC, item, artifact and riddle images point to available files', () => {
  const content = loadContent();
  for (const field of ['npcs', 'items', 'artifacts', 'puzzles']) {
    for (const entry of content[field]) {
      if (entry.image) assert.ok(existsSync(new URL(`../public${entry.image}`, import.meta.url)), `${field}:${entry.id}`);
    }
  }
});
