import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateEffectList } from './effects.js';
import { validateCondition } from './conditions.js';
import { UPGRADE_TRACKS } from './upgrades.js';
import { generateSiteMap } from './site-map.js';

const dataDirectory = fileURLToPath(new URL('../../data/', import.meta.url));

const contentFiles = [
  'characters',
  'classes',
  'missions',
  'rooms',
  'items',
  'npcs',
  'events',
  'travelEvents',
  'puzzles',
  'artifacts',
  'clues',
  'upgrades',
  'config',
  'places',
  'adastra_systems',
  'adastra_bodies',
  'adastra_locations'
];

const skills = new Set(['agilidad', 'ingenio', 'labia', 'treasure']);
const roomTypes = new Set(['puzzle', 'creature', 'friendly', 'treasure', 'hazard', 'rest']);
const placeTypes = new Set(['service', 'informant', 'encounter', 'puzzle', 'key', 'board', 'hospital']);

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

function validatePayoff(payoff, label, idsByCollection) {
  assertFields(payoff, ['type'], label);
  assert(['cluePrecision', 'referral', 'credits', 'score', 'item'].includes(payoff.type), `${label}.type no es válido.`);
  if (['credits', 'score'].includes(payoff.type)) {
    assert(Number.isSafeInteger(payoff.amount) && payoff.amount > 0, `${label}.amount debe ser positivo.`);
  }
  if (payoff.type === 'item') assert(idsByCollection.items.has(payoff.itemId), `${label}.itemId no es válido.`);
}

function validateSideQuests(content) {
  const sideQuests = content.sideQuests;
  assertFields(sideQuests, ['version', 'items', 'quests'], 'side_quests.json');
  assert(Number.isInteger(sideQuests.version) && sideQuests.version > 0, 'side_quests.json.version debe ser positivo.');
  assert(Array.isArray(sideQuests.items), 'side_quests.json.items debe ser una lista.');
  assert(Array.isArray(sideQuests.quests), 'side_quests.json.quests debe ser una lista.');

  const itemIds = assertUniqueIds(sideQuests.items, 'side_quests.json.items');
  for (const [index, item] of sideQuests.items.entries()) {
    const label = `side_quests.json.items[${index}]`;
    assertFields(item, ['id', 'name'], label);
    assertString(item.name, `${label}.name`);
  }

  const questIds = assertUniqueIds(sideQuests.quests, 'side_quests.json.quests');
  const knownLocationTypes = new Set(content.adastra_locations.map(location => location.type));
  const defenseSkills = new Set(content.config.encounters.defenseSkills);
  const tierRanges = content.config.sideQuests.tiers;
  const interactionTypes = new Set(['dialogue', 'puzzle', 'choice', 'defense']);
  const effectTypes = new Set(['giveQuestItem', 'takeQuestItem', 'credits', 'health']);

  for (const [questIndex, quest] of sideQuests.quests.entries()) {
    const questLabel = `side_quests.json.quests[${questIndex}]`;
    assertFields(quest, [
      'id', 'title', 'tier', 'narration', 'giver', 'targets',
      'grants', 'maxTurns', 'reward', 'penalty', 'steps'
    ], questLabel);
    assertString(quest.title, `${questLabel}.title`);
    assert(Object.hasOwn(tierRanges, quest.tier), `${questLabel}.tier no es válido.`);
    const range = tierRanges[quest.tier];
    assert(Array.isArray(range) && range.length === 2
      && range.every(Number.isSafeInteger)
      && range[0] <= range[1], `${questLabel}.tier no tiene un rango válido.`);
    assertFields(quest.narration, ['offer', 'success', 'failure'], `${questLabel}.narration`);
    for (const field of ['offer', 'success', 'failure']) {
      assertString(quest.narration[field], `${questLabel}.narration.${field}`);
    }
    assertFields(quest.giver, ['locationTypes'], `${questLabel}.giver`);
    assert(Array.isArray(quest.giver.locationTypes) && quest.giver.locationTypes.length > 0
      && quest.giver.locationTypes.every(type => knownLocationTypes.has(type)),
    `${questLabel}.giver.locationTypes contiene un tipo desconocido.`);
    assert(Array.isArray(quest.grants), `${questLabel}.grants debe ser una lista.`);
    assert(quest.grants.every(itemId => itemIds.has(itemId)), `${questLabel}.grants contiene un objeto desconocido.`);
    assertPositiveInteger(quest.maxTurns, `${questLabel}.maxTurns`);

    assertFields(quest.reward, ['score', 'credits'], `${questLabel}.reward`);
    assert(Number.isSafeInteger(quest.reward.score) && quest.reward.score >= range[0] && quest.reward.score <= range[1],
      `${questLabel}.reward.score debe estar dentro del rango tier ${quest.tier}.`);
    assert(Number.isSafeInteger(quest.reward.credits) && quest.reward.credits >= 0,
      `${questLabel}.reward.credits debe ser un entero no negativo.`);

    assertFields(quest.penalty, ['score', 'credits', 'health'], `${questLabel}.penalty`);
    for (const field of ['score', 'credits', 'health']) {
      assert(Number.isSafeInteger(quest.penalty[field]) && quest.penalty[field] >= 0,
        `${questLabel}.penalty.${field} debe ser un entero no negativo.`);
    }

    assert(quest.targets && typeof quest.targets === 'object' && !Array.isArray(quest.targets),
      `${questLabel}.targets debe ser un objeto.`);
    for (const [targetId, target] of Object.entries(quest.targets)) {
      const targetLabel = `${questLabel}.targets.${targetId}`;
      assertFields(target, ['locationTypes', 'system'], targetLabel);
      assert(Array.isArray(target.locationTypes) && target.locationTypes.length > 0
        && target.locationTypes.every(type => knownLocationTypes.has(type)),
      `${targetLabel}.locationTypes contiene un tipo desconocido.`);
      assert(['same', 'different', 'any'].includes(target.system),
        `${targetLabel}.system no es válido.`);
    }

    assert(Array.isArray(quest.steps) && quest.steps.length > 0, `${questLabel}.steps debe ser una lista no vacía.`);
    const stepIds = new Set();
    for (const [stepIndex, step] of quest.steps.entries()) {
      const stepLabel = `${questLabel}.steps[${stepIndex}]`;
      assertFields(step, ['id', 'hint', 'at', 'interaction', 'requires', 'onSuccess', 'onFailure'], stepLabel);
      assertString(step.id, `${stepLabel}.id`);
      assert(!stepIds.has(step.id), `${stepLabel}.id está duplicado en la misión.`);
      stepIds.add(step.id);
      assertString(step.hint, `${stepLabel}.hint`);
      assert(step.at === 'giver' || Object.hasOwn(quest.targets, step.at),
        `${stepLabel}.at debe ser "giver" o un objetivo declarado.`);
      assertFields(step.requires, ['items', 'credits'], `${stepLabel}.requires`);
      assert(Array.isArray(step.requires.items)
        && step.requires.items.every(itemId => itemIds.has(itemId)),
      `${stepLabel}.requires.items contiene un objeto desconocido.`);
      assert(Number.isSafeInteger(step.requires.credits) && step.requires.credits >= 0,
        `${stepLabel}.requires.credits debe ser no negativo.`);

      const interaction = step.interaction;
      assertFields(interaction, ['type', 'speaker'], `${stepLabel}.interaction`);
      assert(interactionTypes.has(interaction.type),
        `${stepLabel}.interaction.type no es válido.`);
      assertString(interaction.speaker, `${stepLabel}.interaction.speaker`);
      if (Object.hasOwn(interaction, 'text')) {
        assertString(interaction.text, `${stepLabel}.interaction.text`);
      } else {
        assert(interaction.type === 'puzzle', `${stepLabel}.interaction debe contener texto.`);
      }

      if (interaction.type === 'puzzle') {
        assertFields(interaction, ['difficulty'], `${stepLabel}.interaction`);
        for (const level of ['kid', 'adult']) {
          assertFields(interaction.difficulty, [level], `${stepLabel}.interaction.difficulty`);
          const puzzle = interaction.difficulty[level];
          assertFields(puzzle, ['question', 'choices', 'answer', 'hint'], `${stepLabel}.interaction.difficulty.${level}`);
          assertString(puzzle.question, `${stepLabel}.interaction.difficulty.${level}.question`);
          assert(Array.isArray(puzzle.choices) && puzzle.choices.length >= 2
            && puzzle.choices.every(choice => typeof choice === 'string'),
          `${stepLabel}.interaction.difficulty.${level}.choices debe contener texto.`);
          assert(puzzle.choices.includes(puzzle.answer),
            `${stepLabel}.interaction.difficulty.${level}.answer debe ser una opción.`);
          assertString(puzzle.hint, `${stepLabel}.interaction.difficulty.${level}.hint`);
        }
      } else if (interaction.type === 'choice') {
        assert(Array.isArray(interaction.options) && interaction.options.length >= 2,
          `${stepLabel}.interaction.options debe contener al menos dos opciones.`);
        let correctCount = 0;
        const optionIds = new Set();
        for (const [optionIndex, option] of interaction.options.entries()) {
          const optionLabel = `${stepLabel}.interaction.options[${optionIndex}]`;
          assertFields(option, ['id', 'label', 'correct'], optionLabel);
          assertString(option.id, `${optionLabel}.id`);
          assert(!optionIds.has(option.id), `${optionLabel}.id está duplicado.`);
          optionIds.add(option.id);
          assertString(option.label, `${optionLabel}.label`);
          assert(typeof option.correct === 'boolean', `${optionLabel}.correct debe ser booleano.`);
          if (option.correct) correctCount += 1;
        }
        assert(correctCount === 1,
          `${stepLabel}.interaction debe tener exactamente una opción correcta.`);
      } else if (interaction.type === 'defense') {
        assert(Array.isArray(interaction.options) && interaction.options.length > 0,
          `${stepLabel}.interaction.options debe ser una lista no vacía.`);
        for (const [optionIndex, option] of interaction.options.entries()) {
          const optionLabel = `${stepLabel}.interaction.options[${optionIndex}]`;
          assertFields(option, ['skill', 'label'], optionLabel);
          assert(defenseSkills.has(option.skill),
            `${optionLabel}.skill no es válida.`);
          assertString(option.label, `${optionLabel}.label`);
        }
      }

      for (const outcomeName of ['onSuccess', 'onFailure']) {
        const outcome = step[outcomeName];
        const outcomeLabel = `${stepLabel}.${outcomeName}`;
        assertFields(outcome, ['text', 'effects'], outcomeLabel);
        assertString(outcome.text, `${outcomeLabel}.text`);
        assert(Array.isArray(outcome.effects), `${outcomeLabel}.effects debe ser una lista.`);
        for (const [effectIndex, effect] of outcome.effects.entries()) {
          const effectLabel = `${outcomeLabel}.effects[${effectIndex}]`;
          const effectName = effect.type ?? effect.do;
          assert(effectTypes.has(effectName), `${effectLabel}.type no es válido.`);
          if (['giveQuestItem', 'takeQuestItem'].includes(effectName)) {
            const itemId = effect.item ?? effect.itemId;
            assert(typeof itemId === 'string', `${effectLabel}.item debe ser texto.`);
            assert(itemIds.has(itemId), `${effectLabel}.item no existe.`);
          } else {
            assertFields(effect, ['delta'], effectLabel);
            assert(Number.isFinite(effect.delta), `${effectLabel}.delta debe ser numérico.`);
          }
        }
      }
    }
  }
  return sideQuests;
}

export function validateContent(content) {
  const collectionFields = [
    'characters', 'classes', 'missions', 'rooms', 'items',
     'npcs', 'events', 'travelEvents', 'puzzles', 'artifacts', 'clues'
  ];
  assertFields(content, [...collectionFields, 'sideQuests', 'config', 'upgrades', 'places', 'adastra_systems', 'adastra_bodies', 'adastra_locations'], 'content');
  for (const field of collectionFields) {
    assert(Array.isArray(content[field]), `${field}.json debe contener una lista.`);
  }
  for (const field of ['adastra_systems', 'adastra_bodies', 'adastra_locations']) {
    assert(Array.isArray(content[field]), `${field}.json debe contener una lista.`);
  }

  assertFields(content.places, ['default'], 'places.json');
  for (const [locationType, catalogue] of Object.entries(content.places)) {
    const label = `places.json.${locationType}`;
    assertFields(catalogue, ['count', 'places'], label);
    assert(Array.isArray(catalogue.places), `${label}.places debe ser una lista.`);
    assert(Array.isArray(catalogue.count) && catalogue.count.length === 2
      && catalogue.count.every(Number.isSafeInteger)
      && catalogue.count[0] > 0 && catalogue.count[0] <= catalogue.count[1]
      && catalogue.count[1] <= catalogue.places.length,
    `${label}.count debe ser un rango válido dentro de los lugares disponibles.`);
    assertUniqueIds(catalogue.places, `${label}.places`);
    for (const [index, place] of catalogue.places.entries()) {
      const placeLabel = `${label}.places[${index}]`;
      assertFields(place, ['id', 'name', 'icon', 'types'], placeLabel);
      for (const field of ['id', 'name', 'icon']) {
        assertString(place[field], `${placeLabel}.${field}`);
        assert(place[field].trim().length > 0, `${placeLabel}.${field} no puede estar vacío.`);
      }
      if (place.hidden !== undefined) assert(typeof place.hidden === 'boolean', `${placeLabel}.hidden debe ser booleano.`);
      assert(/^\/img\/places\/[\w-]+\.svg$/.test(place.icon), `${placeLabel}.icon debe ser una ruta SVG en /img/places/.`);
      assert(Array.isArray(place.types) && place.types.length > 0
        && place.types.every(type => placeTypes.has(type)),
      `${placeLabel}.types debe contener tipos de lugar válidos.`);
      assert(new Set(place.types).size === place.types.length, `${placeLabel}.types contiene tipos duplicados.`);
    }
    assert(catalogue.places.filter(place => place.types.includes('key')).length >= 2,
      `${label}.places debe contener al menos dos lugares de tipo key.`);
  }
  for (const type of ['Orbit', 'city']) {
    const catalogue = Object.hasOwn(content.places, type) ? content.places[type] : content.places.default;
    assert(catalogue.places.some(place => !place.hidden && place.types.includes('service')),
      `places.json.${type} debe ofrecer un lugar de tipo service.`);
    assert(catalogue.places.some(place => !place.hidden && place.types.includes('hospital')),
      `places.json.${type} debe ofrecer un lugar de tipo hospital.`);
  }
  for (const type of Object.keys(content.places)) {
    for (const seed of type === 'Orbit' ? ['validación', 'validación 3'] : ['validación']) {
      generateSiteMap(seed, 0, type, content.places, {
        requiredRoles: ['encounter', 'informant', 'key', 'puzzle']
      });
    }
  }

  assertFields(content.upgrades, UPGRADE_TRACKS, 'upgrades.json');
  const allUpgradeIds = new Set();
  for (const track of UPGRADE_TRACKS) {
    const entries = content.upgrades[track];
    assert(Array.isArray(entries) && entries.length > 0, `upgrades.json.${track} debe ser una lista no vacía.`);
    assertUniqueIds(entries, `upgrades.json.${track}`);
    entries.forEach((upgrade, index) => {
      const label = `upgrades.json.${track}[${index}]`;
      assertFields(upgrade, ['id', 'level', 'name', 'description', 'cost', 'effects'], label);
      for (const field of ['id', 'name', 'description']) {
        assertString(upgrade[field], `${label}.${field}`);
        assert(upgrade[field].trim().length > 0, `${label}.${field} no puede estar vacío.`);
      }
      assert(!allUpgradeIds.has(upgrade.id), `upgrades.json contiene el id duplicado "${upgrade.id}".`);
      allUpgradeIds.add(upgrade.id);
      assert(upgrade.level === index + 1, `${label}.level debe seguir el orden desde 1.`);
      assertPositiveInteger(upgrade.cost, `${label}.cost`);
      const fields = {
        engine: ['timeMultiplier', 'fuelMultiplier'], hull: ['hullMaxIncrease'], tank: ['fuelMaxIncrease'],
        shields: ['damageReduction'], scanner: ['clueChanceBonus']
      }[track];
      assertFields(upgrade.effects, fields, `${label}.effects`);
      assert(Object.keys(upgrade.effects).every(field => fields.includes(field)), `${label}.effects contiene un efecto desconocido.`);
      for (const field of fields) {
        const value = upgrade.effects[field];
        if (['hullMaxIncrease', 'fuelMaxIncrease'].includes(field)) {
          assert(Number.isSafeInteger(value) && value > 0, `${label}.effects.${field} debe ser un entero positivo.`);
        } else if (['damageReduction', 'clueChanceBonus'].includes(field)) {
          const maximum = field === 'clueChanceBonus' ? 2 / 3 : 1;
          assert(Number.isFinite(value) && value > 0 && value <= maximum
            && (index === 0 || value > entries[index - 1].effects[field]),
          `${label}.effects.${field} debe aumentar y estar entre 0 y ${maximum}.`);
        } else {
          assert(Number.isFinite(value) && value > 0, `${label}.effects.${field} debe ser positivo.`);
        }
      }
    });
  }

  const idsByCollection = {};
  for (const field of collectionFields) {
    const validateId = field === 'characters' ? assertPositiveInteger : assertString;
    idsByCollection[field] = assertUniqueIds(content[field], `${field}.json`, validateId);
  }

  const { config } = content;
  assertFields(config, ['narration', 'ship', 'services', 'healthServices', 'player', 'scoring', 'travel', 'encounters', 'sideQuests', 'skillBonus', 'dice'], 'config.json');
  assert(['male', 'female', 'off'].includes(config.narration),
    'config.json.narration debe ser "male", "female" u "off".');
  const shipNumbers = ['hull', 'hullMax', 'fuel', 'fuelMax', 'engineLevel', 'credits', 'cargoSlots'];
  assertFields(config.ship, [...shipNumbers, 'image'], 'config.json.ship');
  for (const key of shipNumbers) {
    const value = config.ship[key];
    assert(Number.isInteger(value) && value >= 0, `config.json.ship.${key} debe ser un entero no negativo.`);
  }
  assertString(config.ship.image, 'config.json.ship.image');
  assert(config.ship.image.startsWith('/img/ship/'), 'config.json.ship.image debe apuntar a /img/ship/.');
  assertFields(config.player, ['health', 'maxHealth'], 'config.json.player');
  assert(Number.isInteger(config.player.health) && config.player.health >= 0, 'config.json.player.health debe ser un entero no negativo.');
  assert(Number.isInteger(config.player.maxHealth) && config.player.maxHealth > 0, 'config.json.player.maxHealth debe ser un entero positivo.');
  assert(config.player.maxHealth <= 100, 'config.json.player.maxHealth no puede superar 100.');
  assert(config.player.health <= config.player.maxHealth, 'config.json.player.health no puede superar maxHealth.');
  assert(Array.isArray(config.healthServices) && config.healthServices.length === 3,
    'config.json.healthServices debe contener tres tratamientos.');
  assertUniqueIds(config.healthServices, 'config.json.healthServices');
  for (const [index, service] of config.healthServices.entries()) {
    const label = `config.json.healthServices[${index}]`;
    assertFields(service, ['id', 'name', 'amount', 'credits', 'timeUnits'], label);
    assertString(service.id, `${label}.id`);
    assertString(service.name, `${label}.name`);
    assert(service.id.trim() && service.name.trim(), `${label} necesita un ID y un nombre.`);
    for (const field of ['amount', 'credits', 'timeUnits']) {
      assert(Number.isSafeInteger(service[field]) && service[field] > 0, `${label}.${field} debe ser un entero positivo.`);
    }
  }
  assert(config.ship.hullMax > 0, 'config.json.ship.hullMax debe ser positivo.');
  assert(config.ship.hull <= config.ship.hullMax, 'config.json.ship.hull no puede superar hullMax.');
  assert(config.ship.fuel <= config.ship.fuelMax, 'config.json.ship.fuel no puede superar fuelMax.');
  assert(config.ship.engineLevel <= content.upgrades.engine.length, 'config.json.ship.engineLevel no existe en upgrades.json.');
  const scoringFields = ['artifactCredits', 'firstPlanet', 'firstSystem', 'completePlanet', 'completeSystem', 'completePlaces',
    'riddlePerDifficulty', 'defense', 'safeTravel', 'friendlyNpc'];
  assertFields(config.scoring, scoringFields, 'config.json.scoring');
  for (const field of scoringFields) {
    assert(Number.isSafeInteger(config.scoring[field]) && config.scoring[field] >= 0,
      `config.json.scoring.${field} debe ser un entero no negativo.`);
  }
  assertFields(config.services, ['locationTypes', 'repair', 'refuel', 'emergencyRepair'], 'config.json.services');
  const serviceTypes = config.services.locationTypes;
  assert(Array.isArray(serviceTypes) && serviceTypes.length > 0, 'config.json.services.locationTypes debe ser una lista no vacía.');
  const knownLocationTypes = new Set(content.adastra_locations.map(location => location.type));
  assert(serviceTypes.every(type => typeof type === 'string' && knownLocationTypes.has(type)),
    'config.json.services.locationTypes contiene un tipo de ubicación desconocido.');
  assert(new Set(serviceTypes).size === serviceTypes.length, 'config.json.services.locationTypes contiene tipos duplicados.');
  for (const [service, priceField] of [['repair', 'creditsPerPoint'], ['refuel', 'creditsPerUnit'], ['emergencyRepair', null]]) {
    const label = `config.json.services.${service}`;
    const rule = config.services[service];
    assertFields(rule, ['amount', 'timeUnits', ...(priceField ? [priceField] : [])], label);
    for (const field of ['amount', 'timeUnits', ...(priceField ? [priceField] : [])]) {
      assert(Number.isSafeInteger(rule[field]) && rule[field] > 0, `${label}.${field} debe ser un entero positivo.`);
    }
    if (priceField) assert(Number.isSafeInteger(rule.amount * rule[priceField]), `${label} tiene un precio demasiado alto.`);
  }
  assertFields(config.travel, ['eventChance', 'minDistance', 'hullDamage', 'adrift'], 'config.json.travel');
  assert(Number.isFinite(config.travel.eventChance) && config.travel.eventChance >= 0 && config.travel.eventChance <= 1,
    'config.json.travel.eventChance debe estar entre 0 y 1.');
  assert(Number.isFinite(config.travel.minDistance) && config.travel.minDistance > 0,
    'config.json.travel.minDistance debe ser positivo.');
  assertFields(config.travel.hullDamage, ['min', 'max'], 'config.json.travel.hullDamage');
  const { min, max } = config.travel.hullDamage;
  assert(Number.isSafeInteger(min) && Number.isSafeInteger(max) && min > 0 && max >= min && max < Number.MAX_SAFE_INTEGER,
    'config.json.travel.hullDamage debe tener un rango de enteros positivos válido.');
  assertFields(config.travel.adrift, ['timeUnits', 'fuel', 'hull'], 'config.json.travel.adrift');
  for (const field of ['timeUnits', 'fuel']) {
    assert(Number.isInteger(config.travel.adrift[field]) && config.travel.adrift[field] >= 0,
      `config.json.travel.adrift.${field} debe ser un entero no negativo.`);
  }
  assert(Number.isInteger(config.travel.adrift.hull) && config.travel.adrift.hull > 0
    && config.travel.adrift.hull <= config.ship.hullMax, 'config.json.travel.adrift.hull debe estar entre 1 y hullMax.');
  assertFields(config.encounters, [
    'perLocationVisit', 'maxPerPlace', 'diceSides', 'defenseTarget', 'defenseSkills', 'bonusModifier', 'successEffects', 'failureEffects'
  ], 'config.json.encounters');
  for (const field of ['perLocationVisit', 'maxPerPlace']) {
    assert(Number.isSafeInteger(config.encounters[field]) && config.encounters[field] >= 0,
      `config.json.encounters.${field} debe ser un entero no negativo.`);
  }
  assertPositiveInteger(config.encounters.diceSides, 'config.json.encounters.diceSides');
  assertPositiveInteger(config.encounters.defenseTarget, 'config.json.encounters.defenseTarget');
  assert(Array.isArray(config.encounters.defenseSkills), 'config.json.encounters.defenseSkills debe ser una lista.');
  config.encounters.defenseSkills.forEach((skill, index) => {
    assert(skills.has(skill), `config.json.encounters.defenseSkills[${index}] no es válida.`);
  });
  assert(Number.isInteger(config.encounters.bonusModifier), 'config.json.encounters.bonusModifier debe ser un entero.');
  validateEffectList(config.encounters.successEffects, 'config.json.encounters.successEffects');
  validateEffectList(config.encounters.failureEffects, 'config.json.encounters.failureEffects');
  assertFields(config.puzzles, ['perLocationVisit', 'friendlyImage', 'hostileImage'], 'config.json.puzzles');
  assert(Number.isSafeInteger(config.puzzles.perLocationVisit) && config.puzzles.perLocationVisit >= 0,
    'config.json.puzzles.perLocationVisit debe ser un entero no negativo.');
  for (const field of ['friendlyImage', 'hostileImage']) {
    assert(typeof config.puzzles[field] === 'string'
      && /^\/img\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp|svg)$/i.test(config.puzzles[field]),
    `config.json.puzzles.${field} debe ser una ruta de imagen válida.`);
  }
  assertFields(config.keyEvents, ['firstClueMaxSystemDistance', 'chainHint'], 'config.json.keyEvents');
  assert(
    Number.isInteger(config.keyEvents.firstClueMaxSystemDistance) && config.keyEvents.firstClueMaxSystemDistance >= 0,
    'config.json.keyEvents.firstClueMaxSystemDistance debe ser un entero no negativo.'
  );
  assertString(config.keyEvents.chainHint, 'config.json.keyEvents.chainHint');
  assertFields(config.informants, ['cluePrice', 'paidClueChance', 'minClueLevel'], 'config.json.informants');
  assert(Number.isSafeInteger(config.informants.cluePrice) && config.informants.cluePrice >= 0,
    'config.json.informants.cluePrice debe ser un entero no negativo.');
  assert(Number.isFinite(config.informants.paidClueChance) && config.informants.paidClueChance >= 0
    && config.informants.paidClueChance <= 1, 'config.json.informants.paidClueChance debe estar entre 0 y 1.');
  assert(Number.isInteger(config.informants.minClueLevel) && config.informants.minClueLevel >= 0
    && config.informants.minClueLevel <= 3,
  'config.json.informants.minClueLevel debe ser un entero entre 0 y 3.');
  assertFields(config.scanner, ['occupantBadgeMinLevel', 'hiddenRevealMinLevel'], 'config.json.scanner');
  for (const field of ['occupantBadgeMinLevel', 'hiddenRevealMinLevel']) {
    assert(Number.isInteger(config.scanner[field]) && config.scanner[field] >= 1
      && config.scanner[field] <= content.upgrades.scanner.length,
    `config.json.scanner.${field} debe ser un nivel de escáner existente.`);
  }
  assertFields(config.sideQuests, ['enabled', 'count', 'maxActivePerPlayer', 'retryCooldownTurns', 'tiers'], 'config.json.sideQuests');
  assert(typeof config.sideQuests.enabled === 'boolean', 'config.json.sideQuests.enabled debe ser booleano.');
  for (const field of ['count', 'maxActivePerPlayer', 'retryCooldownTurns']) {
    assert(Number.isSafeInteger(config.sideQuests[field]) && config.sideQuests[field] >= 0,
      `config.json.sideQuests.${field} debe ser un entero no negativo.`);
  }
  assert(config.sideQuests.count > 0 && config.sideQuests.maxActivePerPlayer > 0,
    'config.json.sideQuests.count y maxActivePerPlayer deben ser positivos.');
  assertFields(config.sideQuests.tiers, ['easy', 'medium', 'hard'], 'config.json.sideQuests.tiers');
  for (const tier of ['easy', 'medium', 'hard']) {
    const range = config.sideQuests.tiers[tier];
    assert(Array.isArray(range) && range.length === 2
      && range.every(Number.isSafeInteger) && range[0] >= 0 && range[0] <= range[1],
    `config.json.sideQuests.tiers.${tier} debe ser un rango válido.`);
  }
  assertFields(config.timeUnits, ['start', 'perTurn', 'max', 'minActionCost', 'costs'], 'config.json.timeUnits');
  for (const key of ['start', 'perTurn', 'max', 'minActionCost']) {
    assert(Number.isInteger(config.timeUnits[key]) && config.timeUnits[key] >= 0, `config.json.timeUnits.${key} debe ser un entero no negativo.`);
  }
  assert(config.timeUnits.start <= config.timeUnits.max, 'config.json.timeUnits.start no puede superar max.');
  for (const service of ['repair', 'refuel', 'emergencyRepair']) {
    assert(config.services[service].timeUnits <= config.timeUnits.max,
      `config.json.services.${service}.timeUnits no puede superar el máximo de TU.`);
  }
  for (const service of config.healthServices) {
    assert(service.timeUnits <= config.timeUnits.max, 'config.json.healthServices.timeUnits no puede superar el máximo de TU.');
  }
  assertFields(config.timeUnits.costs, ['starTravel', 'planetTravel', 'locationTravel', 'placeTravel', 'explore'], 'config.json.timeUnits.costs');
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
    assertFields(entry, ['name', 'bonusSkill', 'tool', 'ability'], `classes.json[${index}]`);
    assertString(entry.name, `classes.json[${index}].name`);
    assert(entry.bonusSkill === null || skills.has(entry.bonusSkill), `classes.json[${index}].bonusSkill no es válido.`);
    assertString(entry.tool, `classes.json[${index}].tool`);
    assertFields(entry.ability, ['id', 'name', 'description'], `classes.json[${index}].ability`);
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

  for (const [index, room] of content.rooms.entries()) {
    const label = `rooms.json[${index}]`;
    assertFields(room, ['type', 'title', 'description', 'options'], label);
    assert(roomTypes.has(room.type), `${label}.type no es válido.`);
    for (const field of ['title', 'description']) assertString(room[field], `${label}.${field}`);
assert(Array.isArray(room.options), `${label}.options debe ser una lista.`);
  }

  for (const [index, item] of content.items.entries()) {
    const label = `items.json[${index}]`;
    assertFields(item, ['name','description', 'type', 'effects', 'tags', 'uses', 'consumable'], label);
    for (const field of ['name', 'description', 'type']) assertString(item[field], `${label}.${field}`);
    if (Array.isArray(item.effects)) validateEffectList(item.effects, `${label}.effects`);
    else assertFields(item.effects, [], `${label}.effects`);
    assert(Array.isArray(item.tags), `${label}.tags debe ser una lista.`);
    item.tags.forEach(tag => assertString(tag, `${label}.tags`));
    assert(item.uses === null || (Number.isInteger(item.uses) && item.uses >= 0), `${label}.uses debe ser null o un entero no negativo.`);
    assert(typeof item.consumable === 'boolean', `${label}.consumable debe ser booleano.`);
  }

  for (const field of ['npcs']) {
    for (const [index, entry] of content[field].entries()) {
      const label = `${field}.json[${index}]`;
      assertFields(entry, ['name', 'description', 'dialogue'], label);
      for (const key of ['name', 'description']) assertString(entry[key], `${label}.${key}`);
      assert(Array.isArray(entry.dialogue), `${label}.dialogue debe ser una lista.`);
      assert(entry.dialogue.every(line => typeof line === 'string'), `${label}.dialogue debe contener textos.`);
      if (field === 'npcs' && entry.kind !== undefined) {
        assert(['friend', 'foe'].includes(entry.kind), `${label}.kind debe ser "friend" o "foe".`);
        if (entry.kind === 'foe') assertString(entry.defenseText, `${label}.defenseText`);
        if (entry.kind === 'friend') validatePayoff(entry.payoff, `${label}.payoff`, idsByCollection);
      }
    }
  }

  for (const [index, mission] of content.missions.entries()) {
    const label = `missions.json[${index}]`;
    assertFields(mission, ['name', 'objectiveText', 'briefing', 'progressLabel', 'finale'], label);
    for (const key of ['name', 'objectiveText', 'briefing', 'progressLabel', 'finale']) assertString(mission[key], `${label}.${key}`);
  }
  for (const [index, artifact] of content.artifacts.entries()) {
    const label = `artifacts.json[${index}]`;
    assertFields(artifact, ['name', 'description', 'score'], label);
    for (const field of ['name', 'description']) assertString(artifact[field], `${label}.${field}`);
    assert(Number.isSafeInteger(artifact.score) && artifact.score >= 0, `${label}.score debe ser un entero no negativo.`);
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
    assert(puzzle.difficulty && typeof puzzle.difficulty === 'object' && !Array.isArray(puzzle.difficulty)
      && Object.keys(puzzle.difficulty).length > 0
      && Object.values(puzzle.difficulty).every(value => Number.isSafeInteger(value) && value > 0
        && Number.isSafeInteger(value * config.scoring.riddlePerDifficulty)),
    `${label}.difficulty debe contener dificultades enteras positivas válidas.`);
    assertFields(puzzle, ['data'], label);
    if (puzzle.type === 'riddle') {
      assertFields(puzzle.data, ['question', 'choices', 'answer', 'hint'], `${label}.data`);
      for (const field of ['question', 'answer', 'hint']) assertString(puzzle.data[field], `${label}.data.${field}`);
      assert(Array.isArray(puzzle.data.choices) && puzzle.data.choices.length >= 2, `${label}.data.choices debe contener al menos dos opciones.`);
      assert(puzzle.data.choices.every(choice => typeof choice === 'string'), `${label}.data.choices debe contener texto.`);
      assert(puzzle.data.choices.includes(puzzle.data.answer), `${label}.data.answer debe coincidir con una opción.`);
    }
  }
  assert(config.puzzles.perLocationVisit === 0 || content.puzzles.some(puzzle => puzzle.type === 'riddle'),
    'puzzles.json debe contener al menos un acertijo para las visitas.');
  for (const [index, event] of content.events.entries()) {
    const label = `events.json[${index}]`;
    assertFields(event, ['name', 'type', 'weight'], label);
    for (const key of ['name']) assertString(event[key], `${label}.${key}`);
    assert(['event', 'npc'].includes(event.type), `${label}.type debe ser "event" o "npc".`);
    assert(Number.isInteger(event.weight) && event.weight > 0, `${label}.weight debe ser un entero positivo.`);
    if (event.type === 'event') {
      assertFields(event, ['description', 'effects'], label);
      assertString(event.description, `${label}.description`);
      validateEffectList(event.effects, `${label}.effects`);
    } else {
      assert(idsByCollection.npcs.has(event.npcId), `${label} hace referencia al NPC desconocido "${event.npcId}".`);
      if (content.npcs.find(npc => npc.id === event.npcId)?.kind === 'friend') {
        assertFields(event, ['payoff'], label);
        validatePayoff(event.payoff, `${label}.payoff`, idsByCollection);
      }
    }
  }
  assert(content.events.length > 0, 'events.json debe contener al menos un encuentro.');

  assert(content.travelEvents.length > 0, 'travelEvents.json debe contener al menos un encuentro.');
  assert(Number.isSafeInteger(content.travelEvents.reduce((sum, event) => sum + event.weight, 0)),
    'La suma de pesos de travelEvents.json debe ser un entero válido.');
  for (const [index, event] of content.travelEvents.entries()) {
    const label = `travelEvents.json[${index}]`;
    assertFields(event, ['id', 'name', 'weight', 'text', 'choices'], label);
    for (const field of ['id', 'name', 'text']) {
      assertString(event[field], `${label}.${field}`);
      assert(event[field].trim().length > 0, `${label}.${field} no puede estar vacío.`);
    }
    assertPositiveInteger(event.weight, `${label}.weight`);
    if (event.image !== undefined) {
      assert(typeof event.image === 'string'
        && /^\/img\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp|svg)$/i.test(event.image),
      `${label}.image debe ser una ruta de imagen válida.`);
    }
    assert(Array.isArray(event.choices) && event.choices.length > 0, `${label}.choices debe ser una lista no vacía.`);
    assertUniqueIds(event.choices, `${label}.choices`);
    for (const [choiceIndex, choice] of event.choices.entries()) {
      const choiceLabel = `${label}.choices[${choiceIndex}]`;
      assertFields(choice, ['id', 'label', 'skill', 'success', 'failure'], choiceLabel);
      for (const field of ['id', 'label']) {
        assertString(choice[field], `${choiceLabel}.${field}`);
        assert(choice[field].trim().length > 0, `${choiceLabel}.${field} no puede estar vacío.`);
      }
      assert(config.encounters.defenseSkills.includes(choice.skill), `${choiceLabel}.skill no es válida.`);
      for (const result of ['success', 'failure']) {
        const outcome = choice[result];
        const outcomeLabel = `${choiceLabel}.${result}`;
        assertFields(outcome, ['text', 'effects'], outcomeLabel);
        assertString(outcome.text, `${outcomeLabel}.text`);
        assert(outcome.text.trim().length > 0, `${outcomeLabel}.text no puede estar vacío.`);
        if (outcome.hullDamage !== undefined) assert(typeof outcome.hullDamage === 'boolean', `${outcomeLabel}.hullDamage debe ser booleano.`);
        validateEffectList(outcome.effects, `${outcomeLabel}.effects`);
        assert(!outcome.hullDamage || !outcome.effects.some(effect => effect.do === 'hull'),
          `${outcomeLabel} no puede combinar hullDamage con un efecto hull.`);
        for (const effect of outcome.effects) {
          assert(['hull', 'health', 'fuel', 'credits', 'score', 'timeUnits', 'setFlag', 'clearFlag'].includes(effect.do),
            `${outcomeLabel} contiene un efecto no permitido.`);
          if (effect.do === 'hull') assert(effect.delta >= 0, `${outcomeLabel}: el daño al casco debe usar hullDamage.`);
          if (['setFlag', 'clearFlag'].includes(effect.do)) assert(typeof effect.key === 'string' && effect.key.trim(), `${outcomeLabel} necesita una clave.`);
        }
      }
    }
  }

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
      if (label === 'content' && key === 'sideQuests') continue;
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
  validateSideQuests(content);
  return content;
}

function normalizeSideQuests(sideQuests) {
  for (const quest of sideQuests.quests) {
    quest.rewardEffects = [
      { do: 'score', delta: quest.reward.score },
      { do: 'credits', delta: quest.reward.credits }
    ];
    quest.penaltyEffects = [
      { do: 'score', delta: -quest.penalty.score },
      { do: 'credits', delta: -quest.penalty.credits },
      { do: 'health', delta: -quest.penalty.health }
    ];
    for (const step of quest.steps) {
      for (const outcomeName of ['onSuccess', 'onFailure']) {
        step[outcomeName].effects = step[outcomeName].effects.map(effect => {
          if (effect.type === 'giveQuestItem') return { do: 'giveQuestItem', itemId: effect.item };
          if (effect.type === 'takeQuestItem') return { do: 'takeQuestItem', itemId: effect.item };
          return { do: effect.type, delta: effect.delta };
        });
      }
    }
  }
  return sideQuests;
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
  try {
    const sideQuestsPath = path.join(directory, 'side_quests.json');
    content.sideQuests = JSON.parse(readFileSync(sideQuestsPath, 'utf8'));
  } catch (error) {
    throw new Error(`No se pudo cargar ${path.basename(directory)}\\side_quests.json: ${error.message}`, { cause: error });
  }
  validateContent(content);
  normalizeSideQuests(content.sideQuests);
  return deepFreeze(content);
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
