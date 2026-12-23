import * as THREE from 'three';
import { buildBridge } from './bridge';
import { buildCity, buildLetters } from './city';
import { BACK_SPAN, MAIN_SPAN } from './shape';
import { bakeSky, FOG, SUN } from './sky';
import { buildWater } from './water';
import { Rig } from './rig';
import { Traffic, type Play } from './traffic';

export type Quality = 'full' | 'mid' | 'light';
export const KOTLIN = 0xa3148f;
export const FLUTTER = 0x0f62c4;

export type SceneHandle = ReturnType<typeof createScene>;

export function createScene(canvas: HTMLCanvasElement, quality: Quality, chips: HTMLElement | null) {
  const full = quality === 'full';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const sky = bakeSky(renderer, full ? 2048 : 1024);
  scene.background = sky.texture;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(sky.texture).texture;
  scene.environmentIntensity = 0.62;
  pmrem.dispose();
  scene.fog = new THREE.FogExp2(FOG, 0.00145);

  const sun = new THREE.DirectionalLight(0xffd699, 5);
  sun.position.copy(SUN).multiplyScalar(420).add(new THREE.Vector3(-40, 0, 0));
  sun.target.position.set(-40, 20, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(full ? 4096 : 2048);
  Object.assign(sun.shadow.camera, { left: -330, right: 330, top: 190, bottom: -190, near: 40, far: 900 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.35;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const bridge = buildBridge();
  scene.add(bridge, buildCity(quality === 'light' ? 0.6 : 1));
  let river = buildWater(full ? 1024 : quality === 'mid' ? 512 : 0);
  scene.add(river.mesh);

  const k = buildLetters('KOTLIN', KOTLIN, 9);
  k.group.position.set(MAIN_SPAN + 92, 4, 32);
  k.group.rotation.y = -0.05;
  const f = buildLetters('FLUTTER', FLUTTER, 9);
  f.group.position.set(BACK_SPAN - 32, 4, 32);
  f.group.rotation.y = -0.2;
  scene.add(k.group, f.group);

  // Portrait frames cannot hold both banks, so the names also float either side of the pylon
  const barges = new THREE.Group();
  for (const [word, colour, x] of [['KOTLIN', KOTLIN, -36], ['FLUTTER', FLUTTER, 33]] as const) {
    const sign = buildLetters(word, colour, 5).group;
    sign.position.set(x, 1.6, 40);
    barges.add(sign);
  }
  scene.add(barges);

  const rig = new Rig();
  const traffic = new Traffic(chips);
  scene.add(traffic.group);

  // A bank's name belongs to the shots that show that bank; in between it sinks out of the way.
  const between = (at: number, from: number, to: number) =>
    THREE.MathUtils.smoothstep(at, from - 0.3, from) * (1 - THREE.MathUtils.smoothstep(at, to, to + 0.3));
  const raised = new Map<THREE.Group, number>();
  /** Raises or sinks each name. Returns true while one is still on its way. */
  const signs = (at: number, dt: number) => {
    let busy = false;
    const show = (g: THREE.Group, want: number) => {
      const was = raised.get(g) ?? want;
      // A direct flight can change the answer at once; the sign still takes its time
      let v = dt > 0 ? THREE.MathUtils.damp(was, want, 9, dt) : want;
      if (Math.abs(v - want) < 0.004) v = want;
      else busy = true;
      raised.set(g, v);
      g.visible = v > 0.01;
      g.scale.y = Math.max(v, 0.01);
    };
    show(k.group, Math.max(between(at, rig.narrow ? 0.9 : -1, 1.15), between(at, 5.8, 9)));
    show(f.group, Math.max(rig.narrow ? 0 : between(at, -1, 0.3), between(at, 4.8, 6.3)));
    show(barges, rig.narrow ? between(at, -1, 0.4) : 0);
    return busy;
  };

  let time = 20;
  let width = 1;
  let height = 1;
  let dpr = 1;
  let demoted = 0;
  renderer.shadowMap.needsUpdate = true;

  /** Draws everything once, seen or not, so nothing has to be built or uploaded in the middle of a move. */
  const warm = () => {
    const kept: [THREE.Object3D, boolean, boolean][] = [];
    scene.traverse((o) => {
      kept.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    });
    renderer.render(scene, rig.camera);
    for (const [o, visible, culled] of kept) {
      o.visible = visible;
      o.frustumCulled = culled;
    }
  };

  return {
    renderer,
    rig,
    warm,
    resize(w: number, h: number, ratio: number) {
      width = w;
      height = h;
      dpr = demoted ? Math.min(ratio, 1) : ratio;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      rig.resize(w, h);
    },
    play(kind: Play) {
      traffic.play(kind);
    },
    /** Advances everything and draws once. Returns true while something is still moving. */
    frame(dt: number) {
      const moving = rig.update(dt);
      const rising = signs(rig.at, dt);
      const busy = traffic.update(dt, rig.camera, width, height);
      time += dt;
      river.tick(time);
      renderer.render(scene, rig.camera);
      return moving || rising || busy;
    },
    /** Steps the picture down when frames run long: resolution first, then the mirrored river. */
    demote() {
      demoted++;
      if (demoted === 1) {
        renderer.setPixelRatio(Math.min(dpr, 1));
        renderer.setSize(width, height, false);
      } else if (demoted === 2) {
        scene.remove(river.mesh);
        river = buildWater(0);
        scene.add(river.mesh);
      }
      renderer.render(scene, rig.camera);
      return demoted;
    },
    /** The bridge alone on a clear ground, side on, for the skills section. */
    elevation(w: number, h: number, x0: number, x1: number, y0: number) {
      const only = scene.children.filter((o) => o !== bridge && !(o instanceof THREE.Light) && o.visible);
      only.forEach((o) => (o.visible = false));
      const { background, fog } = scene;
      scene.background = scene.fog = null;
      renderer.setClearColor(0, 0);
      renderer.setPixelRatio(2);
      renderer.setSize(w, h, false);
      const cam = new THREE.OrthographicCamera(x0, x1, y0 + ((x1 - x0) * h) / w, y0, 1, 900);
      cam.position.set(0, 0, 400);
      cam.layers.enable(1);
      renderer.render(scene, cam);
      only.forEach((o) => (o.visible = true));
      Object.assign(scene, { background, fog });
    },
    dispose() {
      renderer.dispose();
      sky.dispose();
    },
  };
}
