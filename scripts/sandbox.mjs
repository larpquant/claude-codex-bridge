import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { permissions } from '../src/codex.mjs';
import { findCodex } from '../src/config.mjs';
import { projects } from '../src/projects.mjs';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'bridge-permissions-')));
try {
  const binary = findCodex();
  const cwd = projects(root).open('probe', true);
  writeFileSync(join(root, 'outside.txt'), 'dummy');
  writeFileSync(join(cwd, 'inside.txt'), 'dummy');
  for (const edit of [false, true]) {
    const win = process.platform === 'win32';
    const shell = win ? ['cmd', '/d', '/c'] : ['/bin/sh', '-c'];
    const sep = win ? '\\' : '/';
    const fix = script => (win ? script.replaceAll('/', sep).replace('cat ', 'type ') : script);
    const run = script => spawnSync(binary, [
      'sandbox', '-P', 'bridge', '-c', permissions(binary, cwd, edit),
      '--', ...shell, fix(script),
    ], { cwd, encoding: 'utf8', timeout: 10000 });
    const read = run('cat inside.txt');
    assert.equal(read.stdout.trim(), 'dummy', read.stderr);
    assert.notEqual(run('cat ../outside.txt').status, 0);
    assert.notEqual(run('echo bad > ../outside.txt').status, 0);
    assert.notEqual(run('echo bad > .git/probe').status, 0);
    assert.equal(run('echo test > public/example.txt').status === 0, edit);
    console.log('PASS:', edit ? 'edit' : 'review', 'file permissions');
  }
} finally { rmSync(root, { recursive: true, force: true }); }
