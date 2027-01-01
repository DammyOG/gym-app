// Run: node learn.test.js. What Rep reads from your last workouts: skipped sets, tired legs, time off, your pace and your heart rate.
const assert = require('assert');
const { setHabit, credit, timeOff, legWork, planDay, holdBack, minPerSet, topRate, ranHot, fairRuns } = require('./learn.js');
const { suggest } = require('./coach.js'), { runLevel } = require('./run.js');
const lib = new Map(require('./exercises.json').map(e => [e.id, e])), find = id => lib.get(id);
const now = Date.parse('2027-01-04T18:00:00Z'), ago = h => new Date(now - h * 36e5).toISOString();
const BENCH = 'Barbell_Bench_Press_-_Medium_Grip', SQUAT = 'Barbell_Squat', ROW = 'Bent_Over_Barbell_Row', CURL = 'Barbell_Curl', PLANK = 'Plank';
const day = [[BENCH, 4, '8–10'], [SQUAT, 4, '8–10'], [ROW, 4, '8–10'], [CURL, 3, '10–12'], [PLANK, 3, '30 sec']].map(([id, s, r]) => ({ id, n: id, t: { s, r } }));
const ex = (id, planned, done, over = {}) => ({ id, t: { s: planned, r: '8–10' }, sets: Array.from({ length: done }, () => ({ w: 100, r: 10 })), ...over });
const wo = (h, list, over = {}) => ({ start: ago(h), end: ago(h - 1), rid: 'a', ex: list, ...over });
const io = (past, over = {}) => ({ find, past, lastOf: id => past.flatMap(w => w.ex).find(x => x.id === id), starts: past.map(w => w.start), soccer: [], runs: [], now, ...over });
const counts = p => p.ex.map(x => x.t.s);

// --- skipped sets ---
// The day this was built for: the 4th set left out on every lift. Once is enough, and it stays that way.
const all3 = h => wo(h, [ex(BENCH, 4, 3), ex(SQUAT, 4, 3), ex(ROW, 4, 3), ex(CURL, 3, 3)]);
let p = planDay(day, io([all3(48)]));
assert.deepStrictEqual(counts(p), [3, 3, 3, 3, 3]); assert.deepStrictEqual([p.why.sets.all, p.why.sets.was, p.why.sets.now], [true, 4, 3]);
assert.deepStrictEqual(day.map(x => x.t.s), [4, 4, 4, 3, 3], 'the routine itself is left alone');
p = planDay(day, io([wo(48, [ex(BENCH, 3, 3), ex(SQUAT, 3, 3), ex(ROW, 3, 3), ex(CURL, 3, 3)]), all3(96)]));
assert.deepStrictEqual(counts(p), [3, 3, 3, 3, 3], 'doing the 3 that were planned keeps it at 3');
// Adding the 4th back yourself brings it back.
assert.deepStrictEqual(counts(planDay(day, io([wo(48, [ex(BENCH, 3, 4), ex(SQUAT, 3, 4), ex(ROW, 3, 4), ex(CURL, 3, 3)]), all3(96)]))), [4, 4, 4, 3, 3]);
// One lift once says nothing. Twice in a row does.
const one = (h, n) => wo(h, [ex(BENCH, 4, n), ex(SQUAT, 4, 4), ex(ROW, 4, 4), ex(CURL, 3, 3)]);
assert.deepStrictEqual(planDay(day, io([one(48, 3)])).why, {});
p = planDay(day, io([one(48, 3), one(96, 2)]));
assert.deepStrictEqual(counts(p), [3, 4, 4, 3, 3]); assert.strictEqual(p.why.sets.all, false); assert.deepStrictEqual(p.why.sets.add, { [BENCH]: 1 });
// Never under 2 sets, whatever you left out.
assert.deepStrictEqual(counts(planDay(day, io([one(48, 1), one(96, 1)]))), [2, 4, 4, 3, 3]);
// "Put it back": what came before doesn't count any more.
assert.deepStrictEqual(planDay(day, io([all3(48)], { keep: ago(24) })).why, {});
// ...but the workout you put them back in does: skip them again and they go again.
assert.deepStrictEqual(counts(planDay(day, io([all3(48), all3(96)], { keep: ago(48) }))), [3, 3, 3, 3, 3]);
// Short on time or tired, a lighter day, a fix, the day after soccer: not habits.
for (const over of [{ say: { min: 25 } }, { say: { tired: true } }]) assert.deepStrictEqual(planDay(day, io([{ ...all3(48), ...over }])).why, {});
for (const mark of [{ ease: .9 }, { light: 1 }, { cap: 50 }, { fx: 1 }, { after: 'soccer' }])
  assert.deepStrictEqual(setHabit(day, [wo(48, [BENCH, SQUAT, ROW].map(id => ex(id, 4, 3, mark)))]).ids, {});
// ...and such a day doesn't wipe out a habit from before it.
assert.deepStrictEqual(counts(planDay(day, io([wo(48, [BENCH, SQUAT, ROW].map(id => ex(id, 4, 2, { after: 'back' }))), all3(96)]))), [3, 3, 3, 3, 3]);

// --- a skipped set doesn't hold the weight back ---
const four = { id: BENCH, t: { s: 4, r: '8–10' } }, next = (x, past) => { const c = credit(x, past); return suggest(c.x, find(x.id), c.past) };
assert.strictEqual(suggest(four, find(BENCH), [ex(BENCH, 4, 3)]).w, 100, 'before: stuck at the same weight');
assert.strictEqual(next(four, [ex(BENCH, 4, 3)]).w, 105, 'after: up a step');
assert.strictEqual(next(four, [ex(BENCH, 4, 2)]).w, 100, 'two sets short is still short');
assert.strictEqual(next({ ...four, t: { s: 2, r: '8–10' } }, [ex(BENCH, 2, 1)]).w, 100, 'one set is not enough to go by');
// A bad leg day after soccer isn't held against you, a good one counts, and two bad ones in a row do count.
const low = over => ({ id: SQUAT, sets: [{ w: 200, r: 6 }, { w: 200, r: 5 }], ...over }), good = { id: SQUAT, sets: [{ w: 200, r: 9 }, { w: 200, r: 9 }] };
assert.strictEqual(credit({ id: SQUAT, t: { s: 3, r: '8–10' } }, [low({ after: 'soccer' }), good]).past[0], good);
assert.strictEqual(credit({ id: SQUAT, t: { s: 3, r: '8–10' } }, [{ ...good, after: 'soccer' }, good]).past.length, 2);
assert.strictEqual(credit({ id: SQUAT, t: { s: 3, r: '8–10' } }, [low({ after: 'soccer' }), low({ after: 'soccer' }), good]).past.length, 2);

// --- legs after soccer or a long run ---
const match = h => ({ t: 'soccer', start: ago(h + 1.5), end: ago(h) }), full = h => wo(h, [ex(BENCH, 4, 4), ex(SQUAT, 4, 4), ex(ROW, 4, 4), ex(CURL, 3, 3)]);
p = planDay(day, io([full(96)], { soccer: [match(20)] }));
assert.deepStrictEqual(counts(p), [4, 3, 4, 3, 3], 'only the squat loses a set'); assert.strictEqual(p.why.legs.k, 'soccer');
assert.deepStrictEqual(planDay(day, io([full(96)], { soccer: [match(50)] })).why, {}, 'two days later it is over');
assert.deepStrictEqual(planDay(day, io([full(96)], { soccer: [{ start: ago(20), end: ago(19.8) }] })).why, {}, 'a kickabout of 12 minutes is not a match');
const run = (h, min, over = {}) => ({ start: ago(h), end: ago(h - min / 60), sec: min * 60, k: 'easy', ...over });
p = planDay(day, io([full(96)], { runs: [run(22, 40, { k: 'long' })] }));
assert.deepStrictEqual(counts(p), [4, 4, 4, 3, 3]); assert.strictEqual(p.why.legs.k, 'run');
assert.strictEqual(legWork([], [run(22, 20)], now), null); assert.strictEqual(legWork([], [run(40, 60)], now), null);
// Soccer the day before every leg day must not freeze the squat for good.
const held = wo(96, [ex(BENCH, 4, 4), ex(SQUAT, 3, 3, { after: 'soccer' }), ex(ROW, 4, 4), ex(CURL, 3, 3)]);
assert.deepStrictEqual(planDay(day, io([held], { soccer: [match(20)] })).why, {});
// No legs in today's plan: nothing to say.
assert.deepStrictEqual(planDay([day[0], day[2], day[3]].filter(x => x.id !== ROW), io([full(96)], { soccer: [match(20)] })).why, {});
const up = { w: 205, r: '8', dir: 'up', why: 'x' };
assert.deepStrictEqual(holdBack(up, { sets: [{ w: 200, r: 10 }] }, 'Soccer'), { w: 200, r: '10', dir: 'same', why: 'Soccer' });
assert.strictEqual(holdBack({ ...up, dir: 'down', w: 190 }, { sets: [{ w: 200, r: 10 }] }, '').w, 190); assert.strictEqual(holdBack(null, null, ''), null);

// --- time off ---
const D = n => now - n * 864e5;
assert.strictEqual(timeOff([], now), null); assert.strictEqual(timeOff([D(13)], now), null);
assert.deepStrictEqual(timeOff([D(14), D(16)], now), { days: 14, ease: .9, first: true });
assert.deepStrictEqual(timeOff([D(30)], now), { days: 30, ease: .8, first: true });
assert.strictEqual(timeOff([D(2), D(17)], now), null, 'back after two weeks: one easy day is enough');
assert.deepStrictEqual(timeOff([D(2), D(40)], now), { days: 38, ease: .9, first: false });
assert.strictEqual(timeOff([D(2), D(4), D(40)], now), null);
p = planDay(day, io([full(16 * 24)], { soccer: [match(20)] }));
assert.deepStrictEqual(counts(p), [3, 3, 3, 2, 3]); assert.ok(p.why.back && !p.why.legs, 'one reason at a time');
// Undo adds up: what was taken off is exactly what is noted.
for (const q of [planDay(day, io([all3(16 * 24)])), planDay(day, io([all3(96)], { soccer: [match(20)] }))]) {
  const add = {}; for (const w of Object.values(q.why)) for (const k in w.add) add[k] = (add[k] || 0) + w.add[k];
  assert.deepStrictEqual(q.ex.map(x => x.t.s + (add[x.id] || 0)), day.map(x => x.t.s));
}

// --- your own pace ---
const long = (min, sets) => ({ start: ago(100), end: new Date(Date.parse(ago(100)) + min * 6e4).toISOString(), ex: [ex(BENCH, sets, sets)] });
assert.strictEqual(minPerSet([long(60, 20), long(60, 20)]), null);
assert.strictEqual(minPerSet([long(60, 20), long(70, 20), long(600, 20), long(64, 20), long(56, 20)]), 3.2, 'a workout left running all day changes nothing');
assert.strictEqual(minPerSet([long(10, 20), long(10, 20), long(10, 20)]), 1.5);

// --- heart rate on easy runs ---
const hr = (h, avg, over = {}) => run(h, 20, { hr: avg, max: avg + 12, ...over });
assert.strictEqual(topRate([], [hr(20, 160)]), null, 'only easy runs: no idea where your top is, so no verdict');
assert.strictEqual(topRate([{ max: 192 }], [hr(20, 160)]), 192); assert.strictEqual(topRate([], [hr(20, 170, { feel: 'hard' })]), 182); assert.strictEqual(topRate([], [], 190), 190);
assert.ok(ranHot(hr(20, 168), 192)); assert.ok(!ranHot(hr(20, 150), 192)); assert.ok(!ranHot(hr(20, 168), null));
assert.ok(!ranHot(hr(20, 168, { feel: 'easy' }), 192), 'you said it was easy, so it was'); assert.ok(!ranHot(hr(20, 168, { k: 'pick' }), 192)); assert.ok(!ranHot(run(20, 20), 192));
// Two easy runs run hard in a week: the week after doesn't get longer. Without the watch it would have.
const mon = new Date(2027, 0, 4, 9).getTime(), plan = { days: [1, 3, 5], min: 15, to: 30, lv: 'some', at: mon }, wk = [0, 2, 4].map(d => ({ start: new Date(mon + d * 864e5).toISOString(), sec: 900, k: 'easy', hr: 170, max: 180 }));
const then = mon + 8 * 864e5;
assert.ok(runLevel(plan, wk, then).min > 15); assert.strictEqual(runLevel(plan, fairRuns(wk, 192), then).min, 15);
console.log('learn ok');
