import { accessSync, constants, existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, lstatSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export function findCodex() {
  // On Windows only a real codex.exe can be started. npm's codex.cmd shim cannot
  // be run without a shell, which would open the task text to command injection.
  const names = process.platform === 'win32' ? ['codex.exe'] : ['codex'];
  const candidates = process.env.CODEX_BIN ? [process.env.CODEX_BIN]
    : (process.env.PATH || process.env.Path || '').split(delimiter)
        .flatMap(dir => names.map(n => join(dir, n)));
  for (const p of candidates) {
    if (!isAbsolute(p)) continue;
    try { accessSync(p, constants.X_OK); return p; } catch {}
  }
  throw new Error(process.platform === 'win32'
    ? 'Install Codex CLI and set CODEX_BIN to the absolute path of codex.exe (not codex.cmd).'
    : 'Install Codex CLI or set CODEX_BIN to its absolute path.');
}

// Where Claude Desktop keeps its settings on this computer.
export function claudeConfigFile() {
  if (process.platform === 'darwin') return join(homedir(), 'Library/Application Support/Claude/claude_desktop_config.json');
  if (process.platform === 'win32') {
    return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  }
  throw new Error('This setup targets macOS and Windows.');
}

// Git is called by its fixed system path on macOS so a PATH change cannot swap it.
export const git = process.platform === 'darwin' ? '/usr/bin/git' : 'git';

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
