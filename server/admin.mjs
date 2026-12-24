#!/usr/bin/env node
// Look after Rep's accounts from the machine the sync server runs on.
//
//   node server/admin.mjs users                 who has an account, and when they last synced
//   node server/admin.mjs signups closed|open   stop or allow new accounts from the app
//   node server/admin.mjs add <username>        make an account (asks for a password)
//   node server/admin.mjs password <username>   set a new password (asks for it), signs them out everywhere
//   node server/admin.mjs ai <username> on|off  let an account ask Claude (uses your Claude plan; off for everyone at first)
//   node server/admin.mjs remove <username>     delete an account and its data
//   node server/admin.mjs backup [folder]       save a dated copy of the database (default ../backups), keeping the last 30
import { dirname, resolve } from 'node:path';
import { mkdirSync, readdirSync, unlinkSync, statSync, chmodSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb, hashPassword } from './server.mjs';

const dir = process.env.REP_DATA_DIR || resolve(dirname(fileURLToPath(import.meta.url)), 'data');
const db = openDb(dir);
const [cmd, arg, arg2] = process.argv.slice(2);
const when = (t) => (t ? new Date(t).toLocaleString() : 'never');

// Reads a password from the terminal without showing it.
function askPassword(label) {
  return new Promise((res) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) { let s = ''; stdin.on('data', (c) => (s += c)).on('end', () => res(s.trim())); return; }
    stdout.write(label); stdin.setRawMode(true); stdin.resume();
    let s = '';
    stdin.on('data', function on(c) {
      for (const ch of c.toString('utf8')) {
        if (ch === '\r' || ch === '\n') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', on); stdout.write('\n'); return res(s); }
        if (ch === '\u0003') process.exit(1);
        if (ch === '\u007f') s = s.slice(0, -1); else s += ch;
      }
    });
  });
}
const user = (name) => {
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(String(name || '').toLowerCase());
  if (!u) { console.error(`No account called "${name}".`); process.exit(1); }
  return u;
};

if (cmd === 'users') {
  const rows = db.prepare(`SELECT u.username, u.created, d.updated, LENGTH(d.body) AS size,
    (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id) AS devices,
    (SELECT COUNT(*) FROM ai WHERE ai.user_id = u.id) AS ai
    FROM users u LEFT JOIN data d ON d.user_id = u.id ORDER BY u.created`).all();
  const open = db.prepare("SELECT value FROM settings WHERE key = 'signups'").get()?.value !== 'closed';
  console.log(`${rows.length} account${rows.length === 1 ? '' : 's'}. New accounts from the app: ${open ? 'open' : 'closed'}.`);
  for (const r of rows) console.log(`  ${r.username.padEnd(24)} joined ${when(r.created)} · last synced ${when(r.updated)} · ${Math.round((r.size || 0) / 1024)} KB · ${r.devices} signed-in device${r.devices === 1 ? '' : 's'}${r.ai ? ' · Claude on' : ''}`);
} else if (cmd === 'signups' && ['open', 'closed'].includes(arg)) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('signups', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(arg);
  console.log(`New accounts from the app are now ${arg}.`);
} else if ((cmd === 'add' || cmd === 'password') && arg) {
  const name = arg.toLowerCase();
  if (cmd === 'add' && !/^[a-z0-9][a-z0-9_.-]{2,23}$/.test(name)) { console.error('Usernames are 3 to 24 characters: letters, numbers, dot, dash or underscore.'); process.exit(1); }
  const u = cmd === 'password' ? user(name) : null;
  const pw = await askPassword(`Password for ${name} (nothing will show): `);
  if (pw.length < 8) { console.error('Passwords need at least 8 characters. Nothing was changed.'); process.exit(1); }
  const { salt, hash } = await hashPassword(pw);
  if (u) {
    db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hash, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    console.log(`Password changed for ${name}. They are signed out on every device.`);
  } else {
    try { db.prepare('INSERT INTO users (username, salt, hash, created) VALUES (?, ?, ?, ?)').run(name, salt, hash, Date.now()); console.log(`Account ${name} created.`); }
    catch { console.error('That username is taken.'); process.exit(1); }
  }
} else if (cmd === 'ai' && arg && ['on', 'off'].includes(arg2)) {
  const u = user(arg);
  db.prepare(arg2 === 'on' ? 'INSERT OR IGNORE INTO ai (user_id) VALUES (?)' : 'DELETE FROM ai WHERE user_id = ?').run(u.id);
  console.log(`Claude is now ${arg2} for ${u.username}.`);
} else if (cmd === 'remove' && arg) {
  const u = user(arg);
  db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  console.log(`Removed ${u.username} and their saved data.`);
} else if (cmd === 'backup') {
  // VACUUM INTO writes a complete, consistent copy even while the server is running.
  const to = resolve(arg || process.env.REP_BACKUP_DIR || resolve(dir, '..', 'backups'));
  mkdirSync(to, { recursive: true, mode: 0o700 });
  const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const file = resolve(to, `rep-${stamp}.db`);
  try { unlinkSync(file); } catch {}
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  chmodSync(file, 0o600);
  const kept = readdirSync(to).filter((f) => /^rep-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
  for (const old of kept.slice(0, -30)) unlinkSync(resolve(to, old));
  console.log(`Saved ${file} (${Math.round(statSync(file).size / 1024)} KB, ${db.prepare('SELECT COUNT(*) AS n FROM users').get().n} accounts). ${Math.min(kept.length, 30)} backups kept.`);
} else {
  console.log('Usage: node server/admin.mjs users | signups open|closed | add <username> | password <username> | ai <username> on|off | remove <username> | backup [folder]');
  process.exitCode = cmd ? 1 : 0;
}
db.close();
