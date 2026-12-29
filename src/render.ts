import { finaleTally, FINALE_SKIP, TALLY_POP_SECONDS, type Flow } from './flow';
import {
  barAnchor, barHands, guidePath, height, netHeight, releaseWindow, showGuide, WORLD_W, type Bar, type Sim, type SimEvent,
} from './sim';

const RED = '#c81d32', DEEP = '#3a0612', GOLD = '#f4c14a', CREAM = '#fff3d6';
const FONT = '900 {px}px "Arial Black", "Helvetica Neue", system-ui, sans-serif';
const font = (px: number) => FONT.replace('{px}', String(Math.round(px)));

export interface ArcadeUi {
  hiScore: number;
  scores: { initials: string; score: number }[];
  initials: { text: string; index: number; progress: number; score: number } | null;
  tableHighlight: { initials: string; score: number } | null;
  attract: 'title' | 'demo' | 'scores' | 'how' | null;
}

export interface Popup { text: string; x: number; y: number; at: number; color: string; size: number }
/** world: x/y in world units (chalk dust); screen: x in world units across, y in units down from the top. */
interface Particle {
  kind: 'dust' | 'spark' | 'rocket' | 'confetti';
  x: number; y: number; vx: number; vy: number;
  life: number; age: number; size: number; color: string; spin: number; angle: number;
}
const FIREWORK = ['#f4c14a', '#ff6b7d', '#7ee0ff', '#b48cff', '#fff3d6', '#7dff9a'];
const CONFETTI = ['#f4c14a', '#c81d32', '#fff3d6', '#2b7de9', '#ff7a1a', '#7dff9a', '#ff6bd6'];
/** Deterministic pseudo-random for the crowd's layout, so silhouettes do not flicker frame to frame. */
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

/** Canvas 2D view. World y grows upward; the camera scrolls up the tent with the flyer. */
export class View {
  private ctx: CanvasRenderingContext2D;
  scale = 1;
  viewH = 1680; // world units visible vertically
  private offsetX = 0;
  camY = 0; // world y at the bottom of the screen
  popups: Popup[] = [];
  private shownSim: Sim | null = null;
  private dust: Particle[] = [];
  private sky: Particle[] = [];
  /** Wall-clock times of the last catch (squash, kick, crowd cheer) and release (stretch). */
  private caughtAt = -9;
  private releasedAt = -9;
  private kick = 0;
  private cheer = 0;
  private groanAt = -9;
  private finaleSeen = -1;
  private nextRocket = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = innerWidth, h = innerHeight;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
    // Show the whole tent width; a wide window letterboxes to a tall column.
    this.scale = Math.min(w / WORLD_W, h / 1400) * dpr;
    this.offsetX = (this.canvas.width - WORLD_W * this.scale) / 2;
    this.viewH = this.canvas.height / this.scale;
  }

  private sx = (x: number) => this.offsetX + x * this.scale;
  private sy = (y: number) => this.canvas.height - (y - this.camY - this.kickOffset) * this.scale;
  private now = 0;
  /** Catch-only camera kick: a quick downward dip that springs back, in world units. */
  private get kickOffset() {
    const t = this.now - this.caughtAt;
    return t < 0.5 ? this.kick * Math.exp(-9 * t) * Math.cos(28 * t) : 0;
  }

  /** Feed sim events to the effects: chalk puffs, squash, kick, crowd. */
  event(e: SimEvent, sim: Sim, now: number) {
    if (e.type === 'catch') {
      this.caughtAt = now;
      this.kick = e.edge ? 22 : 14;
      this.cheer = e.edge ? 1 : Math.min(1, 0.45 + e.combo * 0.12);
      this.puff(e.x, e.y, e.edge ? 18 : 12, e.edge ? 300 : 220);
    } else if (e.type === 'release') {
      this.releasedAt = now;
      this.puff(sim.flyer.x, sim.flyer.y, 7, 120);
    } else if (e.type === 'net') {
      this.groanAt = now;
      this.puff(e.x, e.y, 22, 260, '255, 243, 214');
    }
  }

  private puff(x: number, y: number, count: number, speed: number, rgb = '255, 255, 250') {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
      this.dust.push({ kind: 'dust', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 + 40, life: 0.45 + Math.random() * 0.4,
        age: 0, size: 6 + Math.random() * 10, color: rgb, spin: 0, angle: 0 });
    }
  }

  /** Bottom of the view: flyer about 40% up, with the net always clear of the bottom HUD. */
  private cameraTarget(sim: Sim) {
    return Math.min(sim.flyer.y - this.viewH * 0.4, netHeight(sim) - 260);
  }

  draw(flow: Flow, now: number, dt: number, arcade?: ArcadeUi) {
    const { ctx, canvas } = this;
    const sim = flow.sim;
    this.now = now;
    if (sim !== this.shownSim) {
      // A new run: nothing from the last one lingers on screen.
      this.shownSim = sim; this.camY = this.cameraTarget(sim); this.popups = []; this.dust = []; this.sky = [];
      this.caughtAt = this.releasedAt = this.groanAt = -9; this.cheer = 0; this.finaleSeen = -1;
    }
    this.camY += (this.cameraTarget(sim) - this.camY) * Math.min(1, dt * 4);
    const finale = flow.phase === 'finale' ? flow.inPhase : -1;
    // The BRAVO! stamp shakes the whole picture for a moment as it lands; nothing else shakes.
    const shake = finale >= 0.42 ? 26 * Math.exp(-7 * (finale - 0.42)) * this.scale : 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#12030a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (shake) ctx.translate((Math.random() * 2 - 1) * shake, (Math.random() * 2 - 1) * shake);
    ctx.save();
    ctx.beginPath(); ctx.rect(this.offsetX, 0, WORLD_W * this.scale, canvas.height); ctx.clip();
    this.tent(now);
    this.spotlight(sim);
    this.floorAndNet(sim, now);
    const tutorialTarget = flow.phase === 'play' ? releaseWindow(sim) : null;
    for (const bar of sim.bars) this.bar(sim, bar, now);
    if (showGuide(sim) && flow.phase === 'play') this.guide(sim, now, tutorialTarget);
    if (tutorialTarget !== null) this.releaseTarget(sim, tutorialTarget);
    this.drawDust(dt);
    this.flyer(sim, now);
    if (flow.slow > 0) this.slowVignette(flow.slow);
    if (finale < 0) this.drawPopups(now);
    if (flow.phase === 'play' || flow.phase === 'over') this.crowd(now, 1, 0);
    if (finale >= 0) this.finale(flow, finale, now, dt);
    ctx.restore();
    if (finale < 0) {
      const blockingOverlay = arcade?.initials || arcade?.tableHighlight;
      if (arcade?.attract && arcade.attract !== 'demo') this.attractPage(arcade.attract, arcade);
      else if (!blockingOverlay) this.hud(flow, now, arcade, tutorialTarget);
      if (arcade?.initials) this.initialsEntry(arcade.initials);
      else if (arcade?.tableHighlight) this.scoreTable(arcade.scores, arcade.tableHighlight, 'HIGH SCORES');
    }
  }

  private drawDust(dt: number) {
    const { ctx } = this;
    const s = this.scale;
    this.dust = this.dust.filter(p => (p.age += dt) < p.life);
    for (const p of this.dust) {
      p.vx *= 1 - 4 * dt; p.vy = p.vy * (1 - 4 * dt) - 60 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = p.age / p.life;
      ctx.fillStyle = `rgba(${p.color}, ${0.42 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(this.sx(p.x), this.sy(p.y), p.size * (0.6 + k) * s, 0, Math.PI * 2); ctx.fill();
    }
  }

  /** Slow motion reads as a moment held: the edges darken and warm up. */
  private slowVignette(left: number) {
    const { ctx, canvas } = this;
    const k = Math.min(1, left / 0.15);
    const g = ctx.createRadialGradient(canvas.width / 2, canvas.height * 0.45, canvas.height * 0.2, canvas.width / 2, canvas.height * 0.45, canvas.height * 0.7);
    g.addColorStop(0, 'rgba(40, 10, 0, 0)'); g.addColorStop(1, `rgba(40, 10, 0, ${0.55 * k})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  /**
   * The audience: rows of silhouettes along the bottom. They bounce and throw their arms up after a catch,
   * slump after a miss; `height` scales the rows (the finale brings them up), `party` sets them cheering.
   */
  private crowd(now: number, size: number, party: number) {
    const { ctx, canvas } = this;
    const s = this.scale * size;
    const cheer = Math.max(party, this.cheer * Math.max(0, 1 - (now - this.caughtAt) / 1.4));
    const groan = Math.max(0, 1 - (now - this.groanAt) / 1.6) * (1 - party);
    const rows = [{ y: 30, step: 74, tone: '#2a0510', off: 0 }, { y: 0, step: 66, tone: '#0d0105', off: 33 }];
    if (party > 0) {
      // Footlights behind the audience so the cheering silhouettes read against the tent.
      const g = ctx.createLinearGradient(0, canvas.height - 260 * s, 0, canvas.height);
      g.addColorStop(0, 'rgba(255, 190, 90, 0)'); g.addColorStop(1, `rgba(255, 190, 90, ${0.55 * party})`);
      ctx.fillStyle = g; ctx.fillRect(this.offsetX, canvas.height - 260 * s, WORLD_W * this.scale, 260 * s);
    }
    for (const [r, row] of rows.entries()) {
      ctx.fillStyle = row.tone;
      ctx.strokeStyle = row.tone; ctx.lineCap = 'round';
      const base = canvas.height - row.y * s;
      ctx.fillRect(this.offsetX, base - 20 * s, WORLD_W * this.scale, 20 * s + 2);
      for (let i = 0, x = row.off; x < WORLD_W + 40; i++, x += row.step) {
        const id = i * 7 + r * 131;
        const jitter = (hash(id) - 0.5) * 24, tall = 0.85 + hash(id + 1) * 0.3;
        const hop = cheer * Math.abs(Math.sin(now * (9 + hash(id + 2) * 4) + id)) * 18 - groan * 10;
        const cx = this.offsetX + (x + jitter) * this.scale, top = base - (62 * tall + hop) * s;
        ctx.beginPath(); ctx.ellipse(cx, top + 42 * s, 26 * s, 36 * s, 0, Math.PI, 0); ctx.fill();
        ctx.beginPath(); ctx.arc(cx, top + (groan ? 6 * groan : 0) * s, 15 * s, 0, Math.PI * 2); ctx.fill();
        if (cheer > 0.15 && hash(id + 3) < 0.4 + cheer * 0.6) {
          // Arms up, waving.
          const wave = Math.sin(now * 12 + id) * 0.35;
          ctx.lineWidth = 9 * s;
          ctx.beginPath();
          ctx.moveTo(cx - 16 * s, top + 22 * s); ctx.lineTo(cx - (30 + wave * 20) * s, top - 24 * s * cheer);
          ctx.moveTo(cx + 16 * s, top + 22 * s); ctx.lineTo(cx + (30 - wave * 20) * s, top - 24 * s * cheer);
          ctx.stroke();
        }
      }
    }
    ctx.lineCap = 'butt';
  }

  /** Golden trapeze: fireworks from the bottom, a confetti storm, the cheering crowd, BRAVO! and a counting tally. */
  private finale(flow: Flow, t: number, now: number, dt: number) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const left = this.offsetX, width = WORLD_W * s, cx = left + width / 2;
    const unitsH = canvas.height / s;
    if (this.finaleSeen < 0) {
      this.finaleSeen = now; this.nextRocket = 0;
      for (let i = 0; i < 260; i++) this.confetti(Math.random() * WORLD_W, -Math.random() * unitsH * 0.8, true);
      // An opening volley that bursts just as BRAVO! lands.
      for (let i = 0; i < 6; i++) this.rocket(unitsH, i * 0.04, 0.3 + i * 0.03);
    }
    if (t >= this.nextRocket) { this.rocket(unitsH, 0); this.nextRocket = t + 0.18 + Math.random() * 0.22; }
    if (t < 6) for (let i = 0; i < 3; i++) this.confetti(Math.random() * WORLD_W, -20, false);
    ctx.fillStyle = `rgba(18, 3, 10, ${Math.min(0.55, t * 1.5)})`; ctx.fillRect(left, 0, width, canvas.height);
    this.drawSky(dt, unitsH, 'back');
    this.crowd(now, 1.5, 1);
    this.drawSky(dt, unitsH, 'front');

    // BRAVO! slams in from huge, overshoots, settles; then a gentle breathing pulse.
    const st = t - 0.25;
    if (st > 0) {
      const zoom = st < 0.17 ? 3.2 - (st / 0.17) * 2.3 : st < 0.32 ? 0.9 + ((st - 0.17) / 0.15) * 0.1 : 1 + Math.sin(now * 5) * 0.025;
      const y = canvas.height * 0.27;
      ctx.save();
      ctx.translate(cx, y); ctx.rotate(-0.06); ctx.scale(zoom, zoom);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.globalAlpha = Math.min(1, st / 0.08);
      const px = this.fit('BRAVO!', 260 * s, width * 0.84);
      ctx.fillStyle = '#1a0308'; ctx.fillText('BRAVO!', 10 * s, 12 * s);
      ctx.lineWidth = px * 0.09; ctx.strokeStyle = GOLD; ctx.lineJoin = 'round'; ctx.strokeText('BRAVO!', 0, 0);
      ctx.fillStyle = RED; ctx.fillText('BRAVO!', 0, 0);
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (st > 0.35) {
        ctx.globalAlpha = Math.min(1, (st - 0.35) / 0.2);
        this.fit('TOP OF THE TENT', 56 * s, width * 0.8); this.outlined('TOP OF THE TENT', cx, y + 170 * s, GOLD);
        ctx.globalAlpha = 1;
      }
    }
    // Tally: labels left, counting values right, the total big underneath.
    const tally = finaleTally(flow.sim, t);
    const top = canvas.height * 0.27 + 280 * s, lineH = 68 * s;
    const lx = left + width * 0.1, rx = left + width * 0.9;
    tally.lines.slice(0, tally.visible).forEach((line, i) => {
      const y = top + i * lineH;
      ctx.textAlign = 'left'; this.fit(line.label, 40 * s, width * 0.52); this.outlined(line.label, lx, y, CREAM);
      ctx.textAlign = 'right'; ctx.font = font(44 * s); this.outlined(String(line.shown), rx, y, GOLD);
    });
    if (tally.visible > 0) {
      const y = top + tally.lines.length * lineH + 70 * s;
      const pop = tally.done ? 1 + 0.15 * Math.max(0, 1 - (t - tally.doneAt) / TALLY_POP_SECONDS) : 1;
      ctx.textAlign = 'center';
      this.fit(String(tally.total), 140 * s * pop, width * 0.8); this.outlined(String(tally.total), cx, y, tally.done ? GOLD : CREAM);
    }
    if (t >= FINALE_SKIP) {
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(now * 4);
      ctx.textAlign = 'center';
      this.fit('PRESS SPACE', 52 * s, width * 0.7); this.outlined('PRESS SPACE', cx, top + tally.lines.length * lineH + 200 * s, CREAM);
      ctx.globalAlpha = 1;
    }
  }

  private rocket(unitsH: number, delay: number, life = 0.55 + Math.random() * 0.35) {
    // Launch speed so the burst lands in the upper two thirds of the screen: y(life) = start + vy*life + 450*life².
    const burstAt = unitsH * (0.12 + Math.random() * 0.5);
    this.sky.push({ kind: 'rocket', x: 120 + Math.random() * (WORLD_W - 240), y: unitsH + 20, vx: (Math.random() - 0.5) * 160,
      vy: (burstAt - unitsH - 20 - 450 * life * life) / life, life, age: -delay, size: 6,
      color: FIREWORK[Math.floor(Math.random() * FIREWORK.length)]!, spin: 0, angle: 0 });
  }

  private confetti(x: number, y: number, burst: boolean) {
    this.sky.push({ kind: 'confetti', x, y, vx: (Math.random() - 0.5) * (burst ? 260 : 120), vy: 160 + Math.random() * 220,
      life: 9, age: 0, size: 10 + Math.random() * 10, color: CONFETTI[Math.floor(Math.random() * CONFETTI.length)]!,
      spin: (Math.random() - 0.5) * 14, angle: Math.random() * Math.PI });
  }

  /** Screen-space particles; rockets and sparks draw behind the crowd, confetti in front. */
  private drawSky(dt: number, unitsH: number, layer: 'back' | 'front') {
    const { ctx } = this;
    const s = this.scale;
    const X = (x: number) => this.offsetX + x * s, Y = (y: number) => y * s;
    if (layer === 'back') {
      const born: Particle[] = [];
      this.sky = this.sky.filter(p => {
        p.age += dt;
        if (p.age < 0) return true;
        if (p.kind === 'rocket' && p.age >= p.life) {
          const n = 46;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + Math.random() * 0.1, v = 300 + Math.random() * 260;
            born.push({ kind: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.9 + Math.random() * 0.5,
              age: 0, size: 5, color: p.color, spin: 0, angle: 0 });
          }
          return false;
        }
        return p.age < p.life && p.y < unitsH + 60;
      });
      this.sky.push(...born);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const p of this.sky) {
        if (p.age < 0 || p.kind === 'confetti') continue;
        const px = p.x, py = p.y;
        if (p.kind === 'rocket') p.vy += 900 * dt;
        else { p.vx *= 1 - 1.6 * dt; p.vy = p.vy * (1 - 1.6 * dt) + 260 * dt; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        const fade = p.kind === 'spark' ? 1 - p.age / p.life : 1;
        ctx.strokeStyle = p.color; ctx.globalAlpha = fade; ctx.lineWidth = p.size * s * (p.kind === 'rocket' ? 1 : 0.8);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(X(px - p.vx * 0.04), Y(py - p.vy * 0.04)); ctx.lineTo(X(p.x), Y(p.y)); ctx.stroke();
      }
      ctx.restore();
      return;
    }
    for (const p of this.sky) {
      if (p.kind !== 'confetti') continue;
      p.angle += p.spin * dt;
      p.vx += Math.sin(p.age * 3 + p.spin) * 40 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.save();
      ctx.translate(X(p.x), Y(p.y)); ctx.rotate(p.angle); ctx.scale(1, Math.cos(p.age * 6 + p.spin));
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size * s / 2, -p.size * s * 0.3, p.size * s, p.size * s * 0.6);
      ctx.restore();
    }
  }

  private tent(now: number) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, '#1d0410'); g.addColorStop(1, '#2c0714');
    ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Canvas stripes scroll at half speed for depth.
    const stripe = 150, par = this.camY * 0.5;
    for (let i = 0; i < WORLD_W / stripe; i += 2) {
      ctx.fillStyle = 'rgba(160, 20, 40, 0.28)';
      ctx.fillRect(this.sx(i * stripe), 0, stripe * s, canvas.height);
    }
    // Bunting garlands with little lights, every 700 units of parallax height.
    const gap = 700;
    const first = Math.floor(par / gap);
    for (let k = first; k < first + this.viewH / gap + 2; k++) {
      const y = canvas.height - (k * gap - par) * s;
      ctx.strokeStyle = 'rgba(244, 193, 74, 0.35)'; ctx.lineWidth = 3 * s;
      ctx.beginPath();
      for (let x = 0; x <= WORLD_W; x += 30) {
        const sag = Math.sin((x / WORLD_W) * Math.PI * 3) ** 2 * 60;
        const px = this.sx(x), py = y + sag * s;
        x === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.stroke();
      for (let x = 35; x < WORLD_W; x += 70) {
        const sag = Math.sin((x / WORLD_W) * Math.PI * 3) ** 2 * 60;
        const twinkle = 0.45 + 0.35 * Math.sin(now * 2 + x * 0.13 + k);
        ctx.fillStyle = `rgba(255, 214, 120, ${twinkle})`;
        ctx.beginPath(); ctx.arc(this.sx(x), y + (sag + 10) * s, 5 * s, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  private spotlight(sim: Sim) {
    const { ctx, canvas } = this;
    const fx = this.sx(sim.flyer.x), fy = this.sy(sim.flyer.y);
    const r = 260 * this.scale;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Beam from above the top edge down to the flyer.
    const top = this.sx(WORLD_W / 2 + (sim.flyer.x - WORLD_W / 2) * 0.4);
    const beam = ctx.createLinearGradient(0, 0, 0, fy);
    beam.addColorStop(0, 'rgba(255, 230, 170, 0.02)'); beam.addColorStop(1, 'rgba(255, 230, 170, 0.12)');
    ctx.fillStyle = beam;
    ctx.beginPath(); ctx.moveTo(top - 30 * this.scale, -10); ctx.lineTo(top + 30 * this.scale, -10);
    ctx.lineTo(fx + r * 0.8, fy); ctx.lineTo(fx - r * 0.8, fy); ctx.fill();
    const pool = ctx.createRadialGradient(fx, fy, 0, fx, fy, r);
    pool.addColorStop(0, 'rgba(255, 224, 160, 0.30)'); pool.addColorStop(1, 'rgba(255, 224, 160, 0)');
    ctx.fillStyle = pool; ctx.fillRect(fx - r, fy - r, r * 2, r * 2);
    ctx.restore();
    void canvas;
  }

  private floorAndNet(sim: Sim, now: number) {
    const { ctx } = this;
    const s = this.scale;
    // Sawdust ring floor.
    const floor = this.sy(0);
    if (floor < this.canvas.height + 10) {
      ctx.fillStyle = '#6b3b1c'; ctx.fillRect(this.sx(0), floor, WORLD_W * s, this.canvas.height - floor);
      ctx.fillStyle = RED; ctx.fillRect(this.sx(0), floor, WORLD_W * s, 18 * s);
      ctx.fillStyle = GOLD; ctx.fillRect(this.sx(0), floor + 18 * s, WORLD_W * s, 5 * s);
    }
    // The safety net under the last bar caught; it sags when hit.
    const y = netHeight(sim);
    const hit = sim.flyer.mode === 'net' ? Math.max(0, 1 - sim.flyer.t / 1.2) : 0;
    const sag = (x: number) => hit * 90 * Math.exp(-(((x - sim.flyer.x) / 160) ** 2)) * Math.cos(sim.flyer.t * 14);
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.55)'; ctx.lineWidth = 2 * s;
    for (let row = 0; row < 3; row++) {
      ctx.beginPath();
      for (let x = 40; x <= WORLD_W - 40; x += 20) {
        const px = this.sx(x), py = this.sy(y - row * 16 - sag(x) * (1 - row * 0.2));
        x === 40 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    for (let x = 40; x <= WORLD_W - 40; x += 40) {
      ctx.beginPath();
      ctx.moveTo(this.sx(x), this.sy(y - sag(x))); ctx.lineTo(this.sx(x + 10), this.sy(y - 32 - sag(x) * 0.6));
      ctx.stroke();
    }
    ctx.fillStyle = GOLD;
    for (const x of [30, WORLD_W - 30]) ctx.fillRect(this.sx(x) - 5 * s, this.sy(y + 20), 10 * s, 60 * s);
    void now;
  }

  private bar(sim: Sim, bar: Bar, now: number) {
    const { ctx } = this;
    const s = this.scale;
    const a = barAnchor(bar, sim.time), h = barHands(bar, sim.time);
    if (this.sy(a.y) < -200 * s || this.sy(h.y) > this.canvas.height + 200 * s) return;
    const flying = sim.flyer.mode === 'fly';
    const dist = Math.hypot(h.x - sim.flyer.x, h.y - sim.flyer.y);
    const near = flying && bar.index !== sim.flyer.bar && dist < bar.reach * 1.6;
    if (bar.kind === 'clown') this.clown(a.x, a.y, sim.time, bar);
    else {
      // Rigging hook.
      ctx.fillStyle = GOLD;
      ctx.beginPath(); ctx.arc(this.sx(a.x), this.sy(a.y), 8 * s, 0, Math.PI * 2); ctx.fill();
    }
    // Two ropes to a bar perpendicular to them.
    const px = Math.cos(bar.theta) * 42, py = Math.sin(bar.theta) * 42;
    if (bar.kind === 'golden') {
      // The prize: a haloed golden bar under the peak of the tent.
      const glow = ctx.createRadialGradient(this.sx(h.x), this.sy(h.y), 0, this.sx(h.x), this.sy(h.y), 220 * s);
      glow.addColorStop(0, `rgba(255, 214, 90, ${0.45 + 0.1 * Math.sin(now * 3)})`); glow.addColorStop(1, 'rgba(255, 214, 90, 0)');
      ctx.fillStyle = glow; ctx.fillRect(this.sx(h.x) - 220 * s, this.sy(h.y) - 220 * s, 440 * s, 440 * s);
      for (let i = 0; i < 6; i++) {
        const ang = now * 0.9 + (i * Math.PI) / 3;
        this.star(h.x + Math.cos(ang) * 120, h.y + Math.sin(ang) * 70, 12, now);
      }
    }
    ctx.strokeStyle = bar.kind === 'high' || bar.kind === 'golden' ? GOLD : 'rgba(255, 243, 214, 0.8)';
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(this.sx(a.x - px * 0.4), this.sy(a.y - py * 0.4)); ctx.lineTo(this.sx(h.x - px), this.sy(h.y - py));
    ctx.moveTo(this.sx(a.x + px * 0.4), this.sy(a.y + py * 0.4)); ctx.lineTo(this.sx(h.x + px), this.sy(h.y + py));
    ctx.stroke();
    if (near) {
      // Catch hint: a glow that brightens as the hands come into reach.
      const k = Math.max(0, 1 - (dist - bar.reach) / (bar.reach * 0.6));
      const inReach = dist <= bar.reach;
      ctx.fillStyle = inReach ? `rgba(255, 230, 120, ${0.35 + 0.15 * Math.sin(now * 20)})` : `rgba(255, 230, 120, ${0.12 * k})`;
      ctx.beginPath(); ctx.arc(this.sx(h.x), this.sy(h.y), bar.reach * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = bar.kind === 'sway' ? '#ff6b7d' : bar.kind === 'golden' ? '#ffe27a' : GOLD;
    ctx.lineWidth = (bar.kind === 'golden' ? 16 : 10) * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(this.sx(h.x - px), this.sy(h.y - py)); ctx.lineTo(this.sx(h.x + px), this.sy(h.y + py)); ctx.stroke();
    ctx.lineCap = 'butt';
    if (bar.kind === 'high') this.star(h.x, h.y - 34, 13, now);
  }

  private star(x: number, y: number, r: number, now: number) {
    const { ctx } = this;
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5 + now * 0.8;
      const rr = (i % 2 ? r * 0.45 : r) * this.scale;
      ctx.lineTo(this.sx(x) + Math.cos(ang) * rr, this.sy(y) + Math.sin(ang) * rr);
    }
    ctx.fill();
  }

  /** A clown riding a unicycle along a high wire, holding the trapeze ropes. */
  private clown(x: number, y: number, time: number, bar: Bar) {
    const { ctx } = this;
    const s = this.scale;
    const wireY = y + 40;
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.5)'; ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.moveTo(this.sx(bar.ax - bar.ride - 120), this.sy(wireY)); ctx.lineTo(this.sx(bar.ax + bar.ride + 120), this.sy(wireY)); ctx.stroke();
    const wheel = 26, spin = (x / wheel) % (Math.PI * 2);
    const cx = this.sx(x), wy = this.sy(wireY + wheel);
    ctx.strokeStyle = CREAM; ctx.lineWidth = 4 * s;
    ctx.beginPath(); ctx.arc(cx, wy, wheel * s, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(spin) * wheel * s, wy + Math.sin(spin) * wheel * s);
    ctx.lineTo(cx - Math.cos(spin) * wheel * s, wy - Math.sin(spin) * wheel * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, wy); ctx.lineTo(cx, this.sy(wireY + wheel + 45)); ctx.stroke();
    // Body, arms down to the ropes, head, hat.
    const body = this.sy(wireY + wheel + 80);
    ctx.fillStyle = '#2b7de9'; ctx.beginPath(); ctx.ellipse(cx, body, 24 * s, 34 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = GOLD; for (const d of [-14, 4, 22]) { ctx.beginPath(); ctx.arc(cx, body + d * s, 4 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#2b7de9'; ctx.lineWidth = 8 * s;
    ctx.beginPath(); ctx.moveTo(cx - 20 * s, body - 10 * s); ctx.lineTo(cx, this.sy(y));
    ctx.moveTo(cx + 20 * s, body - 10 * s); ctx.lineTo(cx, this.sy(y)); ctx.stroke();
    const head = body - 52 * s;
    ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(cx, head, 18 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(cx, head + 2 * s, 6 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath(); ctx.arc(cx - 16 * s, head - 8 * s, 9 * s, 0, Math.PI * 2); ctx.arc(cx + 16 * s, head - 8 * s, 9 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = RED; ctx.beginPath(); ctx.moveTo(cx - 12 * s, head - 14 * s); ctx.lineTo(cx + 12 * s, head - 14 * s); ctx.lineTo(cx, head - 44 * s); ctx.fill();
    void time;
  }

  private guide(sim: Sim, now: number, target: number | null) {
    const { ctx } = this;
    const pts = guidePath(sim);
    const fade = sim.flyer.mode === 'fly' ? Math.max(0, 1 - sim.flyer.t / 0.6) : 1;
    pts.forEach((p, i) => {
      if (i % 2) return;
      const alpha = (0.55 - (i / pts.length) * 0.4) * fade * (0.85 + 0.15 * Math.sin(now * 6 - i));
      ctx.fillStyle = target === null ? `rgba(255, 243, 214, ${alpha})` : `rgba(126, 255, 190, ${Math.min(1, alpha * 1.6)})`;
      ctx.beginPath(); ctx.arc(this.sx(p.x), this.sy(p.y), 6 * this.scale, 0, Math.PI * 2); ctx.fill();
    });
  }

  /** A steady, high-contrast bracket identifies the predicted higher bar. */
  private releaseTarget(sim: Sim, target: number) {
    const { ctx, scale: s } = this;
    const h = barHands(sim.bars[target]!, sim.time);
    const x = this.sx(h.x), y = this.sy(h.y);
    ctx.save();
    ctx.strokeStyle = '#7effbe'; ctx.lineWidth = 5 * s;
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(x + side * 54 * s, y - 24 * s);
      ctx.lineTo(x + side * 76 * s, y - 24 * s);
      ctx.lineTo(x + side * 76 * s, y + 24 * s);
      ctx.lineTo(x + side * 54 * s, y + 24 * s);
    }
    ctx.stroke();
    ctx.restore();
  }

  private flyer(sim: Sim, now: number) {
    const { ctx } = this;
    const s = this.scale;
    const f = sim.flyer;
    // Body direction (radians, 0 = hanging straight down) and the hand point it hangs from.
    let angle = 0;
    if (f.mode === 'swing' || f.mode === 'ready') angle = sim.bars[f.bar]!.theta;
    else if (f.mode === 'fly') angle = Math.atan2(-f.vx, f.vy) * 0.3 + Math.PI + f.t * Math.sign(f.vx || 1) * 2.5;
    else angle = Math.PI / 2 + Math.sin(f.t * 10) * 0.2 * Math.max(0, 1 - f.t);
    const hx = this.sx(f.x), hy = this.sy(f.y);
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(-angle);
    ctx.scale(s, s);
    // Squash and stretch along the body: the catch yanks the arms long, then the body bounces back;
    // letting go stretches it out, and fast flight stays a little long.
    const tc = this.now - this.caughtAt, tr = this.now - this.releasedAt;
    let stretch = tc < 0.6 ? 0.32 * Math.exp(-7 * tc) * Math.cos(22 * tc) : 0;
    if (tr < 0.4) stretch += 0.18 * Math.exp(-9 * tr);
    if (f.mode === 'fly') stretch += Math.min(0.1, Math.hypot(f.vx, f.vy) / 12000);
    ctx.scale(1 - stretch * 0.5, 1 + stretch);
    const pose = f.mode === 'fly' ? Math.min(1, f.t * 3) : 0; // tuck legs in flight
    // Arms up to the hands (at origin), torso, legs.
    ctx.strokeStyle = '#f5c9a8'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-10, 36); ctx.moveTo(6, 0); ctx.lineTo(10, 36); ctx.stroke();
    ctx.fillStyle = '#f5c9a8'; ctx.beginPath(); ctx.arc(0, 32, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a1406'; ctx.beginPath(); ctx.arc(0, 28, 13, Math.PI * 1.05, Math.PI * 1.95, true); ctx.fill();
    ctx.fillStyle = CREAM; ctx.beginPath(); ctx.ellipse(0, 70, 15, 26, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = RED; ctx.fillRect(-15, 62, 30, 9);
    ctx.fillStyle = GOLD; for (const y of [54, 82]) { ctx.beginPath(); ctx.arc(0, y, 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = CREAM; ctx.lineWidth = 11;
    const knee = 112 - pose * 18, foot = 140 - pose * 40;
    ctx.beginPath();
    ctx.moveTo(-6, 90); ctx.lineTo(-8 - pose * 14, knee); ctx.lineTo(-6 + pose * 8, foot);
    ctx.moveTo(6, 90); ctx.lineTo(8 + pose * 14, knee); ctx.lineTo(6 + pose * 8, foot);
    ctx.stroke();
    ctx.restore();
    ctx.lineCap = 'butt';
    void now;
  }

  popup(text: string, x: number, y: number, color: string, now: number, size = 44) {
    this.popups.push({ text, x, y, at: now, color, size });
  }

  private drawPopups(now: number) {
    const { ctx } = this;
    this.popups = this.popups.filter(p => now - p.at < 1.3);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of this.popups) {
      const t = now - p.at;
      const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.6 : 1.2 - Math.min(0.2, (t - 0.12) * 1.5);
      ctx.globalAlpha = Math.min(1, (1.3 - t) / 0.4);
      this.fit(p.text, p.size * this.scale * pop, WORLD_W * this.scale * 0.6);
      const x = Math.max(WORLD_W * 0.32, Math.min(WORLD_W * 0.68, p.x));
      this.outlined(p.text, this.sx(x), this.sy(p.y + 80 + t * 60), p.color);
    }
    ctx.globalAlpha = 1;
  }

  private outlined(text: string, x: number, y: number, color: string) {
    const { ctx } = this;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, parseFloat(ctx.font.split('px')[0]!.split(' ').pop()!) * 0.16);
    ctx.strokeStyle = '#1a0308';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /** Largest font size ≤ max at which the text fits `width` device pixels. */
  private fit(text: string, max: number, width: number) {
    const { ctx } = this;
    ctx.font = font(max);
    const w = ctx.measureText(text).width;
    const px = w > width ? (max * width) / w : max;
    ctx.font = font(px);
    return px;
  }

  private hud(flow: Flow, now: number, arcade: ArcadeUi | undefined, tutorialTarget: number | null) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const left = this.offsetX, width = WORLD_W * s, cx = left + width / 2;
    const sim = flow.sim;
    ctx.textBaseline = 'middle';
    if (flow.phase !== 'title') {
      // Top bar: score left, height right, nets under the score.
      const top = 70 * s;
      ctx.textAlign = 'left';
      ctx.font = font(28 * s); this.outlined('SCORE', left + 40 * s, top - 30 * s, GOLD);
      this.fit(String(flow.score), 72 * s, width * 0.5); this.outlined(String(flow.score), left + 40 * s, top + 30 * s, CREAM);
      ctx.textAlign = 'center';
      ctx.font = font(24 * s); this.outlined('HI SCORE', cx, top - 30 * s, GOLD);
      this.fit(String(arcade?.hiScore ?? flow.best), 42 * s, width * 0.22); this.outlined(String(arcade?.hiScore ?? flow.best), cx, top + 12 * s, CREAM);
      ctx.textAlign = 'right';
      ctx.font = font(28 * s); this.outlined('HEIGHT', left + width - 40 * s, top - 30 * s, GOLD);
      ctx.font = font(56 * s); this.outlined(`${(height(sim) / 100).toFixed(1)} M`, left + width - 40 * s, top + 26 * s, CREAM);
      for (let i = 0; i < 3; i++) this.netIcon(left + (60 + i * 64) * s, top + 100 * s, i < sim.nets);
      if (sim.combo >= 2 && flow.phase === 'play') {
        const since = now - this.caughtAt;
        ctx.font = font(40 * s * (since < 0.2 ? 1.25 - since : 1.05));
        this.outlined(`PERFECT ×${sim.combo}`, left + width - 40 * s, top + 100 * s, GOLD);
      }
    }
    ctx.textAlign = 'center';
    if (flow.phase === 'title') {
      const y = canvas.height * 0.3;
      this.fit('BIG TOP', 190 * s, width * 0.86); this.outlined('BIG TOP', cx, y, RED);
      this.fit('TRAPEZE', 190 * s, width * 0.86); this.outlined('TRAPEZE', cx, y + 190 * s, GOLD);
      const prompt = flow.credits.canStart ? 'PRESS SPACE' : 'INSERT CREDIT';
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(now * 4);
      this.fit(prompt, 64 * s, width * 0.8); this.outlined(prompt, cx, canvas.height * 0.82, CREAM);
      ctx.globalAlpha = 1;
      this.footer(flow, arcade?.attract === 'demo' ? 'DEMO · PRESS TO PLAY' : 'HOLD TO SWING · LET GO TO FLY · PRESS TO CATCH');
    } else if (flow.phase === 'play') {
      const f = sim.flyer;
      const hint = f.mode === 'ready' ? 'HOLD SPACE TO SWING'
        : f.mode === 'swing' && sim.catches < 3 ? (tutorialTarget !== null ? 'RELEASE NOW!' : 'KEEP SWINGING')
        : f.mode === 'fly' && sim.catches < 3 ? 'PRESS AND HOLD TO CATCH' : '';
      if (hint) {
        this.fit(hint, 54 * s, width * 0.84);
        this.outlined(hint, cx, canvas.height - 110 * s, tutorialTarget === null ? CREAM : '#7effbe');
      }
      if (f.mode === 'net') {
        const text = sim.nets > 0 ? 'MISS!' : 'LAST NET!';
        this.fit(text, 130 * s, width * 0.8); this.outlined(text, cx, canvas.height * 0.4, RED);
      }
      this.footer(flow, arcade?.attract === 'demo' ? 'DEMO · PRESS TO PLAY' : '');
    } else {
      ctx.fillStyle = 'rgba(18, 3, 10, 0.55)'; ctx.fillRect(left, 0, width, canvas.height);
      const y = canvas.height * 0.36;
      const title = sim.cleared ? 'TENT CLEARED' : 'GAME OVER';
      this.fit(title, 150 * s, width * 0.88); this.outlined(title, cx, y, sim.cleared ? GOLD : RED);
      ctx.font = font(40 * s); this.outlined('SCORE', cx, y + 140 * s, GOLD);
      this.fit(String(flow.score), 120 * s, width * 0.8); this.outlined(String(flow.score), cx, y + 230 * s, CREAM);
      ctx.font = font(36 * s); this.outlined(`BEST ${flow.best}`, cx, y + 330 * s, GOLD);
      const prompt = flow.credits.canStart ? 'PRESS SPACE TO PLAY AGAIN' : 'INSERT CREDIT';
      this.fit(prompt, 56 * s, width * 0.86); this.outlined(prompt, cx, canvas.height * 0.82, CREAM);
      this.footer(flow, '');
    }
  }

  /** Cabinet overlay used for the non-playing parts of the attract loop. */
  private attractPage(page: NonNullable<ArcadeUi['attract']>, arcade: ArcadeUi) {
    const { ctx, canvas } = this;
    const s = this.scale, left = this.offsetX, width = WORLD_W * s, cx = left + width / 2;
    ctx.fillStyle = 'rgba(18, 3, 10, 0.68)'; ctx.fillRect(left, 0, width, canvas.height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (page === 'title') {
      this.fit('BIG TOP', 180 * s, width * 0.84); this.outlined('BIG TOP', cx, canvas.height * 0.31, RED);
      this.fit('TRAPEZE', 180 * s, width * 0.84); this.outlined('TRAPEZE', cx, canvas.height * 0.42, GOLD);
      this.fit('PRESS TO PLAY', 58 * s, width * 0.78); this.outlined('PRESS TO PLAY', cx, canvas.height * 0.72, CREAM);
    } else if (page === 'scores') {
      this.scoreTable(arcade.scores, null, 'HIGH SCORES');
    } else {
      this.fit('HOW TO PLAY', 104 * s, width * 0.84); this.outlined('HOW TO PLAY', cx, canvas.height * 0.26, GOLD);
      const lines = ['HOLD TO SWING', 'RELEASE TO FLY', 'PRESS TO CATCH'];
      lines.forEach((line, index) => {
        this.fit(line, 64 * s, width * 0.82);
        this.outlined(line, cx, canvas.height * (0.42 + index * 0.12), index === 2 ? GOLD : CREAM);
      });
      this.fit('PRESS TO PLAY', 52 * s, width * 0.72); this.outlined('PRESS TO PLAY', cx, canvas.height * 0.83, CREAM);
    }
  }

  private initialsEntry(entry: NonNullable<ArcadeUi['initials']>) {
    const { ctx, canvas } = this;
    const s = this.scale, left = this.offsetX, width = WORLD_W * s, cx = left + width / 2;
    ctx.fillStyle = 'rgba(18, 3, 10, 0.82)'; ctx.fillRect(left, 0, width, canvas.height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    this.fit('ENTER INITIALS', 94 * s, width * 0.86); this.outlined('ENTER INITIALS', cx, canvas.height * 0.28, GOLD);
    this.fit(String(entry.score), 74 * s, width * 0.7); this.outlined(String(entry.score), cx, canvas.height * 0.39, CREAM);
    const y = canvas.height * 0.54, gap = width * 0.22;
    [...entry.text].forEach((letter, index) => {
      const x = cx + (index - 1) * gap;
      const active = index === entry.index;
      ctx.fillStyle = active ? 'rgba(244, 193, 74, 0.22)' : 'rgba(255, 243, 214, 0.08)';
      ctx.fillRect(x - gap * 0.34, y - 78 * s, gap * 0.68, 156 * s);
      this.fit(letter, 126 * s, gap * 0.5); this.outlined(letter, x, y, active ? GOLD : CREAM);
    });
    const progressWidth = width * 0.62, progressY = canvas.height * 0.67;
    ctx.fillStyle = 'rgba(255, 243, 214, 0.18)'; ctx.fillRect(cx - progressWidth / 2, progressY, progressWidth, 18 * s);
    ctx.fillStyle = GOLD; ctx.fillRect(cx - progressWidth / 2, progressY, progressWidth * entry.progress, 18 * s);
    this.fit('TAP TO CHANGE · HOLD TO LOCK', 42 * s, width * 0.82);
    this.outlined('TAP TO CHANGE · HOLD TO LOCK', cx, canvas.height * 0.76, CREAM);
  }

  private scoreTable(scores: ArcadeUi['scores'], highlight: ArcadeUi['tableHighlight'], title: string) {
    const { ctx, canvas } = this;
    const s = this.scale, left = this.offsetX, width = WORLD_W * s, cx = left + width / 2;
    ctx.fillStyle = 'rgba(18, 3, 10, 0.82)'; ctx.fillRect(left, 0, width, canvas.height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    this.fit(title, 92 * s, width * 0.84); this.outlined(title, cx, canvas.height * 0.2, GOLD);
    if (scores.length === 0) {
      this.fit('NO SCORES YET', 58 * s, width * 0.74); this.outlined('NO SCORES YET', cx, canvas.height * 0.48, CREAM);
      return;
    }
    const top = canvas.height * 0.31, line = Math.min(88 * s, canvas.height * 0.055);
    scores.forEach((entry, index) => {
      const y = top + index * line;
      const isNew = highlight?.initials === entry.initials && highlight.score === entry.score;
      ctx.fillStyle = isNew ? 'rgba(244, 193, 74, 0.25)' : 'rgba(255, 243, 214, 0.06)';
      ctx.fillRect(left + width * 0.12, y - line * 0.4, width * 0.76, line * 0.8);
      ctx.textAlign = 'left'; this.fit(`${index + 1}.`, 34 * s, width * 0.1); this.outlined(`${index + 1}.`, left + width * 0.16, y, GOLD);
      this.fit(entry.initials, 52 * s, width * 0.22); this.outlined(entry.initials, left + width * 0.3, y, isNew ? GOLD : CREAM);
      ctx.textAlign = 'right'; this.fit(String(entry.score), 52 * s, width * 0.36); this.outlined(String(entry.score), left + width * 0.83, y, isNew ? GOLD : CREAM);
    });
  }

  private footer(flow: Flow, text: string) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const left = this.offsetX, width = WORLD_W * s;
    ctx.textAlign = 'center';
    const credit = flow.credits.enabled ? `CREDITS ${flow.credits.balance}` : 'FREE PLAY';
    const line = text ? `${text}   ${credit}` : credit;
    this.fit(line, 26 * s, width * 0.9);
    ctx.globalAlpha = 0.75; this.outlined(line, left + width / 2, canvas.height - 36 * s, GOLD); ctx.globalAlpha = 1;
  }

  private netIcon(x: number, y: number, full: boolean) {
    const { ctx } = this;
    const s = this.scale;
    ctx.strokeStyle = full ? CREAM : 'rgba(255, 243, 214, 0.2)'; ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(x - 24 * s, y - 10 * s); ctx.quadraticCurveTo(x, y + 22 * s, x + 24 * s, y - 10 * s);
    for (const d of [-12, 0, 12]) { ctx.moveTo(x + d * s, y - 10 * s); ctx.lineTo(x + d * 0.8 * s, y + 8 * s); }
    ctx.stroke();
    void DEEP;
  }
}
