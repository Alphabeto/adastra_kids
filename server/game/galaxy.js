import { createRng, int, pick, shuffle } from '../../shared/rng.js';

export const MIN_PLANET_DISTANCE = 7.5;

function toRoman(value) {
  const numerals = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
  ];
  let remainder = value;
  let result = '';
  for (const [amount, numeral] of numerals) {
    while (remainder >= amount) {
      result += numeral;
      remainder -= amount;
    }
  }
  return result;
}

function uniqueNames(random, entries, count) {
  if (!entries.length) throw new RangeError('Galaxy name lists must not be empty.');
  const names = shuffle(random, entries);
  return Array.from({ length: count }, (_, index) => {
    const source = names[index % names.length];
    const entry = typeof source === 'string' ? { name: source } : { ...source };
    if (index >= names.length) entry.name = `${entry.name} ${toRoman(Math.floor(index / names.length) + 1)}`;
    return entry;
  });
}

function makePosition(index, total, decorative) {
  return {
    x: (index - (total - 1) / 2) * MIN_PLANET_DISTANCE,
    y: Math.sin(index * 1.13) * 2.2,
    z: Math.cos(index * 0.79) * 2.8 - (decorative ? 18 : 0)
  };
}

export function generateGalaxy(seed, names, { planetCount, biomes }) {
  if (!Number.isInteger(planetCount) || planetCount < 1) {
    throw new RangeError('planetCount must be a positive integer.');
  }
  if (planetCount > biomes.length) {
    throw new RangeError('planetCount cannot exceed the number of unique biomes.');
  }
  const random = createRng(seed);
  const decorativeCount = int(random, 3, 5);
  const totalCount = planetCount + decorativeCount;
  const unusedNames = shuffle(random, names.planetNames).map(entry => typeof entry === 'string' ? { name: entry } : { ...entry });
  const playableBiomes = shuffle(random, biomes).slice(0, planetCount);
  const decorativeBiomes = shuffle(random, biomes);
  const usedNames = new Set();
  const namedPlanets = [];
  function takePlanetName(preferredBiome) {
    let nameIndex = unusedNames.findIndex(entry => entry.biome === preferredBiome);
    if (nameIndex < 0) nameIndex = unusedNames.findIndex(entry => !entry.biome);
    if (nameIndex < 0 && unusedNames.length) nameIndex = 0;
    let entry = nameIndex >= 0
      ? unusedNames.splice(nameIndex, 1)[0]
      : names.planetNames[namedPlanets.length % names.planetNames.length];
    if (typeof entry === 'string') entry = { name: entry };
    const normalizedName = entry.name.trim().toLocaleLowerCase('es');
    if (usedNames.has(normalizedName)) {
      entry.name = `${entry.name} ${toRoman(namedPlanets.length + 1)}`;
    }
    usedNames.add(entry.name.trim().toLocaleLowerCase('es'));
    return entry;
  }
  for (const biome of playableBiomes) namedPlanets.push(takePlanetName(biome.id));
  while (namedPlanets.length < totalCount) namedPlanets.push(takePlanetName(null));
  const stars = uniqueNames(random, names.starNames, int(random, 1, 3)).map((entry, index) => ({
    id: `star-${index + 1}`,
    name: entry.name,
    color: pick(random, ['#ffe8a3', '#b9ddff', '#ffd0b5']),
    size: 2 + random() * 1.8,
    position: {
      x: (random() - 0.5) * 36,
      y: 8 + random() * 16,
      z: (random() - 0.5) * 20
    }
  }));
  const planets = namedPlanets.map((entry, index) => {
    const decorative = index >= planetCount;
    const biomeId = decorative
      ? (entry.biome && biomes.some(biome => biome.id === entry.biome)
          ? entry.biome
          : pick(random, decorativeBiomes).id)
      : playableBiomes[index].id;
    const biome = biomes.find(item => item.id === biomeId);
    return {
      id: `planet-${String(index + 1).padStart(2, '0')}`,
      name: entry.name,
      biomeId,
      emoji: entry.emoji || biome.emoji,
      seed: int(random, 0, 0xffffffff),
      position: makePosition(index, totalCount, decorative),
      radius: 0.85 + random() * 0.7,
      palette: [...biome.palette],
      hasRings: random() > 0.72,
      moons: random() > 0.56 ? [{
        name: names.moonNames[index % names.moonNames.length],
        radius: 0.16 + random() * 0.12,
        orbitRadius: 2 + random() * 0.8,
        orbitSpeed: 0.08 + random() * 0.12
      }] : [],
      visited: false,
      decorative
    };
  });
  return { seed, stars, planets };
}
