// What an Apple Watch recorded, matched to what is in Rep. The shortcut on the phone hands workouts to the sync server
// (server/watch.mjs); every device then does this matching for itself and comes to the same answer.
// Pure functions (no DOM, no storage), so watch.test.js can run them in Node.

const msOf = t => +new Date(t);
// Seconds two workouts share.
const shared = (a, b) => Math.max(0, Math.min(msOf(a.end), msOf(b.end)) - Math.max(msOf(a.start), msOf(b.start))) / 1000;
// The same workout: most of the shorter one falls inside the other.
const sameTime = (a, b) => { const s = Math.min(msOf(a.end) - msOf(a.start), msOf(b.end) - msOf(b.start)) / 1000; return s > 0 && shared(a, b) >= s * 0.5 };
const bodyOf = i => ({ ...(i.hr ? { hr: i.hr } : {}), ...(i.max ? { max: i.max } : {}), ...(i.kcal ? { kcal: i.kcal } : {}) });

/**
 * Adds what the watch recorded to data (db). items: from the server, newest first. kindOf(start) = the run planned for
 * that moment, if any. Runs you timed or typed in get the watch's numbers where you gave none; other runs are added;
 * lifting you logged gets its heart rate and calories. Lifting Rep knows nothing about is left alone, since it has no sets.
 * Running it again changes nothing. Returns { runs, lifts } = how many were added or filled in this time.
 */
function takeWatch(data, items, kindOf = () => null) {
  const out = { runs: 0, lifts: 0 };
  data.runs ||= [];
  // Another device may have added the watch's copy before it heard about the run you timed. Yours stays.
  const extra = data.runs.filter(r => r.src === 'watch' && data.runs.some(o => o.src !== 'watch' && (o.wid === r.wid || sameTime(o, r))));
  if (extra.length) {
    for (const r of extra) { const o = data.runs.find(o => o.src !== 'watch' && (o.wid === r.wid || sameTime(o, r))); if (r.feel && !o.feel) o.feel = r.feel; if (r.hurt) o.hurt = 1 }
    data.runs = data.runs.filter(r => !extra.includes(r)); out.runs++;
  }
  for (const it of items) {
    if (it.t === 'run') {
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
    } else if (it.t === 'lift') {
      const w = (data.workouts || []).find(w => w.wid === it.id) || (data.workouts || []).find(w => !w.wid && w.end && sameTime(w, it));
      if (!w) continue;
      const next = { ...w, wid: it.id, ...bodyOf(it) };
      if (JSON.stringify(next) !== JSON.stringify(w)) { Object.assign(w, next); out.lifts++ }
    }
  }
  if (out.runs) data.runs.sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
  return out;
}

if (typeof module !== 'undefined') module.exports = { takeWatch, sameTime };
