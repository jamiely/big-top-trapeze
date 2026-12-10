import { describe, expect, it } from 'vitest';
import { nextJump } from './bot';
import { createSim } from './sim';

describe('fast jump plans', () => {
  it('replans when only a later bar changes', () => {
    const sim = createSim(42, 3);
    sim.bars[1]!.reach = 0;
    sim.bars[2]!.reach = 1_000;
    sim.bars[3]!.reach = 0;
    expect(nextJump(sim, true)).not.toBeNull();

    sim.bars[2]!.reach = 0;
    expect(nextJump(sim, true)).toBeNull();
  });
});
