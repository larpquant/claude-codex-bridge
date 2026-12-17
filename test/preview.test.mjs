import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, link, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createPreview } from '../src/preview.mjs';

test('serves only safe public assets and shuts down', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'preview-'));
  await mkdir(path.join(root, 'public'));
  await writeFile(path.join(root, 'public/index.html'), '<h1>Hello</h1>');
  await writeFile(path.join(root, 'public/.secret'), 'secret');
  await symlink(path.join(root, 'public/index.html'), path.join(root, 'public/link.html'));
  await link(path.join(root, 'public/index.html'), path.join(root, 'public/hard.html'));
  const preview = createPreview(root);
  try {
    await assert.rejects(preview.start());
    await rm(path.join(root, 'public/hard.html'));
    const url = await preview.start();
    assert.equal(await preview.start(), url);
    const response = await fetch(url);
    assert.equal(await response.text(), '<h1>Hello</h1>');
    assert.match(response.headers.get('content-security-policy'), /worker-src 'none'/);
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(url, { method: 'POST' })).status, 405);
    assert.equal((await fetch(url + '/link.html')).status, 404);
    assert.equal((await fetch(url + '/.secret')).status, 404);
    const status = await new Promise((resolve, reject) => { http.get(url, { headers: { Host: 'evil.test' } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject); });
    assert.equal(status, 400);
  } finally { await preview.stop(); await rm(root, { recursive: true, force: true }); }
  assert.equal(preview.url, undefined);
});

test('only refreshes snapshots on request, and refuses a replaced public root', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'preview-'));
  const preview = createPreview(root);
  t.after(async () => { await preview.stop(); await rm(root, { recursive: true, force: true }); });
  const dir = path.join(root, 'public');
  await mkdir(dir);
  await writeFile(path.join(dir, 'index.html'), 'old');
  await writeFile(path.join(root, 'outside.html'), 'outside');
  await symlink(root, path.join(dir, 'nested'));
  const url = await preview.start();
  await writeFile(path.join(dir, 'index.html'), 'new');
  assert.equal(await (await fetch(url)).text(), 'old');
  assert.equal(await preview.start(), url);
  assert.equal(await (await fetch(url)).text(), 'new');
  assert.equal((await fetch(url + '/nested/outside.html')).status, 404);
  assert.equal((await fetch(url + '/..%2Foutside.html')).status, 404);
  await rm(dir, { recursive: true });
  await symlink(root, dir);
  await assert.rejects(preview.start());
});
