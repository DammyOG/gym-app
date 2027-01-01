// What an Apple Watch recorded, matched to what is in Rep. The shortcut on the phone hands workouts to the sync server
// (server/watch.mjs); every device then does this matching for itself and comes to the same answer.
// Pure functions (no DOM, no storage), so watch.test.js can run them in Node.

const msOf = t => +new Date(t);
// Seconds two workouts share.
const shared = (a, b) => Math.max(0, Math.min(msOf(a.end), msOf(b.end)) - Math.max(msOf(a.start), msOf(b.start))) / 1000;
const secsOf = w => (msOf(w.end) - msOf(w.start)) / 1000;
// The same workout: most of the shorter one falls inside the other.
const sameTime = (a, b) => { const s = Math.min(secsOf(a), secsOf(b)); return s > 0 && shared(a, b) >= s * 0.5 };
// Stricter, for a kind that isn't lifting: a ten-minute warm-up ride inside an hour of lifting is its own workout.
const sameLength = (a, b) => { const s = Math.max(secsOf(a), secsOf(b)); return s > 0 && shared(a, b) >= s * 0.5 };
const byStart = (a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0); // newest first
const bodyOf = i => ({ ...(i.hr ? { hr: i.hr } : {}), ...(i.max ? { max: i.max } : {}), ...(i.kcal ? { kcal: i.kcal } : {}) });

/**
 * Adds what the watch recorded to data (db). items: from the server, newest first. kindOf(start) = the run planned for
 * that moment, if any. Runs you timed or typed in get the watch's numbers where you gave none; other runs are added;
 * lifting you logged gets its heart rate and calories. Everything else goes in data.watch, the workouts only the watch knows:
 * { id, wid, t, name, start, end, sec, hr, max, kcal }. They have no sets, so they stay out of data.workouts until you add some.
 * Running it again changes nothing. Returns { runs, lifts, more } = how many were added or filled in this time.
 */
function takeWatch(data, items, kindOf = () => null, now = Date.now()) {
  const out = { runs: 0, lifts: 0, more: 0 };
  data.runs ||= []; data.watch ||= [];
  const logged = data.workouts || [], sent = new Set(items.map(i => i.id));
  // Also the ones kept from before: the workout they belong to may have just arrived from another device. Lifting picks first.
  const rest = [...items.filter(i => i.t !== 'run'), ...data.watch.filter(w => !sent.has(w.wid)).map(w => ({ ...w, id: w.wid }))]
    .sort((a, b) => (b.t === 'lift') - (a.t === 'lift'));
  for (const it of rest) {
    const id = 'w' + it.id, same = it.t === 'lift' ? sameTime : sameLength, kept = data.watch.find(w => w.id === id);
    const w = logged.find(w => w.wid === it.id) || logged.find(w => !w.wid && w.end && same(w, it));
    // A watch stopped and started again during one workout: that workout already has the other part.
    if (w || logged.some(w => w.end && same(w, it))) {
      if (w) {
        const next = { ...w, wid: it.id, ...bodyOf(it) };
        if (JSON.stringify(next) !== JSON.stringify(w)) { Object.assign(w, next); out.lifts++ }
      }
      if (kept) { data.watch = data.watch.filter(x => x !== kept); out.more++ }
    } else if (kept) {
      const next = { ...kept, ...bodyOf(it) };
      if (JSON.stringify(next) !== JSON.stringify(kept)) { Object.assign(kept, next); out.more++ }
    } else if (!data.gone?.['a:' + id] && !(data.active && same({ start: data.active.start, end: now }, it))) { // you are logging it right now
      data.watch.push({ id, wid: it.id, t: it.t, name: it.name || 'Workout', start: it.start, end: it.end, sec: it.sec, ...bodyOf(it) });
      out.more++;
    }
  }
  if (out.more) data.watch.sort(byStart);
  // Another device may have added the watch's copy before it heard about the run you timed. Yours stays.
  const extra = data.runs.filter(r => r.src === 'watch' && data.runs.some(o => o.src !== 'watch' && (o.wid === r.wid || sameTime(o, r))));
  if (extra.length) {
    for (const r of extra) { const o = data.runs.find(o => o.src !== 'watch' && (o.wid === r.wid || sameTime(o, r))); if (r.feel && !o.feel) o.feel = r.feel; if (r.hurt) o.hurt = 1 }
    data.runs = data.runs.filter(r => !extra.includes(r)); out.runs++;
  }
  for (const it of items.filter(i => i.t === 'run')) {
    const id = 'w' + it.id;
    const hit = data.runs.find(r => r.wid === it.id) || data.runs.find(r => !r.wid && sameTime(r, it));
    if (hit) {
      // Your own words win: a distance you typed stays. The watch's clock is used unless you typed the time.
      const next = { ...hit, wid: it.id, ...bodyOf(it), ...(hit.mi ? {} : it.mi ? { mi: it.mi } : {}), ...(hit.src === 'rep' && !hit.own && !hit.wid ? { sec: it.sec } : {}) };
      if (JSON.stringify(next) !== JSON.stringify(hit)) { Object.assign(hit, next); out.runs++ }
    } else if (!data.gone?.['n:' + id]) {
      data.runs.push({ id, wid: it.id, start: it.start, end: it.end, sec: it.sec, ...(it.mi ? { mi: it.mi } : {}), k: kindOf(it.start) || 'free', src: 'watch', ...bodyOf(it) });
      out.runs++;
    }
  }
  if (out.runs) data.runs.sort(byStart);
  return out;
}

// --- sets for a lift only the watch recorded ---
// A draft is { id, edit, rid, name, ex: [{ id, n, t, sets: [{ w, r }] }] } with w and r as typed. id is the watch entry's id, or the
// workout's start when edit is set.
// The rows to start from: what you did last time, or as many empty rows as the routine plans.
const rowsFor = (last, t) => (last?.sets?.length ? last.sets.map(s => ({ w: s.w > 0 ? String(s.w) : '', r: String(s.r) })) : Array.from({ length: t?.s || 1 }, () => ({ w: '', r: '' })));
// Only rows with a count are sets.
const setsIn = ex => ex.map(x => ({ ...x, sets: x.sets.map(s => ({ ...s, w: Math.max(0, parseFloat(String(s.w).replace(',', '.')) || 0), r: parseInt(s.r, 10) || 0 })).filter(s => s.r > 0) })).filter(x => x.sets.length);
/**
 * Puts a draft's sets into data. A lift from data.watch becomes a workout at the time the watch recorded, so everything that
 * reads workouts sees it from then on. Returns the workout, or null when the lift is no longer there or there are no sets.
 */
function putSets(data, d) {
  const ex = setsIn(d.ex);
  if (!ex.length) return null;
  const who = { ...(d.name ? { name: d.name } : {}), ...(d.rid ? { rid: d.rid } : {}) };
  if (d.edit) {
    const w = data.workouts.find(w => w.start === d.id);
    return w ? Object.assign(w, { ex }) : null;
  }
  const it = (data.watch || []).find(w => w.id === d.id);
  if (!it) return null;
  const w = { start: it.start, end: it.end, name: it.name, ...who, ex, wid: it.wid, src: 'watch', ...bodyOf(it) };
  data.watch = data.watch.filter(x => x !== it);
  data.workouts = [...data.workouts.filter(x => x.start !== w.start), w].sort(byStart);
  return w;
}

if (typeof module !== 'undefined') module.exports = { takeWatch, sameTime, rowsFor, setsIn, putSets };
