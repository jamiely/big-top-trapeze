import { Credits, Flow } from './flow';
import { View } from './render';
import { Sound } from './sound';
import { TOP_BAR, WORLD_W } from './sim';

const params = new URLSearchParams(location.search);
const requestedSeed = Number(params.get('seed'));
const fixedSeed = params.has('seed') && Number.isFinite(requestedSeed);
const seed = fixedSeed ? requestedSeed >>> 0 : Date.now() >>> 0;

document.body.style.cssText = 'margin:0;background:#12030a;overflow:hidden;touch-action:none;user-select:none';
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
canvas.style.display = 'block';

const credits = new Credits(params.get('credits') === '1', Number(localStorage.getItem('bigtop-credits')));
// A fixed seed replays the same tent on every restart (captures, tests); otherwise each run is new.
// ?test&top=N puts the golden trapeze N bars up, so captures and tests can reach the finale quickly.
const top = params.has('test') && Number(params.get('top')) >= 1 ? Number(params.get('top')) : TOP_BAR;
const flow = new Flow(seed, credits, !fixedSeed, top);
const view = new View(canvas);
const sound = new Sound();
addEventListener('resize', () => view.resize());

const now = () => performance.now() / 1000;
const GOLD_TEXT = '#f4c14a';
const handle = (events: ReturnType<Flow['tick']>) => {
  const t = now();
  for (const e of events) {
    view.event(e, flow.sim, t);
    if (e.type === 'release') sound.whoosh(e.speed);
    else if (e.type === 'pump') sound.pump();
    else if (e.type === 'catch') {
      sound.catch(e.edge, e.perfect, e.combo);
      if (e.edge) view.popup(`CLOSE ONE! +${e.style}`, e.x, e.y, GOLD_TEXT, t, 50);
      else if (e.perfect && e.combo > 1) view.popup(`PERFECT ×${e.combo} +${e.style}`, e.x, e.y, GOLD_TEXT, t, 44 + Math.min(e.combo, 6) * 3);
      else view.popup(e.perfect ? 'PERFECT!' : 'CATCH!', e.x, e.y, '#fff3d6', t);
    } else if (e.type === 'net') sound.net(e.near, e.netsLeft === 0);
    else if (e.type === 'top') sound.finale();
    else if (e.type === 'over') sound.over();
  }
};
const press = (repeat: boolean) => {
  sound.unlock();
  const run = flow.run, phase = flow.phase;
  handle(flow.down(repeat));
  if (flow.run !== run || (phase === 'finale' && flow.phase !== 'finale')) sound.stopFinale();
};
const release = () => handle(flow.up());

addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); press(e.repeat); }
  else if (e.code === 'KeyC') {
    if (credits.down(e.repeat)) { localStorage.setItem('bigtop-credits', String(credits.balance)); sound.unlock(); sound.credit(); }
  } else if (e.code === 'KeyM' && !e.repeat) sound.muted = !sound.muted;
  else if (e.code === 'F11') {
    e.preventDefault();
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  }
});
addEventListener('keyup', e => {
  if (e.code === 'Space') release();
  else if (e.code === 'KeyC') credits.up();
});
canvas.addEventListener('pointerdown', () => press(false));
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('blur', () => { release(); credits.up(); });

let last = 0;
const frame = (ms: number) => {
  const t = ms / 1000;
  const dt = last ? Math.min(0.1, t - last) : 0;
  last = t;
  handle(flow.tick(dt));
  view.draw(flow, now(), dt);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

declare global { interface Window { bigtop?: { flow: Flow; view: View; sound: Sound; worldWidth: number } } }
if (params.has('test')) window.bigtop = { flow, view, sound, worldWidth: WORLD_W };
