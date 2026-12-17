import { spawn, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const windows = process.platform === 'win32';

function environment(binary) {
  if (!isAbsolute(binary)) throw new Error('Set CODEX_BIN to an absolute Codex CLI path.');
  const dirs = [dirname(binary), dirname(process.execPath)];
  if (windows) {
    // Codex finds its login under the user profile; Windows also needs these to start programs.
    const keep = ['USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'SystemDrive', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP'];
    return {
      ...Object.fromEntries(keep.filter(k => process.env[k]).map(k => [k, process.env[k]])),
      PATH: [...dirs, join(process.env.SystemRoot || 'C:\\Windows', 'System32')].join(delimiter),
    };
  }
  return {
    HOME: process.env.HOME,
    PATH: [...dirs, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].join(delimiter),
    LANG: 'en_US.UTF-8',
    ...(process.env.TMPDIR && { TMPDIR: process.env.TMPDIR }),
  };
}

export function checkLogin(binary) {
  const output = spawnSync(binary, ['login', 'status'], {
    env: environment(binary), timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  if (output.status !== 0 || !/logged in using chatgpt/i.test(output.stdout + output.stderr)) {
    throw new Error('Run codex login and sign in with ChatGPT. API-key logins are disabled.');
  }
}

export function permissions(binary, cwd, edit) {
  // Use an explicit allowlist. The built-in workspace-write policy can read
  // outside the project. The CLI also needs to run its own patch helper.
  const files = {
    ':minimal': 'read',
    [realpathSync(binary)]: 'read',
    [process.execPath]: 'read',
    [cwd]: edit ? 'write' : 'read',
    [join(cwd, '.git')]: 'read',
    [join(cwd, '.codex')]: 'deny',
    [join(cwd, '.agents')]: 'deny',
  };
  const rules = Object.entries(files).map(([p, mode]) => JSON.stringify(p) + '=' + JSON.stringify(mode));
  return 'permissions={bridge={filesystem={' + rules.join(',') + '},network={enabled=false}}}';
}

function argsFor(binary, cwd, edit) {
  return [
    'exec', '--json', '--ephemeral', '--strict-config', '--ignore-user-config',
    '--disable', 'plugins', '--disable', 'hooks', '--enable', 'skip_host_skill_discovery',
    '-c', 'approval_policy="never"', '-c', 'web_search="disabled"',
    '-c', 'forced_login_method="chatgpt"', '-c', 'project_doc_max_bytes=0',
    '-c', 'default_permissions="bridge"',
    '-c', permissions(binary, cwd, edit),
    '-',
  ];
}

export function runCodex(binary, cwd, task, edit, timeout = 600000) {
  checkLogin(binary);
  const child = spawn(realpathSync(binary), argsFor(binary, cwd, edit), {
    cwd, detached: !windows, windowsHide: true, env: environment(binary), stdio: 'pipe',
  });
  const state = { status: 'running', steps: 0 };
  let answer, failed = false, complete = false, reason, killTimer;
  const signal = sig => {
    if (!child.pid) return;
    // Windows has no process groups: taskkill /T ends the CLI and everything it started.
    if (windows) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      return;
    }
    try { process.kill(-child.pid, sig); }
    catch (e) { if (e.code !== 'ESRCH') throw e; }
  };
  function cancel(why = 'cancelled') {
    if (reason || state.status !== 'running') return;
    reason = why;
    signal('SIGTERM');
    killTimer = setTimeout(() => signal('SIGKILL'), 2000);
  }
  const deadline = setTimeout(() => cancel('timed out'), timeout);
  // Only return final model text and a step count, never raw command logs.
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    let event;
    try { event = JSON.parse(line); } catch { return; }
    if (event.type === 'item.completed') {
      state.steps++;
      if (event.item?.type === 'agent_message') answer = event.item.text?.slice(0, 12000);
    }
    if (event.type === 'turn.completed') complete = true;
    if (event.type === 'turn.failed') failed = true;
  });
  let diagnostic = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-4096); });
  child.stdin.on('error', () => {}); // The CLI can exit before consuming stdin.
  child.stdin.end([
    'Only work inside the current project. Do not access credentials or start servers.',
    'For a website use public/index.html and local assets. The caller manages preview.',
    edit ? 'Implement and verify the requested change.' : 'Inspect only. Do not edit.',
    'Report changes, checks and limitations concisely. User task:', task,
  ].join('\n'));
  const done = new Promise(resolve => {
    child.once('error', () => { failed = true; });
    // Clean up workers even when the CLI exits normally with inherited pipes open.
    child.once('exit', () => signal('SIGKILL'));
    child.once('close', code => {
      clearTimeout(deadline);
      clearTimeout(killTimer);
      if (reason) state.status = reason;
      else if (code === 0 && !failed && complete && answer) {
        state.status = 'completed';
        state.result = answer;
      } else {
        state.status = 'failed';
        state.error = (/limit|quota/i.test(diagnostic)
          ? 'Check your Codex account usage limits.'
          : 'Codex did not complete. Run npm run doctor and check CLI support, login and connectivity.');
      }
      resolve();
    });
  });
  return {
    cancel, done,
    async status(seconds = 0) {
      if (seconds && state.status === 'running') await Promise.race([done, delay(seconds * 1000, null, { ref: false })]);
      return { ...state };
    },
  };
}
