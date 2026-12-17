import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';
import { findCodex } from '../src/config.mjs';

const root = await mkdtemp(join(tmpdir(), 'bridge-smoke-'));
const client = new Client({ name: 'local-smoke', version: '1' });
async function call(name, args = {}) {
  const reply = await client.callTool({ name, arguments: args });
  if (reply.isError) throw new Error(reply.content[0].text);
  return JSON.parse(reply.content[0].text);
}
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../src/server.mjs', import.meta.url))],
    env: { PROJECTS_DIR: root, CODEX_BIN: findCodex() },
  }));
  const project = 'demo';
  const marker = 'Bridge-' + Date.now();
  const { jobId } = await call('codex_task', {
    mode: 'edit', project,
    task: 'Create public/index.html with just an h1 reading ' + marker +
      '. Verify using cat. Report the checks and how you edited the page.',
  });
  let job;
  do { job = await call('job_status', { jobId, waitSeconds: 20 }); console.log(job.status); }
  while (job.status === 'running');
  assert.equal(job.status, 'completed', job.error);
  console.log(job.result);
  const html = await readFile(join(root, project, 'public/index.html'), 'utf8');
  assert(html.includes(marker));
  const { url } = await call('start_preview', { project });
  assert.equal(await (await fetch(url)).text(), html);
  await call('stop_preview');
  await assert.rejects(fetch(url));
  console.log('PASS: Codex edit, disk verification, HTTP preview and shutdown.');
} finally {
  await client.close();
  await rm(root, { recursive: true, force: true });
}
