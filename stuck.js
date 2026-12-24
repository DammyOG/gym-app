// Why is it stuck: finds a lift that stopped moving, looks for what changed, and writes a four-week fix.
// Pure functions (no DOM, no storage), so stuck.test.js can run them in Node. Uses coach.js (kindOf, musclesOf, repRange,
// roundW, stepOf, isLower, feelOf) and say.js (loads, JOINTS). Claude never picks a weight: it only weighs these clues and writes them up.
if (typeof module !== 'undefined') { Object.assign(globalThis, require('./coach.js')); const s = require('./say.js'); globalThis.loads = s.loads; globalThis.JOINTS = s.JOINTS }

const D1 = 864e5, HURT_DAYS = 14;
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const mid = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (b[(n - 1) >> 1] + b[n >> 1]) / 2 : 0 };
const one1 = n => String(Math.round(n * 10) / 10);
// A lift's one-rep estimate from a set. Past 12 reps it says little, so more reps than that don't count.
const est1 = s => (s.w || 0) * (1 + Math.min(s.r || 0, 12) / 30);

// One lift's sessions, oldest first. workouts are newest first, as Rep keeps them.
// Sessions made lighter on purpose (sore, tired, light days) and ones that are part of a fix are marked, not counted as tries.
function liftLog(workouts, id) {
  const out = [];
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i], at = w.ex.findIndex(x => x.id === id && x.sets?.length);
    if (at < 0) continue;
    const x = w.ex[at], top = Math.max(0, ...x.sets.map(s => s.w || 0)), reps = x.sets.filter(s => (s.w || 0) === top).map(s => s.r || 0);
    out.push({ t: +new Date(w.start), w: top, reps, sum: reps.slice(0, 3).reduce((a, b) => a + b, 0), best: Math.max(...reps), n: x.sets.length, e1: Math.max(...x.sets.map(est1)),
      before: w.ex.slice(0, at).reduce((n, y) => n + (/sec|min/.test(y.t?.r || '') ? 0 : y.sets.length), 0),
      feel: feelOf(x, top) || (w.feel === 'good' ? undefined : w.feel), r: x.t?.r || '', want: x.t?.s || 0, off: !!w.off?.includes(id),
      soft: !!(x.ease || x.cap || x.light), fx: x.fx });
  }
  return out;
}
// Did this session beat the best so far? More weight, more reps at that weight, or a clearly stronger set.
const beats = (s, rec) => !rec || s.w > rec.w || (s.w === rec.w && (s.sum > rec.sum || s.best > rec.best)) || s.e1 > rec.e1 * 1.005;

/**
 * Has this lift stopped moving? log: liftLog(). Sessions inside a fix don't count as tries, but they can set a new best.
 * Returns null, or { rec, since, tries, days, last } where rec is the session that set the best, and tries came after it.
 */
function stall(log, now = Date.now()) {
  const real = log.filter(s => !s.soft && s.w > 0);
  if (real.length < 5) return null;
  let rec = null;
  for (const s of real) if (beats(s, rec)) rec = s;
  const tries = real.filter(s => s.t > rec.t && s.fx == null), last = real.at(-1);
  if (tries.length < 4 || last.t - rec.t < 14 * D1 || now - last.t > 21 * D1) return null;
  return { rec, tries, days: Math.round((last.t - rec.t) / D1), last };
}
// Every stuck lift, the ones you do most first. find(id) returns the library entry.
function stuckLifts(workouts, find, now = Date.now()) {
  const ids = new Set(workouts.slice(0, 40).filter(w => now - new Date(w.start) < 21 * D1).flatMap(w => w.ex.filter(x => !/sec|min/.test(x.t?.r || '')).map(x => x.id)));
  const out = [];
  for (const id of ids) {
    const e = find(id), k = kindOf(e);
    if (!e || k === 'bw') continue;
    const log = liftLog(workouts, id), s = stall(log, now);
    if (s) out.push({ id, n: e.n, log, ...s });
  }
  // Big lifts first: they drive the rest, and they have the most to say.
  return out.sort((a, b) => (musclesOf(find(b.id)).length - musclesOf(find(a.id)).length) || b.tries.length - a.tries.length);
}

// Sets of direct work for a muscle between two times, without the stuck lift itself, and who did most of it.
function direct(workouts, find, muscle, not, from, to) {
  let n = 0; const by = {};
  for (const w of workouts) {
    const t = +new Date(w.start);
    if (t < from || t > to) continue;
    for (const x of w.ex) if (x.id !== not && x.sets?.length && !/sec|min/.test(x.t?.r || '') && find(x.id)?.m?.[0] === muscle) { n += x.sets.length; by[x.id] = (by[x.id] || 0) + x.sets.length }
  }
  return { n, by };
}
const PART = { lats: 'back', 'middle back': 'mid back', quadriceps: 'quads', abdominals: 'abs' };
const part = m => PART[m] || m;
const Cap = s => s[0].toUpperCase() + s.slice(1);

// How likely each clue is to be the reason, when it is there at all.
const WEIGHT = { sore: 100, ready: 90, gap: 80, jump: 75, helper: 72, food: 70, sleep: 66, drop: 62, order: 60, effort: 50, whole: 45, same: 30 };
/**
 * The case: what changed between the weeks this lift was moving and the weeks since.
 * s: one of stuckLifts(). told: what you answered { sleep: 'short'|'fine', food: 'less'|'enough', sore: [joints] }.
 * past: earlier fixes for this lift [{ clue, ok }], so one that didn't work isn't blamed twice.
 * Returns { hits, clear }: clues found (most likely first) and clues ruled out, each { k, t, d, a, b, u }:
 * t a title, d one plain sentence, and a → b the numbers before and since, in unit u.
 */
function solve(s, workouts, find, told = {}, { sore = {}, past = [], now = Date.now() } = {}) {
  const e = find(s.id), { rec, tries, log } = s, hits = [], clear = [], top = s.last.w, t0 = rec.t;
  const win = Math.min(56, Math.max(28, s.days)) * D1, before = log.filter(x => x.t <= t0 && x.t >= t0 - win && !x.soft), real = log.filter(x => !x.soft);
  const hit = (k, t, d, x = {}) => hits.push({ k, t, d, ...x }), ok = (k, t, d) => clear.push({ k, t, d });

  // Something hurts: nothing else matters until that settles.
  const mine = loads(e), hurt = [...new Set([...(told.sore || []), ...Object.keys(sore).filter(j => now - new Date(sore[j].last) < HURT_DAYS * D1)])].filter(j => mine.has(j));
  const off = tries.filter(x => x.off).length;
  if (hurt.length) hit('sore', `Your ${JOINTS[hurt[0]]} is sore`, `This lift loads it. A sore joint holds you back before the muscle does.`);
  else if (off) hit('sore', 'It felt off', `You marked this one as feeling off ${off > 1 ? `${off} times` : 'once'} since it stopped moving.`);

  // Stronger than the weight on the bar: every set at the top of the range, or rated too easy, and no jump.
  const [lo, hi] = repRange(s.last.r) || [8, 12];
  const easy = tries.slice(-3).filter(x => x.w === top && (x.feel === 'easy' || (x.reps.length >= (x.want || 3) && Math.min(...x.reps) >= hi)));
  if (easy.length >= 2 && top === rec.w) hit('ready', "You're ready for more weight", `${easy.length} of your last ${Math.min(3, tries.length)} sessions at ${top} lbs were easy or hit every rep, and the weight stayed.`);

  // How often you do it.
  const gaps = l => l.slice(1).map((x, i) => (x.t - l[i].t) / D1), g0 = gaps(real.filter(x => x.t <= t0 && x.t >= t0 - win)), g1 = gaps(real.filter(x => x.t >= t0));
  const a = mid(g0), b = mid(g1);
  if (g0.length >= 2 && b >= a * 1.4 && b - a >= 2.4) hit('gap', 'Longer gaps', `You did it every ${Math.round(a)} days while it was moving. Since then it's every ${Math.round(b)}.`, { a: Math.round(a), b: Math.round(b), u: 'days between' });
  else if (g0.length < 2 && b >= 7.5) hit('gap', 'Long gaps', `It comes round every ${Math.round(b)} days. Most lifts move faster twice a week.`);
  else if (g1.length >= 3) ok('gap', 'How often', `Still about every ${Math.max(1, Math.round(b))} days, so it's not that.`);

  // The last set falls apart.
  const fade = l => l.filter(x => x.reps.length >= 3).map(x => [x.reps[0], x.reps.at(-1)]), f1 = fade(tries), f0 = fade(before);
  if (f1.length >= 3) {
    const first = mean(f1.map(x => x[0])), last = mean(f1.map(x => x[1])), d1 = first - last, d0 = f0.length ? mean(f0.map(x => x[0] - x[1])) : 0;
    if (d1 >= 2 && d1 >= d0 + 1) hit('drop', 'Your last set falls off', `You go from ${one1(first)} reps to ${one1(last)} by the last set${f0.length ? `. Before, you lost ${one1(Math.max(0, d0))}` : ''}.`, { a: one1(first), b: one1(last), u: 'reps, first and last set' });
    else ok('drop', 'Last sets', 'Your last set holds up about as well as before.');
  }

  // The muscles that help got less work of their own.
  const w0 = win / 7 / D1, w1 = Math.max(2, (s.last.t - t0) / 7 / D1);
  let worst = null, helped = 0;
  for (const [m] of musclesOf(e)) {
    const x = direct(workouts, find, m, s.id, t0 - win, t0), y = direct(workouts, find, m, s.id, t0 + 1, s.last.t + D1), p = x.n / w0, q = y.n / w1;
    if (p < 3) continue;
    helped++;
    const lost = Object.keys(x.by).sort((i, j) => (x.by[j] / w0 - (y.by[j] || 0) / w1) - (x.by[i] / w0 - (y.by[i] || 0) / w1))[0];
    if (q <= p * 0.6 && (!worst || q / p < worst.q / worst.p)) worst = { m, p, q, lost };
  }
  if (worst) hit('helper', `Less ${part(worst.m)} work`, `${Cap(part(worst.m))} went from about ${Math.round(worst.p)} sets a week to ${Math.round(worst.q) || 'none'}, not counting this lift.`, { a: Math.round(worst.p), b: Math.round(worst.q), u: `${part(worst.m)} sets a week`, bring: worst.lost, m: worst.m });
  else if (helped) ok('helper', 'Helper muscles', 'The muscles that help this lift got as much work as before.');

  // Later in the workout, so you get to it tired.
  if (before.length >= 2) {
    const p = mean(before.map(x => x.before)), q = mean(tries.map(x => x.before));
    if (q >= p + 4) hit('order', 'It moved later', `You used to do it ${Math.round(p) ? `after ${Math.round(p)} sets` : 'first'}. Now ${Math.round(q)} come first, so you start it tired.`, { a: Math.round(p), b: Math.round(q), u: 'sets before it' });
    else ok('order', 'Its place', 'It comes at the same point in your workout as before.');
  }

  // One big step up.
  const prev = Math.max(0, ...real.filter(x => x.w < top && x.t < s.last.t).map(x => x.w)), jump = prev ? (top - prev) / prev : 0;
  if (jump >= 0.1 && Math.max(...tries.map(x => (x.w === top ? x.best : 0))) < hi) hit('jump', 'That was a big jump', `${top} lbs is ${Math.round(jump * 100)}% more than ${one1(prev)}. That's a lot in one step.`, { a: one1(prev), b: String(top), u: 'lbs', prev });

  const hard = tries.filter(x => x.feel === 'hard').length;
  if (hard >= 2 && hard >= tries.length / 2) hit('effort', 'Every session is a grind', `You rated ${hard} of the last ${tries.length} too hard. There's no room left to grow from.`);

  // Is it only this lift?
  const others = [...new Set(workouts.filter(w => t0 - new Date(w.start) < win).flatMap(w => w.ex.map(x => x.id)))].filter(id => id !== s.id && find(id) && kindOf(find(id)) !== 'bw' && !/sec|min/.test(workouts.find(w => w.ex.some(x => x.id === id)).ex.find(x => x.id === id).t?.r || ''))
    .map(id => liftLog(workouts, id)).filter(l => l.filter(x => !x.soft && x.w).length >= 5 && now - l.at(-1).t < 28 * D1);
  const still = others.filter(l => stall(l, now)).length;
  if (others.length >= 2 && still >= 2 && still >= others.length / 2) hit('whole', "It's not only this lift", `${still} of your ${others.length} other regular lifts stopped too. That usually means recovery: sleep, food or a hard month.`);
  else if (others.length >= 2 && still <= others.length / 3) ok('whole', 'Your other lifts', `${still ? 'Most' : 'All'} of them are still moving, so it's not your whole body.`);

  if (told.sleep === 'short') hit('sleep', 'Short nights', 'You get stronger while you sleep, and heavy lifts feel it first.');
  else if (told.sleep) ok('sleep', 'Sleep', 'You sleep enough.');
  if (told.food === 'less') hit('food', 'Eating less', 'Holding your strength while you lose weight is a win. Lifts rarely climb on less food.');
  else if (told.food) ok('food', 'Food', 'You eat enough to grow.');

  const same = real.filter(x => x.r && x.r === s.last.r), weeks = same.length ? Math.round((s.last.t - same[0].t) / 7 / D1) : 0;
  if (weeks >= 8 && same.length >= real.filter(x => x.t >= same[0].t).length * 0.9) hit('same', 'Nothing has changed', `It's been ${s.last.r} reps for ${weeks} weeks. Your body is used to it.`);
  if (!hits.length) hit('same', 'Nothing stands out', 'Your log shows no single cause. Backing off and building up again is what usually works.');

  const tried = new Set(past.filter(p => !p.ok).map(p => p.clue));
  const score = c => WEIGHT[c.k] + (c.k === 'sleep' || c.k === 'food' ? (hits.some(h => h.k === 'whole') ? 15 : 0) : 0) - (tried.has(c.k) && c.k !== 'sore' ? 60 : 0);
  for (const c of hits) if (tried.has(c.k) && c.k !== 'sore') c.tried = 1;
  return { hits: hits.sort((x, y) => score(y) - score(x)), clear };
}

const goalOf = (s, lead) => ({ w: s.rec.w, r: s.rec.best + (lead === 'food' ? 0 : 1) });
/**
 * Four steps, about a week each. lead: the clue to go after first (any of hits). Null when something hurts, because then the fix is to let it settle.
 * Returns { id, n, clue, top, rec, goal, steps: [{ w, r, s, lw }], add, rest, first, twice, notes }: lw is that week's lighter second day,
 * and notes say in plain words what else changes.
 */
function fixFor(s, hits, e, lead = hits[0]?.k) {
  if (hits.some(h => h.k === 'sore')) return null;
  const k = kindOf(e), kk = k && k !== 'bw' && !(k === 'bar' && s.rec.w < 45) && !(k === 'ez' && s.rec.w < 20) ? k : 'machine', top = s.rec.w, [lo, hi] = repRange(s.last.r) || [8, 12], sets = Math.min(5, Math.max(2, s.last.want || 3));
  const step = stepOf(kk, isLower(e), top), has = x => hits.find(h => h.k === x), rnd = w => Math.min(top, roundW(kk, w)), goal = goalOf(s, lead), base = Math.min(hi, Math.max(lo, 3));
  let steps, how;
  const jump = has('jump');
  if (lead === 'ready') {
    steps = [[roundW(kk, top + step), lo], [roundW(kk, top + step), Math.min(hi, lo + 1)], [roundW(kk, top + 2 * step), lo], [roundW(kk, top + 2 * step), Math.min(hi, lo + 1)]];
    goal.w = steps[0][0]; goal.r = lo;
    how = `Go up now: ${steps[0][0]} lbs, then ${steps[2][0]}.`;
  } else if (lead === 'jump' && jump) {
    const p = roundW(kk, jump.prev);
    steps = [[p, hi], [p, hi + 1], [p, hi + 2], [top, goal.r]];
    how = `Earn the jump: build extra reps at ${p} lbs, then take ${top} again.`;
  } else if (lead === 'same' && lo > 5 && top >= 40) {
    // Heavier for fewer reps, never past what the best set says is about a 7-rep weight.
    const cap = s.rec.e1 / (1 + 7 / 30), f = x => roundW(kk, Math.min(cap, Math.max(top, x)));
    steps = [[rnd(top * 0.95), 6], [top, 5], [f(top * 1.04), 5], [top, goal.r]];
    how = 'Something new: heavier sets of 5, then back to your usual weight.';
  } else {
    steps = [0.9, 0.93, 0.97].map(x => [rnd(top * x), base]).concat([[top, goal.r]]);
    // Too light to take 10% off: the same weight with fewer reps does the job.
    if (steps[0][0] >= top) steps = [[top, Math.max(1, base - 2)], [top, Math.max(1, base - 1)], [top, base], [top, goal.r]];
    how = `Back off to ${steps[0][0]} lbs, climb for three weeks, then go for ${goal.w} × ${goal.r}.`;
  }
  const tired = ['effort', 'sleep', 'food', 'whole'].includes(lead);
  const out = { id: s.id, n: s.n, clue: lead, top, rec: { w: s.rec.w, r: s.rec.best, sum: s.rec.sum, best: s.rec.best, e1: s.rec.e1 }, goal,
    steps: steps.map(([w, r], i) => ({ w, r, s: tired && i < 2 ? Math.max(2, sets - 1) : sets, lw: Math.min(w, roundW(kk, w * 0.85)) })), notes: [how] };
  const extra = [lead, ...hits.map(h => h.k)].filter((x, i, l) => l.indexOf(x) === i && has(x) && !has(x).tried);
  for (const x of extra) {
    if (out.notes.length > 3) break;
    if (x === 'gap') { out.twice = 1; out.notes.push('Rep adds a lighter day in between, so it comes round twice a week.') }
    if (x === 'helper' && has('helper').bring) { out.add = { id: has('helper').bring, s: 3 }; out.notes.push('add') }
    if (x === 'drop') { out.rest = 180; out.notes.push('3 minutes of rest between these sets, set for you.') }
    if (x === 'order') { out.first = 1; out.notes.push('It goes first in the workout, while you are fresh.') }
    if (x === lead && tired && x !== 'food') out.notes.push('One set less for the first two weeks, so you can recover.');
    if (x === 'food') out.notes.push('The goal is to match your best, not beat it, while you eat less.');
    if (x === 'sleep') out.notes.push('Go to bed 30 minutes earlier on the nights before it.');
  }
  return out;
}

/**
 * Where a running fix stands. log: liftLog() of its lift. Read from the workouts themselves, so undoing or deleting one just works.
 * Returns { i: the step to do next (steps.length when all are done), light: true when today should be the lighter day, last }.
 */
function fixDay(fix, log, now = Date.now()) {
  const at = +new Date(fix.at), mine = log.filter(s => s.t >= at && s.fx != null), last = mine.at(-1);
  let i = mine.length ? Math.max(...mine.map(s => s.fx)) + 1 : 0;
  const days = last ? (now - last.t) / D1 : Infinity;
  if (last && days > 16 && i > 0 && i < fix.steps.length) i--; // away for a while: that step again
  return { i, light: i > 0 && i < fix.steps.length && days < 4.5, last: last?.t || null };
}
// Did it work? The best session since the fix began against the old best. Returns null, or { ok, w, r }.
function verdict(fix, log) {
  const mine = log.filter(s => s.t >= +new Date(fix.at) && !s.soft && s.w > 0);
  const good = mine.filter(s => (fix.clue === 'ready' ? s.w >= fix.goal.w && s.best >= fix.goal.r : fix.clue === 'food' ? s.w > fix.rec.w || (s.w === fix.rec.w && s.best >= fix.rec.r) : beats(s, fix.rec)));
  const pick = l => l.reduce((a, b) => (!a || b.e1 > a.e1 ? b : a), null), b = pick(good) || pick(mine.filter(s => s.w >= fix.rec.w)) || pick(mine);
  return b ? { ok: good.length > 0, w: b.w, r: b.best } : null;
}

if (typeof module !== 'undefined') module.exports = { liftLog, stall, stuckLifts, solve, fixFor, fixDay, verdict, beats, est1, WEIGHT, part };
