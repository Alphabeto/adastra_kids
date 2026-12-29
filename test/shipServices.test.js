import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, validateContent } from '../server/game/content.js';
import { activatePlayer, createInitialState } from '../server/game/state.js';
import { reduce } from '../server/game/reducer.js';
import { resolvePadAction } from '../server/game/actions.js';
import { buildPadView, buildScreenView } from '../server/game/views.js';
import { loadSave, writeSave, SAVE_SCHEMA_VERSION } from '../server/game/save.js';
import { getTravelCost } from '../server/game/timeUnits.js';
import { getOrbitalHospitalLocations } from '../server/game/site-map.js';
import { contentImageSources } from '../public/shared/content-images.js';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const content = structuredClone(loadContent());
content.config.services.refuel.amount = 1;

function landed(type = 'Orbit', withHospital = false) {
  let state = createInitialState(content, 'service-test');
  for (const action of [
    { type: 'START_GAME' },
    { type: 'CONTINUE' },
    { type: 'SELECT_CHARACTER', characterId: 1 },
    { type: 'SELECT_CHARACTER', characterId: 3 },
    { type: 'SELECT_CHARACTER', characterId: 9 },
    { type: 'CONFIRM_CHARACTERS' }, { type: 'SELECT_MISSION', missionId: 'maquina_misteriosa' },
    { type: 'CONTINUE' }
  ]) state = reduce(state, action, content);
  const matches = location => (type === null
    ? !content.config.services.locationTypes.includes(location.type)
    : location.type === type) && (!withHospital || location.type === 'city'
      || (location.type === 'Orbit' && getOrbitalHospitalLocations(state.seed, state.galaxy).has(location.id)));
  const planet = state.galaxy.planets.find(entry => entry.systemId === state.position.systemId
    && entry.locations.some(matches));
  const location = planet.locations.find(matches);
  state = reduce({
    ...state, stage: 'LOCATION_MAP', currentSystemId: planet.systemId,
    selectedSystemId: planet.systemId, selectedPlanetId: planet.id, selectedLocationId: location.id
  }, { type: 'SELECT_MAP_TARGET' }, content);
  assert.equal(state.stage, 'ROOM_SCENE');
  const servicePlace = state.site.places.find(place => place.types.includes('service'));
  if (servicePlace) {
    state = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: servicePlace.id }, content);
  }
  return { ...state, timeUnits: 500, fuel: 2, ship: { ...state.ship, hull: 80, credits: 50 } };
}

function padAction(state, controlId, value = true) {
  return resolvePadAction(state, content, { type: 'control', payload: { controlId, value } });
}

function openServices(state, rules = content) {
  const action = resolvePadAction(state, rules, { type: 'control', payload: { controlId: 'open_services', value: true } });
  assert.ok(action);
  return reduce(state, action, rules);
}

test('repair and upgrade menus are separate and return to the location controls', () => {
  const initial = landed();
  const initialView = buildPadView(initial, content);
  assert.deepEqual(initialView.controls.map(entry => entry.id),
    ['open_services', 'open_upgrades', 'leave_ship_services', 'pass_turn']);
  assert.equal(initialView.controls.find(entry => entry.id === 'open_services').icon, 'tools');
  assert.equal(initialView.controls.find(entry => entry.id === 'open_upgrades').icon, 'gear');
  assert.equal(padAction(initial, 'repair'), null);
  assert.equal(reduce(initial, { type: 'SHIP_SERVICE', serviceId: 'repair' }, content), initial);
  const services = openServices(initial);
  assert.deepEqual(buildPadView(services, content).controls.map(entry => entry.id),
    ['repair', 'refuel', 'emergency_repair', 'close_services']);
  assert.equal(buildPadView(services, content).controls.find(entry => entry.id === 'refuel').icon, 'fuel');
  assert.equal(padAction(services, 'open_upgrades'), null);
  assert.equal(reduce(services, { type: 'OPEN_UPGRADES' }, content), services);
  const left = reduce(services, { type: 'LEAVE_LOCATION' }, content);
  assert.equal(left.stage, 'LOCATION_MAP');
  assert.equal(left.serviceMenuOpen, false);
  const adrift = reduce(services, { type: 'EFFECTS', effects: [{ do: 'hull', delta: -1000 }] }, content);
  assert.equal(adrift.stage, 'TRAVEL_RESULT');
  assert.equal(adrift.serviceMenuOpen, false);
  const closed = reduce(services, padAction(services, 'close_services'), content);
  assert.equal(closed.serviceMenuOpen, false);
  assert.deepEqual(buildPadView(closed, content).controls, initialView.controls);
  const upgrades = reduce(closed, padAction(closed, 'open_upgrades'), content);
  assert.equal(padAction(upgrades, 'open_services'), null);
  assert.equal(reduce(upgrades, { type: 'OPEN_SERVICES' }, content), upgrades);
});

test('service back returns to the location map without moving or charging, and allows re-entry', () => {
  for (const type of ['Orbit', 'city']) {
    const initial = landed(type);
    const placeId = initial.site.currentPlaceId;
    assert.equal(padAction(initial, 'mapNavigation', 'right'), null);
    assert.equal(padAction(initial, 'mapNavigation', 'zoomOut'), null);
    assert.equal(buildPadView(initial, content).controls.find(control => control.id === 'leave_ship_services').label, 'Atrás');
    const services = openServices(initial);
    assert.equal(padAction(services, 'leave_ship_services'), null);
    assert.equal(reduce(services, { type: 'LEAVE_SHIP_SERVICES' }, content), services);
    const hub = reduce(services, padAction(services, 'close_services'), content);
    const map = reduce(hub, padAction(hub, 'leave_ship_services'), content);
    assert.equal(map.stage, 'ROOM_SCENE');
    assert.equal(map.timeUnits, initial.timeUnits);
    assert.equal(map.site.focusPlaceId, placeId);
    assert.equal(map.site.currentPlaceId, placeId);
    assert.ok(buildPadView(map, content).controls.some(control => control.id === 'mapNavigation'));
    assert.equal(buildScreenView(map, content).shipMenu, null);
    assert.ok(buildScreenView(map, content).site);
    assert.equal(padAction(map, 'leave_ship_services'), null);
    const returned = reduce(map, padAction(map, 'mapNavigation', 'select'), content);
    assert.equal(returned.timeUnits, map.timeUnits);
    assert.equal(padAction(returned, 'mapNavigation', 'left'), null);
    assert.ok(padAction(returned, 'open_upgrades'));
  }
});

test('arrival and both ship menus are mirrored on screen with the purchased option highlighted', () => {
  const landedState = landed();
  const initial = { ...landedState, ship: { ...landedState.ship, credits: 1000 } };
  const menu = state => buildScreenView(state, content).shipMenu;
  assert.equal(initial.serviceMenuOpen, false);
  assert.deepEqual(menu(initial).options.map(option => option.id), ['open_services', 'open_upgrades']);
  assert.deepEqual(menu(initial).options, buildPadView(initial, content).controls.filter(
    control => ['open_services', 'open_upgrades'].includes(control.id)));

  const services = openServices(initial);
  const serviceOptions = buildPadView(services, content).controls.filter(control => control.id !== 'close_services');
  assert.deepEqual(menu(services).options, serviceOptions);
  const repaired = reduce(services, padAction(services, 'repair'), content);
  const selectedService = menu(repaired).options.find(option => option.selected);
  assert.equal(selectedService.id, 'repair');
  assert.equal(selectedService.detail, serviceOptions[0].detail);
  const closed = reduce(repaired, padAction(repaired, 'close_services'), content);
  assert.ok(menu(closed).options.every(option => !option.selected));

  const upgrades = reduce(closed, padAction(closed, 'open_upgrades'), content);
  const upgradeOptions = buildPadView(upgrades, content).controls.find(control => control.id === 'upgrade').options;
  assert.deepEqual(menu(upgrades).options, upgradeOptions);
  const bought = reduce(upgrades, padAction(upgrades, 'upgrade', 'hull_1'), content);
  const selectedUpgrade = menu(bought).options.find(option => option.selected);
  assert.equal(selectedUpgrade.label, upgradeOptions.find(option => option.id === 'hull_1').label);
  assert.equal(selectedUpgrade.detail, upgradeOptions.find(option => option.id === 'hull_1').detail);
  assert.equal(menu(bought).options.filter(option => option.selected).length, 1);
  const secondId = buildPadView(bought, content).controls.find(control => control.id === 'upgrade').options
    .find(option => option.id !== 'hull_2' && !option.disabled).id;
  const boughtAgain = reduce(bought, padAction(bought, 'upgrade', secondId), content);
  assert.deepEqual(menu(boughtAgain).options.filter(option => option.selected).map(option => option.id), [secondId]);
  const closedUpgrades = reduce(boughtAgain, padAction(boughtAgain, 'close_upgrades'), content);
  assert.ok(menu(closedUpgrades).options.every(option => !option.selected));
  assert.equal(buildScreenView({ ...closedUpgrades, inventoryOpen: true }, content).shipMenu, null);

  const almostMaxed = {
    ...upgrades,
    ship: {
      ...upgrades.ship,
      ...Object.fromEntries(Object.entries(content.upgrades).map(([track, entries]) => [`${track}Level`, entries.length])),
      engineLevel: content.upgrades.engine.length - 1
    }
  };
  const lastUpgrade = buildPadView(almostMaxed, content).controls.find(control => control.id === 'upgrade').options[0];
  const fullyUpgraded = reduce(almostMaxed, padAction(almostMaxed, 'upgrade', lastUpgrade.id), content);
  assert.deepEqual(menu(fullyUpgraded).options.map(option => option.id), [lastUpgrade.id]);
  assert.equal(menu(fullyUpgraded).options[0].selected, true);
});

test('screen shows the hangar during services and until an upgrade is purchased', () => {
  const landedState = landed();
  const initial = { ...landedState, ship: { ...landedState.ship, credits: 1000 } };
  const image = state => contentImageSources(buildScreenView(state, content).location.visual).primary;
  const locationImage = image(initial);
  const hangarImage = '/img/locations/hangar.jpeg';
  assert.notEqual(locationImage, hangarImage);

  let state = openServices(initial);
  assert.equal(image(state), hangarImage);
  state = reduce(state, padAction(state, 'repair'), content);
  assert.equal(image(state), hangarImage);
  state = reduce(state, padAction(state, 'close_services'), content);
  assert.equal(image(state), locationImage);

  state = reduce(state, padAction(state, 'open_upgrades'), content);
  assert.equal(image(state), hangarImage);
  assert.equal(image({ ...state, upgradePurchasedInMenu: undefined }), hangarImage);
  const legacyPlayer = {
    ...state.characters[1],
    gameState: { ...state.characters[0].gameState, upgradePurchasedInMenu: undefined }
  };
  const legacySwitch = activatePlayer({
    ...state,
    upgradePurchasedInMenu: true,
    characters: [state.characters[0], legacyPlayer]
  }, legacyPlayer.id);
  assert.equal(image(legacySwitch), hangarImage);
  assert.equal(reduce(state, { type: 'BUY_UPGRADE', upgradeId: 'invalid' }, content), state);
  state = reduce(state, padAction(state, 'upgrade', 'hull_1'), content);
  assert.equal(image(state), locationImage);
  assert.equal(state.upgradeMenuOpen, true);
  assert.ok(buildPadView(state, content).controls.some(control => control.id === 'upgrade'));
  state = reduce(state, padAction(state, 'close_upgrades'), content);
  assert.equal(image(state), locationImage);
  state = reduce(state, padAction(state, 'open_upgrades'), content);
  assert.equal(image(state), hangarImage);
  state = reduce(state, padAction(state, 'close_upgrades'), content);
  assert.equal(image(state), locationImage);
});

test('services charge credits and time, show results and preserve occupants', () => {
  for (const type of ['Orbit', 'city']) {
    const state = openServices(landed(type));
    const repair = buildPadView(state, content).controls.find(entry => entry.id === 'repair');
    assert.equal(repair.label, 'Reparar casco');
    assert.equal(repair.description, 'Recupera 10 de casco.');
    assert.equal(repair.detail, '20 créditos · 10 TU');
    assert.equal(repair.icon, 'tools');
    const repaired = reduce(state, padAction(state, 'repair'), content);
    assert.equal(repaired.ship.hull, 90);
    assert.equal(repaired.ship.credits, 30);
    assert.equal(repaired.timeUnits, 490);
    assert.deepEqual(repaired.site.occupants, state.site.occupants);
    assert.match(buildScreenView(repaired, content).encounter.text, /recuperas 10 de casco.*20 créditos.*10 TU/);
    const refueled = reduce(repaired, padAction(repaired, 'refuel'), content);
    assert.equal(refueled.fuel, 3);
    assert.equal(refueled.ship.credits, 20);
    assert.equal(refueled.timeUnits, 480);
    assert.match(buildScreenView(refueled, content).encounter.text, /1 de combustible/);
    assert.equal(refueled.characters.find(player => player.id === refueled.activePlayerId).gameState.fuel, 3);
  }
});

test('affordability, time and capacity are enforced by both pad and reducer', () => {
  const initial = openServices(landed());
  for (const [serviceId, state] of [
    ['repair', { ...initial, ship: { ...initial.ship, credits: 19 } }],
    ['refuel', { ...initial, ship: { ...initial.ship, credits: 9 } }],
    ['repair', { ...initial, timeUnits: 9 }],
    ['refuel', { ...initial, timeUnits: 9 }],
    ['emergency_repair', { ...initial, timeUnits: 199 }],
    ['repair', { ...initial, ship: { ...initial.ship, hull: initial.ship.hullMax } }],
    ['emergency_repair', { ...initial, ship: { ...initial.ship, hull: initial.ship.hullMax } }],
    ['refuel', { ...initial, fuel: initial.ship.fuelMax }]
  ]) {
    assert.equal(buildPadView(state, content).controls.find(entry => entry.id === serviceId).disabled, true);
    assert.equal(padAction(state, serviceId), null);
    assert.equal(reduce(state, { type: 'SHIP_SERVICE', serviceId }, content), state);
  }
  assert.equal(padAction(initial, 'repair', 'yes'), null);
  assert.equal(reduce(initial, { type: 'SHIP_SERVICE', serviceId: 'fake' }, content), initial);
});

test('partial repairs cost only the points restored and emergency repairs are free', () => {
  const initial = openServices(landed());
  const almostFull = { ...initial, ship: { ...initial.ship, hull: 97, credits: 6 }, timeUnits: 10 };
  const repaired = reduce(almostFull, padAction(almostFull, 'repair'), content);
  assert.equal(repaired.ship.hull, 100);
  assert.equal(repaired.ship.credits, 0);
  assert.equal(repaired.timeUnits, 0);
  const emergency = { ...initial, ship: { ...initial.ship, hull: 95, credits: 0 }, timeUnits: 200 };
  const fixed = reduce(emergency, padAction(emergency, 'emergency_repair'), content);
  assert.equal(fixed.ship.hull, 100);
  assert.equal(fixed.ship.credits, 0);
  assert.equal(fixed.timeUnits, 0);
  assert.match(buildScreenView(fixed, content).encounter.text, /Reparación de fortuna.*5 de casco.*0 créditos/);
});

test('service amounts, prices and time follow configuration', () => {
  const custom = structuredClone(content);
  custom.config.services.refuel = { amount: 3, creditsPerUnit: 4, timeUnits: 25 };
  validateContent(custom);
  const landedState = landed();
  const initial = openServices({ ...landedState, fuel: landedState.ship.fuelMax - 2, timeUnits: 25, ship: { ...landedState.ship, credits: 8 } }, custom);
  const action = resolvePadAction(initial, custom, { type: 'control', payload: { controlId: 'refuel', value: true } });
  const result = reduce(initial, action, custom);
  assert.equal(result.fuel, initial.ship.fuelMax);
  assert.equal(result.ship.credits, 0);
  assert.equal(result.timeUnits, 0);
});

test('serviced resources survive saving and switching players', () => {
  const initial = openServices(landed());
  const repaired = reduce(initial, padAction(initial, 'repair'), content);
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-services-'));
  const file = path.join(directory, 'game.json');
  try {
    writeSave(file, repaired);
    let restored = loadSave(file, createInitialState, content);
    assert.equal(restored.serviceMenuOpen, true);
    assert.equal(restored.ship.hull, 90);
    assert.equal(restored.ship.credits, 30);
    assert.match(buildScreenView(restored, content).encounter.text, /Reparar casco/);
    assert.equal(buildScreenView(restored, content).shipMenu.options.find(option => option.selected).id, 'repair');
    restored = reduce(restored, { type: 'PASS_TURN' }, content);
    assert.equal(restored.serviceMenuOpen, false);
    for (let turn = 0; turn < 2; turn += 1) restored = reduce(restored, { type: 'PASS_TURN' }, content);
    assert.equal(restored.activePlayerId, repaired.activePlayerId);
    assert.equal(restored.ship.hull, 90);
    assert.equal(restored.ship.credits, 30);
    assert.equal(restored.serviceMenuOpen, true);
    assert.equal(buildScreenView(restored, content).shipMenu.options.find(option => option.selected).id, 'repair');
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('version 11 saves preserve player data and default the repair menu to closed', () => {
  const old = landed();
  old.schemaVersion = 11;
  for (const playerState of [old, ...old.characters.map(player => player.gameState)]) delete playerState.serviceMenuOpen;
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-service-menu-old-'));
  const file = path.join(directory, 'game.json');
  try {
    writeSave(file, old);
    const restored = loadSave(file, createInitialState, content);
    assert.equal(restored.schemaVersion, SAVE_SCHEMA_VERSION);
    assert.equal(restored.serviceMenuOpen, false);
    assert.deepEqual(restored.ship, old.ship);
    assert.ok(restored.characters.every(player => player.gameState.serviceMenuOpen === false));
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('services require an actual eligible location, not a selected or forged one', () => {
  const initial = landed();
  const wrongType = landed(null);
  const invalidStates = [
    wrongType,
    { ...initial, stage: 'LOCATION_MAP' },
    { ...initial, position: { ...initial.position, locationId: null } },
    { ...initial, position: { ...initial.position, planetId: -1 } },
    { ...initial, currentLocationId: -1 },
    { ...initial, inventoryOpen: true }
  ];
  for (const state of invalidStates) {
    assert.equal(padAction(state, 'open_services'), null);
    assert.equal(reduce(state, { type: 'OPEN_SERVICES' }, content), state);
    for (const serviceId of ['repair', 'refuel', 'emergency_repair']) {
      assert.equal(padAction(state, serviceId), null);
      const forged = { ...state, serviceMenuOpen: true };
      assert.equal(reduce(forged, { type: 'SHIP_SERVICE', serviceId }, content), forged);
    }
  }
});

test('configured event rewards increase the active player credits and appear on screen', () => {
  for (const [eventId, amount] of [['senal_misteriosa', 20], ['refugio_calido', 10]]) {
    const initial = landed();
    const place = initial.site.places.find(entry => entry.types.includes('encounter'));
    const state = { ...initial, site: { ...initial.site, occupants: {
      [place.id]: [{ kind: 'encounter', content: { type: 'random', eventId } }]
    } } };
    const result = reduce(state, { type: 'SELECT_SITE_PLACE', placeId: place.id }, content);
    assert.equal(result.ship.credits, state.ship.credits + amount);
    assert.match(buildScreenView(result, content).encounter.text, new RegExp(`${amount} créditos`));
  }
});

test('service configuration validates types, required fields and prices', () => {
  for (const change of [
    rules => { delete rules.repair.amount; },
    rules => { rules.refuel.creditsPerUnit = -1; },
    rules => { rules.emergencyRepair.timeUnits = 0; },
    rules => { rules.emergencyRepair.timeUnits = 1001; },
    rules => { rules.repair.amount = 0.5; },
    rules => { rules.locationTypes = ['no_existe']; },
    rules => { rules.locationTypes = ['Orbit', 'Orbit']; },
    rules => { rules.repair.amount = Number.MAX_SAFE_INTEGER; }
  ]) {
    const invalid = structuredClone(content);
    change(invalid.config.services);
    assert.throws(() => validateContent(invalid), /config\.json\.services/);
  }
});

function atHospital(type = 'city') {
  const initial = landed(type, true);
  const place = initial.site.places.find(entry => entry.types.includes('hospital'));
  const focused = reduce({ ...initial, health: 20 }, { type: 'FOCUS_SITE_PLACE', placeId: place.id }, content);
  const selected = reduce(focused, padAction(focused, 'mapNavigation', 'select'), content);
  assert.equal(selected.healthMenuOpen, true);
  assert.equal(selected.timeUnits, initial.timeUnits - content.config.timeUnits.costs.placeTravel);
  assert.equal(selected.site.explorationPaid, initial.site.explorationPaid);
  return selected;
}

test('hospitals offer configured fixed-price treatments on the pad and show results on screen', () => {
  const hospital = atHospital();
  const treatments = content.config.healthServices;
  const initial = {
    ...hospital,
    health: Math.min(hospital.health, hospital.maxHealth - 1),
    timeUnits: Math.max(hospital.timeUnits, ...treatments.map(service => service.timeUnits)),
    ship: { ...hospital.ship, credits: Math.max(hospital.ship.credits, ...treatments.map(service => service.credits)) }
  };
  const image = state => contentImageSources(buildScreenView(state, content).location.visual).primary;
  assert.equal(image(initial), '/img/locations/hospital.png');
  const options = buildPadView(initial, content).controls.find(entry => entry.id === 'health_service').options;
  assert.deepEqual(options.map(({ id, detail }) => [id, detail]), treatments.map(service => [
    service.id, `${service.credits} ${service.credits === 1 ? 'crédito' : 'créditos'} · ${service.timeUnits} unidades de tiempo`
  ]));
  assert.equal(buildScreenView(initial, content).site, null);
  for (const service of treatments) {
    const result = reduce(initial, padAction(initial, 'health_service', service.id), content);
    assert.equal(result.health, Math.min(initial.maxHealth, initial.health + service.amount));
    assert.equal(result.ship.credits, initial.ship.credits - service.credits);
    assert.equal(result.timeUnits, initial.timeUnits - service.timeUnits);
    assert.equal(image(result), '/img/locations/hospital.png');
    assert.deepEqual(result.site.occupants, initial.site.occupants);
    assert.match(buildScreenView(result, content).encounter.text, /puntos? de salud/);
    assert.equal(buildScreenView(result, content).encounter.title, 'Servicios de salud');
  }
  const nearlyFull = { ...initial, health: initial.maxHealth - 1 };
  const result = reduce(nearlyFull, padAction(nearlyFull, 'health_service', treatments[0].id), content);
  assert.equal(result.health, initial.maxHealth);
  assert.equal(result.ship.credits, initial.ship.credits - treatments[0].credits);
  assert.match(buildScreenView(result, content).encounter.text, /recuperas 1 punto/);
  const closed = reduce(result, padAction(result, 'close_health'), content);
  assert.ok(buildScreenView(closed, content).site);
  assert.notEqual(image(closed), '/img/locations/hospital.png');
  assert.ok(padAction(closed, 'open_health'));
  const reopened = reduce(closed, padAction(closed, 'open_health'), content);
  assert.equal(reopened.healthMenuOpen, true);
  assert.equal(image(reopened), '/img/locations/hospital.png');
});

test('orbital hospitals provide the same treatments and shared service places expose both menus', () => {
  const orbital = atHospital('Orbit');
  assert.equal(reduce(orbital, padAction(orbital, 'health_service', 'basic'), content).health, 40);

  const initial = landed('city');
  const placeId = initial.site.servicePlaceId;
  const shared = {
    ...initial,
    site: {
      ...initial.site,
      places: initial.site.places.map(place => place.id === placeId ? { ...place, types: [...place.types, 'hospital'] } : place),
      occupants: { ...initial.site.occupants, [placeId]: [...initial.site.occupants[placeId], { kind: 'hospital', content: null }] }
    }
  };
  const entered = reduce(shared, { type: 'SELECT_SITE_PLACE', placeId }, content);
  const closed = reduce(entered, { type: 'CLOSE_SERVICES' }, content);
  assert.ok(padAction(closed, 'open_health'));
  assert.ok(padAction(closed, 'open_services'));
});

test('health treatments reject unavailable resources, invalid locations, and forged controls', () => {
  const initial = atHospital();
  for (const state of [
    { ...initial, health: initial.maxHealth },
    { ...initial, ship: { ...initial.ship, credits: 9 } },
    { ...initial, timeUnits: 19 },
    { ...initial, inventoryOpen: true },
    { ...initial, stage: 'LOCATION_MAP' },
    { ...initial, site: { ...initial.site, healthPlaceId: 'forged' } },
    { ...initial, currentLocationId: -1 }
  ]) {
    assert.equal(padAction(state, 'health_service', 'basic'), null);
    assert.equal(reduce(state, { type: 'HEALTH_SERVICE', serviceId: 'basic' }, content), state);
  }
  assert.equal(padAction(initial, 'health_service', 'unknown'), null);
  assert.equal(reduce(initial, { type: 'HEALTH_SERVICE', serviceId: 'unknown' }, content), initial);
  assert.equal(reduce(initial, { type: 'NAVIGATE_SITE', direction: 'left' }, content), initial);
  assert.equal(reduce(initial, { type: 'LEAVE_LOCATION' }, content).healthMenuOpen, false);
});

test('health treatment settings validate and persist independently across saves and turns', () => {
  const custom = structuredClone(content);
  custom.config.healthServices[0] = { id: 'basic', name: 'Cura', amount: 7, credits: 3, timeUnits: 15 };
  validateContent(custom);
  const state = atHospital();
  const action = resolvePadAction(state, custom, { type: 'control', payload: { controlId: 'health_service', value: 'basic' } });
  const result = reduce(state, action, custom);
  assert.equal(result.health, 27);
  assert.equal(result.ship.credits, 47);
  assert.equal(result.timeUnits, state.timeUnits - custom.config.healthServices[0].timeUnits);
  for (const change of [
    rules => { rules.pop(); },
    rules => { rules[0].amount = 0; },
    rules => { rules[1].id = rules[0].id; },
    rules => { rules[0].timeUnits = 1001; }
  ]) {
    const invalid = structuredClone(content);
    change(invalid.config.healthServices);
    assert.throws(() => validateContent(invalid), /healthServices/);
  }
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-health-'));
  const file = path.join(directory, 'game.json');
  try {
    writeSave(file, result);
    let restored = loadSave(file, createInitialState, custom);
    assert.equal(restored.healthMenuOpen, true);
    assert.equal(restored.health, 27);
    restored = reduce(restored, { type: 'PASS_TURN' }, custom);
    assert.equal(restored.healthMenuOpen, false);
    for (let turn = 0; turn < 2; turn += 1) restored = reduce(restored, { type: 'PASS_TURN' }, custom);
    assert.equal(restored.healthMenuOpen, true);
    assert.equal(restored.health, 27);
    assert.equal(restored.ship.credits, 47);
    const legacyPlayer = { ...restored.characters[1], gameState: { ...restored.characters[1].gameState } };
    delete legacyPlayer.gameState.healthMenuOpen;
    assert.equal(activatePlayer({ ...restored, characters: [restored.characters[0], legacyPlayer] }, legacyPlayer.id).healthMenuOpen, false);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('upgrade menu sells only the next level and applies individual capacity changes', () => {
  const initial = { ...landed(), ship: { ...landed().ship, credits: 1000 } };
  assert.equal(reduce(initial, { type: 'BUY_UPGRADE', upgradeId: 'hull_1' }, content), initial);
  let state = reduce(initial, padAction(initial, 'open_upgrades'), content);
  const options = buildPadView(state, content).controls.find(entry => entry.id === 'upgrade').options;
  assert.deepEqual(options.map(option => option.id), ['engine_1', 'hull_1', 'tank_1', 'shields_1', 'scanner_1']);
  assert.equal(options[1].label, 'Casco reforzado');
  assert.equal(options[1].detail, '80 créditos');
  assert.match(options[1].description, /20 puntos/);
  assert.equal(options[1].icon, 'gear');
  assert.equal(padAction(state, 'upgrade', 'hull_2'), null);
  assert.equal(reduce(state, { type: 'BUY_UPGRADE', upgradeId: 'hull_2' }, content), state);
  state = reduce(state, padAction(state, 'upgrade', 'hull_1'), content);
  assert.equal(state.ship.hullLevel, 1);
  assert.equal(state.ship.hullMax, 120);
  assert.equal(state.ship.hull, initial.ship.hull);
  assert.equal(state.ship.credits, 920);
  assert.equal(state.timeUnits, initial.timeUnits);
  assert.match(buildScreenView(state, content).encounter.text, /Casco reforzado/);
  assert.deepEqual(buildScreenView(state, content).status.upgrades.map(upgrade => upgrade.id), ['hull_1']);
  assert.equal(padAction(state, 'upgrade', 'hull_1'), null);
  assert.equal(reduce(state, { type: 'BUY_UPGRADE', upgradeId: 'hull_1' }, content), state);
  state = reduce(state, padAction(state, 'upgrade', 'hull_2'), content);
  assert.equal(state.ship.hullMax, 150);
  assert.equal(buildPadView(state, content).controls[0].options.some(option => option.id.startsWith('hull_')), false);
  state = reduce(state, padAction(state, 'upgrade', 'tank_1'), content);
  assert.equal(state.ship.fuelMax, initial.ship.fuelMax + content.upgrades.tank[0].effects.fuelMaxIncrease);
  assert.equal(state.fuel, initial.fuel);
  assert.equal(state.ship.tankLevel, 1);
  state = reduce(state, padAction(state, 'upgrade', 'engine_1'), content);
  assert.equal(state.ship.engineLevel, 1);
  const destination = state.galaxy.planets.find(planet => planet.systemId !== state.position.systemId);
  const previousCost = getTravelCost(state, content, destination, destination.locations[0].id);
  state = reduce(state, padAction(state, 'upgrade', 'engine_2'), content);
  const expectedCost = Math.round(content.config.timeUnits.costs.starTravel * content.upgrades.engine[1].effects.timeMultiplier);
  assert.equal(getTravelCost(state, content, destination, destination.locations[0].id), expectedCost);
  assert.ok(expectedCost < previousCost);
  state = reduce(state, padAction(state, 'upgrade', 'scanner_1'), content);
  state = reduce(state, padAction(state, 'upgrade', 'shields_1'), content);
  assert.deepEqual(buildScreenView(state, content).status.upgrades.map(upgrade => upgrade.id),
    ['engine_2', 'hull_2', 'tank_1', 'shields_1', 'scanner_1']);
  assert.ok(buildScreenView(state, content).status.upgrades.every(upgrade => upgrade.name));
  state = reduce(state, padAction(state, 'close_upgrades'), content);
  assert.equal(state.upgradeMenuOpen, false);
  assert.ok(buildPadView(state, content).controls.some(entry => entry.id === 'open_services'));
});

test('buying scanner upgrades describes their capabilities and reveals the current hidden place', () => {
  const landedState = landed();
  let state = { ...landedState, ship: { ...landedState.ship, credits: 1000 } };
  const hidden = state.site.places.find(place => place.hidden);
  assert.ok(hidden);
  assert.ok(!buildScreenView(state, content).site.places.some(place => place.id === hidden.id));
  state = reduce(state, padAction(state, 'open_upgrades'), content);
  const first = buildPadView(state, content).controls.find(entry => entry.id === 'upgrade')
    .options.find(option => option.id === 'scanner_1');
  assert.match(first.description, /ocupantes/);
  assert.match(first.description, /pista extra/);
  state = reduce(state, padAction(state, 'upgrade', 'scanner_1'), content);
  assert.ok(!state.revealedHiddenPlaces.includes(hidden.id));
  const second = buildPadView(state, content).controls.find(entry => entry.id === 'upgrade')
    .options.find(option => option.id === 'scanner_2');
  assert.match(second.description, /lugares ocultos/);
  state = reduce(state, padAction(state, 'upgrade', 'scanner_2'), content);
  assert.match(buildScreenView(state, content).encounter.text, /lugares ocultos/);
  assert.ok(state.revealedHiddenPlaces.includes(hidden.id));
  state = reduce(state, padAction(state, 'close_upgrades'), content);
  assert.ok(buildScreenView(state, content).site.places.some(place => place.id === hidden.id));
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.ok(state.revealedHiddenPlaces.includes(hidden.id));
  state = reduce(state, { type: 'PASS_TURN' }, content);
  state = reduce(state, { type: 'PASS_TURN' }, content);
  assert.ok(buildScreenView(state, content).site.places.some(place => place.id === hidden.id));
});

test('upgrade purchases reject insufficient credits and invalid locations', () => {
  const poor = landed();
  const menu = reduce(poor, padAction(poor, 'open_upgrades'), content);
  const option = buildPadView(menu, content).controls[0].options.find(entry => entry.id === 'hull_1');
  assert.equal(option.disabled, true);
  assert.equal(padAction(menu, 'upgrade', 'hull_1'), null);
  assert.equal(reduce(menu, { type: 'BUY_UPGRADE', upgradeId: 'hull_1' }, content), menu);
  const exact = { ...menu, ship: { ...menu.ship, credits: 80 } };
  assert.equal(reduce(exact, padAction(exact, 'upgrade', 'hull_1'), content).ship.credits, 0);
  for (const invalid of [
    landed(null),
    { ...poor, stage: 'LOCATION_MAP' },
    { ...poor, position: { ...poor.position, locationId: null } },
    { ...poor, inventoryOpen: true }
  ]) {
    assert.equal(padAction(invalid, 'open_upgrades'), null);
    assert.equal(reduce(invalid, { type: 'OPEN_UPGRADES' }, content), invalid);
    const forged = { ...invalid, upgradeMenuOpen: true, ship: { ...invalid.ship, credits: 1000 } };
    assert.equal(reduce(forged, { type: 'BUY_UPGRADE', upgradeId: 'hull_1' }, content), forged);
  }
});

test('upgrade levels and open menu survive saving and player switches', () => {
  let state = { ...landed(), ship: { ...landed().ship, credits: 100 } };
  state = reduce(state, padAction(state, 'open_upgrades'), content);
  state = reduce(state, padAction(state, 'upgrade', 'shields_1'), content);
  const locationImage = contentImageSources(buildScreenView(state, content).location.visual).primary;
  assert.notEqual(locationImage, '/img/locations/hangar.jpeg');
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-upgrades-'));
  const file = path.join(directory, 'game.json');
  try {
    writeSave(file, state);
    let restored = loadSave(file, createInitialState, content);
    assert.equal(restored.ship.shieldsLevel, 1);
    assert.equal(restored.upgradeMenuOpen, true);
    assert.equal(contentImageSources(buildScreenView(restored, content).location.visual).primary, locationImage);
    assert.equal(restored.characters[0].gameState.ship.shieldsLevel, 1);
    restored = reduce(restored, { type: 'PASS_TURN' }, content);
    assert.equal(restored.ship.shieldsLevel, 0);
    assert.deepEqual(buildScreenView(restored, content).status.upgrades, []);
    restored = reduce(restored, { type: 'PASS_TURN' }, content);
    restored = reduce(restored, { type: 'PASS_TURN' }, content);
    assert.equal(restored.ship.shieldsLevel, 1);
    assert.equal(restored.upgradeMenuOpen, true);
    assert.equal(contentImageSources(buildScreenView(restored, content).location.visual).primary, locationImage);
    assert.deepEqual(buildScreenView(restored, content).status.upgrades.map(upgrade => upgrade.id), ['shields_1']);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('version 10 saves add zero upgrade levels to each ship without changing resources', () => {
  const old = landed();
  old.schemaVersion = 10;
  delete old.upgradeMenuOpen;
  for (const playerState of [old, ...old.characters.map(player => player.gameState)]) {
    delete playerState.upgradeMenuOpen;
    for (const field of ['hullLevel', 'tankLevel', 'shieldsLevel', 'scannerLevel']) delete playerState.ship[field];
  }
  old.ship.engineLevel = 2;
  old.characters[0].gameState.ship.engineLevel = 2;
  const directory = mkdtempSync(path.join(tmpdir(), 'adastra-upgrades-old-'));
  const file = path.join(directory, 'game.json');
  try {
    writeSave(file, old);
    const loaded = loadSave(file, createInitialState, content);
    assert.equal(loaded.schemaVersion, SAVE_SCHEMA_VERSION);
    for (const playerState of [loaded, ...loaded.characters.map(player => player.gameState)]) {
      assert.equal(playerState.upgradeMenuOpen, false);
      for (const field of ['hullLevel', 'tankLevel', 'shieldsLevel', 'scannerLevel']) assert.equal(playerState.ship[field], 0);
    }
    assert.equal(loaded.ship.engineLevel, 2);
    assert.equal(loaded.ship.hull, old.ship.hull);
    assert.equal(loaded.ship.credits, old.ship.credits);
    assert.equal(loaded.characters[0].gameState.ship.engineLevel, 2);
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});

test('upgrade catalog validates every track and its effects', () => {
  for (const change of [
    upgrades => { delete upgrades.tank; },
    upgrades => { upgrades.hull[1].id = upgrades.engine[0].id; },
    upgrades => { upgrades.tank[0].level = 2; },
    upgrades => { upgrades.hull[0].effects.hullMaxIncrease = -1; },
    upgrades => { upgrades.tank[0].effects.fuelMaxIncrease = 1.5; },
    upgrades => { upgrades.shields[0].effects.damageReduction = 1.1; },
    upgrades => { upgrades.shields[1].effects.damageReduction = 0.1; },
    upgrades => { upgrades.scanner[0].effects.clueChanceBonus = 0.7; },
    upgrades => { upgrades.hull[0].effects.fuelMaxIncrease = 100; }
  ]) {
    const invalid = structuredClone(content);
    change(invalid.upgrades);
    assert.throws(() => validateContent(invalid), /upgrades\.json/);
  }
});
