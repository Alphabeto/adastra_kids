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
  'config',
  'galaxy-names',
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

function assertUniqueIds(entries, label) {
  const ids = new Set();
  for (const [index, entry] of entries.entries()) {
    assertFields(entry, ['id'], `${label}[${index}]`);
    assertString(entry.id, `${label}[${index}].id`);
    assert(entry.id.trim().length > 0, `${label}[${index}].id no puede estar vacío.`);
    assert(!ids.has(entry.id), `${label} contiene el id duplicado "${entry.id}".`);
    ids.add(entry.id);
  }
  return ids;
}

function assertStringArray(value, label) {
  assert(Array.isArray(value), `${label} debe ser una lista.`);
  for (const [index, item] of value.entries()) assertString(item, `${label}[${index}]`);
}

function validateNames(names, biomeIds) {
  assertFields(names, ['starNames', 'planetNames', 'moonNames'], 'galaxy-names.json');
  for (const field of ['starNames', 'planetNames', 'moonNames']) {
    assert(Array.isArray(names[field]) && names[field].length > 0, `galaxy-names.json: "${field}" debe ser una lista no vacía.`);
  }

  const simpleNames = (entries, label) => {
    const seen = new Set();
    entries.forEach((value, index) => {
      assertString(value, `galaxy-names.json: ${label}[${index}]`);
      const normalized = value.trim().toLocaleLowerCase('es');
      assert(normalized.length > 0, `galaxy-names.json: ${label}[${index}] no puede estar vacío.`);
      assert(!seen.has(normalized), `galaxy-names.json: nombre duplicado "${value}" en ${label}.`);
      seen.add(normalized);
    });
  };
  simpleNames(names.starNames, 'starNames');
  simpleNames(names.moonNames, 'moonNames');

  const planetNamesSeen = new Set();
  names.planetNames.forEach((entry, index) => {
    const label = `galaxy-names.json: planetNames[${index}]`;
    const name = typeof entry === 'string' ? entry : entry?.name;
    assertString(name, `${label}.name`);
    const normalized = name.trim().toLocaleLowerCase('es');
    assert(normalized.length > 0, `${label}.name no puede estar vacío.`);
    assert(!planetNamesSeen.has(normalized), `galaxy-names.json: nombre de planeta duplicado "${name}".`);
    planetNamesSeen.add(normalized);
    if (typeof entry !== 'string') {
      assertFields(entry, ['name'], label);
      if (entry.biome !== undefined) assert(biomeIds.has(entry.biome), `${label} hace referencia al bioma desconocido "${entry.biome}".`);
      if (entry.emoji !== undefined) assertString(entry.emoji, `${label}.emoji`);
    }
  });

}

export function validateContent(content) {
  const collectionFields = [
    'characters', 'classes', 'missions', 'planets', 'rooms', 'items',
    'creatures', 'npcs', 'events', 'puzzles'
  ];
  assertFields(content, [...collectionFields, 'config', 'galaxyNames', 'adastra_systems', 'adastra_bodies', 'adastra_locations'], 'content');
  for (const field of collectionFields) {
    assert(Array.isArray(content[field]), `${field}.json debe contener una lista.`);
  }
  for (const field of ['adastra_systems', 'adastra_bodies', 'adastra_locations']) {
    assert(Array.isArray(content[field]), `${field}.json debe contener una lista.`);
  }

  const idsByCollection = {};
  for (const field of collectionFields) idsByCollection[field] = assertUniqueIds(content[field], `${field}.json`);

  const { config } = content;
  assertFields(config, ['lengths', 'ship', 'skillBonus', 'dice'], 'config.json');
  assertFields(config.lengths, ['corta', 'normal', 'larga'], 'config.json.lengths');
  for (const [lengthId, length] of Object.entries(config.lengths)) {
    assertFields(length, ['rooms'], `config.json.lengths.${lengthId}`);
    assert(Number.isInteger(length.rooms) && length.rooms > 0, `config.json.lengths.${lengthId}.rooms debe ser un entero positivo.`);
  }
  assertFields(config.ship, ['hull', 'fuel', 'cargoSlots'], 'config.json.ship');
  for (const [key, value] of Object.entries(config.ship)) {
    assert(Number.isInteger(value) && value >= 0, `config.json.ship.${key} debe ser un entero no negativo.`);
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
    }
  }

  for (const [index, mission] of content.missions.entries()) {
    const label = `missions.json[${index}]`;
    assertFields(mission, ['name', 'emoji', 'objectiveText', 'briefing', 'progressLabel', 'finale'], label);
    for (const key of ['name', 'emoji', 'objectiveText', 'briefing', 'progressLabel', 'finale']) assertString(mission[key], `${label}.${key}`);
  }
  for (const [index, event] of content.events.entries()) {
    const label = `events.json[${index}]`;
    assertFields(event, ['name', 'emoji', 'description', 'effect'], label);
    for (const key of ['name', 'emoji', 'description']) assertString(event[key], `${label}.${key}`);
    assertFields(event.effect, [], `${label}.effect`);
  }

  validateNames(content.galaxyNames, biomeIds);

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
    content[name === 'galaxy-names' ? 'galaxyNames' : name] = parsed;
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
