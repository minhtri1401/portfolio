import type { Quality, SceneHandle } from './scene';
import type { Play } from './scene/traffic';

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
  /** Scroll range over which each view holds still. The camera travels between ranges. */
  let holds: [number, number][] = [];
  let size = '';

  const measure = () => {
    const stage = canvas.parentElement!;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (`${w}x${h}` !== size) {
      size = `${w}x${h}`;
      scene.resize(w, h, Math.min(devicePixelRatio, cap));
    }
    const settle = innerWidth >= 900 ? 0.55 : 0.74;
    holds = shots.map((el, i) => {
      const box = (el.querySelector('.panel') ?? el).getBoundingClientRect();
      const top = box.top + scrollY;
      if (i === 0) return [top, top + h * 0.12];
      if (i === shots.length - 1) return [top + box.height - h * 1.1, Infinity];
      return [top - h * settle, top + box.height - h * (settle > 0.6 ? 0.3 : 0.45)];
    });
    aim();
  };

  let current = -1;
  const aim = () => {
    const y = scrollY;
    let i = 0;
    while (i < holds.length - 1 && y >= holds[i + 1][0]) i++;
    let at = i;
    if (i < holds.length - 1 && y > holds[i][1]) {
      const g = Math.min((y - holds[i][1]) / (holds[i + 1][0] - holds[i][1]), 1);
      at = i + g * g * (3 - 2 * g);
    }
    scene.rig.target = at;
    const near = Math.round(at);
    if (near !== current) {
      current = near;
      const play = shots[near]?.dataset.play as Play | undefined;
      if (play) scene.play(play);
    }
    wake();
  };

  let raf = 0;
  let last = 0;
  let visible = true;
  let slow = 0;
  let counted = 0;
  const frame = (now: number) => {
    raf = 0;
    if (!visible || document.hidden) return;
    const gap = last ? now - last : 16;
    last = now;
    if (scene.frame(Math.min(gap, 60) / 1000)) wake();
    else last = 0;
    // Long frames on real movement: step the picture down
    if (gap > 1 && gap < 400) {
      counted++;
      if (gap > 40) slow++;
      if (counted >= 45) {
        if (slow > 22 && !query.has('quality')) scene.demote();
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
    onReplay = undefined;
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

  measure();
  scene.rig.jump(scene.rig.target);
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
