import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

test('categories resolve IDs, explicit artwork and existing fallbacks', () => {
  for (const [category, directory] of Object.entries({
    item: 'item', encounter: 'encounter', npc: 'npc', riddle: 'riddle',
    location: 'locations', room: 'room'
  })) {
    const sources = contentImageSources({ category, id: 'example' });
    assert.equal(
      sources.primary,
      category === 'location' ? '/img/locations/aurora.jpg' : `/img/${directory}/example.png`
    );
    assert.ok(existsSync(new URL(`../public${sources.fallback}`, import.meta.url)), category);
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
  assert.equal(contentImageSources({ category: 'item', id: '../bad', image: '/img/../private.png' }).primary, '/img/fallbacks/item.svg');
  assert.equal(contentImageSources({ category: 'unknown' }), null);
});

test('broken images fall back, recover after changes, and hide if the fallback also fails', () => {
  const image = imageElement();
  renderContentImage(image, { category: 'item', id: 'first' });
  assert.equal(image.getAttribute('src'), '/img/item/first.png');
  image.onerror();
  assert.equal(image.getAttribute('src'), '/img/fallbacks/item.svg');
  renderContentImage(image, null);
  assert.equal(image.hidden, true);
  renderContentImage(image, { category: 'item', id: 'first' });
  assert.equal(image.getAttribute('src'), '/img/item/first.png');
  renderContentImage(image, { category: 'npc', id: 'second' });
  image.onerror();
  assert.equal(image.getAttribute('src'), '/img/fallbacks/npc.svg');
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
