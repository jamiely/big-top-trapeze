import { Rng } from './rng';

/** Pure simulation: world units are pixels of a 1050-wide tent, y grows upward. No DOM, no time source. */
export const WORLD_W = 1050;
export const G = 1800;
export const ROPE = 230;
export const DT = 1 / 120;
export const START_PUSH = 0.8; // rad: first push off the platform
export const PUMP_STEP = 0.25; // rad of amplitude gained per pass through the bottom
export const MAX_AMPLITUDE = (105 * Math.PI) / 180;
export const LAUNCH_BOOST = 1.3; // arcade exaggeration of the release speed
export const REACH = 110; // hands-to-bar catch radius (generous)
export const EDGE_REACH = 0.65; // catches beyond this fraction of REACH earn style
export const NET_DROP = 460; // the net hangs this far below the last bar caught
export const NETS = 3;
export const GUIDE_JUMPS = 3; // the dotted path shows until this many catches
export const NET_SECONDS = 1.4;
export const PERFECT_REACH = 0.4; // catches this close to the bar are perfect and build the combo
export const NEAR_MISS = REACH * 1.6; // a fall that passed this close to a bar is a near miss
export const COMBO_BONUS = 25; // per step of the combo, on each perfect catch
export const COMBO_CAP = 8;
export const TOP_BAR = 20; // the golden trapeze at the top of the tent
export const TOP_BONUS = 1000;
export const NET_BONUS = 500; // per net left when the top is reached
const SELF_CATCH_DELAY = 0.4;

export type BarKind = 'still' | 'sway' | 'high' | 'clown' | 'golden';
export interface Bar {
  index: number;
  kind: BarKind;
  /** Rigging point (clown: centre of the clown's ride along the wire). */
  ax: number;
  ay: number;
  rope: number;
  theta: number;
  omega: number;
  /** Resting sway amplitude of the empty bar. */
  sway: number;
  /** Catch radius for this bar; later bars leave less margin for timing errors. */
  reach: number;
  /** Clown only: half the ride length and its angular speed. */
  ride: number;
  rideSpeed: number;
  ridePhase: number;
}

export type Mode = 'ready' | 'swing' | 'fly' | 'net';
export interface Flyer {
  mode: Mode;
  bar: number; // bar held (ready/swing), or last bar left (fly/net)
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds since mode began. */
  t: number;
}

export type SimEvent =
  | { type: 'start' }
  | { type: 'release'; speed: number }
  | { type: 'pump' }
  /** edge: a near-miss catch at the outer reach; perfect: close to the bar, `combo` perfect catches in a row. */
  | { type: 'catch'; bar: number; edge: boolean; perfect: boolean; combo: number; style: number; x: number; y: number }
  | { type: 'net'; netsLeft: number; near: boolean; x: number; y: number }
  | { type: 'top'; bonus: number }
  | { type: 'over' };

export interface Sim {
  seed: number;
  rng: Rng;
  time: number;
  bars: Bar[];
  flyer: Flyer;
  /** Last bar caught: the net hangs under it and a bounce returns the flyer to it. */
  base: number;
  nets: number;
  catches: number;
  style: number;
  /** Perfect catches in a row; any other catch or a net resets it. */
  combo: number;
  bestCombo: number;
  /** Closest the hands came to a bar they could catch during this flight. */
  closest: number;
  /** Index of the golden trapeze; catching it clears the tent. */
  top: number;
  cleared: boolean;
  bonus: number;
  best: number; // best hand height reached on a bar, above the start bar
  over: boolean;
  held: boolean;
}

export function barAnchor(bar: Bar, time: number) {
  if (bar.kind !== 'clown') return { x: bar.ax, y: bar.ay };
  return { x: bar.ax + bar.ride * Math.sin(time * bar.rideSpeed + bar.ridePhase), y: bar.ay };
}

export function barHands(bar: Bar, time: number) {
  const a = barAnchor(bar, time);
  return { x: a.x + bar.rope * Math.sin(bar.theta), y: a.y - bar.rope * Math.cos(bar.theta) };
}

/** Height of the bar's hands at rest: the climb is measured on this. */
export const restHeight = (bar: Bar) => bar.ay - bar.rope;

type Range = readonly [number, number];
interface Difficulty {
  gap: Range;
  rise: Range;
  highRise: Range;
  swayChance: number;
  highChance: number;
  clownChance: number;
  sway: Range;
  drift: Range;
  clownRide: Range;
  clownSpeed: Range;
  reach: number;
}

/** One deliberate twenty-bar climb: teach, mix, tense, then a calm golden finish. */
export function difficulty(index: number): Difficulty {
  if (index <= 5) return {
    gap: [150, 210], rise: [110, 145], highRise: [110, 145],
    swayChance: 0.35, highChance: 0, clownChance: 0, sway: [0.12, 0.24], drift: [0, 0.03],
    clownRide: [0, 0], clownSpeed: [0, 0], reach: 220,
  };
  if (index <= 12) return {
    gap: [220, 320], rise: [155, 200], highRise: [215, 245],
    swayChance: 0.35, highChance: 0.22, clownChance: 0.16, sway: [0.38, 0.6], drift: [0.04, 0.12],
    clownRide: [75, 110], clownSpeed: [1.1, 1.55], reach: 105,
  };
  if (index < TOP_BAR) return {
    gap: [270, 360], rise: [180, 220], highRise: [235, 270],
    swayChance: 0.35, highChance: 0.25, clownChance: 0.28, sway: [0.62, 0.86], drift: [0.08, 0.16],
    clownRide: [95, 135], clownSpeed: [1.7, 2.3], reach: 85,
  };
  return {
    gap: [210, 280], rise: [155, 185], highRise: [155, 185],
    swayChance: 0, highChance: 0, clownChance: 0, sway: [0, 0], drift: [0, 0],
    clownRide: [0, 0], clownSpeed: [0, 0], reach: REACH,
  };
}

export function makeBar(index: number, rng: Rng, prev?: Bar): Bar {
  const bar: Bar = { index, kind: 'still', ax: 330, ay: 760, rope: ROPE, theta: 0, omega: 0, sway: 0, reach: REACH,
    ride: 0, rideSpeed: 0, ridePhase: 0 };
  if (!prev) return bar;
  const tune = difficulty(index);
  const roll = rng.next();
  const clownChance = prev.kind === 'clown' ? 0 : tune.clownChance;
  if (roll < clownChance) bar.kind = 'clown';
  else if (roll < clownChance + tune.highChance) bar.kind = 'high';
  else if (roll < clownChance + tune.highChance + tune.swayChance) bar.kind = 'sway';
  const dy = bar.kind === 'high' ? rng.range(...tune.highRise) : rng.range(...tune.rise);
  let dx = rng.range(...tune.gap) * rng.sign();
  if (prev.ax + dx < 190 || prev.ax + dx > WORLD_W - 190) dx = -dx;
  bar.ax = Math.max(190, Math.min(WORLD_W - 190, prev.ax + dx));
  bar.ay = prev.ay + dy;
  bar.sway = bar.kind === 'sway' ? rng.range(...tune.sway) : rng.range(...tune.drift);
  bar.reach = tune.reach;
  if (bar.kind === 'clown') {
    bar.ride = rng.range(...tune.clownRide);
    bar.rideSpeed = rng.range(...tune.clownSpeed);
    bar.ridePhase = rng.range(0, Math.PI * 2);
    bar.ax = Math.max(190 + bar.ride, Math.min(WORLD_W - 190 - bar.ride, bar.ax));
  }
  // Start the empty bar at a seeded point of its own swing.
  const phase = rng.range(0, Math.PI * 2);
  bar.theta = bar.sway * Math.sin(phase);
  bar.omega = bar.sway * Math.sqrt(G / bar.rope) * Math.cos(phase);
  return bar;
}

export function createSim(seed: number, top = TOP_BAR): Sim {
  const rng = new Rng(seed);
  const first = makeBar(0, rng);
  const sim: Sim = { seed, rng, time: 0, bars: [first], base: 0, nets: NETS, catches: 0, style: 0, combo: 0, bestCombo: 0,
    closest: Infinity, top: Math.max(1, Math.floor(top)), cleared: false, bonus: 0, best: 0,
    over: false, held: false, flyer: { mode: 'ready', bar: 0, x: 0, y: 0, vx: 0, vy: 0, t: 0 } };
  ensureBars(sim, 1);
  placeOnBar(sim, 0);
  return sim;
}

/** Bars are generated lazily from the run's seed, always a few beyond the flyer, up to the golden trapeze. */
export function ensureBars(sim: Sim, upTo: number) {
  while (sim.bars.length <= Math.min(upTo + 6, sim.top)) {
    const bar = makeBar(sim.bars.length, sim.rng, sim.bars[sim.bars.length - 1]);
    if (bar.index === sim.top) {
      // The golden trapeze hangs still at the top of the tent: the last catch should be about the jump, not the bar.
      bar.kind = 'golden'; bar.ride = 0; bar.rideSpeed = 0; bar.sway = 0; bar.reach = REACH; bar.theta = 0; bar.omega = 0;
    }
    sim.bars.push(bar);
  }
}

function placeOnBar(sim: Sim, index: number) {
  const bar = sim.bars[index]!;
  bar.theta = 0; bar.omega = 0;
  const hands = barHands(bar, sim.time);
  sim.flyer = { mode: 'ready', bar: index, x: hands.x, y: hands.y, vx: 0, vy: 0, t: 0 };
}

/** Test/capture hook: begin a run already hanging from a generated bar. */
export function startAtBar(sim: Sim, index: number) {
  const bar = Math.max(0, Math.min(sim.top - 1, Math.floor(index)));
  ensureBars(sim, bar);
  sim.base = bar;
  sim.catches = bar;
  sim.best = Math.max(0, restHeight(sim.bars[bar]!) - restHeight(sim.bars[0]!));
  placeOnBar(sim, bar);
}

export const height = (sim: Sim) => Math.round(sim.best);
export const score = (sim: Sim) => Math.floor(sim.best / 10) * 10 + sim.style + sim.bonus;
export const showGuide = (sim: Sim) => !sim.over && sim.catches < GUIDE_JUMPS &&
  (sim.flyer.mode === 'swing' || (sim.flyer.mode === 'fly' && sim.flyer.t < 0.6));

/** Amplitude of a pendulum from its angle and angular speed. */
export function amplitude(theta: number, omega: number, rope: number) {
  const c = Math.cos(theta) - (omega * omega * rope) / (2 * G);
  return Math.acos(Math.max(-1, Math.min(1, c)));
}

function omegaFor(amp: number, theta: number, rope: number) {
  return Math.sqrt(Math.max(0, (2 * G / rope) * (Math.cos(theta) - Math.cos(amp))));
}

/** Launch velocity if the flyer lets go of `bar` now. */
export function releaseVelocity(bar: Bar) {
  const v = bar.omega * bar.rope * LAUNCH_BOOST;
  return { vx: v * Math.cos(bar.theta), vy: v * Math.sin(bar.theta) };
}

/** Ballistic points the flyer would pass through. Used for the dotted guide. */
export function predictPath(x: number, y: number, vx: number, vy: number, seconds = 1.1, step = 1 / 24) {
  const points: { x: number; y: number }[] = [];
  for (let t = step; t <= seconds; t += step) points.push({ x: x + vx * t, y: y + vy * t - 0.5 * G * t * t });
  return points;
}

export function guidePath(sim: Sim) {
  const f = sim.flyer;
  if (f.mode === 'swing') {
    const v = releaseVelocity(sim.bars[f.bar]!);
    return predictPath(f.x, f.y, v.vx, v.vy);
  }
  return predictPath(f.x, f.y, f.vx, f.vy, 0.8);
}

/** Tutorial-only preview of a jump released now, then held again after 150 ms.
 * Run the real physics against a private copy: moving bars, wall bounces and
 * the safety net must agree with the actual catch. Never mutate the live run.
 */
export function releaseWindow(sim: Sim): number | null {
  if (!showGuide(sim) || sim.flyer.mode !== 'swing' || !sim.held) return null;
  const from = sim.flyer.bar;
  const trial: Sim = {
    ...sim,
    bars: sim.bars.map(bar => ({ ...bar })),
    flyer: { ...sim.flyer },
    rng: Object.assign(Object.create(Rng.prototype) as Rng, sim.rng),
  };
  setHeld(trial, false);
  for (let i = 0; i < Math.round(0.15 / DT); i++) step(trial);
  if (trial.flyer.mode !== 'fly') return null;
  setHeld(trial, true);
  for (let i = 0; i < 4 / DT; i++) {
    const events = step(trial);
    const hit = events.find(event => event.type === 'catch');
    if (hit) return hit.bar > from ? hit.bar : null;
    if (events.some(event => event.type === 'net')) return null;
  }
  return null;
}

/** Space down or up. Pure input; effects resolve in step(). */
export function setHeld(sim: Sim, held: boolean, events: SimEvent[] = []) {
  if (sim.over || held === sim.held) return events;
  sim.held = held;
  const f = sim.flyer;
  if (held && f.mode === 'ready') {
    const bar = sim.bars[f.bar]!;
    bar.theta = -START_PUSH * (bar.ax > WORLD_W / 2 ? -1 : 1);
    bar.omega = 0;
    f.mode = 'swing'; f.t = 0;
    events.push({ type: 'start' });
  } else if (!held && f.mode === 'swing') {
    const v = releaseVelocity(sim.bars[f.bar]!);
    f.mode = 'fly'; f.vx = v.vx; f.vy = v.vy; f.t = 0;
    sim.closest = Infinity;
    events.push({ type: 'release', speed: Math.hypot(v.vx, v.vy) });
  }
  return events;
}

function swingBar(bar: Bar, dt: number, damp: boolean) {
  const before = bar.theta;
  bar.omega += -(G / bar.rope) * Math.sin(bar.theta) * dt;
  bar.theta += bar.omega * dt;
  if (damp && amplitude(bar.theta, bar.omega, bar.rope) > bar.sway + 0.02) bar.omega *= 1 - 0.6 * dt;
  return Math.sign(before) !== Math.sign(bar.theta) && before !== 0;
}

/** Bar the flyer can catch right now, with its hand distance, or null. */
export function catchable(sim: Sim) {
  const f = sim.flyer;
  let found: { index: number; dist: number } | null = null;
  for (const bar of sim.bars) {
    if (bar.index === f.bar && f.t < SELF_CATCH_DELAY) continue;
    const h = barHands(bar, sim.time);
    const dist = Math.hypot(h.x - f.x, h.y - f.y);
    if (dist <= bar.reach && (!found || dist < found.dist)) found = { index: bar.index, dist };
  }
  return found;
}

export function step(sim: Sim, dt = DT, events: SimEvent[] = []) {
  if (sim.over) return events;
  sim.time += dt;
  const f = sim.flyer;
  f.t += dt;
  for (const bar of sim.bars) {
    const holding = (f.mode === 'swing' || f.mode === 'ready') && bar.index === f.bar;
    if (holding && f.mode === 'ready') continue;
    const crossed = swingBar(bar, dt, !holding);
    if (holding && crossed && sim.held) {
      const amp = Math.min(MAX_AMPLITUDE, amplitude(bar.theta, bar.omega, bar.rope) + PUMP_STEP);
      bar.omega = Math.sign(bar.omega) * omegaFor(amp, bar.theta, bar.rope);
      events.push({ type: 'pump' });
    }
  }
  if (f.mode === 'ready' || f.mode === 'swing') {
    const h = barHands(sim.bars[f.bar]!, sim.time);
    f.x = h.x; f.y = h.y;
  } else if (f.mode === 'fly') {
    f.vy -= G * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    if (f.x < 40 || f.x > WORLD_W - 40) { f.x = Math.max(40, Math.min(WORLD_W - 40, f.x)); f.vx *= -0.5; }
    sim.closest = Math.min(sim.closest, closestBar(sim));
    const hit = sim.held ? catchable(sim) : null;
    if (hit) {
      const bar = sim.bars[hit.index]!;
      const edge = hit.dist > bar.reach * EDGE_REACH;
      const perfect = hit.dist <= bar.reach * PERFECT_REACH;
      sim.combo = perfect ? sim.combo + 1 : 0;
      sim.bestCombo = Math.max(sim.bestCombo, sim.combo);
      const style = (edge ? Math.round((50 + 150 * (hit.dist / bar.reach - EDGE_REACH) / (1 - EDGE_REACH)) / 10) * 10 : 0) +
        (perfect && sim.combo > 1 ? COMBO_BONUS * Math.min(sim.combo, COMBO_CAP) : 0);
      // Momentum carries into the new swing: the tangential part of the flyer's velocity.
      const a = barAnchor(bar, sim.time);
      bar.theta = Math.atan2(f.x - a.x, a.y - f.y);
      bar.omega = (f.vx * Math.cos(bar.theta) + f.vy * Math.sin(bar.theta)) / bar.rope;
      f.mode = 'swing'; f.bar = hit.index; f.t = 0;
      sim.catches++;
      sim.style += style;
      if (restHeight(bar) - restHeight(sim.bars[0]!) > sim.best) sim.best = restHeight(bar) - restHeight(sim.bars[0]!);
      sim.base = hit.index;
      ensureBars(sim, hit.index);
      events.push({ type: 'catch', bar: hit.index, edge, perfect, combo: sim.combo, style, x: f.x, y: f.y });
      if (hit.index === sim.top) {
        sim.cleared = true; sim.over = true;
        sim.bonus = TOP_BONUS + NET_BONUS * sim.nets;
        events.push({ type: 'top', bonus: sim.bonus });
      }
    } else if (f.y < netHeight(sim)) {
      sim.nets--;
      sim.combo = 0;
      f.mode = 'net'; f.t = 0; f.y = netHeight(sim); f.vx = 0; f.vy = 0;
      events.push({ type: 'net', netsLeft: sim.nets, near: sim.closest <= NEAR_MISS, x: f.x, y: f.y });
    }
  } else if (f.mode === 'net' && f.t >= NET_SECONDS) {
    if (sim.nets <= 0) { sim.over = true; events.push({ type: 'over' }); }
    else { placeOnBar(sim, sim.base); sim.held = false; }
  }
  return events;
}

/** Hand distance to the nearest bar the flyer could catch (not the bar just left). */
function closestBar(sim: Sim) {
  let best = Infinity;
  for (const bar of sim.bars) {
    if (bar.index === sim.flyer.bar) continue;
    const h = barHands(bar, sim.time);
    best = Math.min(best, Math.hypot(h.x - sim.flyer.x, h.y - sim.flyer.y));
  }
  return best;
}

export const netHeight = (sim: Sim) => restHeight(sim.bars[sim.base]!) - NET_DROP;
