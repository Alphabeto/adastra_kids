import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { renderControls } from '../public/shared/controls.js';
import { createInitialState } from '../server/game/state.js';
import { loadContent } from '../server/game/content.js';
import { buildScreenView } from '../server/game/views.js';

function element() {
  const classes = new Set();
  return {
    children: [], attributes: {}, style: { setProperty() {} },
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener(name, callback) { this[name] = callback; }
  };
}

test('upgrade choice buttons render disabled options and send the selected ID', () => {
  const previous = globalThis.document;
  globalThis.document = { createElement: element, createElementNS: element };
  try {
    const root = element();
    const submitted = [];
    renderControls(root, [{
      type: 'choice', id: 'upgrade', options: [
        { id: 'hull_1', label: 'Casco', icon: 'gear', description: 'Más casco', detail: '80 créditos', disabled: true },
        { id: 'tank_1', label: 'Depósito', icon: 'gear', detail: '80 créditos', disabled: false }
      ]
    }], (...args) => submitted.push(args));
    const [disabled, enabled] = root.children[0].children;
    assert.equal(disabled.disabled, true);
    assert.equal(enabled.disabled, false);
    assert.equal(disabled.children[0].attributes['aria-hidden'], 'true');
    assert.match(disabled.children[0].innerHTML, /<circle/);
    assert.deepEqual(disabled.children[1].children.map(child => [child.className, child.textContent]), [
      ['control-title', 'Casco'], ['control-description', 'Más casco'], ['control-detail', '80 créditos']
    ]);
    enabled.click();
    assert.deepEqual(submitted, [['upgrade', 'tank_1']]);
  } finally {
    globalThis.document = previous;
  }
});

test('repair buttons render SVG icons and separate action, effect and price', () => {
  const previous = globalThis.document;
  globalThis.document = { createElement: element, createElementNS: element };
  try {
    const root = element();
    const submitted = [];
    renderControls(root, [{
      type: 'button', id: 'repair', label: 'Reparar casco', icon: 'tools',
      description: 'Recupera 10 de casco.', detail: '20 créditos · 10 TU'
    }], (...args) => submitted.push(args));
    const button = root.children[0].children[0];
    assert.equal(button.children[0].attributes.viewBox, '0 0 24 24');
    assert.match(button.children[0].innerHTML, /<path/);
    assert.deepEqual(button.children[1].children.map(child => [child.className, child.textContent]), [
      ['control-title', 'Reparar casco'],
      ['control-description', 'Recupera 10 de casco.'],
      ['control-detail', '20 créditos · 10 TU']
    ]);
    button.click();
    assert.deepEqual(submitted, [['repair', true]]);
  } finally {
    globalThis.document = previous;
  }
});

test('screen renders and clears the active player upgrade icons', () => {
  const nodes = new Map();
  const document = {
    body: element(),
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    addEventListener() {}
  };
  const listeners = {};
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
  const source = readFileSync(new URL('../public/screen/screen.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace("import('./space/director.js')", 'Promise.resolve(fakeDirector)');
  runInNewContext(source, {
    document, window: { location: { search: '' } }, URLSearchParams, console,
    connectSocket: () => socket, renderControls() {}, renderContentImage() {},
    fakeDirector: { mount() {}, setEnabled() {}, update() {} },
    setInterval, clearInterval, setTimeout, clearTimeout
  });
  const content = structuredClone(loadContent());
  content.upgrades.shields[0].icon = '🛡️';
  content.upgrades.scanner[1].icon = '🔍';
  const state = createInitialState(content);
  state.ship.shieldsLevel = 1;
  state.ship.scannerLevel = 2;
  listeners['screen:view'](buildScreenView(state, content));
  const icons = document.querySelector('#shipUpgrades').children;
  assert.deepEqual(Array.from(icons, icon => icon.textContent), ['🛡️ 1', '🔍 2']);
  assert.equal(icons[0].attributes['aria-label'], 'Escudo protector · nivel 1');
  assert.equal(icons[0].attributes.role, 'img');
  state.ship.shieldsLevel = 0;
  state.ship.scannerLevel = 0;
  listeners['screen:view'](buildScreenView(state, content));
  assert.equal(document.querySelector('#shipUpgrades').children.length, 0);
});
