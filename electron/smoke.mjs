import { app } from 'electron';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Real protocol, real canvas, real Space events; no simulated input in the renderer. */
export function prepareSmoke(win, projectRoot) {
  const failures = [], completedResources = [];
  win.webContents.debugger.attach('1.3');
  const networkReady = win.webContents.debugger.sendCommand('Network.enable');
  const responses = new Map();
  win.webContents.debugger.on('message', (_event, method, params) => {
    if (method === 'Network.responseReceived') responses.set(params.requestId, params.response);
    else if (method === 'Network.loadingFinished') {
      const response = responses.get(params.requestId);
      if (response) completedResources.push(response.url);
    }
  });
  win.webContents.on('console-message', details => { if (details.level === 'error') failures.push(details.message); });
  win.webContents.on('did-fail-load', (_event, code, description) => failures.push(`Page load failed: ${code} ${description}`));
  win.webContents.session.webRequest.onErrorOccurred(details => failures.push(`Resource failed: ${details.url}: ${details.error}`));
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const screenshot = async name => {
    const file = path.join(projectRoot, 'dist_electron', name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, (await win.webContents.capturePage()).toPNG());
    return file;
  };
  async function waitFor(check, description, timeout = 30_000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) { if (await check()) return; await pause(50); }
    const file = await screenshot('electron-smoke-failure.png');
    throw new Error(`Timed out waiting for ${description}; failures=${JSON.stringify(failures)}; screenshot=${file}`);
  }
  const space = async () => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
    await pause(40);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
  };
  const hold = async (ms) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
    await pause(ms);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
  };
  return async () => {
    await networkReady;
    await win.loadURL('bigtop://app/index.html?test&seed=42');
    win.show();
    await waitFor(() => evaluate('Boolean(window.bigtop?.flow)'), 'game handle');
    const canvas = await evaluate(`(() => {
      const c = document.querySelector('#game');
      const px = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
      return { width: c.width, height: c.height, painted: px[3] > 0 };
    })()`);
    assert.ok(canvas.width > 0 && canvas.height > 0 && canvas.painted, 'canvas draws');
    assert.ok(completedResources.length > 0);
    assert.ok(completedResources.every(url => url.startsWith('bigtop://app/') || url.startsWith('data:') || url.startsWith('blob:')), `Nonlocal assets: ${completedResources}`);
    const state = () => evaluate(`(() => {
      const { flow, sound } = window.bigtop;
      return { phase: flow.phase, mode: flow.sim.flyer.mode, t: flow.sim.flyer.t, catches: flow.sim.catches,
        nets: flow.sim.nets, score: flow.score, unlocked: sound.unlocked };
    })()`);
    await space();
    await waitFor(async () => (await state()).phase === 'play', 'Space starts play');
    // Hold to swing, let go to fly, hold again to catch: the seed-42 jump the capture script also uses.
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
    await waitFor(async () => (await state()).mode === 'swing', 'holding Space swings');
    await waitFor(async () => (await state()).t >= 0.86, 'swing builds', 10_000);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
    await waitFor(async () => (await state()).mode === 'fly', 'letting go flies');
    await hold(1500);
    const after = await state();
    assert.ok(after.catches === 1 || after.nets === 2, `jump resolves into a catch or a net: ${JSON.stringify(after)}`);
    assert.equal(after.unlocked, true);
    const shot = await screenshot('electron-smoke.png');
    assert.deepEqual(failures, []);
    console.log(`[electron-smoke] passed: canvas draws, local assets, real Space start/swing/release/catch (catches=${after.catches}, nets=${after.nets}), audio unlock; screenshot=${shot}`);
    app.quit();
  };
}
