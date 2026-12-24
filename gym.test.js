// Run: node gym.test.js — checks what each exercise needs and that a photo's gym only gets exercises it allows.
const assert = require('assert');
const { GYM_ITEMS, itemsFor, missing, cleanHave, cleanGym, gymLine } = require('./gym.js');
const { fitDay, cleanSay, emptySay } = require('./say.js');
const plan = require('./plan.js'), coach = require('./coach.js');
const lib = new Map(require('./exercises.json').map(e => [e.id, e])), find = id => lib.get(id), KEYS = GYM_ITEMS.map(x => x[0]);
const m = (id, ...have) => missing(find(id), id, have);

assert.equal(m('Barbell_Bench_Press_-_Medium_Grip', 'bar', 'bench'), '');
assert.equal(m('Barbell_Bench_Press_-_Medium_Grip', 'bar', 'incline'), '');
assert.equal(m('Barbell_Bench_Press_-_Medium_Grip', 'bar'), 'No flat bench here');
assert.equal(m('Barbell_Squat', 'db'), 'No barbell here');
assert.equal(m('Incline_Dumbbell_Press', 'db', 'bench'), 'No adjustable bench here');
assert.equal(m('Wide-Grip_Lat_Pulldown', 'pulldown'), '');
assert.equal(m('Triceps_Pushdown', 'pulldown'), 'No cable machine here');
assert.equal(m('Goblet_Squat', 'db'), '');
assert.equal(m('Pullups'), 'No pull-up bar here');
assert.equal(m('Pushups'), '');
assert.equal(m('EZ-Bar_Curl', 'bar'), '');
for (const [id, k] of [['Leg_Press', 'legpress'], ['Calf_Press_On_The_Leg_Press_Machine', 'legpress'], ['Lying_Leg_Curls', 'legcurl'], ['Leg_Extensions', 'legext'], ['Machine_Bench_Press', 'chestpress'], ['Butterfly', 'pecdeck'], ['Reverse_Machine_Flyes', 'pecdeck'],
  ['Hack_Squat', 'hack'], ['Smith_Machine_Squat', 'smith'], ['Machine_Shoulder_Military_Press', 'shoulderpress'], ['Seated_Calf_Raise', 'calf'], ['Rowing_Stationary', 'rower'], ['Bicycling_Stationary', 'bike'], ['Stairmaster', 'stairs'], ['Elliptical_Trainer', 'elliptical'], ['Lying_T-Bar_Row', 'row']]) assert.equal(m(id, k), '', id);
// Everything Rep plans can be placed.
for (const p of Object.keys(plan.PATTERNS)) for (const id of plan.options(p, 'gym')) assert.ok(itemsFor(find(id), id), id);

assert.deepStrictEqual(cleanHave(['cable', 'db', 'nope', 'db', '__proto__']), ['db', 'cable']);
assert.deepStrictEqual(cleanHave('db'), []);
assert.deepStrictEqual(cleanGym({ items: [{ id: 'db', x: 20, y: 99 }, { id: 'cable', sure: false }, { id: 'cable', sure: true }, { id: 'db', sure: false }, { id: 'constructor' }, null], dbMax: 52 }),
  { items: [{ id: 'db', sure: true, x: 20, y: 94 }, { id: 'cable', sure: true }], dbMax: 50 });
assert.deepStrictEqual(cleanGym({ items: [{ id: 'bench' }], dbMax: 50 }), { items: [{ id: 'bench', sure: true }] });
assert.deepStrictEqual(cleanGym(null), { items: [] });
assert.equal(gymLine(['cable', 'db', 'bench', 'treadmill', 'pullbar'], 50), 'Dumbbells to 50, flat bench, pull-up bar and 1 more');
assert.equal(gymLine([]), 'Bodyweight only');
assert.deepStrictEqual(cleanSay({ place: 'here', have: ['db', 'x'], dbMax: 40 }), { ...emptySay(), place: 'here', have: ['db'], dbMax: 40 });
assert.equal(cleanSay({ place: 'here' }).place, undefined, 'a photographed gym without its list is no place at all');

// Every split in 3,000 made-up gyms: only what the place allows, no repeats, and something to do wherever there is a dumbbell or a machine.
let n = 0, seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const days = ['ppl', 'ul', 'full', 'bro'].flatMap((split, i) => plan.buildPlan({ days: [1, 2, 3, 4, 5].slice(0, [3, 4, 3, 5][i]), exp: 'intermediate', goals: ['muscle'], focus: [], equip: 'gym', split, perDay: 6 }));
for (let k = 0; k < 3000; k++) {
  const p = rnd(), have = KEYS.filter(() => rnd() < p), r = days[k % days.length], sore = rnd() < .3 ? ['shoulder'] : [];
  const why = id => missing(find(id), id, have);
  const f = fitDay(r.ex.map(x => ({ ...x, n: find(x.id).n })), { ...emptySay(), sore, dbMax: 40 }, { find, why, known: () => false, swaps: id => plan.alternatives(id, 'gym'), weight: (id, t) => coach.suggest({ id, t }, find(id))?.w || 0 });
  const ids = f.rows.filter(x => x.id).map(x => x.id); n++;
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.equal(why(id), '', id);
  if (have.includes('db') && !sore.length) assert.ok(ids.length >= 2, `${r.name} with ${have}`);
}
console.log(`gym ok: ${n} gyms`);
