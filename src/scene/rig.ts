import * as THREE from 'three';

type Vec = [number, number, number];
type Shot = {
  eye: Vec;
  look: Vec;
  fov: number;
  /** Where the uncovered area sits: -1 left, 0 whole frame, 1 right. */
  side: number;
  /** Lens shift: moves the horizon down the frame without tilting the towers. */
  lift?: number;
  /** Waypoints on the way to the next shot, as [eye, look]. */
  via?: [Vec, Vec][];
};

/** Through the gate between the legs, then swing round to face back over the river. */
const GATE: [Vec, Vec][] = [
  [[26, 22, 0], [110, 22, -4]],
  [[112, 32, 34], [96, 32, -60]],
];

const WIDE: Shot[] = [
  { eye: [-52, 6, 206], look: [-19.5, 12, 0], fov: 49.6, side: 0, lift: 0.315 },
  { eye: [-268, 25, 128], look: [-108, 32, 0], fov: 46, side: 1 },
  { eye: [-146, 21, 2], look: [0, 40, 0], fov: 52, side: -1 },
  { eye: [-138, 34, 62], look: [-62, 31, 0], fov: 41, side: 1 },
  { eye: [-66, 17.8, 0], look: [6, 48, 0], fov: 60, side: -1, via: GATE },
  { eye: [196, 27, 132], look: [44, 36, 0], fov: 48, side: -1 },
  { eye: [250, 96, 210], look: [-30, 20, 0], fov: 42, side: 0 },
  { eye: [64, 3.5, 66], look: [-6, 50, -4], fov: 58, side: 1 },
];

const TALL: Shot[] = [
  { eye: [56, 6, 215], look: [-16, 14, 0], fov: 68, side: 0, lift: 0.26 },
  { eye: [-268, 25, 138], look: [-120, 32, 0], fov: 58, side: 0 },
  { eye: [-146, 21, 2], look: [0, 40, 0], fov: 68, side: 0, lift: -0.06 },
  { eye: [-138, 36, 66], look: [-62, 20, 0], fov: 62, side: 0 },
  { eye: [-66, 17.8, 0], look: [6, 40, 0], fov: 74, side: 0, lift: -0.16, via: GATE },
  { eye: [178, 27, 142], look: [60, 36, 0], fov: 60, side: 0 },
  { eye: [250, 96, 210], look: [-10, 20, 0], fov: 60, side: 0 },
  { eye: [48, 3.5, 84], look: [-4, 52, 0], fov: 74, side: 0 },
];

/** Keeps both bank names in the opening frame on squarer screens. */
function widened(aspect: number): Shot[] {
  const [hero, ...rest] = WIDE;
  const half = Math.tan(THREE.MathUtils.degToRad(hero.fov / 2)) * Math.max(1, 1.6 / aspect);
  return [{ ...hero, fov: THREE.MathUtils.radToDeg(Math.atan(half)) * 2 }, ...rest];
}

/** Tablets in portrait are wide enough to hold both banks; phones are not. */
function fitted(w: number, h: number): Shot[] {
  const [hero, ...rest] = TALL;
  if (w / h > 0.62) return [{ ...hero, eye: [38, 6, 215], look: [-3, 14, 0], fov: 87 }, ...rest];
  return TALL;
}

/** One camera position: eye xyz, look xyz, field of view, side, lift. */
type Pose = number[];
const pose = (): Pose => new Array(9).fill(0);

/** How many units of travel one radian of turning is worth, so swings take their share of the scroll. */
const TURN = 190;
const STEPS = 96;

/**
 * Camera on a path through the shots. The path is measured in travel: distance moved plus
 * distance turned, so equal steps of travel look equally fast wherever they are.
 */
export class Rig {
  camera = new THREE.PerspectiveCamera(46, 1, 1, 4000);
  /** Travel at which each shot is framed exactly. */
  marks: number[] = [];
  /** Fractional shot index the camera is at. */
  at = 0;
  /** Too narrow to show both banks at once. */
  narrow = false;
  /** How firmly the camera follows. Changing it mid-move is safe. */
  pull = 9.5;
  private goal = 0;
  private along = 0;
  private speed = 0;
  private shots = WIDE;
  private keys: Pose[] = [];
  private knots: number[] = [];
  private stops: number[] = [];
  private table: [travel: number, knot: number][] = [];
  private now = pose();
  private velocity = pose();
  private coast = pose();
  private from = pose();
  private crossfade = 0;
  private crossfadeFor = 0;
  private w = 1;
  private h = 1;
  private dirty = true;

  constructor() {
    this.camera.layers.enable(1);
    this.use(WIDE);
  }

  private use(shots: Shot[]) {
    this.shots = shots;
    this.keys = [];
    this.stops = [];
    for (const s of shots) {
      this.stops.push(this.keys.length);
      for (const [e, l] of [[s.eye, s.look], ...(s.via ?? [])]) this.keys.push([...e, ...l]);
    }
    // Eye and look share their knots, so both keep a continuous speed through every one
    this.knots = [0];
    for (let i = 1; i < this.keys.length; i++) {
      this.knots.push(this.knots[i - 1] + Math.sqrt(Math.hypot(...this.keys[i].map((v, n) => v - this.keys[i - 1][n]))));
    }
    // Walk the path once and note the travel at each step
    this.table = [];
    this.marks = [];
    const a = pose();
    const b = pose();
    let travel = 0;
    for (let i = 0; i < this.keys.length; i++) {
      if (this.stops.includes(i)) this.marks.push(travel);
      if (i === this.keys.length - 1) break;
      for (let n = 0; n < STEPS; n++) {
        const t = THREE.MathUtils.lerp(this.knots[i], this.knots[i + 1], n / STEPS);
        this.table.push([travel, t]);
        this.point(t, a);
        this.point(THREE.MathUtils.lerp(this.knots[i], this.knots[i + 1], (n + 1) / STEPS), b);
        travel += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + TURN * turned(a, b);
      }
    }
    this.table.push([travel, this.knots[this.knots.length - 1]]);
  }

  /** Eye and look at a knot value: a cubic through the keys with uneven spacing. */
  private point(t: number, out: Pose) {
    const { keys, knots } = this;
    const last = keys.length - 1;
    let i = 0;
    while (i < last - 1 && t > knots[i + 1]) i++;
    const h = knots[i + 1] - knots[i];
    const f = (t - knots[i]) / h;
    const slope = (j: number, n: number) => (keys[j + 1][n] - keys[j][n]) / (knots[j + 1] - knots[j]);
    const tangent = (j: number, n: number) => {
      if (j === 0) return slope(0, n);
      if (j === last) return slope(last - 1, n);
      const before = knots[j] - knots[j - 1];
      const after = knots[j + 1] - knots[j];
      return (slope(j - 1, n) * after + slope(j, n) * before) / (before + after);
    };
    const f2 = f * f;
    const f3 = f2 * f;
    for (let n = 0; n < 6; n++) {
      out[n] = (2 * f3 - 3 * f2 + 1) * keys[i][n] + (f3 - 2 * f2 + f) * h * tangent(i, n)
        + (3 * f2 - 2 * f3) * keys[i + 1][n] + (f3 - f2) * h * tangent(i + 1, n);
    }
  }

  private place(travel: number, out: Pose) {
    const { table, shots } = this;
    let lo = 0;
    let hi = table.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (table[mid][0] <= travel) lo = mid;
      else hi = mid;
    }
    const share = (travel - table[lo][0]) / (table[hi][0] - table[lo][0]);
    this.point(THREE.MathUtils.lerp(table[lo][1], table[hi][1], THREE.MathUtils.clamp(share, 0, 1)), out);
    const at = this.shotAt(travel);
    const i = Math.min(Math.floor(at), shots.length - 2);
    const f = THREE.MathUtils.smoothstep(at - i, 0, 1);
    const a = shots[i];
    const b = shots[i + 1];
    out[6] = THREE.MathUtils.lerp(a.fov, b.fov, f);
    out[7] = THREE.MathUtils.lerp(a.side, b.side, f);
    out[8] = THREE.MathUtils.lerp(a.lift ?? 0, b.lift ?? 0, f);
  }

  shotAt(travel: number) {
    const { marks } = this;
    let i = 0;
    while (i < marks.length - 2 && travel >= marks[i + 1]) i++;
    return THREE.MathUtils.clamp(i + (travel - marks[i]) / (marks[i + 1] - marks[i]), 0, marks.length - 1);
  }

  private travelAt(shot: number) {
    const i = Math.min(Math.floor(shot), this.marks.length - 2);
    return THREE.MathUtils.lerp(this.marks[i], this.marks[i + 1], shot - i);
  }

  resize(w: number, h: number) {
    const at = this.at;
    this.w = w;
    this.h = h;
    this.narrow = w / h <= 0.62;
    this.use(w / h < 0.9 ? fitted(w, h) : widened(w / h));
    this.camera.aspect = w / h;
    this.jump(at);
  }

  /** Cut straight to a shot. */
  jump(shot: number) {
    this.goal = this.along = this.travelAt(shot);
    this.speed = this.crossfade = 0;
    this.velocity.fill(0);
    this.dirty = true;
  }

  /**
   * Head for a point on the path. A distant one is reached by a single direct flight,
   * because running through every shot on the way would be a blur.
   */
  seek(travel: number, seconds = 1.2) {
    // Mid-flight, a smaller change of mind also starts a fresh one from wherever the camera is
    if (Math.abs(this.shotAt(travel) - this.shotAt(this.goal)) > (this.crossfade > 0 ? 0.4 : 1.4)) {
      this.from = [...this.now];
      this.coast = [...this.velocity];
      this.along = travel;
      this.speed = 0;
      this.crossfade = this.crossfadeFor = seconds;
      this.dirty = true;
    }
    this.goal = travel;
  }

  update(dt: number) {
    // Critically damped spring, solved exactly so the frame rate does not matter
    const { pull } = this;
    const gap = this.along - this.goal;
    const push = (this.speed + pull * gap) * dt;
    const fade = Math.exp(-pull * dt);
    this.along = this.goal + (gap + push) * fade;
    this.speed = (this.speed - pull * push) * fade;
    const settling = Math.abs(this.along - this.goal) > 0.01 || Math.abs(this.speed) > 0.05;
    if (!settling) {
      this.along = this.goal;
      this.speed = 0;
    }
    const moving = settling || this.crossfade > 0;
    if (!moving && !this.dirty) return false;
    this.dirty = false;

    const next = pose();
    this.place(this.along, next);
    this.at = this.shotAt(this.along);
    if (this.crossfade > 0) {
      // Whatever speed the camera had carries on and dies away while the new view takes over
      this.crossfade = Math.max(this.crossfade - dt, 0);
      const mix = THREE.MathUtils.smootherstep(1 - this.crossfade / this.crossfadeFor, 0, 1);
      const slow = Math.exp(-dt * 5);
      for (let n = 0; n < 9; n++) {
        this.from[n] += this.coast[n] * dt;
        this.coast[n] *= slow;
        next[n] = THREE.MathUtils.lerp(this.from[n], next[n], mix);
      }
    }
    if (dt > 0) for (let n = 0; n < 9; n++) this.velocity[n] = moving ? (next[n] - this.now[n]) / dt : 0;
    this.now = next;

    const cam = this.camera;
    cam.position.set(next[0], next[1], next[2]);
    cam.lookAt(next[3], next[4], next[5]);
    cam.fov = next[6];
    // Slide the picture so the subject sits in the part no panel covers
    cam.setViewOffset(this.w, this.h, -next[7] * this.w * 0.2, -next[8] * this.h, this.w, this.h);
    cam.updateProjectionMatrix();
    return moving;
  }
}

/** Angle between two poses' lines of sight. */
function turned(a: Pose, b: Pose) {
  const [ax, ay, az] = [a[3] - a[0], a[4] - a[1], a[5] - a[2]];
  const [bx, by, bz] = [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
  const across = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
  return Math.atan2(across, ax * bx + ay * by + az * bz);
}
