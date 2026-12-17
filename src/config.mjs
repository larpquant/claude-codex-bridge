import { accessSync, constants, existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, lstatSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export function findCodex() {
  const candidates = process.env.CODEX_BIN ? [process.env.CODEX_BIN]
    : process.env.PATH.split(delimiter).map(dir => join(dir, 'codex'));
  for (const p of candidates) {
    if (!isAbsolute(p)) continue;
    try { accessSync(p, constants.X_OK); return p; } catch {}
  }
  throw new Error('Install Codex CLI or set CODEX_BIN to its absolute path.');
}

const name = 'codex-local';
const server = fileURLToPath(new URL('./server.mjs', import.meta.url));

export function configure(file, entry) {
  const exists = existsSync(file);
  if (exists && !lstatSync(file).isFile()) throw new Error('Expected a regular settings file.');
  const raw = exists ? readFileSync(file, 'utf8') : '{}';
  const config = JSON.parse(raw);
  const record = o => o && typeof o === 'object' && !Array.isArray(o);
  if (!record(config) || ('mcpServers' in config && !record(config.mcpServers))) {
    throw new Error('Unexpected Claude Desktop configuration.');
  }
  const servers = config.mcpServers ??= {};
  if (name in servers && servers[name]?.args?.[0] !== server) {
    throw new Error('An unrelated codex-local connector exists. Resolve this manually.');
  }
  if (isDeepStrictEqual(servers[name], entry)) return;
  if (entry) servers[name] = entry;
  else delete servers[name];
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const backup = file + '.before-bridge-' + process.hrtime.bigint().toString();
  const options = { flag: 'wx', mode: 0o600 };
  if (exists) writeFileSync(backup, raw, options);
  const tmp = file + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', options);
  if (exists ? raw !== readFileSync(file, 'utf8') : existsSync(file)) {
    throw new Error('Settings changed during setup. Quit Claude and retry.');
  }
  renameSync(tmp, file);
  return exists ? backup : null;
}

export function connector(binary, projects) {
  return {
    command: process.execPath, args: [server],
    env: { CODEX_BIN: binary, PROJECTS_DIR: projects },
  };
}
