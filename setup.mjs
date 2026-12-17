import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { claudeConfigFile, configure, connector, findCodex, git } from './src/config.mjs';
import { checkLogin } from './src/codex.mjs';

const projects = join(homedir(), 'Claude-Projects');
const action = process.argv[2];

function main() {
  if (!['darwin', 'win32'].includes(process.platform)) throw new Error('This setup targets macOS and Windows.');
  if (!['doctor', 'install', 'remove'].includes(action)) throw new Error('Expected doctor, install or remove.');
  let entry;
  if (action !== 'remove') {
    if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Install Node.js 22 or newer.');
    checkDependencies();
    const binary = findCodex();
    const cli = execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim();
    const version = cli.match(/(\d+)\.(\d+)\./);
    if (!version || (+version[1] === 0 && +version[2] < 172)) throw new Error('Update Codex CLI to 0.172.0 or newer.');
    checkLogin(binary);
    console.log('Ready:', process.version, cli, 'ChatGPT login, Git and MCP dependencies.');
    console.log('Projects:', projects);
    if (action === 'doctor') return;
    entry = connector(binary, projects);
  }
  const backup = configure(claudeConfigFile(), entry);
  if (backup) console.log('Private backup:', backup);
  if (backup === undefined) console.log('No settings change needed.');
  else console.log(entry ? 'Registered codex-local.' : 'Removed codex-local.', 'Restart Claude Desktop.');
}

function checkDependencies() {
  import.meta.resolve('@modelcontextprotocol/sdk/server/mcp.js');
  import.meta.resolve('zod');
  execFileSync(git, ['--version']);
}

try { main(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
