import { Rng } from './rng';
import { DT, G, NET_DROP, WORLD_W, amplitude, barHands, createSim, releaseVelocity, restHeight, setHeld, step, type Sim, type SimEvent } from './sim';

export type BotKind = 'skilled' | 'sloppy' | 'mashing';

export interface BotRun {
  cleared: boolean;
  highestBar: number;
  seconds: number;
  /** A release/regrab result grouped by the bar being attempted (1–5, 6–12, 13–19). */
  attempts: [number, number, number];
  failures: [number, number, number];
}

const cloneSim = (sim: Sim): Sim => ({
  ...sim,
  bars: sim.bars.map(bar => ({ ...bar })),
  flyer: { ...sim.flyer },
  rng: Object.assign(Object.create(Rng.prototype) as Rng, sim.rng),
});

const cloneExact = (sim: Sim): Sim => {
  const copy = structuredClone(sim);
  Object.setPrototypeOf(copy.rng, Rng.prototype);
  return copy;
};

type JumpOutcome = 'catch' | 'net' | null;

function releaseAndCatch(sim: Sim, from: number): JumpOutcome {
  setHeld(sim, false);
  for (let t = 0; t < 0.15; t += DT) step(sim, DT);
  setHeld(sim, true);
  for (let t = 0; t < 4; t += DT) {
    const mode = sim.flyer.mode;
    step(sim, DT);
    if (mode === 'fly' && sim.flyer.mode === 'swing') return sim.flyer.bar > from ? 'catch' : null;
    if (mode === 'fly' && sim.flyer.mode === 'net') return 'net';
  }
  return null;
}

interface TargetPath { bar: ReturnType<typeof cloneSim>['bars'][number]; hands: { x: number; y: number }[] }

/** Precomputes the independent motion of higher bars once for all candidate releases. */
function higherBarPaths(sim: Sim, from: number) {
  const paths: TargetPath[] = sim.bars.slice(from + 1).map(bar => ({ bar: { ...bar }, hands: [] }));
  let time = sim.time;
  const record = () => paths.forEach(path => path.hands.push(barHands(path.bar, time)));
  record();
  const advanceTo = (stepCount: number) => {
    while (paths[0]!.hands.length <= stepCount) {
      time += DT;
      for (const path of paths) {
        const bar = path.bar;
        bar.omega += -(G / bar.rope) * Math.sin(bar.theta) * DT;
        bar.theta += bar.omega * DT;
        if (amplitude(bar.theta, bar.omega, bar.rope) > bar.sway + 0.02) bar.omega *= 1 - 0.6 * DT;
      }
      record();
    }
  };
  return { paths, advanceTo };
}

function reachesHigherBar(sim: Sim, sourceStep: number, paths: TargetPath[]) {
  const velocity = releaseVelocity(sim.bars[sim.flyer.bar]!);
  const net = restHeight(sim.bars[sim.base]!) - NET_DROP;
  let x = sim.flyer.x, y = sim.flyer.y, vx = velocity.vx, vy = velocity.vy;
  for (let flightStep = 1; flightStep <= 4 / DT; flightStep++) {
    vy -= G * DT;
    x += vx * DT;
    y += vy * DT;
    if (x < 40 || x > WORLD_W - 40) { x = Math.max(40, Math.min(WORLD_W - 40, x)); vx *= -0.5; }
    if (flightStep > 0.15 / DT) {
      for (const path of paths) {
        const hands = path.hands[sourceStep + flightStep]!;
        const dx = hands.x - x, dy = hands.y - y;
        if (dx * dx + dy * dy <= path.bar.reach * path.bar.reach) return true;
      }
    }
    if (y < net) return false;
  }
  return false;
}

const planCache = new Map<string, number | null>();

function planKey(sim: Sim) {
  const flyer = sim.flyer, bar = sim.bars[flyer.bar]!, target = sim.bars[flyer.bar + 1];
  return [sim.seed, sim.top, sim.time, flyer.mode, flyer.bar, flyer.x, flyer.y, flyer.vx, flyer.vy, flyer.t,
    bar.theta, bar.omega, target?.index, target?.kind, target?.ax, target?.ay, target?.rope, target?.theta,
    target?.omega, target?.sway, target?.reach, target?.ride, target?.rideSpeed, target?.ridePhase].join(':');
}

function exactNextJump(sim: Sim) {
  const from = sim.flyer.bar;
  const swinging = cloneExact(sim);
  if (swinging.flyer.mode === 'ready') setHeld(swinging, true);
  let candidate = 2.2;
  for (let elapsed = DT; elapsed < 8; elapsed += DT) {
    step(swinging, DT);
    if (elapsed + DT / 2 < candidate) continue;
    const trial = cloneExact(swinging), events: SimEvent[] = [];
    setHeld(trial, false, events);
    for (let t = 0; t < 0.15; t += DT) step(trial, DT, events);
    setHeld(trial, true, events);
    for (let t = 0; t < 4 && !events.some(event => event.type === 'catch' || event.type === 'net'); t += DT) step(trial, DT, events);
    if (events.some((event): event is Extract<SimEvent, { type: 'catch' }> => event.type === 'catch' && event.bar > from)) return candidate;
    candidate += 0.08;
  }
  for (let swing = 0.8; swing < 8; swing += 0.04) {
    const trial = cloneExact(sim), events: SimEvent[] = [];
    if (trial.flyer.mode === 'ready') setHeld(trial, true, events);
    for (let t = 0; t < swing; t += DT) step(trial, DT, events);
    setHeld(trial, false, events);
    for (let t = 0; t < 0.15; t += DT) step(trial, DT, events);
    setHeld(trial, true, events);
    for (let t = 0; t < 4 && !events.some(event => event.type === 'catch' || event.type === 'net'); t += DT) step(trial, DT, events);
    if (events.some((event): event is Extract<SimEvent, { type: 'catch' }> => event.type === 'catch' && event.bar > from)) return swing;
  }
  return null;
}

/** Finds one clean, upward catch from the exact simulation state shown on screen. */
export function nextJump(sim: Sim, fast = false) {
  if (!fast) return exactNextJump(sim);
  const key = planKey(sim);
  if (planCache.has(key)) return planCache.get(key)!;
  const from = sim.flyer.bar;
  const higher = higherBarPaths(sim, from);
  const swinging = cloneSim(sim);
  if (swinging.flyer.mode === 'ready') setHeld(swinging, true);
  // Advance the held swing once, then only clone at prospective releases. This keeps the
  // oracle exhaustive enough for play while making hundreds of seeded balance runs fast.
  let candidate = 2.2;
  let swingStep = 0;
  for (let elapsed = DT; elapsed < 8; elapsed += DT) {
    step(swinging, DT);
    swingStep++;
    if (elapsed + DT / 2 < candidate) continue;
    higher.advanceTo(swingStep + Math.ceil(4 / DT));
    if (reachesHigherBar(swinging, swingStep, higher.paths)) {
      const trial = cloneSim(swinging);
      if (releaseAndCatch(trial, from) === 'catch') {
        planCache.set(key, candidate);
        return candidate;
      }
    }
    candidate += 0.08;
  }
  // A rare moving-bar layout can slip between the fast catch screen. Keep the
  // original fine sweep as a deterministic fallback so the oracle never gives up early.
  for (let swing = 0.8; swing < 8; swing += 0.04) {
    const trial = cloneSim(sim);
    if (trial.flyer.mode === 'ready') setHeld(trial, true);
    for (let t = 0; t < swing; t += DT) step(trial, DT);
    if (releaseAndCatch(trial, from) === 'catch') {
      planCache.set(key, swing);
      return swing;
    }
  }
  planCache.set(key, null);
  return null;
}

const segment = (bar: number): 0 | 1 | 2 | null => {
  const target = bar + 1;
  if (target <= 5) return 0;
  if (target <= 12) return 1;
  if (target < 20) return 2;
  return null;
};

function playJump(sim: Sim, swing: number, releaseNoise = 0, regrabNoise = 0): JumpOutcome {
  if (sim.flyer.mode === 'ready') setHeld(sim, true);
  for (let t = 0; t < Math.max(0.1, swing + releaseNoise); t += DT) step(sim, DT);
  setHeld(sim, false);
  for (let t = 0; t < Math.max(0.01, 0.15 + regrabNoise); t += DT) step(sim, DT);
  setHeld(sim, true);
  for (let t = 0; t < 4; t += DT) {
    const mode = sim.flyer.mode;
    step(sim, DT);
    if (mode === 'fly' && sim.flyer.mode === 'swing') return 'catch';
    if (mode === 'fly' && sim.flyer.mode === 'net') return 'net';
  }
  return null;
}

/**
 * Isolates one sloppy attempt at every step of an otherwise skilled ascent, avoiding
 * the survivor bias of measuring only the late bars reached by a sloppy full run.
 */
export function probeSloppy(seed: number, top = 20) {
  const sim = createSim(seed, top);
  const rng = new Rng(seed ^ 0x51a7c7);
  const attempts: [number, number, number] = [0, 0, 0];
  const failures: [number, number, number] = [0, 0, 0];
  while (!sim.cleared && !sim.over) {
    const from = sim.flyer.bar;
    const swing = nextJump(sim, true);
    if (swing === null) break;
    const bucket = segment(from);
    if (bucket !== null) {
      const probe = cloneSim(sim);
      const result = playJump(probe, swing, rng.range(-0.06, 0.06), rng.range(-0.06, 0.06));
      attempts[bucket]++;
      if (result === 'net') failures[bucket]++;
    }
    if (playJump(sim, swing) !== 'catch') break;
  }
  return { attempts, failures };
}

/**
 * Deterministic input bots for balance checks and the attract player. Skilled uses the
 * same oracle as the demo; sloppy perturbs both button edges by 60 ms; mashing picks
 * a fresh unplanned release and regrab timing for every swing.
 */
export function runBot(seed: number, kind: BotKind, top?: number): BotRun {
  const sim = createSim(seed, top);
  const rng = new Rng(seed ^ 0x6d2b79f5);
  const attempts: [number, number, number] = [0, 0, 0];
  const failures: [number, number, number] = [0, 0, 0];
  let plannedBar = -1;
  let releaseAt: number | null = null;
  let regrabAt: number | null = null;
  let attemptedFrom = -1;
  let mashReleaseAt = 0;
  let mashRegrabAt: number | null = null;

  for (let frames = 0; frames < 120 * 240 && !sim.over; frames++) {
    const flyer = sim.flyer;
    if (kind === 'mashing') {
      if (flyer.mode === 'ready') {
        setHeld(sim, true);
        mashReleaseAt = flyer.t + rng.range(0.2, 1.7);
      } else if (flyer.mode === 'swing' && flyer.t >= mashReleaseAt) {
        attemptedFrom = flyer.bar;
        setHeld(sim, false);
        mashRegrabAt = flyer.t + rng.range(0.02, 0.65);
      } else if (flyer.mode === 'fly' && mashRegrabAt !== null && flyer.t >= mashRegrabAt) {
        setHeld(sim, true);
        mashRegrabAt = null;
      }
    } else if ((flyer.mode === 'ready' || flyer.mode === 'swing') && flyer.bar !== plannedBar) {
      const swing = nextJump(sim, true);
      plannedBar = flyer.bar;
      const noise = kind === 'sloppy' ? rng.range(-0.06, 0.06) : 0;
      releaseAt = swing === null ? null : flyer.t + Math.max(0.1, swing + noise);
      regrabAt = null;
      if (flyer.mode === 'ready') setHeld(sim, true);
    } else if (flyer.mode === 'swing' && releaseAt !== null && flyer.t >= releaseAt) {
      attemptedFrom = flyer.bar;
      setHeld(sim, false);
      regrabAt = flyer.t + Math.max(0.01, 0.15 + (kind === 'sloppy' ? rng.range(-0.06, 0.06) : 0));
    } else if (flyer.mode === 'fly' && regrabAt !== null && flyer.t >= regrabAt) {
      setHeld(sim, true);
      regrabAt = null;
    }

    const mode = sim.flyer.mode;
    step(sim, DT);
    const outcome = mode === 'fly' && sim.flyer.mode === 'swing' ? 'catch' :
      mode === 'fly' && sim.flyer.mode === 'net' ? 'net' : null;
    if (outcome) {
      const bucket = segment(attemptedFrom);
      if (bucket !== null) {
        attempts[bucket]++;
        if (outcome === 'net') failures[bucket]++;
      }
      if (outcome === 'net') {
        plannedBar = -1;
        releaseAt = regrabAt = null;
        mashRegrabAt = null;
      }
    }
  }
  return { cleared: sim.cleared, highestBar: sim.base, seconds: sim.time, attempts, failures };
}
