// Run: node cooldown.test.js — checks the stretches picked after a workout: length, order, hips and posture, sore joints.
const assert = require('assert');
const { MOVES, COOL_MINS, HIP_WORK, trained, coolPlan, coolSteps, coolTotal } = require('./cooldown.js');
const lib = new Map(require('./exercises.json').map(e => [e.id, e]));
const find = id => lib.get(id);
const ex = (id, n, r = '8–12') => ({ id, t: { s: n, r }, sets: Array.from({ length: n }, () => ({ w: 50, r: 10 })) });

// Every move has its photos and a cue that fits two short lines.
for (const [k, m] of Object.entries(MOVES)) {
  const e = find(m.img);
  assert(e, `${k}: ${m.img} is not in the library`);
  for (const p of m.p) assert(e.i[p], `${k}: no photo ${p}`);
  assert(m.cue.length <= 72, `${k}: cue is ${m.cue.length} long`);
  assert(!/partner/i.test(e.s.join(' ')), `${k} needs a partner`);
}

// What was trained, by sets; stretches and cardio don't count, nor does an exercise with nothing logged.
assert.deepStrictEqual(trained([ex('Barbell_Curl', 2), ex('Barbell_Bench_Press_-_Medium_Grip', 4), ex('Hamstring_Stretch', 2, '30 sec'), ex('Barbell_Squat', 0)], find), ['chest', 'biceps']);

const DAYS = {
  push: ['chest', 'shoulders', 'triceps'], pull: ['lats', 'middle back', 'biceps'], legs: ['quadriceps', 'hamstrings', 'glutes', 'calves'],
  upper: ['chest', 'lats', 'shoulders', 'middle back', 'triceps', 'biceps'], full: ['quadriceps', 'chest', 'lats', 'hamstrings', 'shoulders'],
  arms: ['biceps', 'triceps', 'forearms'], core: ['abdominals'], none: [],
};
for (const [d, muscles] of Object.entries(DAYS)) for (const min of COOL_MINS) for (let turn = 0; turn < 3; turn++) {
  const ks = coolPlan({ muscles, min, turn }), at = `${d} ${min} min turn ${turn}: ${ks}`, sec = coolTotal(ks);
  assert(Math.abs(sec - min * 60) <= 40, `${at} lasts ${sec}`);
  assert.strictEqual(new Set(ks).size, ks.length, at);
  assert(ks.includes('hipflex') && ks.some(k => HIP_WORK.includes(k)) && ks.includes('superman'), `${at} misses hips or posture`);
  assert.strictEqual(ks.find(k => HIP_WORK.includes(k)) && ks.includes(HIP_WORK[turn]), true, `${at} doesn't rotate`);
  if (muscles.length) assert(ks.some(k => MOVES[k].m?.includes(muscles[0])), `${at} misses what you trained most`);
  // Standing, kneeling, floor: you get down once.
  const spots = ks.map(k => ['stand', 'kneel', 'floor', 'end'].indexOf(MOVES[k].at));
  assert.deepStrictEqual(spots, [...spots].sort(), at);
  const st = coolSteps(ks);
  assert.strictEqual(st.reduce((n, s) => n + s.ready + s.sec, 0), sec);
  assert(st.every(s => s.sec >= 20 && s.sec <= 40));
}

// Sore joints and stretches already done in the workout are left out, and it still fills the time.
for (const j of ['shoulder', 'elbow', 'wrist', 'back', 'knee']) for (const d of Object.values(DAYS)) for (const min of COOL_MINS) {
  const ks = coolPlan({ muscles: d, min, sore: [j] });
  assert(ks.every(k => !MOVES[k].no?.includes(j)), `${j}: ${ks}`);
  assert(ks.length >= 4 && coolTotal(ks) >= min * 60 - 75, `${j} ${min} min only fills ${coolTotal(ks)}: ${ks}`);
}
assert(!coolPlan({ muscles: ['hamstrings'], done: ['90_90_Hamstring'] }).includes('ham'));
// Everything sore at once must not crash.
coolPlan({ muscles: DAYS.full, sore: ['shoulder', 'elbow', 'wrist', 'back', 'knee'], min: 10 });
if (process.argv[2]) for (const d of ['upper', 'legs', 'full', 'push', 'pull']) for (const m of COOL_MINS) { const k = coolPlan({ muscles: DAYS[d], min: m }); console.log(d, m, coolTotal(k), k.map(x => MOVES[x].n).join(', ')) }
console.log('cooldown ok');
