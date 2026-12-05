#!/usr/bin/env node
// Local server for conceptos/: serves the static site and receives proposals.
//   node conceptos/server.mjs            -> http://localhost:8787
//   PORT=3000 node conceptos/server.mjs
// POST /api/propose stores the proposal in inbox/pending.json (gitignored).
// Review it with `node conceptos/concepts.mjs pending | accept | reject`.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addPending } from './lib.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };
// Only these are served: tooling, the inbox and the README stay private.
const PUBLIC = /^\/(index\.html|styles\.css|tokens\.css|app\.js|concepts\.json|themes\/[\w-]+\.css|doodles\/[\w.-]+\.(svg|png|jpg|webp))$/;

const lastHit = new Map(); // ip -> timestamp, crude anti-flood

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req, max = 8192) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > max) throw new Error('too big'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/propose') {
      if (req.method !== 'POST') return send(res, 405, { error: 'method' });
      const ip = req.socket.remoteAddress;
      if (Date.now() - (lastHit.get(ip) || 0) < 5000) return send(res, 429, { error: 'slow down' });
      lastHit.set(ip, Date.now());
      const b = await readBody(req);
      if (b.website) { // honeypot: pretend it worked, store nothing
        console.log(`[propose] honeypot hit, dropped: ${JSON.stringify(b)}`);
        return send(res, 200, { ok: true });
      }
      const term = String(b.term || '').trim().slice(0, 80);
      if (!term) return send(res, 400, { error: 'term required' });
      await addPending({
        term,
        definition: String(b.definition || '').trim().slice(0, 800),
        category: String(b.category || '').trim().slice(0, 40),
        name: String(b.name || '').trim().slice(0, 60),
      });
      console.log(`[propose] stored: "${term}"`);
      return send(res, 201, { ok: true });
    }
    let path = url.pathname === '/' ? '/index.html' : normalize(decodeURIComponent(url.pathname));
    if (!PUBLIC.test(path)) return send(res, 404, 'Not found', 'text/plain');
    const file = join(ROOT, path);
    await stat(file);
    send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(res, e.code === 'ENOENT' ? 404 : 400, { error: e.code === 'ENOENT' ? 'not found' : 'bad request' });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`conceptos → http://localhost:${PORT}`));
