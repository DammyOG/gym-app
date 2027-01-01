// Run: node watch.test.js — watch workouts find the right run or lift, once, and never undo what you typed.
const assert = require('assert');
const { takeWatch, sameTime, rowsFor, putSets } = require('./watch.js');
const iso = (h, m = 0, d = 4) => new Date(Date.UTC(2027, 0, d, h, m)).toISOString();
const item = (t, h, m, min, more = {}) => ({ id: `${iso(h, m)} ${t}`, t, name: t, start: iso(h, m), end: iso(h, m + min), sec: min * 60, ...more });
const again = (db, items) => { const was = JSON.stringify(db), o = takeWatch(db, items); assert.deepStrictEqual(o, { runs: 0, lifts: 0, more: 0 }); assert.strictEqual(JSON.stringify(db), was, 'a second time changes nothing') };

// A run started on the watch alone.
let db = { workouts: [], runs: [] }, it = item('run', 12, 0, 24, { mi: 2.4, hr: 150, max: 171, kcal: 240 });
assert.deepStrictEqual(takeWatch(db, [it], () => 'easy'), { runs: 1, lifts: 0, more: 0 });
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
assert.deepStrictEqual(takeWatch(db, [it]), { runs: 0, lifts: 0, more: 0 }); assert.strictEqual(db.runs.length, 0);
// The tablet added the watch's copy first, then the phone's own run arrived.
db = { workouts: [], runs: [{ id: 'w' + it.id, wid: it.id, start: it.start, end: it.end, sec: 1440, k: 'free', src: 'watch', feel: 'hard' }, { id: 'r1', wid: it.id, start: iso(12, 1), end: iso(12, 25), sec: 1440, k: 'easy', src: 'rep' }] };
takeWatch(db, [it]); assert.strictEqual(db.runs.length, 1); assert.strictEqual(db.runs[0].id, 'r1'); assert.strictEqual(db.runs[0].feel, 'hard'); again(db, [it]);

// Lifting: heart rate joins the workout you logged. Soccer, and a lift Rep doesn't know, are kept as the watch's own.
const lift = item('lift', 17, 5, 50, { hr: 118, max: 156, kcal: 310 });
db = { runs: [], workouts: [{ start: iso(17), end: iso(17, 58), name: 'Push', ex: [] }, { start: iso(9), end: iso(9, 40), name: 'Pull', ex: [] }] };
assert.deepStrictEqual(takeWatch(db, [lift, item('soccer', 20, 0, 90, { hr: 160 }), item('lift', 21, 0, 30)]), { runs: 0, lifts: 1, more: 2 });
assert.deepStrictEqual(db.watch.map(w => w.t), ['lift', 'soccer']); assert.strictEqual(db.watch[1].hr, 160); assert.strictEqual(db.watch[1].id, 'w' + db.watch[1].wid);
assert.strictEqual(db.workouts[0].hr, 118); assert.strictEqual(db.workouts[0].kcal, 310); assert.ok(!db.workouts[1].hr); assert.strictEqual(db.runs.length, 0);
again(db, [lift]);

// --- workouts only the watch knows ---
const { mergeDb, idsOf, noteGone, sameData } = require('./sync.js');
const copy = x => JSON.parse(JSON.stringify(x)), two = (a, b) => { const m = mergeDb(a, b); assert.ok(sameData(m, mergeDb(b, a)), 'either way round'); return m };
const change = (d, fn, t) => { const had = idsOf(d); fn(d); d.saved = t; noteGone(d, had, t); return d };
let m0;
const bowl = item('other', 20, 0, 70, { name: 'Bowling', hr: 96, kcal: 280 }), fst = { ...lift, name: 'Functional Strength Training' };
// Data from before this version, with no list of its own.
db = { saved: 1, workouts: [], routines: [], custom: [] };
assert.deepStrictEqual(takeWatch(db, [bowl, fst]), { runs: 0, lifts: 0, more: 2 }); again(db, [bowl, fst]);
assert.deepStrictEqual(db.watch[1], { id: 'w' + lift.id, wid: lift.id, t: 'lift', name: 'Functional Strength Training', start: lift.start, end: lift.end, sec: 3000, hr: 118, max: 156, kcal: 310 });
assert.deepStrictEqual(db.workouts, [], 'nothing without sets goes in with the workouts');
// It stays after the server lets go of it, and a later send can fill in what was blank.
again(db, []); m0 = copy(db); takeWatch(m0, [{ ...bowl, hr: 101 }]); assert.strictEqual(m0.watch[0].hr, 101);
const phone = copy(db), tablet = copy(db);

// Deleted on the phone: gone there, gone on the tablet, and the next send doesn't bring it back.
let p = change(copy(phone), d => { d.watch = d.watch.filter(w => w.name !== 'Bowling') }, 5), m = two(p, { ...copy(tablet), saved: 9 });
assert.deepStrictEqual(m.watch.map(w => w.t), ['lift']); again(m, [bowl, fst]); again(p, [bowl, fst]);

// Sets added on the phone: one workout with the watch's time and heart rate, on both devices.
const sets = { id: 'w' + lift.id, name: 'Push', rid: 'r1', ex: [{ id: 'bench', n: 'Bench', t: { s: 3, r: '8' }, sets: [{ w: '135', r: '8' }, { w: '132,5', r: '7' }, { w: '', r: '' }] }, { id: 'dip', n: 'Dip', sets: [{ w: '', r: '12' }] }, { id: 'fly', n: 'Fly', sets: [{ w: '30', r: '' }] }] };
p = change(copy(phone), d => putSets(d, sets), 5);
assert.deepStrictEqual(p.workouts, [{ start: lift.start, end: lift.end, name: 'Push', rid: 'r1', ex: [{ id: 'bench', n: 'Bench', t: { s: 3, r: '8' }, sets: [{ w: 135, r: 8 }, { w: 132.5, r: 7 }] }, { id: 'dip', n: 'Dip', sets: [{ w: 0, r: 12 }] }], wid: lift.id, src: 'watch', hr: 118, max: 156, kcal: 310 }]);
assert.deepStrictEqual(p.watch.map(w => w.name), ['Bowling']); again(p, [bowl, fst]);
m = two(p, { ...copy(tablet), saved: 9 }); assert.strictEqual(m.workouts.length, 1); assert.strictEqual(m.watch.length, 1); again(m, [bowl, fst]);
assert.strictEqual(putSets(m, sets), null, 'the same lift cannot be added twice');
// Corrected later: the same workout, new numbers.
putSets(m, { edit: true, id: lift.start, ex: [{ ...sets.ex[0], sets: [{ w: '140', r: '8' }] }] });
assert.strictEqual(m.workouts.length, 1); assert.deepStrictEqual(m.workouts[0].ex[0].sets, [{ w: 140, r: 8 }]); assert.strictEqual(m.workouts[0].rid, 'r1');
// ...and deleted after that: neither copy returns.
p = change(copy(p), d => { d.workouts = [] }, 12); again(p, [bowl, fst]);
m = two(p, { ...copy(tablet), saved: 20 }); assert.deepStrictEqual(m.workouts, []); assert.deepStrictEqual(m.watch.map(w => w.name), ['Bowling']); again(m, [bowl, fst]);
// Nothing filled in saves nothing.
p = copy(phone); assert.strictEqual(putSets(p, { ...sets, ex: [sets.ex[2]] }), null); assert.ok(sameData(p, phone));

// Logged in Rep too, and the watch's copy got there first: one workout, with the watch's numbers.
const logged = { start: iso(17), end: iso(17, 58), name: 'Push', ex: [{ id: 'bench', sets: [{ w: 135, r: 8 }] }] };
p = copy(phone); p.workouts.push(copy(logged)); let was = idsOf(p);
assert.deepStrictEqual(takeWatch(p, [bowl, fst]), { runs: 0, lifts: 1, more: 1 }); noteGone(p, was, 5); assert.strictEqual(p.workouts[0].hr, 118); assert.deepStrictEqual(p.watch.map(w => w.t), ['other']); again(p, [bowl, fst]);
// The same when the server no longer has the watch's copy.
p = copy(phone); p.workouts.push(copy(logged)); takeWatch(p, []); assert.strictEqual(p.workouts[0].hr, 118); assert.strictEqual(p.watch.length, 1);
// While you are still logging it, the watch's copy waits; if you throw yours away, it shows.
p = { workouts: [], active: { start: iso(17), ex: [] } }; takeWatch(p, [fst], undefined, +new Date(iso(18))); assert.deepStrictEqual(p.watch, []);
p.active = null; takeWatch(p, [fst]); assert.strictEqual(p.watch.length, 1);
// The watch stopped and started again in one workout: still one.
const a1 = item('lift', 17, 0, 25, { hr: 120 }), a2 = item('lift', 17, 28, 30, { hr: 124 });
p = { workouts: [copy(logged)] }; takeWatch(p, [a2, a1]); assert.strictEqual(p.workouts.length, 1); assert.deepStrictEqual(p.watch, []); again(p, [a2, a1]);
// A short ride to warm up is its own workout, but an hour of "Mixed Cardio" over the whole lift is the lift.
p = { workouts: [copy(logged)] }; takeWatch(p, [item('other', 17, 2, 10, { name: 'Indoor Cycle' })]); assert.strictEqual(p.watch.length, 1); assert.ok(!p.workouts[0].hr);
p = { workouts: [copy(logged)] }; takeWatch(p, [item('other', 17, 1, 55, { name: 'Mixed Cardio', hr: 130 })]); assert.strictEqual(p.watch.length, 0); assert.strictEqual(p.workouts[0].hr, 130);
// A device still on the old version passes the list along untouched.
m = mergeDb({ saved: 30, workouts: [], runs: [] }, phone); assert.strictEqual(m.watch.length, 2);

assert.deepStrictEqual(rowsFor({ sets: [{ w: 0, r: 10 }, { w: 45, r: 8, f: 'ok' }] }), [{ w: '', r: '10' }, { w: '45', r: '8' }]);
assert.strictEqual(rowsFor(null, { s: 4, r: '8' }).length, 4); assert.deepStrictEqual(rowsFor(), [{ w: '', r: '' }]);
assert.ok(!sameTime({ start: iso(1), end: iso(2) }, { start: iso(2), end: iso(3) }), 'back to back is not the same workout');
console.log('watch: all good');
