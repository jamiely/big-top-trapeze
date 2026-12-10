import { beforeAll, describe, expect, it } from 'vitest';
import { probeSloppy, runBot, type BotKind, type BotRun } from './bot';
import { TOP_BAR, createSim, ensureBars } from './sim';

const SEEDS = 200;
const PROBE_SEEDS = 40;
const labels = ['early (1–5)', 'mid (6–12)', 'late (13–19)'] as const;

const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;

function summarize(kind: BotKind, runs: BotRun[]) {
  const attempts = [0, 0, 0];
  const failures = [0, 0, 0];
  for (const run of runs) {
    for (let segment = 0; segment < 3; segment++) {
      attempts[segment]! += run.attempts[segment]!;
      failures[segment]! += run.failures[segment]!;
    }
  }
  return {
    bot: kind,
    success: mean(runs.map(run => Number(run.cleared))),
    bars: mean(runs.map(run => run.highestBar)),
    seconds: mean(runs.map(run => run.seconds)),
    clearSeconds: mean(runs.filter(run => run.cleared).map(run => run.seconds)),
    failureRates: failures.map((failures, segment) => failures / attempts[segment]!),
  };
}

function sloppyFailureRates() {
  const attempts = [0, 0, 0];
  const failures = [0, 0, 0];
  for (let seed = 1; seed <= PROBE_SEEDS; seed++) {
    const probe = probeSloppy(seed);
    for (let segment = 0; segment < 3; segment++) {
      attempts[segment]! += probe.attempts[segment]!;
      failures[segment]! += probe.failures[segment]!;
    }
  }
  return { attempts, rates: failures.map((failures, segment) => failures / attempts[segment]!) };
}

function meanGaps() {
  const gaps = [0, 0, 0];
  const counts = [0, 0, 0];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const sim = createSim(seed);
    ensureBars(sim, TOP_BAR);
    for (let index = 1; index < TOP_BAR; index++) {
      const segment = index <= 5 ? 0 : index <= 12 ? 1 : 2;
      gaps[segment]! += Math.abs(sim.bars[index]!.ax - sim.bars[index - 1]!.ax);
      counts[segment]!++;
    }
  }
  return gaps.map((gap, segment) => gap / counts[segment]!);
}

let skilled!: ReturnType<typeof summarize>;
let sloppy!: ReturnType<typeof summarize>;
let mashing!: ReturnType<typeof summarize>;
let gaps!: number[];
let probe!: ReturnType<typeof sloppyFailureRates>;
let skilledRuns: BotRun[] = [];
let sloppyRuns: BotRun[] = [];

const runs = (kind: BotKind, first = 1, count = SEEDS) => Array.from({ length: count }, (_, index) => runBot(first + index, kind));

function timedBeforeAll(label: string, setup: () => void) {
  beforeAll(() => {
    const started = performance.now();
    setup();
    console.info(`[balance setup] ${label}: ${(performance.now() - started).toFixed(0)}ms`);
  });
}

describe('difficulty balance', () => {
  timedBeforeAll('skilled seeds 1–100', () => { skilledRuns = runs('skilled', 1, SEEDS / 2); });
  timedBeforeAll('skilled seeds 101–200', () => {
    skilledRuns.push(...runs('skilled', SEEDS / 2 + 1, SEEDS / 2));
    skilled = summarize('skilled', skilledRuns);
  });
  timedBeforeAll('sloppy seeds 1–100', () => { sloppyRuns = runs('sloppy', 1, SEEDS / 2); });
  timedBeforeAll('sloppy seeds 101–200', () => {
    sloppyRuns.push(...runs('sloppy', SEEDS / 2 + 1, SEEDS / 2));
    sloppy = summarize('sloppy', sloppyRuns);
  });
  timedBeforeAll('mashing seeds', () => { mashing = summarize('mashing', runs('mashing')); });
  timedBeforeAll('gaps and sloppy probes', () => {
    gaps = meanGaps();
    probe = sloppyFailureRates();
  });

  it('keeps skilled climbs fair and in an arcade-length range', () => {
    expect(skilled.success).toBeGreaterThanOrEqual(0.95);
    expect(skilled.clearSeconds).toBeGreaterThanOrEqual(60);
    expect(skilled.clearSeconds).toBeLessThanOrEqual(180);
  });

  it('lets a sloppy bot clear sometimes, but not trivially', () => {
    expect(sloppy.success).toBeGreaterThanOrEqual(0.1);
    expect(sloppy.success).toBeLessThanOrEqual(0.6);
    expect(sloppy.bars).toBeGreaterThan(5);
  });

  it('makes mashing fail early', () => {
    expect(mashing.success).toBe(0);
    expect(mashing.bars).toBeLessThan(5);
  });

  it('raises gap and sloppy failure rates through the climb', () => {
    expect(gaps[0]).toBeLessThan(gaps[1]!);
    expect(gaps[1]).toBeLessThan(gaps[2]!);
    expect(probe.rates[1]).toBeGreaterThanOrEqual(probe.rates[0]! + 0.015);
    expect(probe.rates[2]).toBeGreaterThanOrEqual(probe.rates[1]! + 0.015);
  });

  it('prints the deterministic balance table', () => {
    console.table([skilled, sloppy, mashing].map(summary => ({
      bot: summary.bot,
      'success %': (summary.success * 100).toFixed(1),
      'mean bars': summary.bars.toFixed(1),
      'mean run time (s)': summary.seconds.toFixed(1),
    })));
    console.table(labels.map((segment, index) => ({
      segment,
      'mean horizontal gap': gaps[index]!.toFixed(1),
      attempts: probe.attempts[index],
      'sloppy failure %': (probe.rates[index]! * 100).toFixed(1),
    })));
    expect(skilled).toBeDefined();
  });
});
