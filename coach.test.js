// Run: node coach.test.js — checks suggested weights, set-by-set adjustments and muscle load.
const assert = require('assert');
const { suggest, adjust, repRange, kindOf, roundW, muscleLoad, levelOf, musclesOf } = require('./coach.js');
const lib = new Map(require('./exercises.json').map(e => [e.id, e]));
const E = id => lib.get(id);
const bench = { id: 'Barbell_Bench_Press_-_Medium_Grip', t: { s: 3, r: '8–12' } };
const sets = (w, ...reps) => ({ sets: reps.map(r => ({ w, r })) });

assert.deepStrictEqual(repRange('8–12'), [8, 12]);
assert.deepStrictEqual(repRange('4-6'), [4, 6]);
assert.deepStrictEqual(repRange('10'), [10, 10]);
assert.deepStrictEqual(repRange(undefined), [8, 12]);
assert.strictEqual(repRange('30–60 sec'), null);
assert.strictEqual(kindOf(E('Barbell_Squat')), 'bar');
assert.strictEqual(kindOf(E('Pullups')), 'bw');
assert.strictEqual(kindOf({ e: 'barbell, dumbbell' }), 'bar');
assert.strictEqual(kindOf({ e: 'bench, dumbbell' }), 'db');
assert.strictEqual(kindOf({ id: 'custom-1', n: 'Mine' }), null);
assert.strictEqual(roundW('bar', 30), 45);
assert.strictEqual(roundW('db', 11), 10);
assert.strictEqual(roundW('db', 8.6), 7.5);

// First time: a light start on a loadable weight, bodyweight for bodyweight lifts, nothing for timed ones.
let s = suggest(bench, E(bench.id));
assert.strictEqual(s.dir, 'start'); assert.strictEqual(s.w, 65);
assert.strictEqual(suggest(bench, E(bench.id), [], { exp: 'advanced' }).w, 115);
assert.strictEqual(suggest({ id: 'Pullups', t: { s: 3, r: '8–12' } }, E('Pullups')).w, 0);
assert.strictEqual(suggest({ id: 'Plank', t: { s: 3, r: '30–60 sec' } }, E('Plank')), null);
assert.strictEqual(suggest({ id: 'Side_Lateral_Raise', t: { s: 3, r: '12–15' } }, E('Side_Lateral_Raise')).w, 12.5);

// Progressive overload: top of the range on every set adds a step; otherwise same weight, one more rep.
s = suggest(bench, E(bench.id), [sets(135, 12, 12, 12)]);
assert.strictEqual(s.dir, 'up'); assert.strictEqual(s.w, 140); assert.strictEqual(s.r, '8');
s = suggest(bench, E(bench.id), [sets(135, 12, 10, 9)]);
assert.strictEqual(s.dir, 'same'); assert.strictEqual(s.w, 135); assert.strictEqual(s.r, '10');
// Not all target sets done: no jump yet.
assert.strictEqual(suggest(bench, E(bench.id), [sets(135, 12, 12)]).dir, 'same');
// Heavy lower-body barbell lifts jump 10.
assert.strictEqual(suggest({ id: 'Barbell_Squat', t: { s: 3, r: '5' } }, E('Barbell_Squat'), [sets(225, 5, 5, 5)]).w, 235);

// Feedback wins over reps.
const fb = (w, f, ...reps) => ({ sets: reps.map((r, i) => ({ w, r, ...(i === reps.length - 1 ? { f } : {}) })) });
s = suggest(bench, E(bench.id), [fb(135, 'hard', 12, 12, 12)]);
assert.strictEqual(s.dir, 'down'); assert.strictEqual(s.w, 130);
s = suggest(bench, E(bench.id), [fb(135, 'easy', 9, 9, 9)]);
assert.strictEqual(s.dir, 'up'); assert.strictEqual(s.w, 140);
s = suggest(bench, E(bench.id), [fb(135, 'easy', 12, 12, 12)]);
assert.strictEqual(s.w, 145); // easy and topped out: two steps

// A rating on a lighter warm-up set doesn't count once you moved up.
s = suggest(bench, E(bench.id), [{ sets: [{ w: 125, r: 10, f: 'easy' }, { w: 135, r: 10 }] }]);
assert.strictEqual(s.dir, 'same'); assert.strictEqual(s.w, 135);

// Two sessions under the range at the same weight: back off 10%.
s = suggest(bench, E(bench.id), [sets(200, 6, 5, 5), sets(200, 7, 6, 5)]);
assert.strictEqual(s.dir, 'down'); assert.strictEqual(s.w, 180);

// Bodyweight lifts progress reps.
s = suggest({ id: 'Pullups', t: { s: 3, r: '6–10' } }, E('Pullups'), [sets(0, 7, 6, 6)]);
assert.strictEqual(s.w, 0); assert.strictEqual(s.r, '7');

// Set by set.
assert.deepStrictEqual(adjust({ w: 135, r: 10 }, 'hard', E(bench.id)), { w: 130, r: 10 });
assert.deepStrictEqual(adjust({ w: 135, r: 10 }, 'easy', E(bench.id)), { w: 140, r: 10 });
assert.deepStrictEqual(adjust({ w: 135, r: 10 }, 'ok', E(bench.id)), { w: 135, r: 10 });
assert.deepStrictEqual(adjust({ w: 0, r: 8 }, 'easy', E('Pullups')), { w: 0, r: 10 });
assert.deepStrictEqual(adjust({ w: 10, r: 12 }, 'easy', E('Side_Lateral_Raise')), { w: 12.5, r: 12 });

// Muscle load: last 7 days only, timed work skipped, compound lifts credit helpers at half.
const now = Date.parse('2026-12-03T18:00:00Z'), ago = d => new Date(now - d * 864e5).toISOString();
const ws = [
  { start: ago(1), ex: [{ id: bench.id, sets: [{ w: 135, r: 8 }, { w: 135, r: 8 }, { w: 135, r: 8 }, { w: 135, r: 8 }] }, { id: 'Plank', t: { r: '30 sec' }, sets: [{ w: 0, r: 30 }] }] },
  { start: ago(3), ex: [{ id: 'Dumbbell_Flyes', sets: [{ w: 30, r: 10 }, { w: 30, r: 10 }, { w: 30, r: 10 }] }] },
  { start: ago(9), ex: [{ id: bench.id, sets: [{ w: 135, r: 8 }] }] },
];
const load = muscleLoad(ws, E, now);
assert.strictEqual(load.chest.sets, 7);
assert.strictEqual(load.triceps.sets, 2);
assert.strictEqual(load.abdominals, undefined);
assert.strictEqual(load.chest.last, Date.parse(ago(1)));
assert.deepStrictEqual(musclesOf(E('Barbell_Squat')), [['quadriceps', 1], ['glutes', 0.5], ['hamstrings', 0.5]]);
assert.strictEqual(levelOf(0), ''); assert.strictEqual(levelOf(3), 'l1'); assert.strictEqual(levelOf(12), 'l3'); assert.strictEqual(levelOf(21), 'over');

console.log('coach ok');
