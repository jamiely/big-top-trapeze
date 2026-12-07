import { describe, expect, it } from 'vitest';
import { Credits, Flow, OVER_LOCK } from './flow';
import { NETS, NET_SECONDS } from './sim';

/** Advance in 60 Hz frames, as the browser does. */
const wait = (flow: Flow, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) flow.tick(1 / 60); };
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
