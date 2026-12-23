import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { BACK_SPAN, MAIN_SPAN } from './shape';

let seed = 4;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const between = (a: number, b: number) => a + rnd() * (b - a);

const LEFT = MAIN_SPAN + 12;
const RIGHT = BACK_SPAN - 4;

function facade() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d9d8cc';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const v = Math.random();
      g.fillStyle = v > 0.93 ? '#e9c46a' : `rgb(${58 + v * 40},${88 + v * 42},${98 + v * 40})`;
      g.fillRect(x * 16 + 2, y * 16 + 4, 12, 9);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function lawn() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6d8f4c';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    const v = Math.random();
    g.fillStyle = v > 0.5 ? 'rgba(150,176,92,.16)' : 'rgba(40,72,34,.16)';
    const r = 1 + Math.random() * 9;
    g.fillRect(Math.random() * 256 - 4, Math.random() * 256 - 4, r, r * 0.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function tower(x: number, z: number, w: number, d: number, h: number, tint: THREE.Color) {
  const parts: THREE.BufferGeometry[] = [];
  const box = (bw: number, bd: number, bh: number, y: number) => {
    const g = new THREE.BoxGeometry(bw, bh, bd);
    const uv = g.getAttribute('uv');
    const n = g.getAttribute('normal');
    for (let i = 0; i < uv.count; i++) {
      const flat = Math.abs(n.getY(i)) > 0.5;
      const run = Math.abs(n.getX(i)) > 0.5 ? bd : bw;
      uv.setXY(i, flat ? 0.01 : uv.getX(i) * Math.max(1, Math.round(run / 14)) , flat ? 0.01 : uv.getY(i) * Math.max(1, Math.round(bh / 52)));
    }
    g.translate(x, y + bh / 2, z);
    const col = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) tint.toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  const kind = rnd();
  if (kind < 0.35) box(w, d, h, 2);
  else if (kind < 0.7) {
    box(w, d, h * 0.72, 2);
    box(w * 0.74, d * 0.74, h * 0.28, 2 + h * 0.72);
  } else {
    box(w * 1.5, d * 1.4, h * 0.12, 2);
    box(w, d, h * 0.82, 2 + h * 0.12);
    box(w * 0.3, d * 0.3, h * 0.12, 2 + h * 0.94);
  }
  return parts;
}

export function buildCity(detail: number) {
  const group = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [];
  const tints = ['#ffffff', '#e8efe9', '#a9c3c6', '#7fa3ab', '#f1e2c4'].map((c) => new THREE.Color(c));
  const tint = () => tints[Math.floor(rnd() * tints.length)];

  // Far bank: the river bends, so a skyline closes the view behind the bridge
  for (let i = 0; i < 120 * detail; i++) {
    const x = between(-1100, 1100);
    const z = between(-1050, -520);
    const cluster = Math.exp(-(((x + 520) / 230) ** 2)) + Math.exp(-(((x - 330) / 240) ** 2));
    parts.push(...tower(x, z, between(18, 38), between(18, 34), 26 + cluster * between(40, 150) + between(0, 30), tint()));
  }
  // Kotlin bank: towers of the old centre, set back from the quay
  for (let i = 0; i < 46 * detail; i++) {
    const x = between(-760, LEFT - 60);
    const z = (rnd() > 0.5 ? 1 : -1) * between(75, 420);
    if (z > 0 && x > -430) continue;
    parts.push(...tower(x, z, between(20, 38), between(20, 36), between(34, 150), tint()));
  }
  // Flutter bank: newer blocks, set back behind the park
  for (let i = 0; i < 46 * detail; i++) {
    const x = between(RIGHT + 90, 760);
    const z = (rnd() > 0.5 ? 1 : -1) * between(75, 420);
    if (z > 0 && x < 380) continue;
    parts.push(...tower(x, z, between(20, 38), between(20, 36), between(34, 135), tint()));
  }
  const towers = new THREE.Mesh(
    mergeGeometries(parts)!,
    new THREE.MeshStandardMaterial({ map: facade(), vertexColors: true, roughness: 0.55, metalness: 0.1 }),
  );
  towers.castShadow = towers.receiveShadow = true;
  group.add(towers);

  // Embankments
  const quay = new THREE.MeshStandardMaterial({ color: 0xcfc7b4, roughness: 0.9 });
  const turf = lawn();
  const slab = (x0: number, x1: number, z0: number, z1: number) => {
    const w = x1 - x0;
    const d = z1 - z0;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 6, d), quay);
    wall.position.set((x0 + x1) / 2, -1, (z0 + z1) / 2);
    const map = turf.clone();
    map.repeat.set(w / 60, d / 60);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w - 10, 0.5, d - 10), new THREE.MeshStandardMaterial({ map, roughness: 1 }));
    top.position.set((x0 + x1) / 2, 2.15, (z0 + z1) / 2);
    wall.receiveShadow = top.receiveShadow = true;
    group.add(wall, top);
  };
  slab(-4000, LEFT, -1400, 900);
  slab(RIGHT, 4000, -1400, 900);
  slab(-4000, 4000, -3000, -470);
  // Riverside promenades
  for (const [x, w] of [[LEFT - 23, 5], [RIGHT + 23, 5]]) {
    const path = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, 1300), quay);
    path.position.set(x, 2.44, -250);
    path.receiveShadow = true;
    group.add(path);
  }
  // Terraces the bank names stand on
  slab(LEFT - 20, LEFT + 106, 22, 46);
  slab(RIGHT - 60, RIGHT + 40, 22, 46);

  // Trees along both quays
  const ico = new THREE.IcosahedronGeometry(1, 2);
  ico.deleteAttribute('uv');
  ico.deleteAttribute('normal');
  const blob = mergeVertices(ico);
  const p = blob.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const n = 1 + 0.13 * Math.sin(v.x * 7 + v.y * 5) * Math.cos(v.z * 6 + v.y * 4) + 0.05 * Math.sin(v.x * 17 + v.z * 19);
    p.setXYZ(i, v.x * n, v.y * n, v.z * n);
  }
  blob.computeVertexNormals();
  const spots: [number, number][] = [];
  for (let z = -460; z < 330; z += 11) {
    if (Math.abs(z) < 24) continue;
    for (const [edge, dir] of [[LEFT, -1], [RIGHT, 1]] as const) {
      if (z > 24 && z < 150) continue; // the standing letters, and the view past them
      spots.push([edge + dir * between(10, 20), z + between(-3, 3)]);
      if (rnd() > 0.4) spots.push([edge + dir * between(26, 60), z + between(-5, 5)]);
    }
  }
  for (let x = LEFT; x < RIGHT; x += 9) spots.push([x + between(-3, 3), -478 - between(0, 14)]);
  const per = 11;
  const trees = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), spots.length * per);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.4, 5, 5), new THREE.MeshStandardMaterial({ color: 0x6a5a44 }), spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const s = between(2.6, 4.6);
    trunks.setMatrixAt(i, m.makeTranslation(x, 4.4, z));
    for (let k = 0; k < per; k++) {
      // Small clumps scattered over a dome, darker underneath
      const a = rnd() * Math.PI * 2;
      const e = between(-0.35, 1);
      const out = Math.sqrt(1 - Math.max(e, 0) ** 2) * between(0.55, 1);
      const r = s * between(0.34, 0.56);
      q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, 0));
      m.compose(
        new THREE.Vector3(x + Math.cos(a) * out * s, 7.4 + e * s * 0.85, z + Math.sin(a) * out * s),
        q, new THREE.Vector3(r, r * 0.86, r),
      );
      trees.setMatrixAt(i * per + k, m);
      trees.setColorAt(i * per + k, col.setHSL(between(0.25, 0.33), between(0.36, 0.5), 0.17 + 0.1 * (e + 0.35) + between(0, 0.05)));
    }
  });
  trees.castShadow = true;
  trees.receiveShadow = true;
  group.add(trees, trunks);

  // Water hyacinth drifting down the river
  const weed = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ color: 0x5d8a3c, roughness: 0.9 }), 150);
  for (let i = 0; i < 150; i++) {
    const g = Math.floor(i / 6);
    seed = 900 + g * 77;
    const cx = between(LEFT + 20, RIGHT - 15) + (rnd() - 0.5) * 20;
    const cz = between(-160, 150);
    seed = 5000 + i * 131;
    m.compose(new THREE.Vector3(cx + between(-4, 4), 0.05, cz + between(-3, 3)), q.identity(),
      new THREE.Vector3(between(0.7, 2), between(0.16, 0.4), between(0.6, 1.5)));
    weed.setMatrixAt(i, m);
  }
  group.add(weed);

  group.add(taxi(-66, 34, 0.35), taxi(66, -70, 2.7));
  return group;
}

/** Saigon's yellow water taxi, for scale. */
function taxi(x: number, z: number, yaw: number) {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf6c21c, roughness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x21383f, roughness: 0.15, metalness: 0.4 });
  const hull = new THREE.Shape([[-7, 0], [-7.4, 1.6], [8.6, 2], [5.6, 0]].map(([a, b]) => new THREE.Vector2(a, b)));
  const hullGeo = new THREE.ExtrudeGeometry(hull, { depth: 3.6, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 2 });
  hullGeo.translate(0, 0, -1.8);
  const h = new THREE.Mesh(hullGeo, yellow);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(7.4, 1.5, 3.2), glass);
  cabin.position.set(-0.4, 2.8, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.28, 3.7), yellow);
  roof.position.set(-0.6, 3.65, 0);
  g.add(h, cabin, roof);
  g.traverse((o) => ((o.castShadow = true), (o.receiveShadow = true)));
  g.position.set(x, -0.2, z);
  g.rotation.y = yaw;
  return g;
}

/* Standing letters, the kind riverside parks in Vietnam put up, one word per bank. */
const T = 0.3;
const S: Record<string, () => THREE.Shape> = {
  K: () => poly([[0, 0], [T, 0], [T, 0.36], [0.62 * 0.5, 0.46], [0.42, 0.52], [0.6, 0], [0.92, 0], [0.62, 0.62], [0.9, 1], [0.55, 1], [T, 0.62], [T, 1], [0, 1]]),
  T: () => poly([[0.26, 0], [0.26 + T, 0], [0.26 + T, 0.74], [0.82, 0.74], [0.82, 1], [0, 1], [0, 0.74], [0.26, 0.74]]),
  L: () => poly([[0, 0], [0.68, 0], [0.68, 0.26], [T, 0.26], [T, 1], [0, 1]]),
  I: () => poly([[0, 0], [T, 0], [T, 1], [0, 1]]),
  N: () => poly([[0, 0], [0.28, 0], [0.28, 0.52], [0.6, 0], [0.88, 0], [0.88, 1], [0.6, 1], [0.6, 0.48], [0.28, 1], [0, 1]]),
  F: () => poly([[0, 0], [T, 0], [T, 0.36], [0.62, 0.36], [0.62, 0.6], [T, 0.6], [T, 0.75], [0.7, 0.75], [0.7, 1], [0, 1]]),
  E: () => poly([[0, 0], [0.7, 0], [0.7, 0.24], [T, 0.24], [T, 0.39], [0.64, 0.39], [0.64, 0.62], [T, 0.62], [T, 0.76], [0.7, 0.76], [0.7, 1], [0, 1]]),
  O: () => {
    const s = new THREE.Shape();
    s.absellipse(0.47, 0.5, 0.47, 0.5, 0, Math.PI * 2, false, 0);
    const h = new THREE.Path();
    h.absellipse(0.47, 0.5, 0.17, 0.24, 0, Math.PI * 2, true, 0);
    s.holes.push(h);
    return s;
  },
  U: () => {
    const s = new THREE.Shape();
    s.moveTo(0, 1);
    s.lineTo(0, 0.4);
    s.absarc(0.42, 0.42, 0.42, Math.PI, Math.PI * 2, false);
    s.lineTo(0.84, 1);
    s.lineTo(0.54, 1);
    s.lineTo(0.54, 0.4);
    s.absarc(0.42, 0.4, 0.12, 0, Math.PI, true);
    s.lineTo(0.3, 1);
    s.closePath();
    return s;
  },
  R: () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(T, 0);
    s.lineTo(T, 0.34);
    s.lineTo(0.36, 0.34);
    s.lineTo(0.54, 0);
    s.lineTo(0.88, 0);
    s.lineTo(0.66, 0.4);
    s.absarc(0.5, 0.68, 0.32, -0.95, Math.PI / 2, false);
    s.lineTo(0, 1);
    s.closePath();
    const h = new THREE.Path();
    h.moveTo(T, 0.58);
    h.lineTo(0.46, 0.58);
    h.absarc(0.46, 0.67, 0.09, -Math.PI / 2, Math.PI / 2, false);
    h.lineTo(T, 0.76);
    h.closePath();
    s.holes.push(h);
    return s;
  },
};
const W: Record<string, number> = { K: 0.92, O: 0.94, T: 0.82, L: 0.68, I: T, N: 0.88, F: 0.7, U: 0.84, E: 0.7, R: 0.88 };

function poly(p: number[][]) {
  return new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y)));
}

export function buildLetters(word: string, color: number, height: number) {
  const side = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.45), roughness: 0.5 });
  const face = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.22, roughness: 0.42 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.6 });
  const group = new THREE.Group();
  let x = 0;
  for (const ch of word) {
    const g = new THREE.ExtrudeGeometry(S[ch](), { depth: 0.24, bevelEnabled: false, curveSegments: 20 });
    g.translate(x, 0, 0);
    const mesh = new THREE.Mesh(g, [face, side]);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    x += W[ch] + 0.1;
  }
  const width = (x - 0.1) * height;
  group.scale.setScalar(height);
  const wrap = new THREE.Group();
  group.position.x = -width / 2;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(width + 5, 1.6, height * 0.24 + 4), edge);
  plinth.position.set(0, -0.8, height * 0.12);
  plinth.castShadow = plinth.receiveShadow = true;
  wrap.add(group, plinth);
  return { group: wrap, width };
}
