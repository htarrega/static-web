#!/usr/bin/env node
// Local preview server for conceptos/ (fetch of concepts.json needs http, not file://).
//   node conceptos/server.mjs            -> http://localhost:8787
//   PORT=3000 node conceptos/server.mjs
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };
// Only these are served locally. The live site (GitHub Pages) serves the whole folder, and the repo is public anyway.
const PUBLIC = /^\/(index\.html|styles\.css|tokens\.css|app\.js|daily\.html|concepts\.json|doodles\/[\w.-]+\.(svg|png|jpg|webp))$/;

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    let path = url.pathname === '/' ? '/index.html' : normalize(decodeURIComponent(url.pathname));
    if (!PUBLIC.test(path)) return send(res, 404, 'Not found', 'text/plain');
    const file = join(ROOT, path);
    await stat(file);
    send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(res, e.code === 'ENOENT' ? 404 : 400, { error: e.code === 'ENOENT' ? 'not found' : 'bad request' });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`conceptos → http://localhost:${PORT}`));
