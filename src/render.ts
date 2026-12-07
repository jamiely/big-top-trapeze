import type { Flow } from './flow';
import {
  barAnchor, barHands, guidePath, height, netHeight, REACH, showGuide, WORLD_W, type Bar, type Sim,
} from './sim';

const RED = '#c81d32', DEEP = '#3a0612', GOLD = '#f4c14a', CREAM = '#fff3d6';
const FONT = '900 {px}px "Arial Black", "Helvetica Neue", system-ui, sans-serif';
const font = (px: number) => FONT.replace('{px}', String(Math.round(px)));

export interface Popup { text: string; x: number; y: number; at: number; color: string }

/** Canvas 2D view. World y grows upward; the camera scrolls up the tent with the flyer. */
export class View {
  private ctx: CanvasRenderingContext2D;
  scale = 1;
  viewH = 1680; // world units visible vertically
  private offsetX = 0;
  camY = 0; // world y at the bottom of the screen
  popups: Popup[] = [];
  private shownSim: Sim | null = null;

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
  private sy = (y: number) => this.canvas.height - (y - this.camY) * this.scale;

  /** Bottom of the view for the current state: flyer about 40% up, never below the ring floor. */
  private cameraTarget(sim: Sim) {
    const net = sim.flyer.mode === 'net' ? netHeight(sim) - 150 : Infinity;
    return Math.max(0, Math.min(sim.flyer.y - this.viewH * 0.4, net));
  }

  draw(flow: Flow, now: number, dt: number) {
    const { ctx, canvas } = this;
    const sim = flow.sim;
    if (sim !== this.shownSim) { this.shownSim = sim; this.camY = this.cameraTarget(sim); this.popups = []; }
    this.camY += (this.cameraTarget(sim) - this.camY) * Math.min(1, dt * 4);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#12030a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.beginPath(); ctx.rect(this.offsetX, 0, WORLD_W * this.scale, canvas.height); ctx.clip();
    this.tent(now);
    this.spotlight(sim);
    this.floorAndNet(sim, now);
    for (const bar of sim.bars) this.bar(sim, bar, now);
    if (showGuide(sim) && flow.phase === 'play') this.guide(sim, now);
    this.flyer(sim, now);
    this.drawPopups(now);
    ctx.restore();
    this.hud(flow, now);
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
    const near = flying && bar.index !== sim.flyer.bar && dist < REACH * 1.6;
    if (bar.kind === 'clown') this.clown(a.x, a.y, sim.time, bar);
    else {
      // Rigging hook.
      ctx.fillStyle = GOLD;
      ctx.beginPath(); ctx.arc(this.sx(a.x), this.sy(a.y), 8 * s, 0, Math.PI * 2); ctx.fill();
    }
    // Two ropes to a bar perpendicular to them.
    const px = Math.cos(bar.theta) * 42, py = Math.sin(bar.theta) * 42;
    ctx.strokeStyle = bar.kind === 'high' ? GOLD : 'rgba(255, 243, 214, 0.8)';
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(this.sx(a.x - px * 0.4), this.sy(a.y - py * 0.4)); ctx.lineTo(this.sx(h.x - px), this.sy(h.y - py));
    ctx.moveTo(this.sx(a.x + px * 0.4), this.sy(a.y + py * 0.4)); ctx.lineTo(this.sx(h.x + px), this.sy(h.y + py));
    ctx.stroke();
    if (near) {
      // Catch hint: a glow that brightens as the hands come into reach.
      const k = Math.max(0, 1 - (dist - REACH) / (REACH * 0.6));
      const inReach = dist <= REACH;
      ctx.fillStyle = inReach ? `rgba(255, 230, 120, ${0.35 + 0.15 * Math.sin(now * 20)})` : `rgba(255, 230, 120, ${0.12 * k})`;
      ctx.beginPath(); ctx.arc(this.sx(h.x), this.sy(h.y), REACH * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = bar.kind === 'sway' ? '#ff6b7d' : GOLD;
    ctx.lineWidth = 10 * s; ctx.lineCap = 'round';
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

  private guide(sim: Sim, now: number) {
    const { ctx } = this;
    const pts = guidePath(sim);
    const fade = sim.flyer.mode === 'fly' ? Math.max(0, 1 - sim.flyer.t / 0.6) : 1;
    pts.forEach((p, i) => {
      if (i % 2) return;
      const alpha = (0.55 - (i / pts.length) * 0.4) * fade * (0.85 + 0.15 * Math.sin(now * 6 - i));
      ctx.fillStyle = `rgba(255, 243, 214, ${alpha})`;
      ctx.beginPath(); ctx.arc(this.sx(p.x), this.sy(p.y), 6 * this.scale, 0, Math.PI * 2); ctx.fill();
    });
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

  popup(text: string, x: number, y: number, color: string, now: number) {
    this.popups.push({ text, x, y, at: now, color });
  }

  private drawPopups(now: number) {
    const { ctx } = this;
    this.popups = this.popups.filter(p => now - p.at < 1.3);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of this.popups) {
      const t = now - p.at;
      const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.6 : 1.2 - Math.min(0.2, (t - 0.12) * 1.5);
      ctx.globalAlpha = Math.min(1, (1.3 - t) / 0.4);
      ctx.font = font(44 * this.scale * pop);
      const x = Math.max(200, Math.min(WORLD_W - 200, p.x));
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

  private hud(flow: Flow, now: number) {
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
      ctx.textAlign = 'right';
      ctx.font = font(28 * s); this.outlined('HEIGHT', left + width - 40 * s, top - 30 * s, GOLD);
      ctx.font = font(56 * s); this.outlined(`${(height(sim) / 100).toFixed(1)} M`, left + width - 40 * s, top + 26 * s, CREAM);
      for (let i = 0; i < 3; i++) this.netIcon(left + (60 + i * 64) * s, top + 100 * s, i < sim.nets);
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
      this.footer(flow, 'HOLD TO SWING · LET GO TO FLY · PRESS TO CATCH');
    } else if (flow.phase === 'play') {
      const f = sim.flyer;
      const hint = f.mode === 'ready' ? 'HOLD SPACE TO SWING'
        : f.mode === 'swing' && sim.catches < 3 ? 'LET GO TO FLY'
        : f.mode === 'fly' && sim.catches < 3 ? 'PRESS TO CATCH' : '';
      if (hint) { this.fit(hint, 54 * s, width * 0.84); this.outlined(hint, cx, canvas.height - 110 * s, CREAM); }
      if (f.mode === 'net') {
        const text = sim.nets > 0 ? 'MISS!' : 'LAST NET!';
        this.fit(text, 130 * s, width * 0.8); this.outlined(text, cx, canvas.height * 0.4, RED);
      }
      this.footer(flow, '');
    } else {
      ctx.fillStyle = 'rgba(18, 3, 10, 0.55)'; ctx.fillRect(left, 0, width, canvas.height);
      const y = canvas.height * 0.36;
      this.fit('GAME OVER', 150 * s, width * 0.88); this.outlined('GAME OVER', cx, y, RED);
      ctx.font = font(40 * s); this.outlined('SCORE', cx, y + 140 * s, GOLD);
      this.fit(String(flow.score), 120 * s, width * 0.8); this.outlined(String(flow.score), cx, y + 230 * s, CREAM);
      ctx.font = font(36 * s); this.outlined(`BEST ${flow.best}`, cx, y + 330 * s, GOLD);
      const prompt = flow.credits.canStart ? 'PRESS SPACE TO PLAY AGAIN' : 'INSERT CREDIT';
      this.fit(prompt, 56 * s, width * 0.86); this.outlined(prompt, cx, canvas.height * 0.82, CREAM);
      this.footer(flow, '');
    }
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
