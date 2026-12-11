// Builds LaunchBox media from a deterministic, real Big Top Trapeze run.
//
//   node scripts/launchbox-media.mjs [--ref latest] [--art-only]
//
// --ref . captures this checkout; another ref is built in a temporary worktree.
// --art-only recomposes posters from the captured gameplay still.
import { chromium } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// --- Per-game settings -----------------------------------------------------------------------------
const GAME = {
  title: 'Big Top Trapeze',
  tagline: 'Swing. Release. Catch the next bar.',
  // A generated sixth bar leaves the performer, several bars and the audience on screen.
  query: '?test&seed=42&bar=5',
  ready: () => Boolean(window.bigtop?.flow && window.bigtop.view.scale > 0),
  logo: { font: '900 {size}px "Arial Black", "Helvetica Neue", sans-serif', fill: '#fff3d6', secondFill: '#f4c14a', ink: '#3a0612', gloss: 'rgba(255,255,255,0.18)' },
  colors: { dark: '#12030a', mid: '#3a0612', accent: '#f4c14a', text: '#fff3d6' },
  scene: { cropTop: 250, boxTop: 320, focusY: 780 },
  /** Real Space input: start, build a swing, release, then re-grab during flight. */
  async play(page, ms) {
    await page.keyboard.press('Space');
    let held = false;
    let regrabAt = null;
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const state = await page.evaluate(() => {
        const { flow } = window.bigtop;
        return { phase: flow.phase, mode: flow.sim.flyer.mode, t: flow.sim.flyer.t };
      });
      if (state.phase !== 'play') {
        if (held) { await page.keyboard.up('Space'); held = false; }
        await page.keyboard.press('Space');
      } else if ((state.mode === 'ready' || state.mode === 'swing') && !held) {
        await page.keyboard.down('Space');
        held = true;
      } else if (state.mode === 'swing' && held && state.t >= 3.1) {
        await page.keyboard.up('Space');
        held = false;
        regrabAt = state.t + 0.22;
      } else if (state.mode === 'fly' && !held && regrabAt !== null && state.t >= regrabAt) {
        await page.keyboard.down('Space');
        held = true;
        regrabAt = null;
      } else if (state.mode === 'net' && held) {
        await page.keyboard.up('Space');
        held = false;
      }
      await page.waitForTimeout(40);
    }
    if (held) await page.keyboard.up('Space');
  },
};
// ---------------------------------------------------------------------------------------------------

const SCREEN = { width: 1050, height: 1680 };
const VIDEO_SECONDS = 30;
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(repo, 'docs/launchbox');
const ref = process.argv.includes('--ref') ? process.argv[process.argv.indexOf('--ref') + 1] : 'latest';
const artOnly = process.argv.includes('--art-only');
const name = 'Big Top Trapeze-01';
const image = (type) => join(out, 'Images/Arcade', type, `${name}.png`);
const run = (cmd, args, cwd = repo) => execFileSync(cmd, args, { cwd, timeout: 120_000, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
const font = (px) => GAME.logo.font.replace('{size}', px).replaceAll('"', "'");
const { dark, accent, text } = GAME.colors;
const hasFfmpeg = () => {
  try { execFileSync(FFMPEG, ['-version'], { stdio: 'ignore' }); return true; }
  catch { return false; }
};

const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(error => error ? reject(error) : resolve(port));
  });
});

const work = mkdtempSync(join(tmpdir(), 'bigtop-launchbox-media-'));
let source = repo;
let checkout = source;
let devServer;
if (ref !== '.' && !artOnly) {
  source = join(work, 'src');
  checkout = source;
  run('git', ['worktree', 'add', '--detach', source, ref]);
  symlinkSync(join(repo, 'node_modules'), join(source, 'node_modules'));
}
const commit = run('git', ['rev-parse', '--short', 'HEAD'], source);
if (!artOnly) {
  console.log(`capturing ${GAME.title} at ${ref} (${commit})`);
  const port = await freePort();
  devServer = spawn('npm', ['run', 'dev', '--', '--port', String(port), '--strictPort'], {
    cwd: source,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const origin = `http://127.0.0.1:${port}`;
  let output = '';
  devServer.stdout.on('data', chunk => { output += chunk; });
  devServer.stderr.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch { /* Vite is still starting. */ }
    if (devServer.exitCode !== null) throw new Error(`Vite dev server exited: ${output}`);
    await pause(100);
  }
  if (Date.now() >= deadline) throw new Error(`Timed out starting Vite dev server: ${output}`);
  source = origin;
}
const url = source.startsWith('http') ? `${source}${GAME.query}` : `file://${join(source, 'dist/index.html')}${GAME.query}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
try {
  for (const type of ['Screenshot - Game Title', 'Screenshot - Gameplay', 'Clear Logo', 'Box - Front', 'Banner', 'Fanart - Background']) {
    mkdirSync(dirname(image(type)), { recursive: true });
  }
  mkdirSync(join(out, 'Videos/Arcade'), { recursive: true });
  if (!artOnly) await capture();

  const art = await browser.newPage({ viewport: { width: 2000, height: 2000 }, deviceScaleFactor: 1 });
  const logo = await art.evaluate(drawLogo, { text: GAME.title.toUpperCase(), ...GAME.logo });
  writeFileSync(image('Clear Logo'), Buffer.from(logo.split(',')[1], 'base64'));
  const dataUrl = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;
  const assets = { logo, play: dataUrl(image('Screenshot - Gameplay')) };
  await compose(art, image('Box - Front'), 1000, 1500, boxFront(assets));
  await compose(art, image('Banner'), 1000, 185, banner(assets));
  await compose(art, image('Fanart - Background'), SCREEN.width, SCREEN.height, fanart(assets));
  await art.close();
  console.log(`wrote ${out}`);
} finally {
  await browser.close();
  if (devServer && !devServer.killed) devServer.kill('SIGTERM');
  if (checkout !== repo) run('git', ['worktree', 'remove', '--force', checkout]);
  rmSync(work, { recursive: true, force: true });
}

async function capture() {
  const errors = [];
  const page = await browser.newPage({ viewport: SCREEN, deviceScaleFactor: 1 });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(url);
  await page.waitForFunction(GAME.ready);
  await page.waitForTimeout(350);
  await page.screenshot({ path: image('Screenshot - Game Title') });
  await startFlight(page);
  await page.screenshot({ path: image('Screenshot - Gameplay') });
  mkdirSync(join(repo, 'docs/media'), { recursive: true });
  copyFileSync(image('Screenshot - Gameplay'), join(repo, 'docs/media/portrait.png'));
  await page.close();
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);

  if (!hasFfmpeg()) {
    console.warn('ffmpeg is unavailable; skipped the gameplay video snap.');
    return;
  }
  const videoDir = join(work, 'video');
  const context = await browser.newContext({ viewport: SCREEN, deviceScaleFactor: 1, recordVideo: { dir: videoDir, size: SCREEN } });
  const videoPage = await context.newPage();
  const videoErrors = [];
  videoPage.on('pageerror', (error) => videoErrors.push(error.message));
  await videoPage.goto(url);
  await videoPage.waitForFunction(GAME.ready);
  const started = Date.now();
  await GAME.play(videoPage, VIDEO_SECONDS * 1000 + 700);
  const lead = (Date.now() - started - VIDEO_SECONDS * 1000) / 1000;
  await context.close();
  if (videoErrors.length) throw new Error(`video page errors: ${videoErrors.join('; ')}`);
  const webm = join(videoDir, readdirSync(videoDir)[0]);
  run(FFMPEG, ['-nostdin', '-loglevel', 'error', '-y', '-ss', Math.max(0, lead).toFixed(2), '-i', webm, '-t', String(VIDEO_SECONDS),
    '-vf', 'scale=720:-2,fps=30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an',
    join(out, 'Videos/Arcade', `${name}.mp4`)]);
  writeFileSync(join(out, 'SOURCE.txt'), `${GAME.title} media captured from ${ref} (${commit}) by scripts/launchbox-media.mjs\n`);
}

async function startFlight(page) {
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.bigtop.flow.phase === 'play');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.bigtop.flow.sim.flyer.mode === 'swing' && window.bigtop.flow.sim.flyer.t >= 3.1, null, { timeout: 12_000 });
  await page.keyboard.up('Space');
  await page.waitForFunction(() => window.bigtop.flow.sim.flyer.mode === 'fly' && window.bigtop.flow.sim.flyer.t > 0.14, null, { timeout: 8_000 });
}

/** Runs in the browser: circus lettering on a transparent canvas, trimmed to its ink. */
function drawLogo({ text: title, font: logoFont, fill, secondFill, ink, gloss }) {
  const size = 190;
  const canvas = document.createElement('canvas');
  canvas.width = 2600; canvas.height = 700;
  const context = canvas.getContext('2d');
  context.font = logoFont.replace('{size}', size);
  context.textAlign = 'center'; context.textBaseline = 'middle'; context.lineJoin = 'round';
  const x = canvas.width / 2, y = canvas.height / 2;
  context.lineWidth = size * 0.2;
  context.strokeStyle = ink; context.strokeText(title, x, y + size * 0.06);
  context.fillStyle = fill; context.fillText(title, x, y);
  context.save();
  context.beginPath(); context.rect(x, 0, canvas.width, canvas.height); context.clip();
  context.fillStyle = secondFill; context.fillText(title, x, y); context.restore();
  context.save();
  context.beginPath(); context.rect(0, y - size * 0.5, canvas.width, size * 0.28); context.clip();
  context.fillStyle = gloss; context.fillText(title, x, y); context.restore();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let [left, top, right, bottom] = [canvas.width, canvas.height, 0, 0];
  for (let i = 3; i < data.length; i += 4) {
    if (!data[i]) continue;
    const pixel = (i - 3) / 4, px = pixel % canvas.width, py = (pixel - px) / canvas.width;
    left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py);
  }
  const pad = 12, output = document.createElement('canvas');
  output.width = right - left + 1 + pad * 2; output.height = bottom - top + 1 + pad * 2;
  output.getContext('2d').drawImage(canvas, left, top, right - left + 1, bottom - top + 1, pad, pad, right - left + 1, bottom - top + 1);
  return output.toDataURL('image/png');
}

async function compose(page, file, width, height, html) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<!doctype html><style>*{box-sizing:border-box}html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}</style>${html}`);
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode()));
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await page.screenshot({ path: file });
}

function boxFront({ logo, play }) {
  return `<div style="position:relative;width:1000px;height:1500px;background:${dark};overflow:hidden;border:14px solid #3a0612">
    <div style="position:absolute;left:-25px;top:${GAME.scene.boxTop}px;width:1050px;bottom:0;overflow:hidden"><img src="${play}" style="position:absolute;left:0;top:-${GAME.scene.cropTop}px;width:1050px;height:1680px"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(${dark} 0%, ${dark}ee 18%, transparent 38%, transparent 70%, ${dark}f0 89%, ${dark} 100%)"></div>
    <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 55%, transparent 50%, ${dark}cc 100%)"></div>
    <img src="${logo}" style="position:absolute;left:50%;top:48px;width:900px;transform:translateX(-50%) rotate(-2deg);filter:drop-shadow(0 14px 0 #3a0612) drop-shadow(0 0 34px ${accent}aa)">
    <div style="position:absolute;left:0;right:0;bottom:72px;text-align:center;font:${font(42)};white-space:nowrap;color:${text};-webkit-text-stroke:10px #3a0612;paint-order:stroke fill">${GAME.tagline}</div>
  </div>`;
}

function banner({ play }) {
  return `<div style="position:relative;width:1000px;height:185px;background:${dark};overflow:hidden">
    <img src="${play}" style="position:absolute;left:0;top:-790px;width:1000px;filter:saturate(1.15)">
    <div style="position:absolute;inset:0;background:linear-gradient(90deg, ${dark}f5 0%, ${dark}b8 48%, transparent 100%)"></div>
    <div style="position:absolute;left:30px;top:50%;transform:translateY(-50%);white-space:nowrap;font:${font(74)};-webkit-text-stroke:9px #3a0612;paint-order:stroke fill;filter:drop-shadow(0 6px 0 #3a0612)"><span style="color:#fff3d6">BIG TOP</span> <span style="color:${accent}">TRAPEZE</span></div>
  </div>`;
}

function fanart({ play }) {
  return `<div style="position:relative;width:${SCREEN.width}px;height:${SCREEN.height}px;background:${dark};overflow:hidden">
    <img src="${play}" style="position:absolute;width:${SCREEN.width * 1.9}px;height:${SCREEN.height * 1.9}px;left:${-(SCREEN.width * 0.95 - SCREEN.width / 2)}px;top:${-(GAME.scene.focusY * 1.9 - SCREEN.height / 2)}px;filter:blur(3px) saturate(1.2) brightness(0.72)">
    <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%, transparent 30%, ${dark}d9 95%)"></div>
  </div>`;
}
