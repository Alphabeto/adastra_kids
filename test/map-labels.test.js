import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLabels } from '../public/screen/space/labels.js';

test('completed system and planet labels stay marked alongside artifact symbols', () => {
  const previousDocument = globalThis.document;
  const elements = [];
  globalThis.document = {
    createElement() {
      const classes = new Set();
      return {
        dataset: {},
        style: {},
        classList: {
          toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
          contains(name) { return classes.has(name); }
        },
        remove() {}
      };
    }
  };
  try {
    const galaxy = { systems: [{
      id: 1, name: 'Origen', planets: [{ id: 2, name: 'Planeta', locations: [{ id: 3, name: 'Lugar' }] }]
    }] };
    const labels = createLabels({ append(element) { elements.push(element); } }, galaxy);
    const [starLabel, planetLabel] = elements;
    const star = new THREE.Object3D();
    const planet = new THREE.Object3D();
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 5;
    camera.updateMatrixWorld();
    const markers = { found: { systemIds: [1], planetIds: [2], locationIds: [] }, hinted: { planetIds: [], locationIds: [] } };
    const update = exploration => labels.update(camera, new Map([[1, star]]), new Map([[2, planet]]), new Map(), [], markers, [], exploration, 800, 600);

    labels.setSelection('system', 1, null, null);
    update({ systemIds: [1], planetIds: [2], locationIds: [3] });
    assert.equal(starLabel.hidden, false);
    assert.equal(starLabel.classList.contains('explored'), true);
    assert.equal(starLabel.classList.contains('artifact-found'), true);
    labels.setSelection('planet', 1, 2, null);
    update({ systemIds: [1], planetIds: [2], locationIds: [3] });
    assert.equal(planetLabel.hidden, false);
    assert.equal(planetLabel.classList.contains('explored'), true);
    assert.equal(planetLabel.classList.contains('artifact-found'), true);
    update({ systemIds: [], planetIds: [], locationIds: [] });
    assert.equal(planetLabel.classList.contains('explored'), false);
    labels.dispose();
  } finally {
    globalThis.document = previousDocument;
  }
});

test('route overview displays only visited star labels and restores focused label afterwards', () => {
  const previousDocument = globalThis.document;
  const elements = [];
  globalThis.document = {
    createElement() {
      const classes = new Set();
      return {
        dataset: {},
        style: {},
        classList: {
          toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
          contains(name) { return classes.has(name); }
        },
        remove() {}
      };
    }
  };
  try {
    const galaxy = { systems: [1, 2, 3].map(id => ({ id, name: `Star ${id}`, planets: [] })) };
    const labels = createLabels({ append(element) { elements.push(element); } }, galaxy);
    const stars = new Map(galaxy.systems.map(system => [system.id, new THREE.Object3D()]));
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 5;
    camera.updateMatrixWorld();
    const markers = { found: { systemIds: [], planetIds: [], locationIds: [] }, hinted: { planetIds: [], locationIds: [] } };
    const exploration = { systemIds: [], planetIds: [], locationIds: [] };
    const update = () => labels.update(camera, stars, new Map(), new Map(), [], markers, [], exploration, 800, 600);

    labels.setSelection('system', 3, null, null, [1, 2]);
    update();
    assert.deepEqual(elements.map(label => label.hidden), [false, false, true]);
    labels.setSelection('system', 3, null, null, [2]);
    update();
    assert.deepEqual(elements.map(label => label.hidden), [true, false, true]);
    labels.setSelection('system', 3, null, null, []);
    update();
    assert.deepEqual(elements.map(label => label.hidden), [true, true, true]);
    labels.setSelection('system', 3, null, null);
    update();
    assert.deepEqual(elements.map(label => label.hidden), [true, true, false]);
    labels.setSelection('planet', 3, null, null);
    update();
    assert.deepEqual(elements.map(label => label.hidden), [true, true, true]);
    labels.dispose();
  } finally {
    globalThis.document = previousDocument;
  }
});

test('quest markers appear on unselected systems, planets and locations and disappear when removed', () => {
  const previousDocument = globalThis.document;
  const elements = [];
  globalThis.document = {
    createElement() {
      const classes = new Set();
      return {
        dataset: {}, style: {},
        classList: {
          toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
          contains(name) { return classes.has(name); }
        },
        remove() {}
      };
    }
  };
  try {
    const galaxy = { systems: [{
      id: 1, name: 'Origen', planets: [{ id: 2, name: 'Planeta', locations: [{ id: 3, name: 'Lugar' }] }]
    }] };
    const labels = createLabels({ append(element) { elements.push(element); } }, galaxy);
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 5;
    camera.updateMatrixWorld();
    const stars = new Map([[1, new THREE.Object3D()]]);
    const planets = new Map([[2, new THREE.Object3D()]]);
    const locations = new Map([[3, new THREE.Object3D()]]);
    const artifacts = { found: { systemIds: [], planetIds: [], locationIds: [] }, hinted: { planetIds: [], locationIds: [] } };
    const exploration = { systemIds: [], planetIds: [], locationIds: [] };
    const questMarkers = [
      { type: 'available', title: 'Oferta', systemId: 1, planetId: 2, locationId: 3 },
      { type: 'target', title: 'Objetivo', systemId: 1, planetId: 2, locationId: 3 }
    ];
    const update = markers => labels.update(camera, stars, planets, locations, [], artifacts, [], exploration, 800, 600, markers);
    for (const level of ['system', 'planet', 'location']) {
      labels.setSelection(level, null, null, null);
      update(questMarkers);
      const visible = elements.filter(element => element.className === 'quest-map-markers' && !element.hidden);
      assert.equal(visible.length, 1);
      assert.equal(visible[0].textContent, '!◆');
      assert.match(visible[0].title, /Disponible: Oferta/);
      assert.match(visible[0].title, /Objetivo: Objetivo/);
    }
    update([]);
    assert.ok(elements.filter(element => element.className === 'quest-map-markers').every(element => element.hidden));
    labels.dispose();
  } finally {
    globalThis.document = previousDocument;
  }
});
