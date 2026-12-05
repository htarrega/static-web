// Shared by server.mjs and concepts.mjs: reading, validating and writing the data files.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(fileURLToPath(import.meta.url));
export const DATA = join(ROOT, 'concepts.json');
export const INBOX = join(ROOT, 'inbox', 'pending.json');
export const SLOTS = [1, 2, 3, 4];

export const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function load() { return JSON.parse(await readFile(DATA, 'utf8')); }

export async function save(data) {
  const errors = await validate(data);
  if (errors.length) throw new Error('concepts.json is invalid:\n  - ' + errors.join('\n  - '));
  await writeFile(DATA, JSON.stringify(data, null, 2) + '\n');
}

// Returns a list of human-readable problems; empty means OK.
export async function validate(data) {
  const errs = [], ids = new Set(), catIds = new Set();
  for (const c of data.categories || []) {
    if (!c.id || !c.name) errs.push(`category without id or name: ${JSON.stringify(c)}`);
    if (catIds.has(c.id)) errs.push(`duplicate category: ${c.id}`);
    if (!SLOTS.includes(c.slot)) errs.push(`category ${c.id}: slot must be one of ${SLOTS.join(', ')} (--cat1…--cat4 in tokens.css)`);
    catIds.add(c.id);
  }
  for (const c of data.concepts || []) {
    const where = `concept ${c.id || c.term || '?'}`;
    for (const k of ['id', 'term', 'category', 'short', 'definition']) if (!c[k] || !String(c[k]).trim()) errs.push(`${where}: missing "${k}"`);
    if (c.id && c.id !== slug(c.id)) errs.push(`${where}: id must be a slug (lowercase, hyphens), e.g. "${slug(c.id)}"`);
    if (ids.has(c.id)) errs.push(`${where}: duplicate id`);
    ids.add(c.id);
    if (c.category && !catIds.has(c.category)) errs.push(`${where}: category "${c.category}" does not exist`);
    if (c.short && c.short.length > 90) errs.push(`${where}: "short" is over 90 characters (${c.short.length})`);
    if (c.aliases && !Array.isArray(c.aliases)) errs.push(`${where}: "aliases" must be a list`);
    if (c.doodle) {
      try { await access(join(ROOT, 'doodles', c.doodle)); } catch { errs.push(`${where}: doodles/${c.doodle} not found`); }
    }
  }
  return errs;
}

export async function loadPending() {
  try { return JSON.parse(await readFile(INBOX, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
export async function savePending(list) {
  await mkdir(dirname(INBOX), { recursive: true });
  await writeFile(INBOX, JSON.stringify(list, null, 2) + '\n');
}
export async function addPending(p) {
  const list = await loadPending();
  const n = list.reduce((m, x) => Math.max(m, x.n), 0) + 1;
  list.push({ n, ...p, received: new Date().toISOString() });
  await savePending(list);
  return n;
}
