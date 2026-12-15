let quality = 'medium';

export function getQuality() {
  return quality;
}

export function setQuality(value) {
  if (!['low', 'medium', 'high'].includes(value)) {
    throw new RangeError(`Unknown render quality: ${value}`);
  }
  quality = value;
  return quality;
}

export function detectWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

export function getPixelRatio() {
  return Math.min(window.devicePixelRatio || 1, 1.5);
}

export function getStarCount() {
  return { low: 700, medium: 1800, high: 3000 }[quality];
}
