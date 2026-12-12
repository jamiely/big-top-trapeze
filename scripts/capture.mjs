import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

// Run against npm run dev: node scripts/capture.mjs [url] [outdir] [width] [height]
// Drives real Space presses on ?test&seed=42 and saves title, swing, flight, catch, net and game-over shots,
// then a near-miss catch and the golden-trapeze finale on a one-bar tent (?top=1).
const origin = process.argv[2] ?? process.env.BIGTOP_URL ?? 'http://127.0.0.1:5173';
const outdir = path.resolve(process.argv[3] ?? 'docs/media');
const width = Number(process.argv[4] ?? 1050), height = Number(process.argv[5] ?? 1680);
// Capture with the system Google Chrome, never Playwright's bundled Chromium.
const browser = await chromium.launch({ headless: true, executablePath: process.env.BIGTOP_CHROME ?? '/usr/bin/google-chrome' });
try {
  await mkdir(outdir, { recursive: true });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const failures = [];
  page.on('pageerror', e => failures.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') failures.push(msg.text()); });
  await page.goto(`${origin}/?test&seed=42`);
  await page.waitForFunction(() => window.bigtop?.flow);
  const shot = async name => {
    const file = path.join(outdir, `${name}-${width}x${height}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  };
  const state = () => page.evaluate(() => {
    const { flow } = window.bigtop;
    return { phase: flow.phase, mode: flow.sim.flyer.mode, catches: flow.sim.catches, nets: flow.sim.nets, score: flow.score, t: flow.sim.flyer.t };
  });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 20_000, polling: 'raf' });

  await page.goto(`${origin}/?test&seed=42&bar=16`);
  await page.waitForFunction(() => window.bigtop?.flow);
  await page.keyboard.press('Space');
  await until(() => window.bigtop.flow.phase === 'play');
  await shot('late-ready');
  await page.evaluate(() => {
    const sim = window.bigtop.flow.sim;
    const target = sim.bars[17];
    if (!target) throw new Error('late capture target was not generated');
    const ax = target.kind === 'clown' ? target.ax + target.ride * Math.sin(sim.time * target.rideSpeed + target.ridePhase) : target.ax;
    const x = ax + target.rope * Math.sin(target.theta);
    const y = target.ay - target.rope * Math.cos(target.theta);
    Object.assign(sim.flyer, { mode: 'fly', bar: 16, x: x + target.reach * 1.3, y, vx: 0, vy: 0, t: 1 });
    sim.held = false;
  });
  await shot('late-catch-zone');

  await page.goto(`${origin}/?test&seed=42&bar=16`);
  await page.waitForFunction(() => window.bigtop?.flow);
  await page.keyboard.press('Space');
  await until(() => window.bigtop.flow.phase === 'play');
  await page.keyboard.down('Space');
  await until(() => window.bigtop.flow.sim.flyer.mode === 'swing' && window.bigtop.flow.sim.flyer.t > 0.75);
  await shot('late-swing');
  await page.keyboard.up('Space');

  await page.goto(`${origin}/?test&seed=42`);
  await page.waitForFunction(() => window.bigtop?.flow);
  await page.waitForTimeout(400);
  await shot('title');
  await page.keyboard.press('Space');
  await until(() => window.bigtop.flow.phase === 'play');

  // Release timing that catches bar 1 for seed 42 (found by the simulation tests' bot).
  await page.keyboard.down('Space');
  await until(() => window.bigtop.flow.sim.flyer.mode === 'swing' && window.bigtop.flow.sim.flyer.t > 0.5);
  await shot('swing');
  // Release timing is measured from the start of the swing: two pumps, then a clean, close catch.
  await until(() => window.bigtop.flow.sim.flyer.t >= 3.24);
  await page.keyboard.up('Space');
  await until(() => window.bigtop.flow.sim.flyer.t > 0.18);
  await shot('flight');
  await until(() => window.bigtop.flow.sim.flyer.t > 0.2);
  await page.keyboard.down('Space');
  await until(() => window.bigtop.flow.sim.catches === 1 || window.bigtop.flow.sim.flyer.mode === 'net');
  assert.equal((await state()).catches, 1, 'the scripted jump catches bar 1');
  await page.waitForTimeout(90);
  await shot('catch');

  // Let go at once: too little speed, so the flyer drops into the net.
  await page.keyboard.up('Space');
  await until(() => window.bigtop.flow.sim.flyer.mode === 'net' && window.bigtop.flow.sim.flyer.t > 0.12);
  await shot('net');
  assert.equal((await state()).nets, 2);
  for (let i = 0; i < 2; i++) {
    await until(() => window.bigtop.flow.sim.flyer.mode === 'ready' || window.bigtop.flow.phase === 'over');
    await page.keyboard.down('Space');
    await page.waitForTimeout(150);
    await page.keyboard.up('Space');
    await until(() => window.bigtop.flow.sim.flyer.mode === 'net');
  }
  await until(() => window.bigtop.flow.phase === 'over');
  await page.waitForTimeout(300);
  await shot('over');
  await page.waitForTimeout(1200);
  // This run caught a bar, so it qualifies. Finish its short initials entry before testing restart.
  if (await page.evaluate(() => window.bigtop.arcade.initials())) {
    for (let i = 0; i < 3; i++) {
      await page.keyboard.down('Space');
      await page.waitForTimeout(380);
      await page.keyboard.up('Space');
    }
  }
  await page.keyboard.press('Space');
  await until(() => window.bigtop.flow.phase === 'play');
  const fresh = await state();
  assert.deepEqual([fresh.nets, fresh.score, fresh.catches, fresh.mode], [3, 0, 0, 'ready']);
  await page.waitForTimeout(400);
  await shot('restart');

  // A tight catch: regrab at once, so the hands meet the bar near the catch boundary.
  await page.goto(`${origin}/?test&seed=42&top=2`);
  await page.waitForFunction(() => window.bigtop?.flow);
  await page.keyboard.press('Space');
  await until(() => window.bigtop.flow.phase === 'play');
  await page.keyboard.down('Space');
  await until(() => window.bigtop.flow.sim.flyer.mode === 'swing');
  await until(() => window.bigtop.flow.sim.flyer.t >= 0.86);
  await page.keyboard.up('Space');
  await page.keyboard.down('Space');
  await until(() => window.bigtop.flow.sim.catches === 1 || window.bigtop.flow.sim.flyer.mode === 'net');
  assert.equal((await state()).catches, 1, 'the tight jump catches bar 1');
  await page.waitForTimeout(120);
  await shot('near-miss');
  await page.keyboard.up('Space');

  // Finale: a one-bar tent, so the scripted jump catches the golden trapeze.
  await page.goto(`${origin}/?test&seed=42&top=1`);
  await page.waitForFunction(() => window.bigtop?.flow);
  await page.keyboard.press('Space');
  await until(() => window.bigtop.flow.phase === 'play');
  await page.keyboard.down('Space');
  await until(() => window.bigtop.flow.sim.flyer.mode === 'swing');
  await until(() => window.bigtop.flow.sim.flyer.t >= 0.86);
  await page.keyboard.up('Space');
  await until(() => window.bigtop.flow.sim.flyer.t > 0.25);
  await page.keyboard.down('Space');
  await until(() => window.bigtop.flow.phase === 'finale');
  await page.keyboard.up('Space');
  await until(() => window.bigtop.flow.inPhase > 0.47);
  await shot('finale-stamp');
  await until(() => window.bigtop.flow.inPhase > 3.4);
  await shot('finale-tally');
  await page.keyboard.press('Space');
  await until(() => window.bigtop.flow.phase === 'over');
  await page.waitForTimeout(300);
  await shot('finale-over');

  // Arcade cabinet loop: a visible held initial, its finished highlighted table, and two attract pages.
  await page.goto(`${origin}/?test&seed=42`);
  await page.waitForFunction(() => window.bigtop?.arcade);
  await page.evaluate(() => window.bigtop.arcade.beginInitials(4321));
  await page.keyboard.down('Space');
  await page.waitForTimeout(180);
  await shot('initials-hold');
  await page.keyboard.up('Space'); // a tap changes the first letter
  for (let i = 0; i < 3; i++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(380);
    await page.keyboard.up('Space');
  }
  await page.waitForFunction(() => window.bigtop.arcade.scores().some(entry => entry.score === 4321));
  await shot('high-scores-new');

  await page.goto(`${origin}/?test&seed=42`);
  await page.waitForFunction(() => window.bigtop?.arcade);
  await page.evaluate(() => window.bigtop.arcade.forceAttract('demo'));
  await page.waitForTimeout(4200);
  await shot('attract-demo');
  await page.evaluate(() => window.bigtop.arcade.forceAttract('how'));
  await page.waitForTimeout(150);
  await shot('how-to');
  assert.deepEqual(failures, []);
  console.log(`capture ${width}x${height}: ok, errors=0`);
} finally { await browser.close(); }
