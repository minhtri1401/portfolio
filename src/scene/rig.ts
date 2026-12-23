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

/** Camera on a curve through the shots. `target` is a fractional shot index. */
export class Rig {
  camera = new THREE.PerspectiveCamera(46, 1, 1, 4000);
  target = 0;
  at = 0;
  private shots = WIDE;
  private stops: number[] = [];
  private eye!: THREE.CatmullRomCurve3;
  private look!: THREE.CatmullRomCurve3;
  private w = 1;
  private h = 1;
  private dirty = true;
  /** Too narrow to show both banks at once. */
  narrow = false;

  constructor() {
    this.camera.layers.enable(1);
    this.use(WIDE);
  }

  private use(shots: Shot[]) {
    this.shots = shots;
    const eye: THREE.Vector3[] = [];
    const look: THREE.Vector3[] = [];
    this.stops = [];
    for (const s of shots) {
      this.stops.push(eye.length);
      eye.push(new THREE.Vector3(...s.eye));
      look.push(new THREE.Vector3(...s.look));
      for (const [e, l] of s.via ?? []) {
        eye.push(new THREE.Vector3(...e));
        look.push(new THREE.Vector3(...l));
      }
    }
    this.eye = new THREE.CatmullRomCurve3(eye, false, 'centripetal');
    this.look = new THREE.CatmullRomCurve3(look, false, 'centripetal');
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.narrow = w / h <= 0.62;
    this.use(w / h < 0.9 ? fitted(w, h) : widened(w / h));
    this.camera.aspect = w / h;
    this.dirty = true;
  }

  jump(v: number) {
    this.target = this.at = v;
    this.dirty = true;
  }

  update(dt: number) {
    const gap = this.target - this.at;
    const moving = Math.abs(gap) > 0.0004;
    if (moving) this.at += gap * (1 - Math.exp(-dt * 5.5));
    else this.at = this.target;
    if (!moving && !this.dirty) return false;
    this.dirty = false;

    const n = this.shots.length - 1;
    const i = Math.min(Math.max(Math.floor(this.at), 0), n - 1);
    const f = Math.min(Math.max(this.at - i, 0), 1);
    const a = this.shots[i];
    const b = this.shots[i + 1];
    const u = THREE.MathUtils.lerp(this.stops[i], this.stops[i + 1], f) / this.stops[n];
    const cam = this.camera;
    this.eye.getPoint(u, cam.position);
    cam.fov = THREE.MathUtils.lerp(a.fov, b.fov, f);
    cam.lookAt(this.look.getPoint(u));
    // Slide the picture so the subject sits in the part no panel covers
    const side = THREE.MathUtils.lerp(a.side, b.side, f);
    const lift = THREE.MathUtils.lerp(a.lift ?? 0, b.lift ?? 0, f);
    cam.setViewOffset(this.w, this.h, -side * this.w * 0.2, -lift * this.h, this.w, this.h);
    cam.updateProjectionMatrix();
    return moving;
  }
}
