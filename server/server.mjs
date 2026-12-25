// Rep's sync server: user logins and one saved copy of each person's Rep data.
// Plain Node (22.5+), no packages. Data lives in one SQLite file.
//
//   node server/server.mjs
//
// Settings (environment):
//   PORT             4002
//   REP_DATA_DIR     ./data next to this file
//   ALLOWED_ORIGINS  comma-separated sites allowed to call it from a browser
//   MAX_USERS        50   (sign-up stops there; see admin.mjs to close it sooner)
//   CLAUDE_BIN       claude   the Claude Code command, for accounts with Claude switched on
//   AI_MODEL         haiku    the model that reads what people type
//   AI_PHOTO_MODEL   sonnet   the model that looks at photos of a gym
//   AI_WRITE_MODEL   sonnet   the model that writes up a stuck lift and your month
//   AI_DAILY         60   questions one account may ask Claude in a day
//
// Claude is off for every account until you switch it on: node server/admin.mjs ai <username> on
// It uses the Claude plan this machine is signed in to, so only switch it on for people you mean to pay for.
//
// It listens on this machine only (127.0.0.1). Whatever puts it on the
// internet (Tailscale Funnel, a reverse proxy) sits in front and passes the
// caller's address in X-Forwarded-For, which the attempt limits rely on.
import { createServer } from 'node:http';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { GYM_PROMPT, GYM_SYSTEM, SAY_SYSTEM, STORY_SYSTEM, STUCK_SYSTEM, claudeRunner, cleanGymAnswer, cleanPhoto, cleanSayAnswer, cleanSayAsk, cleanStoryAnswer, cleanStoryAsk, cleanStuckAnswer, cleanStuckAsk, readObject, sayPrompt, storyPrompt, stuckPrompt } from './ai.mjs';
import { readWorkouts, sayWorkouts } from './watch.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_DATA = 2 * 1024 * 1024;         // one person's saved data
const SESSION_DAYS = 180;
const USERNAME = /^[a-z0-9][a-z0-9_.-]{2,23}$/;

export function openDb(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  process.umask(0o077);                        // the database files are readable by this user only
  const db = new DatabaseSync(resolve(dir, 'rep.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt BLOB NOT NULL, hash BLOB NOT NULL,
      created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created INTEGER NOT NULL, seen INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS data (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      rev INTEGER NOT NULL, body TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ai (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL DEFAULT '', used INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS watch_keys (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      hash TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, seen INTEGER);
    CREATE TABLE IF NOT EXISTS watch (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL,
      start INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (user_id, id));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return db;
}

const kdf = (password, salt) => new Promise((res, rej) =>
  scrypt(password.normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
export async function hashPassword(password) {
  const salt = randomBytes(16);
  return { salt, hash: await kdf(password, salt) };
}
const sha = (s) => createHash('sha256').update(s).digest('hex');

// So many tries per key in a window; over that, wait.
export function limiter(max, windowMs, now = Date.now) {
  const hits = new Map();
  return {
    over(key) {
      const t = now(), list = (hits.get(key) || []).filter((x) => t - x < windowMs);
      hits.set(key, list);
      if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(k);
      return list.length >= max;
    },
    hit(key) { (hits.get(key) || hits.set(key, []).get(key)).push(now()); },
  };
}

// ask(model, system, prompt) runs Claude; tests pass their own.
export function createApp({ dir, origins = [], maxUsers = 50, now = Date.now, ask = claudeRunner({ dir }), aiModel = 'haiku', aiPhotoModel = 'sonnet', aiWriteModel = 'sonnet', aiDaily = 60 }) {
  const db = openDb(dir);
  const q = {
    user: db.prepare('SELECT * FROM users WHERE username = ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM users'),
    addUser: db.prepare('INSERT INTO users (username, salt, hash, created) VALUES (?, ?, ?, ?)'),
    addSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created, seen) VALUES (?, ?, ?, ?)'),
    session: db.prepare('SELECT s.user_id, s.seen, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'),
    touch: db.prepare('UPDATE sessions SET seen = ? WHERE token_hash = ?'),
    dropSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    dropSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    dropOld: db.prepare('DELETE FROM sessions WHERE seen < ?'),
    getData: db.prepare('SELECT rev, body, updated FROM data WHERE user_id = ?'),
    putData: db.prepare(`INSERT INTO data (user_id, rev, body, updated) VALUES (?, 1, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET rev = rev + 1, body = excluded.body, updated = excluded.updated`),
    setPass: db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?'),
    dropUser: db.prepare('DELETE FROM users WHERE id = ?'),
    ai: db.prepare('SELECT day, used FROM ai WHERE user_id = ?'),
    aiUse: db.prepare('UPDATE ai SET day = ?, used = ? WHERE user_id = ?'),
    watchKey: db.prepare('SELECT user_id FROM watch_keys WHERE hash = ?'),
    watchKeyOf: db.prepare('SELECT created, seen FROM watch_keys WHERE user_id = ?'),
    setWatchKey: db.prepare('INSERT OR REPLACE INTO watch_keys (user_id, hash, created, seen) VALUES (?, ?, ?, NULL)'),
    seeWatchKey: db.prepare('UPDATE watch_keys SET seen = ? WHERE user_id = ?'),
    dropWatchKey: db.prepare('DELETE FROM watch_keys WHERE user_id = ?'),
    watchOne: db.prepare('SELECT body FROM watch WHERE user_id = ? AND id = ?'),
    watchPut: db.prepare('INSERT OR REPLACE INTO watch (user_id, id, start, body) VALUES (?, ?, ?, ?)'),
    watchOld: db.prepare('DELETE FROM watch WHERE user_id = ? AND start < ?'),
    watchAll: db.prepare('SELECT body FROM watch WHERE user_id = ? AND start >= ? ORDER BY start DESC LIMIT 200'),
    setting: db.prepare('SELECT value FROM settings WHERE key = ?'),
  };
  const signupsOpen = () => q.setting.get('signups')?.value !== 'closed';
  const decoy = hashPassword('not a real password');   // same work for names that don't exist

  const signupLimit = limiter(3, 60 * 60 * 1000, now);       // new accounts per address per hour
  const loginIpLimit = limiter(20, 15 * 60 * 1000, now);     // wrong passwords per address
  const loginUserLimit = limiter(8, 15 * 60 * 1000, now);    // wrong passwords per username
  const requestLimit = limiter(240, 60 * 1000, now);         // everything, per address per minute

  const fail = (status, error, message) => ({ status, body: { error, message } });
  const newSession = (userId) => {
    const token = randomBytes(32).toString('base64url');
    q.addSession.run(sha(token), userId, now(), now());
    return token;
  };
  const whoami = (req) => {
    const m = /^Bearer ([A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization || '');
    if (!m) return null;
    const h = sha(m[1]), s = q.session.get(h);
    if (!s || now() - s.seen > SESSION_DAYS * 86400e3) return null;
    if (now() - s.seen > 3600e3) q.touch.run(now(), h);
    return { id: s.user_id, username: s.username, tokenHash: h };
  };
  const creds = (b) => {
    const username = String(b?.username ?? '').trim().toLowerCase(), password = String(b?.password ?? '');
    if (!USERNAME.test(username)) return { bad: fail(400, 'bad_username', 'Usernames are 3 to 24 characters: letters, numbers, dot, dash or underscore.') };
    if (password.length < 8 || password.length > 200) return { bad: fail(400, 'bad_password', 'Passwords need at least 8 characters.') };
    return { username, password };
  };

  // The iPhone shortcut's own key. It can hand in workouts and ask for today's run, and nothing else:
  // it can't read or change anything else saved here, so losing it doesn't lose the account.
  const watchUser = (body, ip) => {
    if (loginIpLimit.over(ip)) return { bad: fail(429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.') };
    const key = typeof body?.key === 'string' ? body.key.trim() : '', row = /^rw_[A-Za-z0-9_-]{32}$/.test(key) ? q.watchKey.get(sha(key)) : null;
    if (!row) { loginIpLimit.hit(ip); return { bad: fail(401, 'wrong_key', "Rep doesn't know this key. Make a new one in Rep, under Settings, Apple Watch.") }; }
    return { id: row.user_id };
  };

  // One question to Claude: signed in, switched on for this account, and under today's cap.
  // Only the account and what went wrong are ever logged, never what was asked or answered.
  const askClaude = async (req, what, model, system, prompt, photo) => {
    const me = whoami(req);
    if (!me) return { bad: fail(401, 'signed_out', 'Sign in again.') };
    const row = q.ai.get(me.id);
    if (!row) return { bad: fail(403, 'ai_off', 'Claude is not switched on for this account.') };
    const day = new Date(now()).toISOString().slice(0, 10), used = row.day === day ? row.used : 0;
    if (used >= aiDaily) return { bad: fail(429, 'ai_limit', 'That is all of today\'s questions for Claude. Rep still reads simple phrases.') };
    if (!prompt) return { bad: fail(400, 'bad_ask', 'Nothing to read.') };
    q.aiUse.run(day, used + 1, me.id);
    try { return { text: await ask(model, system, prompt, photo) }; }
    catch (e) {
      if (e.busy) return { bad: fail(503, 'ai_busy', 'Claude is busy. Try again in a moment.') };
      console.error(new Date().toISOString(), what, e.message);
      return { bad: fail(502, 'ai_failed', 'Claude did not answer.') };
    }
  };

  const routes = {
    // "My shoulder's sore, 25 minutes" as fields. See ai.mjs.
    'POST /ai/say': async (req, body) => {
      const asked = cleanSayAsk(body), { bad, text } = await askClaude(req, 'say', aiModel, SAY_SYSTEM, asked && sayPrompt(asked));
      if (bad) return bad;
      const o = readObject(text);
      return o ? { status: 200, body: { say: cleanSayAnswer(o, asked.names.length) } } : fail(502, 'ai_failed', 'Claude did not answer.');
    },

    'GET /health': async () => ({ status: 200, body: { ok: true, signups: signupsOpen() && q.count.get().n < maxUsers } }),

    // A photo of a gym as a list of equipment. The photo is held in memory for this one question only.
    'POST /ai/gym': async (req, body) => {
      const photo = cleanPhoto(body), { bad, text } = await askClaude(req, 'gym', aiPhotoModel, GYM_SYSTEM, photo && GYM_PROMPT, photo);
      if (bad) return bad;
      const o = readObject(text);
      return o ? { status: 200, body: { gym: cleanGymAnswer(o) } } : fail(502, 'ai_failed', 'Claude did not answer.');
    },

    // The clues about a stuck lift, weighed and written up. The app found them and writes the plan.
    'POST /ai/stuck': async (req, body) => {
      const asked = cleanStuckAsk(body), { bad, text } = await askClaude(req, 'stuck', aiWriteModel, STUCK_SYSTEM, asked && stuckPrompt(asked));
      if (bad) return bad;
      const o = readObject(text);
      return o ? { status: 200, body: { case: cleanStuckAnswer(o, asked) } } : fail(502, 'ai_failed', 'Claude did not answer.');
    },

    // The words for a month in review. The app counted the numbers and has plain words for every slide.
    'POST /ai/story': async (req, body) => {
      const asked = cleanStoryAsk(body), { bad, text } = await askClaude(req, 'story', aiWriteModel, STORY_SYSTEM, asked && storyPrompt(asked));
      if (bad) return bad;
      const o = readObject(text);
      return o ? { status: 200, body: { words: cleanStoryAnswer(o, asked) } } : fail(502, 'ai_failed', 'Claude did not answer.');
    },

    // Workouts from the iPhone shortcut. Sending the same ones again changes nothing, so it sends the last few every time.
    'POST /watch': async (req, body, ip) => {
      const { bad, id } = watchUser(body, ip);
      if (bad) return bad;
      const got = readWorkouts(body.workouts, now());
      let fresh = 0;
      for (const w of got.items) {
        const old = q.watchOne.get(id, w.id), was = old && JSON.parse(old.body);
        if (!old) fresh++;
        // A later send can fill in what was blank, but a blank never wipes what is known.
        q.watchPut.run(id, w.id, Date.parse(w.start), JSON.stringify({ ...was, ...w }));
      }
      q.watchOld.run(id, now() - 90 * 86400e3);
      if (got.items.length) q.seeWatchKey.run(now(), id);
      return { status: got.items.length ? 200 : 422, body: { got: got.items.length, fresh, message: sayWorkouts(got, fresh) } };
    },
    // Today's planned run, for a shortcut on the watch that starts it. The app leaves the days ahead in its saved data.
    'POST /watch/today': async (req, body, ip) => {
      const { bad, id } = watchUser(body, ip);
      if (bad) return bad;
      const d = q.getData.get(id), data = d ? JSON.parse(d.body) : {}, day = new Date(now()).toLocaleDateString('en-CA');
      const run = data.ahead?.[day], min = Number(run?.min || data.runPlan?.min);
      return { status: 200, body: { minutes: min > 0 && min < 300 ? Math.round(min) : 15, name: typeof run?.n === 'string' ? run.n.slice(0, 40) : 'Easy run' } };
    },
    'GET /watch': async (req) => {
      const me = whoami(req);
      if (!me) return fail(401, 'signed_out', 'Sign in again.');
      const k = q.watchKeyOf.get(me.id);
      return { status: 200, body: { key: !!k, seen: k?.seen ?? null, items: q.watchAll.all(me.id, now() - 30 * 86400e3).map((r) => JSON.parse(r.body)) } };
    },
    // A new key replaces the old one. It is shown once and kept only as a hash.
    'POST /watch/key': async (req) => {
      const me = whoami(req);
      if (!me) return fail(401, 'signed_out', 'Sign in again.');
      const key = 'rw_' + randomBytes(24).toString('base64url');
      q.setWatchKey.run(me.id, sha(key), now());
      return { status: 201, body: { key } };
    },
    'DELETE /watch/key': async (req) => {
      const me = whoami(req);
      if (!me) return fail(401, 'signed_out', 'Sign in again.');
      q.dropWatchKey.run(me.id);
      return { status: 200, body: { ok: true } };
    },

    'POST /signup': async (req, body, ip) => {
      if (!signupsOpen()) return fail(403, 'signups_closed', 'New accounts are closed right now. Ask Dami for one.');
      if (signupLimit.over(ip)) return fail(429, 'slow_down', 'Too many new accounts from here. Try again in an hour.');
      const c = creds(body);
      if (c.bad) return c.bad;
      if (q.count.get().n >= maxUsers) return fail(403, 'full', 'No more accounts can be made right now. Ask Dami.');
      if (q.user.get(c.username)) return fail(409, 'taken', 'That username is taken.');
      signupLimit.hit(ip);
      const { salt, hash } = await hashPassword(c.password);
      let id;
      try { id = q.addUser.run(c.username, salt, hash, now()).lastInsertRowid; }
      catch { return fail(409, 'taken', 'That username is taken.'); }
      return { status: 201, body: { token: newSession(id), username: c.username } };
    },

    'POST /login': async (req, body, ip) => {
      const username = String(body?.username ?? '').trim().toLowerCase(), password = String(body?.password ?? '');
      if (loginIpLimit.over(ip) || loginUserLimit.over(username)) return fail(429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.');
      const u = USERNAME.test(username) ? q.user.get(username) : null;
      const want = u || await decoy;
      const got = await kdf(password.slice(0, 200), want.salt);
      if (!u || !timingSafeEqual(got, Buffer.from(want.hash))) {
        loginIpLimit.hit(ip); loginUserLimit.hit(username);
        return fail(401, 'wrong', 'Wrong username or password.');
      }
      q.dropOld.run(now() - SESSION_DAYS * 86400e3);
      return { status: 200, body: { token: newSession(u.id), username: u.username } };
    },

    'POST /logout': async (req) => {
      const me = whoami(req);
      if (me) q.dropSession.run(me.tokenHash);
      return { status: 200, body: { ok: true } };
    },

    'GET /data': async (req) => {
      const me = whoami(req);
      if (!me) return fail(401, 'signed_out', 'Sign in again.');
      const d = q.getData.get(me.id);
      return { status: 200, body: d ? { rev: d.rev, updated: d.updated, data: JSON.parse(d.body) } : { rev: 0, updated: null, data: null } };
    },

    // Saves only if the caller has seen the latest copy (baseRev); otherwise it
    // gets that copy back to merge and try again, so two phones never overwrite each other.
    'PUT /data': async (req, body) => {
      const me = whoami(req);
      if (!me) return fail(401, 'signed_out', 'Sign in again.');
      const data = body?.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(400, 'bad_data', 'Nothing to save.');
      const d = q.getData.get(me.id), rev = d?.rev || 0;
      if (body.baseRev !== rev) return { status: 409, body: { error: 'stale', rev, updated: d?.updated ?? null, data: d ? JSON.parse(d.body) : null } };
      q.putData.run(me.id, JSON.stringify(data), now());
      return { status: 200, body: { rev: rev + 1 } };
    },

    'POST /password': async (req, body, ip) => {
      const me = whoami(req);
      if (!me) return fail(401, 'signed_out', 'Sign in again.');
      if (loginIpLimit.over(ip) || loginUserLimit.over(me.username)) return fail(429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.');
      const u = q.user.get(me.username), next = String(body?.next ?? '');
      if (!timingSafeEqual(await kdf(String(body?.current ?? '').slice(0, 200), u.salt), Buffer.from(u.hash))) {
        loginIpLimit.hit(ip); loginUserLimit.hit(me.username);
        return fail(401, 'wrong', 'That is not your current password.');
      }
      if (next.length < 8 || next.length > 200) return fail(400, 'bad_password', 'Passwords need at least 8 characters.');
      const { salt, hash } = await hashPassword(next);
      q.setPass.run(salt, hash, me.id);
      q.dropSessions.run(me.id);                       // signs out every other device
      return { status: 200, body: { token: newSession(me.id), username: me.username } };
    },

    'DELETE /account': async (req, body, ip) => {
      const me = whoami(req);
      if (!me) return fail(401, 'signed_out', 'Sign in again.');
      if (loginIpLimit.over(ip) || loginUserLimit.over(me.username)) return fail(429, 'slow_down', 'Too many tries. Wait 15 minutes and try again.');
      const u = q.user.get(me.username);
      if (!timingSafeEqual(await kdf(String(body?.password ?? '').slice(0, 200), u.salt), Buffer.from(u.hash))) {
        loginIpLimit.hit(ip); loginUserLimit.hit(me.username);
        return fail(401, 'wrong', 'Wrong password.');
      }
      q.dropUser.run(me.id);
      return { status: 200, body: { ok: true } };
    },
  };

  // Reads a JSON body up to max bytes. Past that it stops keeping the data but
  // lets the upload finish (within reason) so the caller gets a clear answer
  // instead of a dropped connection.
  const readBody = (req, max) => new Promise((res, rej) => {
    let size = 0, over = false; const parts = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { over = true; parts.length = 0; if (size > max * 4) req.destroy(); } else if (!over) parts.push(c);
    });
    req.on('end', () => {
      if (over) return rej(Object.assign(new Error('too big'), { status: 413 }));
      try { res(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : null); } catch { rej(Object.assign(new Error('bad json'), { status: 400 })); }
    });
    req.on('error', rej); req.on('close', () => { if (!req.complete) rej(Object.assign(new Error('gone'), { status: 400 })); });
  });

  async function handle(req, res) {
    const origin = req.headers.origin, path = new URL(req.url, 'http://x').pathname;
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
    if (origin && origins.includes(origin)) {
      Object.assign(headers, { 'access-control-allow-origin': origin, vary: 'Origin',
        'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-max-age': '86400' });
    }
    const send = (status, body) => { res.writeHead(status, headers); res.end(body === undefined ? '' : JSON.stringify(body)); };
    // A browser always says which site a cross-site call comes from. Sites not on the list are
    // turned away before anything runs, not just kept from reading the answer.
    if (origin && !origins.includes(origin)) return send(403, { error: 'origin', message: 'This site may not use the Rep sync server.' });
    if (req.method === 'OPTIONS') return send(204);
    // The proxy in front adds the caller's address last; anything before it was sent by the caller.
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').at(-1).trim();
    if (requestLimit.over(ip)) return send(429, { error: 'slow_down', message: 'Too many requests. Try again in a minute.' });
    requestLimit.hit(ip);
    const route = routes[`${req.method} ${path}`];
    if (!route) return send(404, { error: 'not_found' });
    const length = Number(req.headers['content-length'] || 0), max = path === '/data' ? MAX_DATA + 4096 : path === '/ai/gym' && whoami(req) ? 1_500_000 : path === '/ai/stuck' || path === '/ai/story' ? 12_000 : path === '/watch' ? 32_000 : 4096; // photos only from signed-in people
    if (length > max) return send(413, { error: 'too_big', message: 'That is more data than one account can hold.' });
    // JSON only: a plain web form on another site cannot send that without asking first.
    if (length && !/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(415, { error: 'not_json' });
    try {
      const body = req.method === 'GET' ? null : await readBody(req, max);
      const out = await route(req, body, ip);
      send(out.status, out.body);
    } catch (e) {
      if (e.status === 413) return send(413, { error: 'too_big', message: 'That is more data than one account can hold.' });
      if (e.status === 400) return send(400, { error: 'bad_json' });
      console.error(new Date().toISOString(), req.method, path, e);
      send(500, { error: 'server' });
    }
  }
  return { handle, db, close: () => db.close() };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT || 4002);
  const app = createApp({
    dir: process.env.REP_DATA_DIR || resolve(HERE, 'data'),
    origins: (process.env.ALLOWED_ORIGINS || 'https://dammyog.github.io,https://rep.dammyog.net').split(',').map((s) => s.trim()).filter(Boolean),
    maxUsers: Number(process.env.MAX_USERS || 50),
    ask: claudeRunner({ bin: process.env.CLAUDE_BIN || 'claude', dir: process.env.REP_DATA_DIR || resolve(HERE, 'data') }),
    aiModel: process.env.AI_MODEL || 'haiku', aiPhotoModel: process.env.AI_PHOTO_MODEL || 'sonnet', aiWriteModel: process.env.AI_WRITE_MODEL || 'sonnet', aiDaily: Number(process.env.AI_DAILY || 60),
  });
  const server = createServer(app.handle);
  server.requestTimeout = 30000; server.headersTimeout = 15000;
  server.listen(port, '127.0.0.1', () => console.log(`Rep sync listening on 127.0.0.1:${port}`));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => { app.close(); process.exit(0); }));
}
