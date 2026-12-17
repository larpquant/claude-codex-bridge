import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, statSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configure, connector } from '../src/config.mjs';
import { projects } from '../src/projects.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('install and remove preserve other connectors and settings, with a private backup', t => {
  const dir = fixture(t);
  const file = join(dir, 'settings.json');
  const entry = connector('/bin/codex', dir);
  const original = { preferences: { theme: 'auto' }, mcpServers: { other: { command: 'example' } } };
  writeFileSync(file, JSON.stringify(original));
  const backup = configure(file, entry);
  if (process.platform !== 'win32') assert.equal(statSync(backup).mode & 0o777, 0o600);
  assert.equal(readFileSync(backup, 'utf8'), JSON.stringify(original));
  assert.deepEqual(JSON.parse(readFileSync(file)).mcpServers['codex-local'], entry);
  assert.equal(configure(file, entry), undefined);
  configure(file);
  assert.deepEqual(JSON.parse(readFileSync(file)), original);
  assert.equal(configure(file), undefined);
});

test('malformed or conflicting settings are left alone', t => {
  const file = join(fixture(t), 'settings.json');
  for (const raw of ['oops', '[]', '{"mcpServers":[]}', '{"mcpServers":{"codex-local":{}}}']) {
    writeFileSync(file, raw);
    assert.throws(() => configure(file, connector('/bin/codex', '/tmp')));
    assert.equal(readFileSync(file, 'utf8'), raw);
  }
});

test('rejects project traversal, symlinks and local config injection', t => {
  const dir = fixture(t);
  const { open, list } = projects(dir);
  for (const bad of ['..', '/tmp', '../demo', '.hidden', 'a/b', 'a'.repeat(49)]) {
    assert.throws(() => open(bad, true));
  }
  assert.throws(() => open('missing'));
  const project = open('demo', true);
  symlinkSync(project, join(dir, 'alias'));
  assert.throws(() => open('alias', true));
  assert.deepEqual(list(), ['demo']);
  writeFileSync(join(project, '.codex'), '');
  assert.throws(() => open('demo'));
});
