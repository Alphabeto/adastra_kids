import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, validateContent } from '../server/game/content.js';
import { existsSync } from 'node:fs';
import { applyEffects } from '../server/game/effects.js';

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

test('loads and validates the side quest catalogue', () => {
  const content = loadContent();
  assert.equal(content.sideQuests.version, 1);
  assert.equal(content.sideQuests.items.length, 8);
  assert.equal(content.sideQuests.quests.length, 10);
  for (const quest of content.sideQuests.quests) {
    assert.ok(Array.isArray(quest.rewardEffects));
    assert.ok(Array.isArray(quest.penaltyEffects));
  }
  const normalizedEffectQuest = content.sideQuests.quests.find(quest =>
    quest.steps.some(step => step.onSuccess.effects.some(effect => effect.do)));
  assert.ok(normalizedEffectQuest);
  assert.ok(normalizedEffectQuest.steps.some(step =>
    step.onSuccess.effects.some(effect => effect.do && Object.hasOwn(effect, 'itemId'))));
  assert.deepEqual(content.config.sideQuests.tiers, {
    easy: [20, 29],
    medium: [30, 39],
    hard: [40, 50]
  });
  assert.equal(validateContent(content), content);
});

test('side quest configuration is validated', () => {
  for (const change of [
    content => { content.config.sideQuests.enabled = 'yes'; },
    content => { content.config.sideQuests.count = -1; },
    content => { content.config.sideQuests.maxActivePerPlayer = 0; },
    content => { content.config.sideQuests.retryCooldownTurns = 1.5; },
    content => { content.config.sideQuests.tiers.easy = [29, 20]; }
  ]) {
    const invalid = copyContent(loadContent());
    change(invalid);
    assert.throws(() => validateContent(invalid));
  }
});

test('side quest validation rejects invalid data', () => {
  const original = loadContent();
  const changes = [
    [content => { content.sideQuests.items.push({ ...content.sideQuests.items[0] }); }, /id duplicado/],
    [content => { content.sideQuests.quests.push({ ...content.sideQuests.quests[0] }); }, /id duplicado/],
    [content => { content.sideQuests.quests[0].reward.score = 19; }, /reward\.score/],
    [content => { content.sideQuests.quests[0].steps[0].at = 'desconocido'; }, /at debe ser/],
    [content => { content.sideQuests.quests[0].steps[0].requires.items = ['objeto_inexistente']; }, /objeto desconocido/],
    [content => { content.sideQuests.quests[0].steps[0].onSuccess.effects = [{ type: 'unknown', item: 'caja_medicinas' }]; }, /effect.*type|type no es válido/],
    [content => { content.sideQuests.quests[0].penalty.score = -1; }, /penalty\.score/],
    [content => {
      const quest = content.sideQuests.quests.find(entry => entry.steps.some(step => step.interaction.type === 'choice'));
      const choice = quest.steps.find(step => step.interaction.type === 'choice');
      choice.interaction.options.forEach(option => { option.correct = false; });
    }, /exactamente una opción correcta/],
    [content => {
      const quest = content.sideQuests.quests.find(entry => entry.steps.some(step => step.interaction.type === 'choice'));
      const choice = quest.steps.find(step => step.interaction.type === 'choice');
      choice.interaction.options[1].id = choice.interaction.options[0].id;
    }, /id está duplicado/],
    [content => {
      const quest = content.sideQuests.quests.find(entry => entry.steps.some(step => step.interaction.type === 'defense'));
      const defense = quest.steps.find(step => step.interaction.type === 'defense');
      defense.interaction.options[0].skill = 'treasure';
    }, /skill no es válida/]
  ];
  for (const [change, error] of changes) {
    const invalid = copyContent(original);
    change(invalid);
    assert.throws(() => validateContent(invalid), error);
  }
});

test('side quest item effects use a separate inventory', () => {
  const state = {
    ...copyContent(loadContent()),
    inventory: [],
    sideQuestItems: [],
    ship: { hull: 100, hullMax: 100, fuelMax: 10, credits: 0 },
    cargoSlots: 1
  };
  const gained = applyEffects(state, [{ do: 'giveQuestItem', itemId: 'caja_medicinas' }]);
  assert.deepEqual(gained.state.sideQuestItems, ['caja_medicinas']);
  assert.deepEqual(gained.state.inventory, []);
  const removed = applyEffects(gained.state, [{ do: 'takeQuestItem', itemId: 'caja_medicinas' }]);
  assert.deepEqual(removed.state.sideQuestItems, []);
  assert.deepEqual(removed.state.inventory, []);
});

test('loads a complete place catalogue with available SVG icons', () => {
  const content = loadContent();
  assert.equal(validateContent(content), content);
  assert.ok(Object.isFrozen(content.places.default.places[0]));
  const names = new Set();
  for (const type of ['Orbit', 'city', 'forest', 'sea', 'mountain', 'mountains', 'desert', 'plain', 'default']) {
    const catalogue = content.places[type];
    assert.equal(catalogue.places.length, type === 'Orbit' ? 9 : 8, type);
    assert.ok(catalogue.places.filter(place => place.types.includes('key')).length >= 2, type);
    for (const place of catalogue.places) {
      assert.ok(!names.has(place.name), `Nombre duplicado: ${place.name}`);
      names.add(place.name);
      assert.ok(existsSync(new URL(`../public${place.icon}`, import.meta.url)), `${type}:${place.id}`);
    }
  }
  for (const location of content.adastra_locations) {
    assert.ok(Object.hasOwn(content.places, location.type) || content.places.default);
  }
});

test('validates place catalogues and their entries', () => {
  const original = loadContent();
  for (const [change, error] of [
    [places => { delete places.default; }, /places\.json.*default/],
    [places => { places.forest = []; }, /places\.json\.forest debe ser un objeto/],
    [places => { delete places.forest.places; }, /places\.json\.forest.*places/],
    [places => { places.forest.places = {}; }, /places debe ser una lista/],
    [places => { places.forest.count = [0, 4]; }, /count debe ser un rango válido/],
    [places => { places.forest.count = [4, 3]; }, /count debe ser un rango válido/],
    [places => { places.forest.count = [1, 9]; }, /count debe ser un rango válido/],
    [places => { places.forest.count = [1, 2.5]; }, /count debe ser un rango válido/],
    [places => { places.forest.count = [1]; }, /count debe ser un rango válido/],
    [places => { places.forest.places[1].id = places.forest.places[0].id; }, /id duplicado/],
    [places => { places.forest.places[0].name = ''; }, /name no puede estar vacío/],
    [places => { places.forest.places[0].hidden = 'sí'; }, /hidden debe ser booleano/],
    [places => { delete places.forest.places[0].icon; }, /icon/],
    [places => { places.forest.places[0].icon = '/img/places/missing.png'; }, /icon debe ser una ruta SVG/],
    [places => { places.forest.places[0].types = ['unknown']; }, /types debe contener tipos de lugar válidos/],
    [places => { places.forest.places[0].types = []; }, /types debe contener tipos de lugar válidos/],
    [places => { places.forest.places[0].types = ['key', 'key']; }, /types contiene tipos duplicados/],
    [places => {
      places.forest.places.filter(place => place.types.includes('key'))
        .slice(1).forEach(place => { place.types = ['puzzle']; });
    }, /al menos dos lugares de tipo key/],
    [places => {
      places.Orbit.places.filter(place => place.types.includes('service'))
        .forEach(place => { place.types = ['encounter']; });
    }, /places\.json\.Orbit.*service/],
    [places => {
      places.city.places.filter(place => place.types.includes('service'))
        .forEach(place => { place.types = ['encounter']; });
    }, /places\.json\.city.*service/],
    [places => {
      places.forest.places.forEach(place => {
        place.types = place.types.map(type => type === 'encounter' ? 'board' : type);
      });
    }, /lugares compatibles con los papeles requeridos en forest/]
  ]) {
    const invalid = copyContent(original);
    change(invalid.places);
    assert.throws(() => validateContent(invalid), error);
  }
});

test('scanner thresholds must name existing upgrade levels', () => {
  for (const [field, value] of [['occupantBadgeMinLevel', 0], ['hiddenRevealMinLevel', 3]]) {
    const invalid = copyContent(loadContent());
    invalid.config.scanner[field] = value;
    assert.throws(() => validateContent(invalid), /config\.json\.scanner/);
  }
});

test('encounter counts must be non-negative safe integers', () => {
  for (const field of ['perLocationVisit', 'maxPerPlace']) {
    for (const value of [-1, 1.5, null, Number.MAX_SAFE_INTEGER + 1, undefined]) {
      const invalid = copyContent(loadContent());
      invalid.config.encounters[field] = value;
      assert.throws(() => validateContent(invalid), new RegExp(`config\\.json\\.encounters.*${field}`));
    }
    const valid = copyContent(loadContent());
    valid.config.encounters[field] = 0;
    assert.equal(validateContent(valid), valid);
  }
});

test('random puzzle count and riddle catalogue are validated', () => {
  for (const value of [-1, 1.5, null, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    const invalid = copyContent(loadContent());
    invalid.config.puzzles.perLocationVisit = value;
    assert.throws(() => validateContent(invalid), /config\.json\.puzzles.*perLocationVisit/);
  }
  const content = copyContent(loadContent());
  content.puzzles.forEach(puzzle => { puzzle.type = 'other'; });
  assert.throws(() => validateContent(content), /al menos un acertijo/);
  content.config.puzzles.perLocationVisit = 0;
  assert.equal(validateContent(content), content);
});

test('random riddle images must be valid local image paths', () => {
  for (const field of ['friendlyImage', 'hostileImage']) {
    for (const value of [undefined, '', '/outside/image.png', '/img/riddle/../secret.png', 'https://example.com/image.png']) {
      const invalid = copyContent(loadContent());
      invalid.config.puzzles[field] = value;
      assert.throws(() => validateContent(invalid), new RegExp(`config\\.json\\.puzzles.*${field}`));
    }
  }
});

test('informant minimum clue level must be between 0 and 3', () => {
  for (const value of [-1, 4, 1.5]) {
    const invalid = copyContent(loadContent());
    invalid.config.informants.minClueLevel = value;
    assert.throws(() => validateContent(invalid), /config\.json\.informants\.minClueLevel/);
  }
});

test('uses the default place catalogue for unspecified location types', () => {
  const content = copyContent(loadContent());
  delete content.places.forest;
  content.places.sea.places[0].id = content.places.city.places[0].id;
  assert.equal(validateContent(content), content);

  delete content.places.Orbit;
  assert.throws(() => validateContent(content), /places\.json\.Orbit.*service/);
  content.places.default.places.push({
    id: 'fallback-service',
    name: 'Taller',
    icon: '/img/places/service.svg',
    types: ['service']
  });
  assert.equal(validateContent(content), content);
});

test('validates engine upgrade identifiers, levels, costs and multipliers', () => {
  const original = loadContent();
  for (const [change, error] of [
    [upgrades => { upgrades.engine[1].id = upgrades.engine[0].id; }, /id duplicado/],
    [upgrades => { upgrades.engine[1].level = 3; }, /level debe seguir el orden/],
    [upgrades => { upgrades.engine[0].cost = 0; }, /cost debe ser positivo/],
    [upgrades => { upgrades.engine[0].effects.timeMultiplier = 0; }, /timeMultiplier debe ser positivo/],
    [upgrades => { delete upgrades.engine[0].effects.fuelMultiplier; }, /fuelMultiplier/],
    [upgrades => { upgrades.engine[0].description = ''; }, /description no puede estar vacío/]
  ]) {
    const invalid = copyContent(original);
    change(invalid.upgrades);
    assert.throws(() => validateContent(invalid), error);
  }
  const invalidLevel = copyContent(original);
  invalidLevel.config.ship.engineLevel = 4;
  assert.throws(() => validateContent(invalidLevel), /engineLevel no existe/);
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
  assert.ok(existsSync(new URL(`../public${content.config.ship.image}`, import.meta.url)));
  for (const field of ['npcs', 'items', 'artifacts', 'puzzles']) {
    for (const entry of content[field]) {
      if (entry.image) assert.ok(existsSync(new URL(`../public${entry.image}`, import.meta.url)), `${field}:${entry.id}`);
    }
  }
});
