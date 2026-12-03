const IMG = 'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises/';
// RepDB's license allows in-app use but not republishing, so it's loaded from their repo rather than copied into ours.
const REPDB = 'https://cdn.jsdelivr.net/gh/sergei-argutin/exercise-dataset@main/';
const REPDB_MUSCLE = [[/abdom|oblique/, 'abdominals'], [/hamstring/, 'hamstrings'], [/quad|hip_flexor/, 'quadriceps'],
  [/latissimus/, 'lats'], [/pectoral|serratus/, 'chest'], [/deltoid|rotator/, 'shoulders'], [/triceps/, 'triceps'],
  [/erector/, 'lower back'], [/adductor/, 'adductors'], [/abductor/, 'abductors'], [/gastroc|soleus|tibialis/, 'calves'],
  [/glute/, 'glutes'], [/biceps|brachi/, 'biceps'], [/rhomboid/, 'middle back'], [/trapez/, 'traps'], [/forearm|wrist/, 'forearms'], [/neck/, 'neck']];
const fromRepdb = x => ({
  id: 'repdb-' + x.id, n: x.name_en || '', e: (x.equipment || 'body only').replace(/_/g, ' '), s: x.instructions_en || [],
  m: [...new Set((x.primary_muscles || []).map(m => REPDB_MUSCLE.find(([re]) => re.test(m))?.[1]).filter(Boolean))],
  i: [x.images?.flat?.start, x.images?.flat?.peak].filter(Boolean).map(p => REPDB + p),
});
const GROUPS = {
  All: null,
  Chest: ['chest'],
  Back: ['lats', 'middle back', 'lower back', 'traps'],
  Legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
  Shoulders: ['shoulders', 'neck'],
  Arms: ['biceps', 'triceps', 'forearms'],
  Core: ['abdominals'],
};
// Common lifts float to the top of every tab; the rest stay alphabetical.
const POPULAR = ['Barbell_Bench_Press_-_Medium_Grip', 'Barbell_Squat', 'Barbell_Deadlift', 'Pullups', 'Standing_Military_Press',
  'Bent_Over_Barbell_Row', 'Dumbbell_Bench_Press', 'Incline_Dumbbell_Press', 'Wide-Grip_Lat_Pulldown', 'Leg_Press',
  'Romanian_Deadlift', 'Dumbbell_Shoulder_Press', 'Dumbbell_Bicep_Curl', 'Barbell_Curl', 'Alternate_Hammer_Curl',
  'Triceps_Pushdown', 'Dips_-_Chest_Version', 'Seated_Cable_Rows', 'Lying_Leg_Curls', 'Leg_Extensions',
  'Side_Lateral_Raise', 'Face_Pull', 'Barbell_Hip_Thrust', 'Barbell_Walking_Lunge', 'Standing_Calf_Raises',
  'Chin-Up', 'Pushups', 'Plank', 'Hanging_Leg_Raise', 'Crunches'];
const rank = id => { const i = POPULAR.indexOf(id); return i < 0 ? POPULAR.length : i };

const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
let EX = [], byId = new Map(), tab = 'All', query = '', flash = null, draft = null, pickFor = 'workout', selDay = null, quiz = null;

const db = (() => { try { return JSON.parse(localStorage.getItem('rep')) } catch { return null } })()
  || { workouts: [], active: null, custom: [] };
db.routines ||= [];
db.custom ||= [];
// The plan quiz never opens by itself; Home offers it, and an unfinished one resumes where it was left.
quiz = db.quiz || null;
let view = db.active ? 'workout' : 'home';

// iOS can lose a Home Screen app's last localStorage writes when the app is closed right after,
// so every save is mirrored to IndexedDB, and whichever copy is newer wins at launch.
const idb = (() => {
  let conn;
  const open = () => conn ||= new Promise((res, rej) => {
    const r = indexedDB.open('rep', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const run = (mode, fn) => open().then(d => new Promise((res, rej) => {
    const t = d.transaction('kv', mode), req = fn(t.objectStore('kv'));
    t.oncomplete = () => res(req.result);
    t.onerror = t.onabort = () => rej(t.error);
  }));
  return { get: () => run('readonly', s => s.get('db')), put: json => run('readwrite', s => s.put(json, 'db')) };
})();

function save() {
  db.saved = Date.now();
  const json = JSON.stringify(db);
  idb.put(json).catch(() => {});
  try { localStorage.setItem('rep', json) }
  catch { alert("Couldn't save. Storage for Rep on this phone is full.") }
}

function restore() {
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear Rep's data to free space
  idb.get().then(json => {
    const copy = json && JSON.parse(json);
    if (!copy) return idb.put(JSON.stringify(db)); // first launch of this version: start the mirror
    if ((copy.saved || 0) <= (db.saved || 0)) return;
    for (const k of Object.keys(db)) delete db[k];
    Object.assign(db, copy);
    db.routines ||= []; db.custom ||= [];
    quiz = db.quiz || null;
    try { localStorage.setItem('rep', json) } catch {}
    if (view === 'home') { view = db.active ? 'workout' : 'home'; render() }
  }).catch(() => {});
}

// --- helpers ---
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const find = id => byId.get(id) || db.custom.find(e => e.id === id);
const lbs = w => (w > 0 ? String(w) : 'BW');
const day = (iso, long) => new Date(iso).toLocaleDateString(undefined, long
  ? { weekday: 'long', month: 'long', day: 'numeric' }
  : { weekday: 'short', month: 'short', day: 'numeric' });
const time = iso => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function dur(a, b = Date.now()) {
  const m = Math.max(1, Math.round((new Date(b) - new Date(a)) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
const DAYS = [1, 2, 3, 4, 5, 6, 0]; // Mon first; numbers match Date.getDay()
const dayName = d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d];
const daysText = days => days.length ? DAYS.filter(d => days.includes(d)).map(dayName).join(', ') : 'No days set';
const dayKey = d => new Date(d).toLocaleDateString('en-CA'); // local YYYY-MM-DD
const monday = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x };
const tgt = t => (t.s > 1 ? `${t.s} × ${t.r}` : t.r);
const topSet = x => x.sets.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.r > a.r) ? b : a));
const setCount = w => w.ex.reduce((n, x) => n + x.sets.length, 0);
const lastTime = id => db.workouts.find(w => w.ex.some(x => x.id === id))?.ex.find(x => x.id === id);
const pic = (p, attrs = '') => `<img src="${p.startsWith('http') ? p : IMG + p}"${p.includes('wger.de') ? '' : ' crossorigin="anonymous"'} ${attrs}>`;
const thumb = e => e?.i?.length
  ? pic(e.i[0], 'loading="lazy" alt=""')
  : `<div class="ph">${esc((e?.n || '?')[0])}</div>`;

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}

// --- views ---
const longDay = d => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d];
// The first routine scheduled after today, and how many days away it is.
function nextUp() {
  const wd = new Date().getDay();
  for (let k = 1; k <= 7; k++) {
    const r = db.routines.find(r => r.days.includes((wd + k) % 7));
    if (r) return { r, k };
  }
  return null;
}

function home() {
  const a = db.active, today = dayKey(Date.now());
  const due = a ? [] : db.routines.filter(r => r.days.includes(new Date().getDay()));
  const doneToday = r => db.workouts.some(w => w.name === r.name && dayKey(w.start) === today);
  const todo = due.filter(r => !doneToday(r)), done = due.filter(doneToday);
  const next = !a && !due.length ? nextUp() : null;
  const steps = QUIZ.length + 2;
  let top;
  if (a) top = `<button class="go" data-act="start">Resume workout<small>${a.name ? `${esc(a.name)}, started` : 'Started'} ${time(a.start)}</small></button>`;
  else if (todo.length || done.length) top = todo.map(r => `<button class="go" data-act="run" data-id="${r.id}">Today: ${esc(r.name)}<small>${r.ex.length} exercises</small></button>`).join('')
    + done.map(r => `<p class="done-note"><i class="tick on" aria-hidden="true"></i>${esc(r.name)} done today</p>`).join('')
    + `<button class="ghost" data-act="start">Start empty workout</button>`;
  else if (next) top = `<p class="sub today-note">Nothing scheduled today.</p>
    <button class="go" data-act="run" data-id="${next.r.id}">Next: ${esc(next.r.name)}<small>${next.k === 1 ? 'Tomorrow' : longDay((new Date().getDay() + next.k) % 7)}, ${next.r.ex.length} exercises. Tap to do it now.</small></button>
    <button class="ghost" data-act="start">Start empty workout</button>`;
  else top = `<button class="go" data-act="start">Start workout</button>
    <button class="ghost setup" data-act="quiz">${db.quiz
      ? `Finish setting up your week<small>Step ${db.quiz.step + 1} of ${steps}, picks up where you left off</small>`
      : 'Set up your week<small>Pick your gym days and get a plan</small>'}</button>`;
  return `
  <header class="bar"><h1 class="mark">Rep</h1></header>
  ${top}
  <h2 class="sec">Routines</h2>
  ${db.routines.length ? `<ul class="hist">${db.routines.map(r => `
    <li><button data-act="routine" data-id="${r.id}">
      <span class="d">${esc(r.name)}</span>
      <span class="names">${daysText(r.days)}</span>
      <span class="stat"><b>${r.ex.length}</b>exercises</span>
    </button></li>`).join('')}</ul>` : ''}
  <button class="add-ex" data-act="new-routine">+ New routine</button>
  ${db.routines.length ? `<button class="link" data-act="quiz">${db.quiz ? 'Finish your recommended plan' : 'Get a recommended plan'}</button>` : ''}
  <p class="credits">Exercise data by <a href="https://repdb.co">RepDB (repdb.co)</a>, <a href="https://wger.de">wger.de</a>
    (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>) and <a href="https://github.com/yuhonas/free-exercise-db">free-exercise-db</a>.</p>
  ${tabbar()}`;
}

function tabbar() {
  const tab = (v, label, icon) => `<button data-act="nav" data-v="${v}"${view === v ? ' aria-current="page"' : ''}>
    <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}</button>`;
  return `<nav class="tabbar">
    ${tab('home', 'Home', '<path d="M4 10.5 12 4l8 6.5V20h-5v-6H9v6H4z"/>')}
    ${tab('history', 'History', '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>')}
  </nav>`;
}

// Week strip: swipe sideways between weeks (CSS scroll-snap), tap a day to see its workouts.
function history() {
  const today = dayKey(Date.now());
  selDay ||= db.workouts.length ? dayKey(db.workouts[0].start) : today;
  const done = new Set(db.workouts.map(w => dayKey(w.start)));
  const last = monday(Date.now()), first = monday(db.workouts.at(-1)?.start ?? Date.now());
  const start = new Date(Math.min(first, new Date(last).setDate(last.getDate() - 7 * 7))); // at least 8 weeks
  const weeks = [];
  for (const w = new Date(start); w <= last; w.setDate(w.getDate() + 7)) weeks.push(new Date(w));
  const month = d => d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const sel = new Date(selDay + 'T12:00');
  const list = db.workouts.map((w, i) => [w, i]).filter(([w]) => dayKey(w.start) === selDay);
  return `
  <header class="bar"><h1 class="mark">History</h1></header>
  <h2 class="sec" id="month">${month(sel)}</h2>
  <div class="strip" id="strip">${weeks.map(m => {
    const thu = new Date(m); thu.setDate(m.getDate() + 3);
    return `<div class="week" data-m="${month(thu)}">${[0, 1, 2, 3, 4, 5, 6].map(n => {
      const d = new Date(m); d.setDate(m.getDate() + n);
      const k = dayKey(d);
      return `<button data-act="sel" data-k="${k}" aria-pressed="${k === selDay}"${k === today ? ' class="today"' : ''}${k > today ? ' disabled' : ''}
        aria-label="${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${done.has(k) ? ', workout logged' : ''}">
        <small>${dayName(d.getDay())}</small><b>${d.getDate()}</b><i${done.has(k) ? ' class="dot"' : ''}></i></button>`;
    }).join('')}</div>`;
  }).join('')}</div>
  <h2 class="sec">${selDay === today ? 'Today' : day(sel, true)}</h2>
  ${list.length ? list.map(([w, i]) => `<section class="day-w">
    <h3>${esc(w.name || 'Workout')}</h3>
    <p class="sub">${time(w.start)}, ${dur(w.start, w.end)}, ${setCount(w)} sets</p>
    ${pexList(w)}
    <button class="txt danger" data-act="del-past" data-i="${i}">Delete workout</button>
  </section>`).join('') : '<p class="empty">No workout logged.</p>'}
  ${tabbar()}`;
}

function pexList(w) {
  return w.ex.map(x => {
    const top = topSet(x);
    return `<details class="pex">
      <summary>
        <span class="thumb">${thumb(find(x.id))}</span>
        <span><b>${esc(x.n)}</b><small>${x.sets.length} ${x.sets.length === 1 ? 'set' : 'sets'}, top ${lbs(top.w)} × ${top.r}</small></span>
      </summary>
      ${setRows(x)}
      <button class="txt pg-link" data-act="info" data-id="${esc(x.id)}">See progress ›</button>
    </details>`;
  }).join('');
}

function setRows(x) {
  return `<ol class="sets">${x.sets.map((s, j) => `
    <li><span class="n">${j + 1}</span><b>${lbs(s.w)}</b><small>${s.w > 0 ? 'lbs' : ''}</small><i>×</i><b>${s.r}</b><small>${unit(x)}</small></li>`).join('')}</ol>`;
}

// Timed targets ("30 sec", "10–15 min") log their number in that unit instead of reps.
const unit = x => (/min/.test(x.t?.r) ? 'min' : /sec/.test(x.t?.r) ? 'sec' : 'reps');
// goal 0 = no target (empty workout): one set marks it done, but the form stays open for more.
const goal = x => (x.t?.s ? x.t.s + (x.more || 0) : 0);
const isDone = x => (goal(x) ? x.sets.length >= goal(x) : x.sets.length > 0);
const restLeft = () => Math.max(0, Math.ceil((db.active?.rest - Date.now()) / 1000)) || 0;
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const nextEx = i => {
  const ex = db.active.ex, after = ex.findIndex((x, j) => j > i && !isDone(x));
  return after >= 0 ? after : ex.findIndex((x, j) => j !== i && !isDone(x));
};

function restCard(tag = 'div') {
  const left = restLeft(), total = db.active.restTotal || left;
  return `<${tag} class="rest" role="timer" aria-label="Rest">
    <small>Rest</small><b id="rest">${mmss(left)}</b>
    <span class="rbar"><i id="restbar" style="width:${left / total * 100}%"></i></span>
    <span class="rest-btns">
      <button data-act="rest" data-d="-15">−15s</button><button data-act="rest" data-d="15">+15s</button><button data-act="rest" data-d="0">Skip</button>
    </span>
  </${tag}>`;
}

function stepper(name, val, d, label) {
  return `<div><span>${label}</span><div class="num">
    <button type="button" data-act="bump" data-d="-${d}" aria-label="Less">−</button>
    <input name="${name}" inputmode="${name === 'w' ? 'decimal' : 'numeric'}" pattern="${name === 'w' ? '\\d*\\.?\\d*' : '[1-9]\\d*'}"${name === 'r' ? ' required' : ''}
      value="${val || ''}" placeholder="${name === 'w' ? 'BW' : '0'}" aria-label="${name === 'w' ? 'Weight in lbs, empty for bodyweight' : label}">
    <button type="button" data-act="bump" data-d="${d}" aria-label="More">+</button>
  </div></div>`;
}

function overview() {
  const a = db.active, n = a.ex.findIndex(x => !isDone(x));
  if (!a.ex.length) return '<p class="empty">Add an exercise to start logging sets.</p><button class="add-ex" data-act="pick">+ Add exercise</button>';
  return `${a.rest ? restCard() : ''}
  ${n < 0
    ? '<button class="go" data-act="finish">Finish workout<small>Every exercise done</small></button>'
    : `<button class="go" data-act="cur" data-i="${n}">${setCount(a) ? 'Continue' : 'Start'}: ${esc(a.ex[n].n)}<small>Set ${a.ex[n].sets.length + 1}${goal(a.ex[n]) ? ` of ${goal(a.ex[n])}` : ''}</small></button>`}
  <ul class="rex wx">${a.ex.map((x, j) => `<li><button data-act="cur" data-i="${j}">
    <span class="thumb">${thumb(find(x.id))}</span>
    <span>${esc(x.n)}<small>${goal(x) ? `${x.sets.length} of ${goal(x)} sets, ${esc(x.t.r)}${unit(x) === 'reps' ? ' reps' : ''}` : `${x.sets.length} ${x.sets.length === 1 ? 'set' : 'sets'}`}</small></span>
    <i class="tick${isDone(x) ? ' on' : ''}" aria-label="${isDone(x) ? 'Done' : 'Not done'}"></i>
  </button></li>`).join('')}</ul>
  <button class="add-ex" data-act="pick">+ Add exercise</button>`;
}

function step(x, i) {
  const a = db.active, prev = lastTime(x.id), u = unit(x), c = x.sets.length;
  const rows = goal(x) ? Math.max(goal(x), c) : c + 1, done = goal(x) && c >= goal(x);
  const seed = x.sets.at(-1) || prev?.sets[c] || prev?.sets.at(-1) || { w: '', r: parseInt(x.t?.r) || '' };
  const hint = j => (prev?.sets[j] ? `<span class="hint">Last ${lbs(prev.sets[j].w)}×${prev.sets[j].r}</span>` : '');
  const n = nextEx(i), strong = done || (!goal(x) && c);
  const next = `${strong ? 'class="go"' : 'class="link"'} ${n < 0
    ? 'data-act="finish">Finish workout'
    : `data-act="cur" data-i="${n}">${strong ? 'Next' : 'Skip to'}: ${esc(a.ex[n].n)}`}`;
  return `<p class="count">Exercise ${i + 1} of ${a.ex.length}</p>
  <div class="ex-head">
    <button class="thumb" data-act="info" data-id="${esc(x.id)}" aria-label="How to do ${esc(x.n)}">${thumb(find(x.id))}</button>
    <div>
      <h3>${esc(x.n)}</h3>
      ${x.t ? `<p class="prev tgt">Target ${tgt(x.t)}${u === 'reps' ? ' reps' : ''}</p>` : ''}
    </div>
  </div>
  <ol class="sl">${Array.from({ length: rows }, (_, j) => {
    const s = x.sets[j];
    if (s) return `<li${flash?.[0] === i && flash[1] === j ? ' class="new"' : ''}>
      <i class="tick on" aria-hidden="true"></i><span class="lbl">Set ${j + 1}</span>
      <b>${lbs(s.w)}</b><small>${s.w > 0 ? 'lbs' : ''}</small><i>×</i><b>${s.r}</b><small>${u}</small>
      <button class="x" data-act="rm-set" data-i="${i}" data-j="${j}" aria-label="Delete set ${j + 1}">×</button></li>`;
    if (j > c) return `<li class="todo"><i class="tick" aria-hidden="true"></i><span class="lbl">Set ${j + 1}</span>${hint(j)}</li>`;
    if (a.rest) return restCard('li');
    return `<li class="cur"><form class="log" data-i="${i}">
      <p class="log-top"><span>Set ${j + 1}${goal(x) ? ` of ${goal(x)}` : ''}</span>${hint(j)}</p>
      <div class="io">${stepper('w', seed.w, 5, 'lbs')}${stepper('r', seed.r, 1, u)}</div>
      <button class="go">✓ Done</button>
    </form></li>`;
  }).join('')}</ol>
  ${done && a.rest ? restCard() : ''}
  <div class="nx">
    <button ${next}</button>
    ${done ? `<button class="link" data-act="more" data-i="${i}">+ Add another set</button>` : ''}
    <button class="txt danger" data-act="rm-ex" data-i="${i}">Remove exercise</button>
  </div>`;
}

function workout() {
  const a = db.active, i = a.ex[a.cur] ? a.cur : null;
  if (a.rest && !restLeft()) a.rest = null;
  return `
  <header class="bar">
    ${i == null ? '<button class="txt" data-act="discard">Discard</button>' : '<button class="txt" data-act="cur">‹ All exercises</button>'}
    <div class="ttl"><span>${a.name ? esc(a.name) : day(a.start)}</span><small id="elapsed">${dur(a.start)}</small></div>
    <button class="pill" data-act="finish">Finish</button>
  </header>
  ${i == null ? overview() : step(a.ex[i], i)}`;
}

function routine() {
  const r = draft;
  return `
  <header class="bar">
    <button class="txt" data-act="home">Cancel</button>
    <div class="ttl"><span>${r.id ? 'Edit routine' : 'New routine'}</span></div>
    <button class="pill" form="rf">Save</button>
  </header>
  <form id="rf" class="rf">
    <input id="rname" value="${esc(r.name)}" placeholder="Name, e.g. Push" required pattern=".*\\S.*" maxlength="40" aria-label="Routine name">
  </form>
  <h2 class="sec">Days</h2>
  <div class="days">${DAYS.map(d => `<button data-act="day" data-d="${d}" aria-pressed="${r.days.includes(d)}">${dayName(d)}</button>`).join('')}</div>
  <h2 class="sec">Exercises</h2>
  ${rexList(r.ex, true)}
  <button class="add-ex" data-act="pick">+ Add exercise</button>
  ${r.id ? '<button class="ghost danger" data-act="del-routine">Delete routine</button>' : ''}`;
}

function rexList(ex, editable) {
  return ex.length ? `<ul class="rex">${ex.map((x, i) => `<li>
    <button class="thumb" data-act="info" data-id="${esc(x.id)}" aria-label="About ${esc(x.n)}">${thumb(find(x.id))}</button>
    <span>${esc(x.n)}${editable
      ? `<span class="tg"><input data-i="${i}" data-f="s" inputmode="numeric" value="${x.t?.s ?? ''}" placeholder="3" aria-label="Target sets for ${esc(x.n)}">sets ×
         <input data-i="${i}" data-f="r" value="${esc(x.t?.r ?? '')}" placeholder="8–12" aria-label="Target reps for ${esc(x.n)}">reps</span>`
      : x.t ? `<small>${tgt(x.t)}</small>` : ''}</span>
    ${editable ? `<button class="x" data-act="rm-rex" data-i="${i}" aria-label="Remove ${esc(x.n)}">×</button>` : ''}
  </li>`).join('')}</ul>` : '';
}

function picker() {
  return `<div class="pick-head">
    <header class="bar">
      <button class="txt" data-act="back">Cancel</button>
      <div class="ttl"><span>Add exercise</span></div>
      <span></span>
    </header>
    <input type="search" id="q" placeholder="Search ${EX.length} exercises" value="${esc(query)}" autocomplete="off" enterkeyhint="search">
    <nav class="tabs">${Object.keys(GROUPS).map(t =>
      `<button data-act="tab" data-t="${t}" aria-pressed="${t === tab}">${t}</button>`).join('')}</nav>
  </div>
  <div class="grid" id="grid">${grid()}</div>`;
}

function grid() {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean), g = GROUPS[tab];
  const list = [...db.custom, ...EX].filter(e =>
    (!g || e.m?.some(m => g.includes(m))) && terms.every(t => e.n.toLowerCase().includes(t)));
  return (list.length ? '' : `<p class="empty">No exercises match “${esc(query.trim())}”.</p>`)
    + list.map(e => `<button class="card" data-act="info" data-id="${esc(e.id)}">${thumb(e)}<span>${esc(e.n)}</span></button>`).join('')
    + `<button class="custom" data-act="custom">Can't find it?<b>Add ${terms.length ? `“${esc(query.trim())}”` : 'your own exercise'}</b></button>`;
}

const QUIZ = [
  { k: 'exp', q: 'How long have you been lifting?', o: [['beginner', 'Under 6 months'], ['intermediate', '6 months to 2 years'], ['advanced', 'More than 2 years']] },
  { k: 'goals', multi: true, q: 'What are your goals?', sub: 'Pick all that apply.',
    o: [['muscle', 'Build muscle'], ['strength', 'Get stronger'], ['endurance', 'Improve endurance and cardio'], ['mobility', 'Improve flexibility and mobility'], ['fatloss', 'Lose fat']] },
  { k: 'focus', multi: true, q: 'Any muscles to prioritize?', sub: 'Pick any, or skip for a balanced plan.',
    o: [['chest', 'Chest'], ['back', 'Back'], ['shoulders', 'Shoulders'], ['arms', 'Arms'], ['legs', 'Legs'], ['glutes', 'Glutes'], ['core', 'Core']] },
  { k: 'equip', q: 'What equipment do you have?', o: [['gym', 'A full gym'], ['db', 'Dumbbells only'], ['bw', 'Just my bodyweight']] },
  { k: 'perDay', q: 'How many exercises per session?', sub: 'Stretches and cardio count too. You can change this later.' },
];
const makePlan = () => buildPlan({ ...quiz, days: DAYS.filter(d => quiz.days.includes(d)) })
  .map((r, i) => ({ ...r, id: `r${Date.now()}${i}`, ex: r.ex.map(x => ({ ...x, n: find(x.id)?.n || x.id })) }));

function quizView() {
  const st = quiz.step, last = QUIZ.length + 1;
  const head = `<header class="bar">
    ${st ? '<button class="txt" data-act="q-back">Back</button>' : '<span></span>'}
    <div class="ttl"><span class="prog"><i style="width:${(st + 1) / (last + 1) * 100}%"></i></span></div>
    <button class="txt end" data-act="q-close">Close</button>
  </header>`;
  if (st === 0) {
    const n = quiz.days.length;
    return `${head}
    <h1 class="q">Which days can you train?</h1>
    <p class="sub">Pick 2 to 6. Your plan is built around them.</p>
    <div class="days q-days">${DAYS.map(d => `<button data-act="q-day" data-d="${d}" aria-pressed="${quiz.days.includes(d)}">${dayName(d)}</button>`).join('')}</div>
    <div class="foot"><button class="go" data-act="q-next"${n >= 2 && n <= 6 ? '' : ' disabled'}>Continue</button></div>`;
  }
  if (st < last) {
    const { k, q, o, multi, sub } = QUIZ[st - 1];
    if (k === 'perDay') return `${head}
    <h1 class="q">${q}</h1>
    <p class="sub">${sub}</p>
    <select id="perday" class="wheel" aria-label="Exercises per session">${[4, 5, 6, 7, 8, 9, 10].map(n =>
      `<option value="${n}"${n === quiz.perDay ? ' selected' : ''}>${n} exercises</option>`).join('')}</select>
    <div class="foot"><button class="go" data-act="q-next">Continue</button></div>`;
    const on = v => (multi ? quiz[k].includes(v) : quiz[k] === v);
    return `${head}
    <h1 class="q">${q}</h1>
    ${sub ? `<p class="sub">${sub}</p>` : ''}
    <div class="opts${multi ? ' multi' : ''}">${o.map(([v, l]) => `<button data-act="${multi ? 'q-toggle' : 'q-pick'}" data-v="${v}" aria-pressed="${on(v)}">${l}</button>`).join('')}</div>
    ${multi ? `<div class="foot"><button class="go" data-act="q-next"${k === 'goals' && !quiz.goals.length ? ' disabled' : ''}>${
      k === 'focus' && !quiz.focus.length ? 'Skip, keep it balanced' : 'Continue'}</button></div>` : ''}`;
  }
  const plan = makePlan();
  return `${head}
  <h1 class="q">Your plan</h1>
  <p class="sub">${splitLabel(plan.length, quiz.alt)}, ${plan.length} days a week, up to ${quiz.perDay} exercises a session. You can change anything after saving.</p>
  ${hasAlt(plan.length) ? `<nav class="tabs seg">
    <button data-act="q-alt" aria-pressed="${!quiz.alt}">${splitLabel(plan.length)}</button>
    <button data-act="q-alt" data-alt="1" aria-pressed="${!!quiz.alt}">${splitLabel(plan.length, true)}</button>
  </nav>` : ''}
  ${plan.map(r => `<section class="plan-r"><h3>${esc(r.name)}<span>${daysText(r.days)}</span></h3>${rexList(r.ex, false)}</section>`).join('')}
  <div class="foot${db.routines.length ? ' two' : ''}">${db.routines.length
    ? '<button class="ghost" data-act="q-use" data-mode="add">Add to mine</button><button class="go" data-act="q-use">Replace my routines</button>'
    : '<button class="go" data-act="q-use">Use this plan</button>'}</div>`;
}

function render() {
  app.dataset.view = view;
  app.innerHTML = { home, workout, picker, routine, history, quiz: quizView }[view]();
  const strip = document.getElementById('strip');
  if (strip) strip.scrollLeft = strip.querySelector('[aria-pressed=true]').parentElement.offsetLeft;
  flash = null;
}
function go(v) { view = v; render(); scrollTo(0, 0) }

// --- sheets ---
function open(html) {
  sheet.innerHTML = `<div class="sheet-in">
    <div class="sheet-top"><button class="x" data-act="close" aria-label="Close">×</button></div>
    <div class="grab"${html.includes('autofocus') ? '' : ' tabindex="-1" autofocus'}></div>${html}</div>`;
  sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', e => e.target === sheet && sheet.close());

// Drag down to close, but only from the top; otherwise the sheet's own content scrolls.
let drag = null;
sheet.addEventListener('touchstart', e => {
  drag = sheet.scrollTop <= 0 ? { y: e.touches[0].clientY, dy: 0 } : null;
}, { passive: true });
sheet.addEventListener('touchmove', e => {
  if (!drag) return;
  drag.dy = e.touches[0].clientY - drag.y;
  if (drag.dy < 0) { drag = null; sheet.style.transform = ''; return }
  e.preventDefault();
  sheet.style.transform = `translateY(${drag.dy}px)`;
}, { passive: false });
sheet.addEventListener('touchend', () => {
  if (!drag) return;
  const shut = drag.dy > 90;
  drag = null;
  sheet.style.transition = 'transform .2s';
  sheet.style.transform = shut ? 'translateY(100%)' : '';
  setTimeout(() => {
    sheet.style.transition = '';
    if (shut) { sheet.close(); sheet.style.transform = '' }
  }, 200);
});

function info(id) {
  const e = find(id);
  open(`
    <div class="media">${e.i?.length
      ? pic(e.i[0], `alt="${esc(e.n)}, start position"`) + (e.i[1] ? pic(e.i[1], `class="b" alt="${esc(e.n)}, end position"`) : '')
      : thumb(e)}</div>
    <h2>${esc(e.n)}</h2>
    ${e.m ? `<ul class="chips">${[...e.m, e.e].filter(Boolean).map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    ${progress(id)}
    ${e.s?.length ? `<ol class="steps">${e.s.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <div class="sheet-foot">${view === 'picker'
      ? `<button class="go" data-act="add" data-id="${esc(id)}">Add to ${pickFor}</button>`
      : '<button class="ghost" data-act="close">Close</button>'}</div>`);
}

// Best set of each past workout, oldest first. Bodyweight-only lifts chart reps (or seconds) instead.
let chart = null; // points of the chart in the open sheet, for tap-to-read
const readout = p => `${day(p.d)}: ${p.s.w ? `${p.s.w} lbs × ${p.s.r}` : `${p.s.r} ${p.u}`}`;
function progress(id) {
  const pts = db.workouts.flatMap(w => w.ex.filter(x => x.id === id && x.sets.length)
    .map(x => ({ d: w.start, s: topSet(x), u: unit(x) }))).reverse();
  chart = null;
  if (!pts.length) return '';
  const bw = pts.every(p => !p.s.w), v = p => (bw ? p.s.r : p.s.w), u = bw ? pts.at(-1).u : 'lbs';
  const vs = pts.map(v), lo = Math.min(...vs), hi = Math.max(...vs);
  chart = pts.map((p, i) => ({ ...p,
    x: pts.length > 1 ? 8 + i * 304 / (pts.length - 1) : 160,
    y: hi === lo ? 60 : 100 - (v(p) - lo) / (hi - lo) * 80 }));
  const last = chart.at(-1), diff = vs.at(-1) - vs[0];
  return `<h3 class="pg-h">Your progress</h3>
  <p class="sub">Best ${hi} ${u}${pts.length > 1 ? `, ${diff >= 0 ? '+' : '−'}${Math.abs(diff)} ${u} since ${day(pts[0].d)}` : ''}</p>
  <p class="pg-read" id="pgr" aria-live="polite">${readout(last)}</p>
  <svg viewBox="0 0 320 120" class="pg" id="pg" role="img" aria-label="Best set per workout, ${pts.length} workouts, from ${vs[0]} to ${vs.at(-1)} ${u}">
    <line x1="0" x2="320" y1="20" y2="20"/><line x1="0" x2="320" y1="100" y2="100"/>
    <text x="0" y="14">${hi}</text>${hi === lo ? '' : `<text x="0" y="116">${lo}</text>`}
    ${chart.length > 1 ? `<polyline points="${chart.map(p => `${p.x},${p.y}`).join(' ')}"/>` : ''}
    ${chart.map(p => `<circle cx="${p.x}" cy="${p.y}" r="3.5"/>`).join('')}
    <circle id="pgdot" class="sel" cx="${last.x}" cy="${last.y}" r="6"/>
  </svg>
  <p class="pg-x"><span>${day(pts[0].d)}</span>${pts.length > 1 ? `<span>${day(last.d)}</span>` : ''}</p>`;
}
function readChart(e) {
  const svg = e.target.closest?.('#pg');
  if (!svg || !chart) return;
  const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 320;
  const p = chart.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
  const dot = document.getElementById('pgdot');
  dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y);
  document.getElementById('pgr').textContent = readout(p);
}
sheet.addEventListener('pointerdown', readChart);
sheet.addEventListener('pointermove', readChart);

function addEx(e) {
  if (pickFor === 'routine') draft.ex.push({ id: e.id, n: e.n });
  else { db.active.cur = db.active.ex.push({ id: e.id, n: e.n, sets: [] }) - 1; save() }
  sheet.close(); go(pickFor);
  if (pickFor === 'routine') scrollTo(0, document.body.scrollHeight);
}

// Rest-over chime. iOS only allows audio once a tap has created the context, so logSet() does that.
let audio = null;
function beep() {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.frequency.value = 880;
  g.gain.setValueAtTime(.3, t); g.gain.exponentialRampToValueAtTime(.001, t + .6);
  o.connect(g).connect(audio.destination); o.start(); o.stop(t + .6);
}

function logSet(i, s) {
  const a = db.active, x = a.ex[i];
  const best = Math.max(0, ...[...db.workouts, a].flatMap(w => w.ex.filter(y => y.id === x.id).flatMap(y => y.sets.map(z => z.w))));
  x.sets.push(s);
  flash = [i, x.sets.length - 1];
  if (best && s.w > best) toast(`New best: ${s.w} lbs`);
  // No rest after the very last set of the workout.
  if (!isDone(x) || nextEx(i) >= 0) {
    db.restSec ||= 90;
    a.rest = Date.now() + db.restSec * 1000; a.restTotal = db.restSec;
  }
  try { audio ||= new AudioContext(); audio.resume() } catch {}
  save(); render();
}

// --- actions ---
const act = {
  start() { db.active ||= { start: new Date().toISOString(), ex: [] }; save(); go('workout') },
  pick() { pickFor = view; query = ''; tab = 'All'; go('picker') },
  back() { go(pickFor) },
  home() { go('home') },
  'new-routine'() { draft = { name: '', days: [], ex: [] }; go('routine') },
  'edit-routine'(b) { draft = structuredClone(db.routines.find(r => r.id === b.dataset.id)); sheet.close(); go('routine') },
  routine(b) {
    const r = db.routines.find(r => r.id === b.dataset.id);
    open(`
      <h2>${esc(r.name)}</h2>
      <p class="sub">${daysText(r.days)}</p>
      ${rexList(r.ex, false)}
      <div class="sheet-foot two">
        <button class="ghost" data-act="edit-routine" data-id="${r.id}">Edit</button>
        <button class="go" data-act="run" data-id="${r.id}">Start workout</button>
      </div>`);
  },
  run(b) {
    sheet.close();
    if (db.active) { go('workout'); return toast('Finish this workout first') }
    const r = db.routines.find(r => r.id === b.dataset.id);
    db.active = { start: new Date().toISOString(), name: r.name, ex: r.ex.map(x => ({ id: x.id, n: x.n, t: x.t, sets: [] })) };
    save(); go('workout');
  },
  day(b) {
    const d = +b.dataset.d;
    draft.days = draft.days.includes(d) ? draft.days.filter(x => x !== d) : [...draft.days, d];
    b.setAttribute('aria-pressed', draft.days.includes(d));
  },
  'rm-rex'(b) { draft.ex.splice(b.dataset.i, 1); render() },
  'del-routine'() {
    if (!confirm(`Delete the ${draft.name} routine? Past workouts stay in History.`)) return;
    db.routines = db.routines.filter(r => r.id !== draft.id); save(); go('home'); toast('Routine deleted');
  },
  close() { sheet.close() },
  info(b) { info(b.dataset.id) },
  add(b) { addEx(find(b.dataset.id)) },
  tab(b) {
    tab = b.dataset.t;
    document.querySelectorAll('.tabs button').forEach(t => t.setAttribute('aria-pressed', t === b));
    document.getElementById('grid').innerHTML = grid();
    scrollTo(0, 0);
  },
  custom() {
    open(`<form class="new">
      <h2>Add your own exercise</h2>
      <input name="n" value="${esc(query.trim())}" placeholder="Exercise name" autofocus required maxlength="60" aria-label="Exercise name">
      <div class="sheet-foot"><button class="go">Add to ${pickFor}</button></div>
    </form>`);
  },
  'rm-ex'(b) {
    const x = db.active.ex[b.dataset.i];
    if (x.sets.length && !confirm(`Remove ${x.n} and its ${x.sets.length} sets?`)) return;
    db.active.ex.splice(b.dataset.i, 1); db.active.cur = null; save(); go('workout');
  },
  'rm-set'(b) { db.active.ex[b.dataset.i].sets.splice(b.dataset.j, 1); save(); render() },
  cur(b) { db.active.cur = b.dataset.i == null ? null : +b.dataset.i; save(); go('workout') },
  bump(b) {
    const inp = b.parentElement.querySelector('input');
    inp.value = Math.max(0, (parseFloat(inp.value) || 0) + +b.dataset.d) || '';
  },
  // Nudging the timer also becomes the default rest for next time.
  rest(b) {
    const a = db.active, d = +b.dataset.d;
    if (!d) a.rest = null;
    else { a.rest += d * 1000; a.restTotal = Math.max(a.restTotal + d, 1); db.restSec = Math.min(600, Math.max(15, (db.restSec || 90) + d)) }
    if (!restLeft()) a.rest = null;
    save(); render();
  },
  more(b) { const x = db.active.ex[b.dataset.i]; x.more = (x.more || 0) + 1; save(); render() },
  discard() {
    if (setCount(db.active) && !confirm("Discard this workout? Its sets won't be saved.")) return;
    db.active = null; save(); go('home');
  },
  finish() {
    const a = db.active;
    if (!setCount(a)) return act.discard();
    a.ex = a.ex.filter(x => x.sets.length).map(({ more, ...x }) => x);
    delete a.cur; delete a.rest; delete a.restTotal;
    a.end = new Date().toISOString();
    db.workouts.unshift(a); db.active = null; save();
    go('home'); toast('Workout saved');
  },
  nav(b) { go(b.dataset.v) },
  // Every quiz answer is saved, so if iOS reloads the app mid-quiz it resumes on the same question.
  quiz() { quiz = db.quiz ||= { step: 0, days: [], goals: [], focus: [], perDay: 6 }; save(); go('quiz') },
  'q-close'() {
    if (!quiz.step && !quiz.days.length) { delete db.quiz; quiz = null } // nothing answered yet: forget it
    save(); go('home');
  },
  'q-back'() { quiz.step--; save(); go('quiz') },
  'q-next'() { quiz.step++; save(); go('quiz') },
  'q-day'(b) {
    const d = +b.dataset.d;
    quiz.days = quiz.days.includes(d) ? quiz.days.filter(x => x !== d) : [...quiz.days, d];
    save(); render();
  },
  'q-toggle'(b) {
    const k = QUIZ[quiz.step - 1].k, v = b.dataset.v;
    quiz[k] = quiz[k].includes(v) ? quiz[k].filter(x => x !== v) : [...quiz[k], v];
    save(); render();
  },
  'q-alt'(b) { quiz.alt = !!b.dataset.alt; save(); render() },
  'q-pick'(b) { quiz[QUIZ[quiz.step - 1].k] = b.dataset.v; quiz.step++; save(); go('quiz') },
  'q-use'(b) {
    const plan = makePlan();
    db.routines = b.dataset.mode === 'add' ? [...db.routines, ...plan] : plan;
    db.onboarded = true; delete db.quiz; quiz = null; save();
    go('home'); toast('Plan saved');
  },
  sel(b) { selDay = b.dataset.k; render() },
  'del-past'(b) {
    if (!confirm("Delete this workout? This can't be undone.")) return;
    db.workouts.splice(b.dataset.i, 1); save(); render(); toast('Workout deleted');
  },
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) act[b.dataset.act](b);
});

document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, d = new FormData(f);
  if (f.classList.contains('log')) {
    logSet(+f.dataset.i, { w: parseFloat(d.get('w')) || 0, r: parseInt(d.get('r'), 10) });
  } else if (f.classList.contains('new')) {
    const n = d.get('n').trim();
    let c = db.custom.find(x => x.n.toLowerCase() === n.toLowerCase());
    if (!c) db.custom.push(c = { id: 'custom-' + Date.now(), n });
    addEx(c);
  } else if (f.id === 'rf') {
    if (!draft.ex.length) return toast('Add at least one exercise');
    draft.name = draft.name.trim();
    draft.ex.forEach(x => { if (!x.t?.s || !x.t?.r) delete x.t });
    const i = db.routines.findIndex(r => r.id === draft.id);
    if (i < 0) db.routines.push({ ...draft, id: 'r' + Date.now() }); else db.routines[i] = draft;
    save(); go('home'); toast('Routine saved');
  }
});

document.addEventListener('change', e => { if (e.target.id === 'perday') { quiz.perDay = +e.target.value; save() } });

document.addEventListener('input', e => {
  if (e.target.id === 'rname') draft.name = e.target.value;
  const { f, i } = e.target.dataset;
  if (f && draft) {
    const x = draft.ex[i];
    x.t = { ...x.t, [f]: f === 's' ? parseInt(e.target.value) || '' : e.target.value.trim() };
  }
  if (e.target.id !== 'q') return;
  query = e.target.value;
  document.getElementById('grid').innerHTML = grid();
});

// Keep the month label in step with the week you've swiped to.
document.addEventListener('scroll', e => {
  if (e.target.id !== 'strip') return;
  const wk = e.target.children[Math.round(e.target.scrollLeft / e.target.clientWidth)];
  if (wk) document.getElementById('month').textContent = wk.dataset.m;
}, true);

// Offline or missing photo: show the grey tile instead of a broken-image icon.
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden' }, true);

setInterval(() => {
  const a = db.active, el = document.getElementById('elapsed');
  if (!a) return;
  if (el) el.textContent = dur(a.start);
  if (!a.rest) return;
  const left = restLeft(), t = document.getElementById('rest');
  if (left && t) {
    t.textContent = mmss(left);
    document.getElementById('restbar').style.width = `${left / a.restTotal * 100}%`;
  } else if (!left) {
    a.rest = null; save(); beep(); navigator.vibrate?.(300);
    if (view === 'workout' && !sheet.open) render();
  }
}, 1000);

render();
restore();
// Sources merge in order; the first to claim a name keeps it, so saved free-exercise-db ids never change.
const nameKey = n => n.toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');
function addExercises(list) {
  const seen = new Set(EX.map(e => nameKey(e.n)));
  for (const e of list) {
    const k = nameKey(e.n);
    if (!k || seen.has(k)) continue;
    seen.add(k); EX.push(e); byId.set(e.id, e);
  }
  EX.sort((a, b) => rank(a.id) - rank(b.id) || a.n.localeCompare(b.n));
}
const getJSON = url => fetch(url).then(r => r.json()).catch(() => null);
getJSON('exercises.json').then(async d => {
  addExercises(d || []);
  render();
  const [rep, wger] = await Promise.all([getJSON(REPDB + 'exercises.json'), getJSON('wger.json')]);
  for (const list of [() => rep.exercises.map(fromRepdb), () => wger]) {
    try { addExercises(list()) } catch (err) { console.warn('Skipped an exercise source', err) }
  }
  if (view === 'picker') document.getElementById('grid').innerHTML = grid();
});
if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js');
  // A new version just took over: reload once to run it, unless that would interrupt a workout or an edit.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (had && !db.active && (view === 'home' || view === 'history') && !sheet.open) location.reload();
  });
}
