// Run: node sync.test.js — checks how two devices' copies of Rep's data are combined.
const assert = require('assert');
const { mergeDb, idsOf, noteGone, sameData } = require('./sync.js');
const w = (start, extra) => ({ start, ex: [], ...extra });

// Workouts from both devices are kept, newest first, with no repeats.
let phone = { saved: 200, workouts: [w('2026-12-03'), w('2026-12-01')], routines: [{ id: 'r1', name: 'Push' }], custom: [], restSec: 90 };
let tablet = { saved: 100, workouts: [w('2026-12-02'), w('2026-12-01')], routines: [{ id: 'r2', name: 'Pull' }], custom: [{ id: 'custom-1', n: 'Sled' }], restSec: 120 };
let m = mergeDb(phone, tablet);
assert.deepStrictEqual(m.workouts.map(x => x.start), ['2026-12-03', '2026-12-02', '2026-12-01']);
assert.deepStrictEqual(m.routines.map(r => r.id), ['r1', 'r2']);
assert.deepStrictEqual(m.custom.map(c => c.id), ['custom-1']);
assert.strictEqual(m.restSec, 90, 'a single setting comes from the copy saved last');
assert.strictEqual(m.saved, 200);
assert.ok(sameData(mergeDb(tablet, phone), m), 'the order the copies are given in does not matter');

// The same workout edited on one device: the newer copy of it wins.
m = mergeDb({ saved: 5, workouts: [w('a', { feel: 'easy' })] }, { saved: 9, workouts: [w('a', { feel: 'hard' })] });
assert.strictEqual(m.workouts.length, 1); assert.strictEqual(m.workouts[0].feel, 'hard');

// A workout deleted on the phone does not come back from the tablet.
phone = { saved: 1, workouts: [w('a'), w('b')], routines: [{ id: 'r1' }], custom: [] };
const before = idsOf(phone);
phone.workouts.splice(0, 1); phone.routines = []; phone.saved = 300;
noteGone(phone, before, 300);
assert.deepStrictEqual(phone.gone, { 'w:a': 300, 'r:r1': 300 });
m = mergeDb(phone, { saved: 250, workouts: [w('a'), w('b'), w('c')], routines: [{ id: 'r1' }, { id: 'r9' }], custom: [] });
assert.deepStrictEqual(m.workouts.map(x => x.start), ['c', 'b']);
assert.deepStrictEqual(m.routines.map(r => r.id), ['r9']);
// ...even when the device that deleted it is the older copy.
m = mergeDb({ saved: 900, workouts: [w('a'), w('b')] }, phone);
assert.deepStrictEqual(m.workouts.map(x => x.start), ['b']);
assert.deepStrictEqual(m.gone, { 'w:a': 300, 'r:r1': 300 });

// A workout in progress follows the copy saved last, and finishing it clears it everywhere.
m = mergeDb({ saved: 10, active: { start: 'x', ex: [] }, workouts: [] }, { saved: 20, active: null, workouts: [w('x')] });
assert.strictEqual(m.active, null); assert.strictEqual(m.workouts.length, 1);

// Runs from two devices come together the same way, and a deleted one stays deleted.
const run = (id, start) => ({ id, start, sec: 900 });
const one = { saved: 5, workouts: [], runs: [run('r1', '2026-12-01'), run('r2', '2026-12-02')], run: null };
const had = idsOf(one); one.runs.pop(); noteGone(one, had, 5);
m = mergeDb(one, { saved: 9, workouts: [], runs: [run('r3', '2026-12-03'), run('r2', '2026-12-02')] });
assert.deepStrictEqual(m.runs.map(r => r.id), ['r3', 'r1']);
assert.ok(!('runs' in mergeDb({ saved: 1 }, { saved: 2 })), 'data from before runs stays as it was');

// An empty or missing copy changes nothing.
assert.ok(sameData(mergeDb(phone, null), phone));
assert.ok(sameData(mergeDb({ workouts: [], routines: [], custom: [] }, tablet), tablet));
assert.ok(sameData({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1, saved: 7 }), 'key order and the save time are ignored');
assert.ok(!sameData({ a: [1, 2] }, { a: [2, 1] }));
console.log('sync tests passed');
