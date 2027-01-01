// Say it: "my shoulder's sore and I have 25 minutes" becomes a changed workout.
// Words turn into a few fixed fields (on the phone here, or by Claude on the server for signed-in accounts
// that have it on). The rules below then pick the exercises, so nobody can invent one or a weight.
// Pure functions (no DOM, no storage), so say.test.js can run them in Node.
if (typeof module !== 'undefined') Object.assign(globalThis, require('./plan.js'), require('./coach.js'), require('./gym.js'));

const JOINTS = { shoulder: 'shoulder', elbow: 'elbow', wrist: 'wrist', back: 'lower back', knee: 'knee' };
// Where you are today: null = as usual. gear: what that place has; home and quiet use what you have at home.
const PLACES = {
  gym: { label: 'My gym' }, hotel: { label: 'Hotel gym', gear: { equip: 'db', kit: ['bench', 'incline'] }, note: 'Dumbbells and a bench' },
  home: { label: 'Home' }, quiet: { label: 'Quiet home' }, none: { label: 'No equipment', gear: { equip: 'bw', kit: [] }, note: 'Bodyweight only' },
  here: { label: 'This gym' }, // a gym you photographed or ticked off: the fields carry its list (have) and name (gym)
};
const emptySay = () => ({ sore: [], swap: [], drop: [] });
const isPlain = c => !c || !(c.sore?.length || c.swap?.length || c.drop?.length || c.min || c.place || c.dbMax || c.tired || c.rack);

// --- reading words on the phone ---
// These never wait for an answer from anywhere, and nothing can turn them off.
const RED_CHEST = /\bchest\s+(is\s+|feels\s+)?(pains?|pressure|tight(ness)?|hurt(s|ing)?)\b|(pains?|pressure|tightness) (in|on|across) (my |the )?chest|can(no|')?t (breathe|catch my breath)|short(ness)? of breath|trouble breathing/i;
const RED_INJURY = /\b(popped|heard a pop|felt a pop|snapped|tore|torn|numb(ness)?|tingl\w+|dislocat\w+|swollen|swelling|faint(ed|ing)?|dizzy|blacked out|(sharp|stabbing|shooting|severe|sudden) pains?|can(no|')?t (lift|move|raise|bend|straighten) (my|it|the))\b/i;
const redFlag = t => (RED_CHEST.test(t) ? 'chest' : RED_INJURY.test(t) ? 'injury' : null);

const BAD = /\b(sore|hurts?|hurting|kill(s|ing)|aches?|aching|achy|tender|tweak\w*|stiff|bother\w*|pains?|cranky|acting up|bad|tight|iffy|messed up)\b/i;
const FINE = /\b(fine|ok(ay)?|better|good|healed|no longer|not (sore|hurting)|doesn'?t hurt)\b/i;
const JOINT_RE = { shoulder: /\b(shoulders?|delts?|rotator)\b/i, elbow: /\belbows?\b/i, wrist: /\bwrists?\b/i, back: /\b(low(er)? )?back\b/i, knee: /\bknees?\b/i };
const WORDNUM = { ten: 10, fifteen: 15, twenty: 20, 'twenty-five': 25, 'twenty five': 25, thirty: 30, forty: 40, 'forty-five': 45, 'forty five': 45, sixty: 60 };

// Reads one message on top of what is already set. names: today's exercises, for "skip the lunges".
// Returns the new fields, plus stop when a red-flag word means no workout at all.
function hear(text, now = emptySay(), names = []) {
  const t = String(text || '').replace(/[’‘]/g, "'"), out = structuredClone({ ...emptySay(), ...now });
  const stop = redFlag(t);
  if (stop) return { ...out, stop };
  // Each part of the sentence speaks for itself: "knee is fine but my elbow hurts".
  // "anything but curls" and "sick of curls" ask for a swap.
  const parts = t.replace(/\b(any|every)thing (but|except|other than)\b/gi, 'swap').replace(/\b(sick|tired|bored) (of|with)\b/gi, 'swap');
  for (const part of parts.split(/[.,;!?]|\bbut\b|\band\b|\bthough\b/i)) {
    for (const [j, re] of Object.entries(JOINT_RE)) {
      if (!re.test(part) || (j === 'back' && /\bback (to|on|at|from|in)\b|\bcome back\b|\bback off\b/i.test(part))) continue;
      const bad = BAD.test(part.replace(/\bnot (that )?(sore|bad|hurting)\b|\bno pains?\b|\bdoesn'?t hurt\b|\bno longer \w+/gi, ''));
      if (bad) { if (!out.sore.includes(j)) out.sore.push(j) } else if (FINE.test(part)) out.sore = out.sore.filter(x => x !== j);
    }
    // "skip lunges", "no deadlifts today", "swap the curls": matched on the words of today's names.
    const m = /\b(skip|drop|leave out|no more|without|no|hate|swap|replace|change|instead of|don'?t (want|feel like))\b\s+(?:to do\s+|doing\s+|the\s+|my\s+|any\s+|out\s+)*([a-z' -]{3,40})/i.exec(part);
    if (m) names.forEach((n, i) => {
      const said = m[3].toLowerCase().replace(/\b(today|please|exercise|exercises|this time)\b/g, '').split(/[^a-z]+/).map(w => w.replace(/(es|s)$/, '')).filter(w => w.length > 2);
      const words = n.toLowerCase().split(/[^a-z]+/).map(w => w.replace(/(es|s)$/, ''));
      if (!said.length || !said.every(w => words.includes(w) || words.includes(w + 'e'))) return;
      const k = /^(skip|drop|leave|no|without)/i.test(m[1]) ? 'drop' : 'swap';
      if (!out[k].includes(i)) out[k].push(i);
    });
  }
  // "leave the bar", "the rack is taken", "someone's on the bench"
  if (/\b(rack|barbell|bench|smith)\b.{0,24}\b(taken|busy|full|in use|occupied)\b|\b(taken|busy|hogging|camped|on|in|using)\b.{0,14}\b(the|that) (rack|bench|barbell)\b/i.test(t) && !/\b(free|open) now\b/i.test(t)) out.rack = true;
  const m = /(\d{1,3})\s*-?\s*(?:min|mins|minutes?)\b/i.exec(t), w = /\b(ten|fifteen|twenty[- ]five|twenty|thirty|forty[- ]five|forty|sixty) (?:min|mins|minutes)\b/i.exec(t);
  if (m) out.min = +m[1];
  else if (w) out.min = WORDNUM[w[1].toLowerCase()];
  else if (/\bhalf (an |a )?hour\b/i.test(t)) out.min = 30;
  else if (/\b(an|one|1) hour\b/i.test(t)) out.min = 60;
  else if (/\bin a (hurry|rush)\b|\bshort on time\b|\bquick (one|workout)\b|\bnot much time\b/i.test(t)) out.min = 25;
  if (/\bhotel\b|\b(only|just) (have |got )?(some )?dumbbells\b|\bdumbbells only\b/i.test(t)) out.place = 'hotel';
  else if (/\b(no|without|zero|any) (equipment|gear|weights)\b|\bbody ?weight only\b|\b(park|outside)\b/i.test(t)) out.place = 'none';
  else if (/\b(quiet|neighbou?rs?|don'?t wake|baby('s| is) (asleep|sleeping))\b/i.test(t)) out.place = 'quiet';
  else if (/\b(at|from) home\b|\bhome workout\b|\bliving room\b/i.test(t)) out.place = 'home';
  else if (/\b(at|in) (the|my) gym\b/i.test(t)) out.place = 'gym';
  if (out.place !== 'here') { delete out.have; delete out.gym }
  const top = /(?:up to|max(?:es|ing)?(?: out)?(?: at| of)?|heaviest (?:is|one is|are)|only go(?:es)? to|stops? at)\s*(\d{2,3})(?!\s*-?\s*min)/i.exec(t);
  if (top) out.dbMax = +top[1];
  if (/\b(tired(?! of)|exhausted|(barely |hardly |only )?slept (like |only |about )?(\w+ )?(hours?|badly)|no sleep|bad sleep|hung ?over|jet ?lag(ged)?|wiped|drained|low energy|under the weather|getting over a cold|(go|take it) easy|light day|deload)\b/i.test(t)) out.tired = true;
  else if (/\bfeel(ing)? (great|strong|good|fresh)\b/i.test(t)) delete out.tired;
  return cleanSay(out, names.length);
}

// Only values from the fixed lists get through, whoever they came from. n: how many exercises today has.
function cleanSay(o, n = 0) {
  const arr = v => (Array.isArray(v) ? v : []), idx = v => [...new Set(arr(v).filter(i => Number.isInteger(i) && i >= 0 && i < n))];
  const out = { sore: [...new Set(arr(o?.sore).filter(j => Object.hasOwn(JOINTS, j)))], drop: idx(o?.drop) };
  out.swap = idx(o?.swap).filter(i => !out.drop.includes(i));
  if (Number.isFinite(o?.min) && o.min > 0) out.min = Math.min(120, Math.max(10, Math.round(o.min)));
  if (typeof o?.place === 'string' && Object.hasOwn(PLACES, o.place)) out.place = o.place;
  if (Number.isFinite(o?.dbMax) && o.dbMax >= 5 && o.dbMax <= 200) out.dbMax = Math.max(5, Math.round(o.dbMax / 5) * 5);
  if (out.place === 'here') {
    if (Array.isArray(o.have)) out.have = cleanHave(o.have); else delete out.place;
    if (out.have && typeof o.gym === 'string' && o.gym.trim()) out.gym = o.gym.trim().slice(0, 30);
  }
  if (o?.tired === true) out.tired = true;
  if (o?.rack === true) out.rack = true;
  if (o?.stop === 'injury' || o?.stop === 'chest') out.stop = o.stop;
  return out;
}

// --- which joints an exercise loads ---
// Read from its name, muscles and equipment, so it covers the whole library. On the careful side.
const EASY_ON = {
  // Kept even though the general rule below would catch them.
  shoulder: /floor press|incline push|face pull|rear|reverse|pushdown|kickback|external rotation|leg|calf|hip|glute|close-grip front lat|straight-arm pulldown/i,
  back: /one-arm|incline row|seated cable|lying t-bar|leg curl|leg extension|bridge|hip thrust|seated|bench press|lying|inverted|pulldown/i,
  knee: /bridge|hip thrust|calf|calves|curl|deadlift|good morning|kickback|stretch/i,
};
function loads(e) {
  const n = e?.n || '', m = e?.m || [], k = kindOf(e), out = new Set();
  const has = (...x) => x.some(y => m.includes(y));
  if (!EASY_ON.shoulder.test(n) && ((has('chest', 'shoulders', 'triceps') && /press|push.?up|\bdips?\b|fly|flye|crossover|raise|arnold|military|overhead|handstand|snatch|jerk|clean|upright|pullover|butterfly|triceps? extension/i.test(n))
    || /pull.?up|chin.?up|pullover|snatch|jerk|behind (the )?(neck|head)|wide-grip lat|hanging/i.test(n))) out.add('shoulder');
  if (has('triceps') && !/floor press/i.test(n) || has('biceps', 'forearms') || /curl|chin.?up|pull.?up|close.?grip/i.test(n) && !/leg|hamstring/i.test(n)) out.add('elbow');
  if ((k === 'bar' || k === 'ez') && /press|curl|clean|snatch|jerk|skull|row/i.test(n) || /push.?up|handstand|mountain climber|\bdips?\b|burpee|ab roller/i.test(n)) out.add('wrist');
  if (!EASY_ON.back.test(n) && (has('lower back') || /deadlift|good morning|bent.?over|t-bar|romanian|stiff|rack pull|swing|superman|hyperextension|russian twist|sit-?up|ab roller|hanging leg/i.test(n)
    || (k === 'bar' || /smith/i.test(n)) && /squat|lunge|military|standing/i.test(n) || /dumbbell squat|hack squat|standing (military|dumbbell) press|leg press/i.test(n))) out.add('back');
  if (!EASY_ON.knee.test(n) && (has('quadriceps') || /squat|lunge|step.?up|leg press|jump|stair|sprint|skipping|mountain climber|star jump|burpee/i.test(n))) out.add('knee');
  return out;
}
// When nothing for the same job is kind to a sore joint, these keep the area working.
const GENTLE = {
  shoulder: { shoulders: ['Face_Pull', 'Reverse_Machine_Flyes', 'Reverse_Flyes'], lats: ['Close-Grip_Front_Lat_Pulldown', 'Seated_Cable_Rows', 'One-Arm_Dumbbell_Row'] },
  back: { 'lower back': ['Barbell_Hip_Thrust', 'Butt_Lift_Bridge'], hamstrings: ['Lying_Leg_Curls', 'Seated_Leg_Curl', 'Butt_Lift_Bridge'], quadriceps: ['Leg_Extensions', 'Split_Squats'], shoulders: ['Seated_Dumbbell_Press', 'Machine_Shoulder_Military_Press'] },
  knee: { quadriceps: ['Barbell_Hip_Thrust', 'Butt_Lift_Bridge', 'Single_Leg_Glute_Bridge'] },
};
const WHY_KIND = [[/floor press/i, 'The floor stops your elbows early, so your shoulders skip the deep stretch.'], [/face pull|rear|reverse/i, 'Light work for the back of your shoulders, nothing overhead.'],
  [/incline push/i, 'Hands raised takes weight off your shoulders. Stop short of any ache.'], [/one-arm/i, 'One hand on the bench holds your back still.'], [/bridge|hip thrust/i, 'Works your hips without bending deep at the knee or loading your back.'],
  [/seated|lying/i, 'You are supported, so your lower back does less.']];

const timed = x => /sec|min/.test(x.t?.r || '');
// Minutes an exercise takes: per set what yours usually take (learn.js), else 2.5, or what a timed target says.
function minutesOf(x, s = x.t?.s || 3, per = 2.5) {
  const r = x.t?.r || '', n = +(/\d+/.exec(r.replace(/^\d+\s*×\s*/, ''))?.[0] || 0);
  if (/min/.test(r)) return s * n;
  return /sec/.test(r) ? s * (/×/.test(r) ? 4 : 1) : s * per;
}
const roundMin = m => (m ? Math.max(5, Math.round(m / 5) * 5) : 0);
const say1 = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] || '');

/**
 * Fits the day to what you said.
 * base: the planned exercises [{ id, n, t }], c: the fields above.
 * done: sets already logged, by place in base. Logged work is never taken away.
 * io: { find(id), swaps(id, inUse): ids that do the same job here, best first,
 *       why(id): why it can't be done here ('' when it can), weight(id, t): today's suggested lbs, known(id): done before, per: your minutes a set }
 * Returns { rows, min, was, cut }: one row per planned exercise, minutes left, minutes planned, and the first exercise time ran out for
 * (not one that loads what is sore: that should wait).
 */
function fitDay(base, c, io, done = {}) {
  const sore = c.sore || [], rows = [], used = new Set();
  base.forEach((x, i) => { if (done[i]) used.add(done[i].id) });
  const bad = id => { const l = loads(io.find(id)); return sore.filter(j => l.has(j)) };
  // Planned exercises that still work today keep their place, so a swap reaches for them last.
  const staying = new Set(base.filter((x, i) => !done[i] && !c.drop?.includes(i) && !c.swap?.includes(i) && !bad(x.id).length && !io.why(x.id)).map(x => x.id));
  // Half-done exercises come first in the time you have left.
  let left = c.min || Infinity;
  const cost = (x, s) => minutesOf(x, s, io.per);
  base.forEach((x, i) => { const d = done[i]; if (d && !bad(d.id).length && !c.drop?.includes(i)) left -= cost(x, Math.max(0, (x.t?.s || d.sets) - d.sets)) });

  base.forEach((x, i) => {
    const was = { id: x.id, n: x.n }, d = done[i], row = { i, was, t: x.t };
    if (d) {
      const more = Math.max(0, (x.t?.s || d.sets) - d.sets), hurt = bad(d.id);
      const why = !more ? '' : c.drop?.includes(i) ? 'You asked to skip the rest.' : hurt.length ? `The rest would load your sore ${JOINTS[hurt[0]]}.` : '';
      return rows.push({ ...row, id: d.id, n: d.n, left: why ? 0 : more, state: why ? 'ended' : 'kept', why });
    }
    const out = (cause, why) => rows.push({ ...row, state: 'out', cause, why });
    if (c.drop?.includes(i)) return out('asked', 'Skipped, as you asked.');
    const hurts = bad(x.id), noGear = io.why(x.id), change = c.swap?.includes(i);
    let id = x.id, why = '', t = x.t, ease = 1;
    if (hurts.length || noGear || change || used.has(id)) {
      const e = io.find(x.id), extra = hurts.flatMap(j => (e?.m || []).flatMap(m => GENTLE[j]?.[m] || []));
      const ok = y => y !== x.id && !used.has(y) && io.find(y) && !io.why(y) && !bad(y).length;
      // The same movement first, then the same muscles; within each, ones you know (io.swaps' own order).
      const own = patternsOf(x.id), far = y => (staying.has(y) ? 2 : 0) + (patternsOf(y).some(p => own.includes(p)) ? 0 : 1);
      const list = io.swaps(x.id, used).filter(ok), best = Math.min(...list.map(far));
      id = list.find(y => far(y) === best) || extra.find(ok);
      if (!id && change && !hurts.length && !noGear) id = x.id;
      if (!id) return hurts.length ? out('sore', `Loads your sore ${JOINTS[hurts[0]]}, so it sits out until that's better.`) : out('gear', `${noGear || 'No close swap'}, and nothing close to it works here.`);
      const e2 = io.find(id);
      why = hurts.length ? WHY_KIND.find(([re]) => re.test(e2.n))?.[1] || `Easier on your ${JOINTS[hurts[0]]}.` : noGear ? `${noGear}. This does the same job.` : id === x.id ? 'No close swap for this one.' : 'Swapped, as you asked.';
      // A small lift standing in for a big one gets more, lighter reps.
      if (t && !timed(x) && isSmall(e2) && !isSmall(e)) t = { ...t, r: '12–15' };
      if (hurts.length && io.known(id)) { ease = .8; why += ' 20% lighter for now.' }
    }
    const e = io.find(id), press = /press/i.test(e?.n || '') && !isLower(e);
    if (sore.includes('elbow') && press) { ease *= .9; why = `${why ? why + ' ' : ''}A bit lighter, because pressing bends that elbow too.` }
    if (!timed({ t }) && c.tired && !isSmall(e)) ease *= .9;
    // Time: big lifts sit first, so what falls off the end matters least.
    let s = t?.s || 0;
    if (s > 2 && c.tired && !timed({ t })) s--;
    const each = cost({ t }, 1), fit = Math.floor((left + .01) / each), want = s || 3;
    if (fit < Math.min(want, 2) && rows.some(r => r.id)) return out('time', 'No time for this one today.');
    const cut = fit < want;
    if (cut) s = Math.max(1, fit);
    left -= cost({ t }, s || want); used.add(id);
    const notes = [];
    if (c.tired && !timed({ t })) notes.push(cut || (t?.s || 0) <= 2 ? (ease < 1 ? 'A bit lighter' : '') : ease < 1 ? 'A bit lighter and one set less' : 'One set less');
    if (cut) notes.push(`${s} ${s === 1 ? 'set' : 'sets'} instead of ${want} to fit the time`);
    // A rack of dumbbells that stops short: same weight as the biggest pair, more reps.
    let cap = 0;
    if (c.dbMax && kindOf(e) === 'db' && !timed({ t })) {
      const w = io.weight(id, t) * ease;
      if (w > c.dbMax) { cap = c.dbMax; ease = 1; if (t) t = { ...t, r: '12–15' }; notes.push(`The dumbbells stop at ${cap}, so more reps`) }
    }
    if (notes.filter(Boolean).length) why = `${why ? why + ' ' : ''}${notes.filter(Boolean).join('. ')}.`;
    rows.push({ ...row, id, n: id === x.id ? x.n : e.n, t: t && s !== t.s ? { ...t, s } : t, ...(ease < 1 ? { ease } : {}), ...(cap ? { cap } : {}),
      state: id !== x.id ? 'swap' : why ? 'eased' : 'same', why });
  });
  const min = rows.reduce((n, r) => n + (r.state === 'out' || r.state === 'ended' ? 0 : r.state === 'kept' ? cost(base[r.i], r.left) : cost({ t: r.t }, r.t?.s || 3)), 0);
  const was = base.reduce((n, x, i) => n + (done[i] ? cost(x, Math.max(0, (x.t?.s || done[i].sets) - done[i].sets)) : cost(x)), 0);
  return { rows, min: roundMin(min), was: roundMin(was), cut: rows.find(r => r.cause === 'time' && !bad(r.was.id).length) || null };
}

// One plain line on what changed.
function sayLine(fit, c) {
  const n = k => fit.rows.filter(r => r.state === k).length, sw = n('swap'), out = n('out'), bits = [];
  if (!fit.rows.some(r => r.id && r.state !== 'ended' && (r.state !== 'kept' || r.left))) return 'Nothing left today is kind to that. Rest, or start a different routine.';
  if (sw) bits.push(`${sw} swapped`);
  if (out) bits.push(`${out} left out`);
  if (!bits.length && n('eased')) return c.tired ? 'Same workout, lighter. An easy day still counts.' : 'Same exercises, trimmed to fit.';
  if (!bits.length) return c.sore?.length ? `Nothing left today loads your ${say1(c.sore.map(j => JOINTS[j]))}, so it stays as planned.` : 'It already fits, so nothing changes.';
  return `${bits.join(', ')}.${c.tired ? ' An easy day still counts.' : ''}`;
}
// The chips under "Rep heard": [key, label].
function sayChips(c, names = []) {
  return [...(c.sore || []).map(j => ['sore:' + j, `Sore ${JOINTS[j]}`]), ...(c.min ? [['min', `${c.min} minutes`]] : []),
    ...(c.place ? [['place', c.gym || PLACES[c.place].label]] : []), ...(c.dbMax ? [['dbMax', `Dumbbells to ${c.dbMax}`]] : []),
    ...(c.tired ? [['tired', 'Low energy']] : []), ...(c.rack ? [['rack', 'Rack is taken']] : []),
    ...(c.swap || []).map(i => ['swap:' + i, `Swap ${names[i]}`]), ...(c.drop || []).map(i => ['drop:' + i, `Skip ${names[i]}`])];
}
function unsay(c, key) {
  const [k, v] = key.split(':'), out = structuredClone(c);
  if (v !== undefined) out[k] = out[k].filter(x => String(x) !== v); else delete out[k];
  if (k === 'place') for (const x of ['dbMax', 'have', 'gym']) delete out[x];
  return out;
}

if (typeof module !== 'undefined') module.exports = { hear, cleanSay, redFlag, loads, fitDay, sayLine, sayChips, unsay, emptySay, isPlain, minutesOf, roundMin, JOINTS, PLACES, GENTLE };
