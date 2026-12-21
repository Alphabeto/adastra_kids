import test from 'node:test';
import assert from 'node:assert/strict';
import { contentImageSources, renderContentImage } from '../public/shared/content-images.js';

function imageElement() {
  const attributes = {};
  return {
    dataset: {},
    hidden: true,
    set src(value) { attributes.src = value; },
    getAttribute(name) { return attributes[name] ?? null; },
    removeAttribute(name) { delete attributes[name]; }
  };
}

test('categories resolve IDs, explicit artwork and default fallbacks', () => {
  const fallbacks = {
    item: '/img/item/default.jpg',
    encounter: '/img/encounter/default.jpg',
    npc: '/img/npc/default.jpg',
    riddle: '/img/riddle/default.jpg',
    location: '/img/locations/aurora.jpg',
    room: '/img/room/default.jpg'
  };
  for (const [category, directory] of Object.entries({
    item: 'item', encounter: 'encounter', npc: 'npc', riddle: 'riddle',
    location: 'locations', room: 'room'
  })) {
    const sources = contentImageSources({ category, id: 'example' });
    assert.equal(
      sources.primary,
      category === 'location' ? '/img/locations/aurora.jpg'
        : category === 'encounter' ? '/img/encounter/default.jpg'
          : `/img/${directory}/example.png`
    );
    assert.equal(sources.fallback, fallbacks[category]);
    assert.equal(contentImageSources({ category }).primary, sources.fallback);
  }
  assert.equal(contentImageSources({ category: 'item', id: 'foo', image: '/img/item/blue_orb.png' }).primary, '/img/item/blue_orb.png');
  assert.equal(contentImageSources({ category: 'location', id: 17, image: '/img/locations/city001.jpg' }).primary, '/img/locations/city001.jpg');
  assert.equal(contentImageSources({ category: 'location', id: 1508 }).primary, '/img/locations/aurora.jpg');
  assert.equal(contentImageSources({ category: 'location', id: 1996, image: 'aurora' }).primary, '/img/locations/aurora.jpg');
  assert.equal(contentImageSources({ category: 'location', id: 1997, image: 'pegasus' }).primary, '/img/locations/pegasus.jpeg');
  assert.equal(contentImageSources({ category: 'location', id: 1, locationType: 'Orbit' }).primary, '/img/locations/orbit.jpeg');
  assert.ok(['/img/locations/city001.jpg', '/img/locations/city002.jpg'].includes(
    contentImageSources({ category: 'location', id: 2, locationType: 'city' }).primary
  ));
  assert.ok(['/img/locations/forest.png', '/img/locations/jungle1.jpg'].includes(
    contentImageSources({ category: 'location', id: 3, locationType: 'forest' }).primary
  ));
  assert.equal(contentImageSources({ category: 'item', id: '../bad', image: '/img/../private.png' }).primary, '/img/item/default.jpg');
  assert.equal(contentImageSources({ category: 'encounter', id: 'desvio_espacial', image: 'averia_motor.png' }).primary, '/img/encounter/averia_motor.png');
  assert.equal(contentImageSources({ category: 'encounter', id: 'meteoritos' }).primary, '/img/encounter/default.jpg');
  assert.equal(contentImageSources({ category: 'encounter', id: 'meteoritos', image: '../private.png' }).primary, '/img/encounter/default.jpg');
  assert.equal(contentImageSources({ category: 'unknown' }), null);
});

test('broken images fall back, recover after changes, and hide if the fallback also fails', () => {
  const image = imageElement();
  renderContentImage(image, { category: 'item', id: 'first' });
  assert.equal(image.getAttribute('src'), '/img/item/first.png');
  image.onerror();
  assert.equal(image.getAttribute('src'), '/img/item/default.jpg');
  renderContentImage(image, null);
  assert.equal(image.hidden, true);
  renderContentImage(image, { category: 'item', id: 'first' });
  assert.equal(image.getAttribute('src'), '/img/item/first.png');
  renderContentImage(image, { category: 'npc', id: 'second' });
  image.onerror();
  assert.equal(image.getAttribute('src'), '/img/npc/default.jpg');
  const originalError = console.error;
  try {
    const errors = [];
    console.error = message => errors.push(message);
    image.onerror();
    assert.equal(image.hidden, true);
    assert.equal(errors.length, 1);
  } finally {
    console.error = originalError;
  }
});

test('event overrides fall back to the original encounter or NPC artwork', () => {
  for (const previous of [
    { category: 'encounter', id: 'meteoritos' },
    { category: 'npc', id: 'luma', image: '/img/character/char2.png' }
  ]) {
    const original = contentImageSources(previous);
    for (const invalid of ['', 'aurora', '/img/../private.png', 42, null]) {
      assert.deepEqual(contentImageSources({ ...previous, image: invalid, fallbackVisual: previous }), original);
    }

    const element = imageElement();
    const visual = { ...previous, image: '/img/encounter/custom.jpg', fallbackVisual: previous };
    renderContentImage(element, visual);
    assert.equal(element.getAttribute('src'), visual.image);
    element.onerror();
    assert.equal(element.getAttribute('src'), original.primary);
    element.onerror();
    assert.equal(element.getAttribute('src'), original.fallback);
  }
});
