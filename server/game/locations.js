import { createRng } from '../../shared/rng.js';
import { LOCATION_MARKER_COLORS } from '../../shared/location-colors.js';

const locationNames = {
  hielo: ['Cresta Glacial', 'Lago Espejado', 'Cañón de Escarcha'],
  selva: ['Claro Esmeralda', 'Arboleda Elevada', 'Cascada Luminosa'],
  cuevas_cristal: ['Aguja Cristalina', 'Caverna Violeta', 'Arco Resonante'],
  desierto_dos_soles: ['Duna Gemela', 'Meseta Solar', 'Valle de Cobre'],
  chatarreria: ['Patio de Chatarra', 'Torre de Piezas', 'Cráter Mecánico'],
  luna_caramelo: ['Colina de Caramelo', 'Bosque Esponjoso', 'Lago de Azúcar']
};

// DEPRECATED: remove at end of stage 5
export function getPlanetLocations(seed, planet) {
  if (!planet?.id || !planet?.biomeId) throw new TypeError('A planet with an id and biomeId is required.');
  const random = createRng(`${seed}:${planet.id}:locations`);
  const names = locationNames[planet.biomeId] || ['Mirador', 'Formación Rocosa', 'Valle'];
  return names.map((name, index) => {
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * 0.82;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    return {
      id: `location-${index + 1}`,
      name,
      color: LOCATION_MARKER_COLORS[index % LOCATION_MARKER_COLORS.length],
      surface: { x, y, z: Math.sqrt(1 - distance * distance) }
    };
  });
}
