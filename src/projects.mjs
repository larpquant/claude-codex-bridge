import { existsSync, lstatSync, mkdirSync, realpathSync, readdirSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { execFileSync } from 'node:child_process';
import { git } from './config.mjs';

export const slug = /^[a-z0-9][a-z0-9-]{0,47}$/;

export function projects(base) {
  if (!isAbsolute(base)) throw new Error('PROJECTS_DIR must be absolute.');
  mkdirSync(base, { recursive: true, mode: 0o700 });
  if (!lstatSync(base).isDirectory()) throw new Error('Use a real projects directory.');
  const root = realpathSync(base);
  function open(name, create = false) {
    if (!slug.test(name)) throw new Error('Invalid project name.');
    const dir = join(root, name);
    if (create && !existsSync(dir)) {
      mkdirSync(dir, { mode: 0o700 });
      execFileSync(git, ['init', '-q', '--template=', dir]);
      mkdirSync(join(dir, 'public'));
    }
    if (!lstatSync(dir).isDirectory() || realpathSync(dir) !== dir ||
        !lstatSync(join(dir, '.git')).isDirectory() || existsSync(join(dir, '.codex'))) {
      throw new Error('Use a dedicated project without symlinks or project Codex settings.');
    }
    return dir;
  }
  function list() {
    return readdirSync(root, { withFileTypes: true })
      .filter(d => d.isDirectory() && slug.test(d.name))
      .map(d => d.name).sort();
  }
  return { list, open };
}
