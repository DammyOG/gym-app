// Run: node --test server/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './server.mjs';

async function start(opts = {}) {
  let t = 1_700_000_000_000;
  const app = createApp({ dir: mkdtempSync(join(tmpdir(), 'rep-')), origins: ['https://rep.example'], now: () => t, ...opts });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token, headers = {}) => {
    const r = await fetch(base + path, { method, body: body ? JSON.stringify(body) : undefined,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...headers } });
    return { status: r.status, headers: r.headers, body: r.status === 204 ? null : await r.json() };
  };
  return { call, app, tick: (ms) => { t += ms; }, stop: () => new Promise((r) => { server.close(() => { app.close(); r(); }); server.closeAllConnections(); }) };
}

test('sign up, sign in, and each person only sees their own data', async () => {
  const s = await start();
  const a = await s.call('POST', '/signup', { username: 'Dami', password: 'correct horse' });
  assert.equal(a.status, 201); assert.equal(a.body.username, 'dami');
  const b = await s.call('POST', '/signup', { username: 'friend', password: 'another pass' });
  assert.equal((await s.call('GET', '/data', null, a.body.token)).body.rev, 0);
  assert.equal((await s.call('PUT', '/data', { baseRev: 0, data: { workouts: [1] } }, a.body.token)).body.rev, 1);
  assert.deepEqual((await s.call('GET', '/data', null, a.body.token)).body.data, { workouts: [1] });
  assert.equal((await s.call('GET', '/data', null, b.body.token)).body.data, null);
  const again = await s.call('POST', '/login', { username: 'dami', password: 'correct horse' });
  assert.equal(again.status, 200);
  assert.deepEqual((await s.call('GET', '/data', null, again.body.token)).body.data, { workouts: [1] });
  assert.equal((await s.call('GET', '/data')).status, 401);
  assert.equal((await s.call('GET', '/data', null, 'x'.repeat(43))).status, 401);
  await s.stop();
});

test('a stale save is refused and handed the newer copy', async () => {
  const s = await start();
  const { token } = (await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' })).body;
  await s.call('PUT', '/data', { baseRev: 0, data: { v: 'phone' } }, token);
  const late = await s.call('PUT', '/data', { baseRev: 0, data: { v: 'tablet' } }, token);
  assert.equal(late.status, 409); assert.equal(late.body.rev, 1); assert.deepEqual(late.body.data, { v: 'phone' });
  assert.equal((await s.call('PUT', '/data', { baseRev: 1, data: { v: 'merged' } }, token)).body.rev, 2);
  await s.stop();
});

test('bad sign-ups and wrong passwords', async () => {
  const s = await start();
  assert.equal((await s.call('POST', '/signup', { username: 'ab', password: 'long enough' })).body.error, 'bad_username');
  assert.equal((await s.call('POST', '/signup', { username: 'dami', password: 'short' })).body.error, 'bad_password');
  await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' });
  assert.equal((await s.call('POST', '/signup', { username: 'DAMI', password: 'correct horse' }, null, { 'x-forwarded-for': '9.9.9.9' })).body.error, 'taken');
  assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'nope nope' })).status, 401);
  assert.equal((await s.call('POST', '/login', { username: 'nobody', password: 'nope nope' })).status, 401);
  await s.stop();
});

test('attempt limits: wrong passwords and new accounts', async () => {
  const s = await start();
  await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' });
  for (let i = 0; i < 8; i++) assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'wrong guess' }, null, { 'x-forwarded-for': `1.1.1.${i}` })).status, 401);
  assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'correct horse' }, null, { 'x-forwarded-for': '2.2.2.2' })).status, 429);
  s.tick(16 * 60 * 1000);
  assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'correct horse' }, null, { 'x-forwarded-for': '2.2.2.2' })).status, 200);
  const from = { 'x-forwarded-for': '5.5.5.5' };
  for (const n of ['one', 'two', 'three']) assert.equal((await s.call('POST', '/signup', { username: `user-${n}`, password: 'long enough' }, null, from)).status, 201);
  assert.equal((await s.call('POST', '/signup', { username: 'user-four', password: 'long enough' }, null, from)).status, 429);
  await s.stop();
});

test('the account cap, and closing sign-ups', async () => {
  const s = await start({ maxUsers: 1 });
  assert.equal((await s.call('GET', '/health')).body.signups, true);
  await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' });
  assert.equal((await s.call('POST', '/signup', { username: 'friend', password: 'correct horse' })).body.error, 'full');
  assert.equal((await s.call('GET', '/health')).body.signups, false);
  await s.stop();
  const c = await start();
  c.app.db.prepare("INSERT INTO settings (key, value) VALUES ('signups', 'closed')").run();
  assert.equal((await c.call('POST', '/signup', { username: 'friend', password: 'correct horse' })).body.error, 'signups_closed');
  await c.stop();
});

test('changing the password signs other devices out; deleting the account removes the data', async () => {
  const s = await start();
  const phone = (await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' })).body.token;
  const tablet = (await s.call('POST', '/login', { username: 'dami', password: 'correct horse' })).body.token;
  await s.call('PUT', '/data', { baseRev: 0, data: { a: 1 } }, phone);
  assert.equal((await s.call('POST', '/password', { current: 'wrong one', next: 'brand new pass' }, phone)).status, 401);
  const changed = await s.call('POST', '/password', { current: 'correct horse', next: 'brand new pass' }, phone);
  assert.equal(changed.status, 200);
  assert.equal((await s.call('GET', '/data', null, tablet)).status, 401);
  assert.equal((await s.call('GET', '/data', null, changed.body.token)).body.rev, 1);
  assert.equal((await s.call('DELETE', '/account', { password: 'brand new pass' }, changed.body.token)).status, 200);
  assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'brand new pass' })).status, 401);
  await s.stop();
});

test('sessions end, oversize data is refused, only listed sites get browser access', async () => {
  const s = await start();
  const { token } = (await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' })).body;
  assert.equal((await s.call('PUT', '/data', { baseRev: 0, data: { big: 'x'.repeat(2.2 * 1024 * 1024) } }, token)).status, 413);
  assert.equal((await s.call('PUT', '/data', { baseRev: 0, data: [1, 2] }, token)).status, 400);
  const ok = await s.call('GET', '/health', null, null, { origin: 'https://rep.example' });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://rep.example');
  const no = await s.call('GET', '/health', null, null, { origin: 'https://evil.example' });
  assert.equal(no.status, 403); assert.equal(no.headers.get('access-control-allow-origin'), null);
  assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'correct horse' }, null, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.call('OPTIONS', '/data', null, null, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'correct horse' }, null, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await s.call('POST', '/login', { username: 'dami', password: 'x'.repeat(5000) })).status, 413);
  assert.equal((await s.call('POST', '/logout', null, token)).status, 200);
  assert.equal((await s.call('GET', '/data', null, token)).status, 401);
  const t2 = (await s.call('POST', '/login', { username: 'dami', password: 'correct horse' })).body.token;
  s.tick(181 * 86400e3);
  assert.equal((await s.call('GET', '/data', null, t2)).status, 401);
  await s.stop();
});

test('passwords are stored only as a salted scrypt hash, and session keys only as a hash', async () => {
  const s = await start();
  const a = (await s.call('POST', '/signup', { username: 'one', password: 'same password' })).body.token;
  await s.call('POST', '/signup', { username: 'two', password: 'same password' });
  const rows = s.app.db.prepare('SELECT salt, hash FROM users ORDER BY id').all();
  assert.equal(rows[0].salt.length, 16); assert.equal(rows[0].hash.length, 32);
  assert.notDeepEqual(rows[0].salt, rows[1].salt);
  assert.notDeepEqual(rows[0].hash, rows[1].hash, 'the same password gives different hashes');
  const { scryptSync } = await import('node:crypto');
  assert.deepEqual(Buffer.from(rows[0].hash), scryptSync('same password', rows[0].salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }));
  const dump = JSON.stringify(s.app.db.prepare('SELECT * FROM users').all().concat(s.app.db.prepare('SELECT * FROM sessions').all()), (k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : v));
  assert.ok(!dump.includes('same password') && !dump.includes(a));
  await s.stop();
});
