// Black-box tests for worker.js: node --test worker.test.mjs (no dependencies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import worker from './worker.js';

// Workers has crypto.subtle.timingSafeEqual; Node does not.
if (!crypto.subtle.timingSafeEqual) {
  crypto.subtle.timingSafeEqual = (a, b) =>
    a.byteLength === b.byteLength && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const ORIGIN = 'https://htarrega.me';
const P = '/ai-and-narrative';
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const sha = s => createHash('sha256').update(s).digest('hex');
const hmac = (key, msg) => createHmac('sha256', key).update(msg).digest('hex');

// ---- fake env ----
function entry(name, password, extra = {}) {
  const salt = 'salt-' + name;
  return { name, salt, hash: sha(salt + password), sessionDays: 30, until: null, ...extra };
}
const PW = 'correct-horse-battery';
const ENTRIES = () => [entry('bibliocafe', PW), entry('hugo', 'owner-password-123')];

function makeEnv({ entries = ENTRIES(), access, db } = {}) {
  const kv = new Map();
  const assetCalls = [];
  const env = {
    ACCESS: access ?? JSON.stringify(entries),
    OWNER_NAMES: 'hugo',
    ASSETS: { fetch: req => { const p = new URL(req.url).pathname; assetCalls.push(p); return new Response('ASSET ' + p); } },
    RL: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } },
  };
  if (db) env.DB = db;
  return { env, assetCalls, kv };
}

// ---- helpers ----
const cookieFor = (e, exp = now() + DAY) => `${e.name}.${exp}.${hmac(e.hash, `session|${e.name}|${exp}`)}`;
const magicFor = e => `${e.name}.${hmac(e.hash, `magic|${e.name}`)}`;

async function call(env, path, { method = 'GET', cookie, ip, body, headers = {} } = {}) {
  const pending = [];
  const h = new Headers(headers);
  if (cookie) h.set('Cookie', `ain_session=${cookie}`);
  if (ip) h.set('CF-Connecting-IP', ip);
  const req = new Request(ORIGIN + path, { method, headers: h, body, redirect: 'manual' });
  const res = await worker.fetch(req, env, { waitUntil: p => pending.push(p) });
  await Promise.all(pending);
  return res;
}
const form = obj => ({
  method: 'POST',
  body: new URLSearchParams(obj),
});
const login = (env, password, next = P + '/', ip) => call(env, P + '/login', { ...form({ password, next }), ip });
const setCookieValue = res => /ain_session=([^;]*)/.exec(res.headers.get('Set-Cookie'))?.[1];
// The login page inlines site/tokens.css, so that fetch is expected even without a session.
const content = calls => calls.filter(p => p !== '/tokens.css');
const isLoginPage = async res => res.status === 200 && (await res.clone().text()).includes('name="password"');

// 1
test('no cookie: login page, assets not fetched', async () => {
  const { env, assetCalls } = makeEnv();
  const res = await call(env, P + '/');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<form[^>]*action="\/ai-and-narrative\/login"/);
  assert.match(html, /name="password"/);
  assert.match(html, /<style>\nASSET \/tokens\.css/); // tokens inlined, no public stylesheet URL
  assert.ok(!html.includes('tokens.css"'));
  assert.deepEqual(content(assetCalls), []);
});

// 2
test('valid cookie: asset served, directory maps to index.html', async () => {
  const { env, assetCalls } = makeEnv();
  const c = cookieFor(ENTRIES()[0]);
  const r1 = await call(env, P + '/', { cookie: c });
  assert.equal(r1.status, 200);
  assert.equal(await r1.text(), 'ASSET /index.html');
  const r2 = await call(env, P + '/shared.css', { cookie: c });
  assert.equal(await r2.text(), 'ASSET /shared.css');
  assert.deepEqual(assetCalls, ['/index.html', '/shared.css']);
});

// 3
test('cookie rejected: tampered signature', async () => {
  const { env, assetCalls } = makeEnv();
  const c = cookieFor(ENTRIES()[0]);
  const bad = c.slice(0, -1) + (c.endsWith('0') ? '1' : '0');
  assert.ok(await isLoginPage(await call(env, P + '/', { cookie: bad })));
  assert.deepEqual(content(assetCalls), []);
});
test('cookie rejected: tampered exp (signature for another exp)', async () => {
  const { env } = makeEnv();
  const e = ENTRIES()[0];
  const exp = now() + DAY;
  const c = `${e.name}.${exp + 1000}.${hmac(e.hash, `session|${e.name}|${exp}`)}`;
  assert.ok(await isLoginPage(await call(env, P + '/', { cookie: c })));
});
test('cookie rejected: expired exp (even with a correct signature)', async () => {
  const { env } = makeEnv();
  const c = cookieFor(ENTRIES()[0], now() - 10);
  assert.ok(await isLoginPage(await call(env, P + '/', { cookie: c })));
});
test('cookie rejected: unknown name', async () => {
  const { env } = makeEnv();
  const ghost = entry('ghost', PW);
  assert.ok(await isLoginPage(await call(env, P + '/', { cookie: cookieFor(ghost) })));
});
test('cookie rejected: entry whose until is in the past', async () => {
  const e = entry('old', PW, { until: '2020-01-01' });
  const { env } = makeEnv({ entries: [e, ...ENTRIES()] });
  assert.ok(await isLoginPage(await call(env, P + '/', { cookie: cookieFor(e) })));
});
test('cookie rejected: signed before the password changed (same name, new salt/hash)', async () => {
  const oldE = entry('bibliocafe', PW);
  const newE = { ...entry('bibliocafe', 'a-brand-new-password'), salt: 'new-salt' };
  newE.hash = sha(newE.salt + 'a-brand-new-password');
  const { env } = makeEnv({ entries: [newE, ...ENTRIES().slice(1)] });
  assert.ok(await isLoginPage(await call(env, P + '/', { cookie: cookieFor(oldE) })));
  assert.equal(await (await call(env, P + '/', { cookie: cookieFor(newE) })).text(), 'ASSET /index.html');
});
test('cookie rejected: malformed values', async () => {
  const { env } = makeEnv();
  for (const c of ['bibliocafe', 'bibliocafe.abc.def', 'bibliocafe..', '..', 'bibliocafe.9999999999']) {
    assert.ok(await isLoginPage(await call(env, P + '/', { cookie: c })), c);
  }
});

// 4
test('login with right password: 303, secure cookie, next honoured, cookie works', async () => {
  const { env } = makeEnv();
  const res = await login(env, PW, P + '/es/1.html');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('Location'), P + '/es/1.html');
  const sc = res.headers.get('Set-Cookie');
  assert.match(sc, /^ain_session=bibliocafe\.\d+\.[0-9a-f]{16}\.[0-9a-f]{64};/);
  assert.match(sc, /Path=\/ai-and-narrative;/);
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /Secure/);
  assert.match(sc, /SameSite=Lax/);
  const next = await call(env, P + '/es/1.html', { cookie: setCookieValue(res) });
  assert.equal(await next.text(), 'ASSET /es/1.html');
});
test('two logins with the same password get different cookies (devices stay distinct)', async () => {
  const until = new Date(Date.now() + 30 * DAY * 1000).toISOString().slice(0, 10);
  const e = entry('capped', PW, { until, sessionDays: 400 }); // exp capped by until: same for everyone
  const { env } = makeEnv({ entries: [e] });
  const a = setCookieValue(await login(env, PW)), b = setCookieValue(await login(env, PW));
  assert.notEqual(a, b);
  assert.equal(a.split('.')[1], b.split('.')[1]);
  for (const c of [a, b]) assert.equal(await (await call(env, P + '/', { cookie: c })).text(), 'ASSET /index.html');
});
test('cookie rejected: nonce tampered (signature covers it)', async () => {
  const { env } = makeEnv();
  const c = setCookieValue(await login(env, PW)).split('.');
  c[2] = c[2] === '0'.repeat(16) ? '1'.repeat(16) : '0'.repeat(16);
  assert.ok(await isLoginPage(await call(env, P + '/', { cookie: c.join('.') })));
});
test('legacy cookie without nonce: still accepted, swapped for a nonce cookie with the same exp', async () => {
  const { env } = makeEnv();
  const exp = now() + DAY;
  const res = await call(env, P + '/', { cookie: cookieFor(ENTRIES()[0], exp) });
  assert.equal(await res.text(), 'ASSET /index.html');
  const c = setCookieValue(res);
  assert.match(c, /^bibliocafe\.\d+\.[0-9a-f]{16}\.[0-9a-f]{64}$/);
  assert.equal(Number(c.split('.')[1]), exp);
  assert.equal(await (await call(env, P + '/', { cookie: c })).text(), 'ASSET /index.html');
  // A current cookie is not re-issued.
  assert.equal((await call(env, P + '/', { cookie: c })).headers.get('Set-Cookie'), null);
});
test('login tolerates spaces around the password', async () => {
  const { env } = makeEnv();
  const res = await login(env, '  ' + PW + ' ');
  assert.equal(res.status, 303);
  assert.ok(setCookieValue(res));
});
test('login with an expired entry fails', async () => {
  const e = entry('old', PW, { until: '2020-01-01' });
  const { env } = makeEnv({ entries: [e] });
  assert.equal((await login(env, PW)).status, 401);
});
test('session cookie never outlives until', async () => {
  const until = new Date(Date.now() + 2 * DAY * 1000).toISOString().slice(0, 10);
  const e = entry('short', PW, { until, sessionDays: 400 });
  const { env } = makeEnv({ entries: [e] });
  const res = await login(env, PW);
  const maxAge = Number(/Max-Age=(\d+)/.exec(res.headers.get('Set-Cookie'))[1]);
  assert.ok(maxAge > 0 && maxAge <= 4 * DAY, String(maxAge));
});

// 5
test('wrong password: 401 with error, no cookie; lockout after 30 failures per IP', async () => {
  const { env } = makeEnv();
  const ip = '203.0.113.7';
  const first = await login(env, 'nope', P + '/', ip);
  assert.equal(first.status, 401);
  assert.equal(first.headers.get('Set-Cookie'), null);
  assert.match(await first.text(), /class="err"/);
  for (let i = 1; i < 30; i++) assert.equal((await login(env, 'nope', P + '/', ip)).status, 401);
  // 30 failures recorded: even the right password is refused now.
  const locked = await login(env, PW, P + '/', ip);
  assert.equal(locked.status, 429);
  assert.equal(locked.headers.get('Set-Cookie'), null);
  // A different IP is unaffected.
  assert.equal((await login(env, PW, P + '/', '203.0.113.8')).status, 303);
});
test('lockout also blocks magic links', async () => {
  const { env } = makeEnv();
  const ip = '203.0.113.9';
  for (let i = 0; i < 30; i++) await login(env, 'nope', P + '/', ip);
  const res = await call(env, P + '/?k=' + magicFor(ENTRIES()[0]), { ip });
  assert.equal(res.status, 429);
});
test('29 failures do not lock out', async () => {
  const { env } = makeEnv();
  const ip = '203.0.113.10';
  for (let i = 0; i < 29; i++) await login(env, 'nope', P + '/', ip);
  assert.equal((await login(env, PW, P + '/', ip)).status, 303);
});

// 6
test('open-redirect guard: foreign next values fall back to the workshop root', async () => {
  const { env } = makeEnv();
  for (const next of ['//evil.com', 'https://evil.com', '/elsewhere', '/ai-and-narrativeX/', '', '/ai-and-narrative']) {
    const res = await login(env, PW, next);
    assert.equal(res.status, 303, next);
    assert.equal(res.headers.get('Location'), P + '/', next);
  }
});
test('the next field is HTML-escaped in the login page', async () => {
  const { env } = makeEnv();
  // ' and & survive URL parsing raw in a path, so this fails if esc() is removed.
  const html = await (await call(env, P + "/a'b&c")).text();
  assert.ok(html.includes('value="/ai-and-narrative/a&#39;b&amp;c"'));
});

// 7
test('magic link: valid k redirects to the same URL without k and sets cookie', async () => {
  const { env } = makeEnv();
  const res = await call(env, P + '/es/2.html?a=1&k=' + magicFor(ENTRIES()[0]));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('Location'), P + '/es/2.html?a=1');
  const c = setCookieValue(res);
  assert.ok(c.startsWith('bibliocafe.'));
  assert.equal(await (await call(env, P + '/', { cookie: c })).text(), 'ASSET /index.html');
});
test('magic link: invalid k gives 401, no cookie', async () => {
  const { env } = makeEnv();
  const e = ENTRIES()[0];
  for (const k of ['bibliocafe.deadbeef', 'bibliocafe', 'nobody.' + hmac(e.hash, 'magic|nobody'), '', magicFor({ ...e, hash: 'other' })]) {
    const res = await call(env, P + '/?k=' + k);
    assert.equal(res.status, 401, k);
    assert.equal(res.headers.get('Set-Cookie'), null);
  }
});
test('magic link dies when the password changes or until passes', async () => {
  const e = ENTRIES()[0];
  const changed = { ...e, hash: sha('x' + 'new') };
  assert.equal((await call(makeEnv({ entries: [changed] }).env, P + '/?k=' + magicFor(e))).status, 401);
  const expired = { ...e, until: '2020-01-01' };
  assert.equal((await call(makeEnv({ entries: [expired] }).env, P + '/?k=' + magicFor(expired))).status, 401);
});

// 8
test('admin is hidden from non-owners in every spelling', async () => {
  const { env, assetCalls } = makeEnv();
  const c = cookieFor(ENTRIES()[0]);
  for (const p of ['/admin/', '/admin.html', '/%61dmin/', '/ADMIN/', '/admin/data', '/admin', '/Admin.html', '/x/../admin/', '//admin/', '/%41dmin/data']) {
    const res = await call(env, P + p, { cookie: c });
    assert.equal(res.status, 404, p);
  }
  assert.ok(!assetCalls.some(p => /admin/i.test(p)), assetCalls.join());
});
test('admin without any cookie never reveals the panel', async () => {
  const { env, assetCalls } = makeEnv();
  assert.ok(await isLoginPage(await call(env, P + '/admin/')));
  assert.equal((await call(env, P + '/admin/data')).status, 200); // login page, not data
  assert.deepEqual(content(assetCalls), []);
});
test('owner: /admin/ serves admin.html and /admin/data returns JSON (dbMissing without DB)', async () => {
  const { env, assetCalls } = makeEnv();
  const c = cookieFor(ENTRIES()[1]);
  const page = await call(env, P + '/admin/', { cookie: c });
  assert.equal(await page.text(), 'ASSET /admin.html');
  assert.equal(await (await call(env, P + '/admin.html', { cookie: c })).text(), 'ASSET /admin.html');
  assert.deepEqual(assetCalls, ['/admin.html', '/admin.html']);
  const data = await call(env, P + '/admin/data', { cookie: c });
  assert.equal(data.status, 200);
  assert.match(data.headers.get('Content-Type'), /application\/json/);
  const j = await data.json();
  assert.equal(j.dbMissing, true);
  assert.deepEqual(j.passwords.map(p => p.name), ['bibliocafe', 'hugo']);
  assert.equal((await call(env, P + '/admin', { cookie: c })).status, 301);
  assert.equal((await call(env, P + '/admin/other', { cookie: c })).status, 404);
});

// 9
test('nothing under site/ is public, tokens.css included', async () => {
  const { env, assetCalls } = makeEnv();
  for (const p of ['/tokens.css', '/shared.css', '/es/1.html']) {
    assert.ok(await isLoginPage(await call(env, P + p)), p);
    assert.ok(await isLoginPage(await call(env, P + p, { method: 'HEAD' })), 'HEAD ' + p);
  }
  assert.deepEqual(content(assetCalls), []);
});

// 10
test('hardening headers on login page, asset, redirect, 404 and 401', async () => {
  const { env } = makeEnv();
  const c = cookieFor(ENTRIES()[0]);
  const responses = {
    login: await call(env, P + '/'),
    asset: await call(env, P + '/', { cookie: c }),
    publicAsset: await call(env, P + '/tokens.css'),
    redirect303: await login(env, PW),
    redirect301: await call(env, P),
    notFoundOutside: await call(env, '/other'),
    notFoundAdmin: await call(env, P + '/admin/', { cookie: c }),
    badLogin: await login(env, 'nope'),
    beacon401: await call(env, P + '/_r', { method: 'POST', body: '{}' }),
    noAccess: await call(makeEnv({ access: '' }).env, P + '/'),
  };
  for (const [name, res] of Object.entries(responses)) {
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store', name);
    assert.match(res.headers.get('X-Robots-Tag'), /noindex/, name);
    assert.equal(res.headers.get('X-Frame-Options'), 'DENY', name);
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff', name);
    assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer', name);
  }
});

// 11
test('/ai-and-narrative without slash redirects 301, keeping the query', async () => {
  const { env } = makeEnv();
  const res = await call(env, P + '?x=1');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('Location'), ORIGIN + P + '/?x=1');
});
test('paths outside the prefix are 404', async () => {
  const { env, assetCalls } = makeEnv();
  assert.equal((await call(env, '/')).status, 404);
  assert.equal((await call(env, '/ai-and-narrativeX/')).status, 404);
  assert.deepEqual(content(assetCalls), []);
});
test('empty, missing or invalid ACCESS gives 500 (never open)', async () => {
  for (const access of ['', '[]', 'not json', '{"a":1}', '[{"name":"BAD NAME","salt":"s","hash":"h"}]', '[{"name":"x"}]']) {
    const { env, assetCalls } = makeEnv({ access });
    const res = await call(env, P + '/');
    assert.equal(res.status, 500, JSON.stringify(access));
    assert.deepEqual(content(assetCalls), []);
  }
  const { env } = makeEnv();
  delete env.ACCESS;
  assert.equal((await call(env, P + '/')).status, 500);
});

// 12
test('logout clears the cookie', async () => {
  const { env } = makeEnv();
  const res = await call(env, P + '/logout', { cookie: cookieFor(ENTRIES()[0]) });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('Location'), P + '/');
  const sc = res.headers.get('Set-Cookie');
  assert.match(sc, /^ain_session=;/);
  assert.match(sc, /Max-Age=0/);
});

// 13
test('beacon /_r: 401 without cookie, 400 on bad body, 204 on good body, 405 on GET', async () => {
  const { env } = makeEnv();
  const c = cookieFor(ENTRIES()[0]);
  const post = (body, cookie) => call(env, P + '/_r', { method: 'POST', cookie, body });
  const good = JSON.stringify({ page: '3', view: 'intro-1', idx: 2 });
  assert.equal((await post(good)).status, 401);
  assert.equal((await post('not json', c)).status, 400);
  for (const bad of [
    { page: 'x', view: 'a', idx: 0 }, { page: '3', view: 'A B', idx: 0 }, { page: '3', view: 'a', idx: -1 },
    { page: '3', view: 'a', idx: 51 }, { page: '3', view: 'a', idx: 1.5 }, { page: '123', view: 'a', idx: 0 }, null,
  ]) assert.equal((await post(JSON.stringify(bad), c)).status, 400, JSON.stringify(bad));
  assert.equal((await post(good, c)).status, 204);
  assert.equal((await post(JSON.stringify({ page: 'index', view: 'a', idx: 0 }), c)).status, 204);
  assert.equal((await call(env, P + '/_r', { cookie: c })).status, 405);
});

// Stats: owner events never recorded, others are.
test('stats: owner visits are not logged, attendee visits are', async () => {
  const rows = [];
  const db = { prepare: sql => ({ bind: (...a) => ({ run: async () => { rows.push({ sql, a }); }, all: async () => ({ results: [] }) }) }) };
  const { env } = makeEnv({ db });
  await call(env, P + '/', { cookie: cookieFor(ENTRIES()[1]) });
  assert.equal(rows.filter(r => r.sql.includes('INTO events')).length, 0);
  await call(env, P + '/', { cookie: cookieFor(ENTRIES()[0]) });
  assert.equal(rows.filter(r => r.sql.includes('INTO events')).length, 1);
});
test('stats: a failing DB or KV never breaks the gate (fail open)', async () => {
  const boom = () => { throw new Error('down'); };
  const { env } = makeEnv({ db: { prepare: boom } });
  env.RL = { get: boom, put: boom };
  assert.equal((await login(env, PW)).status, 303);
  assert.equal((await login(env, 'nope')).status, 401);
});

test('stats: published sessions come from the landing tiles, dates from D1 or pre-D1 history', async () => {
  const landing = '<a class="tile" data-href="1.html"></a><a data-href="2.html"></a><a data-href="3.html"></a><a class="tile soon"></a>';
  const firstViews = [{ page: '2', d: '2026-11-26' }, { page: '3', d: '2026-11-29' }, { page: '5', d: '2026-11-29' }];
  const db = { prepare: sql => ({ bind: () => ({
    run: async () => {},
    all: async () => ({ results: sql.includes('MIN(day) AS d') ? firstViews : [] }),
  }) }) };
  const owner = cookieFor(ENTRIES()[1]);
  const withLanding = env => { env.ASSETS = { fetch: req => new Response(new URL(req.url).pathname === '/index.html' ? landing : '') }; return env; };

  const j = await (await call(withLanding(makeEnv({ db }).env), P + '/admin/data', { cookie: owner })).json();
  assert.equal(j.dbMissing, undefined);
  // 4 is "coming soon" (no data-href); 5 was opened early by URL but isn't on the landing; 2 keeps its pre-D1 day.
  assert.deepEqual(j.sessions, [{ id: 1, published: '2026-11-21' }, { id: 2, published: '2026-11-25' }, { id: 3, published: '2026-11-29' }]);
  assert.deepEqual(j.sessionReads.map(r => r.id), [1, 2, 3]);
  assert.deepEqual(j.reading.map(r => r.id), [1, 2, 3]);
  assert.equal(j.kpi.lastSession.id, 3);
  assert.equal(j.kpi.lastSession.prevId, 2);

  const nodb = await (await call(withLanding(makeEnv().env), P + '/admin/data', { cookie: owner })).json();
  assert.equal(nodb.dbMissing, true);
  assert.deepEqual(nodb.sessions, [{ id: 1, published: '2026-11-21' }, { id: 2, published: '2026-11-25' }, { id: 3, published: null }]);
});
