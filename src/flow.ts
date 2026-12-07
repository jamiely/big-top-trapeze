import { createSim, score, setHeld, step, DT, type Sim, type SimEvent } from './sim';

export type Phase = 'title' | 'play' | 'over';
/** Game over ignores presses this long, so a held or frantic button does not skip the result. */
export const OVER_LOCK = 1.2;

export class Credits {
  private held = false;
  balance: number;
  constructor(readonly enabled: boolean, saved = 0) { this.balance = Number.isSafeInteger(saved) && saved > 0 ? saved : 0; }
  down(repeat = false) {
    if (repeat || this.held) return false;
    this.held = true;
    if (!this.enabled) return false;
    this.balance++;
    return true;
  }
  up() { this.held = false; }
  get canStart() { return !this.enabled || this.balance > 0; }
  spend() {
    if (!this.canStart) return false;
    if (this.enabled) this.balance--;
    return true;
  }
}

/** Title → play → game over → play again. No DOM; the app feeds it button edges and time. */
export class Flow {
  phase: Phase = 'title';
  sim: Sim;
  run = 0;
  best = 0;
  private overAt = 0;
  private accumulator = 0;
  private button = false;

  constructor(readonly seed: number, readonly credits = new Credits(false), private reseed = true) {
    this.sim = createSim(seed);
  }

  get score() { return score(this.sim); }

  /** Button pressed; `repeat` presses (key auto-repeat) are ignored. Returns sim events it caused. */
  down(repeat = false): SimEvent[] {
    if (repeat || this.button) return [];
    this.button = true;
    if (this.phase === 'play') return setHeld(this.sim, true);
    if (this.phase === 'over' && this.sim.time - this.overAt < OVER_LOCK) return [];
    if (!this.credits.spend()) return [];
    this.start();
    return [];
  }

  up(): SimEvent[] {
    this.button = false;
    return this.phase === 'play' ? setHeld(this.sim, false) : [];
  }

  /** A fresh run: new bars, full nets, zero score, flyer back on the first bar. */
  start() {
    this.run++;
    this.sim = createSim(this.reseed ? (this.seed + this.run * 7919) >>> 0 : this.seed);
    this.phase = 'play';
    this.accumulator = 0;
  }

  tick(seconds: number): SimEvent[] {
    const events: SimEvent[] = [];
    if (this.phase === 'title') return events;
    this.accumulator = Math.min(this.accumulator + seconds, 0.25);
    while (this.accumulator >= DT) {
      this.accumulator -= DT;
      if (this.phase === 'over') { this.sim.time += DT; continue; }
      step(this.sim, DT, events);
      if (this.sim.over) {
        this.phase = 'over';
        this.overAt = this.sim.time;
        this.best = Math.max(this.best, this.score);
      }
    }
    return events;
  }
}
