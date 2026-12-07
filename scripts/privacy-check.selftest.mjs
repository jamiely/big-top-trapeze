import { test } from 'node:test';
import assert from 'node:assert/strict';
import { privateFinding } from './privacy-check.mjs';

test('rejects private operational details but allows generic public controls', () => {
  for (const text of ['/Us' + 'ers/example/project', 'C:' + '\\Users\\example', 'example.' + 'localdomain', 'example-' + 'arcade-backup', 'example@' + 'gmail.com', 'S' + 'SH inspection', 'JoyToKey' + '_Example.ahk', 'Button' + '07=1']) {
    assert.equal(privateFinding('README.md', text), true, text);
  }
  assert.equal(privateFinding('.agents/log.md', ''), true);
  assert.equal(privateFinding('cabinet/profile.cfg', ''), true);
  assert.equal(privateFinding('README.md', 'LaunchBox --fullscreen Space C; FFMPEG environment variable'), false);
});
