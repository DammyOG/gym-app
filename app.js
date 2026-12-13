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
// pickFor: where picked exercises go ('workout' or 'routine'); null means the Exercises tab is just browsing.
let EX = [], byId = new Map(), tab = 'All', query = '', flash = null, draft = null, pickFor = null, picked = [], selDay = null, quiz = null;
const PAGE = 60; // exercise cards rendered per batch; more load as you scroll
let shown = PAGE;

// Data shape and storage keys are unchanged from earlier versions, so saved routines and history carry over as they are.
const db = (() => { try { return JSON.parse(localStorage.getItem('rep')) } catch { return null } })()
  || { workouts: [], active: null, custom: [] };
db.routines ||= [];
db.custom ||= [];
db.workouts ||= [];
// The plan quiz never opens by itself; Home offers it, and an unfinished one resumes where it was left.
// A quiz saved before the split question existed: that question comes after equipment, so later steps move one on.
const fixQuiz = () => {
  if (db.quiz && !db.quiz.v) { if (db.quiz.step >= 5) db.quiz.step++; db.quiz.v = 2 }
  if (db.quiz) db.quiz.step = Math.min(db.quiz.step, 7); // 7 = the finished plan
  return db.quiz || null;
};
quiz = fixQuiz();
let view = db.active ? 'workout' : 'home';
// What each workout, routine and custom exercise looked like at the last save, so edits and deletions
// can be told apart when this phone's data is combined with your account's (see sync.js).
let seen = Sync.track(db);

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
  seen = Sync.track(db, seen, db.saved);
  keepHere();
  Cloud.changed(); // signed in: also saves to your account a moment later
}
function keepHere() {
  const json = JSON.stringify(db);
  idb.put(json).catch(() => {});
  try { localStorage.setItem('rep', json) }
  catch { toast("Couldn't save. Storage for Rep on this phone is full.") }
}

function restore() {
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear Rep's data to free space
  return idb.get().then(json => {
    const copy = json && JSON.parse(json);
    if (!copy) return idb.put(JSON.stringify(db)); // first launch of this version: start the mirror
    if ((copy.saved || 0) <= (db.saved || 0)) return;
    for (const k of Object.keys(db)) delete db[k];
    Object.assign(db, copy);
    db.routines ||= []; db.custom ||= []; db.workouts ||= [];
    quiz = fixQuiz();
    seen = Sync.track(db);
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
// Running clock for the active workout: 12:34, or 1:02:34 past an hour.
function clock(a) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(a)) / 1000)), h = Math.floor(s / 3600);
  const mm = String(Math.floor(s / 60) % 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm.padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}
const DAYS = [1, 2, 3, 4, 5, 6, 0]; // Mon first; numbers match Date.getDay()
const dayName = d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d];
const longDay = d => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d];
const daysText = days => days.length ? DAYS.filter(d => days.includes(d)).map(dayName).join(', ') : 'No days set';
const dayKey = d => new Date(d).toLocaleDateString('en-CA'); // local YYYY-MM-DD
const monday = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x };
const tgt = t => (t.s > 1 ? `${t.s} × ${t.r}` : t.r);
const topSet = x => x.sets.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.r > a.r) ? b : a));
const setCount = w => w.ex.reduce((n, x) => n + x.sets.length, 0);
const volume = w => w.ex.reduce((n, x) => n + (unit(x) === 'reps' ? x.sets.reduce((m, s) => m + (s.w || 0) * (s.r || 0), 0) : 0), 0);
const fmtNum = n => (n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : n.toLocaleString());
const lastTime = id => db.workouts.find(w => w.ex.some(x => x.id === id))?.ex.find(x => x.id === id);
// Every earlier time you did an exercise, newest first, and what the coach suggests for it (see coach.js).
// Each past entry carries how that whole workout felt (sf), from the check-in after it.
const pastOf = id => db.workouts.flatMap(w => w.ex.filter(x => x.id === id).map(x => (w.feel ? { ...x, sf: w.feel } : x)));
// How often you've done each exercise, so new plans and swaps prefer the ones you already know.
const knownCounts = () => { const c = {}; for (const w of db.workouts) for (const x of w.ex) if (x.sets.length) c[x.id] = (c[x.id] || 0) + 1; return c };
const sameRoutine = (w, r) => (w.rid ? w.rid === r.id : w.name === r.name);
const routineOf = w => db.routines.find(r => sameRoutine(w, r));
const tuneOf = r => (r && db.tune?.[r.id]) || 0;
const tip = x => suggest(x, find(x.id), pastOf(x.id), db.profile);
const wTxt = w => (w > 0 ? `${w} lbs` : 'Bodyweight');
const FEEL = [['easy', 'Too easy'], ['ok', 'Just right'], ['hard', 'Too hard']];
const pic = (p, attrs = '') => `<img src="${p.startsWith('http') ? p : IMG + p}"${p.includes('wger.de') ? '' : ' crossorigin="anonymous"'} ${attrs}>`;
const thumb = e => e?.i?.length
  ? pic(e.i[0], 'loading="lazy" alt=""')
  : `<div class="ph">${esc((e?.n || '?')[0])}</div>`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// Muscle groups a list of exercises works, most worked first.
function groupsOf(ex) {
  const count = {};
  for (const x of ex) for (const m of find(x.id)?.m || []) {
    const g = Object.keys(GROUPS).find(k => GROUPS[k]?.includes(m));
    if (g) count[g] = (count[g] || 0) + 1;
  }
  return Object.keys(count).sort((a, b) => count[b] - count[a]);
}
// Rough session length: about 2.5 minutes per set including rest, rounded to 5.
const estMin = ex => Math.max(10, Math.round(ex.reduce((n, x) => n + (x.t?.s || 3), 0) * 2.5 / 5) * 5);
const greeting = () => { const h = new Date().getHours(); return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening' };

const ICONS = {
  home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  history: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  library: '<path d="M6.5 8v8M17.5 8v8M3.5 10v4M20.5 10v4M6.5 12h11"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  chev: '<path d="M9 5l7 7-7 7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  flame: '<path d="M12 21c4 0 7-2.8 7-6.8 0-3.6-2.6-5.7-4-8.2-.6 2-1.6 3-2.8 3.6C12 6.4 10.6 4.4 9 3c.3 3.4-4 6.2-4 11.2C5 18.2 8 21 12 21z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  stack: '<path d="m12 4 8 4-8 4-8-4z"/><path d="m4 12 8 4 8-4M4 16l8 4 8-4"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a2 2 0 0 0 2 4h1M16 6h3a2 2 0 0 1-2 4h-1M12 13v4M8.5 20h7M10 17h4v3h-4z"/>',
  trash: '<path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/>',
  swap: '<path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  cloud: '<path d="M7.2 18.5h10.3a4 4 0 0 0 .6-7.96 6 6 0 0 0-11.5-1.4A4.7 4.7 0 0 0 7.2 18.5z"/>',
  cloudok: '<path d="M7.2 18.5h10.3a4 4 0 0 0 .6-7.96 6 6 0 0 0-11.5-1.4A4.7 4.7 0 0 0 7.2 18.5z"/><path d="m9.5 13.2 2 2 3.6-3.8"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>',
};
const icon = (n, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

function toast(msg, kind = '') {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.setAttribute('role', 'status');
  t.innerHTML = `${kind === 'pr' ? icon('trophy') : icon('check')}<span>${esc(msg)}</span>`;
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

// --- views ---
// The first routine scheduled after today, and how many days away it is.
function nextUp() {
  const wd = new Date().getDay();
  for (let k = 1; k <= 7; k++) {
    const r = db.routines.find(r => r.days.includes((wd + k) % 7));
    if (r) return { r, k };
  }
  return null;
}
// Rest-day stretching: stretches for what you trained in the last 3 days first, then the rest of the body.
// All are quiet floor or wall stretches, so they fit Gym, Home and Quiet home.
const STRETCH_FOR = { quadriceps: 'All_Fours_Quad_Stretch', hamstrings: 'Hamstring_Stretch', glutes: 'Seated_Glute', calves: 'Calf_Stretch_Hands_Against_Wall',
  chest: 'Dynamic_Chest_Stretch', shoulders: 'Seated_Front_Deltoid', lats: 'One_Arm_Against_Wall', 'middle back': 'One_Arm_Against_Wall', traps: 'One_Arm_Against_Wall',
  biceps: 'Seated_Biceps', triceps: 'Triceps_Stretch', abdominals: 'Cat_Stretch', 'lower back': 'Cat_Stretch' };
const STRETCH_ALL = ['Cat_Stretch', 'Hamstring_Stretch', 'All_Fours_Quad_Stretch', 'Seated_Glute', 'Dynamic_Chest_Stretch', 'One_Arm_Against_Wall', 'Seated_Front_Deltoid', 'Calf_Stretch_Hands_Against_Wall'];
const isStretchDay = w => w?.kind === 'stretch';
function stretchPlan() {
  const since = Date.now() - 3 * 864e5, recent = [];
  for (const w of db.workouts) {
    if (new Date(w.start) < since) break;
    if (isStretchDay(w)) continue;
    for (const x of w.ex) for (const m of find(x.id)?.m || []) if (STRETCH_FOR[m]) recent.push(STRETCH_FOR[m]);
  }
  const ids = [...new Set([...recent, ...STRETCH_ALL])].slice(0, 7);
  return [...ids, 'Childs_Pose'].map(id => ({ id, n: find(id)?.n || id.replace(/_/g, ' '), t: { s: 2, r: '30 sec' } }));
}
const stretchedToday = () => db.workouts.some(w => isStretchDay(w) && dayKey(w.start) === dayKey(new Date()));
const whenText = k => (k === 1 ? 'tomorrow' : longDay((new Date().getDay() + k) % 7));

function weekStrip() {
  const start = monday(Date.now()), today = dayKey(Date.now());
  const logged = new Set(db.workouts.map(w => dayKey(w.start)));
  let doneN = 0, planN = 0;
  const cells = DAYS.map((wd, n) => {
    const d = new Date(start); d.setDate(start.getDate() + n);
    const k = dayKey(d), planned = db.routines.some(r => r.days.includes(wd)), did = logged.has(k);
    if (did) doneN++;
    if (planned) planN++;
    const state = did ? 'done' : planned ? (k < today ? 'missed' : 'plan') : 'off';
    return `<li class="wd ${state}${k === today ? ' today' : ''}" aria-label="${longDay(wd)}${did ? ', worked out' : planned ? ', planned' : ''}">
      <small>${dayName(wd)[0]}</small><span>${did ? icon('check') : d.getDate()}</span></li>`;
  }).join('');
  const goal = planN ? `${doneN} of ${planN} this week` : `${plural(doneN, 'workout')} this week`;
  const pct = planN ? Math.min(1, doneN / planN) : 0;
  return `<section class="card week-card">
    <div class="week-top"><h2>This week</h2><span class="muted">${goal}</span></div>
    ${planN ? `<div class="meter"><i style="width:${pct * 100}%"></i></div>` : ''}
    <ol class="wdays">${cells}</ol>
  </section>`;
}

// --- muscle map ---
// Original line-art body, front and back. Shapes are drawn for one half and mirrored;
// each muscle carries the library's muscle name in data-m. Neutral parts (head, hands, knees, feet) use class "body".
const MUSCLE_NAME = { abdominals: 'Abs', quadriceps: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves',
  chest: 'Chest', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms', lats: 'Lats',
  'middle back': 'Upper back', 'lower back': 'Lower back', traps: 'Traps', neck: 'Neck', adductors: 'Inner thighs', abductors: 'Outer hips' };
const FRONT_HALF = [
  ['traps', 'M94 41Q88 47 78 50Q86 54 96 53Z'],
  ['shoulders', 'M78 50Q64 51 60 62Q57 72 61 82Q69 74 76 68Q82 61 80 52Z'],
  ['chest', 'M98 55L98 83Q90 89 79 86Q69 83 65 76Q68 65 79 58Q89 53 98 55Z'],
  ['biceps', 'M60 85Q55 95 56 107Q58 115 64 115Q70 106 69 94Q67 86 60 85Z'],
  ['forearms', 'M56 119Q50 132 50 146Q52 151 56 151Q63 138 66 121Q61 116 56 119Z'],
  ['abdominals', 'M88.5 90h9v11h-9z'], ['abdominals', 'M88.5 103h9v11h-9z'], ['abdominals', 'M88.5 116h9v11h-9z'],
  ['abdominals', 'M88.5 129h9v12q0 4-4 5h-1q-4-1-4-5z'],
  ['abdominals', 'M86 92Q77 95 74 104Q72 118 77 132Q82 140 86 142Z'],
  ['abductors', 'M75 139Q69 149 70 163L75 171Q77 155 81 147Z'],
  ['quadriceps', 'M82 150Q74 160 73 182Q73 200 79 212Q86 215 91 207Q94 188 93 168Q91 154 82 150Z'],
  ['adductors', 'M95 152Q99.5 160 99.5 170Q99 182 96 192Q94.5 176 94 160Z'],
  ['calves', 'M77 226Q73 240 75 255Q79 263 84 263Q89 250 91 234Q89 225 77 226Z'],
  ['body', 'M50 154Q46 163 50 171Q55 173 57 167Q58 159 56 154Z'],
  ['body', 'M77 219a7 5 0 1 0 14 0a7 5 0 1 0-14 0Z'],
  ['body', 'M78 269a7 3.5 0 1 0 14 0a7 3.5 0 1 0-14 0Z'],
];
const BACK_HALF = [
  ['middle back', 'M295 76L297 104Q290 102 285 92Q284 80 289 70Z'],
  ['traps', 'M300 36L294 38Q290 46 279 50Q291 58 296 72L300 94Z'],
  ['shoulders', 'M278 50Q264 51 260 62Q257 72 261 82Q269 74 276 68Q282 61 280 52Z'],
  ['lats', 'M283 60Q274 66 272 80Q273 98 283 114Q291 121 297 118L297 107Q288 104 283 94Q280 80 285 64Z'],
  ['lower back', 'M298 121L298 143Q292 144 289 140Q289 130 292 124Z'],
  ['triceps', 'M260 85Q254 96 256 108Q258 116 264 115Q270 104 269 93Q267 86 260 85Z'],
  ['forearms', 'M256 119Q250 132 250 146Q252 151 256 151Q263 138 266 121Q261 116 256 119Z'],
  ['abductors', 'M277 147Q271 157 273 169L278 174Q276 160 280 151Z'],
  ['glutes', 'M298 146Q286 144 280 152Q276 163 282 172Q290 177 298 173Z'],
  ['hamstrings', 'M281 177Q274 191 275 206Q280 214 288 213Q296 201 296 184Q292 175 281 177Z'],
  ['calves', 'M278 224Q271 236 274 250Q279 260 285 258Q292 246 291 232Q288 222 278 224Z'],
  ['body', 'M250 154Q246 163 250 171Q255 173 257 167Q258 159 256 154Z'],
  ['body', 'M278 219a7 4 0 1 0 14 0a7 4 0 1 0-14 0Z'],
  ['body', 'M279 268a6 3.5 0 1 0 12 0a6 3.5 0 1 0-12 0Z'],
];

// Sets per muscle in the last 7 days, the workout in progress included.
const loadNow = () => muscleLoad([...(db.active ? [db.active] : []), ...db.workouts], find);
// Muscles today's workout aims at: the one in progress, else today's first routine not done yet.
function todayMuscles() {
  const today = dayKey(Date.now()), wd = new Date().getDay();
  const r = db.active || db.routines.find(r => r.days.includes(wd) && !db.workouts.some(w => w.name === r.name && dayKey(w.start) === today));
  return new Set((r?.ex || []).flatMap(x => find(x.id)?.m || []));
}
function bodySvg(load, tgt) {
  const cls = m => (m === 'body' ? 'body' : [levelOf(load[m]?.sets || 0), tgt.has(m) ? 'tgt' : ''].filter(Boolean).join(' '));
  const shape = ([m, d]) => `<path d="${d}" ${m === 'body' ? 'class="body"' : `data-act="muscle" data-m="${m}" class="${cls(m)}"`}/>`;
  const half = list => list.map(shape).join('');
  const one = (m, d) => shape([m, d]);
  // The back figure is drawn around x = 300 and slid left so the two sit close together.
  return `<svg class="mm" viewBox="38 6 264 286" role="img" aria-label="Muscle map, front and back">
    <circle class="body" cx="100" cy="21" r="14"/>${one('neck', 'M93 35h14l-1 10h-12z')}
    ${half(FRONT_HALF)}<g transform="matrix(-1 0 0 1 200 0)">${half(FRONT_HALF)}</g>
    <g transform="translate(-60 0)"><circle class="body" cx="300" cy="21" r="14"/>
    ${half(BACK_HALF)}<g transform="matrix(-1 0 0 1 600 0)">${half(BACK_HALF)}</g></g>
    <text x="100" y="288">Front</text><text x="240" y="288">Back</text>
  </svg>`;
}
const cap = t => t.replace(/^./, c => c.toUpperCase());
const nameList = ms => { const n = ms.map(m => (MUSCLE_NAME[m] || m).toLowerCase()); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] };
function muscleCard() {
  if (!db.workouts.length && !db.active && !db.routines.length) return '';
  const load = loadNow(), tgt = todayMuscles();
  const over = Object.keys(load).filter(m => levelOf(load[m].sets) === 'over').sort((a, b) => load[b].sets - load[a].sets);
  const idle = Object.keys(GROUPS).filter(g => GROUPS[g] && !GROUPS[g].some(m => load[m]));
  const tired = [...tgt].filter(m => over.includes(m));
  let note;
  if (tired.length) note = `<p class="mm-note warn">${icon('flame')}<span>Today hits your ${nameList(tired)}, already past ${ZONE.over} sets this week. Go lighter or swap in something else.</span></p>`;
  else if (over.length) note = `<p class="mm-note warn">${icon('flame')}<span>${cap(nameList(over.slice(0, 2)))} ${over.length > 1 ? 'are' : 'is'} past ${ZONE.over} sets this week. Give ${over.length > 1 ? 'them' : 'it'} a few lighter days.</span></p>`;
  else if (!Object.keys(load).length) note = `<p class="mm-note">${icon('sparkle')}<span>Log a workout and the muscles you trained light up here.</span></p>`;
  else if (idle.length && idle.length < 6) note = `<p class="mm-note">${icon('bolt')}<span>Nothing for ${nameList(idle.slice(0, 3))} yet this week.</span></p>`;
  else note = `<p class="mm-note">${icon('check')}<span>Every area got work this week, none overdone.</span></p>`;
  return `<section class="card mm-card">
    <div class="week-top"><h2>Muscles</h2><span class="muted">Last 7 days</span></div>
    ${note}
    ${bodySvg(load, tgt)}
    <p class="mm-read" id="mread" aria-live="polite">Tap a muscle to see its week</p>
    <ul class="mm-key">
      <li><i class="k0"></i>Rested</li><li><i class="k1"></i>Worked</li><li><i class="k3"></i>${ZONE.good}–${ZONE.over} sets</li><li><i class="kx"></i>Over ${ZONE.over}</li>
      ${tgt.size ? '<li><i class="kt"></i>Today</li>' : ''}
    </ul>
  </section>`;
}
function muscleInfo(m) {
  const o = loadNow()[m], name = MUSCLE_NAME[m] || m, lv = levelOf(o?.sets || 0);
  if (!o) return `${name}: not trained this week`;
  const when = dayKey(o.last) === dayKey(Date.now()) ? 'today' : `last on ${dayName(new Date(o.last).getDay())}`;
  const verdict = lv === 'over' ? ', more than most people recover from' : lv === 'l3' ? ', right in the growth range' : `, ${Math.ceil(ZONE.good - o.sets)} more to hit the growth range`;
  return `${name}: ${plural(o.sets, 'set')} this week, ${when}${verdict}`;
}

function chips(list) { return list.length ? `<ul class="tags">${list.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` : '' }
function faces(ex) {
  const pics = ex.slice(0, 4).map(x => `<span class="face">${thumb(find(x.id))}</span>`).join('');
  const more = ex.length > 4 ? `<span class="face more">+${ex.length - 4}</span>` : '';
  return `<div class="faces">${pics}${more}</div>`;
}

function hero() {
  const a = db.active, now = new Date(), today = dayKey(now);
  if (a) return `<section class="hero live">
    <p class="eyebrow"><i class="pulse"></i>In progress</p>
    <h2>${esc(a.name || 'Workout')}</h2>
    <p class="meta"><span id="elapsed" class="num">${clock(a.start)}</span> · ${plural(setCount(a), 'set')} logged</p>
    <button class="btn primary big" data-act="start">${icon('play')}Resume workout</button>
  </section>`;
  const due = db.routines.filter(r => r.days.includes(now.getDay()));
  const doneW = r => db.workouts.find(w => w.name === r.name && dayKey(w.start) === today);
  const todo = due.filter(r => !doneW(r)), done = due.filter(doneW), next = nextUp();
  if (todo.length) {
    const r = todo[0];
    return `<section class="hero">
      <p class="eyebrow">Today's workout</p>
      <h2>${esc(r.name)}</h2>
      <p class="meta">${plural(r.ex.length, 'exercise')} · about ${estMin(r.ex)} min</p>
      ${chips(groupsOf(r.ex).slice(0, 3))}
      ${faces(r.ex)}
      <button class="btn primary big" data-act="run" data-id="${r.id}">${icon('play')}Start workout</button>
      <button class="btn quiet" data-act="routine" data-id="${r.id}">Preview exercises</button>
    </section>
    ${todo.slice(1).map(o => `<button class="row-card" data-act="run" data-id="${o.id}">
      <span class="tile">${icon('play')}</span><span><b>Also today: ${esc(o.name)}</b><small>${plural(o.ex.length, 'exercise')}</small></span>${icon('chev', 'ic chev')}</button>`).join('')}`;
  }
  if (done.length) {
    const w = doneW(done[0]);
    return `<section class="hero done">
      <p class="eyebrow ok">${icon('check')}Done today</p>
      <h2>${esc(done[0].name)}</h2>
      <div class="kpis">
        <div><b class="num">${dur(w.start, w.end)}</b><small>time</small></div>
        <div><b class="num">${setCount(w)}</b><small>sets</small></div>
        <div><b class="num">${fmtNum(volume(w))}</b><small>lbs moved</small></div>
      </div>
      ${next ? `<p class="meta">Up next: <b>${esc(next.r.name)}</b>, ${whenText(next.k)}</p>` : ''}
    </section>`;
  }
  if (next) return `<section class="hero rest">
    <p class="eyebrow">${icon('moon')}Rest day</p>
    <h2>${stretchedToday() ? 'Stretched today' : 'Stretch and recover'}</h2>
    <p class="meta">${stretchedToday() ? 'Nice. Rest up for the next one.' : `Suggested: ${plural(stretchPlan().length, 'stretch', 'stretches')} for what you trained lately · about ${stretchPlan().length * 1.5 | 0} min`}</p>
    ${stretchedToday() ? '' : `<button class="btn primary big" data-act="stretch">${icon('play')}Start stretching</button>`}
    <p class="meta">Up next: <b>${esc(next.r.name)}</b>, ${whenText(next.k)} · ${plural(next.r.ex.length, 'exercise')}</p>
    <button class="btn ${stretchedToday() ? 'secondary big' : 'quiet'}" data-act="run" data-id="${next.r.id}">${stretchedToday() ? icon('play') : ''}Do ${esc(next.r.name)} now</button>
  </section>`;
  const steps = QUIZ.length + 2;
  return `<section class="hero intro">
    <p class="eyebrow">${icon('sparkle')}Get started</p>
    <h2>Plan your training week</h2>
    <p class="meta">${db.quiz ? `You're on step ${db.quiz.step + 1} of ${steps}. Pick up where you left off.` : 'Answer a few quick questions and Rep builds every session for you.'}</p>
    <button class="btn primary big" data-act="quiz">${db.quiz ? 'Finish planning' : 'Plan my week'}</button>
  </section>`;
}

function stats() {
  if (!db.workouts.length) return '';
  const wk = monday(Date.now()), inWeek = db.workouts.filter(w => new Date(w.start) >= wk);
  // Streak: weeks in a row with at least one workout, counting this week only once it has one.
  const weeks = new Set(db.workouts.map(w => +monday(w.start)));
  let streak = 0;
  for (let m = new Date(wk), first = true; ; first = false) {
    if (weeks.has(+m)) streak++;
    else if (!first) break;
    m.setDate(m.getDate() - 7);
    if (streak === 0 && !first) break;
  }
  const vol = inWeek.reduce((n, w) => n + volume(w), 0);
  return `<section class="stats">
    <div class="stat">${icon('bolt')}<b class="num">${inWeek.length}</b><small>${inWeek.length === 1 ? 'workout' : 'workouts'} this week</small></div>
    <div class="stat">${icon('flame')}<b class="num">${streak}</b><small>${streak === 1 ? 'week' : 'weeks'} in a row</small></div>
    <div class="stat">${icon('stack')}<b class="num">${fmtNum(vol)}</b><small>lbs this week</small></div>
  </section>`;
}

function routineRow(r) {
  const wd = new Date().getDay(), today = r.days.includes(wd);
  return `<li><button class="row-card" data-act="routine" data-id="${r.id}">
    <span class="tile day${today ? ' on' : ''}">${r.days.length ? dayName(DAYS.find(d => r.days.includes(d))) : esc(r.name.trim()[0] || 'R')}</span>
    <span><b>${esc(r.name)}</b><small>${[r.days.length > 1 || !r.days.length ? daysText(r.days) : '', plural(r.ex.length, 'exercise'), r.ex.length ? `about ${estMin(r.ex)} min` : ''].filter(Boolean).join(' · ')}</small></span>
    ${icon('chev', 'ic chev')}
  </button></li>`;
}

function home() {
  const now = new Date();
  return `
  <header class="top">
    <div><p class="date">${day(now, true)}</p><h1 class="large">${greeting()}</h1></div>
    <button class="icon-btn" data-act="settings" aria-label="Settings">${icon('gear')}</button>
  </header>
  ${hero()}
  ${ciPrompt()}
  ${gearCard()}
  ${acctCard()}
  ${!db.active && (db.routines.length || db.workouts.length) ? `<button class="row-card quick" data-act="start">
    <span class="tile">${icon('plus')}</span><span><b>Quick start</b><small>Empty workout, add as you go</small></span>${icon('chev', 'ic chev')}</button>` : ''}
  ${weekStrip()}
  ${muscleCard()}
  ${stats()}
  <div class="sec-head"><h2>Routines</h2><button class="chip-btn" data-act="new-routine">${icon('plus')}New</button></div>
  ${db.routines.length
    ? `<ul class="list">${db.routines.map(routineRow).join('')}</ul>
       <button class="row-card subtle" data-act="quiz"><span class="tile">${icon('sparkle')}</span><span><b>${db.quiz ? 'Finish your recommended plan' : 'Build a new plan'}</b><small>From your days, goals and equipment</small></span>${icon('chev', 'ic chev')}</button>`
    : `<div class="empty-card"><p>Routines are workouts you repeat, like Push or Leg day. Make your own, or let Rep plan them.</p>
       <button class="btn secondary" data-act="new-routine">${icon('plus')}Create a routine</button></div>`}
  ${!db.active && !db.routines.length && !db.workouts.length ? `<button class="btn quiet" data-act="start">Or start an empty workout</button>` : ''}
  ${tabbar()}`;
}

// Signed out (and accounts are set up): the way in to saving your progress.
function acctCard() {
  if (!Cloud.ready || Cloud.signedIn()) return '';
  return `<button class="row-card acct" data-act="login"><span class="tile">${icon('cloud')}</span>
    <span><b>Log in to save progress</b><small>Right now your workouts are only on this phone</small></span>${icon('chev', 'ic chev')}</button>`;
}

function tabbar() {
  const cur = view === 'picker' ? 'library' : view;
  const tab = (v, label, ic) => `<button data-act="nav" data-v="${v}"${cur === v ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></button>`;
  return `<nav class="tabbar">
    ${tab('home', 'Today', 'home')}
    ${tab('library', 'Exercises', 'library')}
    ${tab('history', 'History', 'history')}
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
  const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  const inMonth = db.workouts.filter(w => new Date(w.start) >= m0);
  const mins = inMonth.reduce((n, w) => n + (new Date(w.end || w.start) - new Date(w.start)) / 60000, 0);
  return `
  <header class="top"><div><p class="date">${plural(db.workouts.length, 'workout')} logged</p><h1 class="large">History</h1></div></header>
  ${db.workouts.length ? `<section class="stats two">
    <div class="stat">${icon('bolt')}<b class="num">${inMonth.length}</b><small>workouts this month</small></div>
    <div class="stat">${icon('clock')}<b class="num">${mins >= 60 ? `${(mins / 60).toFixed(1)}` : Math.round(mins)}</b><small>${mins >= 60 ? 'hours' : 'minutes'} this month</small></div>
  </section>` : ''}
  <section class="card cal">
    <div class="week-top"><h2 id="month">${month(sel)}</h2><span class="muted">Swipe for past weeks</span></div>
    <div class="strip" id="strip">${weeks.map(m => {
      const thu = new Date(m); thu.setDate(m.getDate() + 3);
      return `<div class="week" data-m="${month(thu)}">${[0, 1, 2, 3, 4, 5, 6].map(n => {
        const d = new Date(m); d.setDate(m.getDate() + n);
        const k = dayKey(d);
        return `<button data-act="sel" data-k="${k}" aria-pressed="${k === selDay}"${k === today ? ' class="today"' : ''}${k > today ? ' disabled' : ''}
          aria-label="${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${done.has(k) ? ', workout logged' : ''}">
          <small>${dayName(d.getDay())[0]}</small><b>${d.getDate()}</b><i${done.has(k) ? ' class="dot"' : ''}></i></button>`;
      }).join('')}</div>`;
    }).join('')}</div>
  </section>
  <div class="sec-head"><h2>${selDay === today ? 'Today' : day(sel, true)}</h2></div>
  ${list.length ? list.map(([w, i]) => `<section class="card day-w">
    <div class="dw-head"><div><h3>${esc(w.name || 'Workout')}</h3><p class="muted">${time(w.start)}${w.feel ? ` · felt ${FEELW.find(f => f[0] === w.feel)[1].toLowerCase()}` : ''}</p></div>
      <button class="icon-btn small" data-act="del-past" data-i="${i}" aria-label="Delete this workout">${icon('trash')}</button></div>
    <div class="kpis small">
      <div><b class="num">${dur(w.start, w.end)}</b><small>time</small></div>
      <div><b class="num">${setCount(w)}</b><small>sets</small></div>
      <div><b class="num">${fmtNum(volume(w))}</b><small>lbs moved</small></div>
    </div>
    ${pexList(w)}
  </section>`).join('') : `<div class="empty-card center">${icon('history', 'ic big')}<p>${db.workouts.length ? 'No workout logged this day.' : 'Finish a workout and it shows up here, with every set.'}</p></div>`}
  ${tabbar()}`;
}

function pexList(w) {
  return `<div class="pex-list">${w.ex.map(x => {
    const top = topSet(x);
    return `<details class="pex">
      <summary>
        <span class="thumb">${thumb(find(x.id))}</span>
        <span><b>${esc(x.n)}</b><small>${plural(x.sets.length, 'set')} · best ${lbs(top.w)}${top.w > 0 ? ' lbs' : ''} × ${top.r}</small></span>
        ${icon('down', 'ic chev')}
      </summary>
      ${setRows(x)}
      <button class="link-btn" data-act="info" data-id="${esc(x.id)}">See progress ${icon('chev')}</button>
    </details>`;
  }).join('')}</div>`;
}

function setRows(x) {
  return `<ol class="sets">${x.sets.map((s, j) => `
    <li><span class="n">${j + 1}</span><b class="num">${lbs(s.w)}</b><small>${s.w > 0 ? 'lbs' : ''}</small><i>×</i><b class="num">${s.r}</b><small>${unit(x)}</small></li>`).join('')}</ol>`;
}

// Timed targets ("30 sec", "10–15 min") log their number in that unit instead of reps.
// Planks, holds and stretches added with no target count in seconds too.
const HOLDY = /plank|\bhold\b|wall sit|hollow|\bl-sit|dead hang|stretch/i;
const unit = x => (/min/.test(x.t?.r) ? 'min' : /sec/.test(x.t?.r) ? 'sec' : !x.t?.r && HOLDY.test(x.n || '') ? 'sec' : 'reps');
// goal 0 = no target (empty workout): one set marks it done, but the form stays open for more.
const goal = x => (x.t?.s ? x.t.s + (x.more || 0) : 0);
const isDone = x => (goal(x) ? x.sets.length >= goal(x) : x.sets.length > 0);
const restLeft = () => Math.max(0, Math.ceil((db.active?.rest - Date.now()) / 1000)) || 0;
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
// The number in a timed target: "30–60 sec" → 30, "3 × 40 sec" → 40, "10–15 min" → 10.
const timedNum = r => { const m = /(\d+)(?:\s*[–-]\s*\d+)?\s*(sec|min)/.exec(r || ''); return m ? +m[1] : parseInt(r) || '' };
const nextEx = i => {
  const ex = db.active.ex, after = ex.findIndex((x, j) => j > i && !isDone(x));
  return after >= 0 ? after : ex.findIndex((x, j) => j !== i && !isDone(x));
};
// Sets done against sets planned, for the progress bar. Untargeted exercises count what's logged (at least 1).
const progressOf = a => {
  let done = 0, all = 0;
  for (const x of a.ex) { const g = goal(x) || Math.max(1, x.sets.length); all += g; done += Math.min(x.sets.length, g) }
  return all ? done / all : 0;
};

// Floating rest timer: a ring that empties, with nudges. Lives above the workout footer.
const RING = 2 * Math.PI * 26;
function restDock() {
  const a = db.active, left = restLeft(), total = a.restTotal || left || 1;
  return `<div class="rest-dock" role="timer" aria-label="Rest timer">
    <div class="ring"><svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="26"/>
      <circle id="restring" class="fg" cx="30" cy="30" r="26" stroke-dasharray="${RING}" stroke-dashoffset="${RING * (1 - left / total)}"/></svg></div>
    <div class="rest-txt"><small>Rest</small><b id="rest" class="num">${mmss(left)}</b></div>
    <div class="rest-btns">
      <button data-act="rest" data-d="-15" aria-label="15 seconds less">−15</button>
      <button data-act="rest" data-d="15" aria-label="15 seconds more">+15</button>
      <button class="skip" data-act="rest" data-d="0">Skip</button>
    </div>
  </div>`;
}

// Countdown clock for holds, stretches and timed cardio. Lives in db.active.hold so a reload keeps it:
// { i, total } plus end (running), left (paused) or ready (the 3-second get-ready before it starts).
const HRING = 2 * Math.PI * 70, READY = 3;
const holdOf = i => (db.active?.hold?.i === i ? db.active.hold : null);
function holdLeft(h) {
  if (!h) return 0;
  if (h.ready) return h.total;
  if (h.end) return Math.max(0, Math.ceil((h.end - Date.now()) / 1000));
  return h.left ?? h.total;
}
function holdCard(x, i, val) {
  const u = unit(x), base = Math.max(5, (+val || 30) * (u === 'min' ? 60 : 1));
  const h = holdOf(i), total = h?.total || base, left = h ? holdLeft(h) : total;
  const ready = h?.ready ? Math.max(1, Math.ceil((h.ready - Date.now()) / 1000)) : 0;
  const running = !!(h?.end || h?.ready), paused = h && !running && left < total;
  const kind = u === 'min' ? 'Time' : /stretch/i.test(x.n) ? 'Stretch' : 'Hold';
  return `<div class="card hold-card${running ? ' on' : ''}" role="timer" aria-label="${kind} timer">
    <div class="hold-ring"><svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="70"/>
      <circle id="holdring" class="fg" cx="80" cy="80" r="70" stroke-dasharray="${HRING}" stroke-dashoffset="${HRING * (1 - left / total)}"/></svg>
      <div class="hold-txt"><small id="holdlbl">${ready ? 'Get ready' : paused ? 'Paused' : kind}</small><b id="hold" class="num">${ready || mmss(left)}</b></div></div>
    <div class="hold-btns">${running
      ? `<button class="btn secondary" data-act="hold-pause" data-i="${i}">${icon('pause')}Pause</button><button class="btn secondary" data-act="hold-done" data-i="${i}">${icon('check')}Done early</button>`
      : paused
      ? `<button class="btn secondary" data-act="hold-reset" data-i="${i}">Reset</button><button class="btn primary" data-act="hold-go" data-i="${i}">${icon('play')}Resume</button>`
      : `<button class="adj" data-act="hold-adj" data-i="${i}" data-t="${total}" data-d="-${u === 'min' ? 60 : 15}" aria-label="Less time">−${u === 'min' ? '1m' : '15'}</button>
         <button class="btn primary" data-act="hold-go" data-i="${i}" data-t="${total}">${icon('play')}Start</button>
         <button class="adj" data-act="hold-adj" data-i="${i}" data-t="${total}" data-d="${u === 'min' ? 60 : 15}" aria-label="More time">+${u === 'min' ? '1m' : '15'}</button>`}</div>
    <p class="muted hold-note">${running || paused ? 'Rep logs the set when the clock hits zero.' : 'Tap Start, get into position, and Rep logs the set when time is up.'}</p>
  </div>`;
}
// Keep the screen awake while the clock runs, where the browser allows it.
let wake = null;
const keepAwake = on => {
  try {
    if (on && !wake && navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { wake = l }, () => {});
    if (!on && wake) { wake.release(); wake = null }
  } catch {}
};
// Time's up (or Done early): log the set in the exercise's unit, with the weight from the form if any.
function holdLog(i, secs) {
  const a = db.active, x = a.ex[i], h = a.hold;
  a.hold = null; keepAwake(false);
  if (!x || secs < 1) { save(); render(); return }
  const wIn = document.querySelector(`form.log[data-i="${i}"] input[name=w]`);
  const r = unit(x) === 'min' ? Math.max(1, Math.round(secs / 60)) : secs;
  beep(); navigator.vibrate?.([200, 100, 200]);
  logSet(i, { w: parseFloat(wIn?.value) || 0, r });
  if (h && secs >= h.total) toast(`${unit(x) === 'min' ? mmss(secs) : `${secs} sec`} done`);
}
function holdTick() {
  const a = db.active, h = a?.hold;
  if (!h) return;
  if (h.ready && Date.now() >= h.ready) { h.end = Date.now() + (h.left ?? h.total) * 1000; h.ready = null; h.left = null; save(); beep() }
  const left = holdLeft(h);
  if (h.end && !left) return holdLog(h.i, h.total);
  const t = document.getElementById('hold');
  if (!t) return;
  t.textContent = h.ready ? Math.max(1, Math.ceil((h.ready - Date.now()) / 1000)) : mmss(left);
  document.getElementById('holdlbl').textContent = h.ready ? 'Get ready' : /stretch/i.test(a.ex[h.i]?.n) ? 'Stretch' : unit(a.ex[h.i]) === 'min' ? 'Time' : 'Hold';
  document.getElementById('holdring').setAttribute('stroke-dashoffset', HRING * (1 - left / h.total));
}

function stepper(name, val, d, label) {
  return `<div class="field"><span>${label}</span><div class="num-in">
    <button type="button" data-act="bump" data-d="-${d}" aria-label="Less ${label}">${icon('minus')}</button>
    <input name="${name}" class="num" inputmode="${name === 'w' ? 'decimal' : 'numeric'}" pattern="${name === 'w' ? '\\d*\\.?\\d*' : '[1-9]\\d*'}"${name === 'r' ? ' required' : ''}
      value="${val || ''}" placeholder="${name === 'w' ? 'BW' : '0'}" aria-label="${name === 'w' ? 'Weight in lbs, empty for bodyweight' : label}">
    <button type="button" data-act="bump" data-d="${d}" aria-label="More ${label}">${icon('plus')}</button>
  </div></div>`;
}

function dots(x) {
  const g = goal(x) || Math.max(1, x.sets.length);
  return `<span class="dots" aria-hidden="true">${Array.from({ length: Math.min(g, 8) }, (_, j) => `<i${j < x.sets.length ? ' class="on"' : ''}></i>`).join('')}</span>`;
}

function overview() {
  const a = db.active, n = a.ex.findIndex(x => !isDone(x));
  if (!a.ex.length) return `<div class="empty-card center">${icon('library', 'ic big')}<p>Add your first exercise to start logging sets.</p>
    <button class="btn primary" data-act="pick">${icon('plus')}Add exercises</button></div>`;
  return `
  ${locBar(a)}
  ${setCount(a) ? '' : startNote(a)}
  <ul class="ex-list">${a.ex.map((x, j) => `<li class="${x.sets.length ? '' : 'can-swap'}"><button class="ex-card${j === n ? ' next' : ''}${isDone(x) ? ' done' : ''}" data-act="cur" data-i="${j}">
    <span class="thumb">${thumb(find(x.id))}</span>
    <span class="ex-main"><b>${esc(x.n)}</b>
      <small>${[goal(x) ? `${x.sets.length} of ${goal(x)} sets · ${esc(x.t.r)}${unit(x) === 'reps' ? ' reps' : ''}` : x.sets.length ? plural(x.sets.length, 'set') : 'No sets yet',
        !x.sets.length && tip(x)?.w ? `${tip(x).w} lbs` : ''].filter(Boolean).join(' · ')}</small>
      ${x.was ? `<small class="was">${icon('swap')}Instead of ${esc(x.was)}</small>` : ''}
      ${dots(x)}</span>
    ${isDone(x) ? `<span class="tick on" aria-label="Done">${icon('check')}</span>` : j === n ? '<span class="up-next">Next</span>' : `<span class="tick" aria-label="Not done"></span>`}
  </button>${x.sets.length ? '' : `<button class="swap-btn${gearNote(x.id) || x.off ? ' warn' : ''}" data-act="swap" data-i="${j}" aria-label="Swap ${esc(x.n)}">${icon('swap')}</button>`}</li>`).join('')}</ul>
  <button class="dash-btn" data-act="pick">${icon('plus')}Add exercises</button>
  <div class="foot-bar">${a.rest ? restDock() : ''}
    ${n < 0
      ? `<button class="btn primary big" data-act="finish">${icon('check')}Finish workout</button>`
      : `<button class="btn primary big" data-act="cur" data-i="${n}">${icon('play')}<span class="lbl">${setCount(a) ? 'Continue' : 'Start'} with ${esc(a.ex[n].n)}</span></button>`}
  </div>`;
}

function step(x, i) {
  const a = db.active, prev = lastTime(x.id), u = unit(x), c = x.sets.length, e = find(x.id);
  const rows = goal(x) ? Math.max(goal(x), c) : c + 1, done = goal(x) && c >= goal(x);
  // Next set's starting numbers: the last set, moved a step if you rated it; else today's suggestion.
  const sg = u === 'reps' ? tip(x) : null, ls = x.sets.at(-1);
  const seed = ls ? adjust(ls, ls.f, e)
    : sg ? { w: sg.w || '', r: parseInt(sg.r) || '' }
    : prev?.sets[c] || prev?.sets.at(-1) || { w: '', r: u === 'reps' ? parseInt(x.t?.r) || '' : timedNum(x.t?.r) };
  const prevTxt = j => (prev?.sets[j] ? `${lbs(prev.sets[j].w)} × ${prev.sets[j].r}` : '—');
  const n = nextEx(i), strong = done || (!goal(x) && c);
  return `
  <div class="ex-hero">
    <button class="ex-pic" data-act="info" data-id="${esc(x.id)}" aria-label="How to do ${esc(x.n)}">${e?.i?.length ? pic(e.i[0], 'alt=""') : thumb(e)}<span class="how">${icon('info')}How to</span></button>
    <div class="ex-title">
      <p class="eyebrow">Exercise ${i + 1} of ${a.ex.length}</p>
      <h2>${esc(x.n)}</h2>
      ${x.t ? `<p class="target">${icon('bolt')}Target ${tgt(x.t)}${u === 'reps' ? ' reps' : ''}</p>` : ''}
    </div>
  </div>
  ${!c && (x.off || gearNote(x.id)) ? `<div class="note-card warn">${icon('swap')}<p>${x.off ? 'You said this felt off last time.' : `${gearNote(x.id)}.`}</p><button class="chip-btn" data-act="swap" data-i="${i}">${x.off ? 'Try a swap' : 'Swap it'}</button></div>` : ''}
  ${sg ? coachCard(sg) : ''}
  ${u !== 'reps' && !done ? holdCard(x, i, seed.r) : ''}
  <div class="set-table">
    <div class="st-head"><span>Set</span><span>Last time</span><span>${u === 'reps' ? 'lbs × reps' : `lbs × ${u}`}</span><span></span></div>
    <ol>${Array.from({ length: rows }, (_, j) => {
      const s = x.sets[j];
      if (s) return `<li class="st-row logged${flash?.[0] === i && flash[1] === j ? ' new' : ''}">
        <span class="sn">${j + 1}</span><span class="pv">${prevTxt(j)}</span>
        <span class="val"><b class="num">${lbs(s.w)}</b>${s.w > 0 ? '<small>lbs</small>' : ''}<i>×</i><b class="num">${s.r}</b><small>${u}</small></span>
        <button class="tick on" data-act="rm-set" data-i="${i}" data-j="${j}" aria-label="Undo set ${j + 1}">${icon('check')}</button></li>`;
      if (j > c) return `<li class="st-row todo"><span class="sn">${j + 1}</span><span class="pv">${prevTxt(j)}</span><span class="val"></span><span class="tick"></span></li>`;
      return `<li class="st-row cur"><form class="log" data-i="${i}">
        <p class="log-top"><span>Set ${j + 1}${goal(x) ? ` of ${goal(x)}` : ''}</span>${prev?.sets[j] ? `<span class="muted">Last time ${prevTxt(j)}</span>` : ''}</p>
        ${c ? feelRow(x, i) : ''}
        <div class="io">${stepper('w', seed.w, 5, 'lbs')}${stepper('r', seed.r, 1, u)}</div>
        <button class="btn primary big">${icon('check')}Log set</button>
      </form></li>`;
    }).join('')}</ol>
  </div>
  ${done ? `<div class="card feel-card">${feelRow(x, i)}</div>` : ''}
  <div class="ex-tools">
    ${done ? `<button class="chip-btn" data-act="more" data-i="${i}">${icon('plus')}Add a set</button>` : ''}
    ${c ? '' : `<button class="chip-btn" data-act="swap" data-i="${i}">${icon('swap')}Swap</button>`}
    <button class="chip-btn danger" data-act="rm-ex" data-i="${i}">${icon('trash')}Remove</button>
  </div>
  <div class="foot-bar">${a.rest ? restDock() : ''}
    ${n < 0
      ? `<button class="btn ${strong ? 'primary' : 'secondary'} big" data-act="finish">${icon('check')}Finish workout</button>`
      : `<button class="btn ${strong ? 'primary' : 'secondary'} big" data-act="cur" data-i="${n}"><span class="lbl">${strong ? 'Next' : 'Skip to'}: ${esc(a.ex[n].n)}</span>${icon('chev')}</button>`}
  </div>`;
}

// Gym, home or quiet home for today: the routine adjusts to fit.
function locBar(a) {
  const loc = a.loc || defaultLoc(), n = a.ex.filter(x => x.was).length;
  const lines = { gym: 'Your routine as planned.', home: `Fits your home equipment${n ? `, ${plural(n, 'exercise')} swapped` : ''}.`,
    quiet: `No jumping or stomping${n ? `, ${plural(n, 'exercise')} swapped` : ''}. Set the dumbbells down gently between sets.` };
  return `<div class="loc-bar"><nav class="seg loc" aria-label="Where are you training today?">${LOCS.map(([v, l]) =>
    `<button data-act="loc" data-v="${v}" aria-pressed="${v === loc}">${l}</button>`).join('')}</nav>
    <p class="loc-note">${lines[loc]}</p></div>`;
}

function coachCard(sg, label = 'Suggested today') {
  const ic = sg.dir === 'up' ? 'up' : sg.dir === 'down' ? 'down' : sg.dir === 'start' ? 'sparkle' : 'bolt';
  return `<div class="coach ${sg.dir}">
    <span class="coach-ic">${icon(ic)}</span>
    <div><small>${label}</small>
      <b><span class="num">${sg.w > 0 ? sg.w : 'BW'}</span>${sg.w > 0 ? '<i>lbs</i>' : ''}<i>×</i><span class="num">${esc(sg.r)}</span><i>reps</i></b>
      <p>${esc(sg.why)}</p></div>
  </div>`;
}
// "How did that set feel?" Rating moves the next set's numbers and steers next time's suggestion.
function feelRow(x, i) {
  const ls = x.sets.at(-1);
  return `<div class="feel"><span>How was set ${x.sets.length}?</span><div class="seg3" role="group" aria-label="How set ${x.sets.length} felt">${FEEL.map(([v, l]) =>
    `<button type="button" data-act="feel" data-i="${i}" data-v="${v}" aria-pressed="${ls.f === v}">${l}</button>`).join('')}</div></div>`;
}

function workout() {
  const a = db.active, i = a.ex[a.cur] ? a.cur : null;
  if (a.rest && !restLeft()) a.rest = null;
  return `
  <header class="bar">
    ${i == null ? '<button class="txt" data-act="discard">Discard</button>' : `<button class="txt back" data-act="cur">${icon('back')}All</button>`}
    <div class="ttl"><span>${a.name ? esc(a.name) : 'Workout'}</span><small id="elapsed" class="num">${clock(a.start)}</small></div>
    <button class="pill" data-act="finish">Finish</button>
  </header>
  <div class="prog-line"><i style="width:${progressOf(a) * 100}%"></i></div>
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
    <input id="rname" value="${esc(r.name)}" placeholder="Routine name" required pattern=".*\\S.*" maxlength="40" aria-label="Routine name" autocomplete="off">
  </form>
  <div class="sec-head"><h2>Days</h2><span class="muted">${r.days.length ? daysText(r.days) : 'Pick the days you do it'}</span></div>
  <div class="days">${DAYS.map(d => `<button data-act="day" data-d="${d}" aria-pressed="${r.days.includes(d)}" aria-label="${longDay(d)}">${dayName(d)[0]}</button>`).join('')}</div>
  <div class="sec-head"><h2>Exercises</h2><span class="muted">${r.ex.length ? `about ${estMin(r.ex)} min` : ''}</span></div>
  ${rexList(r.ex, true)}
  <button class="dash-btn" data-act="pick">${icon('plus')}Add exercises</button>
  ${r.id ? `<button class="btn quiet danger" data-act="del-routine">${icon('trash')}Delete routine</button>` : ''}`;
}

function rexList(ex, editable) {
  return ex.length ? `<ul class="rex">${ex.map((x, i) => `<li>
    <button class="thumb" data-act="info" data-id="${esc(x.id)}" aria-label="About ${esc(x.n)}">${thumb(find(x.id))}</button>
    <span class="rex-main"><b>${esc(x.n)}</b>${editable
      ? `<span class="tg"><input data-i="${i}" data-f="s" inputmode="numeric" value="${x.t?.s ?? ''}" placeholder="3" aria-label="Target sets for ${esc(x.n)}"><span>sets of</span>
         <input data-i="${i}" data-f="r" value="${esc(x.t?.r ?? '')}" placeholder="8–12" aria-label="Target reps for ${esc(x.n)}"></span>`
      : x.t ? `<small>${tgt(x.t)}${unit(x) === 'reps' ? ' reps' : ''}${wHint(x)}</small>` : ''}${view !== 'quiz' && gearNote(x.id, profGear()) ? `<small class="needs">${gearNote(x.id, profGear())}</small>` : ''}</span>
    ${editable ? `<span class="rex-tools">
      <button class="icon-btn small${gearNote(x.id, profGear()) ? ' warn' : ''}" type="button" data-act="swap" data-where="routine" data-i="${i}" aria-label="Swap ${esc(x.n)}">${icon('swap')}</button>
      ${i ? `<button class="icon-btn small" type="button" data-act="mv-rex" data-i="${i}" aria-label="Move ${esc(x.n)} up">${icon('up')}</button>` : ''}
      <button class="icon-btn small" type="button" data-act="rm-rex" data-i="${i}" aria-label="Remove ${esc(x.n)}">${icon('close')}</button></span>` : ''}
  </li>`).join('')}</ul>` : `<div class="empty-card"><p>No exercises yet.</p></div>`;
}

function picker() {
  const browse = !pickFor;
  return `${browse ? `<header class="top"><div><p class="date">${EX.length ? `${EX.length.toLocaleString()} exercises` : 'Loading exercises…'}</p><h1 class="large">Exercises</h1></div></header>` : ''}
  <div class="pick-head${browse ? ' browse' : ''}">
    ${browse ? '' : `<header class="bar">
        <button class="txt" data-act="back">Cancel</button>
        <div class="ttl"><span>Add exercises</span></div>
        <span></span>
      </header>`}
    <label class="search">${icon('search')}<input type="search" id="q" placeholder="Search exercises" value="${esc(query)}" autocomplete="off" enterkeyhint="search"></label>
    <nav class="tabs">${Object.keys(GROUPS).map(t =>
      `<button data-act="tab" data-t="${t}" aria-pressed="${t === tab}">${t}</button>`).join('')}</nav>
  </div>
  ${browse ? '' : suggBlock()}
  <div class="grid" id="grid">${grid()}</div>
  ${browse ? tabbar() : `<div class="foot-bar" id="pickbar">${pickBar()}</div>`}`;
}
const pickBar = () => (picked.length
  ? `<button class="btn primary big" data-act="add-picked">${icon('plus')}Add ${plural(picked.length, 'exercise')}</button>`
  : '<p class="hint-bar">Tap exercises to select them</p>');

function results() {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean), g = GROUPS[tab];
  return [...db.custom, ...EX].filter(e =>
    (!g || e.m?.some(m => g.includes(m))) && terms.every(t => e.n.toLowerCase().includes(t)));
}
function card(e) {
  const k = picked.indexOf(e.id), on = k >= 0, tags = (e.m || []).slice(0, 1).join('');
  return pickFor
    ? `<div class="card-ex${on ? ' on' : ''}"><button class="card-hit" data-act="toggle" data-id="${esc(e.id)}" aria-pressed="${on}">
        <span class="card-pic">${thumb(e)}${on ? `<span class="badge">${k + 1}</span>` : ''}</span>
        <span class="card-name">${esc(e.n)}</span>${tags ? `<small>${esc(tags)}</small>` : ''}</button>
        <button class="card-info" data-act="info" data-id="${esc(e.id)}" aria-label="About ${esc(e.n)}">${icon('info')}</button></div>`
    : `<div class="card-ex"><button class="card-hit" data-act="info" data-id="${esc(e.id)}">
        <span class="card-pic">${thumb(e)}</span><span class="card-name">${esc(e.n)}</span>${tags ? `<small>${esc(tags)}</small>` : ''}</button></div>`;
}
function grid() {
  const list = results(), q = query.trim();
  if (!EX.length && !db.custom.length) return Array.from({ length: 6 }, () => '<div class="card-ex skel"><span class="card-pic"></span><span class="card-name"></span></div>').join('');
  return (list.length ? '' : `<p class="empty">No exercises match “${esc(q)}”.</p>`)
    + list.slice(0, shown).map(card).join('')
    + (list.length > shown ? '<div class="more" id="more"></div>' : '')
    + (pickFor ? `<button class="custom" data-act="custom">${icon('plus')}<span>Can't find it?<b>Add ${q ? `“${esc(q)}”` : 'your own exercise'}</b></span></button>` : '');
}
function regrid(reset) {
  if (reset) shown = PAGE;
  const g = document.getElementById('grid');
  if (g) { g.innerHTML = grid(); watchMore() }
}
// Loads the next batch of cards when the end of the grid scrolls into view.
let moreObs = null;
function watchMore() {
  moreObs?.disconnect();
  const m = document.getElementById('more');
  if (!m || !('IntersectionObserver' in window)) return;
  moreObs = new IntersectionObserver(es => {
    if (!es.some(e => e.isIntersecting)) return;
    // Append the next batch in place rather than rebuilding the cards already on screen.
    const list = results(), from = shown;
    shown += PAGE;
    m.insertAdjacentHTML('beforebegin', list.slice(from, shown).map(card).join(''));
    if (list.length <= shown) m.remove(); else return;
    moreObs.disconnect();
  }, { rootMargin: '600px' });
  moreObs.observe(m);
}

const QUIZ = [
  { k: 'exp', q: 'How long have you been lifting?', o: [['beginner', 'Under 6 months', 'New to it or coming back'], ['intermediate', '6 months to 2 years', 'Comfortable with the main lifts'], ['advanced', 'More than 2 years', 'Training is routine']] },
  { k: 'goals', multi: true, q: 'What are your goals?', sub: 'Pick all that apply.',
    o: [['muscle', 'Build muscle'], ['strength', 'Get stronger'], ['endurance', 'Improve endurance and cardio'], ['mobility', 'Improve flexibility and mobility'], ['fatloss', 'Lose fat']] },
  { k: 'focus', multi: true, q: 'Any muscles to prioritize?', sub: 'Pick any, or skip for a balanced plan.',
    o: [['chest', 'Chest'], ['back', 'Back'], ['shoulders', 'Shoulders'], ['arms', 'Arms'], ['legs', 'Legs'], ['glutes', 'Glutes'], ['core', 'Core']] },
  { k: 'equip', q: 'What equipment do you have?', o: [['gym', 'A full gym', 'Barbells, machines and cables'], ['db', 'Dumbbells only', 'At home or a small gym'], ['bw', 'Just my bodyweight', 'No equipment needed']] },
  { k: 'split', q: 'How do you want to split your week?', sub: 'Each one trains every muscle. They group the days differently.' },
  { k: 'perDay', q: 'How many exercises per session?', sub: 'Stretches and cardio count too. You can change this later.' },
];
// Your history steers the picks: lifts you already do are kept, and ones you said felt off are swapped.
const avoided = () => [...new Set(db.workouts.slice(0, 20).flatMap(w => w.off || []))];
const makePlan = () => buildPlan({ ...quiz, days: DAYS.filter(d => quiz.days.includes(d)), known: knownCounts(), avoid: avoided() })
  .map((r, i) => ({ ...r, id: `r${Date.now()}${i}`, ex: r.ex.map(x => ({ ...x, n: find(x.id)?.n || x.id })) }));

function quizView() {
  const st = quiz.step, last = QUIZ.length + 1;
  const head = `<header class="bar">
    ${st ? `<button class="txt back" data-act="q-back">${icon('back')}Back</button>` : '<span></span>'}
    <div class="ttl"><span class="steps-txt">${st < last ? `Step ${st + 1} of ${last + 1}` : 'Your plan'}</span></div>
    <button class="txt end" data-act="q-close">Close</button>
  </header>
  <div class="prog-line"><i style="width:${(st + 1) / (last + 1) * 100}%"></i></div>`;
  if (st === 0) {
    const n = quiz.days.length;
    return `${head}
    <h1 class="q">Which days can you train?</h1>
    <p class="muted q-sub">Pick 2 to 6. Your plan is built around them.</p>
    <div class="days big">${DAYS.map(d => `<button data-act="q-day" data-d="${d}" aria-pressed="${quiz.days.includes(d)}" aria-label="${longDay(d)}"><small>${dayName(d)}</small></button>`).join('')}</div>
    <p class="muted center q-count">${n ? `${plural(n, 'day')} a week` : ''}</p>
    <div class="foot-bar"><button class="btn primary big" data-act="q-next"${n >= 2 && n <= 6 ? '' : ' disabled'}>Continue</button></div>`;
  }
  if (st < last) {
    const { k, q, o, multi, sub } = QUIZ[st - 1];
    if (k === 'split') {
      const n = quiz.days.length, ks = splitsFor(n, quiz.equip), cur = splitKey(n, quiz.split, quiz.equip, quiz.alt);
      return `${head}
      <h1 class="q">${q}</h1>
      <p class="muted q-sub">${sub}</p>
      <div class="opts split">${ks.map((key, j) => {
        const sp = SPLITS[key], names = sp.by[n], base = [...new Set(names.map(d => d.replace(/ 2$/, '')))];
        return `<button data-act="q-split" data-v="${key}" aria-pressed="${key === cur}">
          <span><b>${sp.label}${j ? '' : '<em class="rec">Suggested</em>'}</b><small>${sp.blurb}</small>
          <small class="split-days">${base.map(esc).join(' · ')}${base.length < names.length ? ', twice a week' : ''}</small></span><i class="mark">${icon('check')}</i></button>`;
      }).join('')}</div>
      <div class="foot-bar"><button class="btn primary big" data-act="q-next">Continue</button></div>`;
    }
    if (k === 'perDay') return `${head}
    <h1 class="q">${q}</h1>
    <p class="muted q-sub">${sub}</p>
    <div class="big-step">
      <button data-act="q-per" data-d="-1" aria-label="Fewer"${quiz.perDay <= 4 ? ' disabled' : ''}>${icon('minus')}</button>
      <div><b class="num" id="perday">${quiz.perDay}</b><small>exercises</small></div>
      <button data-act="q-per" data-d="1" aria-label="More"${quiz.perDay >= 10 ? ' disabled' : ''}>${icon('plus')}</button>
    </div>
    <p class="muted center">About ${Math.round(quiz.perDay * 8 / 5) * 5} minutes a session</p>
    <div class="foot-bar"><button class="btn primary big" data-act="q-next">Build my plan</button></div>`;
    const on = v => (multi ? quiz[k].includes(v) : quiz[k] === v);
    const home = k === 'equip' && quiz.equip && quiz.equip !== 'gym';
    return `${head}
    <h1 class="q">${q}</h1>
    ${sub ? `<p class="muted q-sub">${sub}</p>` : ''}
    <div class="opts${multi ? ' multi' : ''}">${o.map(([v, l, s]) => `<button data-act="${multi ? 'q-toggle' : 'q-pick'}" data-v="${v}" aria-pressed="${on(v)}">
      <span><b>${l}</b>${s ? `<small>${s}</small>` : ''}</span><i class="mark">${icon('check')}</i></button>`).join('')}</div>
    ${multi ? `<div class="foot-bar"><button class="btn primary big" data-act="q-next"${k === 'goals' && !quiz.goals.length ? ' disabled' : ''}>${
      k === 'focus' && !quiz.focus.length ? 'Skip, keep it balanced' : 'Continue'}</button></div>` : ''}
    ${home ? `${kitPicker(quiz.kit || [], 'q-kit')}<div class="foot-bar"><button class="btn primary big" data-act="q-next">Continue</button></div>` : ''}`;
  }
  const plan = makePlan();
  return `${head}
  <h1 class="q">Your plan is ready</h1>
  <p class="muted q-sub">${plan.length} days a week, up to ${quiz.perDay} exercises a session, with a suggested weight for each lift. You can change anything after saving.</p>
  <button class="row-card split-row" data-act="q-to-split"><span class="tile">${icon('stack')}</span><span><small>Split</small><b>${splitLabel(plan.length, quiz.alt, quiz.split, quiz.equip)}</b></span><span class="change">Change</span></button>
  ${db.workouts.length ? `<p class="muted plan-note">${icon('sparkle')}Built around the lifts you already do, so your weights carry over.</p>` : ''}
  ${plan.map(r => `<section class="card plan-r"><div class="dw-head"><h3>${esc(r.name)}</h3><span class="day-pill">${daysText(r.days)}</span></div>${rexList(r.ex, false)}</section>`).join('')}
  <div class="foot-bar${db.routines.length ? ' two' : ''}">${db.routines.length
    ? '<button class="btn secondary big" data-act="q-use" data-mode="add">Add to mine</button><button class="btn primary big" data-act="q-use">Replace mine</button>'
    : '<button class="btn primary big" data-act="q-use">Use this plan</button>'}</div>`;
}

// --- coaching extras: check-in, swaps, tuned sessions, suggestions ---
const FEELW = [['easy', 'Too easy', 'I had plenty left'], ['good', 'Just right', 'Hard, but I got it done'], ['hard', 'Too hard', 'I struggled to finish']];
let ciAt = null; // start time of the workout the open check-in is about
const ciWorkout = () => db.workouts.find(w => w.start === ciAt);

function checkin(w) {
  const lifts = w.ex.filter(x => unit(x) === 'reps');
  return `<div class="checkin">
    <h3 class="sheet-h">${icon('sparkle')}How did the workout feel?</h3>
    <div class="feelw" role="group" aria-label="How the workout felt">${FEELW.map(([v, l, sub]) =>
      `<button data-act="checkin" data-v="${v}" aria-pressed="${w.feel === v}"><b>${l}</b><small>${sub}</small></button>`).join('')}</div>
    ${w.feel ? `<p class="ci-note">${icon('check')}<span>${feelNote(w)}</span></p>
    ${lifts.length ? `<h3 class="sheet-h">Did any exercise feel off?</h3>
    <p class="muted ci-sub">Tap any that hurt or didn't feel right. Rep suggests a swap next time.</p>
    <div class="offs">${lifts.map(x => `<button data-act="off" data-id="${esc(x.id)}" aria-pressed="${(w.off || []).includes(x.id)}">${esc(x.n)}</button>`).join('')}</div>` : ''}` : ''}
  </div>`;
}
function feelNote(w) {
  const r = routineOf(w), n = tuneOf(r), was = w.tb ?? n;
  if (w.feel === 'easy') return n > was
    ? `Two easy ones in a row, so ${esc(r.name)} gets 1 more set on its first two lifts.`
    : `Weights go up a step wherever every set was in range.${r ? ` If ${esc(r.name)} feels easy again next time, Rep adds a set too.` : ''}`;
  if (w.feel === 'hard') return `Rep holds your weights next time${r ? ` and takes a set off the smaller lifts in ${esc(r.name)}` : ''}.`;
  return 'Rep keeps building as planned.';
}
// Home nudge for a recent workout that hasn't had its check-in.
function ciPrompt() {
  const w = db.workouts.find(w => !isStretchDay(w));
  if (db.active || !w || w.feel || w.noCheck || Date.now() - new Date(w.end || w.start) > 36 * 36e5) return '';
  return `<button class="row-card ci-prompt" data-act="checkin-open"><span class="tile on">${icon('sparkle')}</span>
    <span><b>How did ${esc(w.name || 'your workout')} feel?</b><small>Tell Rep so your next session is tuned</small></span>${icon('chev', 'ic chev')}</button>`;
}
const tuneNote = n => (n ? `<p class="ci-note">${icon(n > 0 ? 'up' : 'down')}<span>${n > 0
  ? `Tuned from your check-ins: ${plural(n, 'more set')} on the first two lifts.`
  : 'Tuned from your check-in: 1 less set on the smaller lifts.'}</span></p>` : '');
// Shown before the first set: what Rep changed for this session and why.
function startNote(a) {
  const off = a.ex.filter(x => x.off).map(x => esc(x.n));
  const lines = [];
  if (a.tune > 0) lines.push(`Your last check-ins felt easy, so ${plural(a.tune, 'more set')} on the first two lifts.`);
  if (a.tune < 0) lines.push('Your last check-in felt too hard, so 1 less set on the smaller lifts.');
  if (off.length) lines.push(`You said ${off.join(' and ')} felt off last time. Open ${off.length > 1 ? 'them' : 'it'} to try a swap.`);
  return lines.length ? `<div class="note-card">${icon('sparkle')}<p>${lines.join(' ')}</p></div>` : '';
}
// Suggested weight on a routine row. In the plan quiz, your answers stand in for a profile.
function wHint(x) {
  if (unit(x) !== 'reps' || !x.t) return '';
  const sg = suggest(x, find(x.id), pastOf(x.id), view === 'quiz' && quiz ? quiz : db.profile);
  return sg?.w > 0 ? ` · ${sg.w} lbs` : '';
}

// Equipment: what you train with (gym, dumbbells, bodyweight) and, at home, any bench or bar.
// kit is always what you have at home. If you train at a gym, home is dumbbells or bodyweight (profile.home).
const equipOf = () => db.profile?.equip || 'gym', kitOf = () => db.profile?.kit || [];
const homeGear = () => ({ equip: equipOf() !== 'gym' ? equipOf() : db.profile?.home || 'db', kit: kitOf() });
// Where today's workout happens: the gym, home, or home with neighbors below (no jumping or stomping).
const LOCS = [['gym', 'Gym'], ['home', 'Home'], ['quiet', 'Quiet home']];
const gearFor = loc => (loc === 'gym' ? { equip: 'gym', kit: [] } : { ...homeGear(), quiet: loc === 'quiet' });
const profGear = () => ({ equip: equipOf(), kit: kitOf() });
const gearNow = () => (db.active?.loc ? gearFor(db.active.loc) : profGear());
const defaultLoc = () => db.loc || (equipOf() === 'gym' ? 'gym' : 'home');
const NOISY = /jump|\bhops?\b|bound|skip|plyo|burpee|slam|throw|toss|sprint|explosive|handstand/i;
const noisy = id => { const e = find(id); return NOISY.test(`${id.replace(/_/g, ' ')} ${e?.n || ''} ${(e?.s || []).slice(0, 2).join(' ')}`) };
const GEAR = { bench: 'a bench', incline: 'an incline bench', bar: 'a pull-up bar', dip: 'dip bars' };
const EQUIP_OK = { gym: () => true, db: e => /^(dumbbell|body only)?$/.test(e.e || ''), bw: e => /^(body only)?$/.test(e.e || '') };
// Why an exercise doesn't work with this gear ("Needs a bench", "Too loud for quiet mode"), or '' when it does.
function gearNote(id, g = gearNow()) {
  const e = find(id);
  if (!e) return '';
  if (!EQUIP_OK[g.equip](e)) return `Needs ${/barbell|e-z/.test(e.e) ? 'a barbell' : /cable/.test(e.e) ? 'a cable machine' : /machine/.test(e.e) ? 'a machine' : 'equipment you don’t have at home'}`;
  if (!fits(id, g.equip, g.kit, e.s)) return `Needs ${GEAR[needOf(id, e.s)] || 'equipment you don’t have'}`;
  if (g.quiet && noisy(id)) return 'Too loud for quiet mode';
  return '';
}
const canDo = (id, g = gearNow()) => !gearNote(id, g);
// Routine exercises your home equipment can't do, as [routine, index].
const misfits = () => db.routines.flatMap(r => r.ex.map((x, i) => [r, i]).filter(([, i]) => gearNote(r.ex[i].id, profGear())));

// Fit today's workout to where you are. Each exercise remembers the routine's version (p), so switching
// back restores it. Exercises with logged sets stay as they are.
function adapt(a, loc) {
  a.loc = loc; db.loc = loc;
  const g = gearFor(loc);
  a.ex.forEach((x, i) => {
    if (x.sets.length) return;
    x.p ||= { id: x.id, n: x.n };
    const inUse = new Set(a.ex.filter((_, j) => j !== i).map(y => y.id));
    let id = x.p.id;
    if (!canDo(id, g)) id = swapOptions({ id }, inUse, g)[0]?.id || id;
    x.id = id; x.n = id === x.p.id ? x.p.n : find(id)?.n || id;
    if (id === x.p.id) delete x.was; else x.was = x.p.n;
  });
}

// Swaps: other exercises for the same job with your equipment, the ones you've done first.
let swapAll = true;
function swapOptions(x, inUse, g = gearNow()) {
  const e = find(x.id), known = knownCounts();
  let ids = alternatives(x.id, g.equip, g.kit);
  if (CARDIO.gym.includes(x.id) || CARDIO.other.includes(x.id)) ids = [...CARDIO.gym, ...CARDIO.other];
  // Not one of Rep's planned lifts: others for the same main muscle that your equipment allows.
  if (ids.filter(id => canDo(id, g)).length < 3 && e?.m?.length) ids = [...ids, ...EX.filter(o => o.m?.[0] === e.m[0] && canDo(o.id, g) && !/stretch|smr|throw|toss|drill|stance|response|release|circles/i.test(o.n)).slice(0, 8).map(o => o.id)];
  return [...new Set(ids)].filter(id => id !== x.id && !inUse.has(id) && find(id) && canDo(id, g))
    .map((id, k) => ({ id, k, last: lastTime(id), n: known[id] || 0 }))
    .sort((a, b) => b.n - a.n || a.k - b.k).slice(0, 8);
}
// where: 'active' (today's workout) or 'routine' (the routine you're editing).
function swapSheet(i, where = 'active') {
  const list0 = where === 'routine' ? draft.ex : db.active.ex, x = list0[i];
  const r = where === 'active' && db.active.rid && db.routines.find(r => r.id === db.active.rid);
  const g = where === 'routine' ? profGear() : gearNow(), list = swapOptions(x, new Set(list0.map(y => y.id)), g), need = gearNote(x.id, g);
  swapAll = true;
  open(`<p class="eyebrow">Swap exercise</p>
    <h2>${esc(x.n)}</h2>
    <p class="muted">${need ? `${need}. ` : ''}${list.length ? `These work the same muscles${g.equip === 'gym' && !g.quiet ? '' : ' with what you have'}. Ones you've done come first.` : 'No close swaps for this one. You can remove it and add any exercise instead.'}</p>
    ${r && r.ex.some(y => y.id === x.id) && list.length ? `<nav class="seg" aria-label="Where to swap"><button data-act="swap-scope" aria-pressed="false">Just today</button>
      <button data-act="swap-scope" data-all="1" aria-pressed="true">Every ${esc(r.name)}</button></nav>` : ''}
    <ul class="swap-list">${list.map(o => {
      const e = find(o.id), best = o.last ? topSet(o.last) : null;
      return `<li><button data-act="swap-to" data-where="${where}" data-i="${i}" data-id="${esc(o.id)}"><span class="thumb">${thumb(e)}</span>
        <span class="rex-main"><b>${esc(e.n)}</b><small>${best ? `Done before · ${lbs(best.w)}${best.w > 0 ? ' lbs' : ''} × ${best.r}` : esc([...(e.m || []).slice(0, 2), e.e].filter(Boolean).join(' · '))}</small></span>${icon('chev', 'ic chev')}</button></li>`;
    }).join('')}</ul>
    <div class="sheet-foot"><button class="btn secondary big" data-act="close">Keep ${esc(x.n)}</button></div>`);
}

// Equipment sheet (Settings, or the home card when a routine needs gear you don't have).
let gearDraft = null;
const KIT_OPTS = [['bench', 'A flat bench', 'Or a sturdy bench you can lie on'], ['incline', 'An adjustable bench', 'Sets to an incline, works flat too'], ['bar', 'A pull-up bar', 'In a doorway or on a rack']];
const EQUIP_OPTS = [['gym', 'A full gym', 'Barbells, machines and cables'], ['db', 'Dumbbells only', 'At home or a small gym'], ['bw', 'Just my bodyweight', 'No equipment needed']];
const kitPicker = (kit, act) => `<h3 class="sheet-h kit-h">Anything else at home?</h3>
  <p class="muted ci-sub">Rep leaves out exercises that need gear you don't pick. A chair or couch is enough for the rest.</p>
  <div class="opts multi kit">${KIT_OPTS.map(([v, l, sub]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${kit.includes(v)}"><span><b>${l}</b><small>${sub}</small></span><i class="mark">${icon('check')}</i></button>`).join('')}</div>`;
function gearSheet() {
  gearDraft ||= { equip: equipOf(), kit: [...kitOf()], home: db.profile?.home || 'db' };
  open(`<div id="gear">${gearBody()}</div>`);
}
function gearBody() {
  const g = gearDraft;
  return `<h2>Your equipment</h2>
    <p class="muted">Plans, swaps and suggestions only use exercises you can do with this.</p>
    <div class="opts gear-opts">${EQUIP_OPTS.map(([v, l, sub]) => `<button data-act="gear-eq" data-v="${v}" aria-pressed="${g.equip === v}"><span><b>${l}</b><small>${sub}</small></span><i class="mark">${icon('check')}</i></button>`).join('')}</div>
    ${g.equip === 'gym' ? `<h3 class="sheet-h kit-h">When you train at home</h3>
      <p class="muted ci-sub">Pick Home or Quiet home when you start a workout, and Rep swaps in exercises that fit.</p>
      <nav class="seg home-eq">${[['db', 'Dumbbells'], ['bw', 'Bodyweight']].map(([v, l]) => `<button data-act="gear-home" data-v="${v}" aria-pressed="${g.home === v}">${l}</button>`).join('')}</nav>` : ''}
    ${kitPicker(g.kit, 'gear-kit')}
    <div class="sheet-foot"><button class="btn primary big" data-act="gear-save">Save</button></div>`;
}
// Swap every routine exercise that needs missing gear for the closest one you can do.
function fixRoutines() {
  let n = 0;
  for (const [r, i] of misfits()) {
    const x = r.ex[i], used = new Set(r.ex.map(y => y.id));
    const id = swapOptions(x, used, profGear())[0]?.id;
    if (!id) continue;
    r.ex[i] = { ...x, id, n: find(id).n }; n++;
  }
  return n;
}
function gearCard() {
  if (db.active || equipOf() === 'gym') return '';
  const m = misfits();
  if (!m.length) return '';
  const names = [...new Set(m.map(([r, i]) => r.ex[i].n))];
  return `<div class="note-card warn gear-card">${icon('swap')}<p><b>${plural(m.length, 'exercise')} in your routines need${m.length === 1 ? 's' : ''} gear you don't have</b>
    <small>${esc(names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])}</small></p>
    <button class="chip-btn" data-act="gear-fix">Swap them</button></div>`;
}

// Picker: exercises for the muscles you've trained least this week, with your equipment.
const MAJOR = [['chest', ['chest'], ['press', 'incline', 'fly']], ['back', ['lats', 'middle back'], ['pulldown', 'row', 'cablerow']],
  ['shoulders', ['shoulders'], ['ohp', 'lateral', 'rear']], ['quads', ['quadriceps'], ['squat', 'legpress', 'quad']],
  ['hamstrings', ['hamstrings', 'glutes'], ['hinge', 'ham', 'glute']], ['biceps', ['biceps'], ['curl', 'hammer']],
  ['triceps', ['triceps'], ['tri', 'skull']], ['abs', ['abdominals'], ['core']]];
function suggBlock() {
  if (!EX.length) return '';
  const load = loadNow(), now = Date.now(), g = pickFor === 'routine' ? profGear() : gearNow(), known = knownCounts();
  const inUse = new Set((pickFor === 'routine' ? draft?.ex : db.active?.ex)?.map(x => x.id) || []);
  // Muscles worked hard in the last 2 days are left to recover.
  const groups = MAJOR.map(([label, ms, ps]) => ({ label, ps,
    sets: ms.reduce((n, m) => n + (load[m]?.sets || 0), 0) / ms.length,
    fresh: !ms.some(m => load[m] && now - load[m].last < 48 * 36e5 && load[m].sets >= 6) }))
    .filter(g => g.fresh).sort((a, b) => a.sets - b.sets).slice(0, 3);
  const ids = [];
  for (const grp of groups) for (const p of grp.ps.slice(0, 2)) {
    const id = choose(p, g.equip, known, new Set([...inUse, ...ids]), new Set(), g.kit);
    if (id && !canDo(id, g)) continue;
    if (id && find(id)) ids.push(id);
  }
  if (!ids.length) return '';
  return `<section class="sugg" id="sugg"${query.trim() ? ' hidden' : ''}>
    <div class="sugg-h"><b>${icon('sparkle')}Suggested for you</b><small>Your least-trained muscles this week: ${nameList(groups.map(g => g.label))}</small></div>
    <div class="sugg-row">${ids.map(id => card(find(id))).join('')}</div>
  </section>`;
}

function render() {
  app.dataset.view = view;
  app.innerHTML = { home, workout, picker, routine, history, quiz: quizView }[view]();
  const strip = document.getElementById('strip');
  if (strip) strip.scrollLeft = strip.querySelector('[aria-pressed=true]')?.parentElement.offsetLeft || strip.scrollWidth;
  if (view === 'picker') watchMore();
  flash = null;
}
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function go(v, after) {
  const swap = () => { view = v; render(); scrollTo(0, 0); after?.() };
  // A short cross-fade between screens where the browser supports it.
  if (document.startViewTransition && !calm.matches && v !== view) document.startViewTransition(swap);
  else swap();
}

// --- sheets ---
let askDone = null; // resolves the open confirm sheet
function open(html, cls = '') {
  if (askDone) { askDone(false); askDone = null }
  sheet.className = cls;
  sheet.innerHTML = `<div class="sheet-in">
    <div class="grab" tabindex="-1"${html.includes('autofocus') ? '' : ' autofocus'}></div>
    <button class="sheet-x icon-btn small" data-act="close" aria-label="Close">${icon('close')}</button>${html}</div>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', e => e.target === sheet && sheet.close());
sheet.addEventListener('close', () => { if (askDone) { askDone(false); askDone = null } });
// A small confirm sheet in place of the browser's dialog box. Resolves true only on the confirm button.
function ask(title, body, ok, danger = true) {
  open(`<div class="ask">
    <h2>${esc(title)}</h2>${body ? `<p class="muted">${esc(body)}</p>` : ''}
    <div class="ask-btns"><button class="btn ${danger ? 'destroy' : 'primary'} big" data-act="ask-yes">${esc(ok)}</button>
    <button class="btn secondary big" data-act="close">Cancel</button></div></div>`, 'small');
  return new Promise(res => { askDone = res });
}

// Drag down to close, but only from the top; otherwise the sheet's own content scrolls.
let drag = null;
sheet.addEventListener('touchstart', e => {
  drag = sheet.scrollTop <= 0 && !e.target.closest('#pg') ? { y: e.touches[0].clientY, dy: 0 } : null;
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
  sheet.style.transition = 'transform .25s cubic-bezier(.2,.8,.2,1)';
  sheet.style.transform = shut ? 'translateY(100%)' : '';
  setTimeout(() => {
    sheet.style.transition = '';
    if (shut) { sheet.close(); sheet.style.transform = '' }
  }, 250);
});

function info(id) {
  const e = find(id), on = picked.includes(id);
  const last = lastTime(id), best = last ? topSet(last) : null;
  open(`
    <div class="media">${e.i?.length
      ? pic(e.i[0], `alt="${esc(e.n)}, start position"`) + (e.i[1] ? pic(e.i[1], `class="b" alt="${esc(e.n)}, end position"`) : '')
      : `<div class="ph">${esc((e.n || '?')[0])}</div>`}</div>
    <h2>${esc(e.n)}</h2>
    ${e.m ? chips([...e.m, e.e].filter(Boolean)) : ''}
    ${best ? `<h3 class="sheet-h">Last time</h3><div class="kpis small"><div><b class="num">${lbs(best.w)}</b><small>${best.w > 0 ? 'lbs, top set' : 'bodyweight'}</small></div>
      <div><b class="num">${best.r}</b><small>${unit(last)}</small></div><div><b class="num">${last.sets.length}</b><small>sets</small></div></div>` : ''}
    ${last && unit(last) === 'reps' && tip({ id, t: last.t }) ? coachCard(tip({ id, t: last.t }), 'Next time') : ''}
    ${progress(id)}
    ${e.s?.length ? `<h3 class="sheet-h">How to do it</h3><ol class="howto">${e.s.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <div class="sheet-foot">${pickFor && view === 'picker'
      ? `<button class="btn ${on ? 'secondary' : 'primary'} big" data-act="toggle" data-id="${esc(id)}" data-close="1">${on ? 'Remove from selection' : `${icon('plus')}Select`}</button>`
      : '<button class="btn secondary big" data-act="close">Done</button>'}</div>`);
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
  const area = chart.length > 1 ? `<path class="area" d="M${chart[0].x},110 ${chart.map(p => `L${p.x},${p.y}`).join(' ')} L${last.x},110 Z"/>` : '';
  return `<div class="pg-card">
  <div class="pg-top"><div><h3>Progress</h3><p class="muted">Best ${hi} ${u}</p></div>
    ${pts.length > 1 ? `<span class="delta${diff < 0 ? ' down' : ''}">${diff >= 0 ? '+' : '−'}${Math.abs(diff)} ${u}</span>` : ''}</div>
  <p class="pg-read" id="pgr" aria-live="polite">${readout(last)}</p>
  <svg viewBox="0 0 320 120" class="pg" id="pg" role="img" aria-label="Best set per workout, ${pts.length} workouts, from ${vs[0]} to ${vs.at(-1)} ${u}">
    <defs><linearGradient id="pgfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <line x1="0" x2="320" y1="20" y2="20"/><line x1="0" x2="320" y1="100" y2="100"/>
    ${area}
    ${chart.length > 1 ? `<polyline points="${chart.map(p => `${p.x},${p.y}`).join(' ')}"/>` : ''}
    ${chart.map(p => `<circle cx="${p.x}" cy="${p.y}" r="3"/>`).join('')}
    <circle id="pgdot" class="sel" cx="${last.x}" cy="${last.y}" r="6"/>
  </svg>
  <p class="pg-x"><span>${day(pts[0].d)}</span>${pts.length > 1 ? `<span>${day(last.d)}</span>` : ''}</p></div>`;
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

function addEx(list) {
  if (pickFor === 'routine') draft.ex.push(...list.map(e => ({ id: e.id, n: e.n })));
  else {
    const at = db.active.ex.length;
    db.active.ex.push(...list.map(e => ({ id: e.id, n: e.n, sets: [] })));
    db.active.cur = list.length === 1 ? at : null;
    save();
  }
  picked = [];
  if (sheet.open) sheet.close();
  const to = pickFor; pickFor = null;
  go(to, () => to === 'routine' && scrollTo(0, document.body.scrollHeight));
  toast(list.length === 1 ? `Added ${list[0].n}` : `Added ${list.length} exercises`);
}

const gearSummary = () => {
  const e = equipOf(), k = kitOf();
  if (!db.profile?.equip) return 'Not set yet';
  if (e === 'gym') return 'A full gym';
  const extra = KIT_OPTS.filter(([v]) => k.includes(v)).map(([, l]) => l.replace(/^An? /, '').toLowerCase());
  return `${e === 'db' ? 'Dumbbells' : 'Bodyweight'}${extra.length ? `, ${nameList(extra)}` : ', nothing else'}`;
};
function settings() {
  const rest = db.restSec || 90;
  open(`
    <h2>Settings</h2>
    ${acctGroup()}
    <section class="set-group">
      <div class="set-row"><span class="tile">${icon('timer')}</span><span><b>Rest timer</b><small>Starts after every set</small></span>
        <div class="mini-step"><button data-act="rest-def" data-d="-15" aria-label="Shorter rest">${icon('minus')}</button><b class="num" id="restdef">${mmss(rest)}</b><button data-act="rest-def" data-d="15" aria-label="Longer rest">${icon('plus')}</button></div></div>
      <button class="set-row" data-act="gear"><span class="tile">${icon('stack')}</span><span><b>Equipment</b><small>${esc(gearSummary())}</small></span>${icon('chev', 'ic chev')}</button>
      <button class="set-row" data-act="quiz"><span class="tile">${icon('sparkle')}</span><span><b>${db.routines.length ? 'Get a new recommended plan' : 'Plan my week'}</b><small>From your days, goals and equipment</small></span>${icon('chev', 'ic chev')}</button>
      <button class="set-row" data-act="new-routine"><span class="tile">${icon('plus')}</span><span><b>New routine</b><small>Build one exercise by exercise</small></span>${icon('chev', 'ic chev')}</button>
    </section>
    <p class="fine">${Cloud.signedIn() ? 'Your routines and workouts are saved on this phone and in your account.' : 'Your routines and workouts are saved on this phone only.'}</p>
    <p class="fine">Exercise data by <a href="https://repdb.co">RepDB (repdb.co)</a>, <a href="https://wger.de">wger.de</a>
      (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>) and <a href="https://github.com/yuhonas/free-exercise-db">free-exercise-db</a>.</p>`);
}

// --- account ---
const ago = t => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const iso = new Date(t).toISOString();
  return dayKey(t) === dayKey(Date.now()) ? `at ${time(iso)}` : `on ${day(iso)}`;
};
function syncText(st = Cloud.state()) {
  if (st.s === 'saving') return 'Saving…';
  if (st.s === 'offline') return 'Offline. Saved on this phone for now.';
  if (st.s === 'error') return st.msg;
  return st.at ? `Saved to your account ${ago(st.at)}` : 'Saved to your account';
}
function acctGroup() {
  if (!Cloud.ready) return '';
  if (!Cloud.signedIn()) return `<section class="set-group">
      <button class="set-row" data-act="login"><span class="tile acc">${icon('cloud')}</span><span><b>Log in to save progress</b><small>Keep your workouts and routines in an account</small></span>${icon('chev', 'ic chev')}</button>
    </section>`;
  const st = Cloud.state();
  return `<section class="set-group">
      <div class="set-row"><span class="tile acc">${icon(st.s === 'error' || st.s === 'offline' ? 'cloud' : 'cloudok')}</span>
        <span class="who"><b>${esc(Cloud.email())}</b><small id="acct-status" class="${st.s === 'error' ? 'danger' : ''}">${esc(syncText(st))}</small></span>
        <button class="chip-btn" data-act="sync-now">Sync</button></div>
      <button class="set-row" data-act="logout"><span class="tile">${icon('logout')}</span><span><b class="danger">Log out</b><small>Your workouts stay on this phone</small></span></button>
    </section>`;
}
// The sign-in sheet. One form for both, so your iPhone can fill in or suggest and remember the password.
function loginSheet(mode = 'in') {
  open(`<div class="auth">
    <div class="auth-badge">${icon('cloud')}</div>
    <h2 id="auth-h">${mode === 'new' ? 'Create your account' : 'Log in to save progress'}</h2>
    <p class="muted">Your workouts, routines and settings are saved to your account, and come back on any phone you log in on. Everything already on this phone comes with you.</p>
    <div class="seg auth-seg" role="group" aria-label="Log in or create an account">
      <button type="button" data-act="auth-mode" data-v="in" aria-pressed="${mode === 'in'}">Log in</button>
      <button type="button" data-act="auth-mode" data-v="new" aria-pressed="${mode === 'new'}">Create account</button>
    </div>
    <form id="auth" class="auth-form" data-mode="${mode}" novalidate>
      <label class="field"><span>Email</span>
        <input name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="you@example.com" required></label>
      <label class="field"><span>Password</span>
        <span class="pw"><input name="pass" type="password" autocomplete="${mode === 'new' ? 'new-password' : 'current-password'}" minlength="6" placeholder="${mode === 'new' ? 'At least 6 characters' : 'Your password'}" required>
        <button type="button" data-act="pw-show" aria-label="Show password">Show</button></span></label>
      <p class="auth-err" id="autherr" role="alert"></p>
      <button class="btn primary big" type="submit">${mode === 'new' ? 'Create account' : 'Log in'}</button>
      <button type="button" class="btn quiet" data-act="pw-reset"${mode === 'new' ? ' hidden' : ''}>Forgot password?</button>
    </form>
  </div>`, 'auth-sheet');
}
function authMsg(text, ok = false) {
  const el = document.getElementById('autherr');
  if (el) { el.textContent = text; el.classList.toggle('ok', ok) }
}
function loggedIn(r, email) {
  if (view === 'home') render();
  open(`<div class="win">
    <div class="win-badge">${icon('check')}</div>
    <p class="eyebrow">You're logged in</p>
    <h2>${r.saved ? 'Your progress is saved' : 'Almost there'}</h2>
    <p class="muted auth-done">${r.saved
      ? (r.added > 0
        ? `Rep brought in ${plural(r.added, 'workout')} from your account, and everything from this phone is saved there too.`
        : `Your workouts, routines and settings are saved to ${esc(email)}. Log in on any phone to pick up where you left off.`)
      : `You're logged in as ${esc(email)}, but Rep couldn't save yet. ${esc(r.msg || '')} It'll keep trying, and your workouts are safe on this phone.`}</p>
    <div class="sheet-foot"><button class="btn primary big" data-act="close">Done</button></div>
  </div>`);
}
// A newer copy came from your account: take it in without interrupting what you're doing.
function fromCloud(m) {
  for (const k of Object.keys(db)) delete db[k];
  Object.assign(db, m);
  db.routines ||= []; db.custom ||= []; db.workouts ||= [];
  if (!('active' in db)) db.active = null;
  quiz = fixQuiz();
  seen = Sync.track(db);
  keepHere();
  if (sheet.open || ['routine', 'picker', 'quiz'].includes(view) || document.activeElement?.matches('input, textarea')) return;
  if (view === 'workout' && !db.active) view = 'home';
  render();
}
function cloudStatus(st) {
  const el = document.getElementById('acct-status');
  if (!el) return;
  el.textContent = syncText(st);
  el.classList.toggle('danger', st.s === 'error');
}

// What changes next session, now that this one is in History: weights going up first.
function nextTime(w) {
  const rows = w.ex.filter(x => unit(x) === 'reps').map(x => {
    const sg = tip(x), top = Math.max(0, ...x.sets.map(s => s.w || 0));
    if (!sg || (sg.dir !== 'up' && sg.dir !== 'down')) return null;
    if (top && sg.w === top) return null;
    return { n: x.n, dir: sg.dir, txt: top ? `${top} → ${sg.w} lbs` : `${sg.r} reps` };
  }).filter(Boolean).sort((a, b) => (a.dir === 'up' ? 0 : 1) - (b.dir === 'up' ? 0 : 1));
  if (!rows.length) return '';
  return `<h3 class="sheet-h">${icon('up')}Next time</h3><ul class="pr-list next">${rows.map(r =>
    `<li class="${r.dir}"><b>${esc(r.n)}</b><span class="num">${icon(r.dir)}${r.txt}</span></li>`).join('')}</ul>`;
}

// Shown once a workout is saved: what you did, and any new bests.
function summary(w, prs) {
  open(`<div class="win">
    <div class="win-badge">${icon('check')}</div>
    <p class="eyebrow">Workout complete</p>
    <h2>${esc(w.name || 'Nice work')}</h2>
    <div class="kpis">
      <div><b class="num">${dur(w.start, w.end)}</b><small>time</small></div>
      <div><b class="num">${setCount(w)}</b><small>sets</small></div>
      <div><b class="num">${fmtNum(volume(w))}</b><small>lbs moved</small></div>
    </div>
    ${isStretchDay(w) ? '' : `<div id="checkin">${checkin(w)}</div>
    <div id="nexttime">${nextTime(w)}</div>`}
    ${prs.length ? `<h3 class="sheet-h">${icon('trophy')}New bests</h3><ul class="pr-list">${prs.map(p => `<li><b>${esc(p.n)}</b><span class="num">${p.w} lbs</span></li>`).join('')}</ul>` : ''}
    <ul class="win-list">${w.ex.map(x => `<li><span>${esc(x.n)}</span><small>${plural(x.sets.length, 'set')}</small></li>`).join('')}</ul>
    <div class="sheet-foot"><button class="btn primary big" data-act="close">Done</button></div>
  </div>`);
}

// Rest-over chime. iOS only allows audio once a tap has created the context, so logSet() does that.
let audio = null;
function beep() {
  if (!audio) return;
  const t = audio.currentTime;
  for (const [f, at] of [[660, 0], [990, .14]]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(.0001, t + at); g.gain.exponentialRampToValueAtTime(.25, t + at + .02); g.gain.exponentialRampToValueAtTime(.001, t + at + .5);
    o.connect(g).connect(audio.destination); o.start(t + at); o.stop(t + at + .5);
  }
}

const bestBefore = id => Math.max(0, ...db.workouts.flatMap(w => w.ex.filter(y => y.id === id).flatMap(y => y.sets.map(z => z.w))));
function logSet(i, s) {
  const a = db.active, x = a.ex[i];
  const best = Math.max(bestBefore(x.id), ...x.sets.map(z => z.w), 0);
  x.sets.push(s);
  flash = [i, x.sets.length - 1];
  if (best && s.w > best) toast(`New best: ${s.w} lbs`, 'pr');
  // No rest after the very last set of the workout.
  if (!isDone(x) || nextEx(i) >= 0) {
    db.restSec ||= 90;
    const sec = isStretchDay(a) ? 15 : db.restSec; // short pause between stretches
    a.rest = Date.now() + sec * 1000; a.restTotal = sec;
  }
  try { audio ||= new AudioContext(); audio.resume() } catch {}
  save(); render();
}

// --- actions ---
const act = {
  start() { db.active ||= { start: new Date().toISOString(), ex: [], loc: defaultLoc() }; save(); go('workout') },
  loc(b) {
    const a = db.active, before = a.ex.map(x => x.id).join();
    adapt(a, b.dataset.v); save(); render();
    const n = a.ex.filter(x => x.was).length;
    if (a.ex.map(x => x.id).join() !== before) toast(n ? `${plural(n, 'exercise')} swapped to fit` : 'Back to your routine');
  },
  pick() { pickFor = view; picked = []; query = ''; tab = 'All'; shown = PAGE; go('picker') },
  back() { const to = pickFor; pickFor = null; picked = []; go(to) },
  home() { go('home') },
  settings() { settings() },
  login() { loginSheet() },
  'auth-mode'(b) {
    const f = document.getElementById('auth'), m = b.dataset.v, create = m === 'new';
    if (!f || f.dataset.mode === m) return;
    f.dataset.mode = m;
    document.querySelectorAll('.auth-seg button').forEach(x => x.setAttribute('aria-pressed', x === b));
    document.getElementById('auth-h').textContent = create ? 'Create your account' : 'Log in to save progress';
    const pw = f.elements.pass;
    pw.autocomplete = create ? 'new-password' : 'current-password';
    pw.placeholder = create ? 'At least 6 characters' : 'Your password';
    f.querySelector('[type=submit]').textContent = create ? 'Create account' : 'Log in';
    f.querySelector('[data-act=pw-reset]').hidden = create;
    authMsg('');
  },
  'pw-show'(b) {
    const pw = b.previousElementSibling, show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    b.textContent = show ? 'Hide' : 'Show';
    b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  },
  async 'pw-reset'(b) {
    const email = document.getElementById('auth')?.elements.email.value.trim();
    if (!email) return authMsg('Enter your email above, then tap Forgot password again.');
    b.disabled = true;
    try { await Cloud.reset(email); authMsg(`If ${email} has an account, an email with a link to set a new password is on its way. Then come back here and log in.`, true) }
    catch (err) { authMsg(Cloud.why(err)) }
    b.disabled = false;
  },
  'sync-now'() { Cloud.sync().then(() => { if (sheet.open) cloudStatus(Cloud.state()) }) },
  async logout() {
    if (!await ask('Log out of your account?', 'Your workouts and routines stay on this phone. Log in again any time to keep saving them.', 'Log out', false)) return settings();
    await Cloud.logOut();
    render(); toast('Logged out. Your workouts are still here.');
  },
  'new-routine'() { if (sheet.open) sheet.close(); draft = { name: '', days: [], ex: [] }; go('routine') },
  'edit-routine'(b) { draft = structuredClone(db.routines.find(r => r.id === b.dataset.id)); sheet.close(); go('routine') },
  routine(b) {
    const r = db.routines.find(r => r.id === b.dataset.id);
    open(`
      <p class="eyebrow">${daysText(r.days)}</p>
      <h2>${esc(r.name)}</h2>
      <p class="muted">${plural(r.ex.length, 'exercise')} · about ${estMin(r.ex)} min</p>
      ${chips(groupsOf(r.ex).slice(0, 4))}
      ${tuneNote(tuneOf(r))}
      ${rexList(applyTune(r.ex, tuneOf(r)), false)}
      <div class="sheet-foot two">
        <button class="btn secondary big" data-act="edit-routine" data-id="${r.id}">Edit</button>
        <button class="btn primary big" data-act="run" data-id="${r.id}">${icon('play')}Start</button>
      </div>`);
  },
  stretch() {
    if (db.active) { go('workout'); return toast('Finish this workout first') }
    db.active = { start: new Date().toISOString(), name: 'Rest day stretch', kind: 'stretch', loc: defaultLoc(),
      ex: stretchPlan().map(x => ({ ...x, sets: [] })) };
    save(); go('workout');
  },
  run(b) {
    if (sheet.open) sheet.close();
    if (db.active) { go('workout'); return toast('Finish this workout first') }
    const r = db.routines.find(r => r.id === b.dataset.id), n = tuneOf(r);
    // Exercises you said felt off the last time you did this routine get a swap suggestion.
    const off = new Set(db.workouts.find(w => sameRoutine(w, r))?.off || []);
    db.active = { start: new Date().toISOString(), name: r.name, rid: r.id, ...(n ? { tune: n } : {}),
      ex: applyTune(r.ex, n).map(x => ({ id: x.id, n: x.n, t: x.t, sets: [], ...(off.has(x.id) ? { off: 1 } : {}) })) };
    adapt(db.active, defaultLoc());
    save(); go('workout');
  },
  day(b) {
    const d = +b.dataset.d;
    draft.days = draft.days.includes(d) ? draft.days.filter(x => x !== d) : [...draft.days, d];
    render();
  },
  'rm-rex'(b) { draft.ex.splice(b.dataset.i, 1); render() },
  'mv-rex'(b) { const i = +b.dataset.i; [draft.ex[i - 1], draft.ex[i]] = [draft.ex[i], draft.ex[i - 1]]; render() },
  async 'del-routine'() {
    if (!await ask(`Delete ${draft.name || 'this routine'}?`, 'Past workouts stay in History.', 'Delete routine')) return;
    sheet.close();
    db.routines = db.routines.filter(r => r.id !== draft.id); save(); go('home'); toast('Routine deleted');
  },
  'ask-yes'() { const d = askDone; askDone = null; sheet.close(); d?.(true) },
  close() { sheet.close() },
  info(b) { info(b.dataset.id) },
  toggle(b) {
    const id = b.dataset.id, k = picked.indexOf(id);
    if (k >= 0) picked.splice(k, 1); else picked.push(id);
    if (b.dataset.close) sheet.close();
    // Repaint only the cards whose selection or number changed, so the grid never jumps.
    document.querySelectorAll('.card-hit[data-act="toggle"]').forEach(h => {
      const i = picked.indexOf(h.dataset.id), on = i >= 0, wrap = h.parentElement, pic = h.querySelector('.card-pic');
      wrap.classList.toggle('on', on); h.setAttribute('aria-pressed', on);
      let badge = pic.querySelector('.badge');
      if (!on) { badge?.remove(); return }
      if (!badge) { badge = document.createElement('span'); badge.className = 'badge'; pic.append(badge) }
      badge.textContent = i + 1;
    });
    document.getElementById('pickbar').innerHTML = pickBar();
  },
  'add-picked'() { addEx(picked.map(find).filter(Boolean)) },
  tab(b) {
    tab = b.dataset.t;
    document.querySelectorAll('.tabs button').forEach(t => t.setAttribute('aria-pressed', t === b));
    regrid(true);
    scrollTo(0, 0);
  },
  custom() {
    open(`<form class="new">
      <h2>Add your own exercise</h2>
      <p class="muted">It's saved so you can pick it again later.</p>
      <input name="n" value="${esc(query.trim())}" placeholder="Exercise name" autofocus required maxlength="60" aria-label="Exercise name">
      <div class="sheet-foot"><button class="btn primary big">Add to ${pickFor}</button></div>
    </form>`);
  },
  async 'rm-ex'(b) {
    const x = db.active.ex[b.dataset.i];
    if (x.sets.length && !await ask(`Remove ${x.n}?`, `Its ${plural(x.sets.length, 'logged set')} will be removed too.`, 'Remove')) return;
    db.active.ex.splice(b.dataset.i, 1); db.active.cur = null; save(); go('workout');
  },
  'rm-set'(b) { db.active.ex[b.dataset.i].sets.splice(b.dataset.j, 1); save(); render(); toast('Set removed') },
  cur(b) { db.active.cur = b.dataset.i == null ? null : +b.dataset.i; save(); go('workout') },
  bump(b) {
    const inp = b.parentElement.querySelector('input');
    inp.value = Math.max(0, (parseFloat(inp.value) || 0) + +b.dataset.d) || '';
  },
  // Nudging the timer also becomes the default rest for next time.
  'hold-go'(b) {
    const a = db.active, i = +b.dataset.i, h = holdOf(i);
    try { audio ||= new AudioContext(); audio.resume() } catch {}
    a.rest = null;
    a.hold = h ? { ...h, ready: Date.now() + READY * 1000 } : { i, total: +b.dataset.t, ready: Date.now() + READY * 1000 };
    keepAwake(true); save(); render();
  },
  'hold-pause'(b) {
    const h = holdOf(+b.dataset.i);
    if (h) { h.left = h.ready ? (h.left ?? h.total) : holdLeft(h); h.end = h.ready = null }
    keepAwake(false); save(); render();
  },
  'hold-reset'() { db.active.hold = null; keepAwake(false); save(); render() },
  'hold-done'(b) { const h = holdOf(+b.dataset.i); if (h) holdLog(h.i, h.ready ? h.total - (h.left ?? h.total) : h.total - holdLeft(h)) },
  'hold-adj'(b) {
    const a = db.active, i = +b.dataset.i;
    a.hold = { i, total: Math.min(3600, Math.max(5, +b.dataset.t + +b.dataset.d)) }; save(); render();
  },
  rest(b) {
    const a = db.active, d = +b.dataset.d;
    if (!d) a.rest = null;
    else { a.rest += d * 1000; a.restTotal = Math.max(a.restTotal + d, 1); if (!isStretchDay(a)) db.restSec = Math.min(600, Math.max(15, (db.restSec || 90) + d)) }
    if (!restLeft()) a.rest = null;
    save(); render();
  },
  'rest-def'(b) {
    db.restSec = Math.min(600, Math.max(15, (db.restSec || 90) + +b.dataset.d)); save();
    document.getElementById('restdef').textContent = mmss(db.restSec);
  },
  feel(b) {
    const i = +b.dataset.i, x = db.active.ex[i], ls = x.sets.at(-1), v = b.dataset.v;
    ls.f = ls.f === v ? undefined : v;
    if (!ls.f) delete ls.f;
    save(); render();
    if (!ls.f) return;
    const nx = adjust(ls, ls.f, find(x.id)), more = !isDone(x) || !goal(x);
    if (ls.f === 'ok') toast(more ? 'Keep it there' : 'Noted for next time');
    else toast(more ? `Next set: ${nx.w ? `${nx.w} lbs` : `${nx.r} reps`}` : 'Noted. Next time adjusts.');
  },
  more(b) { const x = db.active.ex[b.dataset.i]; x.more = (x.more || 0) + 1; save(); render() },
  async discard() {
    if (setCount(db.active) && !await ask('Discard this workout?', "Its sets won't be saved.", 'Discard workout')) return;
    db.active = null; save(); go('home');
  },
  async finish() {
    const a = db.active;
    if (!setCount(a)) return act.discard();
    const left = a.ex.filter(x => !isDone(x)).length;
    if (left && !await ask('Finish workout?', `${plural(left, 'exercise')} still ${left === 1 ? 'has' : 'have'} sets to do. Only logged sets are saved.`, 'Finish now', false)) return;
    const prs = a.ex.flatMap(x => {
      const best = bestBefore(x.id), top = x.sets.length ? topSet(x) : null;
      return best && top && top.w > best ? [{ n: x.n, w: top.w }] : [];
    });
    a.ex = a.ex.filter(x => x.sets.length).map(({ more, off, p, ...x }) => x);
    delete a.cur; delete a.rest; delete a.restTotal;
    a.end = new Date().toISOString();
    if (isStretchDay(a)) a.noCheck = true; // nothing to tune from a stretch session
    db.workouts.unshift(a); db.active = null; save();
    ciAt = a.start;
    go('home'); summary(a, prs);
  },
  nav(b) {
    const v = b.dataset.v;
    if (v === 'library') { pickFor = null; picked = []; shown = PAGE; return go('picker') }
    if (v === 'history' && view === 'history') { selDay = null }
    go(v);
  },
  // Every quiz answer is saved, so if iOS reloads the app mid-quiz it resumes on the same question.
  quiz() { if (sheet.open) sheet.close(); quiz = db.quiz ||= { step: 0, days: [], goals: [], focus: [], perDay: 6, v: 2 }; save(); go('quiz') },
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
  'q-per'(b) { quiz.perDay = Math.min(10, Math.max(4, quiz.perDay + +b.dataset.d)); save(); render() },
  'q-split'(b) { quiz.split = b.dataset.v; delete quiz.alt; save(); render() },
  'q-to-split'() { quiz.step = QUIZ.findIndex(q => q.k === 'split') + 1; save(); go('quiz') },
  'q-pick'(b) {
    const k = QUIZ[quiz.step - 1].k, v = b.dataset.v;
    quiz[k] = v;
    // At home, ask what else they have (bench, bar) before moving on.
    if (k === 'equip' && v !== 'gym') { quiz.kit ||= kitOf(); save(); return render() }
    if (k === 'equip') quiz.kit = [];
    quiz.step++; save(); go('quiz');
  },
  'q-kit'(b) {
    const v = b.dataset.v, k = quiz.kit || [];
    quiz.kit = k.includes(v) ? k.filter(x => x !== v) : [...k, v];
    b.setAttribute('aria-pressed', quiz.kit.includes(v)); save();
  },
  async 'q-use'(b) {
    const plan = makePlan(), n = db.routines.length;
    if (n && b.dataset.mode !== 'add' && !await ask('Replace your routines?', `Your ${plural(n, 'routine')} will be swapped for this plan. Your workout history stays.`, 'Replace routines', true)) return;
    db.routines = b.dataset.mode === 'add' ? [...db.routines, ...plan] : plan;
    db.profile = { ...db.profile, exp: quiz.exp, equip: quiz.equip, kit: quiz.equip === 'gym' ? kitOf() : quiz.kit || [] }; // starting weights, and which exercises fit
    db.onboarded = true; delete db.quiz; quiz = null; save();
    go('home'); toast('Plan saved');
  },
  // Post-workout check-in: how the whole workout felt, and anything that felt off.
  checkin(b) {
    const w = ciWorkout(), v = b.dataset.v;
    if (!w) return;
    const r = routineOf(w);
    w.feel = v; delete w.noCheck;
    if (r) {
      // Sets change from where they were before this check-in, so changing your answer never stacks.
      db.tune ||= {};
      if (w.tb === undefined) w.tb = tuneOf(r);
      const prev = db.workouts.find(o => o !== w && sameRoutine(o, r) && o.start < w.start);
      const n = tuneSets(w.tb, v, prev?.feel);
      if (n) db.tune[r.id] = n; else delete db.tune[r.id];
    }
    save();
    document.getElementById('checkin').innerHTML = checkin(w);
    const nt = document.getElementById('nexttime');
    if (nt) nt.innerHTML = nextTime(w);
    if (view === 'home') render();
  },
  off(b) {
    const w = ciWorkout(), id = b.dataset.id;
    if (!w) return;
    const on = !(w.off || []).includes(id);
    w.off = on ? [...(w.off || []), id] : w.off.filter(x => x !== id);
    if (!w.off.length) delete w.off;
    save();
    b.setAttribute('aria-pressed', on);
  },
  'checkin-open'() {
    const w = db.workouts.find(w => !isStretchDay(w));
    ciAt = w.start;
    open(`<p class="eyebrow">${day(w.start, true)}</p>
      <h2>${esc(w.name || 'Workout')}</h2>
      <div id="checkin">${checkin(w)}</div>
      <div id="nexttime">${nextTime(w)}</div>
      <div class="sheet-foot two"><button class="btn secondary big" data-act="ci-skip">Skip this one</button><button class="btn primary big" data-act="close">Done</button></div>`);
  },
  'ci-skip'() { const w = ciWorkout(); if (w) { w.noCheck = true; save() } sheet.close(); render() },
  swap(b) { swapSheet(+b.dataset.i, b.dataset.where) },
  'swap-scope'(b) {
    swapAll = !!b.dataset.all;
    b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  },
  'swap-to'(b) {
    const i = +b.dataset.i, e = find(b.dataset.id);
    if (b.dataset.where === 'routine') {
      const x = draft?.ex[i];
      if (!x || !e) return;
      draft.ex[i] = { ...x, id: e.id, n: e.n };
      sheet.close(); render(); return toast(`Swapped for ${e.n}`);
    }
    const a = db.active, x = a.ex[i];
    if (!x || !e) return;
    a.ex[i] = { id: e.id, n: e.n, ...(x.t ? { t: x.t } : {}), sets: [] };
    const r = a.rid && db.routines.find(r => r.id === a.rid), y = swapAll && r?.ex.find(y => y.id === x.id);
    if (y) { y.id = e.id; y.n = e.n }
    save(); sheet.close(); render();
    toast(y ? `Swapped in ${r.name}` : `Swapped for today`);
  },
  gear() { gearDraft = null; gearSheet() },
  'gear-eq'(b) { gearDraft.equip = b.dataset.v; document.getElementById('gear').innerHTML = gearBody() },
  'gear-kit'(b) {
    const v = b.dataset.v, k = gearDraft.kit;
    gearDraft.kit = k.includes(v) ? k.filter(x => x !== v) : [...k, v];
    b.setAttribute('aria-pressed', gearDraft.kit.includes(v));
  },
  'gear-home'(b) { gearDraft.home = b.dataset.v; document.getElementById('gear').innerHTML = gearBody() },
  'gear-save'() {
    db.profile = { ...db.profile, equip: gearDraft.equip, kit: gearDraft.kit, home: gearDraft.home };
    gearDraft = null; save(); sheet.close();
    const m = misfits().length;
    render();
    toast(m ? `Saved. ${plural(m, 'exercise')} in your routines need${m === 1 ? 's' : ''} a swap` : 'Equipment saved');
  },
  'gear-fix'() {
    const n = fixRoutines();
    save(); render();
    toast(n ? `Swapped ${plural(n, 'exercise')} for ones you can do` : 'No close swaps found');
  },
  sel(b) { selDay = b.dataset.k; render() },
  muscle(b) {
    const m = b.dataset.m;
    document.querySelectorAll('.mm [data-m]').forEach(p => p.classList.toggle('sel', p.dataset.m === m));
    document.getElementById('mread').textContent = muscleInfo(m);
  },
  async 'del-past'(b) {
    if (!await ask('Delete this workout?', "This can't be undone.", 'Delete workout')) return;
    db.workouts.splice(b.dataset.i, 1); save(); render(); toast('Workout deleted');
  },
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) act[b.dataset.act](b);
});

document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, d = new FormData(f);
  if (f.classList.contains('log')) {
    logSet(+f.dataset.i, { w: parseFloat(d.get('w')) || 0, r: parseInt(d.get('r'), 10) });
  } else if (f.classList.contains('new')) {
    const n = d.get('n').trim();
    let c = db.custom.find(x => x.n.toLowerCase() === n.toLowerCase());
    if (!c) { db.custom.push(c = { id: 'custom-' + Date.now(), n }); save() }
    addEx([...picked.map(find).filter(Boolean), c]);
  } else if (f.id === 'auth') {
    const email = (d.get('email') || '').trim(), pass = d.get('pass') || '', create = f.dataset.mode === 'new';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return authMsg('Enter your email address.');
    if (!pass) return authMsg('Enter your password.');
    if (create && pass.length < 6) return authMsg('Use at least 6 characters for your password.');
    const btn = f.querySelector('[type=submit]'), label = btn.textContent;
    btn.disabled = true; authMsg('');
    btn.innerHTML = `<span class="spin" aria-hidden="true"></span>${create ? 'Creating your account…' : 'Logging in…'}`;
    Cloud.logIn(email, pass, create).then(r => loggedIn(r, email), err => {
      btn.disabled = false; btn.textContent = label;
      authMsg(Cloud.why(err));
    });
  } else if (f.id === 'rf') {
    if (!draft.ex.length) return toast('Add at least one exercise');
    draft.name = draft.name.trim();
    draft.ex.forEach(x => { if (!x.t?.s || !x.t?.r) delete x.t });
    const i = db.routines.findIndex(r => r.id === draft.id);
    if (i < 0) db.routines.push({ ...draft, id: 'r' + Date.now() }); else db.routines[i] = draft;
    save(); go('home'); toast('Routine saved');
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'rname') draft.name = e.target.value;
  const { f, i } = e.target.dataset;
  if (f && draft) {
    const x = draft.ex[i];
    x.t = { ...x.t, [f]: f === 's' ? parseInt(e.target.value) || '' : e.target.value.trim() };
  }
  if (e.target.id !== 'q') return;
  query = e.target.value;
  document.getElementById('sugg')?.toggleAttribute('hidden', !!query.trim());
  regrid(true);
});

// Keep the month label in step with the week you've swiped to.
document.addEventListener('scroll', e => {
  if (e.target.id !== 'strip') return;
  const wk = e.target.children[Math.round(e.target.scrollLeft / e.target.clientWidth)];
  if (wk) document.getElementById('month').textContent = wk.dataset.m;
}, true);

// Offline or missing photo: show the grey tile instead of a broken-image icon.
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden' }, true);

setInterval(holdTick, 250);
setInterval(() => {
  const a = db.active, el = document.getElementById('elapsed');
  if (!a) return;
  if (el) el.textContent = clock(a.start);
  if (!a.rest) return;
  const left = restLeft(), t = document.getElementById('rest');
  if (left && t) {
    t.textContent = mmss(left);
    document.getElementById('restring').setAttribute('stroke-dashoffset', RING * (1 - left / a.restTotal));
  } else if (!left) {
    a.rest = null; save(); beep(); navigator.vibrate?.(300);
    if (view === 'workout' && !sheet.open) render();
  }
}, 1000);

render();
// Your account, once this phone's own copy is loaded: brings in anything newer and keeps saving after that.
restore().finally(() => Cloud.init({
  get: () => db,
  apply: fromCloud,
  status: cloudStatus,
  signedOut() { if (view === 'home' && !sheet.open) render() },
}));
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
  if (!sheet.open) render(); else if (view === 'picker') regrid();
  const [rep, wger] = await Promise.all([getJSON(REPDB + 'exercises.json'), getJSON('wger.json')]);
  for (const list of [() => rep.exercises.map(fromRepdb), () => wger]) {
    try { addExercises(list()) } catch (err) { console.warn('Skipped an exercise source', err) }
  }
  if (view === 'picker') { regrid(); const t = document.querySelector('[data-view=picker] .top .date'); if (t) t.textContent = `${EX.length.toLocaleString()} exercises` }
});
if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js');
  // A new version just took over: reload once to run it, unless that would interrupt a workout or an edit.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (had && !db.active && (view === 'home' || view === 'history') && !sheet.open) location.reload();
  });
}
