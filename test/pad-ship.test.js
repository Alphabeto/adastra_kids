import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('pad ship page follows server resources and returns to the controls', () => {
  function element(tag = 'div') {
    return {
      tag, children: [], attributes: {}, hidden: false, className: '',
      style: { setProperty(key, value) { this[key] = value; } },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute(key, value) { this.attributes[key] = value; },
      removeAttribute(key) { delete this.attributes[key]; },
      addEventListener(name, callback) { this[name] = callback; },
      querySelector(selector) {
        const matches = child => selector.startsWith('.')
          ? child.className?.split(' ').includes(selector.slice(1))
          : child.tag === selector;
        const search = node => {
          for (const child of node.children || []) {
            if (matches(child)) return child;
            const result = search(child);
            if (result) return result;
          }
          return null;
        };
        return search(this);
      }
    };
  }
  const nodes = new Map();
  const document = {
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, element());
      return nodes.get(selector);
    },
    createElement: element,
    createTextNode(text) { return { textContent: text }; }
  };
  document.querySelector('#headerPoints').append(element('strong'));
  document.querySelector('#headerCredits').append(element('strong'));
  const listeners = {};
  const socket = { on(name, callback) { listeners[name] = callback; }, emit() {} };
  const source = readFileSync(new URL('../public/pad/pad.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '');
  runInNewContext(source, {
    document, window: { io() {} }, navigator: {},
    connectSocket: () => socket, renderControls() {},
    localStorage: { getItem: () => 'token', setItem() {} },
    requestAnimationFrame: callback => callback(), setTimeout, clearTimeout, console,
    setInterval() {}
  });
  const resources = {
    timeUnits: 500, maxTimeUnits: 1000, health: 100, maxHealth: 100,
    hull: 70, hullMax: 100, fuel: 4, maxFuel: 6, credits: 5,
    engineLevel: 0, engineMaxLevel: 3, shipImage: '/img/ship/ship1.png'
  };
  const update = values => listeners['pad:view']({
    prompt: '', controls: [], character: { name: 'Leia', image: '/img/character/leia.jpg' },
    resources: { ...resources, ...values }
  });
  update({ artifactScore: 42 });
  const meters = document.querySelector('#playerResources').children.slice(0, 4);
  assert.deepEqual(meters.map(meter => meter.className), [
    'tu-meter time-meter', 'tu-meter hull-meter', 'tu-meter health-meter', 'tu-meter fuel-meter'
  ]);
  assert.equal(document.querySelector('#headerCredits').querySelector('strong').textContent, '5');
  assert.equal(document.querySelector('#headerPoints').querySelector('strong').textContent, '42');
  assert.equal(document.querySelector('#playerResources').children.length, 4);
  assert.equal(document.querySelector('#headerShipImage').src, resources.shipImage);
  document.querySelector('#shipSummary').click();
  assert.equal(document.querySelector('#shipPage').hidden, false);
  assert.equal(document.querySelector('#playerResources').hidden, true);
  assert.equal(document.querySelector('#controls').hidden, true);
  const stats = document.querySelector('#shipStats');
  assert.equal(stats.children[2].attributes['aria-valuenow'], '1');
  assert.deepEqual(stats.children[2].children[1].children.map(segment => segment.className), [
    'engine-segment filled', 'engine-segment', 'engine-segment'
  ]);
  update({ engineLevel: 3, hull: 35, credits: 9 });
  assert.equal(document.querySelector('#headerCredits').querySelector('strong').textContent, '9');
  assert.equal(stats.children[0].attributes['aria-valuenow'], '35');
  assert.equal(stats.children[2].attributes['aria-valuenow'], '3');
  assert.equal(stats.children[2].children[1].children.filter(segment => segment.className.includes('filled')).length, 3);
  assert.equal(stats.children[3].textContent, 'Créditos: 9');
  document.querySelector('#characterClose').click();
  assert.equal(document.querySelector('#shipPage').hidden, true);
  assert.equal(document.querySelector('#controls').hidden, false);
  assert.equal(document.querySelector('#playerResources').hidden, false);

  const quest = {
    title: 'El relevo', hint: 'Busca en el puerto.', completed: 1, total: 3, turnsRemaining: 2,
    clues: [{ hint: 'Visita la ciudad.', text: 'Recibiste una carta.' }], items: ['Carta'],
    reward: { score: 25, credits: 10 }, penalty: { score: 5, credits: 2, health: 1 }
  };
  listeners['pad:view']({ prompt: '', controls: [], character: { name: 'Leia', image: '/leia.jpg' }, resources, sideQuest: quest });
  assert.equal(document.querySelector('#questSummary').hidden, false);
  document.querySelector('#questSummary').click();
  assert.equal(document.querySelector('#questPage').hidden, false);
  assert.equal(document.querySelector('#questTitle').textContent, 'El relevo');
  assert.match(document.querySelector('#questProgress').textContent, /1\/3.*Turnos restantes: 2/);
  assert.match(document.querySelector('#questClues').children[0].textContent, /Recibiste una carta/);
  assert.equal(document.querySelector('#questItems').textContent, 'Carta');
  assert.match(document.querySelector('#questReward').textContent, /25 puntos/);
  assert.match(document.querySelector('#questPenalty').textContent, /5 puntos/);
  update({});
  assert.equal(document.querySelector('#questPage').hidden, true);
  assert.equal(document.querySelector('#questSummary').hidden, true);
  assert.equal(document.querySelector('#controls').hidden, false);
});

test('pad displays credits and points together with accessible SVG icons', () => {
  const html = readFileSync(new URL('../public/pad/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="headerResources"|Estrellas:|Piezas:|Objetos:/);
  assert.match(html, /id="headerCredits"[^>]*aria-label="Créditos"[^>]*>[\s\S]*?<svg/);
  assert.match(html, /id="headerPoints"[^>]*aria-label="Puntos"[^>]*>[\s\S]*?<svg/);
  assert.ok(html.indexOf('id="headerCredits"') < html.indexOf('id="headerPoints"'));
});

test('screen displays fuel as a meter and credits and points with accessible SVG icons', () => {
  const html = readFileSync(new URL('../public/screen/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="fuelMeter"[^>]*role="meter"/);
  assert.match(html, /id="screenCredits"[^>]*aria-label="Créditos"[^>]*>[\s\S]*?<svg/);
  assert.match(html, /id="screenPoints"[^>]*aria-label="Puntos"[^>]*>[\s\S]*?<svg/);
  assert.doesNotMatch(html, /id="gameDay"|Día de juego/);
});
