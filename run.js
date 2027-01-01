// Runs next to lifting: how long today's run is, where the long one goes, and how it grows.
// Pure functions (no DOM, no storage), so run.test.js can run them in Node.
if (typeof module !== 'undefined') Object.assign(globalThis, require('./coach.js'));

// Nearly every run is easy. What changes is how long it is, and that depends on the day around it.
const RUN_KIND = {
  easy: { n: 'Easy run', cue: 'Slow enough to talk in full sentences.' },
  short: { n: 'Short easy run', cue: 'Loosen up and stop early. That is the whole job.' },
  long: { n: 'Long run', cue: 'Start slower than you want to and stay there.' },
  pick: { n: 'Easy run with pick-ups', cue: 'Easy, with five quick 20-second bursts near the end.' },
  free: { n: 'Run', cue: 'Your own run, no target.' },
};
// How much running you do now: the easy run to start from, and what to build up to (minutes).
const RUN_LV = { new: { min: 10, to: 20 }, some: { min: 15, to: 30 }, reg: { min: 25, to: 40 } };
const RUN_LOW = 8;        // no planned run is shorter than this
const GROW = 1.1;         // a week never grows by more than this, and no run beats your longest of the last 30 days by more
const DAY_MS = 864e5;

const clampN = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const localDay = t => new Date(t).toLocaleDateString('en-CA');
const weekStart = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x };
const minOf = r => (r.sec || 0) / 60;

/**
 * This week's easy run in minutes. It starts from what you said, and every week since then moves it:
 * most runs done and none too hard, up to 10% longer; three builds in a row, a lighter week; a week off, a step back.
 * plan: { days: [weekdays], min, to, lv, at }. runs: [{ start, sec, feel, hurt }], any order.
 * Returns { min, light, week } where week counts from 1.
 */
function runLevel(plan, runs, now = Date.now()) {
  const to = Math.max(plan.min, plan.to || plan.min), thisWeek = weekStart(now), at = new Date(plan.at || now);
  let m = plan.min, up = 0, light = false, week = 1;
  for (const w = weekStart(at); w < thisWeek; w.setDate(w.getDate() + 7), week++) {
    const end = new Date(w); end.setDate(end.getDate() + 7);
    const inWeek = runs.filter(r => { const t = new Date(r.start); return t >= w && t < end });
    const done = new Set(inWeek.map(r => localDay(r.start))).size;
    // The week you set this up in only counts the days that were left.
    const from = week === 1 ? (at.getDay() + 6) % 7 : 0, want = plan.days.filter(d => (d + 6) % 7 >= from).length;
    // Two runs that felt too hard make a rough week. A way too hard one counts as two, a bit hard as half.
    const rough = inWeek.some(r => r.hurt) || inWeek.reduce((n, r) => n + [0, 0, 0, 0, 0, .5, 1, 2][effortOf(r)], 0) >= 2;
    const wasLight = light;
    light = false;
    if (!done && want) { m = Math.max(RUN_LOW, m * 0.85); up = 0 }
    else if (wasLight) up = 0;                                     // the week after a lighter one picks up where it was
    else if (want >= 2 && done >= want * 0.7 && !rough) {
      if (m < to) { m = Math.min(to, m * GROW); if (++up === 3) light = true }
    } else up = 0;
  }
  return { min: Math.round(light ? m * 0.8 : m), light, week };
}

// The longest run of the last 30 days, in minutes. With nothing logged yet, what you said you can run.
function longestLately(plan, runs, now = Date.now()) {
  const l = runs.filter(r => now - new Date(r.start) < 30 * DAY_MS).map(minOf);
  return l.length ? Math.max(...l) : plan.min;
}

/**
 * The week, Monday first. days: seven of { wd, run, legs, sport, past, done } where run = a day you run,
 * legs = a leg day (done or coming), sport = a soccer day, done = minutes already run that day.
 * lastLegs / lastSport: was Sunday before it a leg or soccer day?
 * Returns seven of null (no run) or { k, min, why, tag, opt } where tag = why in a few words and opt = fine to skip.
 */
function planRuns(plan, days, { min, light, week }, { longest = plan.min, lastLegs = false, lastSport = false, hadLong = false } = {}) {
  const n = plan.days.length, legsB = i => (i ? days[i - 1].legs : lastLegs), sportB = i => (i ? days[i - 1].sport : lastSport);
  const hardish = i => days[i].legs || days[i].sport;
  // The long run: your day if it is free, else the freshest day left this week.
  const longMin = Math.min(Math.round(min * 1.5), Math.ceil(longest * GROW));
  let long = -1;
  if (n >= 3 && !light && !hadLong && longMin >= Math.max(12, min + 2)) {
    let best = -Infinity;
    days.forEach((d, i) => {
      if (!d.run || d.past || d.done || hardish(i)) return;
      const s = (d.wd === plan.long ? 6 : 0) - (legsB(i) ? 3 : 0) - (sportB(i) ? 3 : 0) - (i < 6 && hardish(i + 1) ? 2 : 0) + (d.wd === 0 || d.wd === 6 ? 1 : 0) + i / 100;
      if (s > best) { best = s; long = i }
    });
  }
  // One livelier run a week, once easy running is a habit. Soccer already is that session.
  let pick = -1;
  if (plan.lv !== 'new' && week >= 4 && n >= 4 && !light && min >= 18 && !days.some(d => d.sport)) {
    pick = days.findIndex((d, i) => d.run && !d.past && !d.done && !hardish(i) && !legsB(i) && i !== long && Math.abs(i - long) > 1 && !(i < 6 && hardish(i + 1)));
  }
  const small = f => Math.max(RUN_LOW, Math.round(min * f));
  return days.map((d, i) => {
    if (!d.run) return null;
    if (d.sport) return { k: 'short', min: RUN_LOW, opt: true, tag: 'Soccer already is your run', why: 'Soccer already is your run today. Skip this one or just loosen up.' };
    if (d.legs) return { k: 'short', min: small(0.6), tag: 'Leg day, so after lifting', why: 'Leg day, so it stays short. Lift first, run after.' };
    if (i === long) return { k: 'long', min: longMin, tag: 'Your longest this week', why: 'Your longest this week, on the day your legs are freshest.' };
    if (n >= 6 && long >= 0 && i === long + 1) return { k: 'short', min: small(0.6), tag: 'The day after your long run', why: 'The day after your long run, so take it easy.' };
    if (sportB(i)) return { k: 'short', min: small(0.7), tag: 'The day after soccer', why: 'The day after soccer, so it stays short.' };
    if (i === pick) return { k: 'pick', min, tag: 'The livelier one this week', why: 'The one livelier run of your week.' };
    return { k: 'easy', min, tag: legsB(i) ? 'Slow, legs were yesterday' : 'Easy pace, any time today', why: light ? 'A lighter week, so the last three can sink in.' : legsB(i) ? 'Yesterday was legs. They may feel heavy, so slow down.' : 'Easy, so you can run again tomorrow.' };
  });
}

// The run as steps: [{ n, s, t }] with t = walk, slow, run or fast. New runners start with walk breaks that fade over the weeks.
function runSteps(k, min, lv, week = 1) {
  if (k === 'free' || !min) return [];
  const total = min * 60, out = [], add = (n, s, t) => { if (s > 0) out.push({ n, s, t }) };
  const left = () => total - out.reduce((a, x) => a + x.s, 0);
  if (lv === 'new' && week < 8) {
    const run = (1 + week) * 60;
    add('Brisk walk', 120, 'walk');
    while (left() > 60) { add('Easy run', Math.min(run, left() - 60), 'run'); if (left() > 120) add('Walk', 60, 'walk') }
    add('Walk it off', left(), 'walk');
    return out;
  }
  add('Start slow', Math.min(180, total / 4), 'slow');
  if (k === 'pick') {
    const tail = 5 * 90 + 60;
    add('Easy', left() - tail, 'run');
    for (let i = 0; i < 5; i++) { add(`Quick ${i + 1} of 5`, 20, 'fast'); add('Easy', 70, 'run') }
    add('Ease off', left(), 'run');
    return out;
  }
  add('Easy', left(), 'run');
  return out;
}
// Where you are in those steps after sec seconds: { i, left } or null once they are done.
function stepAtSec(steps, sec) {
  for (let i = 0, t = 0; i < steps.length; i++) { t += steps[i].s; if (sec < t) return { i, left: Math.ceil(t - sec) } }
  return null;
}

// "9:42" per mile, or '' when there is no distance or it can't be right.
function paceOf(sec, mi) {
  if (!(sec > 0 && mi > 0)) return '';
  const p = Math.round(sec / mi);
  return p >= 180 && p <= 3600 ? `${Math.floor(p / 60)}:${String(p % 60).padStart(2, '0')}` : '';
}
// Minutes typed as "24", "24.5", "24:30" or "1:02:10", as seconds. 0 when it isn't a time.
function secOf(txt) {
  const t = String(txt ?? '').trim();
  if (/^\d{1,3}([.,]\d+)?$/.test(t)) return Math.round(parseFloat(t.replace(',', '.')) * 60);
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/.exec(t);
  return m && +m[3] < 60 ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] : 0;
}
const runClock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` };

if (typeof module !== 'undefined') module.exports = { RUN_KIND, RUN_LV, RUN_LOW, runLevel, longestLately, planRuns, runSteps, stepAtSec, paceOf, secOf, runClock };
