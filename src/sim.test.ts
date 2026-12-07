import { describe, expect, it } from 'vitest';
import {
  amplitude, barHands, catchable, createSim, DT, ensureBars, guidePath, NETS, NET_SECONDS, REACH, restHeight, score,
  setHeld, showGuide, step, type Sim, type SimEvent,
} from './sim';

const run = (sim: Sim, seconds: number, events: SimEvent[] = []) => {
  for (let t = 0; t < seconds; t += DT) step(sim, DT, events);
  return events;
};
const clone = (sim: Sim): Sim => {
  const copy = structuredClone({ ...sim, rng: undefined }) as unknown as Sim;
  copy.rng = Object.assign(Object.create(Object.getPrototypeOf(sim.rng)), sim.rng);
  return copy;
};

/** Swing `swing` seconds, let go, hold again after `regrab` seconds; report the first catch or the net. */
function attempt(sim: Sim, swing: number, regrab = 0.15) {
  const events: SimEvent[] = [];
  setHeld(sim, true, events);
  run(sim, swing, events);
  setHeld(sim, false, events);
  run(sim, regrab, events);
  setHeld(sim, true, events);
  for (let t = 0; t < 4 && !events.some(e => e.type === 'catch' || e.type === 'net'); t += DT) step(sim, DT, events);
  return events.find(e => e.type === 'catch' || e.type === 'net');
}

/** Find a release time that catches a higher bar from the current one. */
function bestJump(sim: Sim) {
  const from = sim.flyer.bar;
  for (let swing = 1; swing < 9; swing += 0.02) {
    const trial = clone(sim);
    const result = attempt(trial, swing);
    if (result?.type === 'catch' && result.bar > from) return { swing, trial };
  }
  return null;
}

describe('bar generation', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = createSim(7), b = createSim(7), c = createSim(8);
    expect(a.bars).toEqual(b.bars);
    expect(a.bars.map(bar => bar.ax)).not.toEqual(c.bars.map(bar => bar.ax));
  });

  it('climbs, stays inside the tent and adds sway, high and clown bars later', () => {
    const kinds = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = createSim(seed);
      ensureBars(s, 40);
      expect(s.bars[0]!.kind).toBe('still');
      expect(s.bars.slice(1, 4).some(bar => bar.kind === 'clown' || bar.kind === 'high')).toBe(false);
      for (let i = 1; i < s.bars.length; i++) expect(s.bars[i]!.ay).toBeGreaterThan(s.bars[i - 1]!.ay);
      for (const bar of s.bars) {
        kinds.add(bar.kind);
        expect(bar.ax - bar.ride).toBeGreaterThanOrEqual(190);
        expect(bar.ax + bar.ride).toBeLessThanOrEqual(1050 - 190);
      }
    }
    expect([...kinds].sort()).toEqual(['clown', 'high', 'still', 'sway']);
  });
});

describe('swing', () => {
  it('waits on the platform until the first press, then each pass through the bottom pumps higher', () => {
    const sim = createSim(1);
    run(sim, 2);
    expect(sim.flyer.mode).toBe('ready');
    const events: SimEvent[] = [];
    setHeld(sim, true, events);
    expect(events).toEqual([{ type: 'start' }]);
    const bar = sim.bars[0]!;
    const start = amplitude(bar.theta, bar.omega, bar.rope);
    run(sim, 3, events);
    expect(events.filter(e => e.type === 'pump').length).toBeGreaterThanOrEqual(2);
    expect(amplitude(bar.theta, bar.omega, bar.rope)).toBeGreaterThan(start + 0.3);
    const hands = barHands(bar, sim.time);
    expect(sim.flyer.x).toBeCloseTo(hands.x);
    expect(sim.flyer.y).toBeCloseTo(hands.y);
  });

  it('releasing launches along the swing and the guide predicts the real flight', () => {
    const sim = createSim(1);
    setHeld(sim, true);
    run(sim, 2.3);
    const guide = guidePath(sim);
    expect(showGuide(sim)).toBe(true);
    setHeld(sim, false);
    expect(sim.flyer.mode).toBe('fly');
    run(sim, 0.5);
    const near = guide.reduce((d, p) => Math.min(d, Math.hypot(p.x - sim.flyer.x, p.y - sim.flyer.y)), Infinity);
    expect(near).toBeLessThan(30);
  });
});

describe('catch and miss', () => {
  it('a well-timed release catches the next bar and scores its height', () => {
    const sim = createSim(42);
    const jump = bestJump(sim);
    expect(jump).not.toBeNull();
    const after = jump!.trial;
    expect(after.flyer.mode).toBe('swing');
    expect(after.catches).toBe(1);
    expect(after.base).toBe(after.flyer.bar);
    expect(score(after)).toBeGreaterThanOrEqual(Math.floor((restHeight(after.bars[after.flyer.bar]!) - restHeight(after.bars[0]!)) / 10) * 10);
  });

  it('only catches while the button is held and the hands are in reach', () => {
    const sim = createSim(42);
    const { swing } = bestJump(sim)!;
    const events: SimEvent[] = [];
    setHeld(sim, true); run(sim, swing); setHeld(sim, false);
    // Never press again: the flyer sails past every bar into the net.
    for (let t = 0; t < 4 && sim.flyer.mode === 'fly'; t += DT) {
      step(sim, DT, events);
      if (catchable(sim)) expect(sim.flyer.mode).toBe('fly');
    }
    expect(events.some(e => e.type === 'catch')).toBe(false);
    expect(sim.flyer.mode).toBe('net');
    expect(sim.nets).toBe(NETS - 1);
  });

  it('a miss bounces off the net back to the last bar; three misses end the run', () => {
    const sim = createSim(5);
    const events: SimEvent[] = [];
    for (let miss = 1; miss <= NETS; miss++) {
      setHeld(sim, true, events); run(sim, 0.3, events); setHeld(sim, false, events);
      run(sim, 3, events);
      run(sim, NET_SECONDS, events);
    }
    expect(events.filter(e => e.type === 'net').map(e => e.type === 'net' && e.netsLeft)).toEqual([2, 1, 0]);
    expect(sim.over).toBe(true);
    expect(events.at(-1)).toEqual({ type: 'over' });
    // Input after game over changes nothing.
    expect(setHeld(sim, true)).toEqual([]);
  });

  it('a catch at the edge of reach earns style points', () => {
    const sim = createSim(42);
    const { swing } = bestJump(sim)!;
    // Regrab as late as possible: the first frame the bar is in reach while not holding.
    let late: SimEvent | undefined;
    for (let regrab = 0.05; regrab < 1.5 && !late; regrab += DT) {
      const trial = clone(sim);
      const result = attempt(trial, swing, regrab);
      if (result?.type === 'catch' && result.edge) late = result;
    }
    expect(late).toBeDefined();
    expect(late!.type === 'catch' && late!.style).toBeGreaterThan(0);
    expect(REACH).toBeGreaterThan(90);
  });
});

describe('fairness', () => {
  it.each([1, 42, 2026])('seed %i: a bot can climb the first 12 bars', seed => {
    let sim = createSim(seed);
    for (let n = 0; n < 12; n++) {
      const jump = bestJump(sim);
      expect(jump, `stuck on bar ${sim.flyer.bar}`).not.toBeNull();
      sim = jump!.trial;
      // Settle on the new bar: let go of nothing, just keep holding through one swing.
      setHeld(sim, true);
      run(sim, 0.01);
    }
    expect(sim.flyer.bar).toBeGreaterThanOrEqual(12);
  });
});

describe('restart', () => {
  it('a new run starts fresh: bottom bar, full nets, zero score', () => {
    const played = createSim(9);
    setHeld(played, true); run(played, 0.3); setHeld(played, false); run(played, 3 + NET_SECONDS);
    expect(played.nets).toBe(NETS - 1);
    const fresh = createSim(9);
    expect(fresh.nets).toBe(NETS);
    expect(score(fresh)).toBe(0);
    expect(fresh.catches).toBe(0);
    expect(fresh.flyer.mode).toBe('ready');
    expect(fresh.flyer.bar).toBe(0);
    expect(fresh.time).toBe(0);
  });
});
