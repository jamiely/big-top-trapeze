import { app } from 'electron';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Real protocol, real WebGL, real Space events; no simulated input in the renderer. */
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
  return async () => {
    await networkReady;
    await win.loadURL('bigtop://app/index.html?test&seed=42');
    win.show();
    await waitFor(() => evaluate('Boolean(window.bigtop?.stage.renderer.info.render.calls)'), 'WebGL draw calls');
    const renderer = await evaluate(`(() => {
      const canvas = document.querySelector('#viewport canvas');
      return { webgl: Boolean(canvas.getContext('webgl2')), width: canvas.width, height: canvas.height };
    })()`);
    assert.equal(renderer.webgl, true);
    assert.ok(renderer.width > 0 && renderer.height > 0);
    assert.ok(completedResources.length > 0);
    assert.ok(completedResources.every(url => url.startsWith('bigtop://app/') || url.startsWith('data:') || url.startsWith('blob:')), `Nonlocal assets: ${completedResources}`);
    const state = () => evaluate(`(() => {
      const g = window.bigtop;
      return { phase: g.core.rules.phase, balls: g.core.rules.balls, active: g.core.physics.balls.length,
        shot: g.core.rules.shotNumber, score: g.core.rules.shotScore, unlocked: g.sound.unlocked };
    })()`);
    await space();
    await waitFor(async () => (await state()).phase === 'aim', 'Space starts free play');
    const stock = (await state()).balls;
    await space();
    await waitFor(async () => (await state()).shot === 1 && (await state()).active > 0, 'real Space fires a physical ball');
    // One press launches one ball and costs one stock ball in either mode.
    assert.equal((await state()).balls, stock - 1);
    assert.equal((await state()).unlocked, true);
    await waitFor(async () => (await state()).score > 0, 'ball hits a peg');
    const landscape = await screenshot('electron-smoke.png');
    win.setContentSize(630, 1008);
    await waitFor(() => evaluate("document.querySelector('#app').dataset.layout === 'portrait'"), 'portrait layout');
    await pause(200);
    const layout = await evaluate(`(() => {
      const field = document.querySelector('#viewport').getBoundingClientRect();
      const top = document.querySelector('.hud-top').getBoundingClientRect();
      const bottom = document.querySelector('.hud-bottom').getBoundingClientRect();
      return { fieldTop: field.top, fieldBottom: field.bottom, topBottom: top.bottom, bottomTop: bottom.top };
    })()`);
    assert.ok(layout.fieldTop >= layout.topBottom - 1 && layout.fieldBottom <= layout.bottomTop + 1, 'portrait HUD must not overlap the field');
    const portrait = await screenshot('electron-smoke-portrait.png');
    await waitFor(async () => (await state()).phase === 'aim', 'shot resolves and returns to aim');
    assert.deepEqual(failures, []);
    console.log(`[electron-smoke] passed: WebGL draws, local assets, real Space start/fire, peg hit, audio unlock, shot resolution, tall portrait layout; screenshots=${landscape}, ${portrait}`);
    app.quit();
  };
}
