// Local server: serves static files and runs /api/* handlers exactly like Vercel.
// Usage: node scripts/dev-server.js  (reads .env if present)  → http://localhost:3000
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(path.join(root, '.env'))) {
  for (const line of readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const port = Number(process.env.PORT || 3000);

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).replace(/[^a-z-]/g, '');
      const file = path.join(root, 'api', `${name}.js`);
      if (!name || !existsSync(file)) { res.statusCode = 404; return res.end('{"error":"not found"}'); }
      req.query = Object.fromEntries(url.searchParams.entries());
      const mod = await import(pathToFileURL(file).href);
      return await mod.default(req, res);
    }
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    if (p === '/' || p === '') p = '/index.html';
    const fp = path.join(root, p);
    if (!fp.startsWith(root) || p.includes('/api/_lib') || p.startsWith('/.env')) { res.statusCode = 403; return res.end(); }
    const s = await stat(fp).catch(() => null);
    if (!s || !s.isFile()) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('content-type', TYPES[path.extname(fp)] || 'application/octet-stream');
    res.end(await readFile(fp));
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: e.message }));
  }
}).listen(port, () => console.log(`MatchLens → http://localhost:${port}`));
