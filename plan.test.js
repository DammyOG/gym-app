// Run: node plan.test.js — checks every split and every quiz answer builds a valid plan.
const assert = require('assert');
const { buildPlan, PATTERNS, ALTS, STRETCH, CARDIO, SPLITS, DAY, BEST, splitsFor, splitKey, options, alternatives, fits, needOf, NEEDS } = require('./plan.js');
const lib = require('./exercises.json'), ids = new Set(lib.map(e => e.id)), steps = new Map(lib.map(e => [e.id, e.s || []]));

for (const id of [...Object.values(PATTERNS).flat(), ...Object.values(ALTS).flat(2), ...Object.values(STRETCH), ...Object.values(CARDIO).flat()])
  assert(id === null || ids.has(id), `unknown exercise ${id}`);
for (const p of Object.keys(ALTS)) assert(PATTERNS[p], `ALTS for unknown pattern ${p}`);
for (const s of Object.values(SPLITS)) for (const days of Object.values(s.by)) {
  for (const d of days) assert(DAY[d.replace(/ 2$/, '')], `${s.label}: unknown day ${d}`);
  assert.strictEqual(new Set(days).size, days.length, `${s.label}: repeated day name`);
  for (const d of days) for (const p of DAY[d.replace(/ 2$/, '')].p) assert(PATTERNS[p], `${d}: unknown pattern ${p}`);
}

// Every week length has a suggested split and at least two to choose from.
for (let n = 2; n <= 6; n++) {
  assert.strictEqual(splitsFor(n)[0], BEST[n], `${n} days: suggested split not first`);
  assert(splitsFor(n, 'gym').length >= 2, `${n} days: only one split`);
  for (const eq of ['gym', 'db', 'bw']) assert(splitsFor(n, eq).length >= 1, `${n} days, ${eq}: no split`);
}
assert.deepStrictEqual(splitsFor(3, 'gym'), ['full', 'ulf', 'ppl', 'arnold']);
assert(!splitsFor(5, 'bw').includes('bro'), 'bro split offered with no equipment');
assert.strictEqual(splitKey(3, undefined, 'gym', true), 'ppl', 'old 3-day PPL switch still honored');
assert.strictEqual(splitKey(4, 'ppl', 'gym'), 'ul', 'a split that no longer fits falls back');

// Every exercise Rep can plan at home has its gear set by hand, so a bench or bar never slips through
// unnoticed: if its instructions mention one, it must be in NEEDS (as needed, or '' when a chair works).
for (const p of Object.keys(PATTERNS)) for (const eq of ['db', 'bw']) for (const id of options(p, eq, ['incline', 'bar'])) {
  const guess = needOf('__' + id, steps.get(id));
  assert(!guess || id in NEEDS, `${id} looks like it needs a ${guess}; add it to NEEDS`);
}
for (const id of [...Object.values(STRETCH), ...CARDIO.other]) assert(!needOf(id, steps.get(id)), `${id} needs gear`);
assert(Object.keys(NEEDS).every(id => ids.has(id)), 'NEEDS lists an unknown exercise');

// Dumbbells at home with no bench: nothing that needs one, and the incline press becomes feet-elevated push-ups.
assert(!options('incline', 'db').includes('Incline_Dumbbell_Press'));
assert.strictEqual(options('incline', 'db')[0], 'Decline_Push-Up');
assert.strictEqual(options('press', 'db')[0], 'Dumbbell_Floor_Press');
assert.strictEqual(options('row', 'db')[0], 'Bent_Over_Two-Dumbbell_Row');
assert(options('incline', 'db', ['incline']).includes('Incline_Dumbbell_Press'), 'incline bench ignored');
assert(options('press', 'db', ['incline']).includes('Dumbbell_Bench_Press'), 'an adjustable bench works flat too');
assert(!options('pulldown', 'bw').includes('Pullups') && options('pulldown', 'bw', ['bar']).includes('Pullups'));
assert(!options('chestdip', 'db').some(id => /^Dips/.test(id)), 'dips at home');
assert(fits('Incline_Dumbbell_Press', 'gym'), 'a gym has everything');
assert(!alternatives('Dumbbell_Bench_Press', 'db').some(id => NEEDS[id]), 'swap needs gear');

const WEEK = [1, 2, 3, 4, 5, 6, 0];
let plans = 0;
for (let n = 2; n <= 6; n++)
  for (const exp of ['beginner', 'intermediate', 'advanced'])
    for (const goals of [['muscle'], ['strength'], ['endurance'], ['mobility'], ['fatloss'], ['muscle', 'strength'], ['muscle', 'strength', 'endurance', 'mobility', 'fatloss']])
      for (const focus of [[], ['glutes'], ['arms'], ['chest', 'back', 'shoulders', 'arms', 'legs', 'glutes', 'core']])
        for (const equip of ['gym', 'db', 'bw'])
          for (const kit of equip === 'gym' ? [[]] : [[], ['bench'], ['incline', 'bar']])
          for (const split of splitsFor(n, equip))
          for (const perDay of [4, 6, 8, 10]) {
            const days = WEEK.slice(0, n), plan = buildPlan({ days, exp, goals, focus, equip, kit, split, perDay });
            const tag = `${SPLITS[split].label}, ${n} days, ${equip} ${kit.join('+')}`;
            assert.strictEqual(plan.length, n);
            plan.forEach((r, i) => {
              assert.deepStrictEqual(r.days, [days[i]]);
              assert(r.ex.length >= 3 && r.ex.length <= perDay, `${tag}, ${r.name}: ${r.ex.length} exercises, budget ${perDay}`);
              if (perDay >= 6 && goals.includes('mobility')) assert(r.ex.some(x => x.t.r === '30 sec'), `${r.name}: no stretch`);
              if (perDay >= 5 && goals.includes('endurance')) assert(r.ex.at(-1).t.s === 1, `${r.name}: no cardio`);
              assert.strictEqual(new Set(r.ex.map(x => x.id)).size, r.ex.length, `${r.name}: duplicate exercise`);
              for (const x of r.ex) assert(x.t.s >= 1 && x.t.r, `${x.id}: bad target`);
              for (const x of r.ex) assert(fits(x.id, equip, kit, steps.get(x.id)), `${tag}: ${x.id} needs gear you don't have`);
            });
            if (focus.length === 1 && equip === 'gym' && perDay >= 6) {
              const want = PATTERNS[{ glutes: 'glute', arms: 'curl' }[focus[0]]][0];
              assert(plan.some(r => r.ex.some(x => x.id === want)), `${tag}: focus ${focus[0]} missing from the week`);
            }
            for (const r of plan.filter(r => /^(Legs|Lower)/.test(r.name)))
              assert(!r.ex.some(x => x.id === 'Triceps_Pushdown' || x.id === 'Barbell_Curl'), `${r.name}: arm work on leg day`);
            plans++;
          }

// Your history picks the version of a lift you already do, so its weights carry over.
const base = { days: [1, 3, 5], exp: 'intermediate', goals: ['muscle'], focus: [], equip: 'gym', split: 'full' };
const first = buildPlan(base)[0].ex.map(x => x.id);
assert(first.includes('Barbell_Bench_Press_-_Medium_Grip'));
const mine = buildPlan({ ...base, known: { Dumbbell_Bench_Press: 5 } })[0].ex.map(x => x.id);
assert(mine.includes('Dumbbell_Bench_Press') && !mine.includes('Barbell_Bench_Press_-_Medium_Grip'), 'history ignored');
// An exercise that felt off is replaced by another that does the same job.
const off = buildPlan({ ...base, avoid: ['Barbell_Squat'] })[0].ex.map(x => x.id);
assert(!off.includes('Barbell_Squat') && off.includes(options('squat', 'gym')[1]), 'felt-off exercise kept');
// Swaps stay within your equipment.
assert(alternatives('Dumbbell_Bench_Press', 'db').every(id => !/Barbell|Machine|Smith|Cable/.test(id)));
// Same movement first, then others for the same muscles.
const sq = alternatives('Barbell_Squat', 'gym');
assert(sq.includes('Smith_Machine_Squat') && sq.indexOf('Smith_Machine_Squat') < sq.indexOf('Hack_Squat'), 'swap order');
assert(alternatives('Incline_Dumbbell_Press', 'db').includes('Dumbbell_Floor_Press'), 'no chest swaps at home');

// The rolling queue: the next workout is the one after the last you did, whatever day it is.
const { queuePos } = require('./plan.js');
const A = { id: 'a', name: 'A', days: [1] }, B = { id: 'b', name: 'B', days: [3] }, C = { id: 'c', name: 'C', days: [5] };
const nextOf = (rs, did) => { const q = queuePos(rs, did.map(r => ({ rid: r.id, name: r.name }))); return q.cycle[q.i]?.r };
assert.strictEqual(nextOf([C, A, B], []), A, 'a new plan starts at the first day of the week');
assert.strictEqual(nextOf([A, B, C], [A]), B, 'a skipped day is not dropped');
assert.strictEqual(nextOf([A, B, C], [B, A]), C);
assert.strictEqual(nextOf([A, B, C], [C, B, A]), A, 'the queue rolls into the next week');
assert.strictEqual(nextOf([A, B, C], [C, A]), A, 'out of order: carry on from the one you did');
assert.strictEqual(queuePos([A, B, C], [{ name: 'Rest day stretch' }, { name: 'B' }, { rid: 'a', name: 'A' }]).i, 2, 'extras do not move the queue; old workouts match by name');
// A routine on two days is placed by what came before it.
const A2 = { id: 'a', name: 'A', days: [1, 5] };
assert.strictEqual(nextOf([A2, B], [A2]), B);
assert.strictEqual(nextOf([A2, B], [A2, B, A2]), A2, 'A after B is the Friday A, so Monday A is next');
assert.strictEqual(nextOf([A2, B], [A2, A2, B]), B);
assert.strictEqual(nextOf([{ id: 'x', name: 'X', days: [] }], []), undefined, 'routines with no days are not queued');
// Missed days, catching up and extras, one after another, across two weeks (newest first).
const did = []; const go = r => { did.unshift(r); return nextOf([A, B, C], did) };
assert.strictEqual(go(A), B); assert.strictEqual(go(B), C, 'Wednesday done on Friday: Friday waits for Monday');
assert.strictEqual(go(C), A, 'and the new week carries on from there'); assert.strictEqual(go(A), B);
assert.strictEqual(go(A), B, 'doing one again as an extra repeats nothing after it');
// Signing in on another phone: the place comes from the workouts, so an older copy can't move it back.
const { mergeDb } = require('./sync.js');
const log = (r, d) => ({ start: `2026-12-${d}T22:00:00.000Z`, rid: r.id, name: r.name, ex: [] });
const now = { saved: 9, routines: [A, B, C], workouts: [log(B, 18), log(A, 14)] }, old = { saved: 5, routines: [A, B, C], workouts: [log(A, 14)] };
for (const m of [mergeDb(now, old), mergeDb(old, now), mergeDb({ ...now, saved: 1 }, old)]) { const q = queuePos(m.routines, m.workouts); assert.strictEqual(q.cycle[q.i].r, C) }
console.log(`ok: ${plans} plans`);
