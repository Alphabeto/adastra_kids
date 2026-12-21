const STAR_SURFACE_TEXTURE = '/screen/space/images/stars/sun_surface.png';

function loadStarSurfaceTexture(THREE, cache) {
  if (cache.has(STAR_SURFACE_TEXTURE)) return cache.get(STAR_SURFACE_TEXTURE);
  const texture = new THREE.TextureLoader().load(
    STAR_SURFACE_TEXTURE,
    undefined,
    undefined,
    error => console.error('Could not load the star surface texture.', error)
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  cache.set(STAR_SURFACE_TEXTURE, texture);
  return texture;
}

export function createStar(THREE, color, radius, textureCache) {
  const starColor = new THREE.Color(color);
  const brightestChannel = Math.max(starColor.r, starColor.g, starColor.b);
  if (brightestChannel > 0) starColor.multiplyScalar(1 / brightestChannel);
  const surfaceMaterial = new THREE.MeshBasicMaterial({
    map: loadStarSurfaceTexture(THREE, textureCache),
    color: starColor
  });
  surfaceMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuse, 0.65);`
    );
  };
  const star = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 64, 48),
    surfaceMaterial
  );
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 2.8, 32, 24),
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: starColor.clone() },
        uRadius: { value: radius }
      },
      vertexShader: `
        varying vec3 vViewPosition;
        varying vec3 vViewCenter;
        void main() {
          vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
          vViewPosition = viewPosition.xyz;
          vViewCenter = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          gl_Position = projectionMatrix * viewPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uRadius;
        varying vec3 vViewPosition;
        varying vec3 vViewCenter;
        void main() {
          float distanceFromCenter = length(cross(vViewPosition, vViewCenter))
            / max(length(vViewPosition), 0.0001) / uRadius;
          float halo = exp(-1.6 * max(distanceFromCenter - 1.0, 0.0))
            * (1.0 - smoothstep(1.0, 2.8, distanceFromCenter));
          gl_FragColor = vec4(uColor, halo * 0.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  star.add(glow);
  return star;
}
