/** Synthesized WebAudio: every sound is built from oscillators and noise, no sample files. */
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
const vary = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

/**
 * The finale theme: an original calliope waltz in F major, 3/4. Each bar is [melody notes as [midi, beats], chord].
 * Bass plays the chord root on beat one, the organ "pah-pah" on beats two and three.
 */
type Chord = 'F' | 'Bb' | 'Gm' | 'C7';
const CHORDS: Record<Chord, { root: number; tones: number[] }> = {
  F: { root: 41, tones: [57, 60, 65] },
  Bb: { root: 46, tones: [58, 62, 65] },
  Gm: { root: 43, tones: [58, 62, 67] },
  C7: { root: 36, tones: [58, 60, 64] },
};
export const WALTZ: [number, number][][] = [
  [[72, 1.5], [74, 0.5], [72, 1]], [[77, 2], [76, 1]], [[74, 1], [72, 1], [70, 1]], [[69, 3]],
  [[70, 1.5], [72, 0.5], [70, 1]], [[74, 2], [72, 1]], [[70, 1], [69, 1], [67, 1]], [[72, 3]],
  [[72, 1], [77, 1], [81, 1]], [[84, 2], [81, 1]], [[79, 1], [77, 1], [76, 1]], [[77, 1], [79, 1], [81, 1]],
  [[82, 2], [79, 1]], [[76, 1], [79, 1], [72, 1]], [[74, 1], [76, 1], [79, 1]], [[77, 3]],
];
const WALTZ_CHORDS: Chord[] = ['F', 'F', 'Bb', 'F', 'Gm', 'Gm', 'C7', 'F', 'F', 'F', 'C7', 'F', 'Gm', 'C7', 'C7', 'F'];
const WALTZ_BEAT = 60 / 168;

export class Sound {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** Nodes scheduled for the finale; they must not outlive the finale screen. */
  private finaleSources = new Set<AudioScheduledSourceNode>();
  private finaleNodes = new Set<AudioNode>();
  muted = false;
  get unlocked() { return this.ctx?.state === 'running'; }

  unlock() {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; }
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      this.bus = this.ctx.createGain();
      this.bus.gain.value = 0.9;
      this.bus.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private get live() {
    const ctx = this.ctx;
    return ctx && this.bus && !this.muted && ctx.state === 'running' ? ctx : null;
  }

  /** Disconnect a finite graph once its source has played, rather than retaining it in the audio graph. */
  private oneShot(source: AudioScheduledSourceNode, nodes: AudioNode[], finale = false) {
    if (finale) {
      this.finaleSources.add(source);
      for (const node of nodes) this.finaleNodes.add(node);
    }
    source.onended = () => {
      for (const node of nodes) node.disconnect();
      if (finale) {
        this.finaleSources.delete(source);
        for (const node of nodes) this.finaleNodes.delete(node);
      }
    };
  }

  private tone(freq: number, to: number, seconds: number, type: OscillatorType, gain = 0.18, delay = 0, finale = false) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(amp).connect(this.bus!);
    this.oneShot(osc, [osc, amp], finale);
    osc.start(t); osc.stop(t + seconds + 0.02);
  }

  /** Filtered noise burst; the filter sweeps from `from` to `to` Hz. */
  private hiss(seconds: number, from: number, to: number, gain: number, delay = 0, q = 1, type: BiquadFilterType = 'bandpass', attack = 0.005, finale = false) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), amp = ctx.createGain();
    src.buffer = this.noise;
    src.playbackRate.value = vary(0.1);
    filter.type = type; filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    src.connect(filter).connect(amp).connect(this.bus!);
    this.oneShot(src, [src, filter, amp], finale);
    src.start(t, Math.random()); src.stop(t + seconds + 0.02);
  }

  /** A few people clapping: short bright noise bursts at loose times. */
  private claps(count: number, spread: number, gain: number, delay = 0, finale = false) {
    for (let i = 0; i < count; i++) this.hiss(0.05, 2200 * vary(0.3), 1200, gain * vary(0.3), delay + Math.random() * spread, 1.4, 'bandpass', 0.002, finale);
  }

  /** Crowd voices: detuned buzzy voices through a vowel filter; `vowel` moves the formant from "oo" to "ah". */
  private crowdVoice(seconds: number, pitch: number[], vowel: number[], gain: number, delay = 0, finale = false) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const formant = ctx.createBiquadFilter(), amp = ctx.createGain();
    formant.type = 'bandpass'; formant.Q.value = 2.5;
    vowel.forEach((f, i) => {
      const at = t + (seconds * i) / Math.max(1, vowel.length - 1);
      if (i === 0) formant.frequency.setValueAtTime(f, at);
      else formant.frequency.linearRampToValueAtTime(f, at);
    });
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(gain, t + seconds * 0.3);
    amp.gain.linearRampToValueAtTime(0.0001, t + seconds);
    formant.connect(amp).connect(this.bus!);
    if (finale) {
      this.finaleNodes.add(formant);
      this.finaleNodes.add(amp);
    }
    let remaining = 7;
    const finish = () => {
      if (--remaining !== 0) return;
      formant.disconnect(); amp.disconnect();
      if (finale) {
        this.finaleNodes.delete(formant);
        this.finaleNodes.delete(amp);
      }
    };
    for (let v = 0; v < 7; v++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const k = vary(0.04) * (v % 2 ? 1 : 0.5); // men and women, an octave apart
      pitch.forEach((p, i) => {
        const at = t + (seconds * i) / Math.max(1, pitch.length - 1) + Math.random() * 0.05;
        if (i === 0) osc.frequency.setValueAtTime(p * k, at);
        else osc.frequency.linearRampToValueAtTime(p * k, at);
      });
      osc.connect(formant);
      if (finale) {
        this.finaleSources.add(osc);
        this.finaleNodes.add(osc);
      }
      osc.onended = () => {
        osc.disconnect();
        if (finale) {
          this.finaleSources.delete(osc);
          this.finaleNodes.delete(osc);
        }
        finish();
      };
      osc.start(t + Math.random() * 0.06); osc.stop(t + seconds + 0.05);
    }
  }

  /** Let go: an airy swish that brightens with speed. */
  whoosh(speed = 600) {
    const k = Math.min(1.6, Math.max(0.6, speed / 700));
    this.hiss(0.32, 380 * k, 2600 * k, 0.24, 0, 1.2, 'bandpass', 0.04);
    this.hiss(0.2, 900 * k, 300, 0.08, 0.1, 0.8);
  }

  pump() { this.tone(140 * vary(0.05), 180, 0.08, 'sine', 0.05); }

  /** The catch: hands slap the bar, a low thump, the ropes creak, the crowd claps. Perfect combos chime higher. */
  catch(edge: boolean, perfect: boolean, combo: number) {
    const p = vary(0.08);
    this.hiss(0.04, 3500 * p, 1800, 0.4, 0, 0.9, 'bandpass', 0.001); // slap
    this.tone(150 * p, 48, 0.22, 'sine', 0.75); // thump
    this.tone(95 * p, 40, 0.16, 'triangle', 0.3);
    // Rope creak: a rasping, wobbling low saw.
    const ctx = this.live;
    if (ctx) {
      const t = ctx.currentTime + 0.05;
      const osc = ctx.createOscillator(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      const filter = ctx.createBiquadFilter(), amp = ctx.createGain();
      osc.type = 'sawtooth'; osc.frequency.value = 210 * p;
      lfo.frequency.value = 23 * vary(0.2); depth.gain.value = 40;
      lfo.connect(depth).connect(osc.frequency);
      filter.type = 'bandpass'; filter.frequency.value = 900; filter.Q.value = 4;
      amp.gain.setValueAtTime(0.0001, t);
      amp.gain.exponentialRampToValueAtTime(0.09, t + 0.04);
      amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(filter).connect(amp).connect(this.bus!);
      this.oneShot(osc, [osc, lfo, depth, filter, amp]);
      lfo.onended = () => lfo.disconnect();
      osc.start(t); lfo.start(t); osc.stop(t + 0.3); lfo.stop(t + 0.3);
    }
    this.claps(edge ? 14 : 6 + Math.min(combo, 6) * 2, 0.35, 0.12, 0.08);
    if (perfect) {
      // Rising chime: each perfect catch in a row climbs the F major pentatonic.
      const steps = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
      const n = 77 + steps[Math.min(Math.max(combo - 1, 0), steps.length - 1)]!;
      this.tone(midi(n), midi(n), 0.35, 'triangle', 0.16, 0.03);
      this.tone(midi(n + 12), midi(n + 12), 0.25, 'sine', 0.07, 0.03);
      if (combo >= 3) this.crowdVoice(0.7, [220, 300], [700, 1100], 0.05, 0.1); // "yeah!"
    }
    if (edge) {
      this.tone(midi(84), midi(91), 0.25, 'triangle', 0.1, 0.12);
      this.crowdVoice(1.1, [200, 175, 260], [380, 380, 900], 0.09, 0.02); // "ooooh-AH"
    }
  }

  /** The flyer drops into the net: a springy boing, then a sad trombone (with an "ooooh" if it was close). */
  net(near: boolean, last: boolean) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, t);
    for (let i = 0; i < 6; i++) osc.frequency.linearRampToValueAtTime(i % 2 ? 90 : 200 - i * 18, t + 0.06 * (i + 1));
    amp.gain.setValueAtTime(0.5, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    osc.connect(amp).connect(this.bus!);
    this.oneShot(osc, [osc, amp]);
    osc.start(t); osc.stop(t + 0.55);
    this.hiss(0.18, 400, 120, 0.25, 0, 0.8, 'lowpass');
    if (near) this.crowdVoice(1.2, [210, 190, 150], [380, 360, 330], 0.1, 0.05);
    // Wah-wah-wah-waaah: muted brass, the last note droops with a wide vibrato.
    const notes = last ? [67, 66, 65, 64] : [64, 63, 62];
    notes.forEach((n, i) => {
      const at = t + 0.35 + i * 0.32, long = i === notes.length - 1, dur = long ? 0.9 : 0.28;
      const brass = ctx.createOscillator(), mute = ctx.createBiquadFilter(), g = ctx.createGain();
      let lfo: OscillatorNode | undefined, depth: GainNode | undefined;
      brass.type = 'sawtooth';
      brass.frequency.setValueAtTime(midi(n - 12), at);
      if (long) {
        const vibrato = ctx.createOscillator(), vibratoDepth = ctx.createGain();
        lfo = vibrato; depth = vibratoDepth;
        vibrato.frequency.value = 5.5; vibratoDepth.gain.value = 6;
        vibrato.connect(vibratoDepth).connect(brass.frequency);
        vibrato.onended = () => vibrato.disconnect();
        vibrato.start(at); vibrato.stop(at + dur + 0.05);
        brass.frequency.linearRampToValueAtTime(midi(n - 13), at + dur);
      }
      mute.type = 'lowpass'; mute.Q.value = 6;
      mute.frequency.setValueAtTime(400, at);
      mute.frequency.linearRampToValueAtTime(1400, at + 0.08);
      mute.frequency.linearRampToValueAtTime(500, at + dur);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.12, at + 0.04);
      g.gain.setValueAtTime(0.12, at + dur - 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      brass.connect(mute).connect(g).connect(this.bus!);
      this.oneShot(brass, [brass, mute, g, ...(lfo && depth ? [lfo, depth] : [])]);
      brass.start(at); brass.stop(at + dur + 0.05);
    });
  }

  over() { this.tone(392, 196, 0.6, 'sawtooth', 0.06); }
  credit() { this.tone(988, 1319, 0.12, 'square', 0.08); }
  /** One step of the score tally. */
  tick(progress: number) { this.tone(900 + progress * 900, 900 + progress * 900, 0.04, 'square', 0.04); }
  /** The tally lands on the total. */
  ding() { this.tone(midi(89), midi(89), 0.6, 'triangle', 0.2); this.tone(midi(96), midi(96), 0.5, 'sine', 0.1); }
  /** The BRAVO! stamp lands. */
  stamp() { this.tone(110, 40, 0.35, 'sine', 0.8); this.hiss(0.3, 3000, 400, 0.35, 0, 0.7, 'lowpass'); this.claps(20, 0.4, 0.14, 0.05); }

  /** One firework: a thump, a crackling burst. */
  firework(delay = 0, finale = false) {
    this.hiss(0.25, 1500, 200, 0.18, delay + 0.25, 0.7, 'lowpass', 0.005, finale);
    for (let i = 0; i < 6; i++) this.hiss(0.03, 4000 * vary(0.3), 3000, 0.05, delay + 0.3 + Math.random() * 0.5, 2, 'bandpass', 0.001, finale);
  }

  /** Golden trapeze: a held crowd roar with whistles and claps, fireworks, and the calliope waltz. */
  finale() {
    const ctx = this.live;
    if (!ctx) return;
    this.stopFinale();
    const t = ctx.currentTime;
    // Crowd roar: wide noise bed with a slow swell, plus cheering vowels.
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = this.noise; src.loop = true;
    filter.type = 'bandpass'; filter.frequency.value = 1100; filter.Q.value = 0.6;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16, t + 0.4);
    gain.gain.linearRampToValueAtTime(0.07, t + 4);
    gain.gain.linearRampToValueAtTime(0.0001, t + 9);
    src.connect(filter).connect(gain).connect(this.bus!);
    this.oneShot(src, [src, filter, gain], true);
    src.start(t); src.stop(t + 9.1);
    this.crowdVoice(2.5, [230, 330, 300], [600, 1000, 900], 0.1, 0, true);
    this.crowdVoice(2, [180, 260], [700, 1100], 0.07, 1.6, true);
    for (let i = 0; i < 4; i++) this.tone(1800 * vary(0.1), 2600 * vary(0.1), 0.35, 'sine', 0.05, 0.3 + i * 0.7 + Math.random() * 0.3, true);
    for (let s = 0; s < 6; s++) this.claps(10, 0.6, 0.1, s * 0.6, true);
    for (let i = 0; i < 10; i++) this.firework(i * 0.45 + Math.random() * 0.2, true);
    this.waltz(t + 0.5);
  }

  /** Calliope: a steam-whistle voice (sine plus a breathy octave) with a quick vibrato, over a reed-organ oom-pah-pah. */
  private waltz(start: number) {
    const ctx = this.ctx!;
    const music = ctx.createGain();
    music.gain.value = 0.5;
    music.connect(this.bus!);
    this.finaleNodes.add(music);
    const pipe = (n: number, at: number, dur: number, gain: number, breathy: boolean) => {
      const f = midi(n);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(gain, at + 0.02);
      env.gain.exponentialRampToValueAtTime(gain * 0.7, at + 0.12);
      env.gain.setValueAtTime(gain * 0.7, at + Math.max(0.13, dur - 0.05));
      env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      env.connect(music);
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = 6.2; depth.gain.value = f * 0.008;
      lfo.connect(depth);
      this.finaleSources.add(lfo);
      this.finaleNodes.add(lfo);
      this.finaleNodes.add(depth);
      this.finaleNodes.add(env);
      lfo.onended = () => {
        lfo.disconnect();
        this.finaleSources.delete(lfo);
        this.finaleNodes.delete(lfo);
      };
      const voices: [OscillatorType, number, number][] = breathy
        ? [['sine', 1, 1], ['triangle', 2, 0.35], ['sine', 3, 0.12]]
        : [['square', 1, 0.5], ['sawtooth', 0.5, 0.3]];
      let remaining = voices.length;
      const finish = () => {
        if (--remaining !== 0) return;
        env.disconnect(); depth.disconnect();
        this.finaleNodes.delete(env);
        this.finaleNodes.delete(depth);
      };
      for (const [type, mult, level] of voices) {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        let lp: BiquadFilterNode | undefined;
        osc.type = type; osc.frequency.value = f * mult; g.gain.value = level;
        depth.connect(osc.frequency);
        if (!breathy) {
          lp = ctx.createBiquadFilter();
          lp.type = 'lowpass'; lp.frequency.value = 1400;
          osc.connect(lp).connect(g);
        } else osc.connect(g);
        g.connect(env);
        this.finaleSources.add(osc);
        this.finaleNodes.add(osc);
        this.finaleNodes.add(g);
        if (lp) this.finaleNodes.add(lp);
        osc.onended = () => {
          osc.disconnect(); g.disconnect(); lp?.disconnect();
          this.finaleSources.delete(osc);
          this.finaleNodes.delete(osc);
          this.finaleNodes.delete(g);
          if (lp) this.finaleNodes.delete(lp);
          finish();
        };
        osc.start(at); osc.stop(at + dur + 0.05);
      }
      lfo.start(at); lfo.stop(at + dur + 0.05);
    };
    let at = start;
    WALTZ.forEach((bar, i) => {
      const chord = CHORDS[WALTZ_CHORDS[i]!];
      pipe(chord.root, at, WALTZ_BEAT * 0.9, 0.22, false);
      for (const beat of [1, 2]) for (const n of chord.tones) pipe(n, at + beat * WALTZ_BEAT, WALTZ_BEAT * 0.55, 0.06, false);
      let b = 0;
      for (const [n, beats] of bar) {
        pipe(n, at + b * WALTZ_BEAT, beats * WALTZ_BEAT * 0.95, 0.16, true);
        b += beats;
      }
      at += 3 * WALTZ_BEAT;
    });
    // A final F chord flourish.
    for (const n of [65, 69, 72, 77]) pipe(n, at, WALTZ_BEAT * 3, 0.12, true);
    pipe(41, at, WALTZ_BEAT * 3, 0.22, false);
  }

  /** A new run or finale end stops and disconnects every scheduled celebration node. */
  stopFinale() {
    const ctx = this.ctx;
    if (!ctx) return;
    const sources = [...this.finaleSources];
    const nodes = [...this.finaleNodes];
    this.finaleSources.clear();
    this.finaleNodes.clear();
    for (const source of sources) {
      source.onended = null;
      try { source.stop(ctx.currentTime); } catch { /* source already ended */ }
    }
    for (const node of nodes) node.disconnect();
  }
}
