import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { SUN } from './sky';

/** Tileable ripple normals, summed from waves that all repeat across the tile. */
function rippleNormals(size = 256) {
  const waves: [number, number, number, number][] = [];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    const f = 2 + Math.floor(rnd() ** 1.6 * 22);
    const a = rnd() * Math.PI * 2;
    waves.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), rnd() * 6.283, 1 / (f + 2)]);
  }
  const data = new Uint16Array(size * size * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const [kx, ky, p, a] of waves) {
        const c = Math.cos(((kx * x + ky * y) / size) * 6.28318 + p) * a;
        dx += kx * c;
        dy += ky * c;
      }
      const n = new THREE.Vector3(-dx * 0.09, -dy * 0.09, 1).normalize();
      const o = (y * size + x) * 4;
      data[o] = half(n.x * 0.5 + 0.5);
      data[o + 1] = half(n.y * 0.5 + 0.5);
      data[o + 2] = half(n.z * 0.5 + 0.5);
      data[o + 3] = half(1);
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export type River = { mesh: THREE.Mesh; tick(time: number): void };

/** The river. `mirror` is the reflection resolution; 0 gives the light version, sky reflection only. */
export function buildWater(mirror: number): River {
  const geo = new THREE.PlaneGeometry(6000, 6000);
  const normals = rippleNormals();
  if (!mirror) {
    normals.repeat.set(260, 260);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x4f6d60, roughness: 0.16, metalness: 0.25, normalMap: normals, normalScale: new THREE.Vector2(0.45, 0.45),
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    return { mesh, tick: (t) => normals.offset.set(t * 0.012, t * 0.02) };
  }
  const water = new Water(geo, {
    textureWidth: mirror,
    textureHeight: mirror,
    waterNormals: normals,
    sunDirection: SUN,
    sunColor: 0xffe2a0,
    waterColor: 0x2f5a4c,
    distortionScale: 3,
    fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  const material = water.material as THREE.ShaderMaterial;
  // The stock shader fogs after the colour transform, which darkens the horizon; fog in linear instead.
  const fogChunk = '#include <fog_fragment>';
  material.fragmentShader = material.fragmentShader
    .replace(fogChunk, '')
    .replace('#include <tonemapping_fragment>', `${fogChunk}\n#include <tonemapping_fragment>`);
  const uniforms = material.uniforms;
  uniforms.size.value = 3.6;
  return { mesh: water, tick: (t) => (uniforms.time.value = t * 0.55) };
}
