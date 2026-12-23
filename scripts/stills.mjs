/*
 * Renders every still on the site from the live 3D scene: posters, the per-stop
 * pictures used without WebGL or with reduced motion, and the share image.
 * Usage: CHROMIUM=/path/to/chromium npm run stills
 */
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createServer } from 'vite';

const out = fileURLToPath(new URL('../public/', import.meta.url));
await mkdir(`${out}stills`, { recursive: true });

const server = await createServer({ server: { port: 5231, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});

// name, shot, play, seconds into the play
const SHOTS = [
  ['hero', 0, 'hero', 2.6], ['mosu', 1, 'mosu', 5.6], ['viper', 2, 'viper', 1.5], ['mpc', 3, 'mpc', 1.6],
  ['kmp', 4, 'kmp', 1.6], ['ava', 5, 'ava', 2.9], ['close', 7],
];

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('http://localhost:5231/?quality=full&debug');
  await page.waitForFunction(() => 'bridge' in window, null, { timeout: 60000 });
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(1200);

  const grab = async (shot, play, seconds, w, h) => {
    const url = await page.evaluate(([shot, play, seconds, w, h]) => {
      const b = window.bridge;
      b.resize(w, h, 2);
      b.rig.jump(shot);
      if (play) {
        b.play(play);
        for (let t = 0; t < seconds; t += 0.05) b.frame(0.05);
      }
      b.frame(0);
      return document.querySelector('#scene').toDataURL('image/png');
    }, [shot, play, seconds, w, h]);
    const image = Buffer.from(url.split(',')[1], 'base64');
    const { channels } = await sharp(image).stats();
    if (channels.every((c) => c.stdev < 8)) throw new Error(`Blank render at shot ${shot}`);
    return image;
  };

  for (const [name, shot, play, seconds] of SHOTS) {
    const wide = name === 'hero' ? [1440, 900, 1920] : [1440, 900, 1600];
    const tall = name === 'hero' ? [390, 844, 860] : [390, 468, 800];
    for (const [suffix, [w, h, width]] of [['wide', wide], ['tall', tall]]) {
      const png = await grab(shot, play, seconds, w, h);
      const info = await sharp(png).resize({ width }).webp({ quality: 74, effort: 6 }).toFile(`${out}stills/${name}-${suffix}.webp`);
      console.log(`${name}-${suffix}.webp ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)} KB`);
    }
  }

  // Side elevation on a clear ground: 575 m of deck, cut 14 m below road level
  const flat = await page.evaluate(() => {
    window.bridge.elevation(1440, 326, -330, 245, 0);
    return document.querySelector('#scene').toDataURL('image/png');
  });
  const strip = await sharp(Buffer.from(flat.split(',')[1], 'base64')).resize({ width: 2400 })
    .webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(`${out}stills/elevation.webp`);
  console.log(`elevation.webp ${strip.width}x${strip.height} ${(strip.size / 1024).toFixed(0)} KB`);

  // Share image: the hero view with the headline set in the site's own type
  const card = (await grab(0, 'hero', 2.6, 1200, 630)).toString('base64');
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.evaluate(async (data) => {
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;inset:0;z-index:99;color:#fff;padding:52px 60px;background:url(data:image/png;base64,${data}) center/cover`;
    el.innerHTML = `<p style="font:700 64px/1.02 Archivo;font-stretch:122%;letter-spacing:-.03em;max-width:9.6em;margin:0">I build both sides of the bridge.</p>
      <p style="font:600 25px/1.35 Archivo;margin:18px 0 0">Dang Huynh Minh Tri, senior mobile engineer</p>`;
    document.body.append(el);
    await document.fonts.ready;
    await new Promise((r) => setTimeout(r, 400));
  }, card);
  const og = await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 630 } });
  const info = await sharp(og).jpeg({ quality: 84, mozjpeg: true }).toFile(`${out}og.jpg`);
  console.log(`og.jpg ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)} KB`);
} finally {
  await browser.close();
  await server.close();
}
