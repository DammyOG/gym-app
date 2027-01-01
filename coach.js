// Coach: suggested weights, set-by-set adjustments and weekly muscle load.
// Pure functions (no DOM, no storage), so coach.test.js can run them in Node.

// --- suggested weights ---
// Double progression: stay at a weight until every target set reaches the top of the rep range,
// then add the smallest sensible jump. How hard it felt (seven levels, see EFFORT) moves it by up to two steps,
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

// --- how hard it felt ---
// Seven levels, easiest first. t: its name, set / day: what it means for one set and for a whole session.
const EFFORT = [null,
  { t: 'Way too easy', set: '5 or more reps left', day: 'Barely a warm-up' },
  { t: 'Too easy', set: '4 reps left', day: 'Plenty left' },
  { t: 'A bit easy', set: '3 reps left', day: 'A little left' },
  { t: 'Just right', set: '1 or 2 reps left', day: 'Hard, and I got it done' },
  { t: 'A bit hard', set: 'The last rep was a grind', day: 'Tougher than it should be' },
  { t: 'Too hard', set: 'Barely finished', day: 'I struggled to finish' },
  { t: 'Way too hard', set: "Couldn't finish", day: 'I had to stop' },
];
// Saved ratings keep the three words Rep started with ('ok' on a set, 'good' on a session), with the exact level
// next to them in fl. So older ratings still count, and a phone on an older Rep can read newer ones.
const WORD = { easy: 2, ok: 4, good: 4, hard: 6 };
const wordOf = (n, mid = 'ok') => (n <= 2 ? 'easy' : n >= 6 ? 'hard' : mid);
// The level, 1 to 7, of a number, a word, or something rated ({ f or feel, fl }). 0 when it isn't rated.
function effortOf(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return WORD[v] || 0;
  const f = v?.f || v?.feel;
  if (!f) return 0;
  return v.fl && wordOf(v.fl, f === 'good' ? 'good' : 'ok') === f ? v.fl : WORD[f] || 0;
}

// The newest feedback on a set at weight w, as a word or as its level, or undefined.
// A rating on a lighter set is left out: you already moved past that weight in the session.
const ratedSet = (x, w) => [...(x?.sets || [])].reverse().find(s => s.f && (w == null || (s.w || 0) === w));
const feelOf = (x, w) => ratedSet(x, w)?.f;
const heaviest = x => Math.max(0, ...(x?.sets || []).map(s => s.w || 0));

// W moved n steps. Two or three steps at once stay within 12% going up and 20% going down, and one step is always allowed.
function move(k, lower, W, n) {
  const step = stepOf(k, lower, W), most = Math.max(1, Math.floor(W * (n > 0 ? 0.12 : 0.2) / step));
  const w = roundW(k, W + Math.sign(n) * Math.min(Math.abs(n), most) * step);
  return n > 0 ? Math.max(W, w) : Math.min(W, w); // rounding never turns it the other way
}

/**
 * What to lift today.
 * x: the exercise as in a routine or workout ({ id, t: { s, r } }), e: its library entry,
 * past: that exercise in earlier workouts, newest first, each with sf (how that whole workout felt, a level or a word)
 * when you answered the check-in, and skip when you moved on before its last set. profile: optional { exp }.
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
    if (!w) return { w: 0, r: rangeTxt, dir: 'start', why: 'First time. Do what feels right, then rate it.' };
    return { w, r: rangeTxt, dir: 'start', why: 'A light first guess. Rate your first set and Rep adjusts.' };
  }

  const W = heaviest(last), feel = effortOf(ratedSet(last, W));
  const atW = last.sets.filter(s => (s.w || 0) === W);
  const want = x.t?.s || atW.length;
  // One set you chose to skip doesn't hold the weight back.
  const enough = atW.length >= want || (!!last.skip && atW.length >= Math.max(2, want - 1));
  const minR = Math.min(...atW.map(s => s.r || 0)), bestR = Math.max(...atW.map(s => s.r || 0));
  const hitTop = enough && minR >= hi, nearTop = enough && minR >= hi - 1 && minR >= lo;
  const missed = p => { const m = heaviest(p), s = p.sets.filter(z => (z.w || 0) === m); return s.length && s.every(z => (z.r || 0) < lo) };
  const twice = hist[1] && heaviest(hist[1]) === W && missed(last) && missed(hist[1]);

  // How the whole workout felt, from the check-in after it.
  // A rating on the exercise itself wins; the workout's rating steers the rest.
  const sf = feel ? 0 : effortOf(last.sf), name = EFFORT[feel || sf]?.t.toLowerCase();

  // Bodyweight: progress reps, not load.
  if (!W) {
    const up = (n, why) => ({ w: 0, r: `${n}`, dir: 'up', why }), same = why => ({ w: 0, r: `${Math.max(1, minR)}`, dir: 'same', why });
    if (feel >= 6) return { w: 0, r: `${Math.max(1, minR - (feel === 7 ? 4 : 2))}`, dir: 'down', why: `Last time was ${name}, so fewer reps.` };
    if (feel === 5) return same('Last time was a bit hard, so the same reps.');
    if (feel === 1 || feel === 2) return up(bestR + (feel === 1 ? 4 : 2), `Last time was ${name}, so ${feel === 1 ? 4 : 2} more reps.`);
    if (sf >= 5) return same(`That workout was ${name}, so the same reps.`);
    if (hitTop) return up(`${hi}+`, `${hi} reps on every set. Add weight or try a harder version.`);
    if (feel === 3 || (sf && sf <= 3)) return up(Math.min(hi, minR + 2), `${feel ? 'Last time' : 'That workout'} was ${name}, so 2 more reps.`);
    return { w: 0, r: `${Math.min(hi, minR + 1)}`, dir: 'reps', why: 'One more rep than last time.' };
  }

  const kk = k && k !== 'bw' ? k : 'machine', to = n => move(kk, lower, W, n);
  const down = (n, why) => {
    const w = to(n);
    return w < W ? { w, r: rangeTxt, dir: 'down', why: `${why}, so ${W - w} lbs lighter.` } : { w: W, r: `${Math.max(1, minR - 2)}`, dir: 'down', why: `${why}, so fewer reps.` };
  };
  const hold = why => ({ w: W, r: `${hitTop ? hi : Math.max(lo, minR)}`, dir: 'same', why });
  const two = why => ({ w: W, r: `${Math.min(hi, Math.max(lo, minR + 2))}`, dir: 'same', why });
  const last1 = `${W} lbs was ${name}`, day1 = `That workout was ${name}`;

  if (feel >= 6) return down(feel === 7 ? -2 : -1, last1);
  if (feel === 1 || feel === 2) { const w = to((feel === 1 ? 2 : 1) + (hitTop ? 1 : 0)); return { w, r: rangeTxt, dir: 'up', why: `${last1}, so up ${w - W} lbs.` } }
  if (feel === 3) return nearTop ? { w: to(1), r: `${lo}`, dir: 'up', why: `${last1} and you were at the top, so up ${to(1) - W} lbs.` } : two(`${last1}. Same weight, 2 more reps.`);
  if (feel === 5 && !twice) return hold(`${last1}. Same again until it feels solid.`);
  // Too hard overall: no jump this time. Under the range, back off a step; otherwise repeat it.
  if (sf === 7 || (sf === 6 && missed(last))) return down(-1, sf === 7 ? day1 : `${day1} and you were under ${lo} reps`);
  if (sf === 6 || (sf === 5 && !twice)) return hold(`${day1}, so ${W} lbs again before going up.`);
  if (hitTop) { const w = to(sf === 1 ? 2 : 1); return { w, r: `${lo}`, dir: 'up', why: `You hit ${hi}${minR > hi ? '+' : ''} reps on every set, so up ${w - W} lbs.` } }
  // Easy overall and every set in the range: go up now instead of waiting for the top of it.
  if ((sf === 1 || sf === 2) && enough && minR >= lo || sf === 3 && nearTop) return { w: to(1), r: `${lo}`, dir: 'up', why: `${day1} and every set was in range, so up ${to(1) - W} lbs.` };
  if (sf === 3) return two(`${day1}. Same weight, 2 more reps.`);
  if (twice) return { w: roundW(kk, W * 0.9), r: rangeTxt, dir: 'down', why: `Two tough sessions at ${W} lbs. Back off and build up again.` };
  const goal = Math.min(hi, Math.max(lo, minR + 1));
  return { w: W, r: `${goal}`, dir: 'same', why: `Same weight. Get ${goal} on every set, then it goes up.` };
}

// Set-by-set: the next set after you rate this one. v: a level or a word. Returns { w, r }.
// The outer levels move the weight, the ones next to just right move one rep.
const NEXT_W = [0, 2, 1, 0, 0, 0, -1, -2], NEXT_R = [0, 0, 0, 1, 0, -1, 0, 0], NEXT_BW = [0, 4, 2, 1, 0, -1, -2, -4];
function adjust(set, v, e) {
  const k = kindOf(e), w = set.w || 0, n = effortOf(v), r = set.r || 0, reps = d => ({ w, r: d ? Math.max(1, r + d) : set.r });
  if (!w) return reps(NEXT_BW[n]);
  if (!NEXT_W[n]) return reps(NEXT_R[n]);
  const nw = move(k && k !== 'bw' ? k : 'machine', isLower(e), w, NEXT_W[n]);
  return nw === w ? reps(-2) : { w: nw, r: set.r }; // already the lightest there is: fewer reps instead
}

// --- volume from the check-in ---
// After each workout you say how it felt. A routine that felt too hard loses a set on its accessories
// (down to 1 less). One that felt way too easy, or too easy twice in a row, gains a set on its first two lifts (up to 2 more).
function tuneSets(cur = 0, feel, prevFeel) {
  const n = effortOf(feel), p = effortOf(prevFeel);
  if (n >= 6) return Math.max(-1, cur - 1);
  if (n === 1 || (n === 2 && p && p <= 2)) return Math.min(2, cur + 1);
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

if (typeof module !== 'undefined') module.exports = { isLower, isSmall, suggest, adjust, tuneSets, applyTune, repRange, kindOf, roundW, stepOf, startWeight, musclesOf, muscleLoad, levelOf, ZONE, feelOf, EFFORT, effortOf, wordOf };
