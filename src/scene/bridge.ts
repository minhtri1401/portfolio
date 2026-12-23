import * as THREE from 'three';
import { BACK_SPAN, DECK_END, DECK_HALF, DECK_START, MAIN_SPAN, deckY, legGeometry, stays, sweep } from './shape';

const UP = new THREE.Vector3(0, 1, 0);

function concreteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const s = 0.5 + Math.random() * 2;
    g.fillStyle = `rgba(90,96,90,${Math.random() * 0.06})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, s, s * (1 + Math.random() * 5));
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function roadTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4b5353';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = 60 + Math.random() * 60;
    g.fillStyle = `rgba(${v},${v + 6},${v + 6},.35)`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5);
  }
  // Six lanes across 24 m, dashed between lanes, double solid in the middle.
  g.fillStyle = '#e8e6da';
  for (const lane of [1, 2, 4, 5]) g.fillRect((lane * 512) / 6 - 2.5, 60, 5, 210);
  g.fillStyle = '#f2c230';
  g.fillRect(248, 0, 5, 512);
  g.fillRect(260, 0, 5, 512);
  g.fillStyle = '#e8e6da';
  g.fillRect(7, 0, 5, 512);
  g.fillRect(500, 0, 5, 512);
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** World-space triplanar-ish UVs so swept concrete does not stretch. */
function boxUV(g: THREE.BufferGeometry, scale: number) {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const side = Math.abs(n.getZ(i)) > Math.abs(n.getX(i));
    uv[i * 2] = (side ? p.getX(i) : p.getZ(i)) * scale;
    uv[i * 2 + 1] = p.getY(i) * scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export function buildBridge() {
  const group = new THREE.Group();
  const map = concreteTexture();
  const concrete = new THREE.MeshStandardMaterial({ color: 0xf4f0ea, roughness: 0.82, map });
  const legs = concrete.clone();
  legs.vertexColors = true;
  const steel = new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.45, metalness: 0.15 });

  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  for (const side of [-1, 1]) {
    const g = legGeometry(side);
    boxUV(g, 0.05);
    // Damp and river-shaded near the water, dry and sunlit toward the crown
    const p = g.getAttribute('position');
    const tone = new Float32Array(p.count * 3);
    const wet = new THREE.Color(0x7f9c9a);
    const dry = new THREE.Color(0xffffff);
    const mixed = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      mixed.lerpColors(wet, dry, THREE.MathUtils.smoothstep(p.getY(i), -8, 92)).toArray(tone, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(tone, 3));
    add(g, legs);
    // Pile cap at the waterline
    const cap = new THREE.CylinderGeometry(10.5, 11, 3.4, 8);
    cap.rotateY(Math.PI / 8);
    cap.scale(1.25, 1, 0.72);
    cap.translate(0, 0.2, side * 19.5);
    boxUV(cap, 0.05);
    add(cap, concrete);
  }

  // Deck girder: thin faired box with pointed edges
  const steps = 190;
  const rings: THREE.Vector3[][] = [];
  const profile: [number, number][] = [
    [13.4, 0.35], [DECK_HALF + 1.2, -0.7], [9.5, -2.7], [-9.5, -2.7], [-DECK_HALF - 1.2, -0.7], [-13.4, 0.35],
  ];
  const road: number[] = [];
  const roadUv: number[] = [];
  const roadIdx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = THREE.MathUtils.lerp(DECK_START, DECK_END, i / steps);
    const y = deckY(x);
    rings.push(profile.map(([z, dy]) => new THREE.Vector3(x, y + dy, z)));
    road.push(x, y + 0.4, -11.6, x, y + 0.4, 11.6);
    roadUv.push(0, x / 16, 1, x / 16);
    if (i < steps) {
      const o = i * 2;
      roadIdx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const deck = sweep(rings, false);
  boxUV(deck, 0.05);
  add(deck, new THREE.MeshStandardMaterial({ color: 0xe9e4d7, roughness: 0.7, map, side: THREE.DoubleSide }));

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(road, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();
  // Wet after the shower, so the tarmac picks up the sky at grazing angles
  add(roadGeo, new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.38, metalness: 0.05 }), false);

  // Parapets, rails and posts
  const m = new THREE.Matrix4();
  for (const side of [-1, 1]) {
    for (const [z, y0, h, w] of [[12.2, 0.35, 0.9, 0.5], [14.1, 1.35, 0.16, 0.16], [14.1, 0.85, 0.1, 0.1]] as const) {
      const r: THREE.Vector3[][] = [];
      for (let i = 0; i <= steps; i++) {
        const x = THREE.MathUtils.lerp(DECK_START, DECK_END, i / steps);
        const y = deckY(x) + y0;
        const a = side * z - w / 2;
        const b = side * z + w / 2;
        r.push([
          new THREE.Vector3(x, y + h, b), new THREE.Vector3(x, y, b),
          new THREE.Vector3(x, y, a), new THREE.Vector3(x, y + h, a),
        ]);
      }
      add(sweep(r, false), h > 0.5 ? concrete : steel);
    }
  }
  const postCount = 300;
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1.3, 0.12), steel, postCount * 2);
  for (let i = 0; i < postCount; i++) {
    const x = THREE.MathUtils.lerp(-420, 330, i / (postCount - 1));
    for (const s of [0, 1]) posts.setMatrixAt(i * 2 + s, m.makeTranslation(x, deckY(x) + 0.8, s ? 14.1 : -14.1));
  }
  group.add(posts);

  // Stays: thin instanced cylinders, slightly over-scaled so they hold a pixel at hero distance
  const list = stays();
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
  const cable = new THREE.InstancedMesh(
    cyl,
    new THREE.MeshStandardMaterial({ color: 0xfaf6e9, roughness: 0.4, emissive: 0xfff3d0, emissiveIntensity: 0.16 }),
    list.length,
  );
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 1.5, 1.5), concrete, list.length);
  const q = new THREE.Quaternion();
  const dir = new THREE.Vector3();
  list.forEach(({ from, to }, i) => {
    dir.subVectors(to, from);
    const len = dir.length();
    q.setFromUnitVectors(UP, dir.normalize());
    m.compose(from.clone().addScaledVector(dir, len / 2), q, new THREE.Vector3(0.145, len, 0.145));
    cable.setMatrixAt(i, m);
    m.makeTranslation(from.x, from.y, from.z);
    blocks.setMatrixAt(i, m);
  });
  // Kept out of the water's mirror pass, where hairlines turn into noise
  cable.layers.set(1);
  blocks.castShadow = blocks.receiveShadow = true;
  group.add(cable, blocks);

  // Lamp posts, both sides
  const lampX: number[] = [];
  for (let x = -400; x <= 320; x += 40) lampX.push(x + 9);
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.17, 10, 6), steel, lampX.length * 2);
  const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.16, 3.4), steel, lampX.length * 2);
  lampX.forEach((x, i) => {
    [-1, 1].forEach((s, j) => {
      const y = deckY(x);
      pole.setMatrixAt(i * 2 + j, m.makeTranslation(x, y + 5.4, s * 12.2));
      arm.setMatrixAt(i * 2 + j, m.makeTranslation(x, y + 10.4, s * 10.8));
    });
  });
  pole.castShadow = arm.castShadow = true;
  group.add(pole, arm);

  // Approach piers
  const pierX: number[] = [];
  for (let x = MAIN_SPAN - 2; x > -500; x -= 38) pierX.push(x);
  for (let x = BACK_SPAN + 2; x < 420; x += 38) pierX.push(x);
  const pier = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 14, 15), concrete, pierX.length);
  pierX.forEach((x, i) => pier.setMatrixAt(i, m.makeTranslation(x, deckY(x) - 9.4, 0)));
  pier.castShadow = pier.receiveShadow = true;
  group.add(pier);

  return group;
}
