import * as THREE from 'three';

function createLabel(container, className, id, text) {
  const label = document.createElement('div');
  label.className = className;
  label.textContent = text;
  label.dataset.mapId = String(id);
  label.hidden = true;
  container.append(label);
  return label;
}

export function createLabels(container, galaxy) {
  const starLabels = new Map();
  const planetLabels = new Map();
  const locationLabels = new Map();
  for (const system of galaxy.systems) {
    starLabels.set(system.id, createLabel(container, 'map-label system-label', system.id, system.name));
    for (const planet of system.planets) {
      planetLabels.set(planet.id, createLabel(
        container,
        'map-label planet-label',
        planet.id,
        planet.name
      ));
      for (const location of planet.locations) {
        locationLabels.set(location.id, createLabel(
          container,
          'map-label location-label',
          location.id,
          location.name
        ));
      }
    }
  }

  function setSelection(level, selectedSystemId, selectedPlanetId, selectedLocationId, pathStars = null) {
    currentLevel = level;
    const visitedStars = pathStars && new Set(pathStars);
    for (const [id, label] of starLabels) {
      const onPath = level === 'system' && Boolean(visitedStars?.has(id));
      const selected = level === 'system' && !visitedStars && id === selectedSystemId;
      label.classList.toggle('selected', selected);
      label.classList.toggle('path-visited', onPath);
      if (!selected && !onPath) label.hidden = true;
    }
    for (const [id, label] of planetLabels) {
      const selected = level === 'planet' && id === selectedPlanetId;
      label.classList.toggle('selected', selected);
      if (!selected) label.hidden = true;
    }
    for (const [id, label] of locationLabels) {
      const selected = level === 'location' && id === selectedLocationId;
      label.classList.toggle('selected', selected);
      if (!selected) label.hidden = true;
    }
  }

  const markerRows = new Map();
  const questRows = new Map();
  function getMarkerRow(key) {
    let row = markerRows.get(key);
    if (!row) {
      row = document.createElement('div');
      row.className = 'player-markers';
      row.hidden = true;
      container.append(row);
      markerRows.set(key, row);
    }
    return row;
  }

  let currentLevel = null;

  function placeMarkers(key, anchor, players, side) {
    if (!anchor || !players.length) {
      const existing = markerRows.get(key);
      if (existing) existing.hidden = true;
      return;
    }
    const row = getMarkerRow(key);
    const signature = players.map(player => `${player.id}:${player.color}:${player.image}`).join('|');
    if (row.dataset.signature !== signature) {
      row.dataset.signature = signature;
      row.replaceChildren(...players.map(player => {
        const marker = document.createElement('img');
        marker.className = 'player-marker';
        marker.style.setProperty('--player-color', player.color || '#ffffff');
        marker.alt = player.name;
        marker.title = player.name;
        if (player.image) marker.src = player.image;
        return marker;
      }));
    }
    row.hidden = false;
    row.style.transform = side === 'left'
      ? `translate(-100%, -50%) translate(${anchor.x - 14}px, ${anchor.y}px)`
      : `translate(-50%, 0) translate(${anchor.x}px, ${anchor.y + 18}px)`;
  }

  function update(camera, stars, planets, locations, visitedIds, artifactMarkers, playerMarkers, exploration, width, height, questMarkers = []) {
    function project(object, verticalOffset, horizontalOffset = 0, localOffset = false) {
      if (!object) return null;
      const position = object.getWorldPosition(new THREE.Vector3());
      if (verticalOffset !== null) {
        if (localOffset) {
          position.copy(object.localToWorld(new THREE.Vector3(0, verticalOffset, 0)));
        } else {
          position.y += verticalOffset;
        }
      }
      position.project(camera);
      if (!(position.z > -1 && position.z < 1)) return null;
      return {
        x: (position.x * 0.5 + 0.52) * width + horizontalOffset,
        y: (-position.y * 0.5 + 0.5) * height
      };
    }
    function place(label, object, verticalOffset, horizontalOffset = 0, localOffset = false) {
      const shown = label.classList.contains('selected') || label.classList.contains('path-visited');
      const anchor = shown ? project(object, verticalOffset, horizontalOffset, localOffset) : null;
      label.hidden = !anchor;
      if (anchor) {
        const horizontalAnchor = horizontalOffset ? '0' : '-50%';
        label.style.transform = `translate(${horizontalAnchor}, -50%) translate(${anchor.x}px, ${anchor.y}px)`;
      }
    }
    // Player markers do not depend on label visibility so every player shows at the current level.
    const markersAt = (level, field, id, object, verticalOffset, horizontalOffset, localOffset) => {
      const players = playerMarkers.filter(player => player[field] === id);
      const anchor = currentLevel === level && players.length
        ? project(object, verticalOffset, horizontalOffset, localOffset)
        : null;
      return [anchor, players];
    };
    const placeQuests = (level, field, id, object, offset, horizontalOffset = 0, localOffset = false) => {
      const key = `${level}:${id}`;
      const quests = currentLevel === level ? questMarkers.filter(marker => marker[field] === id) : [];
      const anchor = quests.length ? project(object, offset, horizontalOffset, localOffset) : null;
      let row = questRows.get(key);
      if (!anchor) {
        if (row) row.hidden = true;
        return;
      }
      if (!row) {
        row = document.createElement('div');
        row.className = 'quest-map-markers';
        container.append(row);
        questRows.set(key, row);
      }
      row.textContent = `${quests.some(quest => quest.type === 'available') ? '!' : ''}${quests.some(quest => quest.type === 'target') ? '◆' : ''}`;
      row.title = quests.map(quest => `${quest.type === 'available' ? 'Disponible' : 'Objetivo'}: ${quest.title}`).join(' · ');
      row.hidden = false;
      row.style.transform = `translate(-50%, -100%) translate(${anchor.x}px, ${anchor.y - 12}px)`;
    };

    for (const [id, label] of starLabels) {
      label.classList.toggle('artifact-found', artifactMarkers.found.systemIds.includes(id));
      label.classList.toggle('artifact-hint', artifactMarkers.hinted.systemIds?.includes(id) || false);
      label.classList.toggle('explored', exploration.systemIds.includes(id));
      place(label, stars.get(id), 0.55);
      const [anchor, players] = markersAt('system', 'systemId', id, stars.get(id), 0.55);
      placeMarkers(`system:${id}`, anchor && { x: anchor.x, y: anchor.y + 10 }, players);
      placeQuests('system', 'systemId', id, stars.get(id), 0.55);
    }
    for (const [id, label] of planetLabels) {
      const object = planets.get(id);
      const offset = (object?.geometry?.parameters?.radius || 0.15) + 0.025;
      label.classList.toggle('visited', visitedIds.includes(id));
      label.classList.toggle('artifact-found', artifactMarkers.found.planetIds.includes(id));
      label.classList.toggle('artifact-hint', artifactMarkers.hinted.planetIds.includes(id));
      label.classList.toggle('explored', exploration.planetIds.includes(id));
      place(label, object, offset, 0, true);
      const [anchor, players] = markersAt('planet', 'planetId', id, object, offset, 0, true);
      placeMarkers(`planet:${id}`, anchor && { x: anchor.x, y: anchor.y + 10 }, players);
      placeQuests('planet', 'planetId', id, object, offset, 0, true);
    }
    for (const [id, label] of locationLabels) {
      label.classList.toggle('artifact-found', artifactMarkers.found.locationIds.includes(id));
      label.classList.toggle('artifact-hint', artifactMarkers.hinted.locationIds.includes(id));
      place(label, locations.get(id), 0, 8);
      const [anchor, players] = markersAt('location', 'locationId', id, locations.get(id), 0, 8);
      placeMarkers(`location:${id}`, anchor, players, 'left');
      placeQuests('location', 'locationId', id, locations.get(id), 0, 8);
    }
  }
  function dispose() {
    for (const labels of [starLabels, planetLabels, locationLabels, markerRows, questRows]) {
      for (const label of labels.values()) label.remove();
      labels.clear();
    }
  }

  return { setSelection, update, dispose };
}
