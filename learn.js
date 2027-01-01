// What Rep learns from what you actually did: skipped sets, soccer and long runs, time off, how long you take, and how easy
// your easy runs really were. coach.js picks the weight for a plan; this file decides what the plan and its inputs should be.
// Pure functions (no DOM, no storage), so learn.test.js can run them in Node. Uses coach.js (isLower, repRange, effortOf).
if (typeof module !== 'undefined') Object.assign(globalThis, require('./coach.js'));

const DAY1 = 864e5, HOUR = 36e5;
const clocked = x => /sec|min/.test(x.t?.r || '');
const endOf = w => +new Date(w.end || w.start);
const middle = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (b[(n - 1) >> 1] + b[n >> 1]) / 2 : 0 };
// A lift you did as planned that day. Lighter days, fixes and days after soccer or a break say nothing about your habits.
const usual = x => x.sets?.length && !clocked(x) && !x.ease && !x.cap && !x.light && !x.after && x.fx == null;
// A day you cut short on purpose: you told Rep you were tired or short on time.
const cutShort = w => !!(w.say?.min || w.say?.tired);

/**
 * How many sets you really do. ex: today's plan [{ id, t }], past: workouts of the same routine, newest first.
 * Leaving sets out across the board once is enough to plan for it; on a single lift it takes two times in a row.
 * keep: the moment you said "put them back"; workouts before it don't count.
 * Returns { ids: { [exercise]: sets }, all } where all = the same thing happened on most of the workout.
 */
function setHabit(ex, past, keep) {
  const from = keep ? +new Date(keep) : 0, seen = past.filter(w => w.kind !== 'stretch' && !cutShort(w) && +new Date(w.start) >= from); // the workout you put them back in counts
  const did = x => seen.map(w => w.ex.find(y => y.id === x.id)).filter(y => y && usual(y)).map(y => y.sets.length);
  const lifts = ex.filter(x => x.t?.s > 2 && !clocked(x)).map(x => ({ x, n: did(x) })).filter(l => l.n.length), short = lifts.filter(l => l.n[0] < l.x.t.s);
  const all = short.length >= 3 && short.length >= lifts.length / 2, ids = {};
  for (const { x, n: [last, before] } of short) {
    if (all) ids[x.id] = Math.max(2, last);
    else if (before && before < x.t.s) ids[x.id] = Math.max(2, last, before);
  }
  return { ids, all };
}

/**
 * What to hand coach.js for a lift, so it judges the sets you did rather than the one you left out.
 * One set short still counts as the whole lift, as long as two sets are there. And missing your reps the day after soccer
 * isn't held against you, unless the time before was after soccer too.
 * Returns { x, past }.
 */
function credit(x, past) {
  const range = repRange(x.t?.r), lo = range ? range[0] : 0;
  const poor = p => { const top = Math.max(0, ...p.sets.map(s => s.w || 0)); return p.sets.filter(s => (s.w || 0) === top).every(s => (s.r || 0) < lo) };
  const fair = past.filter((p, i) => !(p.after && p.sets?.length && poor(p) && past[i + 1] && !past[i + 1].after));
  const last = fair.find(p => p.sets?.length), n = last?.sets.length || 0;
  return { x: x.t?.s && n >= 2 && n === x.t.s - 1 ? { ...x, t: { ...x.t, s: n } } : x, past: fair };
}

/**
 * Time off. starts: when you lifted, newest first (ms or dates). Two weeks or more without lifting: 10% lighter and a set less
 * on the first day back. Four weeks or more: 20% lighter, then 10% on the second day.
 * Returns null or { days, ease, first }.
 */
function timeOff(starts, now = Date.now()) {
  const t = starts.map(s => +new Date(s)).filter(x => x <= now), gap = (a, b) => Math.floor((a - b) / DAY1);
  if (!t.length) return null;
  const d = gap(now, t[0]);
  if (d >= 14) return { days: d, ease: d >= 28 ? 0.8 : 0.9, first: true };
  const before = t.length > 1 ? gap(t[0], t[1]) : 0;
  return before >= 28 ? { days: before, ease: 0.9, first: false } : null;
}

/**
 * What your legs did just before this workout. soccer: [{ start, end }] your Watch recorded, runs: finished runs.
 * Soccer counts for two days and takes a set off; a long run counts for a day and only holds the weight.
 * Returns null or { k: 'soccer' | 'run', at }.
 */
function legWork(soccer, runs, now = Date.now()) {
  const ago = w => now - endOf(w), near = (l, h) => l.filter(w => ago(w) >= 0 && ago(w) < h * HOUR).sort((a, b) => endOf(b) - endOf(a))[0];
  const s = near(soccer.filter(w => (endOf(w) - new Date(w.start)) >= 20 * 6e4), 48);
  if (s) return { k: 'soccer', at: s.start };
  const r = near(runs.filter(r => r.sec >= 30 * 60 && (r.k === 'long' || r.sec >= 45 * 60)), 30);
  return r ? { k: 'run', at: r.start } : null;
}

/**
 * Today's plan, changed by what you did before.
 * ex: the routine's exercises. io: { find(id), past: workouts of this routine, newest first, lastOf(id): that lift's newest entry,
 *   keep, starts, soccer, runs, now }.
 * Returns { ex, why }. why says what changed and is empty on most days: sets { all, was, now }, back { days, ease, first },
 * legs { k, at }. Each has add: { [exercise]: sets taken off }, so any of them can be put back on its own.
 */
function planDay(ex, io) {
  const now = io.now ?? Date.now(), why = {};
  // Takes sets off a plan and remembers how many.
  const trim = (to) => {
    const add = {};
    ex = ex.map(x => { const s = to(x); if (!(s < x.t?.s)) return x; add[x.id] = x.t.s - s; return { ...x, t: { ...x.t, s } } });
    return add;
  };
  const habit = setHabit(ex, io.past, io.keep), was = ex.filter(x => habit.ids[x.id] < x.t?.s).map(x => x.t.s);
  if (was.length) {
    const nums = Object.values(habit.ids), one = l => (new Set(l).size === 1 ? l[0] : null);
    why.sets = { all: habit.all, was: one(was), now: one(nums), add: trim(x => habit.ids[x.id]) };
  }
  const lift = x => x.t?.s && !clocked(x), less = x => (lift(x) && x.t.s > 2 ? x.t.s - 1 : x.t?.s), back = timeOff(io.starts, now);
  if (back) {
    why.back = { ...back, add: back.first ? trim(less) : {} };
    return { ex, why };
  }
  const legs = legWork(io.soccer, io.runs, now), mine = x => lift(x) && legDue(x.id, io);
  if (legs && ex.some(mine)) why.legs = { ...legs, add: legs.k === 'soccer' ? trim(x => (mine(x) ? less(x) : x.t?.s)) : {} };
  return { ex, why };
}
// Does tired legs change this lift today? Never twice in a row: if leg day always follows soccer, it still has to move forward.
const legDue = (id, io) => isLower(io.find(id)) && !io.lastOf(id)?.after;

// A suggestion that was going up, kept at last time's weight and reps.
function holdBack(sg, last, why) {
  const top = Math.max(0, ...(last?.sets || []).map(s => s.w || 0));
  if (!sg || sg.dir !== 'up' || !top || sg.w <= top) return sg;
  return { ...sg, w: top, r: String(Math.min(...last.sets.filter(s => (s.w || 0) === top).map(s => s.r || 0)) || sg.r), dir: 'same', why };
}

/**
 * Minutes a set takes you, rest included, from your own workouts (newest first). Half a dozen recent ones, the middle one of them,
 * so a workout you forgot to finish doesn't count. null until there are three.
 */
function minPerSet(workouts) {
  const l = [];
  for (const w of workouts) {
    if (w.kind === 'stretch' || !w.end) continue;
    const n = w.ex.reduce((s, x) => s + (clocked(x) ? 0 : x.sets.length), 0), m = (endOf(w) - new Date(w.start)) / 6e4;
    if (n >= 6 && w.ex.every(x => !/min/.test(x.t?.r || '')) && l.push(m / n) === 6) break;
  }
  return l.length < 3 ? null : Math.min(5, Math.max(1.5, middle(l)));
}

// --- heart rate on easy runs ---
// Average heart rate on a run does say how hard it was. On lifting it doesn't: it follows how fast you move between sets, not
// how heavy or how close to your limit they are. So it only ever changes runs.
const HOT = 0.85; // of the highest rate your Watch has seen. Well inside what ACSM calls vigorous (77% and up of your maximum).

/**
 * The highest heart rate your Watch has seen while you were going hard: soccer, a run that felt hard, or one with pick-ups.
 * Without one of those the highest number may be far from your real top, so the answer is null and nothing gets judged.
 */
function topRate(soccer, runs, kept = 0) {
  const l = [...soccer, ...runs.filter(r => effortOf(r) >= 5 || r.k === 'pick')].map(w => w.max || 0), all = runs.map(r => r.max || 0);
  return Math.max(...l, kept, 0) ? Math.max(...l, ...all, kept) : null;
}
// Was this run, meant to be easy, not easy? Your own word on how it felt wins.
const ranHot = (r, top) => !!top && !r.feel && r.hr > 0 && r.sec >= 8 * 60 && r.k !== 'pick' && r.k !== 'free' && r.hr / top >= HOT;
// Runs as run.js should count them: one that ran hot counts like one that felt too hard, so the week doesn't grow on it.
const fairRuns = (runs, top) => runs.map(r => (ranHot(r, top) ? { ...r, feel: 'hard', hot: 1 } : r));

if (typeof module !== 'undefined') module.exports = { setHabit, credit, timeOff, legWork, planDay, legDue, holdBack, minPerSet, topRate, ranHot, fairRuns, HOT };
