import { describe, expect, it } from 'vitest';
import { nextJump } from './bot';
import { createSim } from './sim';

describe('fast jump plans', () => {
  it('does not reuse a one-bar layout plan for a full climb with the same seed', () => {
    const oneBarPlan = nextJump(createSim(42, 1), true);
    const fullClimbPlan = nextJump(createSim(42, 20), true);
    expect(oneBarPlan).not.toBe(fullClimbPlan);
    expect(fullClimbPlan).toBe(nextJump(createSim(42, 20)));
  });
});
