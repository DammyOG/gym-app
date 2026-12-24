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

test('Claude: off until switched on, capped by day, and only fixed fields come back', async () => {
  const seen = [];
  let reply = async () => 'Sure: {"sore":["shoulder","<b>"],"min":25,"place":"mars","tired":"yes","swap":[1,9],"drop":[],"stop":null,"extra":1}';
  const s = await start({ aiDaily: 3, ask: async (...a) => { seen.push(a); return reply(); } });
  const { token } = (await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' })).body;
  const other = (await s.call('POST', '/signup', { username: 'friend', password: 'correct horse' })).body.token;
  const say = (t = token, body = { text: "shoulder's sore, 25 min", names: ['Bench', 'Fly'], now: { sore: ['knee'] } }) => s.call('POST', '/ai/say', body, t);
  assert.equal((await say(null)).status, 401);
  assert.equal((await say()).body.error, 'ai_off');
  assert.equal(seen.length, 0, 'nobody reaches Claude before that');
  s.app.db.prepare("INSERT INTO ai (user_id) SELECT id FROM users WHERE username = 'dami'").run();
  assert.equal((await say(token, { text: '  ' })).status, 400);
  const r = await say();
  assert.deepEqual(r.body.say, { sore: ['shoulder'], min: 25, place: null, dbMax: null, tired: false, rack: false, swap: [1], drop: [], stop: null });
  assert.equal(seen[0][0], 'haiku'); assert.match(seen[0][2], /1\. Fly/); assert.match(seen[0][2], /"knee"/);
  reply = async () => 'no idea'; assert.equal((await say()).status, 502);
  reply = async () => { throw new Error('took too long'); }; assert.equal((await say()).body.error, 'ai_failed');
  assert.equal((await say()).body.error, 'ai_limit');
  assert.equal((await say(other)).body.error, 'ai_off');
  s.tick(24 * 3600e3);
  reply = async () => '{"stop":"chest"}'; assert.equal((await say()).body.say.stop, 'chest');
  await s.stop();
});

test('Claude is started with no tools, and its output is read safely', async () => {
  const { claudeArgs, claudeRunner, readResult } = await import('./ai.mjs');
  const args = claudeArgs('haiku', 'sys');
  assert.equal(args[args.indexOf('--tools') + 1], ''); assert.ok(args.includes('--strict-mcp-config'));
  assert.deepEqual(readResult('{"type":"result","subtype":"success","is_error":false,"result":"hi"}'), { text: 'hi' });
  assert.deepEqual(readResult('{"type":"result","subtype":"success","is_error":true,"result":"Usage limit"}'), { error: 'Usage limit' });
  assert.deepEqual(readResult('nope'), { error: 'unreadable' });
  const { writeFileSync, chmodSync, mkdtempSync: mk } = await import('node:fs');
  const dir = mk(join(tmpdir(), 'rep-cli-')), bin = join(dir, 'claude');
  writeFileSync(bin, `#!${process.execPath}\nlet i='';process.stdin.on('data',c=>i+=c).on('end',()=>{if(i==='slow')return setTimeout(()=>{},9e3);console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:i.toUpperCase()+(process.env.SECRET_THING||'')}))})\n`);
  chmodSync(bin, 0o755); process.env.SECRET_THING = 'leak';
  const ask = claudeRunner({ bin, timeoutMs: 1500 });
  assert.equal(await ask('haiku', 's', 'hello'), 'HELLO', 'the server\'s other settings do not reach it');
  await assert.rejects(ask('haiku', 's', 'slow'), /took too long/);
  await assert.rejects(claudeRunner({ bin: join(dir, 'missing') })('haiku', 's', 'x'), /not found/);
});

test('a gym photo: only signed-in accounts with Claude on, only a JPEG, only known items back', async () => {
  const seen = [];
  const s = await start({ ask: async (...a) => { seen.push(a); return '{"items":[{"id":"db","sure":true,"x":20,"y":64.4},{"id":"cable","x":900},{"id":"sauna","sure":true},{"id":"db"}],"dbMax":50}'; } });
  const { token } = (await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' })).body;
  const image = '/9j/' + 'A'.repeat(900_000);
  assert.equal((await s.call('POST', '/ai/gym', { image })).status, 413, 'strangers cannot send big files');
  assert.equal((await s.call('POST', '/ai/gym', { image }, token)).body.error, 'ai_off');
  s.app.db.prepare('INSERT INTO ai (user_id) SELECT id FROM users').run();
  assert.equal((await s.call('POST', '/ai/gym', { image: 'iVBORw0KGgo' + 'A'.repeat(200) }, token)).status, 400, 'not a JPEG');
  assert.equal((await s.call('POST', '/ai/gym', { image: '/9j/' + 'A'.repeat(1_600_000) }, token)).status, 413);
  const r = await s.call('POST', '/ai/gym', { image }, token);
  assert.deepEqual(r.body.gym, { items: [{ id: 'db', sure: true, x: 20, y: 64 }, { id: 'cable', sure: false, x: null, y: null }], dbMax: 50 });
  assert.equal(seen.length, 1); assert.equal(seen[0][0], 'sonnet'); assert.equal(seen[0][3], image);
  await s.stop();
});

test('a photo reaches the Claude command as a picture, and the server and app share one list of items', async () => {
  const { claudeArgs, claudeRunner, readResult, GYM_SYSTEM } = await import('./ai.mjs');
  assert.ok(claudeArgs('sonnet', 's', true).includes('stream-json')); assert.ok(!claudeArgs('haiku', 's').includes('stream-json'));
  assert.deepEqual(readResult('{"type":"system"}\n{"type":"assistant","message":{}}\n{"type":"result","subtype":"success","is_error":false,"result":"hi"}\n'), { text: 'hi' });
  const { writeFileSync, chmodSync, mkdtempSync: mk } = await import('node:fs');
  const dir = mk(join(tmpdir(), 'rep-cli-')), bin = join(dir, 'claude');
  writeFileSync(bin, `#!${process.execPath}\nlet i='';process.stdin.on('data',c=>i+=c).on('end',()=>{const c=JSON.parse(i).message.content;console.log('{"type":"system"}');console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:c.map(x=>x.type+':'+(x.text||x.source.media_type+x.source.data)).join(' ')}))})\n`);
  chmodSync(bin, 0o755);
  assert.equal(await claudeRunner({ bin })('sonnet', 's', 'look', '/9j/AA'), 'image:image/jpeg/9j/AA text:look');
  const { createRequire } = await import('node:module'), { GYM_ITEMS } = createRequire(import.meta.url)('../gym.js');
  assert.deepEqual([...GYM_SYSTEM.matchAll(/"(\w+)" = /g)].map((m) => m[1]).sort(), GYM_ITEMS.map((x) => x[0]).sort());
});

test('a stuck lift: known clues in, a known cause and a checked write-up back', async () => {
  let answer = { lead: 'gap', story: 'You bench every 9 days now, not every 5 — that is most likely it.', sleep: 'short', sore: ['shoulder', 'soul'], stop: null };
  const seen = [], s = await start({ ask: async (...a) => { seen.push(a); return `Sure: ${JSON.stringify(answer)}`; } });
  const { token } = (await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' })).body;
  s.app.db.prepare('INSERT INTO ai (user_id) SELECT id FROM users').run();
  const body = { lift: 'Bench Press', weeks: 5, best: '155 lbs for 9', clues: [{ k: 'gap', t: 'Longer gaps', d: 'Every 5 days, now every 9.' }, { k: 'made-up', t: 'x', d: 'y' }], clear: ['Sleep: fine'], note: '' };
  assert.equal((await s.call('POST', '/ai/stuck', { ...body, clues: [] }, token)).status, 400);
  const go = async (b = body) => (await s.call('POST', '/ai/stuck', b, token)).body.case;
  assert.deepEqual(await go(), { lead: 'gap', story: 'You bench every 9 days now, not every 5, that is most likely it.', sleep: null, food: null, sore: [], stop: null }, 'nothing about sleep or pain unless they wrote it');
  assert.equal(seen[0][0], 'sonnet'); assert.ok(!seen[0][2].includes('made-up'));
  const noted = await go({ ...body, note: 'not sleeping, shoulder is sore' }); assert.equal(noted.sleep, 'short'); assert.deepEqual(noted.sore, ['shoulder']);
  answer = { lead: 'helper', story: 'Try 185 lbs next week.' };
  assert.deepEqual(await go(), { lead: null, story: '', sleep: null, food: null, sore: [], stop: null }, 'a number or a cause that was not in the case is dropped');
  await s.stop();
});

test('a month in review: words for the slides asked, each one checked', async () => {
  let answer = {};
  const s = await start({ ask: async () => JSON.stringify(answer) });
  const { token } = (await s.call('POST', '/signup', { username: 'dami', password: 'correct horse' })).body;
  s.app.db.prepare('INSERT INTO ai (user_id) SELECT id FROM users').run();
  const body = { month: 'November', slides: [{ id: 'days', plain: 'You showed up 12 times.', facts: { training_days: 12, longest_break_days: 4 } }, { id: 'lbs', plain: 'x', facts: { pounds_moved: 104000 } }, { id: 'best', plain: 'x', facts: { set: '205 lbs for 8' } }, { id: 'evil', plain: 'x' }] };
  assert.equal((await s.call('POST', '/ai/story', { month: 'November', slides: [] }, token)).status, 400);
  answer = { days: { t: 'Twelve days, 12 workouts', p: 'One 4 day break — then right back.' }, lbs: { t: '104,000 pounds later', p: 'The floor asked for a break.' }, best: { t: 'Go for 225 next', p: 'You can.' }, evil: { t: 'a', p: 'b' } };
  assert.deepEqual((await s.call('POST', '/ai/story', body, token)).body.words, { days: { t: 'Twelve days, 12 workouts', p: 'One 4 day break, then right back.' }, lbs: { t: '104,000 pounds later', p: 'The floor asked for a break.' } }, 'a made-up number and an unknown slide are left out');
  answer = { days: { t: 'Leaner already', p: 'All that fat is gone.' }, best: { t: 'one two three four five six seven eight nine ten eleven twelve thirteen', p: 'x' } };
  assert.deepEqual((await s.call('POST', '/ai/story', body, token)).body.words, {}, 'nothing about bodies, nothing too long');
  await s.stop();
});
