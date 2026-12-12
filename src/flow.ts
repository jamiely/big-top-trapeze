import { createSim, height, NET_BONUS, score, setHeld, startAtBar, step, DT, TOP_BAR, TOP_BONUS, type Sim, type SimEvent } from './sim';

export type Phase = 'title' | 'play' | 'finale' | 'over';
/** Flow-only events for transitions that need app-level effects. */
export type FlowEvent = SimEvent | { type: 'finale-end' };
/** Game over ignores presses this long, so a held or frantic button does not skip the result. */
export const OVER_LOCK = 1.2;
/** The world freezes this long on every catch, so the grab lands. */
export const HIT_STOP = 0.07;
/** After a near-miss catch at the edge of reach the world runs slow for a moment. */
export const SLOW_SECONDS = 0.5;
export const SLOW_SCALE = 0.3;
/** The golden-trapeze celebration: skippable after FINALE_SKIP, over on its own after FINALE_SECONDS. */
export const FINALE_SKIP = 1.5;
export const FINALE_SECONDS = 8;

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
  /** Seconds of play-flow time, running in every phase but the title; effects key off it. */
  clock = 0;
  /** When the current phase began, on `clock`. */
  phaseAt = 0;
  /** Hit-stop seconds left; the sim does not step while frozen. */
  freeze = 0;
  /** Slow-motion seconds left. */
  slow = 0;
  private overAt = 0;
  private accumulator = 0;
  private button = false;

  constructor(readonly seed: number, readonly credits = new Credits(false), private reseed = true, readonly top = TOP_BAR, readonly demo = false, readonly startBar = 0) {
    this.sim = createSim(seed, top);
  }

  /** Seconds since the current phase began. */
  get inPhase() { return this.clock - this.phaseAt; }
  get canSkipFinale() { return this.phase === 'finale' && this.inPhase >= FINALE_SKIP; }

  get score() { return score(this.sim); }

  /** Button pressed; `repeat` presses (key auto-repeat) are ignored. Returns events it caused. */
  down(repeat = false): FlowEvent[] {
    if (repeat || this.button) return [];
    this.button = true;
    if (this.phase === 'play') return setHeld(this.sim, true);
    if (this.phase === 'finale') return this.canSkipFinale ? [this.endFinale()] : [];
    if (this.phase === 'over' && this.clock - this.overAt < OVER_LOCK) return [];
    if (!this.credits.spend()) return [];
    this.start();
    return [];
  }

  up(): FlowEvent[] {
    this.button = false;
    return this.phase === 'play' ? setHeld(this.sim, false) : [];
  }

  /** A fresh run: new bars, full nets, zero score, flyer back on the first bar, no effects carried over. */
  start() {
    this.run++;
    this.sim = createSim(this.reseed ? (this.seed + this.run * 7919) >>> 0 : this.seed, this.top);
    if (this.startBar > 0) startAtBar(this.sim, this.startBar);
    this.setPhase('play');
    this.accumulator = 0;
    this.freeze = 0;
    this.slow = 0;
  }

  private setPhase(phase: Phase) {
    this.phase = phase;
    this.phaseAt = this.clock;
  }

  private endFinale(): FlowEvent {
    this.setPhase('over');
    this.overAt = this.clock;
    return { type: 'finale-end' };
  }

  tick(seconds: number): FlowEvent[] {
    const events: FlowEvent[] = [];
    if (this.phase === 'title') return events;
    this.accumulator = Math.min(this.accumulator + seconds, 0.25);
    while (this.accumulator >= DT) {
      this.accumulator -= DT;
      this.clock += DT;
      if (this.phase === 'finale') {
        if (this.inPhase >= FINALE_SECONDS) events.push(this.endFinale());
        continue;
      }
      if (this.phase === 'over') continue;
      if (this.freeze > 0) { this.freeze = Math.max(0, this.freeze - DT); continue; }
      // Slow motion steps the sim with a smaller dt; it eases back to full speed as it runs out.
      let dt = DT;
      if (this.slow > 0) {
        dt = DT * (SLOW_SCALE + (1 - SLOW_SCALE) * (1 - this.slow / SLOW_SECONDS) ** 2);
        this.slow = Math.max(0, this.slow - DT);
      }
      const simEvents: SimEvent[] = [];
      step(this.sim, dt, simEvents);
      events.push(...simEvents);
      for (const e of simEvents) {
        if (e.type === 'catch') {
          this.freeze = HIT_STOP;
          if (e.edge) this.slow = SLOW_SECONDS;
        }
      }
      if (this.sim.over) {
        this.best = Math.max(this.best, this.score);
        if (this.sim.cleared) this.setPhase('finale');
        else { this.setPhase('over'); this.overAt = this.clock; }
      }
    }
    return events;
  }
}

/** Finale tally: it finishes just before the 1.5-second skip gate, so every clear lands its full score. */
export const TALLY_START = 0.6;
export const TALLY_LINE = 0.16;
/** The total's landing punch, kept before the skip gate so it is actually seen. */
export const TALLY_POP_SECONDS = 0.25;

export interface TallyLine { label: string; value: number; shown: number }
/** The score tally at `t` seconds into the finale: each line counts up in turn, then the total. */
export function finaleTally(sim: Sim, t: number) {
  const climb = score(sim) - sim.style - sim.bonus;
  const lines: TallyLine[] = [
    { label: `HEIGHT ${(height(sim) / 100).toFixed(1)} M`, value: climb, shown: 0 },
    { label: 'STYLE', value: sim.style, shown: 0 },
    { label: 'GOLDEN TRAPEZE', value: TOP_BONUS, shown: 0 },
    { label: `NETS LEFT × ${sim.nets}`, value: NET_BONUS * sim.nets, shown: 0 },
  ];
  let total = 0;
  lines.forEach((line, i) => {
    const k = Math.max(0, Math.min(1, (t - TALLY_START - i * TALLY_LINE) / TALLY_LINE));
    line.shown = Math.round(line.value * k / 10) * 10;
    if (k >= 1) line.shown = line.value;
    total += line.shown;
  });
  const doneAt = TALLY_START + lines.length * TALLY_LINE;
  const done = t >= doneAt;
  return { lines, total: done ? score(sim) : total, done, doneAt, visible: lines.filter((_, i) => t >= TALLY_START + i * TALLY_LINE).length };
}
