import { test as run } from 'node:test';
// These tests use a fake CLI started by a #! line, which Windows cannot run.
const test = process.platform === 'win32' ? run.skip : run;
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connector } from '../src/config.mjs';
import { checkLogin, runCodex } from '../src/codex.mjs';

// Exercise the real MCP transport with a disposable CLI that never calls a model.
function mock(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bridge-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'codex');
  writeFileSync(bin, `#!${process.execPath}
if (process.argv[2] === 'login') {
  console.error('Logged in using ChatGPT');
  process.exit(0);
}
const fs = require('node:fs');
const task = fs.readFileSync(0, 'utf8').trim().split('\\n').at(-1);
if (task === 'slow') setTimeout(() => {}, 30000);
else if (task === 'fail') {
  console.error('private output');
  console.log(JSON.stringify({type:'turn.failed', error:{message:'private structured error'}}));
  process.exitCode = 1;
}
else {
  const args = process.argv.slice(2);
  const permission = args.find(s => s.startsWith('permissions='));
  const mode = permission.includes('="write"') ? 'edit' : 'review';
  if (mode === 'edit') fs.writeFileSync('public/index.html', task);
  const text = JSON.stringify({ mode, task, args, secret: process.env.OPENAI_API_KEY });
  console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}));
  console.log(JSON.stringify({type:'turn.completed'}));
}
`, { mode: 0o700 });
  return { root, bin };
}

test('MCP handles project creation, review, literal stdin, busy state, errors and cancellation', async t => {
  const { root, bin } = mock(t);
  const client = new Client({ name: 'test', version: '1' });
  t.after(() => client.close());
  const config = connector(bin, root);
  config.env.OPENAI_API_KEY = 'must-not-pass';
  await client.connect(new StdioClientTransport(config));
  assert.equal((await client.listTools()).tools.length, 6);
  async function call(name, args, error = false) {
    const res = await client.callTool({ name, arguments: args });
    assert.equal(!!res.isError, error, res.content[0].text);
    return error ? res.content[0].text : JSON.parse(res.content[0].text);
  }
  const project = 'sample';
  const task = '--dangerously-bypass-approvals-and-sandbox $(echo no)';
  await call('codex_task', { project: '../bad', task }, true);
  await call('codex_task', { project, task }, true);
  const begin = (task, mode) => call('codex_task', { project, mode, task });
  const status = job => call('job_status', { jobId: job.jobId, waitSeconds: 3 });
  const edited = JSON.parse((await status(await begin(task, 'edit'))).result);
  assert.equal(edited.task, task);
  assert.equal(edited.mode, 'edit');
  assert.equal(edited.secret, undefined);
  assert(!edited.args.some(a => a.includes('--dangerously-')));
  assert(edited.args.includes('approval_policy="never"'));
  assert(edited.args.some(a => a.includes('network={enabled=false}')));
  assert.equal(JSON.parse((await status(await begin('review'))).result).mode, 'review');
  const failed = await status(await begin('fail'));
  assert.equal(failed.status, 'failed');
  assert(!failed.error.includes('private'));
  const slow = await begin('slow');
  await call('codex_task', { project, task }, true);
  await call('start_preview', { project }, true);
  assert.equal((await call('list_projects', {})).active.jobId, slow.jobId);
  assert.equal((await call('cancel_job', { jobId: slow.jobId })).status, 'cancelled');
});

test('deadline ends a stuck CLI', async t => {
  const { root, bin } = mock(t);
  const job = runCodex(bin, root, 'slow', false, 100);
  await job.done;
  assert.equal((await job.status()).status, 'timed out');
});

test('an API-key login is rejected before use', t => {
  const { bin } = mock(t);
  writeFileSync(bin, '#!/bin/sh\necho "Logged in using an API key"\n');
  assert.throws(() => checkLogin(bin), /ChatGPT/);
});
