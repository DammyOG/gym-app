// Coach: suggested weights, set-by-set adjustments and weekly muscle load.
// Pure functions (no DOM, no storage), so coach.test.js can run them in Node.

// --- suggested weights ---
// Double progression: stay at a weight until every target set reaches the top of the rep range,
// then add the smallest sensible jump. "Too hard" / "too easy" feedback moves it one step either way,
// and two rough sessions in a row at the same weight back it off 10%.

const LOWER = new Set(['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'lower back']);
const SMALL = new Set(['biceps', 'triceps', 'forearms', 'shoulders', 'neck', 'abdominals']);

// The exercise's equipment, as one of: bar, ez, db, cable, machine, kb, bw (nothing to load), or null (unknown).
function kindOf(e) {
  const s = String(e?.e ?? '').toLowerCase();
  if (e && !('e' in e)) return null; // your own exercises have no equipment info
  // Lists like "barbell, dumbbell" go by the first item named.
  let best = 'bw', at = Infinity;
  for (const [re, k] of [[/e-z|sz-bar/, 'ez'], [/barbell/, 'bar'], [/dumbbell/, 'db'], [/kettlebell/, 'kb'], [/cable/, 'cable'], [/machine/, 'machine']]) {
    const i = s.search(re);
    if (i >= 0 && i < at) { at = i; best = k }
  }
  return best;
}
const isLower = e => (e?.m || []).some(m => LOWER.has(m));
const isSmall = e => (e?.m || []).length > 0 && e.m.every(m => SMALL.has(m)) && !/press|push|dip|pull.?up|chin/i.test(e.n || '');

// [lo, hi] reps from a target like "8–12", "10" or "4-6". Timed targets ("30 sec") return null.
function repRange(r) {
  if (/sec|min/.test(r || '')) return null;
  const n = String(r ?? '').match(/\d+/g);
  if (!n) return [8, 12];
  const lo = +n[0], hi = +(n[1] ?? n[0]);
  return [Math.min(lo, hi), Math.max(lo, hi)];
}

// Smallest sensible jump for this equipment at this weight.
function stepOf(k, lower, w) {
  if (k === 'bar') return lower && w >= 135 ? 10 : 5;
  if (k === 'db' || k === 'kb') return w < 20 ? 2.5 : 5;
  if (k === 'machine' || k === 'cable') return lower && w >= 100 ? 10 : 5;
  return 5;
}
// Weights you can actually load: 5s, 2.5s for light dumbbells, never under an empty barbell.
function roundW(k, w) {
  if (k === 'bar') return Math.max(45, Math.round(w / 5) * 5);
  if (k === 'ez') return Math.max(20, Math.round(w / 5) * 5);
  if ((k === 'db' || k === 'kb') && w < 15) return Math.max(2.5, Math.round(w / 2.5) * 2.5);
  return Math.max(5, Math.round(w / 5) * 5);
}

// First-time weights in lbs, on the light side on purpose: the first set tells Rep the rest.
const START = {
  bar: { lower: 95, upper: 65, small: 45 },
  ez: { lower: 40, upper: 40, small: 40 },
  db: { lower: 25, upper: 20, small: 12.5 },
  kb: { lower: 35, upper: 25, small: 15 },
  cable: { lower: 40, upper: 40, small: 25 },
  machine: { lower: 90, upper: 50, small: 40 },
};
const LEVEL = { beginner: 1, intermediate: 1.4, advanced: 1.8 };
function startWeight(e, profile) {
  const k = kindOf(e), t = START[k];
  if (!t) return 0;
  const size = isLower(e) ? 'lower' : isSmall(e) ? 'small' : 'upper';
  return roundW(k, t[size] * (LEVEL[profile?.exp] || 1));
}

// The newest feedback on a set at weight w: 'easy', 'ok' or 'hard', or undefined.
// A rating on a lighter set is left out: you already moved past that weight in the session.
const feelOf = (x, w) => [...(x?.sets || [])].reverse().find(s => s.f && (w == null || (s.w || 0) === w))?.f;
const heaviest = x => Math.max(0, ...(x?.sets || []).map(s => s.w || 0));

/**
 * What to lift today.
 * x: the exercise as in a routine or workout ({ id, t: { s, r } }), e: its library entry,
 * past: that exercise in earlier workouts, newest first, each with sf (how that whole workout felt) when you
 * answered the check-in, profile: optional { exp }.
 * Returns null for timed exercises, else { w, r, why, dir } where w is lbs (0 = bodyweight),
 * r is the rep goal as text, and dir is 'up', 'down', 'same', 'start' or 'reps'.
 */
function suggest(x, e, past = [], profile) {
  const range = repRange(x.t?.r);
  if (!range) return null;
  const [lo, hi] = range, rangeTxt = lo === hi ? `${lo}` : `${lo}–${hi}`;
  const k = kindOf(e), lower = isLower(e);
  const hist = past.filter(p => p.sets?.length);
  const last = hist[0];

  if (!last) {
    const w = startWeight(e, profile);
    if (!w) return { w: 0, r: rangeTxt, dir: 'start', why: 'First time. Do what feels right, then tell Rep how it went.' };
    return { w, r: rangeTxt, dir: 'start', why: 'A light first guess. Rate your first set and Rep adjusts the rest.' };
  }

  const W = heaviest(last), feel = feelOf(last, W);
  const atW = last.sets.filter(s => (s.w || 0) === W);
  const want = x.t?.s || atW.length;
  const minR = Math.min(...atW.map(s => s.r || 0)), bestR = Math.max(...atW.map(s => s.r || 0));
  const hitTop = atW.length >= want && minR >= hi;
  const missed = p => { const m = heaviest(p), s = p.sets.filter(z => (z.w || 0) === m); return s.length && s.every(z => (z.r || 0) < lo) };

  // How the whole workout felt, from the check-in after it: 'easy', 'good' or 'hard'.
  // A rating on the exercise itself wins; the workout's rating steers the rest.
  const sf = feel ? null : last.sf;

  // Bodyweight: progress reps, not load.
  if (!W) {
    if (feel === 'hard') return { w: 0, r: `${Math.max(1, minR - 2)}`, dir: 'down', why: 'You said it was too hard, so fewer reps today.' };
    if (feel === 'easy') return { w: 0, r: `${bestR + 2}`, dir: 'up', why: 'You said it was too easy, so 2 more reps.' };
    if (sf === 'hard') return { w: 0, r: `${Math.max(1, minR)}`, dir: 'same', why: 'The whole workout felt too hard, so the same reps as last time.' };
    if (hitTop) return { w: 0, r: `${hi}+`, dir: 'up', why: `${hi} reps on every set. Add weight or try a harder version.` };
    if (sf === 'easy') return { w: 0, r: `${Math.min(hi, minR + 2)}`, dir: 'up', why: 'The whole workout felt easy, so 2 more reps than your lowest set.' };
    return { w: 0, r: `${Math.min(hi, minR + 1)}`, dir: 'reps', why: `One more rep than last time's lowest set.` };
  }

  const step = stepOf(k || 'machine', lower, W), kk = k && k !== 'bw' ? k : 'machine';
  if (feel === 'hard') return { w: roundW(kk, W - step), r: rangeTxt, dir: 'down', why: `You said ${W} lbs was too hard, so a step lighter.` };
  if (feel === 'easy') return { w: roundW(kk, W + step * (hitTop ? 2 : 1)), r: rangeTxt, dir: 'up', why: `You said ${W} lbs was too easy, so up a step.` };
  // Too hard overall: no jump this time. Under the range, back off a step; otherwise repeat it.
  if (sf === 'hard') {
    if (missed(last)) return { w: roundW(kk, W - step), r: rangeTxt, dir: 'down', why: `The workout felt too hard and you were under ${lo} reps, so a step lighter.` };
    return { w: W, r: `${hitTop ? hi : Math.max(lo, minR)}`, dir: 'same', why: `The workout felt too hard, so ${W} lbs again before going up.` };
  }
  if (hitTop) return { w: roundW(kk, W + step), r: `${lo}`, dir: 'up', why: `You hit ${hi}+ reps on every set at ${W} lbs. Time to go up.` };
  // Easy overall and every set in the range: go up now instead of waiting for the top of it.
  if (sf === 'easy' && atW.length >= want && minR >= lo) {
    return { w: roundW(kk, W + step), r: `${lo}`, dir: 'up', why: `The workout felt easy and you got ${minR}+ reps at ${W} lbs, so up a step.` };
  }
  if (hist[1] && heaviest(hist[1]) === W && missed(last) && missed(hist[1])) {
    return { w: roundW(kk, W * 0.9), r: rangeTxt, dir: 'down', why: `Two tough sessions at ${W} lbs. Back off 10% and build up again.` };
  }
  const goal = Math.min(hi, Math.max(lo, minR + 1));
  return { w: W, r: `${goal}`, dir: 'same', why: `Same weight. Get ${goal} reps on every set, then it goes up.` };
}

// Set-by-set: the next set after you rate this one. Returns { w, r }.
function adjust(set, f, e) {
  const k = kindOf(e), w = set.w || 0;
  if (f === 'ok' || !f) return { w, r: set.r };
  const dir = f === 'easy' ? 1 : -1;
  if (!w) return { w: 0, r: Math.max(1, (set.r || 0) + 2 * dir) };
  const kk = k && k !== 'bw' ? k : 'machine';
  return { w: roundW(kk, w + dir * stepOf(kk, isLower(e), w)), r: set.r };
}

// --- volume from the check-in ---
// After each workout you say how it felt. A routine that felt too hard loses a set on its accessories
// (down to 1 less); one that felt easy twice in a row gains a set on its first two lifts (up to 2 more).
function tuneSets(cur = 0, feel, prevFeel) {
  if (feel === 'hard') return Math.max(-1, cur - 1);
  if (feel === 'easy' && prevFeel === 'easy') return Math.min(2, cur + 1);
  return cur;
}
// The routine's exercises with the tune applied. Timed ones (stretches, cardio, planks) stay as planned.
function applyTune(ex, n) {
  if (!n) return ex;
  let lift = 0;
  return ex.map(x => {
    if (!x.t?.s || /sec|min/.test(x.t.r || '')) return x;
    const i = lift++;
    const s = n > 0 ? (i < 2 ? x.t.s + n : x.t.s) : (i >= 2 ? Math.max(1, x.t.s + n) : x.t.s);
    return s === x.t.s ? x : { ...x, t: { ...x.t, s } };
  });
}

// --- muscle load ---
// The exercise library lists primary muscles only. Big compound lifts also work these, at half credit.
const ALSO = [
  [/squat|lunge|leg press|step.?up|split squat/i, ['glutes', 'hamstrings']],
  [/deadlift|good morning/i, ['hamstrings', 'glutes', 'traps']],
  [/hip thrust|glute bridge/i, ['hamstrings']],
  [/bench press|push.?up|chest press|dips?\b/i, ['triceps', 'shoulders']],
  [/military|overhead press|shoulder press|arnold/i, ['triceps', 'traps']],
  [/row\b|rows\b|pull.?up|chin.?up|pulldown/i, ['biceps', 'middle back']],
];
function musclesOf(e) {
  const main = e?.m || [], out = main.map(m => [m, 1]);
  for (const [re, ms] of ALSO) if (re.test(e?.n || '')) for (const m of ms) if (!main.includes(m) && !out.some(o => o[0] === m)) out.push([m, 0.5]);
  return out;
}

// Weekly sets per muscle: 10 to 20 is the usual growth range; past 20 it's more than most people recover from.
const ZONE = { low: 6, good: 10, over: 20 };
const levelOf = n => (n > ZONE.over ? 'over' : n >= ZONE.good ? 'l3' : n >= ZONE.low ? 'l2' : n > 0 ? 'l1' : '');

/**
 * Sets per muscle over the last `days` days. workouts: [{ start, ex: [{ id, t, sets }] }];
 * find(id) returns the library entry. Timed exercises (stretches, cardio, planks) don't count.
 * Returns { [muscle]: { sets, last } } where last is the newest workout time (ms) that hit it.
 */
function muscleLoad(workouts, find, now = Date.now(), days = 7) {
  const from = now - days * 864e5, out = {};
  for (const w of workouts) {
    const t = new Date(w.start).getTime();
    if (!(t >= from && t <= now + 864e5)) continue;
    for (const x of w.ex) {
      if (/sec|min/.test(x.t?.r || '') || !x.sets?.length) continue;
      for (const [m, k] of musclesOf(find(x.id))) {
        const o = out[m] ||= { sets: 0, last: 0 };
        o.sets += x.sets.length * k;
        o.last = Math.max(o.last, t);
      }
    }
  }
  for (const o of Object.values(out)) o.sets = Math.round(o.sets * 2) / 2;
  return out;
}

if (typeof module !== 'undefined') module.exports = { isLower, isSmall, suggest, adjust, tuneSets, applyTune, repRange, kindOf, roundW, stepOf, startWeight, musclesOf, muscleLoad, levelOf, ZONE, feelOf };
