// Combining two copies of Rep's data (this phone's and your account's) without losing either side.
// Workouts, routines and custom exercises are kept from both copies; anything deleted on either side
// is remembered in db.gone so a sync doesn't bring it back. Settings come from whichever copy was saved last.
const Sync = (() => {
  const LISTS = { w: 'workouts', r: 'routines', c: 'custom' };
  const keyOf = (t, x) => (t === 'w' ? x?.start : x?.id);
  const KEEP_GONE = 400 * 864e5; // deletions older than this can't still be on another phone

  // Every item in the data, as 'w:<start>', 'r:<id>' or 'c:<id>'.
  function keys(d) {
    const s = new Set();
    for (const [t, k] of Object.entries(LISTS)) for (const x of d?.[k] || []) { const id = keyOf(t, x); if (id) s.add(`${t}:${id}`) }
    return s;
  }

  // Call on every save with what the last call returned. Items that changed get a time (x.u), so a sync
  // keeps the newest edit of each one; items that disappeared were deleted and go into d.gone.
  function track(d, before, now = Date.now()) {
    const after = new Map();
    for (const [t, k] of Object.entries(LISTS)) for (const x of d?.[k] || []) {
      const id = keyOf(t, x);
      if (!id) continue;
      const j = JSON.stringify({ ...x, u: 0 });
      after.set(`${t}:${id}`, j);
      if (before && before.get(`${t}:${id}`) !== j) x.u = now;
    }
    if (before) for (const k of before.keys()) if (!after.has(k)) (d.gone ||= {})[k] = now;
    return after;
  }

  // Unfinished plan quizzes follow the newest copy exactly, so a finished one doesn't come back from an older copy.
  const ONLY_NEWER = new Set(['quiz']);
  const SKIP = new Set(['saved', 'gone', ...Object.values(LISTS)]);

  function merge(a, b, now = Date.now()) {
    a ||= {}; b ||= {};
    const [n, o] = (b.saved || 0) > (a.saved || 0) ? [b, a] : [a, b];
    const out = {};
    for (const k of new Set([...Object.keys(o), ...Object.keys(n)])) {
      if (SKIP.has(k)) continue;
      const v = k in n || ONLY_NEWER.has(k) ? n[k] : o[k];
      if (v !== undefined) out[k] = v;
    }
    const gone = {};
    for (const g of [o.gone, n.gone]) for (const [k, t] of Object.entries(g || {})) if (now - t < KEEP_GONE) gone[k] = Math.max(gone[k] || 0, t);
    for (const [t, list] of Object.entries(LISTS)) {
      // The newer copy's order first, then anything only the older copy has.
      // Where both have an item, its latest edit wins.
      const seen = new Map();
      for (const x of n[list] || []) { const id = keyOf(t, x); if (id && !seen.has(id)) seen.set(id, x) }
      for (const x of o[list] || []) {
        const id = keyOf(t, x), had = seen.get(id);
        if (id && (!had || (x.u || 0) > (had.u || 0))) seen.set(id, x);
      }
      // Deleted on either side, unless it was edited again after that.
      out[list] = [...seen].filter(([id, x]) => !(gone[`${t}:${id}`] >= (x.u || 0))).map(([, x]) => x);
    }
    out.workouts.sort((x, y) => (x.start < y.start ? 1 : x.start > y.start ? -1 : 0)); // newest first, as History expects
    if (Object.keys(gone).length) out.gone = gone;
    out.saved = Math.max(a.saved || 0, b.saved || 0) || undefined;
    if (!out.saved) delete out.saved;
    return out;
  }

  // Whether two copies hold the same data, ignoring when they were saved and the order of keys.
  const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, canon(v[k])])) : v);
  const same = (a, b) => JSON.stringify(canon({ ...a, saved: 0 })) === JSON.stringify(canon({ ...b, saved: 0 }));

  // Firestore keeps up to 1 MiB per document, so the data is stored in pieces.
  const PART = 250000; // characters; at most 3 bytes each in UTF-8
  // Never cut between the two halves of an emoji, which Firestore would refuse as broken text.
  function split(json, size = PART) {
    const out = [];
    for (let i = 0; i < json.length;) {
      let j = Math.min(i + size, json.length);
      if (j < json.length && /[\ud800-\udbff]/.test(json[j - 1])) j += j - 1 > i ? -1 : 1;
      out.push(json.slice(i, j)); i = j;
    }
    return out.length ? out : [''];
  }

  return { keys, track, merge, same, split, PART };
})();

if (typeof module !== 'undefined') module.exports = Sync;
