import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateEffectList } from './effects.js';
import { validateCondition } from './conditions.js';

const dataDirectory = fileURLToPath(new URL('../../data/', import.meta.url));

const contentFiles = [
  'characters',
  'classes',
  'missions',
  'planets',
  'rooms',
  'items',
  'creatures',
  'npcs',
  'events',
  'puzzles',
  'artifacts',
  'clues',
  'config',
  'adastra_systems',
  'adastra_bodies',
  'adastra_locations'
];

const skills = new Set(['agilidad', 'ingenio', 'labia', 'treasure']);
const roomTypes = new Set(['puzzle', 'creature', 'friendly', 'treasure', 'hazard', 'rest']);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertFields(value, fields, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label} debe ser un objeto.`);
  for (const field of fields) {
    assert(Object.hasOwn(value, field), `${label} no contiene el campo "${field}".`);
  }
}

function assertString(value, label) {
  assert(typeof value === 'string', `${label} debe ser texto.`);
}

function assertInteger(value, label) {
  assert(Number.isInteger(value), `${label} debe ser un entero.`);
}

function assertPositiveInteger(value, label) {
  assertInteger(value, label);
  assert(value > 0, `${label} debe ser positivo.`);
}

function assertUniqueIds(entries, label, validateId = assertString) {
  const ids = new Set();
  for (const [index, entry] of entries.entries()) {
    assertFields(entry, ['id'], `${label}[${index}]`);
    validateId(entry.id, `${label}[${index}].id`);
    assert(!ids.has(entry.id), `${label} contiene el id duplicado "${entry.id}".`);
    ids.add(entry.id);
  }
  return ids;
}

function assertStringArray(value, label) {
  assert(Array.isArray(value), `${label} debe ser una lista.`);
  for (const [index, item] of value.entries()) assertString(item, `${label}[${index}]`);
}

export function validateContent(content) {
  const collectionFields = [
    'characters', 'classes', 'missions', 'planets', 'rooms', 'items',
    'creatures', 'npcs', 'events', 'puzzles', 'artifacts', 'clues'
  ];
  assertFields(content, [...collectionFields, 'config', 'adastra_systems', 'adastra_bodies', 'adastra_locations'], 'content');
  for (const field of collectionFields) {
    assert(Array.isArray(content[field]), `${field}.json debe contener una lista.`);
  }
  for (const field of ['adastra_systems', 'adastra_bodies', 'adastra_locations']) {
    assert(Array.isArray(content[field]), `${field}.json debe contener una lista.`);
  }

  const idsByCollection = {};
  for (const field of collectionFields) {
    const validateId = field === 'characters' ? assertPositiveInteger : assertString;
    idsByCollection[field] = assertUniqueIds(content[field], `${field}.json`, validateId);
  }

  const { config } = content;
  assertFields(config, ['lengths', 'ship', 'player', 'encounters', 'skillBonus', 'dice'], 'config.json');
  assertFields(config.lengths, ['corta', 'normal', 'larga'], 'config.json.lengths');
  for (const [lengthId, length] of Object.entries(config.lengths)) {
    assertFields(length, ['rooms'], `config.json.lengths.${lengthId}`);
    assert(Number.isInteger(length.rooms) && length.rooms > 0, `config.json.lengths.${lengthId}.rooms debe ser un entero positivo.`);
  }
  assertFields(config.ship, ['hull', 'fuel', 'maxFuel', 'cargoSlots'], 'config.json.ship');
  for (const [key, value] of Object.entries(config.ship)) {
    assert(Number.isInteger(value) && value >= 0, `config.json.ship.${key} debe ser un entero no negativo.`);
  }
  assertFields(config.player, ['health', 'maxHealth'], 'config.json.player');
  assert(Number.isInteger(config.player.health) && config.player.health >= 0, 'config.json.player.health debe ser un entero no negativo.');
  assert(Number.isInteger(config.player.maxHealth) && config.player.maxHealth > 0, 'config.json.player.maxHealth debe ser un entero positivo.');
  assert(config.player.maxHealth <= 100, 'config.json.player.maxHealth no puede superar 100.');
  assert(config.player.health <= config.player.maxHealth, 'config.json.player.health no puede superar maxHealth.');
  assert(config.ship.fuel <= config.ship.maxFuel, 'config.json.ship.fuel no puede superar maxFuel.');
  assertFields(config.encounters, [
    'diceSides', 'defenseTarget', 'defenseSkills', 'bonusModifier', 'successEffects', 'failureEffects'
  ], 'config.json.encounters');
  assertPositiveInteger(config.encounters.diceSides, 'config.json.encounters.diceSides');
  assertPositiveInteger(config.encounters.defenseTarget, 'config.json.encounters.defenseTarget');
  assert(Array.isArray(config.encounters.defenseSkills), 'config.json.encounters.defenseSkills debe ser una lista.');
  config.encounters.defenseSkills.forEach((skill, index) => {
    assert(skills.has(skill), `config.json.encounters.defenseSkills[${index}] no es válida.`);
  });
  assert(Number.isInteger(config.encounters.bonusModifier), 'config.json.encounters.bonusModifier debe ser un entero.');
  validateEffectList(config.encounters.successEffects, 'config.json.encounters.successEffects');
  validateEffectList(config.encounters.failureEffects, 'config.json.encounters.failureEffects');
  assertFields(config.keyEvents, ['firstClueMaxSystemDistance', 'chainHint'], 'config.json.keyEvents');
  assert(
    Number.isInteger(config.keyEvents.firstClueMaxSystemDistance) && config.keyEvents.firstClueMaxSystemDistance >= 0,
    'config.json.keyEvents.firstClueMaxSystemDistance debe ser un entero no negativo.'
  );
  assertString(config.keyEvents.chainHint, 'config.json.keyEvents.chainHint');
  assertFields(config.timeUnits, ['start', 'perTurn', 'max', 'minActionCost', 'costs'], 'config.json.timeUnits');
  for (const key of ['start', 'perTurn', 'max', 'minActionCost']) {
    assert(Number.isInteger(config.timeUnits[key]) && config.timeUnits[key] >= 0, `config.json.timeUnits.${key} debe ser un entero no negativo.`);
  }
  assert(config.timeUnits.start <= config.timeUnits.max, 'config.json.timeUnits.start no puede superar max.');
  assertFields(config.timeUnits.costs, ['starTravel', 'planetTravel', 'locationTravel', 'explore'], 'config.json.timeUnits.costs');
  for (const [key, value] of Object.entries(config.timeUnits.costs)) {
    assert(Number.isInteger(value) && value >= 0, `config.json.timeUnits.costs.${key} debe ser un entero no negativo.`);
  }
  assert(Number.isInteger(config.skillBonus), 'config.json.skillBonus debe ser un entero.');
  assertString(config.dice, 'config.json.dice');

  const systemIds = new Set();
  for (const [index, system] of content.adastra_systems.entries()) {
    const label = `adastra_systems.json[${index}]`;
    assertFields(system, ['id', 'x', 'y', 'z', 'star_radius'], label);
    assert(Number.isInteger(system.id), `${label}.id debe ser un entero.`);
    assert(!systemIds.has(system.id), `adastra_systems.json contiene el id duplicado "${system.id}".`);
    systemIds.add(system.id);
    for (const coordinate of ['x', 'y', 'z']) {
      assert(Number.isFinite(system[coordinate]), `${label}.${coordinate} debe ser numérico.`);
    }
    assert(Number.isFinite(system.star_radius) && system.star_radius > 0, `${label}.star_radius debe ser positivo.`);
    if (system.name !== undefined) assertString(system.name, `${label}.name`);
  }

  const bodyIds = new Set();
  for (const [index, body] of content.adastra_bodies.entries()) {
    const label = `adastra_bodies.json[${index}]`;
    assertFields(body, ['id', 'system', 'x', 'y', 'z', 'radius', 'name'], label);
    assert(Number.isInteger(body.id), `${label}.id debe ser un entero.`);
    assert(!bodyIds.has(body.id), `adastra_bodies.json contiene el id duplicado "${body.id}".`);
    bodyIds.add(body.id);
    assert(systemIds.has(body.system), `${label} hace referencia al sistema desconocido "${body.system}".`);
    for (const coordinate of ['x', 'y', 'z']) {
      assert(Number.isFinite(body[coordinate]), `${label}.${coordinate} debe ser numérico.`);
    }
    assert(Number.isFinite(body.radius) && body.radius > 0, `${label}.radius debe ser positivo.`);
    assertString(body.name, `${label}.name`);
    if (body.type !== undefined) assertString(body.type, `${label}.type`);
  }

  const locationIds = new Set();
  const locationsByBody = new Map();
  for (const [index, location] of content.adastra_locations.entries()) {
    const label = `adastra_locations.json[${index}]`;
    assertFields(location, ['id', 'body', 'x', 'y', 'z', 'type', 'name'], label);
    assert(Number.isInteger(location.id), `${label}.id debe ser un entero.`);
    assert(!locationIds.has(location.id), `adastra_locations.json contiene el id duplicado "${location.id}".`);
    locationIds.add(location.id);
    assert(bodyIds.has(location.body), `${label} hace referencia al cuerpo desconocido "${location.body}".`);
    for (const coordinate of ['x', 'y', 'z']) {
      assert(Number.isFinite(location[coordinate]), `${label}.${coordinate} debe ser numérico.`);
    }
    assertString(location.type, `${label}.type`);
    assertString(location.name, `${label}.name`);
    assert(Math.hypot(location.x, location.y, location.z) > 0, `${label} debe tener coordenadas no nulas.`);
    locationsByBody.set(location.body, (locationsByBody.get(location.body) || 0) + 1);
  }
  for (const bodyId of bodyIds) {
    assert((locationsByBody.get(bodyId) || 0) > 0, `adastra_bodies.json contiene el cuerpo "${bodyId}" sin ubicaciones.`);
  }

  const classById = new Map(content.classes.map(entry => [entry.id, entry]));
  for (const [index, entry] of content.classes.entries()) {
    assertFields(entry, ['name', 'bonusSkill', 'tool', 'ability', 'isAdultClass'], `classes.json[${index}]`);
    assertString(entry.name, `classes.json[${index}].name`);
    assert(entry.bonusSkill === null || skills.has(entry.bonusSkill), `classes.json[${index}].bonusSkill no es válido.`);
    assertString(entry.tool, `classes.json[${index}].tool`);
    assertFields(entry.ability, ['id', 'name', 'description'], `classes.json[${index}].ability`);
    assert(typeof entry.isAdultClass === 'boolean', `classes.json[${index}].isAdultClass debe ser booleano.`);
  }

  for (const [index, character] of content.characters.entries()) {
    const label = `characters.json[${index}]`;
    assertFields(character, ['name', 'image', 'class', 'gender', 'color', 'bonusSkill', 'tool', 'ability', 'trait', 'bio', 'catchphrase', 'bipLine'], label);
    assertString(character.name, `${label}.name`);
    assertString(character.image, `${label}.image`);
    assert(character.image.startsWith('/img/character/'), `${label}.image debe apuntar a /img/character/.`);
    assert(classById.has(character.class), `${label} hace referencia a la clase desconocida "${character.class}".`);
    assert(character.bonusSkill === null || skills.has(character.bonusSkill), `${label}.bonusSkill no es válido.`);
    assertString(character.gender, `${label}.gender`);
    for (const field of ['color', 'tool', 'trait', 'bio', 'catchphrase', 'bipLine']) assertString(character[field], `${label}.${field}`);
    assertFields(character.ability, ['id', 'name', 'description'], `${label}.ability`);
  }

  const biomeIds = idsByCollection.planets;
  for (const [index, biome] of content.planets.entries()) {
    const label = `planets.json[${index}]`;
    assertFields(biome, ['name', 'emoji', 'description', 'roomTypes', 'creatures', 'npcs', 'palette'], label);
    for (const field of ['name', 'emoji', 'description']) assertString(biome[field], `${label}.${field}`);
    assertStringArray(biome.roomTypes, `${label}.roomTypes`);
    for (const type of biome.roomTypes) assert(roomTypes.has(type), `${label} contiene un tipo de sala desconocido "${type}".`);
    for (const creatureId of biome.creatures) assert(idsByCollection.creatures.has(creatureId), `${label} hace referencia a la criatura desconocida "${creatureId}".`);
    for (const npcId of biome.npcs) assert(idsByCollection.npcs.has(npcId), `${label} hace referencia al personaje desconocido "${npcId}".`);
    assert(Array.isArray(biome.palette) && biome.palette.length === 3, `${label}.palette debe contener tres colores.`);
    for (const color of biome.palette) assert(typeof color === 'string' && /^#[\da-f]{6}$/i.test(color), `${label}.palette contiene un color hexadecimal no válido.`);
  }

  for (const [index, room] of content.rooms.entries()) {
    const label = `rooms.json[${index}]`;
    assertFields(room, ['type', 'title', 'description', 'biomes', 'options'], label);
    assert(roomTypes.has(room.type), `${label}.type no es válido.`);
    for (const field of ['title', 'description']) assertString(room[field], `${label}.${field}`);
    assertStringArray(room.biomes, `${label}.biomes`);
    for (const biomeId of room.biomes) assert(biomeIds.has(biomeId), `${label} hace referencia al bioma desconocido "${biomeId}".`);
    assert(Array.isArray(room.options), `${label}.options debe ser una lista.`);
  }

  for (const [index, item] of content.items.entries()) {
    const label = `items.json[${index}]`;
    assertFields(item, ['name', 'emoji', 'description', 'type', 'effects', 'tags', 'uses', 'consumable'], label);
    for (const field of ['name', 'emoji', 'description', 'type']) assertString(item[field], `${label}.${field}`);
    if (Array.isArray(item.effects)) validateEffectList(item.effects, `${label}.effects`);
    else assertFields(item.effects, [], `${label}.effects`);
    assert(Array.isArray(item.tags), `${label}.tags debe ser una lista.`);
    item.tags.forEach(tag => assertString(tag, `${label}.tags`));
    assert(item.uses === null || (Number.isInteger(item.uses) && item.uses >= 0), `${label}.uses debe ser null o un entero no negativo.`);
    assert(typeof item.consumable === 'boolean', `${label}.consumable debe ser booleano.`);
  }

  for (const field of ['creatures', 'npcs']) {
    for (const [index, entry] of content[field].entries()) {
      const label = `${field}.json[${index}]`;
      assertFields(entry, ['name', 'emoji', 'description', 'dialogue'], label);
      for (const key of ['name', 'emoji', 'description']) assertString(entry[key], `${label}.${key}`);
      assert(Array.isArray(entry.dialogue), `${label}.dialogue debe ser una lista.`);
      assert(entry.dialogue.every(line => typeof line === 'string'), `${label}.dialogue debe contener textos.`);
      if (field === 'npcs' && entry.kind !== undefined) {
        assert(['friend', 'foe'].includes(entry.kind), `${label}.kind debe ser "friend" o "foe".`);
        if (entry.kind === 'foe') assertString(entry.defenseText, `${label}.defenseText`);
      }
    }
  }

  for (const [index, mission] of content.missions.entries()) {
    const label = `missions.json[${index}]`;
    assertFields(mission, ['name', 'emoji', 'objectiveText', 'briefing', 'progressLabel', 'finale'], label);
    for (const key of ['name', 'emoji', 'objectiveText', 'briefing', 'progressLabel', 'finale']) assertString(mission[key], `${label}.${key}`);
  }
  for (const [index, artifact] of content.artifacts.entries()) {
    const label = `artifacts.json[${index}]`;
    assertFields(artifact, ['name', 'emoji', 'description', 'score'], label);
    for (const field of ['name', 'emoji', 'description']) assertString(artifact[field], `${label}.${field}`);
    assert(Number.isInteger(artifact.score) && artifact.score >= 0, `${label}.score debe ser un entero no negativo.`);
  }
  assert(content.artifacts.length === 5, 'artifacts.json debe contener exactamente cinco piezas.');
  for (const [index, clue] of content.clues.entries()) {
    const label = `clues.json[${index}]`;
    assertFields(clue, ['order', 'npcId', 'artifactId', 'dialogue', 'text', 'riddleId'], label);
    assertPositiveInteger(clue.order, `${label}.order`);
    assert(idsByCollection.npcs.has(clue.npcId), `${label} hace referencia al NPC desconocido "${clue.npcId}".`);
    assert(content.npcs.find(entry => entry.id === clue.npcId)?.kind === 'friend', `${label}.npcId debe ser un personaje amistoso.`);
    assert(idsByCollection.artifacts.has(clue.artifactId), `${label} hace referencia a la pieza desconocida "${clue.artifactId}".`);
    for (const field of ['dialogue', 'text']) assertString(clue[field], `${label}.${field}`);
    if (clue.riddleId !== null) assert(idsByCollection.puzzles.has(clue.riddleId), `${label} hace referencia al acertijo desconocido "${clue.riddleId}".`);
  }
  assert(content.clues.length === content.artifacts.length, 'clues.json debe tener una pista por cada pieza de artifacts.json.');
  assert(
    new Set(content.clues.map(clue => clue.artifactId)).size === content.clues.length
      && new Set(content.clues.map(clue => clue.order)).size === content.clues.length,
    'clues.json: cada pista debe tener una pieza y un orden únicos.'
  );
  for (const [index, puzzle] of content.puzzles.entries()) {
    const label = `puzzles.json[${index}]`;
    assertFields(puzzle, ['type', 'difficulty', 'data'], label);
    assertString(puzzle.type, `${label}.type`);
    assertFields(puzzle, ['data'], label);
    if (puzzle.type === 'riddle') {
      assertFields(puzzle.data, ['question', 'choices', 'answer', 'hint'], `${label}.data`);
      for (const field of ['question', 'answer', 'hint']) assertString(puzzle.data[field], `${label}.data.${field}`);
      assert(Array.isArray(puzzle.data.choices) && puzzle.data.choices.length >= 2, `${label}.data.choices debe contener al menos dos opciones.`);
      assert(puzzle.data.choices.every(choice => typeof choice === 'string'), `${label}.data.choices debe contener texto.`);
      assert(puzzle.data.choices.includes(puzzle.data.answer), `${label}.data.answer debe coincidir con una opción.`);
    }
  }
  for (const [index, event] of content.events.entries()) {
    const label = `events.json[${index}]`;
    assertFields(event, ['name', 'emoji', 'type', 'weight'], label);
    for (const key of ['name', 'emoji']) assertString(event[key], `${label}.${key}`);
    assert(['event', 'npc'].includes(event.type), `${label}.type debe ser "event" o "npc".`);
    assert(Number.isInteger(event.weight) && event.weight > 0, `${label}.weight debe ser un entero positivo.`);
    if (event.type === 'event') {
      assertFields(event, ['description', 'effects'], label);
      assertString(event.description, `${label}.description`);
      validateEffectList(event.effects, `${label}.effects`);
    } else {
      assert(idsByCollection.npcs.has(event.npcId), `${label} hace referencia al NPC desconocido "${event.npcId}".`);
    }
  }
  assert(content.events.length > 0, 'events.json debe contener al menos un encuentro.');

  for (const item of content.items) {
    if (item.effects && Array.isArray(item.effects)) validateEffectList(item.effects, `items.json:${item.id}.effects`);
  }

  function validateVocabulary(value, label) {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => validateVocabulary(entry, `${label}[${index}]`));
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (['effects', 'onSolved', 'onAssist'].includes(key) && Array.isArray(child)) {
        validateEffectList(child, `${label}.${key}`);
      }
      if (['visibleIf', 'enabledIf', 'requires', 'condition'].includes(key)) {
        validateCondition(child, `${label}.${key}`);
      }
      validateVocabulary(child, `${label}.${key}`);
    }
  }
  validateVocabulary(content, 'content');
  return content;
}

export function loadContent(directory = dataDirectory) {
  const content = {};
  for (const name of contentFiles) {
    const filePath = path.join(directory, `${name}.json`);
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (error) {
      throw new Error(`No se pudo cargar ${path.basename(directory)}\\${name}.json: ${error.message}`, { cause: error });
    }
    content[name] = parsed;
  }
  validateContent(content);
  return deepFreeze(content);
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
