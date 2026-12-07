/** Minimal synthesized placeholders (full sound pass is a later milestone). */
export class Sound {
  private ctx: AudioContext | null = null;
  muted = false;
  get unlocked() { return this.ctx?.state === 'running'; }

  unlock() {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(freq: number, to: number, seconds: number, type: OscillatorType, gain = 0.18, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t); osc.stop(t + seconds + 0.02);
  }

  whoosh() { this.tone(260, 620, 0.22, 'triangle', 0.12); }
  pump() { this.tone(140, 180, 0.08, 'sine', 0.06); }
  catch(edge: boolean) {
    this.tone(523, 523, 0.12, 'square', 0.08);
    this.tone(784, 784, 0.18, 'square', 0.08, 0.08);
    if (edge) this.tone(1047, 1568, 0.25, 'triangle', 0.1, 0.16);
  }
  net() { this.tone(180, 60, 0.4, 'sine', 0.3); }
  over() { this.tone(392, 196, 0.6, 'sawtooth', 0.08); }
  credit() { this.tone(988, 1319, 0.12, 'square', 0.08); }
}
