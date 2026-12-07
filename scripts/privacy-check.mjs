import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// HEAD/worktree privacy guard; history and packaged artifacts require a separate audit.
export function privateFinding(path, text) {
  return /(^|\/)(?:\.agents|\.playwright-mcp|cabinet)\//.test(path)
    || /(?:[/\\](?:Users|home)[/\\]|[A-Z]:\\|[.]localdomain\b|[a-z]+-arcade-backup|@gmail[.]com|\bSSH\b|JoyToKey[_]|Button\d{2}=)/i.test(text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const findings = files.filter(path => {
    // The guard and its synthetic fixtures intentionally contain prohibited patterns.
    if (['scripts/privacy-check.mjs', 'scripts/privacy-check.selftest.mjs'].includes(path)) return false;
    let data;
    try { data = readFileSync(path); } catch (error) {
      if (error.code === 'ENOENT') return false; // tracked deletion
      throw error;
    }
    return privateFinding(path, data.includes(0) ? '' : data.toString('utf8'));
  });
  if (findings.length) {
    console.error('Privacy check failed:\n' + findings.join('\n'));
    process.exitCode = 1;
  } else console.log('Privacy check passed (tracked working tree; not history or artifacts).');
}
