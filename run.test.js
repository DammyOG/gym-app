// Run: node run.test.js — the running plan: how long, how it grows, and where each run goes.
const assert = require('assert');
const { runLevel, longestLately, planRuns, runSteps, stepAtSec, paceOf, secOf, runClock, RUN_LOW, RUN_LV } = require('./run.js');

const at = (d, h = 9) => new Date(2027, 0, d, h).toISOString();     // Jan 4, 2027 is a Monday
const run = (d, min, more = {}) => ({ start: at(d), sec: min * 60, ...more });
const ALL = [0, 1, 2, 3, 4, 5, 6], plan = { days: ALL, min: 15, to: 30, lv: 'some', at: at(4, 8) };
const weeks = (k, min = 15, more) => Array.from({ length: k * 7 }, (_, i) => run(4 + i, min, more));

// --- growth ---
assert.deepStrictEqual(runLevel(plan, [], new Date(at(6))), { min: 15, light: false, week: 1 }, 'the first week is what you said');
assert.strictEqual(runLevel(plan, weeks(1), new Date(at(12))).min, 17, 'a full week grows it a little');
{
  let prev = 15, lights = 0;
  for (let w = 1; w <= 30; w++) {
    const l = runLevel(plan, weeks(w), new Date(at(4 + 7 * w, 12)));
    if (l.light) lights++; else { assert(l.min <= Math.ceil(prev * 1.1) + 1, `week ${w} jumped from ${prev} to ${l.min}`); prev = l.min }
    assert(l.min <= 30, 'never past the goal');
  }
  assert.strictEqual(prev, 30, 'gets to the goal in the end');
  assert(lights >= 2, 'has lighter weeks on the way');
}
assert.strictEqual(runLevel(plan, weeks(1).slice(0, 3), new Date(at(12))).min, 15, 'half a week holds');
assert.strictEqual(runLevel(plan, [], new Date(at(12))).min, 13, 'a week off steps back');
assert(runLevel(plan, [], new Date(at(4 + 7 * 30))).min >= RUN_LOW, 'never under the floor');
assert.strictEqual(runLevel(plan, weeks(1, 15, { feel: 'hard' }), new Date(at(12))).min, 15, 'hard weeks hold');
assert.strictEqual(runLevel(plan, [{ ...weeks(1, 15)[0], feel: 'good', fl: 5 }, ...weeks(1, 15).slice(1)], new Date(at(12))).min, 17, 'one a bit hard still grows');
assert.strictEqual(runLevel(plan, [{ ...weeks(1, 15)[0], feel: 'hard', fl: 7 }, ...weeks(1, 15).slice(1)], new Date(at(12))).min, 15, 'one way too hard run holds the week');
assert.strictEqual(runLevel(plan, [...weeks(1), run(8, 15, { hurt: 1 })], new Date(at(12))).min, 15, 'something hurt holds');
// Two runs on one day are one day done.
assert.strictEqual(runLevel(plan, Array.from({ length: 7 }, () => run(5, 5)), new Date(at(12))).min, 15);
// Set up on a Sunday: that one run is not a week of running.
assert.strictEqual(runLevel({ ...plan, at: at(10) }, [run(10, 15)], new Date(at(12))).min, 15);
assert.strictEqual(longestLately(plan, []), 15);
assert.strictEqual(longestLately(plan, [run(4, 22), run(5, 12)], +new Date(at(8))), 22);
assert.strictEqual(longestLately(plan, [run(4, 22)], +new Date(at(60))), 15, 'older than 30 days no longer counts');

// --- the week ---
const week = (over = {}) => [1, 2, 3, 4, 5, 6, 0].map((wd, i) => ({ wd, run: true, legs: false, sport: false, past: false, done: 0, ...over[i] }));
const lv = { min: 20, light: false, week: 5 };
{
  const w = planRuns(plan, week({ 1: { legs: true }, 3: { legs: true } }), lv, { longest: 40 });
  assert.strictEqual(w.length, 7); assert(w.every(Boolean), 'daily means daily');
  assert(w[1].k === 'short' && w[3].k === 'short' && w[1].min < 20, 'short on leg days');
  assert.strictEqual(w.filter(r => r.k === 'long').length, 1, 'one long run');
  assert(w.findIndex(r => r.k === 'long') >= 5, 'on the weekend, away from legs');
  assert(w.filter(r => r.k === 'pick').length <= 1);
}
// Every mix of leg days, soccer days and running days keeps the rules.
for (let run7 = 1; run7 < 128; run7++) for (let legs = 0; legs < 128; legs += 3) for (const sport of [0, 1, 32, 66]) for (const long of [undefined, 3, 6]) {
  const days = week(); days.forEach((d, i) => { d.run = !!(run7 >> i & 1); d.legs = !!(legs >> i & 1); d.sport = !!(sport >> i & 1) });
  for (const l of [lv, { min: 10, light: false, week: 1 }, { min: 24, light: true, week: 4 }]) {
    const longest = 22, w = planRuns({ ...plan, long, days: days.filter(d => d.run).map(d => d.wd) }, days, l, { longest });
    const nLong = w.filter(r => r?.k === 'long').length;
    assert(nLong <= 1 && (!l.light || !nLong));
    w.forEach((r, i) => {
      assert.strictEqual(!!r, days[i].run, 'a run on your days and only there');
      if (!r) return;
      assert(r.min >= RUN_LOW && r.min <= Math.max(l.min, Math.ceil(longest * 1.1)), `${r.k} of ${r.min} min is too long`);
      if (days[i].legs || days[i].sport) assert(r.k === 'short' && r.min <= Math.max(RUN_LOW, l.min * 0.6 + 1), 'hard days get short runs');
      if (r.k === 'pick') assert(!days[i].legs && !days[i - 1]?.legs && !days[i + 1]?.legs && w[i - 1]?.k !== 'long' && w[i + 1]?.k !== 'long', 'pick-ups sit away from legs and the long run');
      assert(r.why);
    });
  }
}
assert.strictEqual(planRuns({ ...plan, long: 3 }, week(), lv, { longest: 40 })[2].k, 'long', 'your own long day wins');
assert.notStrictEqual(planRuns({ ...plan, long: 3 }, week({ 2: { legs: true } }), lv, { longest: 40 })[2].k, 'long', 'unless it is a leg day');
assert(!planRuns(plan, week(), lv, { longest: 40, hadLong: true }).some(r => r.k === 'long'), 'only one long run a week');
assert(planRuns(plan, week({ 5: { sport: true } }), lv, {})[5].opt, 'optional on soccer day');
assert(!planRuns({ ...plan, lv: 'new' }, week(), lv, { longest: 40 }).some(r => r.k === 'pick'), 'no pick-ups for new runners');

assert(!planRuns(plan, week(), { min: 10, light: false, week: 1 }, { longest: 10 }).some(r => r.k === 'long'), 'an 11-minute run is not a long one');

// --- the steps add up to the run ---
for (const k of ['easy', 'short', 'long', 'pick']) for (const l of Object.keys(RUN_LV)) for (let w = 1; w <= 9; w++) for (let min = k === 'pick' ? 18 : RUN_LOW; min <= 90; min++) {
  const s = runSteps(k, min, l, w);
  assert.strictEqual(Math.round(s.reduce((n, x) => n + x.s, 0)), min * 60, `${k} ${l} week ${w}, ${min} min`);
  assert(s.every(x => x.s > 0 && x.n));
}
assert(runSteps('easy', 15, 'new', 1).filter(s => s.t === 'walk').length > 2, 'walk breaks at first');
assert(!runSteps('easy', 15, 'new', 8).some(s => s.t === 'walk'), 'and none after eight weeks');
assert.deepStrictEqual(runSteps('free', 0), []);
{
  const s = [{ s: 60 }, { s: 30 }];
  assert.deepStrictEqual(stepAtSec(s, 0), { i: 0, left: 60 }); assert.deepStrictEqual(stepAtSec(s, 60), { i: 1, left: 30 });
  assert.deepStrictEqual(stepAtSec(s, 89.5), { i: 1, left: 1 }); assert.strictEqual(stepAtSec(s, 90), null);
}

// --- numbers you type ---
assert.strictEqual(paceOf(1200, 2), '10:00'); assert.strictEqual(paceOf(1165, 2.0), '9:43'); assert.strictEqual(paceOf(1200, 0), ''); assert.strictEqual(paceOf(60, 5), '');
assert.strictEqual(secOf('24'), 1440); assert.strictEqual(secOf('24.5'), 1470); assert.strictEqual(secOf('24:30'), 1470); assert.strictEqual(secOf('1:02:10'), 3730);
for (const bad of ['', 'abc', '24:75', '-5', null, undefined]) assert.strictEqual(secOf(bad), 0);
assert.strictEqual(runClock(59), '0:59'); assert.strictEqual(runClock(3730), '1:02:10');
console.log('run: all good');
