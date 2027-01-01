// Signing in and keeping one person's Rep data the same on every device.
// mergeDb is plain data in, plain data out, so it can be tested with node (sync.test.js).

// Combines two copies of Rep's data. Workouts, routines and custom exercises from both
// are kept; anything deleted on either device stays deleted; where both copies hold the
// same item, or a single setting, the copy saved more recently wins.
function mergeDb(a, b) {
  a ||= {}; b ||= {};
  const [newer, older] = (b.saved || 0) > (a.saved || 0) ? [b, a] : [a, b];
  const gone = { ...older.gone };
  for (const [k, t] of Object.entries(newer.gone || {})) gone[k] = Math.max(t, gone[k] || 0);
  const union = (name, key, tag) => {
    const seen = new Set(), out = [];
    for (const x of [...(newer[name] || []), ...(older[name] || [])]) {
      const k = x?.[key];
      if (k == null || seen.has(k) || gone[tag + k]) continue;
      seen.add(k); out.push(x);
    }
    return out;
  };
  const out = { ...older, ...newer };
  out.workouts = union('workouts', 'start', 'w:').sort((x, y) => (x.start < y.start ? 1 : x.start > y.start ? -1 : 0)); // newest first
  // Routines keep the newer copy's order; ones only the older copy has go after them.
  out.routines = union('routines', 'id', 'r:');
  out.custom = union('custom', 'id', 'c:');
  if (newer.runs || older.runs) out.runs = union('runs', 'id', 'n:').sort((x, y) => (x.start < y.start ? 1 : x.start > y.start ? -1 : 0));
  if (newer.watch || older.watch) out.watch = union('watch', 'id', 'a:').sort((x, y) => (x.start < y.start ? 1 : x.start > y.start ? -1 : 0));
  if (Object.keys(gone).length) out.gone = gone; else delete out.gone;
  out.saved = Math.max(a.saved || 0, b.saved || 0);
  return out;
}

// What a copy holds, for spotting deletions between two saves.
const idsOf = d => [
  ...(d.workouts || []).map(w => 'w:' + w.start), ...(d.routines || []).map(r => 'r:' + r.id), ...(d.custom || []).map(c => 'c:' + c.id),
  ...(d.runs || []).map(r => 'n:' + r.id), ...(d.watch || []).map(w => 'a:' + w.id)];
// Records what was removed since `before` (a list from idsOf), so the removal reaches other devices.
function noteGone(d, before, now = Date.now()) {
  const have = new Set(idsOf(d));
  for (const k of before) if (!have.has(k)) (d.gone ||= {})[k] = now;
}
// The same data always gives the same text, whatever order the keys were added in.
const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x));
const sameData = (a, b) => stable({ ...a, saved: 0 }) === stable({ ...b, saved: 0 });

if (typeof module !== 'undefined') module.exports = { mergeDb, idsOf, noteGone, sameData };

// --- talking to the sync server (browser only) ---
// The server is Dami's Linux box. localStorage 'rep-sync-url' can point a device at another address.
const SYNC_DEFAULT = 'https://dami-linux.tailf16233.ts.net:10000';
const syncUrl = () => (localStorage.getItem('rep-sync-url') || SYNC_DEFAULT).replace(/\/+$/, '');
// Who is signed in on this device. Kept apart from Rep's data, so it is never uploaded.
const acct = (() => { try { return JSON.parse(localStorage.getItem('rep-acct')) } catch { return null } })() || {};
const saveAcct = () => { try { localStorage.setItem('rep-acct', JSON.stringify(acct)) } catch {} };

async function syncCall(method, path, body, wait = 20000) {
  let r;
  try {
    r = await fetch(syncUrl() + path, { method, cache: 'no-store', signal: AbortSignal.timeout(wait),
      headers: { ...(acct.token ? { authorization: 'Bearer ' + acct.token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
  } catch { return { status: 0, body: { message: "Can't reach the sync server. Check your connection and try again." } } }
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

// Sign in or create an account, then bring this device and the account together.
async function signIn(mode, username, password) {
  const r = await syncCall('POST', mode === 'signup' ? '/signup' : '/login', { username, password });
  if (r.status !== 200 && r.status !== 201) return r.body.message || 'That did not work. Try again.';
  Object.assign(acct, { token: r.body.token, username: r.body.username, rev: 0, dirty: false, at: 0, err: '' });
  saveAcct();
  return syncNow();
}
// Signing out leaves everything on this device as it is.
function signOut() {
  if (acct.token) syncCall('POST', '/logout');
  for (const k of Object.keys(acct)) delete acct[k];
  saveAcct();
}

let syncing = null, syncAgain = false, syncTimer = 0;
// One round: fetch the account's copy if it changed, merge, and upload if this device has more.
// Resolves to '' when everything is in step, or a sentence saying what went wrong.
function syncNow() {
  if (!acct.token) return Promise.resolve('');
  if (syncing) { syncAgain = true; return syncing }
  syncing = (async () => {
    for (let tries = 0; tries < 4; tries++) {
      let r;
      if (acct.dirty) {
        const sent = db.saved;
        r = await syncCall('PUT', '/data', { baseRev: acct.rev || 0, data: db });
        if (r.status === 200) {
          acct.rev = r.body.rev;
          if (db.saved !== sent) continue;               // something was saved while this was uploading
          acct.dirty = false; return '';
        }
      } else {
        r = await syncCall('GET', '/data');
        if (r.status === 200 && r.body.rev === acct.rev && acct.rev) return '';
      }
      if (r.status === 200 || r.status === 409) {       // the account holds a copy this device has not seen
        const remote = r.body.data, merged = remote ? mergeDb(db, remote) : db;
        acct.rev = r.body.rev;
        acct.dirty = !remote || !sameData(merged, remote);
        if (remote && !sameData(merged, db)) adopt(merged);
        if (!acct.dirty) return '';
        continue;
      }
      if (r.status === 401) { const who = acct.username; signOut(); return `You were signed out${who ? ` (${who})` : ''}. Sign in again to keep syncing.` }
      return r.body.message || 'Sync did not finish. It will try again.';
    }
    return 'Sync did not finish. It will try again.';
  })().then(msg => {
    syncing = null;
    if (acct.token) { acct.err = msg; if (!msg) acct.at = Date.now(); saveAcct() }
    if (syncAgain) { syncAgain = false; syncSoon() }
    document.getElementById('acct-state')?.replaceChildren(acctLine());
    return msg;
  });
  return syncing;
}
// Called after every save: upload shortly, in one go, however many saves land in between.
function syncSoon() {
  if (!acct.token) return;
  acct.dirty = true; saveAcct();
  syncTimer ||= setTimeout(() => { syncTimer = 0; syncNow() }, 3000);
}
const acctLine = () => (acct.err ? acct.err : acct.at ? `Synced ${ago(acct.at)}` : 'Not synced yet');
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : day(t) };

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow() });
  addEventListener('online', () => syncNow());
}
