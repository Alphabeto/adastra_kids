const locationImagesRoot = '/img/locations/';
const encounterImagesRoot = '/img/encounter/';
const locationTypeImages = {
  orbit: ['orbit.jpeg', 'orbit2.jpg', 'orbit3.jpg', 'orbit4.jpg'],
  city: ['city001.jpg', 'city002.jpg', 'city003.jpg', 'city004.jpg', 'city005.jpg', 'city006.jpg'],
  forest: ['forest.png', 'forest1.jpg', 'jungle1.jpg'],
  sea: ['sea1.jpg', 'sea2.jpg', 'sea3.jpg', 'sea4.jpg'],
  mountain: ['mountain1.jpg', 'mountain2.jpg'],
  aurora: ['aurora.jpg'],
  pegasus: ['pegasus.jpeg']
};

const categories = {
  item: { directory: 'item', fallback: '/img/item/default.jpg' },
  encounter: { directory: 'encounter', fallback: `${encounterImagesRoot}default.jpg` },
  npc: { directory: 'npc', fallback: '/img/npc/default.jpg' },
  riddle: { directory: 'riddle', fallback: '/img/riddle/default.jpg' },
  location: { directory: 'locations', fallback: `${locationImagesRoot}${locationTypeImages.aurora[0]}` },
  room: { directory: 'room', fallback: '/img/room/default.jpg' }
};

function stableLocationIndex(value, length) {
  const text = String(value ?? '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash * 31) + text.charCodeAt(index)) >>> 0;
  }
  return hash % length;
}

export function contentImageSources(visual) {
  const category = categories[visual?.category];
  if (!category) return null;
  let image = null;
  if (typeof visual.image === 'string') {
    const locationImage = Object.values(locationTypeImages)
      .flat()
      .find(file => file === visual.image || file.slice(0, file.lastIndexOf('.')) === visual.image);
    const explicitImage = visual.image.startsWith('/img/')
      ? visual.image
      : visual.category === 'encounter' && /^[\w-]+\.(?:png|jpe?g|webp|svg)$/i.test(visual.image)
        ? `${encounterImagesRoot}${visual.image}`
        : locationImage ? `${locationImagesRoot}${locationImage}` : null;
    if (/^\/img\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp|svg)$/i.test(explicitImage || '')) {
      image = explicitImage;
    }
  }
  if (!image && visual.category === 'location') {
    const type = String(visual.locationType || '').toLowerCase();
    const options = locationTypeImages[type];
    if (options?.length) {
      image = `${locationImagesRoot}${options[stableLocationIndex(visual.id, options.length)]}`;
    }
  }
  const id = String(visual.id ?? '');
  const automatic = visual.category === 'location' || visual.category === 'encounter'
    ? null
    : /^[\w-]+$/.test(id) ? `/img/${category.directory}/${id}.png` : null;
  if (visual.fallbackVisual) {
    const previous = contentImageSources(visual.fallbackVisual);
    if (previous) {
      const encounterFilename = visual.category === 'encounter'
        && /^[\w-]+\.(?:png|jpe?g|webp|svg)$/i.test(visual.image || '');
      if (!image || typeof visual.image !== 'string' || (!visual.image.startsWith('/img/') && !encounterFilename)) return previous;
      return { primary: image, fallback: previous.primary, finalFallback: previous.fallback };
    }
  }
  return { primary: image || automatic || category.fallback, fallback: category.fallback };
}

export function renderContentImage(element, visual) {
  const sources = contentImageSources(visual);
  if (!sources) {
    element.hidden = true;
    element.onerror = null;
    element.removeAttribute('src');
    delete element.dataset.imageKey;
    return;
  }
  const candidates = [...new Set([sources.primary, sources.fallback, sources.finalFallback].filter(Boolean))];
  const key = candidates.join('|');
  if (element.dataset.imageKey === key) return;
  element.hidden = false;
  element.dataset.imageKey = key;
  let index = 0;
  element.onerror = () => {
    if (index + 1 < candidates.length) {
      index += 1;
      element.src = candidates[index];
    } else {
      element.hidden = true;
      console.error(`Could not load content image fallback: ${candidates[index]}`);
    }
  };
  element.src = sources.primary;
}
