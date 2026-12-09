import { describe, expect, it } from 'vitest';
import { AttractCycle, DemoPlayer, INITIALS_IDLE_SECONDS, InitialsEntry, LOCK_SECONDS, addHighScore, completedRun, hiScore, highScores, persistHighScore, qualifies } from './arcade';
import { Credits, Flow } from './flow';
import { DT, NETS } from './sim';

describe('initials entry', () => {
  it('does not lock at 0.34 seconds and locks at 0.35 seconds', () => {
    const entry = new InitialsEntry(0);
    entry.down(0);
    entry.tick(LOCK_SECONDS - 0.01);
    expect(entry.index).toBe(0);
    entry.tick(LOCK_SECONDS);
    expect(entry.index).toBe(1);
  });

  it('ignores repeated keydowns and taps only advance one letter', () => {
    const entry = new InitialsEntry(0);
    entry.down(0);
    entry.down(0.01, true);
    entry.up(0.1);
    expect(entry.text).toBe('BAA');
    entry.down(0.2, true);
    entry.up(0.21);
    expect(entry.text).toBe('BAA');
  });

  it('finishes after ten seconds of idle time', () => {
    const entry = new InitialsEntry(0);
    entry.tick(INITIALS_IDLE_SECONDS - 0.01);
    expect(entry.done).toBe(false);
    entry.tick(INITIALS_IDLE_SECONDS);
    expect(entry.done).toBe(true);
  });
});

describe('high scores', () => {
  it('validates, qualifies, sorts and caps the table at ten entries', () => {
    const raw = [
      { initials: 'BAD', score: -1 }, { initials: 'TOO', score: 3.2 }, { initials: 'no', score: 99 },
      ...Array.from({ length: 12 }, (_, index) => ({ initials: `A${String.fromCharCode(65 + index)}A`, score: index + 1 })),
    ];
    const table = highScores(raw);
    expect(table).toHaveLength(10);
    expect(table.map(entry => entry.score)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(qualifies(table, 3)).toBe(false);
    expect(qualifies(table, 4)).toBe(true);
    expect(qualifies(table, 0)).toBe(false);
    const added = addHighScore(table, { initials: 'NEW', score: 99 });
    expect(added).toHaveLength(10);
    expect(added[0]).toEqual({ initials: 'NEW', score: 99 });
    expect(hiScore(added, 120)).toBe(120);
  });
});

describe('attract cycle', () => {
  it('waits thirty seconds then runs title, demo, scores and how-to; input exits', () => {
    const cycle = new AttractCycle(0);
    cycle.tick(29.99, true);
    expect(cycle.page).toBeNull();
    cycle.tick(30, true);
    expect(cycle.page).toBe('title');
    cycle.tick(36, true);
    expect(cycle.page).toBe('demo');
    cycle.tick(66, true);
    expect(cycle.page).toBe('scores');
    cycle.tick(76, true);
    expect(cycle.page).toBe('how');
    cycle.input(77);
    expect(cycle.page).toBeNull();
    cycle.tick(106.9, true);
    expect(cycle.page).toBeNull();
  });
});

/** The capture jump on a one-bar tent, followed through the finale to the shared game-over path. */
const completedPlayer = () => {
  const flow = new Flow(42, new Credits(false), false, 1);
  flow.down(); flow.up(); flow.down();
  while (flow.sim.flyer.t < 0.86) flow.tick(DT);
  flow.up();
  while (flow.sim.flyer.t < 0.25) flow.tick(DT);
  flow.down();
  for (let time = 0; time < 20 && flow.phase !== 'over'; time += DT) {
    if (flow.phase === 'finale') flow.up();
    flow.tick(DT);
  }
  return flow;
};

describe('attract demo', () => {
  it('makes several deterministic catches through the real flow', () => {
    const demo = new DemoPlayer(42);
    let mostCatches = 0;
    for (let time = 0; time < 75; time += 1 / 60) {
      demo.tick(1 / 60);
      mostCatches = Math.max(mostCatches, demo.flow.sim.catches);
    }
    expect(mostCatches).toBeGreaterThanOrEqual(3);
  });

  it('reaches game over without opening initials or writing the score table, unlike a player flow', () => {
    const demo = new DemoPlayer(42, 1);
    const table = highScores([]);
    const storage = { writes: 0, setItem() { this.writes++; } };
    for (let time = 0; time < 20 && demo.flow.phase !== 'over'; time += 1 / 60) demo.tick(1 / 60);
    expect(demo.flow.phase).toBe('over');
    expect(demo.flow.score).toBeGreaterThan(0);
    expect(completedRun(demo.flow, table).offerInitials).toBe(false);
    expect(persistHighScore(storage, table, { initials: 'BOT', score: demo.flow.score }, demo.flow)).toBe(table);
    expect(storage.writes).toBe(0);

    const player = completedPlayer();
    expect(player.phase).toBe('over');
    expect(completedRun(player, table).offerInitials).toBe(true);
    const playerScores = persistHighScore(storage, table, { initials: 'ACE', score: player.score }, player);
    expect(playerScores).toEqual([{ initials: 'ACE', score: player.score }]);
    expect(storage.writes).toBe(1);
  });
});

describe('restart after initials', () => {
  it('starts a fresh run after an initials entry completes', () => {
    const flow = new Flow(42, new Credits(false), false);
    flow.start();
    flow.sim.nets = 1;
    flow.sim.best = 700;
    const entry = new InitialsEntry(0);
    entry.tick(INITIALS_IDLE_SECONDS);
    expect(entry.done).toBe(true);
    flow.start();
    expect(flow.sim).toMatchObject({ nets: NETS, catches: 0, best: 0 });
    expect(flow.sim.flyer).toMatchObject({ mode: 'ready', bar: 0 });
    expect(flow.score).toBe(0);
  });
});
