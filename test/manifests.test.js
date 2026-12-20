import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('screen and pad provide separate standalone apps with usable icons', () => {
  const ids = new Set();
  for (const view of ['screen', 'pad']) {
    const html = readFileSync(new URL(`../public/${view}/index.html`, import.meta.url), 'utf8');
    const manifestPath = `/${view}/manifest.json`;
    assert.ok(html.includes(`rel="manifest" href="${manifestPath}"`));

    const manifest = JSON.parse(readFileSync(new URL(`../public${manifestPath}`, import.meta.url), 'utf8'));
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, `/${view}/`);
    assert.equal(manifest.scope, `/${view}/`);
    assert.ok(manifest.id);
    ids.add(manifest.id);
    for (const size of [192, 512]) {
      const icon = manifest.icons.find(entry => entry.sizes === `${size}x${size}` && entry.type === 'image/png');
      assert.ok(icon);
      const image = readFileSync(new URL(`../public${icon.src}`, import.meta.url));
      assert.equal(image.readUInt32BE(16), size);
      assert.equal(image.readUInt32BE(20), size);
    }
  }
  assert.equal(ids.size, 2);
});
