const locationImagesRoot = '/img/locations/';
const locationTypeImages = {
  orbit: ['orbit.jpeg'],
  city: ['city001.jpg', 'city002.jpg'],
  forest: ['forest.png', 'jungle1.jpg'],
  sea: ['sea1.jpg'],
  mountain: ['mountain1.jpg', 'mountain2.jpg'],
  aurora: ['aurora.jpg'],
  pegasus: ['pegasus.jpeg']
};

const categories = {
  item: { directory: 'item', fallback: '/img/fallbacks/item.svg' },
  encounter: { directory: 'encounter', fallback: '/img/fallbacks/encounter.svg' },
  npc: { directory: 'npc', fallback: '/img/fallbacks/npc.svg' },
  riddle: { directory: 'riddle', fallback: '/img/fallbacks/riddle.svg' },
  location: { directory: 'locations', fallback: `${locationImagesRoot}${locationTypeImages.aurora[0]}` },
  room: { directory: 'room', fallback: '/img/fallbacks/room.svg' }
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
  const automatic = visual.category === 'location'
    ? null
    : /^[\w-]+$/.test(id) ? `/img/${category.directory}/${id}.png` : null;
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
  const key = `${sources.primary}|${sources.fallback}`;
  if (element.dataset.imageKey === key) return;
  element.hidden = false;
  element.dataset.imageKey = key;
  element.onerror = () => {
    if (element.getAttribute('src') !== sources.fallback) {
      element.src = sources.fallback;
    } else {
      element.hidden = true;
      console.error(`Could not load content image fallback: ${sources.fallback}`);
    }
  };
  element.src = sources.primary;
}
