// Run: node watch.test.js — watch workouts find the right run or lift, once, and never undo what you typed.
const assert = require('assert');
const { takeWatch, sameTime } = require('./watch.js');
const iso = (h, m = 0, d = 4) => new Date(Date.UTC(2027, 0, d, h, m)).toISOString();
const item = (t, h, m, min, more = {}) => ({ id: `${iso(h, m)} ${t}`, t, name: t, start: iso(h, m), end: iso(h, m + min), sec: min * 60, ...more });
const again = (db, items) => { const was = JSON.stringify(db), o = takeWatch(db, items); assert.deepStrictEqual(o, { runs: 0, lifts: 0 }); assert.strictEqual(JSON.stringify(db), was, 'a second time changes nothing') };

// A run started on the watch alone.
let db = { workouts: [], runs: [] }, it = item('run', 12, 0, 24, { mi: 2.4, hr: 150, max: 171, kcal: 240 });
assert.deepStrictEqual(takeWatch(db, [it], () => 'easy'), { runs: 1, lifts: 0 });
assert.deepStrictEqual(db.runs[0], { id: 'w' + it.id, wid: it.id, start: it.start, end: it.end, sec: 1440, mi: 2.4, k: 'easy', src: 'watch', hr: 150, max: 171, kcal: 240 });
again(db, [it]);
// Heart rate that shows up on a later send is filled in.
takeWatch(db, [{ ...it, hr: 152 }]); assert.strictEqual(db.runs[0].hr, 152); assert.strictEqual(db.runs.length, 1);

// A run timed in Rep at the same time: one run, with the watch's distance and moving time.
db = { workouts: [], runs: [{ id: 'r1', start: iso(12, 1), end: iso(12, 25), sec: 1450, k: 'long', src: 'rep', feel: 'good' }] };
takeWatch(db, [it]);
assert.strictEqual(db.runs.length, 1); assert.strictEqual(db.runs[0].mi, 2.4); assert.strictEqual(db.runs[0].sec, 1440); assert.strictEqual(db.runs[0].feel, 'good'); assert.strictEqual(db.runs[0].k, 'long');
again(db, [it]);
// What you typed stays.
db = { workouts: [], runs: [{ id: 'r1', start: iso(12), end: iso(12, 20), sec: 1200, own: 1, mi: 2, k: 'easy', src: 'rep' }] };
takeWatch(db, [it]); assert.strictEqual(db.runs[0].mi, 2); assert.strictEqual(db.runs[0].sec, 1200); assert.strictEqual(db.runs[0].hr, 150);
// A run at another time is another run, newest first.
db = { workouts: [], runs: [{ id: 'r1', start: iso(8), end: iso(8, 20), sec: 1200, k: 'easy', src: 'rep' }] };
takeWatch(db, [it]); assert.deepStrictEqual(db.runs.map(r => r.src), ['watch', 'rep']);
// Deleted stays deleted.
db = { workouts: [], runs: [], gone: { ['n:w' + it.id]: 1 } };
assert.deepStrictEqual(takeWatch(db, [it]), { runs: 0, lifts: 0 }); assert.strictEqual(db.runs.length, 0);
// The tablet added the watch's copy first, then the phone's own run arrived.
db = { workouts: [], runs: [{ id: 'w' + it.id, wid: it.id, start: it.start, end: it.end, sec: 1440, k: 'free', src: 'watch', feel: 'hard' }, { id: 'r1', wid: it.id, start: iso(12, 1), end: iso(12, 25), sec: 1440, k: 'easy', src: 'rep' }] };
takeWatch(db, [it]); assert.strictEqual(db.runs.length, 1); assert.strictEqual(db.runs[0].id, 'r1'); assert.strictEqual(db.runs[0].feel, 'hard'); again(db, [it]);

// Lifting: heart rate joins the workout you logged; one Rep doesn't know is left alone, and so is soccer.
const lift = item('lift', 17, 5, 50, { hr: 118, max: 156, kcal: 310 });
db = { runs: [], workouts: [{ start: iso(17), end: iso(17, 58), name: 'Push', ex: [] }, { start: iso(9), end: iso(9, 40), name: 'Pull', ex: [] }] };
assert.deepStrictEqual(takeWatch(db, [lift, item('soccer', 20, 0, 90, { hr: 160 }), item('lift', 21, 0, 30)]), { runs: 0, lifts: 1 });
assert.strictEqual(db.workouts[0].hr, 118); assert.strictEqual(db.workouts[0].kcal, 310); assert.ok(!db.workouts[1].hr); assert.strictEqual(db.runs.length, 0);
again(db, [lift]);
assert.ok(!sameTime({ start: iso(1), end: iso(2) }, { start: iso(2), end: iso(3) }), 'back to back is not the same workout');
console.log('watch: all good');
