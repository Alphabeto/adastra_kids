const categories = {
  item: { directory: 'item', fallback: '/img/fallbacks/item.svg' },
  encounter: { directory: 'encounter', fallback: '/img/fallbacks/encounter.svg' },
  npc: { directory: 'npc', fallback: '/img/fallbacks/npc.svg' },
  riddle: { directory: 'riddle', fallback: '/img/fallbacks/riddle.svg' },
  location: { directory: 'locations', fallback: '/img/locations/aurora.jpg' },
  room: { directory: 'room', fallback: '/img/fallbacks/room.svg' }
};

export function contentImageSources(visual) {
  const category = categories[visual?.category];
  if (!category) return null;
  const image = typeof visual.image === 'string' && /^\/img\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp|svg)$/i.test(visual.image)
    ? visual.image
    : null;
  const id = String(visual.id ?? '');
  const automatic = /^[\w-]+$/.test(id) ? `/img/${category.directory}/${id}.png` : null;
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
