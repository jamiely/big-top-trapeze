import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import afterPack from './after-pack-notices.mjs';

const root = new URL('../', import.meta.url);
test('real web build preserves every canonical notice; desktop uses same source', async () => {
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  for (const name of await readdir(new URL('third-party-notices/', root))) {
    assert.deepEqual(await readFile(new URL(`dist/third-party-notices/${name}`, root)), await readFile(new URL(`third-party-notices/${name}`, root)));
  }
  const { build } = JSON.parse(await readFile(new URL('package.json', root)));
  assert.deepEqual(build.extraResources, [{ from: 'third-party-notices', to: 'third-party-notices' }]);
  assert.equal(build.afterPack, 'scripts/after-pack-notices.mjs');
});

for (const platform of ['win32', 'linux', 'darwin']) {
  test(`${platform}: copies target runtime bytes and fails closed for either missing notice`, async () => {
    const appOutDir = await mkdtemp(path.join(tmpdir(), 'notice-hook-'));
    try {
      const resources = platform === 'darwin' ? path.join(appOutDir, 'Game.app', 'Contents', 'Resources') : path.join(appOutDir, 'resources');
      const runtime = platform === 'darwin' ? resources : appOutDir;
      await mkdir(resources, { recursive: true });
      const context = { appOutDir, electronPlatformName: platform, packager: { appInfo: { productFilename: 'Game' } } };
      const names = ['LICENSE.electron.txt', 'LICENSES.chromium.html'];
      for (const name of names) await writeFile(path.join(runtime, name), `exact target ${platform} ${name}`);
      await afterPack(context);
      for (const name of names) {
        assert.deepEqual(await readFile(path.join(resources, 'third-party-notices', name)), await readFile(path.join(runtime, name)));
        await rm(path.join(runtime, name));
        await assert.rejects(afterPack(context));
        await writeFile(path.join(runtime, name), '');
        await assert.rejects(afterPack(context), /empty target runtime/);
        await writeFile(path.join(runtime, name), `exact target ${platform} ${name}`);
      }
    } finally { await rm(appOutDir, { recursive: true, force: true }); }
  });
}
