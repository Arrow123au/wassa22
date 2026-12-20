// A tiny static file server for local preview and for the tests.
//   node tests/serve.mjs                -> http://localhost:4173, the repository
//   node tests/serve.mjs --root _site   -> a built copy (scripts/build-site.mjs)
//
// Like GitHub Pages: a folder asked for without its last slash is redirected
// to it (B/ja/timer -> B/ja/timer/), and an address with no file is answered
// with the folder's 404.html, if it has one, with status 404.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.wasm': 'application/wasm',
};

/**
 * `root` serves another folder (a built copy of the site); `missing` is a set
 * of paths ('tools/timer/tool.js') to answer with a 404, as a bad deploy would.
 */
export function startServer(port = 0, { root = ROOT, missing = new Set() } = {}) {
  const base = path.resolve(root);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let file = path.normalize(path.join(base, decodeURIComponent(url.pathname)));
      if (file !== base && !file.startsWith(base + path.sep)) throw Object.assign(new Error('forbidden'), { code: 403 });
      if (missing.has(path.relative(base, file).split(path.sep).join('/'))) throw new Error('missing');
      if ((await stat(file)).isDirectory()) {
        if (!url.pathname.endsWith('/')) {
          res.writeHead(301, { Location: `${url.pathname}/${url.search}`, 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        file = path.join(file, 'index.html');
      }
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch (err) {
      const status = err.code === 403 ? 403 : 404;
      const page = status === 404 && !missing.has('404.html') ? await readFile(path.join(base, '404.html')).catch(() => null) : null;
      res.writeHead(status, { 'Content-Type': page ? TYPES['.html'] : 'text/plain', 'Cache-Control': 'no-store' });
      res.end(page || 'Not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const { port: actual } = server.address();
      resolve({ url: `http://127.0.0.1:${actual}/`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--root');
  const root = at > 0 && process.argv[at + 1] ? path.resolve(process.argv[at + 1]) : ROOT;
  const { url } = await startServer(Number(process.env.PORT) || 4173, { root });
  console.log(`Benri is running at ${url}${root === ROOT ? '' : ` (serving ${root})`}`);
}
