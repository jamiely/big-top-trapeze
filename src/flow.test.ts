import { describe, expect, it } from 'vitest';
import { nextJump } from './bot';
import { Credits, finaleTally, Flow, FINALE_SECONDS, FINALE_SKIP, HIT_STOP, OVER_LOCK, SLOW_SECONDS, TALLY_POP_SECONDS, type FlowEvent } from './flow';
import { DT, NETS, NET_SECONDS } from './sim';

/** Advance in 60 Hz frames, as the browser does. */
const wait = (flow: Flow, seconds: number) => {
  const events: FlowEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) events.push(...flow.tick(1 / 60));
  return events;
};
/** Let go early and fall into the net; returns once the flyer is back on a bar or the run is over. */
const miss = (flow: Flow) => {
  flow.down(); wait(flow, 0.3); flow.up();
  for (let t = 0; t < 3 + NET_SECONDS && flow.phase === 'play' && !(flow.sim.flyer.mode === 'ready' && t > 0.5); t += 1 / 60) flow.tick(1 / 60);
};

describe('flow', () => {
  it('title waits; a press starts play without also starting the swing', () => {
    const flow = new Flow(1);
    flow.tick(5);
    expect(flow.phase).toBe('title');
    flow.down();
    expect(flow.phase).toBe('play');
    flow.tick(1);
    expect(flow.sim.flyer.mode).toBe('ready');
    flow.up(); flow.down();
    expect(flow.sim.flyer.mode).toBe('swing');
  });

  it('ignores key auto-repeat', () => {
    const flow = new Flow(1);
    flow.down(); flow.up(); flow.down();
    expect(flow.down(true)).toEqual([]);
    expect(flow.down()).toEqual([]);
  });

  it('three misses end the run; restart visibly starts fresh', () => {
    const flow = new Flow(1);
    flow.down(); flow.up();
    for (let i = 0; i < NETS; i++) miss(flow);
    expect(flow.phase).toBe('over');
    const ended = flow.sim;
    flow.down(); flow.up();
    expect(flow.phase).toBe('over'); // locked briefly so the result is seen
    wait(flow, OVER_LOCK);
    flow.down(); flow.up();
    expect(flow.phase).toBe('play');
    expect(flow.sim).not.toBe(ended);
    expect(flow.sim.nets).toBe(NETS);
    expect(flow.score).toBe(0);
    expect(flow.sim.catches).toBe(0);
    expect(flow.sim.flyer).toMatchObject({ mode: 'ready', bar: 0 });
    expect(flow.sim.bars[1]!.ax).not.toBe(ended.bars[1]!.ax); // a new seeded layout
  });

  it('a fixed seed replays the same layout on restart when reseeding is off', () => {
    const flow = new Flow(42, new Credits(false), false);
    const first = flow.sim.bars.slice(0, 5).map(b => b.ax);
    flow.start();
    expect(flow.sim.bars.slice(0, 5).map(b => b.ax)).toEqual(first);
  });

  it('credit mode needs a credit to start; C adds one per press', () => {
    const credits = new Credits(true);
    const flow = new Flow(1, credits);
    flow.down(); flow.up();
    expect(flow.phase).toBe('title');
    expect(credits.down()).toBe(true);
    expect(credits.down()).toBe(false); // still held
    credits.up();
    flow.down();
    expect(flow.phase).toBe('play');
    expect(credits.balance).toBe(0);
  });
});

/** A planned jump to bar 1; `regrab` sets how close the hands come. */
const jump = (flow: Flow, regrab: number) => {
  const events: FlowEvent[] = [];
  const tick = () => events.push(...flow.tick(DT));
  const swing = nextJump(flow.sim);
  if (swing === null) throw new Error('seed 42 should have a clean opening jump');
  events.push(...flow.down());
  while (flow.sim.flyer.t < swing) tick();
  events.push(...flow.up());
  for (let t = 0; t < regrab; t += DT) tick();
  events.push(...flow.down());
  while (!events.some(e => e.type === 'catch' || e.type === 'net')) tick();
  return events;
};
/** A flow whose tent is one bar tall: the first catch is the golden trapeze. */
const toTop = () => {
  for (let regrab = 0.01; regrab < 0.8; regrab += 0.01) {
    const flow = new Flow(42, new Credits(false), false, 1);
    flow.down(); flow.up();
    const events = jump(flow, regrab);
    if (events.some(event => event.type === 'catch' && !event.edge)) return flow;
  }
  throw new Error('seed 42 should have a clean golden catch');
};

describe('juice timing', () => {
  it('a catch freezes the world for HIT_STOP, then play resumes', () => {
    const flow = new Flow(42, new Credits(false), false, 2);
    flow.down(); flow.up();
    jump(flow, 0.05);
    expect(flow.sim.catches).toBe(1);
    expect(flow.freeze).toBeCloseTo(HIT_STOP, 5);
    const time = flow.sim.time;
    for (let t = 0; t < HIT_STOP - DT; t += DT) flow.tick(DT);
    expect(flow.sim.time).toBe(time);
    flow.tick(DT * 3);
    expect(flow.freeze).toBe(0);
    expect(flow.sim.time).toBeGreaterThan(time);
  });

  it('a near-miss catch at the edge of reach adds slow motion that runs out', () => {
    const flow = new Flow(42, new Credits(false), false);
    flow.down(); flow.up();
    const events = jump(flow, 0.05);
    expect(events.find(e => e.type === 'catch')).toMatchObject({ edge: true });
    expect(flow.slow).toBe(SLOW_SECONDS);
    wait(flow, HIT_STOP + 0.01);
    const before = flow.sim.time;
    flow.tick(0.1);
    expect(flow.sim.time - before).toBeLessThan(0.06); // running slow
    wait(flow, SLOW_SECONDS);
    expect(flow.slow).toBe(0);
    const later = flow.sim.time;
    flow.tick(0.1);
    expect(flow.sim.time - later).toBeCloseTo(0.1, 1);
  });
});

describe('golden-trapeze finale', () => {
  it('catching the top bar starts the finale; presses are ignored until FINALE_SKIP', () => {
    const flow = toTop();
    expect(flow.phase).toBe('finale');
    expect(flow.slow).toBe(0); // a clean catch is not a near miss
    expect(flow.sim.cleared).toBe(true);
    expect(flow.best).toBe(flow.score);
    flow.up();
    wait(flow, FINALE_SKIP - 0.1);
    expect(flow.canSkipFinale).toBe(false);
    flow.down(); flow.up();
    expect(flow.phase).toBe('finale');
    wait(flow, 0.15);
    expect(flow.canSkipFinale).toBe(true);
    expect(flow.down()).toContainEqual({ type: 'finale-end' });
    flow.up();
    expect(flow.phase).toBe('over');
  });

  it('the finale timeout emits its end event, and the game-over lock still guards the restart', () => {
    const flow = toTop();
    flow.up();
    const events = wait(flow, FINALE_SECONDS + 0.1);
    expect(events).toContainEqual({ type: 'finale-end' });
    expect(flow.phase).toBe('over');
    flow.down(); flow.up();
    expect(flow.phase).toBe('over');
    wait(flow, OVER_LOCK);
    flow.down(); flow.up();
    expect(flow.phase).toBe('play');
  });

  it('play again after the finale starts fresh: no effects, bonus or cleared tent carried over', () => {
    const flow = toTop();
    const cleared = flow.sim;
    flow.up();
    wait(flow, FINALE_SKIP + 0.1);
    flow.down(); flow.up();
    expect(flow.phase).toBe('over');
    wait(flow, OVER_LOCK + 0.05);
    flow.down(); flow.up();
    expect(flow.phase).toBe('play');
    expect(flow.sim).not.toBe(cleared);
    expect(flow.sim).toMatchObject({ cleared: false, over: false, bonus: 0, combo: 0, catches: 0, nets: NETS });
    expect(flow.sim.flyer).toMatchObject({ mode: 'ready', bar: 0 });
    expect(flow.score).toBe(0);
    expect([flow.freeze, flow.slow, flow.inPhase]).toEqual([0, 0, 0]);
  });
});

describe('finale tally', () => {
  it('counts up line by line and lands exactly on the score before the skip gate opens', () => {
    const flow = toTop();
    const sim = flow.sim;
    expect(finaleTally(sim, 0)).toMatchObject({ total: 0, done: false, visible: 0 });
    let last = 0;
    for (let t = 0; t < 4; t += 0.05) {
      const { total } = finaleTally(sim, t);
      expect(total).toBeGreaterThanOrEqual(last);
      last = total;
    }
    const end = finaleTally(sim, 4);
    expect(end.done).toBe(true);
    expect(end.total).toBe(flow.score);
    expect(end.lines.map(l => l.shown)).toEqual(end.lines.map(l => l.value));
    expect(end.doneAt + TALLY_POP_SECONDS).toBeLessThanOrEqual(FINALE_SKIP); // a player cannot skip before seeing the landing punch
    expect(finaleTally(sim, FINALE_SKIP)).toMatchObject({ done: true, total: flow.score });
  });
});
