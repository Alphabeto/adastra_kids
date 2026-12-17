const categories = {
  item: { directory: 'item', fallback: '/img/fallbacks/item.svg' },
  encounter: { directory: 'encounter', fallback: '/img/fallbacks/encounter.svg' },
  npc: { directory: 'npc', fallback: '/img/fallbacks/npc.svg' },
  riddle: { directory: 'riddle', fallback: '/img/fallbacks/riddle.svg' },
  location: { directory: 'locations', fallback: '/img/locations/aurora.jpg' },
  room: { directory: 'room', fallback: '/img/fallbacks/room.svg' }
};

const locationTypeImages = {
  orbit: ['/img/locations/orbit.jpeg'],
  city: ['/img/locations/city001.jpg', '/img/locations/city002.jpg'],
  forest: ['/img/locations/forest.png', '/img/locations/jungle1.jpg'],
  sea: ['/img/locations/pegasus.jpeg']
};

const locationImageFiles = {
  aurora: '/img/locations/aurora.jpg',
  city001: '/img/locations/city001.jpg',
  city002: '/img/locations/city002.jpg',
  forest: '/img/locations/forest.png',
  jungle1: '/img/locations/jungle1.jpg',
  orbit: '/img/locations/orbit.jpeg',
  pegasus: '/img/locations/pegasus.jpeg'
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
    const explicitImage = visual.image.startsWith('/img/')
      ? visual.image
      : locationImageFiles[visual.image];
    if (/^\/img\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp|svg)$/i.test(explicitImage || '')) {
      image = explicitImage;
    }
  }
  if (!image && visual.category === 'location') {
    const type = String(visual.locationType || '').toLowerCase();
    const options = locationTypeImages[type];
    if (options?.length) {
      image = options[stableLocationIndex(visual.id, options.length)];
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
