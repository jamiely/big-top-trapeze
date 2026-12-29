import { describe, expect, it } from 'vitest';
import {
  amplitude, barHands, catchable, COMBO_BONUS, createSim, DT, ensureBars, guidePath, NEAR_MISS, NET_BONUS, NETS,
  NET_SECONDS, PERFECT_REACH, REACH, releaseWindow, restHeight, score, setHeld, showGuide, step, TOP_BAR, TOP_BONUS,
  type Sim, type SimEvent,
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
    expect([...kinds].sort()).toEqual(['clown', 'golden', 'high', 'still', 'sway']);
  });

  it('ends at the golden trapeze: one golden bar, the last one, at TOP_BAR', () => {
    const s = createSim(3);
    ensureBars(s, 100);
    expect(s.bars.length).toBe(TOP_BAR + 1);
    expect(s.bars.filter(b => b.kind === 'golden').map(b => b.index)).toEqual([TOP_BAR]);
    expect(s.bars[TOP_BAR]!.ride).toBe(0);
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

/** First release-then-regrab outcome for a one-bar tent, seed 42 (the scripted capture jump). */
function capture(regrab: number, top = 1) {
  const sim = createSim(42, top);
  const events: SimEvent[] = [];
  const jump = bestJump(sim);
  if (!jump) throw new Error('capture tent should have a clean jump');
  setHeld(sim, true, events); run(sim, jump.swing, events); setHeld(sim, false, events); run(sim, regrab, events);
  setHeld(sim, true, events);
  for (let t = 0; t < 4 && !events.some(e => e.type === 'catch' || e.type === 'net'); t += DT) step(sim, DT, events);
  return { sim, events, result: events.find(e => e.type === 'catch' || e.type === 'net')! };
}

describe('near misses and combos', () => {
  it('a catch at the outer reach is an edge (near-miss) catch; a close one is perfect', () => {
    let edge: SimEvent | null = null;
    for (let regrab = 0.01; regrab < 0.8 && !edge; regrab += DT) {
      const sim = createSim(42, 1);
      const jump = bestJump(sim)!;
      const result = attempt(sim, jump.swing, regrab);
      if (result?.type === 'catch' && result.edge) edge = result;
    }
    const centre = capture(0.05).result;
    expect(edge).toMatchObject({ type: 'catch', edge: true, perfect: false, combo: 0 });
    expect(centre).toMatchObject({ type: 'catch', edge: false });
    expect(PERFECT_REACH).toBeLessThan(0.65);
  });

  it('a fall that passed within NEAR_MISS of a bar is a near miss; a hopeless one is not', () => {
    const near = capture(0.6).result;
    expect(near).toMatchObject({ type: 'net', near: true });
    const sim = createSim(5);
    const events: SimEvent[] = [];
    setHeld(sim, true, events); run(sim, 0.3, events); setHeld(sim, false, events); run(sim, 3, events);
    const net = events.find(e => e.type === 'net');
    expect(net).toMatchObject({ type: 'net', near: false });
    expect(sim.closest).toBeGreaterThan(NEAR_MISS);
  });

  it('consecutive perfect catches build a combo that adds a rising bonus; a miss resets it', () => {
    let sim = createSim(2026);
    const combos: number[] = [];
    let total = 0;
    for (let n = 0; n < 12 && combos.length < 3; n++) {
      const from = sim.flyer.bar;
      let found: { trial: Sim; e: SimEvent } | null = null;
      for (let swing = 1; swing < 9 && !found; swing += 0.02) {
        for (let regrab = 0.05; regrab < 0.8 && !found; regrab += 0.05) {
          const trial = clone(sim);
          const e = attempt(trial, swing, regrab);
          if (e?.type === 'catch' && e.bar > from && e.perfect) found = { trial, e };
        }
      }
      if (!found) break;
      sim = found.trial;
      const e = found.e;
      if (e.type === 'catch') { combos.push(e.combo); total += e.style; }
      setHeld(sim, true); run(sim, 0.01);
    }
    expect(combos).toEqual([1, 2, 3]);
    expect(total).toBe(COMBO_BONUS * 2 + COMBO_BONUS * 3);
    expect(sim.combo).toBe(3);
    setHeld(sim, false); run(sim, 4);
    expect(sim.flyer.mode === 'net' || sim.flyer.mode === 'ready').toBe(true);
    expect(sim.combo).toBe(0);
    expect(sim.bestCombo).toBe(3);
  });
});

describe('golden trapeze', () => {
  it('catching it clears the tent: the run ends with a bonus per net left', () => {
    const { sim, events } = capture(0.25);
    expect(events.map(e => e.type).filter(t => t === 'catch' || t === 'top')).toEqual(['catch', 'top']);
    expect(events.at(-1)).toEqual({ type: 'top', bonus: TOP_BONUS + NET_BONUS * NETS });
    expect(sim.cleared).toBe(true);
    expect(sim.over).toBe(true);
    expect(score(sim)).toBeGreaterThanOrEqual(TOP_BONUS + NET_BONUS * NETS);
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

  it('a bot can reach the golden trapeze', () => {
    let sim = createSim(42);
    while (!sim.cleared) {
      const jump = bestJump(sim);
      expect(jump, `stuck on bar ${sim.flyer.bar}`).not.toBeNull();
      sim = jump!.trial;
      if (!sim.cleared) { setHeld(sim, true); run(sim, 0.01); }
    }
    expect(sim.flyer.bar).toBe(TOP_BAR);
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

describe('tutorial release window', () => {
  it('waits for a genuine higher-bar opportunity rather than promising a stationary release', () => {
    const sim = createSim(42);
    expect(releaseWindow(sim)).toBeNull();
    setHeld(sim, true);
    expect(releaseWindow(sim)).toBeNull();
    let target: number | null = null;
    for (let i = 0; i < 8 / DT && target === null; i++) {
      step(sim);
      target = releaseWindow(sim);
    }
    expect(target).not.toBeNull();
  });

  it('predicts actual catches for several seeds while leaving live state and RNG unchanged', () => {
    for (const seed of [1, 7, 42, 123]) {
      const sim = createSim(seed);
      setHeld(sim, true);
      let target: number | null = null;
      for (let i = 0; i < 8 / DT && target === null; i++) {
        step(sim);
        target = releaseWindow(sim);
      }
      expect(target).not.toBeNull();
      const before = clone(sim);
      expect(releaseWindow(sim)).toBe(target);
      expect(sim).toEqual(before);
      const replay = clone(sim);
      setHeld(replay, false);
      for (let i = 0; i < Math.round(0.15 / DT); i++) step(replay);
      setHeld(replay, true);
      const events: SimEvent[] = [];
      for (let i = 0; i < 4 / DT && !events.some(e => e.type === 'catch' || e.type === 'net'); i++) step(replay, DT, events);
      expect(events.find(e => e.type === 'catch')).toMatchObject({ bar: target });
    }
  });

  it('does not coach after the third catch or while already flying', () => {
    const sim = createSim(42);
    setHeld(sim, true);
    sim.catches = 3;
    expect(releaseWindow(sim)).toBeNull();
    sim.catches = 0;
    setHeld(sim, false);
    expect(releaseWindow(sim)).toBeNull();
  });
});
