import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { deckY } from './shape';

export type Play = 'hero' | 'mosu' | 'viper' | 'mpc' | 'kmp' | 'ava';

type Side = 'kotlin' | 'flutter' | 'plain';
/** [seconds, x along the deck, lane, size]. Size 0 means not on the road. */
type Key = [number, number, number, number];
type Message = { side: Side; label: string; keys: Key[]; dropped?: number };

const COLOURS: Record<Side, number> = { kotlin: 0xc02788, flutter: 0x1670dc, plain: 0xf7f3e6 };

const run = (t: number, from: number, to: number, lane: number, dur: number, size = 1): Key[] => [
  [t, from, lane, 0],
  [t + 0.3, THREE.MathUtils.lerp(from, to, 0.04), lane, size],
  [t + dur - 0.3, THREE.MathUtils.lerp(from, to, 0.96), lane, size],
  [t + dur, to, lane, 0],
];

/* Each play acts out the job in view. Traffic keeps right: +x on z > 0, -x on z < 0. */
const PLAYS: Record<Play, Message[]> = {
  hero: [
    { side: 'kotlin', label: 'Kotlin to Flutter', keys: run(0.2, -150, 100, 6, 5, 1.7) },
    { side: 'flutter', label: 'Flutter to Kotlin', keys: run(1.6, 100, -150, -6, 5, 1.7) },
  ],
  mosu: [
    { side: 'plain', label: 'Hardware link', keys: run(0, -290, -120, 6, 2.8) },
    { side: 'kotlin', label: 'gRPC to the cloud', keys: run(1.9, -280, -60, 6, 3) },
    { side: 'kotlin', label: 'Share 1', keys: run(4.2, -290, -110, 9, 3, 0.8) },
    { side: 'kotlin', label: 'Share 2', keys: run(4.2, -290, -140, 5.5, 3, 0.8) },
    { side: 'kotlin', label: 'Share 3', keys: run(4.2, -290, -170, 2, 3, 0.8) },
  ],
  viper: [
    { side: 'flutter', label: 'Method channel call', keys: run(0, 90, -150, -6, 3) },
    { side: 'kotlin', label: 'Payload', keys: run(2.2, -112, 70, 6, 2.8) },
    {
      side: 'kotlin', label: 'Same payload: dropped', dropped: 5.1,
      keys: [[4, -112, 6, 0], [4.3, -107, 6, 1], [5.1, -76, 6, 1], [5.9, -68, 6, 1], [6.3, -68, 6, 0]],
    },
    { side: 'kotlin', label: 'With timestamp: arrives', keys: run(6.2, -112, 70, 6, 2.8) },
  ],
  mpc: [
    { side: 'flutter', label: 'Dart asks for a signature', keys: run(0, 30, -120, -6, 3.2) },
    { side: 'kotlin', label: 'Signature comes back', keys: run(3.1, -120, 30, 6, 3.2) },
  ],
  kmp: [
    { side: 'plain', label: 'SDK 1', keys: [[0, -52, -8, 0], [0.4, -46, -8, 0.85], [2, -16, -7, 0.85], [2.7, 0, 0, 0.85], [2.8, 2, 0, 0]] },
    { side: 'plain', label: 'SDK 2', keys: [[0.2, -52, 0, 0], [0.6, -46, 0, 0.85], [2.7, 0, 0, 0.85], [2.8, 2, 0, 0]] },
    { side: 'plain', label: 'SDK 3', keys: [[0.4, -52, 8, 0], [0.8, -46, 8, 0.85], [2, -16, 7, 0.85], [2.7, 0, 0, 0.85], [2.8, 2, 0, 0]] },
    { side: 'kotlin', label: 'One shared module', keys: [[2.5, 0, 0, 0], [2.8, 3, 0, 1.25], [5.6, 90, 0, 1.25], [6, 104, 0, 0]] },
  ],
  ava: [
    { side: 'flutter', label: 'Vapi: AVA on the call', keys: [[0, 20, 6, 0], [0.4, 26, 6, 1], [3, 74, 6, 1], [4.4, 82, 6, 1], [4.8, 82, 6, 0]] },
    { side: 'plain', label: 'Twilio: warming up', keys: [[1.6, 104, 2, 0], [2, 104, 2, 1], [4.9, 104, 2, 1], [5, 104, 2, 0]] },
    { side: 'flutter', label: 'Twilio: broker on the line', keys: [[4.9, 104, 2, 0], [5, 104, 2, 1], [5.8, 112, 6, 1], [8, 190, 6, 1], [8.3, 200, 6, 0]] },
  ],
};

export const PLAY_SECONDS = Object.fromEntries(
  Object.entries(PLAYS).map(([k, list]) => [k, Math.max(...list.map((m) => m.keys[m.keys.length - 1][0]))]),
) as Record<Play, number>;

export class Traffic {
  group = new THREE.Group();
  private pool: { root: THREE.Group; body: THREE.MeshStandardMaterial; chip: HTMLElement | null; wide: number }[] = [];
  private active: Message[] = [];
  private clock = -1;
  private point = new THREE.Vector3();

  constructor(chips: HTMLElement | null) {
    const shell = new RoundedBoxGeometry(9, 3.1, 3.1, 4, 0.75);
    const band = new RoundedBoxGeometry(1.1, 3.22, 3.22, 3, 0.75);
    const cream = new THREE.MeshStandardMaterial({ color: 0xfff8e6, roughness: 0.5 });
    const shade = new THREE.MeshBasicMaterial({ color: 0x0b1c20, transparent: true, opacity: 0.45, depthWrite: false });
    const pad = new THREE.PlaneGeometry(10.5, 4.6);
    for (let i = 0; i < 5; i++) {
      const body = new THREE.MeshStandardMaterial({ roughness: 0.34 });
      const root = new THREE.Group();
      const under = new THREE.Mesh(pad, shade);
      under.rotation.x = -Math.PI / 2;
      under.position.set(0.8, 0.06, -0.7);
      const main = new THREE.Mesh(shell, body);
      const stripe = new THREE.Mesh(band, cream);
      main.position.y = stripe.position.y = 1.95;
      stripe.position.x = 2.2;
      root.add(under, main, stripe);
      root.visible = false;
      this.group.add(root);
      let chip: HTMLElement | null = null;
      if (chips) {
        chip = document.createElement('span');
        chip.className = 'chip';
        chips.append(chip);
      }
      this.pool.push({ root, body, chip, wide: 0 });
    }
  }

  play(kind: Play) {
    this.active = PLAYS[kind];
    this.clock = 0;
    this.pool.forEach((p, i) => {
      const msg = this.active[i];
      p.root.visible = false;
      if (msg) {
        const colour = COLOURS[msg.side];
        p.body.color.set(colour);
        p.body.emissive.set(colour);
        p.body.emissiveIntensity = msg.side === 'plain' ? 0.05 : 0.22;
        if (p.chip) {
          p.chip.textContent = msg.label;
          p.chip.dataset.side = msg.side;
          p.chip.classList.remove('is-dropped');
          p.wide = 0;
        }
      }
      if (p.chip) p.chip.style.visibility = 'hidden';
    });
  }

  stop() {
    this.clock = -1;
    for (const p of this.pool) {
      p.root.visible = false;
      if (p.chip) p.chip.style.visibility = 'hidden';
    }
  }

  update(dt: number, camera: THREE.PerspectiveCamera, w: number, h: number) {
    if (this.clock < 0) return false;
    this.clock += dt;
    let alive = false;
    const boxes: [number, number, number][] = [];
    this.active.forEach((msg, i) => {
      const p = this.pool[i];
      const { root, chip } = p;
      const k = msg.keys;
      const t = this.clock;
      if (t < k[k.length - 1][0]) alive = true;
      const on = t > k[0][0] && t < k[k.length - 1][0];
      root.visible = on;
      if (chip) chip.style.visibility = 'hidden';
      if (!on) return;
      let j = 0;
      while (j < k.length - 2 && t > k[j + 1][0]) j++;
      const f = THREE.MathUtils.clamp((t - k[j][0]) / (k[j + 1][0] - k[j][0]), 0, 1);
      const mix = (n: number) => THREE.MathUtils.lerp(k[j][n], k[j + 1][n], f);
      const x = mix(1);
      const size = Math.max(mix(3), 0.001);
      const dropped = msg.dropped !== undefined && t > msg.dropped;
      root.position.set(x, deckY(x) + 0.42, mix(2));
      root.rotation.y = k[k.length - 1][1] < k[0][1] ? Math.PI : 0;
      root.rotation.z = dropped ? -Math.min((t - msg.dropped!) * 1.6, 0.5) : 0;
      root.scale.setScalar(size);
      if (!chip || size < 0.55) return;
      this.point.set(x, deckY(x) + 1.6 + 4.4 * size, mix(2)).project(camera);
      if (this.point.z > 1 || Math.abs(this.point.x) > 0.98 || Math.abs(this.point.y) > 0.98) return;
      const px = (this.point.x * 0.5 + 0.5) * w;
      let py = (0.5 - this.point.y * 0.5) * h;
      const cw = (p.wide ||= chip.offsetWidth);
      const left = Math.min(Math.max(px, cw / 2 + 10), w - cw / 2 - 10);
      // Keep neighbouring labels from landing on each other
      for (const [bx, by, bw] of boxes) if (Math.abs(left - bx) < (cw + bw) / 2 + 6 && Math.abs(py - by) < 32) py = by - 34;
      boxes.push([left, py, cw]);
      chip.classList.toggle('is-dropped', dropped);
      chip.style.transform = `translate(${left.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
      chip.style.visibility = 'visible';
    });
    if (!alive) this.stop();
    return alive;
  }
}
