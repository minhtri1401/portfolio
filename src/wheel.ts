/*
 * Notched mouse wheels on macOS move the page in steps: Chrome and Safari there draw each notch
 * as one jump. This turns those steps, and only those, into one continuous movement.
 * Everything else (trackpads, Magic Mouse, touch, other systems, Firefox) already moves smoothly
 * and stays with the browser.
 */

/** macOS counts a notched wheel in lines, held as 16.16 fixed-point numbers, and browsers draw a line as 40 px. */
const STEPS_PER_PX = 65536 / 40;
/**
 * How firmly the page follows the wheel. One flick of a real mouse packs over 1000 px into 0.1 s and is
 * followed by half a second of nothing, so the glide has to last long enough to join one flick to the next.
 */
const PULL = 8;
/** macOS speeds a flick up steeply. Movement past this many pixels in one event counts for less. */
const EASY = 100;
const REST = 0.35;
const soften = (d: number) => Math.sign(d) * (Math.min(Math.abs(d), EASY) + Math.max(Math.abs(d) - EASY, 0) * REST);

const whole = (n: number, slack: number) => Math.abs(n - Math.round(n)) <= slack;

/** A pixel or a clean part of one, which is what trackpads report. Notches almost never land on one. */
const clean = (px: number) => whole(px * 4, 5e-4);

/**
 * True only for a delta that fits the notched wheel's odd fractions. When in doubt the answer is no.
 * Past 600 px the browser's own rounding hides the pattern.
 */
export function isNotch(delta: number, zoom: number) {
  const px = Math.abs(delta) * zoom;
  return px >= 3.9 && px <= 600 && !clean(px) && whole(px * STEPS_PER_PX, 0.02 + px * 2e-4);
}

/** Something between the pointer and the page that scrolls by itself. */
const nested = (e: WheelEvent) => e.composedPath().some((el) => {
  if (!(el instanceof HTMLElement) || el === document.body || el === document.documentElement) return false;
  return el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY);
});

/** Starts easing. `onMove` runs after every eased step. Returns whether the page is being eased right now. */
export function easeWheel(calm: MediaQueryList, onMove: () => void) {
  let active = false;
  let at = 0;
  let to = 0;
  let speed = 0;
  let put = 0;
  let last = 0;
  let raf = 0;
  let notched = -Infinity;

  const stop = () => {
    active = false;
    speed = 0;
    cancelAnimationFrame(raf);
  };
  const step = (now: number) => {
    // Someone else moved the page: scrollbar, find, history, a script. It is theirs now.
    if (Math.abs(scrollY - put) > 1) return stop();
    const dt = Math.min(last ? now - last : 1000 / 60, 50) / 1000;
    last = now;
    const gap = at - to;
    const push = (speed + PULL * gap) * dt;
    const fade = Math.exp(-PULL * dt);
    at = to + (gap + push) * fade;
    speed = (speed - PULL * push) * fade;
    const done = Math.abs(at - to) < 0.4 && Math.abs(speed) < 12;
    scrollTo({ top: done ? to : at, behavior: 'instant' });
    put = scrollY;
    onMove();
    if (done) stop();
    else raf = requestAnimationFrame(step);
  };

  const mac = /^Mac/.test(navigator.platform) && !navigator.maxTouchPoints;
  if (mac) {
    addEventListener('wheel', (e) => {
      const sure = isNotch(e.deltaY, devicePixelRatio);
      if (sure) notched = e.timeStamp;
      // In the middle of a run, the odd notch that is very large or lands on a clean pixel still counts
      const size = Math.abs(e.deltaY) * devicePixelRatio;
      const notch = sure || (e.timeStamp - notched < 250 && (size > 600 || (clean(size) && whole(size / 1.25, 1e-3))));
      const plain = !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !e.deltaX && e.deltaMode === 0;
      if (!plain || calm.matches || e.defaultPrevented || !e.cancelable
        || !notch || nested(e)) {
        stop();
        return;
      }
      const end = document.documentElement.scrollHeight - innerHeight;
      // Turning back answers at once instead of first paying off what is left of the glide
      const from = active && (to - at) * e.deltaY >= 0 ? to : scrollY;
      const reach = innerHeight * 1.1;
      const next = Math.min(Math.max(from + soften(e.deltaY), 0, scrollY - reach), end, scrollY + reach);
      // Also at the ends of the page, where the browser's own bounce would fight the next step
      e.preventDefault();
      to = next;
      if (active || next === from) return;
      active = true;
      at = put = scrollY;
      last = 0;
      raf = requestAnimationFrame(step);
    }, { passive: false });
    for (const kind of ['touchstart', 'pointerdown', 'popstate', 'hashchange']) {
      addEventListener(kind, stop, { passive: true, capture: true });
    }
    addEventListener('keydown', (e) => {
      if (!/^(Shift|Control|Alt|Meta|CapsLock)/.test(e.key)) stop();
    }, { capture: true });
  }
  return () => active;
}
