import http from 'node:http';
import { constants, lstatSync, openSync, fstatSync, closeSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
};
const csp = [
  "default-src 'none'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "font-src 'self' data:", "connect-src 'self'", "worker-src 'none'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

// Never follow request paths on disk. Capture a bounded snapshot between jobs.
function snapshot(root) {
  const base = path.join(root, 'public');
  if (!lstatSync(base).isDirectory()) throw new Error('Expected a real public folder.');
  const files = new Map();
  let bytes = 0, count = 0;
  function collect(dir, prefix, depth) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (++count > 2000 || depth > 12) throw new Error('Too many preview files or folders.');
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      const url = prefix + '/' + entry.name;
      if (entry.isDirectory()) { collect(full, url, depth + 1); continue; }
      const mime = types[path.extname(entry.name).toLowerCase()];
      if (!entry.isFile() || !mime) continue;
      const fd = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const info = fstatSync(fd);
        if (!info.isFile() || info.nlink !== 1) continue;
        bytes += info.size;
        if (bytes > 32 * 1024 * 1024) throw new Error('Preview exceeds 32 MiB.');
        files.set(url, { mime, data: readFileSync(fd) });
      } finally { closeSync(fd); }
    }
  }
  collect(base, '', 0);
  if (!files.has('/index.html')) throw new Error('Create a regular public/index.html first.');
  return files;
}

export function createPreview(root) {
  let server, address, files;
  async function start() {
    files = snapshot(root);
    if (server) return address;
    const listener = http.createServer((req, res) => {
      const fail = code => { res.writeHead(code); res.end(); };
      if (req.headers.host !== '127.0.0.1:' + listener.address()?.port) return fail(400);
      if (!['GET', 'HEAD'].includes(req.method)) return fail(405);
      let key;
      try { key = decodeURIComponent(req.url.split('?')[0]); } catch { return fail(400); }
      const file = files.get(key.endsWith('/') ? key + 'index.html' : key);
      if (!file) return fail(404);
      res.writeHead(200, {
        'Content-Type': file.mime, 'Content-Length': file.data.length,
        'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : file.data);
    });
    await new Promise((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    server = listener;
    address = 'http://127.0.0.1:' + listener.address().port;
    return address;
  }
  async function stop() {
    if (!server) return;
    const closing = server;
    server = address = files = undefined;
    await new Promise(resolve => { closing.close(resolve); closing.closeAllConnections(); });
  }
  return { start, stop, get url() { return address; } };
}
