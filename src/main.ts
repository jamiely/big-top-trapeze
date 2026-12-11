import { AttractCycle, DemoPlayer, InitialsEntry, completedRun, hiScore, highScores, persistHighScore, type AttractPage, type HighScore } from './arcade';
import { Credits, Flow } from './flow';
import { View, type ArcadeUi } from './render';
import { Sound } from './sound';
import { TOP_BAR, WORLD_W } from './sim';
import { testHooksEnabled } from './test-hooks';

const params = new URLSearchParams(location.search);
const test = testHooksEnabled(import.meta.env.DEV, window.bigtopElectronSmoke === true, location.search);
const requestedSeed = test ? Number(params.get('seed')) : NaN;
const fixedSeed = test && params.has('seed') && Number.isFinite(requestedSeed);
const seed = fixedSeed ? requestedSeed >>> 0 : Date.now() >>> 0;

const readScores = (): HighScore[] => {
  try { return highScores(JSON.parse(localStorage.getItem('bigtop-scores') || '[]')); }
  catch { return []; }
};

document.body.style.cssText = 'margin:0;background:#12030a;overflow:hidden;touch-action:none;user-select:none';
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
canvas.style.display = 'block';

const credits = new Credits(params.get('credits') === '1', Number(localStorage.getItem('bigtop-credits')));
// Development-only hooks keep captures reproducible and can start at a late bar.
const top = test && Number(params.get('top')) >= 1 ? Number(params.get('top')) : TOP_BAR;
const startBar = test && Number(params.get('bar')) >= 1 ? Number(params.get('bar')) : 0;
const flow = new Flow(seed, credits, !fixedSeed, top, false, startBar);
const view = new View(canvas);
const sound = new Sound();
const attract = new AttractCycle(performance.now() / 1000);
let demo: DemoPlayer | null = null;
let scores = readScores();
let initials: InitialsEntry | null = null;
let finalScore = 0;
let tableHighlight: HighScore | null = null;
let finishedRun = -1;

addEventListener('resize', () => view.resize());

const now = () => performance.now() / 1000;
const GOLD_TEXT = '#f4c14a';
const handle = (events: ReturnType<Flow['tick']>, active = flow, withSound = true) => {
  const t = now();
  for (const event of events) {
    if (event.type === 'finale-end') { if (withSound) sound.stopFinale(); continue; }
    view.event(event, active.sim, t);
    if (!withSound) continue;
    if (event.type === 'release') sound.whoosh(event.speed);
    else if (event.type === 'pump') sound.pump();
    else if (event.type === 'catch') {
      sound.catch(event.edge, event.perfect, event.combo);
      if (event.edge) view.popup(`CLOSE ONE! +${event.style}`, event.x, event.y, GOLD_TEXT, t, 50);
      else if (event.perfect && event.combo > 1) view.popup(`PERFECT ×${event.combo} +${event.style}`, event.x, event.y, GOLD_TEXT, t, 44 + Math.min(event.combo, 6) * 3);
      else view.popup(event.perfect ? 'PERFECT!' : 'CATCH!', event.x, event.y, '#fff3d6', t);
    } else if (event.type === 'net') sound.net(event.near, event.netsLeft === 0);
    else if (event.type === 'top') sound.finale();
    else if (event.type === 'over') sound.over();
  }
};

const completeRun = (active: Flow, at: number) => {
  const result = completedRun(active, scores);
  if (active.demo || active.phase !== 'over' || finishedRun === active.run) return;
  finishedRun = active.run;
  finalScore = result.score;
  if (result.offerInitials) initials = new InitialsEntry(at);
};

const finishInitials = (at: number) => {
  if (!initials?.done) return;
  const entry = { initials: initials.text, score: finalScore };
  scores = persistHighScore(localStorage, scores, entry, flow);
  tableHighlight = entry;
  initials = null;
  attract.input(at);
};

const leaveAttract = (at: number) => {
  attract.input(at);
  demo = null;
};

const press = (repeat: boolean) => {
  sound.unlock();
  const at = now();
  if (initials) { initials.down(at, repeat); return; }
  if (attract.page !== null) { if (!repeat) leaveAttract(at); return; }
  if (tableHighlight) tableHighlight = null;
  const run = flow.run;
  handle(flow.down(repeat));
  if (flow.run !== run) sound.stopFinale();
};
const release = () => {
  if (initials) initials.up(now());
  else handle(flow.up());
};

addEventListener('keydown', event => {
  if (event.code === 'Space') { event.preventDefault(); press(event.repeat); }
  else if (event.code === 'KeyC') {
    const at = now();
    if (attract.page !== null) { if (!event.repeat) leaveAttract(at); return; }
    if (!initials && credits.down(event.repeat)) { localStorage.setItem('bigtop-credits', String(credits.balance)); sound.unlock(); sound.credit(); }
  } else if (event.code === 'KeyM' && !event.repeat) sound.muted = !sound.muted;
  else if (event.code === 'F11') {
    event.preventDefault();
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  }
});
addEventListener('keyup', event => {
  if (event.code === 'Space') release();
  else if (event.code === 'KeyC') credits.up();
});
canvas.addEventListener('pointerdown', () => press(false));
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('blur', () => { release(); credits.up(); });

const syncAttract = () => {
  if (attract.page === 'demo') {
    if (!demo) demo = new DemoPlayer(seed ^ 0x51a7c7);
  } else demo = null;
};

let last = 0;
const frame = (ms: number) => {
  const t = ms / 1000;
  const dt = last ? Math.min(0.1, t - last) : 0;
  last = t;
  if (initials) { initials.tick(t); finishInitials(t); }
  attract.tick(t, !initials && !tableHighlight && (flow.phase === 'title' || flow.phase === 'over'));
  syncAttract();
  if (demo) {
    handle(demo.tick(dt), demo.flow, false);
    completeRun(demo.flow, t);
  } else {
    handle(flow.tick(dt));
    completeRun(flow, t);
  }
  const active = demo?.flow ?? flow;
  const ui: ArcadeUi = {
    hiScore: hiScore(scores, active.score),
    scores,
    initials: initials ? { text: initials.text, index: initials.index, progress: initials.progress(t), score: finalScore } : null,
    tableHighlight,
    attract: attract.page,
  };
  view.draw(active, t, dt, ui);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

declare global {
  interface Window {
    bigtopElectronSmoke?: boolean;
    bigtop?: {
      flow: Flow; view: View; sound: Sound; worldWidth: number;
      arcade: { attract: AttractCycle; forceAttract: (page: AttractPage) => void; beginInitials: (score: number) => void; initials: () => boolean; scores: () => HighScore[] };
    };
  }
}
if (test) {
  window.bigtop = {
    flow, view, sound, worldWidth: WORLD_W,
    arcade: {
      attract,
      forceAttract: page => { attract.show(page, now()); syncAttract(); },
      beginInitials: score => { finalScore = score; initials = new InitialsEntry(now()); tableHighlight = null; attract.input(now()); },
      initials: () => initials !== null,
      scores: () => scores,
    },
  };
}
