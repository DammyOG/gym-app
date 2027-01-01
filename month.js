// Your month: a month of training as a few full-screen slides, ending in a goal Rep helps you keep.
// Pure functions (no DOM, no storage), so month.test.js can run them in Node. Uses coach.js (kindOf, muscleLoad, isLower, stepOf, roundW)
// and stuck.js (est1). Rep counts every number here; Claude, when it is switched on, only writes the words around them.
if (typeof module !== 'undefined') { Object.assign(globalThis, require('./coach.js')); globalThis.est1 = require('./stuck.js').est1 }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ymOf = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}` };
const ymAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); return ymOf(new Date(y, m - 1 + n, 15)) };
const ymName = ym => MONTHS[+ym.slice(5) - 1];
const ymDays = ym => new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate();
const ymEnd = ym => +new Date(+ym.slice(0, 4), +ym.slice(5), 1) - 1;
const isTimed = x => /sec|min/.test(x.t?.r || '');
const MIN_DAYS = 4; // fewer training days than this and there is no story to tell

// Things that weigh about this much, biggest first. The slide draws one small picture for each.
const HEAVY = [['bus', 'city buses', 25000], ['car', 'cars', 4000], ['piano', 'upright pianos', 500], ['plate', 'big gym plates', 45]];
const heavyOf = lbs => { const h = HEAVY.find(h => lbs / h[2] >= 3) || HEAVY.at(-1); return { k: h[0], name: h[1], each: h[2], n: Math.max(1, Math.round(lbs / h[2])) } };

// The parts a balanced month should touch, with the exercise patterns (plan.js) that fill a gap.
const PARTS = [['chest', ['chest'], ['press', 'incline', 'fly']], ['back', ['lats', 'middle back'], ['row', 'pulldown', 'cablerow']], ['shoulders', ['shoulders'], ['lateral', 'ohp', 'rear']], ['quads', ['quadriceps'], ['quad', 'legpress', 'squat']],
  ['hamstrings', ['hamstrings'], ['ham', 'hinge']], ['glutes', ['glutes'], ['glute', 'lunge']], ['calves', ['calves'], ['calf']], ['biceps', ['biceps'], ['curl', 'hammer']], ['triceps', ['triceps'], ['tri', 'skull']], ['abs', ['abdominals'], ['core']]];

/**
 * One month's numbers. workouts: newest first, without stretch days. runs: their days count as days you trained, and so do the days
 * of more, lifting that has no sets yet. ym: "2026-11".
 * Returns null when there were too few training days, else { ym, name, days, gap, lbs, heavy, race, parts, missed, load, best, sets, before }.
 */
// The days of one month with a lift or a run in them.
const daysOf = (l, ym) => [...new Set(l.filter(w => ymOf(w.start) === ym && (!w.ex || w.ex.some(x => x.sets?.length))).map(w => new Date(w.start).getDate()))].sort((a, b) => a - b);
function monthOf(workouts, find, ym, now = Date.now(), runs = [], more = []) {
  const mine = workouts.filter(w => ymOf(w.start) === ym && w.ex.some(x => x.sets?.length)), days = daysOf([...mine, ...runs, ...more], ym), ran = daysOf(runs, ym);
  if (daysOf(mine, ym).length < MIN_DAYS) return null;
  const prev = workouts.filter(w => ymOf(w.start) === ymAdd(ym, -1));
  let gap = null;
  for (let i = 1; i < days.length; i++) if (!gap || days[i] - days[i - 1] - 1 > gap.off) gap = { off: days[i] - days[i - 1] - 1, back: days[i] };
  const lifts = l => l.flatMap(w => w.ex.filter(x => x.sets?.length && !isTimed(x)).map(x => ({ x, w })));
  const lbs = Math.round(lifts(mine).reduce((n, { x }) => n + x.sets.reduce((m, s) => m + (s.w || 0) * (s.r || 0), 0), 0));

  // This month against last month: the best weight on the lifts you did most, in both.
  const top = l => { const o = {}; for (const { x, w } of l) { const s = x.sets.reduce((a, b) => ((b.w || 0) > (a.w || 0) || ((b.w || 0) === (a.w || 0) && b.r > a.r) ? b : a)); const c = o[x.id] ||= { id: x.id, n: x.n, times: 0, w: 0, r: 0 }; c.times++; if ((s.w || 0) > c.w || ((s.w || 0) === c.w && s.r > c.r)) Object.assign(c, { w: s.w || 0, r: s.r || 0, start: w.start, f: s.f }) } return o };
  const cur = top(lifts(mine)), then = top(lifts(prev));
  const race = Object.values(cur).filter(a => then[a.id] && a.w > 0 && then[a.id].w > 0).sort((a, b) => b.times - a.times || b.w - a.w).slice(0, 4).map(a => ({ id: a.id, n: a.n, was: then[a.id].w, now: a.w, wasR: then[a.id].r, nowR: a.r }));

  const load = muscleLoad(mine, find, ymEnd(ym), ymDays(ym) + 1);
  const parts = PARTS.map(([k, ms]) => ({ k, sets: Math.round(Math.max(...ms.map(m => load[m]?.sets || 0))) })).sort((a, b) => b.sets - a.sets);
  const lows = parts.filter(p => p.sets === parts.at(-1).sets), low = lows.find(p => p.k === 'calves') || lows[0], missed = parts[0].sets >= 12 && low.sets <= parts[0].sets * 0.2 ? low : null;

  // The set to be proud of: the biggest step past anything you had done before, or your strongest lift.
  const old = {};
  for (const w of workouts) if (ymOf(w.start) < ym) for (const x of w.ex) if (!isTimed(x)) for (const s of x.sets || []) old[x.id] = Math.max(old[x.id] || 0, est1(s));
  let best = null;
  for (const { x, w } of lifts(mine)) for (const s of x.sets) {
    if (!s.w || !s.r) continue;
    const e = est1(s), up = old[x.id] ? e / old[x.id] - 1 : 0, score = up > 0.005 ? 1 + up : e / 1e5;
    if (!best || score > best.score) best = { score, id: x.id, n: x.n, w: s.w, r: s.r, start: w.start, easy: s.f === 'easy', record: up > 0.005 };
  }
  const last = ymOf(now) === ym ? new Date(now).getDate() : ymDays(ym), steady = days[0] <= 4 && last - days.at(-1) <= 4 && (!gap || gap.off < 3);
  return { ym, name: ymName(ym), days, ran, steady, gap: gap && gap.off >= 3 ? gap : null, lbs, heavy: heavyOf(lbs), race, load, parts, missed, best, lifts: cur,
    sets: mine.reduce((n, w) => n + w.ex.reduce((m, x) => m + (x.sets?.length || 0), 0), 0), before: daysOf([...prev, ...runs, ...more], ymAdd(ym, -1)).length };
}

// Which month a goal picked now is for: this one while it is young, else the next.
const goalYm = now => { const d = new Date(now); return d.getDate() <= 14 ? ymOf(d) : ymAdd(ymOf(d), 1) };
/**
 * Up to three goals set from your own month. io: { pick(patterns): an exercise id you can do, perWeek: training days in your plan }.
 * Each is { kind: 'lift' | 'days' | 'part' | 'lbs', ym, t: the goal in words, s: why this one, ... }.
 */
function goalsFor(m, find, io, now = Date.now()) {
  const ym = goalYm(now), end = `${ymName(ym)} ${ymDays(ym)}`, out = [];
  // A lift: as big a step as last month's, between one and three jumps of the bar.
  const c = [...m.race].filter(r => kindOf(find(r.id)) !== 'bw').sort((a, b) => (b.now - b.was) / b.was - (a.now - a.was) / a.was)[0]
    || Object.values(m.lifts).filter(l => l.w > 0 && l.times >= 2).sort((a, b) => b.times - a.times || b.w - a.w).map(l => ({ id: l.id, n: l.n, was: l.w, now: l.w, nowR: l.r }))[0];
  if (c) {
    const e = find(c.id), k = kindOf(e) || 'machine', step = stepOf(k, isLower(e), c.now), up = Math.min(3 * step, Math.max(step, c.now - c.was)), w = Math.max(c.now + step, roundW(k, c.now + up)), n = c.n.replace(/ - .*$/, '');
    out.push({ kind: 'lift', ym, id: c.id, n, from: c.now, w, step, t: `${n} ${w} lbs by ${end}`, s: c.now > c.was ? `You went up ${c.now - c.was} lbs last month` : `Your best is ${c.now} lbs` });
  }
  const most = Math.min(ymDays(ym) - 6, 24), days = Math.min(most, Math.max(m.days.length + 1, Math.min(m.days.length + 3, Math.round((io.perWeek || 0) * ymDays(ym) / 7))));
  out.push({ kind: 'days', ym, n: days, t: `Train ${days} days in ${ymName(ym)}`, s: days > m.days.length ? `${days - m.days.length} more than ${m.name}` : `The same as ${m.name}` });
  if (days <= m.days.length) out.pop(); // you already train about every day
  const id = m.missed && io.pick(PARTS.find(p => p[0] === m.missed.k)[2]);
  if (id) out.push({ kind: 'part', ym, part: m.missed.k, id, n: 8, t: `Give your ${m.missed.k} a job`, s: `8 sets a week, up from ${m.missed.sets ? `about ${Math.max(1, Math.round(m.missed.sets / 4.3))}` : 'none'}` });
  else { const lbs = Math.ceil(m.lbs * 1.1 / 1000) * 1000; out.push({ kind: 'lbs', ym, n: lbs, t: `Move ${lbs.toLocaleString('en-US')} lbs`, s: `A tenth more than ${m.name}` }) }
  return out;
}

// Weekly steps for a lift goal: the weight to reach by the end of each week of the month.
const weekOf = d => Math.min(4, Math.ceil(new Date(d).getDate() / 7)); // the 29th to the 31st belong to week 4
const stepAt = (g, wk) => { const k = Math.round((g.w - g.from) / (g.step || 5)); return Math.min(g.w, g.from + Math.round(k * wk / 4) * (g.step || 5)) };
/**
 * Where a goal stands. Returns { done, over, now, of, line, pct }: line is one short sentence for Home, over is true once its month has passed.
 */
function goalNow(g, workouts, find, now = Date.now(), runs = []) {
  const mine = workouts.filter(w => ymOf(w.start) === g.ym), today = ymOf(now), over = today > g.ym, early = today < g.ym, wk = weekOf(now), left = over ? 0 : ymDays(g.ym) - (early ? 0 : new Date(now).getDate()) + 1;
  let have, of, line;
  if (g.kind === 'lift') {
    have = Math.max(0, ...mine.flatMap(w => w.ex.filter(x => x.id === g.id).flatMap(x => x.sets.map(s => s.w || 0)))); of = g.w;
    const s = stepAt(g, wk);
    line = early ? `Starts ${ymName(g.ym)} 1. First stop: ${stepAt(g, 1)} lbs` : have >= s ? `${have} lbs so far. You're on pace` : `This week: ${s} lbs`;
    if (have < g.from) have = g.from;
    return { done: have >= of, over, now: have, of, line, pct: Math.max(0, Math.min(1, (have - g.from) / (of - g.from))) };
  }
  if (g.kind === 'days') {
    have = daysOf([...workouts, ...runs], g.ym).length; of = g.n;
    const per = (of - have) / Math.max(1, left / 7);
    line = early ? `Starts ${ymName(g.ym)} 1` : left < of - have ? `${have} of ${of} days. Keep adding to it` : `${have} of ${of} days. ${Math.min(of - have, Math.max(1, Math.round(per)))} a week gets you there`;
  } else if (g.kind === 'part') {
    const ms = PARTS.find(p => p[0] === g.part)[1], load = muscleLoad(workouts, find, now); // the last 7 days
    const wks = [1, 2, 3, 4].filter(k => { const l = muscleLoad(mine.filter(w => weekOf(w.start) === k), find, ymEnd(g.ym), 32); return Math.max(...ms.map(m => l[m]?.sets || 0)) >= g.n }).length;
    const s = Math.round(Math.max(...ms.map(m => load[m]?.sets || 0)));
    have = wks; of = 3;
    line = early ? `Starts ${ymName(g.ym)} 1` : s >= g.n ? `${s} sets in the last 7 days. That's the job done` : `${s} of ${g.n} sets in the last 7 days. Rep adds the rest`;
  } else {
    have = Math.round(mine.reduce((n, w) => n + w.ex.reduce((m, x) => m + (isTimed(x) ? 0 : x.sets.reduce((p, s) => p + (s.w || 0) * (s.r || 0), 0)), 0), 0)); of = g.n;
    line = early ? `Starts ${ymName(g.ym)} 1` : `${have.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} lbs`;
  }
  return { done: have >= of, over, now: have, of, line, pct: Math.min(1, have / of) };
}

const list3 = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] || '');
const s1 = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/**
 * The slides, in order: { id, t: title, p: line, ... }. so: true while the month is still going.
 * last: how the goal you picked for this month went, { g, done }. fixes: four-week fixes that ended this month.
 * The words here are Rep's own; words from Claude replace them one slide at a time (see app.js).
 */
function slidesOf(m, { last, fixes = [], so } = {}) {
  const out = [], n = m.days.length, dn = d => `the ${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`;
  out.push({ id: 'days', t: `You showed up ${n} times${so ? ' so far' : ` in ${m.name}`}`, p: m.gap ? `Your longest break was ${s1(m.gap.off, 'day')}. You were back on ${dn(m.gap.back)}.` : `${n > m.before && m.before && !so ? `That's ${n - m.before} more than ${ymName(ymAdd(m.ym, -1))}. ` : ''}${m.steady ? 'Never more than a few days off in a row.' : `From ${dn(m.days[0])} to ${dn(m.days.at(-1))}.`}` });
  if (m.ran.length) out[0].p += m.ran.length === n ? ` You ran on all ${n}.` : ` You ran on ${m.ran.length} of your ${n} days.`;
  if (m.lbs >= 135) out.push({ id: 'lbs', t: 'pounds, one rep at a time', p: `That's about ${m.heavy.n} ${m.heavy.name}. Nobody asked you to move them.` });
  if (m.race.length >= 2) {
    const up = m.race.filter(r => r.now > r.was || (r.now === r.was && r.nowR > r.wasR)).length, down = m.race.filter(r => r.now < r.was).length, was = ymName(ymAdd(m.ym, -1));
    out.push({ id: 'race', t: up > m.race.length / 2 ? `You outlifted your ${was} self` : up ? `You against your ${was} self` : down > m.race.length / 2 ? `${was} was the heavier month` : `Neck and neck with ${was}`,
      p: up === m.race.length ? `Up on all ${up}.` : up ? `Up on ${up} of ${m.race.length}.` : down > m.race.length / 2 ? 'Lighter months count too. You still showed up.' : 'Holding your weights is work too.' });
  }
  const hi = m.parts.slice(0, 2);
  out.push({ id: 'body', t: m.missed ? `Your ${m.missed.k} missed the memo` : 'Every part got its turn', p: `${hi[0].k[0].toUpperCase() + hi[0].k.slice(1)} got ${s1(hi[0].sets, 'set')}, ${hi[1].k} ${hi[1].sets}${m.missed ? `, ${m.missed.k} ${m.missed.sets || 'none'}` : ''}.` });
  for (const f of fixes.slice(0, 1)) out.push({ id: 'fix', t: f.ok ? 'Case closed' : 'One cause crossed off', p: f.ok ? `${f.n.replace(/ - .*$/, '')} was stuck at ${f.rec.w} × ${f.rec.r}. You ended the four weeks at ${f.w} × ${f.r}.` : `Four weeks on ${f.n.replace(/ - .*$/, '')} didn't move it, so you know what it isn't.` });
  if (m.best) out.push({ id: 'best', t: m.best.record ? 'The best you have ever done' : 'Your best set of the month', p: m.best.easy ? 'You rated it "too easy". So what are you waiting for?' : m.best.record ? `${m.best.n.replace(/ - .*$/, '')} has never seen you lift like that.` : `Out of ${m.sets} sets, this is the one to beat.` });
  if (last) out.push({ id: 'goal', t: last.done ? 'You said it, you did it' : 'The one that got away', p: last.done ? `The goal was: ${last.g.t}. Done.` : `The goal was: ${last.g.t}. You got to ${last.now.toLocaleString('en-US')}${last.g.kind === 'part' ? ' good weeks' : ''}.` });
  return out;
}
// What Claude is told: each slide's facts in words, no dates of workouts, nothing about how you felt beyond "too easy", nothing about pain.
function storyAsk(m, slides) {
  const facts = {
    days: { training_days: m.days.length, days_with_a_run: m.ran.length || undefined, last_month: m.before || undefined, longest_break_days: m.gap?.off },
    lbs: { pounds_moved: m.lbs, about_as_heavy_as: `${m.heavy.n} ${m.heavy.name}` },
    race: { lifts: m.race.map(r => `${r.n.replace(/ - .*$/, '')}: ${r.was} lbs last month, ${r.now} lbs this month`) },
    body: { most_sets: m.parts.slice(0, 3).map(p => `${p.k} ${p.sets}`), forgotten: m.missed ? `${m.missed.k}, ${m.missed.sets} sets` : undefined },
    best: m.best && { lift: m.best.n.replace(/ - .*$/, ''), set: `${m.best.w} lbs for ${m.best.r}`, all_time_best: m.best.record, rated: m.best.easy ? 'too easy' : undefined },
  };
  return { month: m.name, slides: slides.map(s => ({ id: s.id, plain: `${s.t}. ${s.p}`, facts: facts[s.id] })) };
}

if (typeof module !== 'undefined') module.exports = { monthOf, goalsFor, goalNow, goalYm, slidesOf, storyAsk, stepAt, heavyOf, ymOf, ymAdd, ymName, ymDays, PARTS };
