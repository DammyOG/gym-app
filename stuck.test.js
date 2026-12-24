// Run: node stuck.test.js
const { liftLog, stall, stuckLifts, solve, fixFor, fixDay, verdict } = require('./stuck.js'), A = require('assert');
const lib = new Map(require('./exercises.json').map(e => [e.id, e])), find = id => lib.get(id);
const D = 864e5, NOW = Date.parse('2026-12-24T17:00:00Z');
const BENCH = 'Barbell_Bench_Press_-_Medium_Grip', TRI = 'Triceps_Pushdown', FLY = 'Cable_Crossover', SQ = 'Barbell_Squat', ROW = 'Bent_Over_Barbell_Row', LAT = 'Side_Lateral_Raise';
for (const id of [BENCH, TRI, FLY, SQ, ROW, LAT]) A(find(id), id);
const ex = (id, w, reps, o = {}) => ({ id, n: find(id).n, t: { s: 3, r: '8–10' }, sets: reps.map(r => ({ w, r })), ...o });
const day = (d, list, o = {}) => ({ start: new Date(NOW - d * D).toISOString(), ex: list, ...o });

// Ten sessions that climb, then `n` that don't. opt changes what happens after the climb.
function made({ gap = 5, gap2 = gap, tri = 3, tri2 = tri, drop = [9, 8, 8], before = 0, feel, stepUp = 5, n = 5, others = 'up', climb = 8, r2 = '8–10', top = 155 } = {}) {
  const out = []; let d = 2 + gap2 * n, i = 0;
  const other = (k, moving) => ex(SQ, moving ? 200 + k * 5 : 225, [8, 8, 8]), row = (k, moving) => ex(ROW, moving ? 100 + k * 5 : 135, [8, 8, 8]);
  const add = (when, w, reps, since, k, o = {}) => {
    const moving = others === 'up' || !since, pre = Array.from({ length: since ? before : 0 }, () => ex(LAT, 15 + k, [10, 10, 10]));
    out.unshift(day(when, [...pre, ex(BENCH, w, reps, { t: { s: 3, r: r2 } }), ...(since ? (tri2 ? [ex(TRI, 50, Array(tri2).fill(10))] : []) : [ex(TRI, 50, Array(tri).fill(10))])], o));
    out.unshift(day(when - 1, [other(k, moving), row(k, moving)]));
  };
  const ws = Array.from({ length: climb }, (_, k) => top - stepUp * (climb - 1 - k) * (k === climb - 1 ? 0 : 1));
  for (let k = 0; k < climb; k++) add(d + gap * (climb - 1 - k), ws[k], [9, 9, 8], false, i++);
  for (let k = 0; k < n; k++) add(d - gap2 * (k + 1), top, drop, true, i++, feel ? { feel } : {});
  return out.sort((a, b) => (a.start < b.start ? 1 : -1));
}
const crack = (w, told, more) => { const s = stuckLifts(w, find, NOW).find(x => x.id === BENCH); return s && { s, ...solve(s, w, find, told, { now: NOW, ...more }) } };

// Nothing is stuck while it moves, or before there is enough to go on.
A.equal(crack(made({ n: 2 })), undefined);
A.deepEqual(stuckLifts([], find, NOW), []);
// Each planted cause comes out on top.
const lead = (o, told, more) => { const c = crack(made(o), told, more); A(c, 'no case ' + JSON.stringify(o)); return c.hits[0].k };
A.equal(lead({ gap: 4, gap2: 9 }), 'gap');
A.equal(lead({ tri: 9, tri2: 2 }), 'helper');
A.equal(lead({ drop: [9, 7, 5] }), 'drop');
A.equal(lead({ before: 3 }), 'order');
A.equal(lead({ stepUp: 25 }), 'jump');
A.equal(lead({ feel: 'hard' }), 'effort');
A.equal(lead({ feel: 'easy' }), 'ready');
A.equal(lead({ drop: [10, 10, 9], others: 'stuck' }), 'whole');
A.equal(lead({}, { sleep: 'short' }), 'sleep');
A.equal(lead({}, { food: 'less' }), 'food');
A.equal(lead({ gap: 4, gap2: 9 }, { sore: ['shoulder'] }), 'sore');
A.equal(lead({ gap: 4, gap2: 9 }, { sore: ['knee'] }), 'gap'); // a knee has nothing to do with a bench press
A.equal(lead({ gap: 4, gap2: 9, drop: [9, 7, 5] }, {}, { past: [{ clue: 'gap', ok: false }] }), 'drop'); // tried that already
{ const c = crack(made({ gap: 4, gap2: 9 })); A(c.clear.some(x => x.k === 'whole')); A(c.clear.some(x => x.k === 'helper') || c.hits.some(x => x.k === 'helper')); }

// The fix: starts lighter, ends at the old best plus one rep, and never goes over it on the way.
{ const c = crack(made({ gap: 4, gap2: 9 })), f = fixFor(c.s, c.hits, find(BENCH));
  A.deepEqual(f.steps.map(x => x.w), [140, 145, 150, 155]); A.equal(f.steps[3].r, 10); A.equal(f.twice, 1); A(f.steps.every(x => x.lw < x.w)); }
A.equal(fixFor(crack(made({}), { sore: ['wrist'] }).s, crack(made({}), { sore: ['wrist'] }).hits, find(BENCH)), null);
{ const c = crack(made({ tri: 9, tri2: 2 })), f = fixFor(c.s, c.hits, find(BENCH)); A.equal(f.add.id, TRI); }
{ const c = crack(made({ feel: 'easy' })), f = fixFor(c.s, c.hits, find(BENCH)); A.deepEqual(f.steps.map(x => x.w), [160, 160, 165, 165]); }

// Running it: a heavy step moves on, the days between are light, a missed fortnight repeats a step, and the end is judged.
{ const w = made({ gap: 4, gap2: 9 }), c = crack(w), f = { ...fixFor(c.s, c.hits, find(BENCH)), at: new Date(NOW).toISOString() };
  const at = (d, wt, reps, o) => w.unshift({ start: new Date(NOW + d * D).toISOString(), ex: [ex(BENCH, wt, reps, o)] }), log = () => liftLog(w, BENCH), on = d => { const { i, light } = fixDay(f, log(), NOW + d * D); return i + (light ? 'l' : '') };
  A.equal(on(0), '0'); at(1, 140, [8, 8, 8], { fx: 0 }); A.equal(on(4), '1l'); at(4, 120, [8, 8, 8], { light: 1 }); A.equal(on(8), '1');
  at(8, 145, [8, 8, 8], { fx: 1 }); A.equal(on(12), '2l'); A.equal(on(40), '1'); at(15, 150, [8, 8, 8], { fx: 2 }); A.equal(verdict(f, log()).ok, false);
  const lost = structuredClone(w); at(22, 155, [10, 9, 8], { fx: 3 }); A.equal(on(23), '4'); A.deepEqual(verdict(f, log()), { ok: true, w: 155, r: 10 });
  lost.unshift({ start: new Date(NOW + 22 * D).toISOString(), ex: [ex(BENCH, 155, [8, 7, 6], { fx: 3 })] }); A.deepEqual(verdict(f, liftLog(lost, BENCH)), { ok: false, w: 155, r: 8 }); }

// Thousands of random logs: no crash, every sentence reads right, every weight can be loaded and stays sane.
let seed = 7; const R = n => (seed = (seed * 48271) % 2147483647) % n, pick = a => a[R(a.length)];
const pool = [...lib.values()].filter(e => /barbell|dumbbell|cable|machine/.test(e.e || '') && e.m?.length).map(e => e.id);
let cases = 0, fixes = 0; const kinds = {};
for (let t = 0; t < 1500; t++) {
  const ids = Array.from({ length: 3 + R(4) }, () => pick(pool)), ws = [], base = ids.map(() => 10 + R(40) * 5), rr = ids.map(() => pick(['8–10', '10–12', '5', '4–6', '12–15']));
  let d = 80 + R(40);
  while (d > 0) { const stuck = d < 45; ws.unshift({ start: new Date(NOW - d * D).toISOString(), ...(R(3) ? {} : { feel: pick(['easy', 'good', 'hard']) }), ...(R(9) ? {} : { off: [ids[0]] }),
    ex: ids.filter(() => R(5)).map(id => { const j = ids.indexOf(id), w = base[j] + (stuck ? 0 : -Math.floor((d - 45) / 9) * 5); return { id, n: id, t: { s: 3, r: rr[j] }, ...(R(12) ? {} : { ease: .8 }), sets: Array.from({ length: 1 + R(5) }, () => ({ w: Math.max(0, w), r: 4 + R(9), ...(R(6) ? {} : { f: pick(['easy', 'ok', 'hard']) }) })) } }) }); d -= 1 + R(stuck ? 8 : 4) }
  for (const s of stuckLifts(ws, find, NOW)) {
    const told = { ...(R(3) ? {} : { sleep: pick(['short', 'fine']) }), ...(R(3) ? {} : { food: pick(['less', 'enough']) }), ...(R(8) ? {} : { sore: [pick(['shoulder', 'back', 'knee'])] }) };
    const c = solve(s, ws, find, told, { now: NOW }); cases++; A(c.hits.length);
    for (const x of [...c.hits, ...c.clear]) { A(x.t && x.d && !/undefined|NaN|Infinity|null/.test(x.t + x.d + (x.a ?? '') + (x.b ?? '')), JSON.stringify(x)); }
    kinds[c.hits[0].k] = (kinds[c.hits[0].k] || 0) + 1;
    for (const h of c.hits) {
      const f = fixFor(s, c.hits, find(s.id), h.k);
      if (!f) { A.equal(c.hits[0].k, 'sore'); continue }
      fixes++; A.equal(f.steps.length, 4); A(f.notes.length && f.notes.every(Boolean));
      const max = h.k === 'ready' ? 1.6 : 1.2;
      for (const x of f.steps) { A(x.w > 0 && x.w <= Math.max(f.top * max, f.top + 20), JSON.stringify([f, h])); A(x.r > 0 && x.s > 0 && x.lw <= x.w && x.lw > 0) }
    }
  }
}
console.log(`stuck ok: ${cases} random cases, ${fixes} fixes`, JSON.stringify(kinds));
