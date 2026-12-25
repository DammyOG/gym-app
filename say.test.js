// Run: node say.test.js — checks how Rep reads what you say and how it refits the day.
const assert = require('assert');
const { hear, cleanSay, redFlag, loads, fitDay, sayLine, sayChips, unsay, emptySay, JOINTS } = require('./say.js');
const plan = require('./plan.js'), coach = require('./coach.js');
const lib = new Map(require('./exercises.json').map(e => [e.id, e])), find = id => lib.get(id);

// --- reading words ---
const h = (t, now, names) => { const { sore, swap, drop, ...r } = hear(t, now, names); return { ...r, ...(sore?.length ? { sore } : {}), ...(swap?.length ? { swap } : {}), ...(drop?.length ? { drop } : {}) } };
const cases = [
  ["My shoulder's sore and I only have 25 minutes", { sore: ['shoulder'], min: 25 }],
  ['my shoulder’s killing me', { sore: ['shoulder'] }],
  ['knee is fine but my elbow hurts', { sore: ['elbow'] }],
  ['low back is tight, half an hour', { sore: ['back'], min: 30 }],
  ["I'm back at the gym", { place: 'gym' }],
  ['twenty five minutes tops', { min: 25 }],
  ['Hotel gym, dumbbells up to 40', { place: 'hotel', dbMax: 40 }],
  ['no equipment today', { place: 'none' }],
  ['baby is asleep, keep it quiet', { place: 'quiet' }],
  ['working out at home, 40 min', { place: 'home', min: 40 }],
  ['Slept four hours, go easy on me', { tired: true }],
  ['sick of lunges, tired of squats too', {}],
  ["Someone's camped in the rack", { rack: true }],
  ['the bench is taken', { rack: true }],
  ['hello there', {}],
  ['', {}],
];
for (const [t, want] of cases) assert.deepStrictEqual(h(t), want, t);
assert.deepStrictEqual(h('shoulder is fine now', { ...emptySay(), sore: ['shoulder', 'knee'], min: 20 }), { sore: ['knee'], min: 20 });
assert.deepStrictEqual(h('actually 40 minutes', { ...emptySay(), sore: ['knee'], min: 20 }), { sore: ['knee'], min: 40 });
const names = ['Barbell Squat', 'Barbell Walking Lunge', 'Leg Press', 'Romanian Deadlift'];
assert.deepStrictEqual(h('skip the lunges', undefined, names), { drop: [1] });
assert.deepStrictEqual(h('swap the leg press please', undefined, names), { swap: [2] });
assert.deepStrictEqual(h('no deadlifts today', undefined, names), { drop: [3] });
assert.deepStrictEqual(h('no idea what to do', undefined, names), {});
assert.deepStrictEqual(h("can we do anything but lunges, I'm sick of them", undefined, names), { swap: [1] });
assert.deepStrictEqual(h("I'm tired of leg press", undefined, names), { swap: [2] });

for (const t of ['something popped in my shoulder', 'sharp pain in my elbow', 'my hand is numb', "I can't lift my arm", 'knee is swollen', 'felt dizzy after set 2']) assert.equal(hear(t).stop, 'injury', t);
for (const t of ['chest pain', 'my chest feels tight', "I can't breathe", 'pressure in my chest']) assert.equal(hear(t).stop, 'chest', t);
for (const t of ['chest day', 'sore chest from Monday', 'pop music only', 'my chest is sore', 'pump was great']) assert.equal(redFlag(t), null, t);

// Nothing outside the lists gets through, whoever sent it.
assert.deepStrictEqual(cleanSay({ sore: ['knee', '__proto__', 'constructor', '<b>'], min: '5', place: 'toString', dbMax: 9e9, tired: 'yes', swap: [0, 7, -1, 1.5], drop: [0], stop: 'x' }, 3), { sore: ['knee'], drop: [0], swap: [] });
assert.deepStrictEqual(cleanSay(null), { sore: [], drop: [], swap: [] });
assert.equal(cleanSay({ min: 1 }).min, 10);

// --- joints ---
const L = id => [...loads(find(id))].sort().join();
assert.ok(loads(find('Barbell_Bench_Press_-_Medium_Grip')).has('shoulder'));
for (const id of ['Dumbbell_Floor_Press', 'Face_Pull', 'Incline_Push-Up', 'One-Arm_Dumbbell_Row', 'Lying_Leg_Curls', 'Barbell_Squat']) assert.ok(!loads(find(id)).has('shoulder'), id);
for (const id of ['Barbell_Squat', 'Leg_Press', 'Barbell_Walking_Lunge', 'Leg_Extensions', 'Dumbbell_Step_Ups']) assert.ok(loads(find(id)).has('knee'), id);
for (const id of ['Barbell_Hip_Thrust', 'Butt_Lift_Bridge', 'Standing_Calf_Raises', 'Romanian_Deadlift', 'Lying_Leg_Curls']) assert.ok(!loads(find(id)).has('knee'), id);
for (const id of ['Barbell_Deadlift', 'Bent_Over_Barbell_Row', 'Good_Morning', 'Barbell_Squat', 'Romanian_Deadlift', 'Standing_Military_Press']) assert.ok(loads(find(id)).has('back'), id);
for (const id of ['One-Arm_Dumbbell_Row', 'Seated_Cable_Rows', 'Lying_Leg_Curls', 'Barbell_Hip_Thrust']) assert.ok(!loads(find(id)).has('back'), id);
for (const id of ['Triceps_Pushdown', 'Barbell_Curl', 'EZ-Bar_Skullcrusher', 'Chin-Up']) assert.ok(loads(find(id)).has('elbow'), id);
for (const id of ['Pushups', 'Barbell_Bench_Press_-_Medium_Grip', 'Barbell_Curl']) assert.ok(loads(find(id)).has('wrist'), id);
assert.ok(!loads(find('Dumbbell_Bench_Press')).has('wrist'));

// --- refitting ---
const OKAY = { gym: () => true, db: e => /^(dumbbell|body only)?$/.test(e.e || ''), bw: e => /^(body only)?$/.test(e.e || '') };
const io = (equip = 'gym', kit = [], no) => {
  const why = id => { const e = find(id); return !e || !OKAY[equip](e) || !plan.fits(id, equip, kit, e.s) ? 'Needs gear' : no && coach.kindOf(e) === no ? 'The rack is taken' : '' };
  return { find, why, known: () => true, swaps: id => plan.alternatives(id, equip, kit), weight: (id, t) => coach.suggest({ id, t }, find(id), [], { exp: 'advanced' })?.w || 0 };
};
const push = plan.buildPlan({ days: [1, 3, 5], exp: 'intermediate', goals: ['muscle'], focus: [], equip: 'gym', split: 'ppl', perDay: 6 })[0].ex.map(x => ({ ...x, n: find(x.id).n }));
const show = f => f.rows.map(r => (r.id ? `${r.state}:${r.id}` : `out:${r.cause}`));

let f = fitDay(push, cleanSay(hear("shoulder's sore, 25 minutes")), io());
assert.ok(f.min <= 25 && f.min >= 15, `${f.min}`);
assert.equal(f.rows[0].id, 'Dumbbell_Floor_Press');
assert.equal(f.rows[1].id, 'Face_Pull');
assert.ok(f.rows[0].ease < 1);
assert.equal(f.cut.was.id, 'Triceps_Pushdown', 'work that loads the sore joint is not saved for next time');
f = fitDay(push, { rack: true, sore: [] }, io('gym', [], 'bar'));
assert.ok(f.rows.every(r => !r.id || coach.kindOf(find(r.id)) !== 'bar'));
assert.equal(f.min, f.was);
f = fitDay(push, { sore: [], tired: true }, io());
assert.ok(f.rows.every(r => r.state === 'eased') && f.min < f.was);
f = fitDay(push, { sore: [], dbMax: 20, place: 'hotel' }, io('db', ['bench', 'incline']));
assert.ok(f.rows.some(r => r.cap === 20 && r.t.r === '12–15'));
f = fitDay(push, { sore: [] }, io());
assert.ok(f.rows.every((r, i) => r.state === 'same' && r.id === push[i].id && r.t === push[i].t), 'saying nothing changes nothing');
// Without a barbell, the bench press becomes another press, and exercises that still work keep their place.
const crossFirst = { ...io('gym', [], 'bar'), swaps: () => ['Cable_Crossover', 'Dumbbell_Flyes', 'Dumbbell_Bench_Press', ...plan.alternatives(push[0].id)] };
f = fitDay(push.map((x, i) => (i === 5 ? { ...x, id: 'Cable_Crossover', n: 'Cable Crossover' } : x)), { sore: [] }, crossFirst);
assert.equal(f.rows[0].id, 'Dumbbell_Bench_Press'); assert.equal(f.rows[5].id, 'Cable_Crossover');
// Logged work stays: two sets of bench done, then the shoulder starts to ache.
f = fitDay(push, { sore: ['shoulder'] }, io(), { 0: { id: push[0].id, n: push[0].n, sets: 2 } });
assert.equal(f.rows[0].state, 'ended'); assert.equal(f.rows[0].id, push[0].id);
f = fitDay(push, { sore: [], min: 10 }, io(), { 0: { id: push[0].id, n: push[0].n, sets: 1 } });
assert.equal(f.rows[0].state, 'kept'); assert.ok(f.min <= 10, `${f.min}`);
f = fitDay(push, { sore: [], drop: [1], swap: [0] }, io());
assert.equal(f.rows[1].cause, 'asked'); assert.equal(f.rows[0].state, 'swap'); assert.notEqual(f.rows[0].id, push[0].id);
assert.ok(sayLine(f, {}).startsWith('1 swapped, 1 left out'));

assert.deepStrictEqual(sayChips(unsay({ ...emptySay(), sore: ['knee'], min: 20, place: 'hotel', dbMax: 40 }, 'place')).map(x => x[0]), ['sore:knee', 'min']);
assert.deepStrictEqual(unsay({ ...emptySay(), drop: [1, 2] }, 'drop:1').drop, [2]);

// Every split, joint, place and time: never a sore joint, missing gear, a repeat or more time than you have.
let n = 0, empty = 0; const J = Object.keys(JOINTS), worst = {};
const GEAR = [['gym', []], ['gym', [], 'bar'], ['db', ['bench', 'incline']], ['db', []], ['bw', []], ['bw', ['bar']]];
for (const [days, split] of [[3, 'ppl'], [4, 'ul'], [3, 'full'], [5, 'bro'], [3, 'arnold']]) for (const r of plan.buildPlan({ days: [1, 2, 3, 4, 5].slice(0, days), exp: 'intermediate', goals: ['muscle', 'mobility', 'endurance'], focus: [], equip: 'gym', split, perDay: 8 })) {
  const base = r.ex.map(x => ({ ...x, n: find(x.id)?.n || x.id }));
  for (let s = 0; s < 32; s++) for (const g of GEAR) for (const min of [undefined, 10, 25, 45]) for (const tired of [false, true]) {
    const c = { sore: J.filter((_, i) => s >> i & 1), min, tired, dbMax: g[0] === 'db' ? 40 : undefined }, k = io(...g), f = fitDay(base, c, k); n++;
    const ids = f.rows.filter(x => x.id).map(x => x.id);
    if (!ids.length) empty++;
    assert.equal(new Set(ids).size, ids.length);
    for (const x of f.rows) {
      assert.ok(!/undefined|NaN/.test(x.why), x.why);
      if (!x.id) { assert.ok(x.why); if (x.cause === 'sore' && c.sore.length === 1 && g[0] === 'gym' && !g[2]) (worst[c.sore[0]] ||= new Set()).add(x.was.n); continue }
      assert.ok(!c.sore.some(j => loads(find(x.id)).has(j)), x.id); assert.equal(k.why(x.id), '');
      assert.ok(x.t.s >= 1);
    }
    if (min && ids.length > 1) assert.ok(f.min <= min + 2.5, `${f.min} for ${min}`);
  }
}
if (process.argv[2]) { console.log(show(fitDay(push, { sore: ['shoulder'], min: 25 }, io()))); for (const j in worst) console.log(j, [...worst[j]].join(', ')) }
console.log(`say ok: ${n} days refitted, ${empty} with nothing left`);
