import * as THREE from 'three';

/*
 * Bridge geometry in metres. x runs along the deck: the main span reaches 200 m
 * to the Kotlin bank (-x), the back span 115 m to the Flutter bank (+x), and
 * the pylon stands at x = 0. Two separate legs straddle the deck, near vertical
 * at the waterline, curving back over the short span and meeting at the top.
 */
export const PYLON_TOP = 113;
export const MAIN_SPAN = -200;
export const BACK_SPAN = 115;
export const DECK_HALF = 14.6;
export const DECK_START = -520;
export const DECK_END = 430;

export const deckY = (x: number) => 11.5 + 3.4 * Math.exp(-((x + 40) ** 2) / (2 * 170 ** 2));

export function legCentre(h: number, out = new THREE.Vector3(), side = 1) {
  const t = Math.min(Math.max(h / PYLON_TOP, 0), 1);
  return out.set(27 * t ** 2.7, h, side * (1.15 + 18.35 * (1 - t ** 2.5)));
}

/** Pylon leg: an eight-sided chamfered box swept up the curve, tapering. */
export function legGeometry(side: number) {
  const rings = 64;
  const sections: THREE.Vector3[][] = [];
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const h = -6 + ((PYLON_TOP + 6) * i) / rings;
    const t = Math.max(h, 0) / PYLON_TOP;
    legCentre(h, c, side);
    const ahead = legCentre(h + 0.5, new THREE.Vector3(), side);
    const behind = legCentre(h - 0.5, new THREE.Vector3(), side);
    n.subVectors(ahead, behind);
    if (h < 0.6) n.set(0, 1, 0);
    n.normalize();
    const flare = 3.2 * Math.exp(-Math.max(h, 0) / 7);
    const w = (9.4 - 5.2 * t) / 2 + flare;
    const d = (4.9 - 1.7 * t) / 2 + flare * 0.35;
    const k = 0.75 - 0.3 * t;
    // u lies along the deck, perpendicular to the leg direction
    const u = new THREE.Vector3(n.y, -n.x, 0).normalize();
    const v = new THREE.Vector3(0, 0, 1);
    const pts: [number, number][] = [
      [w, d - k], [w - k, d], [-w + k, d], [-w, d - k],
      [-w, -d + k], [-w + k, -d], [w - k, -d], [w, -d + k],
    ];
    pts.reverse();
    sections.push(pts.map(([a, b]) => c.clone().addScaledVector(u, a).addScaledVector(v, b)));
  }
  return sweep(sections, true);
}

/** Stitches closed rings into a mesh, crisp between faces and smooth along the sweep. */
export function sweep(rings: THREE.Vector3[][], cap: boolean) {
  const pos: number[] = [];
  const idx: number[] = [];
  const m = rings[0].length;
  for (let j = 0; j < m; j++) {
    const base = pos.length / 3;
    for (const r of rings) {
      const a = r[j];
      const b = r[(j + 1) % m];
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    for (let i = 0; i < rings.length - 1; i++) {
      const o = base + i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  if (cap) {
    const last = rings[rings.length - 1];
    const base = pos.length / 3;
    for (const p of last) pos.push(p.x, p.y, p.z);
    for (let j = 1; j < m - 1; j++) idx.push(base, base + j, base + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export type Stay = { from: THREE.Vector3; to: THREE.Vector3 };

/** 14 stays per span per plane, spread down the leg rather than bunched at the top. */
export function stays(): Stay[] {
  const list: Stay[] = [];
  const count = 14;
  for (const side of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1);
      const h = 41 + 67 * f ** 0.93;
      const top = legCentre(h, new THREE.Vector3(), side);
      const main = THREE.MathUtils.lerp(-22, MAIN_SPAN + 6, f);
      const back = THREE.MathUtils.lerp(19, BACK_SPAN - 3, f);
      for (const x of [main, back]) {
        list.push({ from: new THREE.Vector3(x, deckY(x) + 0.5, side * (DECK_HALF - 0.5)), to: top.clone() });
      }
    }
  }
  return list;
}
