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

  function update(camera, stars, planets, locations, visitedIds, artifactMarkers, exploration, width, height) {
    function place(label, object, verticalOffset, horizontalOffset = 0, localOffset = false) {
      if (!object || (!label.classList.contains('selected') && !label.classList.contains('path-visited'))) {
        label.hidden = true;
        return;
      }
      const position = object.getWorldPosition(new THREE.Vector3());
      if (verticalOffset !== null) {
        if (localOffset) {
          position.copy(object.localToWorld(new THREE.Vector3(0, verticalOffset, 0)));
        } else {
          position.y += verticalOffset;
        }
      }
      position.project(camera);
      const visible = position.z > -1 && position.z < 1;
      label.hidden = !visible;
      if (visible) {
        const x = (position.x * 0.5 + 0.52) * width + horizontalOffset;
        const y = (-position.y * 0.5 + 0.5) * height;
        const horizontalAnchor = horizontalOffset ? '0' : '-50%';
        label.style.transform = `translate(${horizontalAnchor}, -50%) translate(${x}px, ${y}px)`;
      }
    }

    for (const [id, label] of starLabels) {
      label.classList.toggle('artifact-found', artifactMarkers.found.systemIds.includes(id));
      label.classList.toggle('artifact-hint', artifactMarkers.hinted.systemIds?.includes(id) || false);
      label.classList.toggle('explored', exploration.systemIds.includes(id));
      place(label, stars.get(id), 0.55);
    }
    for (const [id, label] of planetLabels) {
      const object = planets.get(id);
      label.classList.toggle('visited', visitedIds.includes(id));
      label.classList.toggle('artifact-found', artifactMarkers.found.planetIds.includes(id));
      label.classList.toggle('artifact-hint', artifactMarkers.hinted.planetIds.includes(id));
      label.classList.toggle('explored', exploration.planetIds.includes(id));
      place(
        label,
        object,
        (object?.geometry?.parameters?.radius || 0.15) + 0.025,
        0,
        true
      );
    }
    for (const [id, label] of locationLabels) {
      label.classList.toggle('artifact-found', artifactMarkers.found.locationIds.includes(id));
      label.classList.toggle('artifact-hint', artifactMarkers.hinted.locationIds.includes(id));
      place(label, locations.get(id), 0, 8);
    }
  }

  function dispose() {
    for (const labels of [starLabels, planetLabels, locationLabels]) {
      for (const label of labels.values()) label.remove();
      labels.clear();
    }
  }

  return { setSelection, update, dispose };
}
