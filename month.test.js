// Run: node month.test.js
const M = require('./month.js'), A = require('assert'), { options } = require('./plan.js');
const lib = new Map(require('./exercises.json').map(e => [e.id, e])), find = id => lib.get(id), io = { pick: ps => ps.map(p => options(p, 'gym')[0]).find(Boolean), perWeek: 3 };
const B = 'Barbell_Bench_Press_-_Medium_Grip', S = 'Barbell_Squat', R = 'Bent_Over_Barbell_Row';
const w = (d, ex, o) => ({ start: new Date(d + 'T18:00').toISOString(), ex: ex.map(([id, wt, reps, x]) => ({ id, n: find(id).n, t: { s: 3, r: '8–10' }, sets: reps.map(r => ({ w: wt, r, ...x })) })), ...o });
const desc = l => l.sort((a, b) => (a.start < b.start ? 1 : -1));
const oct = [1, 4, 8, 11, 15, 20, 25, 29].map(d => w(`2026-10-${String(d).padStart(2, 0)}`, [[B, 145, [8, 8, 8]], [S, 185, [8, 8, 8]], [R, 115, [10, 10, 10]]]));
const nov = [2, 3, 5, 9, 10, 12, 14, 17, 19, 23, 28, 30].map(d => w(`2026-11-${String(d).padStart(2, 0)}`, [[B, d > 20 ? 155 : 150, [8, 8, 8]], [S, d === 19 ? 205 : 195, [8, 8, 8], d === 19 ? { f: 'easy' } : {}], [R, 125, [10, 10, 10]]]));
const all = desc([...oct, ...nov]), DEC = +new Date('2026-12-02T09:00');

const m = M.monthOf(all, find, '2026-11', DEC);
A.deepEqual([m.name, m.days.length, m.gap, m.before], ['November', 12, { off: 4, back: 28 }, 8]);
A.equal(m.lbs, nov.flatMap(w => w.ex).flatMap(x => x.sets).reduce((n, s) => n + s.w * s.r, 0));
A.deepEqual(m.race.map(r => [r.id, r.was, r.now]).sort(), [[B, 145, 155], [R, 115, 125], [S, 185, 205]].sort());
A.equal(m.missed.k, 'calves'); A.equal(m.best.id, S); A.equal(m.best.easy, true); A.equal(m.best.record, true);
A.equal(M.monthOf(all, find, '2026-09', DEC), null);
A.equal(M.monthOf(nov.slice(0, 3), find, '2026-11', DEC), null, 'three days are no story');
A.deepEqual([M.heavyOf(104000).k, M.heavyOf(52000).name, M.heavyOf(2000).n, M.heavyOf(150).k], ['bus', 'cars', 4, 'plate']);

const sl = M.slidesOf(m, { last: { g: { kind: 'days', n: 10, t: 'Train 10 days in November' }, done: true, now: 12 }, fixes: [{ ok: true, n: 'Barbell Squat', rec: { w: 185, r: 8 }, w: 205, r: 8 }] });
A.deepEqual(sl.map(s => s.id), ['days', 'lbs', 'race', 'body', 'fix', 'best', 'goal']);
A(sl[0].p.includes('4 days') && sl[0].p.includes('the 28th'));
A(!JSON.stringify(M.storyAsk(m, sl)).includes('undefined'));

// Runs: their days count as days trained, for the slide and for the goal.
{ const run = d => ({ id: d, start: new Date(d + 'T07:00').toISOString(), sec: 1200 }), rs = ['2026-11-02', '2026-11-25', '2026-10-02', '2026-10-05'].map(run), r = M.monthOf(all, find, '2026-11', DEC, rs);
  A.deepEqual([r.days.length, r.ran, r.gap, r.before, r.sets, r.lbs], [13, [2, 25], { off: 3, back: 9 }, 10, m.sets, m.lbs]);
  A(M.slidesOf(r)[0].p.endsWith('You ran on 2 of your 13 days.')); A.equal(M.monthOf(nov.slice(0, 3), find, '2026-11', DEC, rs), null);
  const w = M.monthOf(nov, find, '2026-11', DEC, [], [rs[0]]); // a lift with no sets is a day you trained, not a run
  A.deepEqual(w.ran, []); A.equal(w.days.length, m.days.length + (m.days.includes(new Date(rs[0].start).getDate()) ? 0 : 1)); A.equal(w.sets, m.sets);
  A.equal(M.goalNow({ kind: 'days', ym: '2026-11', n: 14, t: 'x' }, all, find, DEC, rs).now, 13);
  const daily = Array.from({ length: 30 }, (_, i) => run(`2026-11-${String(i + 1).padStart(2, 0)}`));
  A(!M.goalsFor(M.monthOf(all, find, '2026-11', DEC, daily), find, io, DEC).some(g => g.kind === 'days'), 'no goal below what you already do'); }

// Goals: for this month while it is young, else the next. Then they track the log.
const g = M.goalsFor(m, find, io, DEC);
A.deepEqual(g.map(x => x.kind), ['lift', 'days', 'part']); A(g.every(x => x.ym === '2026-12'));
A.equal(g[0].id, S); A(g[0].w > 205 && g[0].w <= 235, String(g[0].w)); A(g[1].n > 12); A.equal(g[2].part, 'calves'); A(find(g[2].id));
A.equal(M.goalYm(+new Date('2026-12-20T09:00')), '2027-01'); A.equal(M.goalYm(+new Date('2026-12-14T09:00')), '2026-12');
A.deepEqual([1, 2, 3, 4].map(k => M.stepAt({ from: 205, w: 225, step: 5 }, k)), [210, 215, 220, 225]);
const dec = d => w(`2026-12-${String(d).padStart(2, 0)}`, [[S, 200 + d, [5]], ['Standing_Calf_Raises', 100, [10, 10, 10, 10, 10, 10, 10, 10]]]), at = d => +new Date(`2026-12-${String(d).padStart(2, 0)}T20:00`);
{ const now = desc([...all, dec(2), dec(9), dec(16)]);
  A.deepEqual([M.goalNow(g[1], now, find, at(16)).now, M.goalNow(g[2], now, find, at(16)).done], [3, true]);
  A.equal(M.goalNow({ ...g[0], w: 216 }, now, find, at(16)).done, true); A.equal(M.goalNow({ ...g[0], w: 225 }, now, find, at(16)).done, false);
  A.equal(M.goalNow(g[1], now, find, +new Date('2027-01-02T09:00')).over, true); }
A(M.goalNow(M.goalsFor(m, find, io, +new Date('2026-12-20T09:00'))[1], all, find, +new Date('2026-12-20T09:00')).line.startsWith('Starts January 1'));

// Random logs: every slide and goal reads right, whatever the month held.
let seed = 11; const Rn = n => (seed = (seed * 48271) % 2147483647) % n, pool = [...lib.keys()];
let stories = 0, goals = 0;
for (let t = 0; t < 1500; t++) {
  const ids = Array.from({ length: 1 + Rn(8) }, () => pool[Rn(pool.length)]), ws = [];
  for (let d = 100; d > 0; d -= 1 + Rn(1 + Rn(9))) ws.unshift({ start: new Date(at(24) - d * 864e5).toISOString(), ex: ids.filter(() => Rn(4)).map(id => ({ id, n: find(id).n, t: { s: 3, r: Rn(9) ? '8–10' : '40 sec' }, sets: Array.from({ length: Rn(5) }, () => ({ w: Rn(5) ? Rn(60) * 5 : 0, r: 1 + Rn(20), ...(Rn(5) ? {} : { f: 'easy' }) })) })) });
  for (const ym of ['2026-10', '2026-11', '2026-12']) {
    const k = M.monthOf(ws, find, ym, at(24)); if (!k) continue; stories++;
    const ok = x => A(!/undefined|NaN|Infinity|null|\[object/.test(x) && x.length > 3, x), l = M.slidesOf(k, { so: ym === '2026-12' });
    A(l.length >= 2); for (const s of l) { ok(s.t); ok(s.p) }
    for (const x of M.goalsFor(k, find, io, at(24))) { goals++; ok(x.t); ok(x.s); const n = M.goalNow(x, ws, find, at(24)); ok(n.line); A(n.pct >= 0 && n.pct <= 1); A(x.kind !== 'lift' || x.w > x.from); A(x.kind !== 'days' || x.n <= 25) }
  }
}
console.log(`month ok: ${stories} random stories, ${goals} goals`);
