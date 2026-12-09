import { Credits, Flow, type FlowEvent } from './flow';
import { Rng } from './rng';
import { DT, setHeld, step, type Sim, type SimEvent } from './sim';

export class ButtonLatch {
  held = false;
  down(repeat = false) {
    if (repeat || this.held) return false;
    this.held = true;
    return true;
  }
  up() { this.held = false; }
}

/** A tap changes a letter. Hold briefly to lock it and move to the next position. */
export const LOCK_SECONDS = 0.35;
export const INITIALS_IDLE_SECONDS = 10;

export class InitialsEntry {
  letters = [0, 0, 0];
  index = 0;
  private button = new ButtonLatch();
  private started = 0;
  private locked = false;
  private idle: number;

  constructor(now: number) { this.idle = now; }

  get text() { return this.letters.map(letter => String.fromCharCode(65 + letter)).join(''); }
  get done() { return this.index === this.letters.length; }

  down(now: number, repeat = false) {
    if (this.done || !this.button.down(repeat)) return;
    this.started = now;
    this.idle = now;
    this.locked = false;
  }

  up(now: number) {
    if (!this.button.held) return;
    this.tick(now);
    if (!this.done && !this.locked) this.step(now);
    this.button.up();
    this.idle = now;
  }

  step(now: number) {
    if (this.done) return;
    this.letters[this.index] = (this.letters[this.index]! + 1) % 26;
    this.idle = now;
  }

  progress(now: number) {
    return this.button.held && !this.locked ? Math.min(1, (now - this.started) / LOCK_SECONDS) : 0;
  }

  tick(now: number) {
    if (this.done) return;
    if (this.button.held && !this.locked && now - this.started >= LOCK_SECONDS) {
      this.index++;
      this.locked = true;
      this.idle = now;
    }
    if (now - this.idle >= INITIALS_IDLE_SECONDS) this.index = this.letters.length;
  }
}

export interface HighScore { initials: string; score: number }

export function highScores(value: unknown): HighScore[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is HighScore => typeof entry === 'object' && entry !== null &&
    typeof entry.initials === 'string' && /^[A-Z]{3}$/.test(entry.initials) &&
    Number.isSafeInteger(entry.score) && entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}

export function qualifies(table: HighScore[], value: number) {
  return Number.isSafeInteger(value) && value > 0 && (table.length < 10 || value > table[table.length - 1]!.score);
}

export interface CompletedRun { score: number; offerInitials: boolean }
/** The finished-flow decision is shared by player and attract paths; only a player can offer initials. */
export function completedRun(flow: Flow, table: HighScore[]): CompletedRun {
  return { score: flow.score, offerInitials: flow.phase === 'over' && !flow.demo && qualifies(table, flow.score) };
}

export function addHighScore(table: HighScore[], entry: HighScore) {
  return highScores([...table, entry]);
}

export interface ScoreStorage { setItem(key: string, value: string): void }
/** The same flow-owned guard used by the app keeps a demo from mutating local score storage. */
export function persistHighScore(storage: ScoreStorage, table: HighScore[], entry: HighScore, flow: Flow) {
  if (flow.demo) return table;
  const next = addHighScore(table, entry);
  storage.setItem('bigtop-scores', JSON.stringify(next));
  return next;
}

/** HI SCORE during a run includes the score currently being played. */
export function hiScore(table: HighScore[], current: number) {
  return Math.max(table[0]?.score ?? 0, current);
}

export type AttractPage = 'title' | 'demo' | 'scores' | 'how';

/** Thirty seconds of quiet, then a looping attract sequence. */
export class AttractCycle {
  page: AttractPage | null = null;
  private idleSince: number;
  private pageSince = 0;

  constructor(now: number) { this.idleSince = now; }

  input(now: number) {
    this.page = null;
    this.idleSince = now;
  }

  /** Capture hook and cabinet diagnostics: show a page without spending a credit or starting play. */
  show(page: AttractPage, now: number) {
    this.page = page;
    this.pageSince = now;
  }

  tick(now: number, eligible: boolean) {
    if (!eligible) { this.input(now); return; }
    if (this.page === null) {
      if (now - this.idleSince >= 30) {
        this.page = 'title';
        this.pageSince = now;
      }
      return;
    }
    const duration = this.page === 'title' ? 6 : this.page === 'demo' ? 30 : 10;
    if (now - this.pageSince < duration) return;
    const pages: AttractPage[] = ['title', 'demo', 'scores', 'how'];
    this.page = pages[(pages.indexOf(this.page) + 1) % pages.length]!;
    this.pageSince = now;
  }
}

const cloneSim = (sim: Sim) => {
  const copy = structuredClone(sim);
  Object.setPrototypeOf(copy.rng, Rng.prototype);
  return copy;
};

/** Finds one clean, upward catch from the exact simulation state shown on screen. */
function nextJump(sim: Sim) {
  const from = sim.flyer.bar;
  for (let swing = 0.8; swing < 8; swing += 0.04) {
    const trial = cloneSim(sim);
    const events: SimEvent[] = [];
    if (trial.flyer.mode === 'ready') setHeld(trial, true, events);
    for (let t = 0; t < swing; t += DT) step(trial, DT, events);
    setHeld(trial, false, events);
    for (let t = 0; t < 0.15; t += DT) step(trial, DT, events);
    setHeld(trial, true, events);
    for (let t = 0; t < 4 && !events.some(event => event.type === 'catch' || event.type === 'net'); t += DT) step(trial, DT, events);
    if (events.some((event): event is Extract<SimEvent, { type: 'catch' }> => event.type === 'catch' && event.bar > from)) return swing;
  }
  return null;
}

/** A seeded player that sends the same hold/release/press inputs as a person to a real Flow. */
export class DemoPlayer {
  readonly flow: Flow;
  private releaseAt: number | null = null;
  private regrabAt: number | null = null;
  private plannedBar = -1;
  private restartAt = 0;

  constructor(seed = 42, top?: number) {
    this.flow = new Flow(seed, new Credits(false), false, top, true);
    this.flow.down();
    this.flow.up();
  }

  tick(seconds: number): FlowEvent[] {
    if (this.flow.phase === 'over') {
      this.restartAt += seconds;
      if (this.restartAt >= 1) {
        this.flow.start();
        this.restartAt = 0;
        this.releaseAt = this.regrabAt = null;
        this.plannedBar = -1;
      }
      return this.flow.tick(seconds);
    }
    const flyer = this.flow.sim.flyer;
    if ((flyer.mode === 'ready' || flyer.mode === 'swing') && flyer.bar !== this.plannedBar) {
      const swing = nextJump(this.flow.sim);
      this.plannedBar = flyer.bar;
      this.releaseAt = swing === null ? null : flyer.t + swing;
      this.regrabAt = null;
      if (flyer.mode === 'ready') this.flow.down();
    }
    if (flyer.mode === 'swing' && this.releaseAt !== null && flyer.t >= this.releaseAt) {
      this.flow.up();
      this.regrabAt = flyer.t + 0.15;
    } else if (flyer.mode === 'fly' && this.regrabAt !== null && flyer.t >= this.regrabAt) {
      this.flow.down();
      this.regrabAt = null;
    }
    return this.flow.tick(seconds);
  }
}
