import type { Quality, SceneHandle } from './scene';
import type { Play } from './scene/traffic';
import { easeWheel } from './wheel';

const root = document.documentElement;
const query = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const crossing = document.querySelector<HTMLElement>('.crossing')!;
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const shots = [...document.querySelectorAll<HTMLElement>('[data-shot]')];

/* Copy button: only appears where the clipboard works. */
const copy = document.querySelector<HTMLButtonElement>('.copy')!;
if (navigator.clipboard) {
  const idle = copy.textContent;
  copy.hidden = false;
  copy.setAttribute('aria-live', 'polite');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copy.dataset.copy!);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Could not copy, please select the address';
    }
    setTimeout(() => (copy.textContent = idle), 2400);
  });
}

/* The phone menu closes once it has been used. */
const menu = document.querySelector<HTMLDetailsElement>('.menu')!;
menu.addEventListener('click', (e) => (e.target as Element).closest('a') && (menu.open = false));
menu.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !menu.open) return;
  menu.open = false;
  menu.querySelector('summary')!.focus();
});

/* Message traces play when they come into view, and again on request. */
let onReplay: ((play: Play) => void) | undefined;
const playTrace = (trace: Element) => {
  trace.classList.remove('is-playing');
  void (trace as HTMLElement).offsetWidth;
  trace.classList.add('is-playing');
};
if (!calm.matches) {
  root.classList.add('motion');
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      playTrace(e.target);
      seen.unobserve(e.target);
    }
  }, { threshold: 0.45 });
  document.querySelectorAll('[data-trace]').forEach((t) => {
    seen.observe(t);
    t.querySelector('[data-replay]')!.addEventListener('click', () => {
      playTrace(t);
      onReplay?.(t.closest<HTMLElement>('[data-play]')!.dataset.play as Play);
    });
  });
}

/* Links to a section glide there. Wheel, touch, keys or a press anywhere hand the page straight back. */
type Glide = { link: HTMLAnchorElement; from: number; to: number; seconds: number; start: number; far: boolean };
let gliding: Glide | undefined;
let onGlide: (() => void) | undefined;
const easing = easeWheel(calm, () => onGlide?.());

const landing = (el: Element) => {
  const y = el.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(root).scrollPaddingTop || '0');
  return Math.min(Math.max(y, 0), root.scrollHeight - innerHeight);
};
const glide = (now: number) => {
  const g = gliding;
  if (!g) return;
  g.start ||= now;
  const t = Math.min((now - g.start) / 1000 / g.seconds, 1);
  // Quick to start, long to settle, no jolt at either end
  const x = t ** 0.8;
  scrollTo({ top: g.from + (g.to - g.from) * x * x * x * (x * (6 * x - 15) + 10), behavior: 'instant' });
  if (t < 1) {
    requestAnimationFrame(glide);
    return;
  }
  gliding = undefined;
  onGlide?.();
  // Let the browser finish the navigation itself: exact position, address, history and focus
  g.link.click();
};
const release = () => {
  if (!gliding) return;
  gliding = undefined;
  onGlide?.();
};
for (const kind of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
  addEventListener(kind, release, { passive: true, capture: true });
}
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
  // Keyboard presses arrive with no detail: those, and the closing click above, stay instant
  if (!link || !e.detail || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || calm.matches) return;
  const target = document.querySelector(link.hash);
  if (!target) return;
  e.preventDefault();
  const to = landing(target);
  const distance = Math.abs(to - scrollY);
  if (distance < 2) {
    link.click();
    return;
  }
  const seconds = Math.min(0.5 + Math.sqrt(distance) * 0.0125, 1.6);
  gliding = { link, from: scrollY, to, seconds, start: 0, far: distance > innerHeight * 2.5 };
  onGlide?.();
  requestAnimationFrame(glide);
});

/** Which version of the bridge this device gets. `null` keeps the still pictures. */
function choose(): Quality | null {
  const asked = query.get('quality');
  if (asked === 'still') return null;
  if (calm.matches) return null;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return null;
  if (asked === 'full' || asked === 'mid' || asked === 'light') return asked;
  const memory = nav.deviceMemory ?? 8;
  if (memory <= 2 || navigator.hardwareConcurrency <= 2) return null;
  const probe = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!probe) return null;
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  if (memory <= 4) return 'light';
  return matchMedia('(pointer: coarse), (max-width: 899px)').matches ? 'mid' : 'full';
}

async function start(quality: Quality) {
  const { createScene } = await import('./scene');
  let scene: SceneHandle;
  try {
    scene = createScene(canvas, quality, document.querySelector<HTMLElement>('#chips'));
  } catch {
    return;
  }

  // The layout grows when the scene takes over; keep whatever is being read in place.
  const anchor = shots.concat([...document.querySelectorAll<HTMLElement>('main > section, footer')])
    .filter((el) => el.getBoundingClientRect().top <= innerHeight * 0.5).pop();
  const before = anchor?.getBoundingClientRect().top ?? 0;
  root.classList.add('live');
  if (anchor && scrollY > 0) scrollBy(0, anchor.getBoundingClientRect().top - before);

  const cap = quality === 'full' ? 1.75 : quality === 'mid' ? 1.6 : 1;
  /** Where each stop is read: the scroll range, and the camera's travel at either end of it. */
  let reads: { from: number; to: number; enter: number; leave: number; drift: number }[] = [];
  let size = '';

  const measure = () => {
    const stage = canvas.parentElement!;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (`${w}x${h}` !== size) {
      size = `${w}x${h}`;
      scene.resize(w, h, Math.min(devicePixelRatio, cap));
    }
    // Beside a panel the view is exact halfway through the read; above one, as the panel arrives
    const [enter, leave, exact, creep] = innerWidth >= 900 ? [0.3, 0.7, 0.5, 0.13] : [0.82, 0.54, 0.15, 0.06];
    const { marks } = scene.rig;
    const ranges = shots.map((el, i) => {
      const box = (el.querySelector('.panel') ?? el).getBoundingClientRect();
      const top = box.top + scrollY;
      if (i === 0) return [0, 0];
      if (i === shots.length - 1) return [top + box.height - h * 0.95, top + box.height - h * 0.95];
      if (innerWidth < 900) {
        const end = top + box.height - h * leave;
        return [Math.min(top - h * enter, end), end];
      }
      // The read is centred on the panel, and no shorter on a tall screen than on a laptop
      const middle = top + box.height / 2 - h / 2;
      const half = Math.max((box.height - (leave - enter) * Math.min(h, 900)) / 2, 40);
      return [middle - half, middle + half];
    });
    // While a stop is read the camera keeps creeping, at a small share of the speed of the flights around it
    const pace = ranges.map(([, to], i) => i < ranges.length - 1 ? (marks[i + 1] - marks[i]) / (ranges[i + 1][0] - to) : Infinity);
    reads = ranges.map(([from, to], i) => {
      const drift = creep * Math.min(pace[i], pace[i - 1] ?? Infinity);
      const crept = drift * (to - from);
      return { from, to, enter: marks[i] - crept * exact, leave: marks[i] + crept * (1 - exact), drift };
    });
    aim();
  };

  /** Camera travel for a scroll position. Its rate of change has no steps anywhere on the crossing. */
  const travel = (y: number) => {
    let i = 0;
    while (i < reads.length - 1 && y >= reads[i + 1].from) i++;
    const a = reads[i];
    const b = reads[i + 1];
    if (y <= a.to || !b) return a.enter + a.drift * (y - a.from);
    // Flight: gather speed, cruise, slow down
    const span = b.from - a.to;
    const t = (y - a.to) / span;
    const ramp = 0.4;
    const eased = (x: number) => ramp * (x ** 3 - x ** 4 / 2);
    const cruised = t < ramp ? eased(t / ramp)
      : t > 1 - ramp ? 1 - ramp - eased((1 - t) / ramp)
      : ramp / 2 + t - ramp;
    const crept = span * (a.drift * t + ((b.drift - a.drift) * t * t) / 2);
    const rest = b.enter - a.leave - (span * (a.drift + b.drift)) / 2;
    return a.leave + crept + (rest * cruised) / (1 - ramp);
  };

  let visible = true;
  let current = -1;
  const aim = () => {
    // A page that is already eased needs less easing from the camera, or the two add up to lag
    scene.rig.pull = easing() || gliding ? 22 : 9.5;
    // During a long glide the camera already flies straight to where the page will land
    const goal = travel(gliding?.far ? gliding.to : scrollY);
    if (visible) scene.rig.seek(goal, gliding?.far ? gliding.seconds + 0.25 : undefined);
    else scene.rig.jump(scene.rig.shotAt(goal));
    const near = Math.round(scene.rig.shotAt(goal));
    // Messages wait for the landing
    if (near !== current && !gliding) {
      current = near;
      const play = shots[near]?.dataset.play as Play | undefined;
      if (play) scene.play(play);
    }
    wake();
  };

  let raf = 0;
  let last = 0;
  let slow = 0;
  let counted = 0;
  let heavy = false;
  const frame = (now: number) => {
    raf = 0;
    if (!visible || document.hidden) return;
    const gap = last ? now - last : 16;
    last = now;
    if (scene.frame(Math.min(gap, 60) / 1000)) wake();
    else {
      last = 0;
      // Resizing the picture costs a frame or two, so it waits until nothing moves
      if (heavy) scene.demote();
      heavy = false;
    }
    // Long frames on real movement: step the picture down
    if (gap > 1 && gap < 400) {
      counted++;
      if (gap > 40) slow++;
      if (counted >= 45) {
        if (slow > 22 && !query.has('quality')) heavy = true;
        counted = slow = 0;
      }
    }
  };
  const wake = () => {
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
  };

  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    last = 0;
    wake();
  }).observe(crossing);
  document.addEventListener('visibilitychange', () => {
    last = 0;
    wake();
  });
  addEventListener('scroll', aim, { passive: true });
  new ResizeObserver(measure).observe(document.body);
  addEventListener('resize', measure);
  const retreat = () => {
    visible = false;
    onReplay = onGlide = undefined;
    root.classList.remove('live', 'drawn');
  };
  canvas.addEventListener('webglcontextlost', retreat);
  calm.addEventListener('change', () => calm.matches && retreat());
  onReplay = (play) => {
    // On phones the panel hides the deck: lift it so the road below is in view while the messages run
    if (innerWidth < 900) {
      const panel = document.querySelector(`[data-play=${play}] .panel`)!.getBoundingClientRect();
      const room = panel.bottom - innerHeight * 0.44;
      if (room > 0) scrollBy({ top: room, behavior: 'smooth' });
    }
    scene.play(play);
    wake();
  };

  onGlide = aim;
  measure();
  scene.rig.jump(scene.rig.shotAt(travel(scrollY)));
  scene.frame(0);
  scene.warm();
  scene.frame(0);
  requestAnimationFrame(() => root.classList.add('drawn'));
  wake();
  if (query.has('debug')) Object.assign(window, { bridge: scene, bridgeWake: wake });
}

const quality = choose();
if (quality) {
  const go = () => void start(quality);
  if (document.readyState === 'complete') go();
  else addEventListener('load', go, { once: true });
}
