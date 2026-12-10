import { Rng } from './rng';
import { DT, createSim, setHeld, step, type Sim, type SimEvent } from './sim';

export type BotKind = 'skilled' | 'sloppy' | 'mashing';

export interface BotRun {
  cleared: boolean;
  highestBar: number;
  seconds: number;
  /** A release/regrab result grouped by the bar being attempted (1–5, 6–12, 13–19). */
  attempts: [number, number, number];
  failures: [number, number, number];
}

const cloneSim = (sim: Sim) => {
  const copy = structuredClone(sim);
  Object.setPrototypeOf(copy.rng, Rng.prototype);
  return copy;
};

/** Finds one clean, upward catch from the exact simulation state shown on screen. */
export function nextJump(sim: Sim) {
  const from = sim.flyer.bar;
  const swinging = cloneSim(sim);
  if (swinging.flyer.mode === 'ready') setHeld(swinging, true);
  // Advance the held swing once, then only clone at prospective releases. This keeps the
  // oracle exhaustive enough for play while making hundreds of seeded balance runs fast.
  let candidate = 2.2;
  for (let elapsed = DT; elapsed < 8; elapsed += DT) {
    step(swinging, DT);
    if (elapsed + DT / 2 < candidate) continue;
    const trial = cloneSim(swinging);
    const events: SimEvent[] = [];
    setHeld(trial, false, events);
    for (let t = 0; t < 0.15; t += DT) step(trial, DT, events);
    setHeld(trial, true, events);
    for (let t = 0; t < 4 && !events.some(event => event.type === 'catch' || event.type === 'net'); t += DT) step(trial, DT, events);
    if (events.some((event): event is Extract<SimEvent, { type: 'catch' }> => event.type === 'catch' && event.bar > from)) return candidate;
    candidate += 0.08;
  }
  // A rare moving-bar layout can slip between the coarse preview samples. Keep the
  // original fine sweep as a deterministic fallback so the oracle never gives up early.
  for (let swing = 0.8; swing < 8; swing += 0.04) {
    const trial = cloneSim(sim);
    const events: SimEvent[] = [];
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

const segment = (bar: number): 0 | 1 | 2 | null => {
  const target = bar + 1;
  if (target <= 5) return 0;
  if (target <= 12) return 1;
  if (target < 20) return 2;
  return null;
};

function playJump(sim: Sim, swing: number, releaseNoise = 0, regrabNoise = 0) {
  const events: SimEvent[] = [];
  if (sim.flyer.mode === 'ready') setHeld(sim, true, events);
  for (let t = 0; t < Math.max(0.1, swing + releaseNoise); t += DT) step(sim, DT, events);
  setHeld(sim, false, events);
  for (let t = 0; t < Math.max(0.01, 0.15 + regrabNoise); t += DT) step(sim, DT, events);
  setHeld(sim, true, events);
  for (let t = 0; t < 4 && !events.some(event => event.type === 'catch' || event.type === 'net'); t += DT) step(sim, DT, events);
  return events.find((event): event is Extract<SimEvent, { type: 'catch' | 'net' }> => event.type === 'catch' || event.type === 'net') ?? null;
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
    const swing = nextJump(sim);
    if (swing === null) break;
    const bucket = segment(from);
    if (bucket !== null) {
      const probe = cloneSim(sim);
      const result = playJump(probe, swing, rng.range(-0.06, 0.06), rng.range(-0.06, 0.06));
      attempts[bucket]++;
      if (result?.type === 'net') failures[bucket]++;
    }
    if (playJump(sim, swing)?.type !== 'catch') break;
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
      const swing = nextJump(sim);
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

    const events: SimEvent[] = [];
    step(sim, DT, events);
    for (const event of events) {
      if (event.type !== 'catch' && event.type !== 'net') continue;
      const bucket = segment(attemptedFrom);
      if (bucket !== null) {
        attempts[bucket]++;
        if (event.type === 'net') failures[bucket]++;
      }
      if (event.type === 'net') {
        plannedBar = -1;
        releaseAt = regrabAt = null;
        mashRegrabAt = null;
      }
    }
  }
  return { cleared: sim.cleared, highestBar: sim.base, seconds: sim.time, attempts, failures };
}
