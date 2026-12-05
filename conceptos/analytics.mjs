#!/usr/bin/env node
// Ask Cloudflare Web Analytics about Conceptos visits, from the terminal (for you or an agent).
// No dashboard needed. Web Analytics is auto-injected on htarrega.me; needs .env.analytics
// (see README "Analytics").
//
// Env (put them in conceptos/.env.analytics, which is gitignored, or export them):
//   CF_API_TOKEN    API token with Account › Account Analytics › Read
//   CF_ACCOUNT_ID   Cloudflare account id
//   CF_SITE_TAG     Web Analytics site tag (dashboard › Web Analytics › the site)
//
// Usage: node conceptos/analytics.mjs <command> [--days 7] [--limit 20] [--dry-run]
//   summary     page views and visits per day
//   pages       most viewed paths
//   referrers   where visitors come from
//   countries   visitors by country
//   devices     visitors by device type
//   schema      list the fields Cloudflare offers for this dataset (use it if a query errors:
//               the field names below were written from memory, not verified against the API)
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';
const DATASET = 'rumPageloadEventsAdaptiveGroups';

async function loadEnv() {
  try {
    for (const line of (await readFile(join(ROOT, '.env.analytics'), 'utf8')).split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no file: rely on the environment */ }
}

const VALUED = ['days', 'limit']; // the rest are boolean flags
function parse(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { const k = argv[i].slice(2); opt[k] = VALUED.includes(k) ? argv[++i] : true; }
    else pos.push(argv[i]);
  }
  return { cmd: pos[0], opt };
}

const HELP = 'Usage: node conceptos/analytics.mjs summary|pages|referrers|countries|devices|schema [--days 7] [--limit 20] [--dry-run]';
const DIM = { summary: 'date', pages: 'requestPath', referrers: 'refererHost', countries: 'countryName', devices: 'deviceType' };

function query(dim, limit) {
  const order = dim === 'date' ? 'date_ASC' : 'count_DESC';
  return `query ($account: String!, $site: String!, $since: Date!, $until: Date!) {
  viewer { accounts(filter: { accountTag: $account }) {
    ${DATASET}(
      limit: ${limit}
      orderBy: [${order}]
      filter: { AND: [{ siteTag: $site }, { date_geq: $since }, { date_leq: $until }] }
    ) { count sum { visits } dimensions { ${dim} } }
  } }
}`;
}

const SCHEMA_QUERY = `{ __type(name: "AccountRumPageloadEventsAdaptiveGroups") { fields { name type { name kind ofType { name } } } } }`;

async function gql(q, variables) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: q, variables }),
  });
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join('\n'));
  return json.data;
}

const day = (d) => d.toISOString().slice(0, 10);

await loadEnv();
const { cmd, opt } = parse(process.argv.slice(2));
const days = Number(opt.days) || 7;
const limit = Math.max(Number(opt.limit) || 20, cmd === 'summary' ? days : 0); // summary: one row per day, never cut

if (!DIM[cmd] && cmd !== 'schema') {
  console.log(HELP);
  process.exit(cmd ? 1 : 0);
}

const until = new Date(), since = new Date(Date.now() - (days - 1) * 864e5);
const vars = { account: process.env.CF_ACCOUNT_ID, site: process.env.CF_SITE_TAG, since: day(since), until: day(until) };
const q = cmd === 'schema' ? SCHEMA_QUERY : query(DIM[cmd], limit);

if (opt['dry-run']) { console.log(q); console.log(JSON.stringify(cmd === 'schema' ? {} : vars, null, 2)); process.exit(0); }
const missing = ['CF_API_TOKEN', 'CF_ACCOUNT_ID', 'CF_SITE_TAG'].filter((k) => !process.env[k] && !(cmd === 'schema' && k !== 'CF_API_TOKEN'));
if (missing.length) { console.error(`✗ missing ${missing.join(', ')} (see the header of this file)`); process.exit(1); }

try {
  if (cmd === 'schema') {
    const t = (await gql(SCHEMA_QUERY))?.__type;
    if (!t) throw new Error('type not found: run an introspection query on the endpoint to find the dataset type name');
    for (const f of t.fields) console.log(f.name.padEnd(20), f.type.name || f.type.ofType?.name || f.type.kind);
    process.exit(0);
  }
  const rows = (await gql(q, vars)).viewer.accounts[0]?.[DATASET] || [];
  console.log(`${cmd} · last ${days} days (${vars.since} → ${vars.until})\n`);
  if (!rows.length) console.log('No data.');
  for (const r of rows) {
    const key = r.dimensions[DIM[cmd]] || '(none)';
    console.log(`${String(key).padEnd(32)} ${String(r.count).padStart(7)} views ${String(r.sum?.visits ?? '').padStart(7)} visits`);
  }
} catch (e) {
  console.error('✗ ' + e.message);
  console.error('If a field name is wrong, run `node conceptos/analytics.mjs schema` and fix DIM / query() in this file.');
  process.exit(1);
}
