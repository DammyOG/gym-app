// Run: node coach.test.js — checks suggested weights, set-by-set adjustments and muscle load.
const assert = require('assert');
const { suggest, adjust, tuneSets, applyTune, repRange, kindOf, roundW, muscleLoad, levelOf, musclesOf, effortOf, wordOf } = require('./coach.js');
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

// The workout check-in: easy overall moves up once every set is in range, hard overall holds or backs off.
const at = (sf, w, ...reps) => ({ ...sets(w, ...reps), sf });
assert.strictEqual(suggest(bench, E(bench.id), [at('easy', 135, 9, 9, 8)]).w, 140);
assert.strictEqual(suggest(bench, E(bench.id), [at(undefined, 135, 9, 9, 8)]).w, 135);
assert.strictEqual(suggest(bench, E(bench.id), [at('easy', 135, 9, 9, 6)]).w, 135, 'easy but under range: hold');
assert.strictEqual(suggest(bench, E(bench.id), [at('hard', 135, 12, 12, 12)]).w, 135, 'hard overall: no jump');
assert.strictEqual(suggest(bench, E(bench.id), [at('hard', 135, 7, 6, 6)]).w, 130, 'hard and under range: step down');
assert.strictEqual(suggest(bench, E(bench.id), [at('good', 135, 12, 12, 12)]).w, 140);
// A rating on the exercise itself wins over the workout's.
const rated = at('hard', 135, 9, 9, 9); rated.sets[2].f = 'easy';
assert.strictEqual(suggest(bench, E(bench.id), [rated]).w, 140);
const pu = { id: 'Pullups', t: { s: 3, r: '8–12' } };
assert.strictEqual(suggest(pu, E('Pullups'), [at('easy', 0, 8, 8, 8)]).r, '10');
assert.strictEqual(suggest(pu, E('Pullups'), [at('hard', 0, 8, 8, 8)]).r, '8');

// Sets per routine: hard takes one off right away, easy needs two in a row.
assert.strictEqual(tuneSets(0, 'hard'), -1); assert.strictEqual(tuneSets(-1, 'hard'), -1);
assert.strictEqual(tuneSets(0, 'easy'), 0); assert.strictEqual(tuneSets(0, 'easy', 'easy'), 1);
assert.strictEqual(tuneSets(2, 'easy', 'easy'), 2); assert.strictEqual(tuneSets(1, 'good', 'easy'), 1);
const day = [{ id: 'a', t: { s: 3, r: '8–10' } }, { id: 'b', t: { s: 3, r: '8–10' } }, { id: 'c', t: { s: 2, r: '12–15' } }, { id: 'p', t: { s: 3, r: '30–60 sec' } }];
assert.deepStrictEqual(applyTune(day, 1).map(x => x.t.s), [4, 4, 2, 3]);
assert.deepStrictEqual(applyTune(day, -1).map(x => x.t.s), [3, 3, 1, 3]);
assert.strictEqual(applyTune(day, 0), day);


// Seven levels. Words saved by older versions sit at 2, 4 and 6, and the exact level only counts while it agrees with its word.
assert.deepStrictEqual(['easy', 'ok', 'good', 'hard', undefined, 3].map(effortOf), [2, 4, 4, 6, 0, 3]);
assert.strictEqual(effortOf({ f: 'ok', fl: 5 }), 5); assert.strictEqual(effortOf({ f: 'hard', fl: 5 }), 6, 'an older phone changed the word');
assert.strictEqual(effortOf({ feel: 'good', fl: 3 }), 3); assert.strictEqual(effortOf({ fl: 3 }), 0);
for (let n = 1; n <= 7; n++) { assert.strictEqual(effortOf({ f: wordOf(n), fl: n }), n); assert.strictEqual(effortOf({ feel: wordOf(n, 'good'), fl: n }), n) }

// Every level does something of its own to the next set and to next time.
const lv = (n, w, ...reps) => ({ sets: reps.map((r, i) => ({ w, r, ...(i === reps.length - 1 ? { f: wordOf(n), fl: n } : {}) })) });
const seven = f => [1, 2, 3, 4, 5, 6, 7].map(f);
assert.deepStrictEqual(seven(n => Object.values(adjust({ w: 135, r: 10 }, n, E(bench.id))).join('x')), ['145x10', '140x10', '135x11', '135x10', '135x9', '130x10', '125x10']);
assert.deepStrictEqual(seven(n => adjust({ w: 0, r: 8 }, n, E('Pullups')).r), [12, 10, 9, 8, 7, 6, 4]);
assert.deepStrictEqual(seven(n => { const s = suggest(bench, E(bench.id), [lv(n, 135, 10, 9, 9)]); return `${s.w}x${s.r}` }), ['145x8–12', '140x8–12', '135x11', '135x10', '135x9', '130x8–12', '125x8–12']);
assert.deepStrictEqual(seven(n => suggest(bench, E(bench.id), [lv(n, 135, 12, 12, 12)]).w), [150, 145, 140, 140, 135, 130, 125]);
assert.deepStrictEqual(seven(n => { const s = suggest(bench, E(bench.id), [{ ...sets(135, 10, 9, 9), sf: n }]); return `${s.w}x${s.r}` }), ['140x8', '140x8', '135x11', '135x10', '135x9', '135x9', '130x8–12']);
// Light weights never jump two steps, and the lightest load drops reps instead.
assert.strictEqual(adjust({ w: 10, r: 12 }, 1, E('Side_Lateral_Raise')).w, 12.5);
assert.deepStrictEqual(adjust({ w: 45, r: 8 }, 7, E(bench.id)), { w: 45, r: 6 });
// Across the whole library: an easier rating never gives less than a harder one, one step up at most 12% past the first step.
for (const e of lib.values()) for (const w of [0, 2.5, 5, 10, 20, 45, 100, 225, 405]) for (const reps of [[12, 12, 12], [9, 8, 8], [6, 5, 5], [10, 10]]) {
  const x = { id: e.id, t: { s: 3, r: '8–12' } }, load = n => suggest(x, e, [lv(n, w, ...reps)]).w, nx = n => adjust({ w, r: reps.at(-1) }, n, e);
  for (let n = 1; n < 7; n++) { assert.ok(load(n) >= load(n + 1), `${e.id} ${w} ${n}`); const a = nx(n), b = nx(n + 1); assert.ok(a.w > b.w || (a.w === b.w && a.r >= b.r), `${e.id} set ${w} ${n}`) }
  for (const s of [1, 2, 3, 5, 6, 7]) assert.ok(Number.isFinite(suggest(x, e, [{ ...lv(4, w, ...reps), sets: reps.map(r => ({ w, r })), sf: s }]).w));
}
// A set you chose to skip doesn't hold the weight back; stopping after one of four does.
const four = { ...bench, t: { s: 4, r: '8–12' } };
assert.strictEqual(suggest(four, E(bench.id), [{ ...sets(135, 12, 12, 12), skip: 1 }]).w, 140);
assert.strictEqual(suggest(four, E(bench.id), [sets(135, 12, 12, 12)]).w, 135);
assert.strictEqual(suggest(four, E(bench.id), [{ ...sets(135, 12), skip: 1 }]).w, 135);
// Sets in a routine: way too easy adds one right away, a bit easy or a bit hard leaves them alone.
assert.deepStrictEqual(seven(n => tuneSets(0, n)), [1, 0, 0, 0, 0, -1, -1]);
assert.strictEqual(tuneSets(0, 2, 1), 1);

console.log('coach ok');
