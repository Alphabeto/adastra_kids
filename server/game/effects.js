import { randomInt } from 'node:crypto';

export const EFFECT_NAMES = new Set([
  'hull',
  'health',
  'timeUnits',
  'fuel',
  'credits',
  'stars',
  'score',
  'giveItem',
  'removeItem',
  'giveQuestItem',
  'takeQuestItem',
  'setFlag',
  'clearFlag',
  'missionProgress',
  'status',
  'narrate',
  'unlockHotspot',
  'revealHotspot',
  'completeLocation',
  'clearPlanet',
  'referral',
  'goTo'
]);

export function validateEffect(effect, label = 'effect') {
  if (!effect || typeof effect !== 'object' || Array.isArray(effect)) {
    throw new Error(`${label} debe ser un objeto.`);
  }
  if (!Object.hasOwn(effect, 'do') || typeof effect.do !== 'string') {
    throw new Error(`${label} debe tener el campo "do" como texto.`);
  }
  if (!EFFECT_NAMES.has(effect.do)) throw new Error(`Efecto desconocido "${effect.do}" en ${label}.`);
  if (['giveQuestItem', 'takeQuestItem'].includes(effect.do)
    && typeof effect.itemId !== 'string') {
    throw new Error(`${label}.itemId debe ser texto.`);
  }
  const healthRange = effect.do === 'health' && (Object.hasOwn(effect, 'minDelta') || Object.hasOwn(effect, 'maxDelta'));
  if (healthRange && (Object.hasOwn(effect, 'delta')
    || !Number.isSafeInteger(effect.minDelta) || !Number.isSafeInteger(effect.maxDelta)
    || effect.minDelta > effect.maxDelta || effect.maxDelta >= 281474976710655
    || effect.maxDelta - effect.minDelta >= 281474976710655)) {
    throw new Error(`${label} debe tener un rango de salud entero válido, sin delta.`);
  }
  const shipResource = ['hull', 'fuel', 'credits'].includes(effect.do);
  if (effect.do === 'score' && !Number.isSafeInteger(effect.delta)) {
    throw new Error(`${label}.delta debe ser un entero válido.`);
  }
  if (!healthRange && ['hull', 'health', 'timeUnits', 'fuel', 'credits', 'stars', 'score'].includes(effect.do)
    && (shipResource
      ? typeof effect.delta !== 'number' || !Number.isFinite(effect.delta)
      : !Number.isFinite(Number(effect.delta)))) {
    throw new Error(`${label}.delta debe ser numérico.`);
  }
  return true;
}

function cloneState(state) {
  return {
    ...state,
    ship: { ...state.ship },
    inventory: [...(state.inventory || [])],
    sideQuestItems: [...(state.sideQuestItems || [])],
    flags: { ...(state.flags || {}) },
    missionProgress: { ...(state.missionProgress || {}) },
    statuses: { ...(state.statuses || {}) },
    unlockedHotspots: [...(state.unlockedHotspots || [])],
    revealedHotspots: [...(state.revealedHotspots || [])],
    completedLocations: [...(state.completedLocations || [])],
    clearedPlanets: [...(state.clearedPlanets || [])],
    fx: [...(state.fx || [])]
  };
}

function replaceSlots(values, itemId) {
  return values.includes(itemId) ? values : [...values, itemId];
}

export function applyEffects(state, effects, ctx = {}) {
  validateEffectList(effects);
  let next = cloneState(state);
  const fx = [];
  const slots = ctx.cargoSlots ?? state.cargoSlots ?? 6;
  const narrate = ctx.narrate || ((text) => String(text)
    .replaceAll('{player}', ctx.player ?? '')
    .replaceAll('{planet}', ctx.planet ?? '')
    .replaceAll('{location}', ctx.location ?? ''));

  for (const effect of effects) {
    switch (effect.do) {
      case 'hull': {
        const delta = Number(effect.delta);
        if (!Number.isFinite(delta)) throw new Error('hull.delta debe ser numérico.');
        next.ship.hull = Math.max(0, Math.min(next.ship.hullMax, next.ship.hull + delta));
        break;
      }
      case 'health': {
        const maxHealth = Math.min(100, ctx.maxHealth ?? state.maxHealth ?? 100);
        const delta = Object.hasOwn(effect, 'minDelta')
          ? (ctx.randomInt || randomInt)(effect.minDelta, effect.maxDelta + 1)
          : Number(effect.delta);
        if (!Number.isFinite(delta)) throw new Error('health.delta debe ser numérico.');
        const previousHealth = next.health ?? maxHealth;
        next.health = Math.max(0, Math.min(maxHealth, (next.health ?? maxHealth) + delta));
        fx.push({
          type: 'health_changed',
          delta: next.health - previousHealth,
          ...(delta > 0 && previousHealth === maxHealth ? { healingAtFullHealth: true } : {})
        });
        break;
      }
      case 'timeUnits': {
        const delta = Number(effect.delta);
        if (!Number.isFinite(delta)) throw new Error('timeUnits.delta debe ser numérico.');
        next.timeUnits = Math.max(0, Math.min(ctx.maxTimeUnits ?? Number.MAX_SAFE_INTEGER, (next.timeUnits ?? 0) + delta));
        break;
      }
      case 'fuel': {
        const delta = Number(effect.delta);
        if (!Number.isFinite(delta)) throw new Error('fuel.delta debe ser numérico.');
        next.fuel = Math.max(0, Math.min(next.ship.fuelMax, (next.fuel ?? 0) + delta));
        break;
      }
      case 'credits': {
        next.ship.credits = Math.max(0, next.ship.credits + effect.delta);
        break;
      }
      case 'stars': {
        const delta = Number(effect.delta);
        if (!Number.isFinite(delta)) throw new Error('stars.delta debe ser numérico.');
        next.stars = (next.stars ?? 0) + delta;
        break;
      }
      case 'score': {
        const previous = next.artifactScore ?? 0;
        const score = Math.max(0, previous + effect.delta);
        if (!Number.isSafeInteger(score)) throw new RangeError('La puntuación supera el máximo permitido.');
        next.artifactScore = score;
        fx.push({ type: 'score_changed', delta: score - previous });
        break;
      }
      case 'giveItem': {
        if (typeof effect.itemId !== 'string') throw new Error('giveItem.itemId debe ser texto.');
        if (next.inventory.includes(effect.itemId)) break;
        if (next.inventory.length >= slots) {
          next.interaction = {
            type: 'drop_item',
            itemId: effect.itemId,
            prompt: 'La bodega está llena. Elige un objeto para dejar.'
          };
          fx.push({ type: 'inventory_full', itemId: effect.itemId });
          break;
        }
        next.inventory = [...next.inventory, effect.itemId];
        fx.push({ type: 'item_gained', itemId: effect.itemId });
        break;
      }
      case 'removeItem':
        if (typeof effect.itemId !== 'string') throw new Error('removeItem.itemId debe ser texto.');
        next.inventory = next.inventory.filter(itemId => itemId !== effect.itemId);
        break;
      case 'giveQuestItem': {
        if (typeof effect.itemId !== 'string') throw new Error('giveQuestItem.itemId debe ser texto.');
        next.sideQuestItems = [...(next.sideQuestItems || [])];
        if (!next.sideQuestItems.includes(effect.itemId)) next.sideQuestItems.push(effect.itemId);
        fx.push({ type: 'quest_item_gained', itemId: effect.itemId });
        break;
      }
      case 'takeQuestItem': {
        if (typeof effect.itemId !== 'string') throw new Error('takeQuestItem.itemId debe ser texto.');
        next.sideQuestItems = (next.sideQuestItems || []).filter(itemId => itemId !== effect.itemId);
        fx.push({ type: 'quest_item_removed', itemId: effect.itemId });
        break;
      }
      case 'setFlag':
        if (typeof effect.key !== 'string') throw new Error('setFlag.key debe ser texto.');
        next.flags[effect.key] = Object.hasOwn(effect, 'value') ? effect.value : true;
        break;
      case 'clearFlag':
        if (typeof effect.key !== 'string') throw new Error('clearFlag.key debe ser texto.');
        delete next.flags[effect.key];
        break;
      case 'missionProgress': {
        if (typeof effect.key !== 'string') throw new Error('missionProgress.key debe ser texto.');
        if (Object.hasOwn(effect, 'value')) next.missionProgress[effect.key] = effect.value;
        else {
          const delta = Number(effect.delta);
          if (!Number.isFinite(delta)) throw new Error('missionProgress.delta debe ser numérico.');
          next.missionProgress[effect.key] = (Number(next.missionProgress[effect.key]) || 0) + delta;
        }
        break;
      }
      case 'status':
        if (typeof effect.target !== 'string' || !['active', 'all'].includes(effect.target)) {
          throw new Error('status.target debe ser "active" o "all".');
        }
        if (typeof effect.name !== 'string') throw new Error('status.name debe ser texto.');
        next.statuses = { ...next.statuses, [effect.name]: { target: effect.target } };
        break;
      case 'narrate': {
        if (typeof effect.text !== 'string') throw new Error('narrate.text debe ser texto.');
        const text = narrate(effect.text);
        next.storyNarration = text;
        fx.push({ type: 'narration', text });
        break;
      }
      case 'unlockHotspot':
        if (typeof effect.hotspotId !== 'string') throw new Error('unlockHotspot.hotspotId debe ser texto.');
        next.unlockedHotspots = replaceSlots(next.unlockedHotspots, effect.hotspotId);
        break;
      case 'revealHotspot':
        if (typeof effect.hotspotId !== 'string') throw new Error('revealHotspot.hotspotId debe ser texto.');
        next.revealedHotspots = replaceSlots(next.revealedHotspots, effect.hotspotId);
        break;
      case 'completeLocation':
        if (typeof effect.locationId !== 'string') throw new Error('completeLocation.locationId debe ser texto.');
        next.completedLocations = replaceSlots(next.completedLocations, effect.locationId);
        break;
      case 'clearPlanet':
        if (typeof effect.planetId !== 'string') throw new Error('clearPlanet.planetId debe ser texto.');
        next.clearedPlanets = replaceSlots(next.clearedPlanets, effect.planetId);
        break;
      case 'referral': {
        const content = ctx.content;
        if (!content) throw new Error('referral requiere el contenido del juego.');
        const clue = [...content.clues].sort((a, b) => a.order - b.order).find(entry => (
          !next.resolvedKeyEvents.includes(`clue:${entry.id}`)
          && !next.collectedArtifacts.includes(entry.artifactId)
        ));
        if (!clue) {
          fx.push({ type: 'referral', text: 'No quedan pistas pendientes.' });
          break;
        }
        const placement = next.keyEventAssignments.find(entry => entry.id === `clue:${clue.id}`);
        const npc = content.npcs.find(entry => entry.id === clue.npcId);
        const planet = next.galaxy?.planets.find(entry => entry.id === placement?.planetId);
        const location = planet?.locations.find(entry => entry.id === placement?.locationId);
        if (!placement || !npc || !planet || !location) throw new Error('No se pudo encontrar al informante de la pista.');
        const hops = next.referralHops?.[clue.id] ?? 0;
        next.referralHops = { ...next.referralHops, [clue.id]: Math.min(2, hops + 1) };
        next.referredClues = replaceSlots(next.referredClues || [], clue.id);
        let text;
        if (next.currentLocationId === placement.locationId && next.site?.locationId === placement.locationId) {
          const holder = Object.entries(next.site.occupants).find(([, entries]) => (
            entries.some(entry => entry.content?.keyEventId === placement.id)
          ));
          const place = next.site.places.find(entry => entry.id === holder?.[0]);
          if (!place) throw new Error('No se pudo encontrar el lugar del informante.');
          next.revealedHiddenPlaces = replaceSlots(next.revealedHiddenPlaces || [], place.id);
          const name = place.name.replaceAll('{planet}', planet.name).replaceAll('{location}', location.name);
          text = `Pregunta por ${npc.name} en ${name}.`;
        } else {
          text = `Pregunta por ${npc.name} en ${location.name}, en ${planet.name}.`;
        }
        fx.push({ type: 'referral', clueId: clue.id, text });
        break;
      }
      case 'goTo':
        if (typeof effect.locationId !== 'string') throw new Error('goTo.locationId debe ser texto.');
        next.selectedLocationId = effect.locationId;
        next.currentLocationId = effect.locationId;
        break;
    }
  }

  delete next.fx;
  return { state: next, fx };
}

export function validateEffectList(effects, label = 'effects') {
  if (!Array.isArray(effects)) throw new Error(`${label} debe ser una lista.`);
  effects.forEach((effect, index) => validateEffect(effect, `${label}[${index}]`));
  return true;
}
