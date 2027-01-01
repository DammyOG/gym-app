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
// pickFor: where picked exercises go ('workout', 'routine' or 'sets'); null means the Exercises tab is just browsing.
let EX = [], byId = new Map(), tab = 'All', query = '', flash = null, draft = null, pickFor = null, picked = [], selDay = null, quiz = null;
const PAGE = 60; // exercise cards rendered per batch; more load as you scroll
let shown = PAGE;

// Data shape and storage keys are unchanged from earlier versions, so saved routines and history carry over as they are.
const db = (() => { try { return JSON.parse(localStorage.getItem('rep')) } catch { return null } })()
  || { workouts: [], active: null, custom: [] };
db.routines ||= [];
db.custom ||= [];
db.workouts ||= [];
db.runs ||= [];
db.watch ||= []; // workouts only the Apple Watch knows, with no sets (see watch.js)
// The plan quiz never opens by itself; Home offers it, and an unfinished one resumes where it was left.
// A quiz saved before the split question existed: that question comes after equipment, so later steps move one on.
const fixQuiz = () => {
  if (db.quiz && !db.quiz.v) { if (db.quiz.step >= 5) db.quiz.step++; db.quiz.v = 2 }
  if (db.quiz) db.quiz.step = Math.min(db.quiz.step, 7); // 7 = the finished plan
  return db.quiz || null;
};
quiz = fixQuiz();
// Sets being added to a lift from the watch. Kept on this phone as you type, in case iOS closes Rep halfway.
let setsD = (() => { try { return JSON.parse(localStorage.getItem('rep-sets')) } catch { return null } })();
const startView = () => (db.active ? 'workout' : db.run ? 'run' : setsD && [...db.watch, ...db.workouts].some(w => w.id === setsD.id || w.start === setsD.id) ? 'sets' : 'home');
let view = startView();
let ids = idsOf(db); // what was here at the last save, so a deletion can be passed on to other devices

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
  if (db.runPlan && EX.length) db.ahead = runsAhead(); // for the shortcut that starts today's run on the watch
  db.saved = Date.now();
  noteGone(db, ids, db.saved); ids = idsOf(db);
  const json = JSON.stringify(db);
  idb.put(json).catch(() => {});
  try { localStorage.setItem('rep', json) }
  catch { toast("Couldn't save. Storage for Rep on this phone is full.") }
  syncSoon();
}

// Takes in a copy merged with the account's. Screens in the middle of something are left alone.
function adopt(copy) {
  for (const k of Object.keys(db)) delete db[k];
  Object.assign(db, copy);
  db.routines ||= []; db.custom ||= []; db.workouts ||= []; db.runs ||= []; db.watch ||= [];
  quiz = fixQuiz(); ids = idsOf(db);
  const json = JSON.stringify(db);
  idb.put(json).catch(() => {});
  try { localStorage.setItem('rep', json) } catch {}
  if (!sheet.open && (view === 'home' || view === 'history' || view === 'run' && !db.run)) render();
}

function restore() {
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear Rep's data to free space
  idb.get().then(json => {
    const copy = json && JSON.parse(json);
    if (!copy) return idb.put(JSON.stringify(db)); // first launch of this version: start the mirror
    if ((copy.saved || 0) <= (db.saved || 0)) return;
    for (const k of Object.keys(db)) delete db[k];
    Object.assign(db, copy);
    db.routines ||= []; db.custom ||= []; db.workouts ||= []; db.runs ||= []; db.watch ||= [];
    quiz = fixQuiz(); ids = idsOf(db);
    try { localStorage.setItem('rep', json) } catch {}
    if (view === 'home') { view = startView(); render() }
  }).catch(() => {}).then(() => syncAll());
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
// The same in the small boxes on a History card, where "1 h 15 min" doesn't fit: 1h 15m.
const durShort = (a, b) => dur(a, b).replace(/^(\d+) h (\d+) min$/, '$1h $2m');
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
// Sessions Rep made lighter on purpose (sore, tired, small dumbbells) don't count against you, unless there is nothing else.
const pastOf = id => {
  const all = db.workouts.flatMap(w => w.ex.filter(x => x.id === id).map(x => (w.feel ? { ...x, sf: effortOf(w) } : x))), full = all.filter(x => !x.ease && !x.cap && !x.light);
  return full.length ? full : all;
};
// How often you've done each exercise, so new plans and swaps prefer the ones you already know.
const knownCounts = () => { const c = {}; for (const w of db.workouts) for (const x of w.ex) if (x.sets.length) c[x.id] = (c[x.id] || 0) + 1; return c };
const routineOf = w => db.routines.find(r => sameRoutine(w, r));
const tuneOf = r => (r && db.tune?.[r.id]) || 0;
const coachFor = (x, profile = db.profile) => { const c = credit(x, pastOf(x.id)); return suggest(c.x, find(x.id), c.past, profile) };
const tip = x => {
  const fix = fixTip(x), { back, legs } = (db.active?.ex.includes(x) && db.active.learn) || {};
  let sg = fix || coachFor(x);
  if (legs && !fix && legDue(x.id, { find, lastOf: lastTime })) sg = holdBack(sg, pastOf(x.id)[0], `${legs.k === 'soccer' ? 'Soccer' : 'A long run'} ${agoText(legs.at)}, so no heavier than last time.`);
  if (back) sg = holdBack(sg, pastOf(x.id)[0], ''); // lighter than what you last did, not than what you would have done next
  if (back && sg?.w && back.ease < (x.ease || 1)) x = { ...x, ease: back.ease, why: back.first ? `${plural(back.days, 'day')} off, so ${Math.round((1 - back.ease) * 100)}% lighter today.` : 'Second day back, so still a little lighter.' };
  if (!sg?.w || !(x.ease || x.cap)) return sg;
  const k = kindOf(find(x.id)), kk = k && k !== 'bw' ? k : 'machine';
  return { ...sg, w: x.cap ? Math.min(x.cap, sg.w) : roundW(kk, sg.w * x.ease), r: x.t?.r || sg.r, dir: 'down', why: x.why || 'Lighter today.' };
};
const wTxt = w => (w > 0 ? `${w} lbs` : 'Bodyweight');
const feltTxt = o => (effortOf(o) ? `felt ${EFFORT[effortOf(o)].t.toLowerCase()}` : '');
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
// Session length, rounded to 5: what a set takes you, rest included (learn.js), or 2.5 minutes until Rep knows.
const estMin = (ex, per = minPerSet(db.workouts) || 2.5) => Math.max(10, Math.round(ex.reduce((n, x) => n + (x.t?.s || 3), 0) * per / 5) * 5);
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
  more: '<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3.4"/>',
  next: '<path d="M6 6.5v11l8-5.5zM18 6v12"/>',
  ache: '<circle cx="12" cy="12" r="3.4"/><path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.7 5.7l1.8 1.8M16.5 16.5l1.8 1.8M18.3 5.7l-1.8 1.8M7.5 16.5l-1.8 1.8"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  pin: '<path d="M12 21s7-6.3 7-11.3A7 7 0 0 0 5 9.7C5 14.7 12 21 12 21z"/><circle cx="12" cy="9.7" r="2.6"/>',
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
  camera: '<path d="M4.5 8H7l1.8-2.5h6.4L17 8h2.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-8A1.5 1.5 0 0 1 4.5 8z"/><circle cx="12" cy="13.2" r="3.4"/>',
  chat: '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16h-7l-4.5 4v-4H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 5z"/><path d="M8.5 10.5h7"/>',
  shoe: '<path d="M3 17V8.6l2.7 1.3a2.6 2.6 0 0 0 3.5-1.2L10 7l4.3 5.2c.5.6 1.2 1 2 1.1l2 .3c1.6.2 2.7 1.5 2.7 3.1V18H4a1 1 0 0 1-1-1z"/><path d="M3 14.8h9.5M11.4 11l1.5-1.2M13.2 13.1l1.5-1.2"/>',
  heart: '<path d="M12 19.5S4 15 4 9.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.4c0 5.6-8 10.1-8 10.1z"/>',
  watch: '<rect x="6.5" y="6.5" width="11" height="11" rx="3.2"/><path d="M8.8 6.3 9.5 3h5l.7 3.3M8.8 17.7l.7 3.3h5l.7-3.3M12 9.8v2.4l1.5 1"/>',
  cloud: '<path d="M7 18.5a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 10a4.25 4.25 0 0 1 .5 8.5z"/>',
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

// --- what Rep learned from your last workouts (learn.js) ---
// planFor(r) = the routine as you'd do it today; why lands in db.active.learn, so the note can show it and take it back.
// Also what the watch sent before this phone last saved. What you deleted in History doesn't count.
const soccerLog = () => [...db.watch, ...watchS.items.filter(i => !db.gone?.['a:w' + i.id])].filter(i => i.t === 'soccer');
const hrTop = () => topRate(soccerLog(), db.runs, db.hrTop);
const agoText = t => { const d = Math.round((new Date(dayKey(Date.now()) + 'T12:00') - new Date(dayKey(t) + 'T12:00')) / 864e5); return d < 1 ? 'today' : d === 1 ? 'yesterday' : `on ${longDay(new Date(t).getDay())}` };
const planFor = r => planDay(applyTune(r.ex, tuneOf(r)), { find, past: db.workouts.filter(w => sameRoutine(w, r)), lastOf: lastTime, keep: db.keepSets?.[r.id],
  starts: [...realWorkouts(), ...watchLifts()].map(w => w.start).sort().reverse(), soccer: soccerLog(), runs: db.runs });
// Each change in a few words: [which, icon, what, why].
function learnRows(why, ex) {
  const { sets, back, legs } = why || {}, rows = [];
  if (back) rows.push(['back', 'bolt', back.first ? 'Easing back in' : 'Almost back', back.first ? `${plural(back.days, 'day')} off, so ${Math.round((1 - back.ease) * 100)}% lighter` : 'A little lighter once more']);
  if (legs) rows.push(['legs', 'shoe', legs.k === 'soccer' ? 'Lighter legs' : 'Same leg weights', `${legs.k === 'soccer' ? 'You played soccer' : 'You ran long'} ${agoText(legs.at)}`]);
  if (sets) {
    const ids = Object.keys(sets.add), names = ids.map(id => nice(ex.find(x => x.id === id)?.n || find(id)?.n || '')).filter(Boolean);
    rows.push(['sets', 'check', sets.now ? `${sets.now} sets${sets.all ? ' each' : ''}${sets.was ? `, not ${sets.was}` : ''}` : 'Fewer sets', sets.all ? 'You skipped the rest last time' : `You keep skipping the last on ${names.length > 1 ? plural(names.length, 'lift') : names[0]}`]);
  }
  return rows;
}
// At the end: mark what was lighter because of a break or tired legs, so it isn't read as you getting weaker.
function learnMark(a) {
  const { back, legs } = a.learn || {};
  delete a.learn;
  if (!back && !legs) return;
  for (const x of a.ex) {
    if (!x.sets.length || unit(x) !== 'reps') continue;
    const last = pastOf(x.id)[0];
    if (back) { x.after = 'back'; if (last && topSet(x).w < topSet(last).w) x.ease = Math.min(x.ease || 1, back.ease) }
    else if (!isFix(x.id) && legDue(x.id, { find, lastOf: lastTime })) x.after = legs.k;
  }
}

// --- views ---
// What the split asks of today (see queuePos in plan.js). todo: the queue slots still to do today, one per routine
// scheduled on this weekday. done: today's finished routine workouts, newest first.
// next: once today is clear, the routine that follows and how many days until your next training day.
function agenda() {
  const { cycle, i } = queuePos(db.routines, db.workouts), n = cycle.length, wd = new Date().getDay(), today = dayKey(Date.now());
  const done = db.workouts.filter(w => dayKey(w.start) === today && cycle.some(s => sameRoutine(w, s.r)));
  const due = cycle.filter(s => s.wd === wd).length;
  const todo = Array.from({ length: Math.max(0, due - done.length) }, (_, k) => cycle[(i + k) % n]);
  let next = null;
  if (n && !todo.length) for (let k = 1; !next; k++) if (cycle.some(s => s.wd === (wd + k) % 7)) next = { r: cycle[i].r, k };
  return { todo, done, next };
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
  if (db.runs.some(r => new Date(r.start) >= since)) recent.push('Calf_Stretch_Hands_Against_Wall', 'Hamstring_Stretch', 'All_Fours_Quad_Stretch');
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
  const logged = new Set([...db.workouts, ...watchLifts()].map(w => dayKey(w.start)));
  let doneN = 0, planN = 0;
  const wk = db.runPlan || db.runs.length ? runWeek() : null, ran = wk ? wk.days.filter(d => d.done).length : 0, runN = wk ? wk.days.filter((d, i) => d.done || wk.plan[i] && !wk.plan[i].opt).length : 0;
  const cells = DAYS.map((wd, n) => {
    const d = new Date(start); d.setDate(start.getDate() + n);
    const k = dayKey(d), planned = db.routines.some(r => r.days.includes(wd)), did = logged.has(k);
    if (did) doneN++;
    if (planned) planN++;
    const state = did ? 'done' : planned ? (k < today ? 'missed' : 'plan') : 'off';
    const rd = wk && (wk.days[n].done ? 'ran' : wk.plan[n] && !wk.plan[n].opt ? (k < today ? 'skip' : 'plan') : 'none');
    return `<li class="wd ${state}${k === today ? ' today' : ''}" aria-label="${longDay(wd)}${did ? ', worked out' : planned ? ', planned' : ''}${rd === 'ran' ? ', ran' : rd === 'plan' ? ', run planned' : ''}">
      <small>${dayName(wd)[0]}</small><span>${did ? icon('check') : d.getDate()}</span>${rd ? `<i class="rd ${rd}"></i>` : ''}</li>`;
  }).join('');
  const goal = planN ? `${doneN} of ${planN} this week` : `${plural(doneN, 'workout')} this week`;
  const pct = planN ? Math.min(1, doneN / planN) : 0;
  return `<section class="card week-card">
    <div class="week-top"><h2>This week</h2><span class="muted">${goal}</span></div>
    ${planN ? `<div class="meter"><i style="width:${pct * 100}%"></i></div>` : ''}
    <ol class="wdays">${cells}</ol>
    ${wk ? `<button class="run-line" data-act="runs">${icon('shoe')}<span>${db.runPlan ? `${ran} of ${plural(runN, 'run')}` : plural(ran, 'run')}</span><span class="num">${Math.round(wk.sum)}${db.runPlan ? ` of ${Math.round(wk.goal)}` : ''} min</span>${icon('chev', 'ic chev')}</button>` : ''}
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
  const r = db.active || agenda().todo[0]?.r;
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

function liftHero() {
  const a = db.active;
  if (a) return `<section class="hero live">
    <p class="eyebrow"><i class="pulse"></i>In progress</p>
    <h2>${esc(a.name || 'Workout')}</h2>
    <p class="meta"><span id="elapsed" class="num">${clock(a.start)}</span> · ${plural(setCount(a), 'set')} logged</p>
    <button class="btn primary big" data-act="start">${icon('play')}Resume workout</button>
  </section>`;
  const { todo, done, next } = agenda();
  if (todo.length) {
    const { r, wd } = todo[0], { ex, why } = planFor(r), learned = learnRows(why, ex);
    return `<section class="hero">
      <p class="eyebrow">Today's workout</p>
      <h2>${esc(r.name)}</h2>
      <p class="meta">${plural(r.ex.length, 'exercise')} · about ${estMin(ex)} min</p>
      ${learned.length ? `<p class="learned">${icon('sparkle')}<span>${learned.map(l => esc(l[2])).join(' · ')}</span></p>` : ''}
      ${r.days.includes(new Date().getDay()) ? '' : `<p class="meta">Next in your split · usually on ${r.days.length > 1 ? daysText(r.days) : longDay(wd)}</p>`}
      ${chips(groupsOf(r.ex).slice(0, 3))}
      ${faces(r.ex)}
      <button class="btn primary big" data-act="run" data-id="${r.id}">${icon('play')}Start workout</button>
      <div class="hero-two"><button class="btn quiet" data-act="routine" data-id="${r.id}">Preview exercises</button>
      <button class="btn quiet" data-act="say-start" data-id="${r.id}">${icon('chat')}Different today?</button></div>
    </section>
    ${todo.slice(1).map(s => s.r).map(o => `<button class="row-card" data-act="run" data-id="${o.id}">
      <span class="tile">${icon('play')}</span><span><b>Also today: ${esc(o.name)}</b><small>${plural(o.ex.length, 'exercise')}</small></span>${icon('chev', 'ic chev')}</button>`).join('')}`;
  }
  if (done.length) {
    const w = done[0];
    return `<section class="hero done">
      <p class="eyebrow ok">${icon('check')}Done today</p>
      <h2>${esc(w.name)}</h2>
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
  const lifts = watchLifts();
  if (!db.workouts.length && !db.runs.length && !lifts.length) return '';
  const wk = monday(Date.now()), inWeek = db.workouts.filter(w => new Date(w.start) >= wk), count = inWeek.length + lifts.filter(w => new Date(w.start) >= wk).length;
  // Streak: weeks in a row with at least one workout, counting this week only once it has one.
  const weeks = new Set([...db.workouts, ...db.runs, ...lifts].map(w => +monday(w.start)));
  let streak = 0;
  for (let m = new Date(wk), first = true; ; first = false) {
    if (weeks.has(+m)) streak++;
    else if (!first) break;
    m.setDate(m.getDate() - 7);
    if (streak === 0 && !first) break;
  }
  const vol = inWeek.reduce((n, w) => n + volume(w), 0);
  const ran = db.runs.filter(r => new Date(r.start) >= wk), mi = milesOf(ran);
  return `<section class="stats${db.runs.length ? ' four' : ''}">
    <div class="stat">${icon('bolt')}<b class="num">${count}</b><small>${count === 1 ? 'workout' : 'workouts'} this week</small></div>
    <div class="stat">${icon('flame')}<b class="num">${streak}</b><small>${streak === 1 ? 'week' : 'weeks'} in a row</small></div>
    <div class="stat">${icon('stack')}<b class="num">${fmtNum(vol)}</b><small>lbs this week</small></div>
    ${db.runs.length ? `<div class="stat run">${icon('shoe')}<b class="num">${mi || ran.length ? (mi ? miTxt(mi) : Math.round(ran.reduce((n, r) => n + r.sec / 60, 0))) : 0}</b><small>${mi || !ran.length ? 'miles' : 'minutes'} run this week</small></div>` : ''}
  </section>`;
}

function routineRow(r, up) {
  return `<li><button class="row-card" data-act="routine" data-id="${r.id}">
    <span class="tile day${up ? ' on' : ''}">${r.days.length ? dayName(DAYS.find(d => r.days.includes(d))) : esc(r.name.trim()[0] || 'R')}</span>
    <span><b>${esc(r.name)}</b><small>${[up ? 'Up next' : '', r.days.length > 1 || !r.days.length ? daysText(r.days) : '', plural(r.ex.length, 'exercise'), r.ex.length ? `about ${estMin(planFor(r).ex)} min` : ''].filter(Boolean).join(' · ')}</small></span>
    ${icon('chev', 'ic chev')}
  </button></li>`;
}

function home() {
  const now = new Date(), q = queuePos(db.routines, db.workouts), up = q.cycle[q.i]?.r;
  return `
  <header class="top">
    <div><p class="date">${day(now, true)}</p><h1 class="large">${greeting()}</h1></div>
    <button class="icon-btn" data-act="settings" aria-label="Settings">${icon('gear')}</button>
  </header>
  ${hero()}
  ${ciPrompt()}
  ${storyCard()}
  ${goalCard()}
  ${stuckCard()}
  ${gearCard()}
  ${!db.active && (db.routines.length || db.workouts.length) ? `<button class="row-card quick" data-act="start">
    <span class="tile">${icon('plus')}</span><span><b>Quick start</b><small>Empty workout, add as you go</small></span>${icon('chev', 'ic chev')}</button>` : ''}
  ${weekStrip()}
  ${muscleCard()}
  ${stats()}
  <div class="sec-head"><h2>Routines</h2><button class="chip-btn" data-act="new-routine">${icon('plus')}New</button></div>
  ${db.routines.length
    ? `<ul class="list">${db.routines.map(r => routineRow(r, r === up)).join('')}</ul>
       <button class="row-card subtle" data-act="quiz"><span class="tile">${icon('sparkle')}</span><span><b>${db.quiz ? 'Finish your recommended plan' : 'Build a new plan'}</b><small>From your days, goals and equipment</small></span>${icon('chev', 'ic chev')}</button>`
    : `<div class="empty-card"><p>Routines are workouts you repeat, like Push or Leg day. Make your own, or let Rep plan them.</p>
       <button class="btn secondary" data-act="new-routine">${icon('plus')}Create a routine</button></div>`}
  ${!db.active && !db.routines.length && !db.workouts.length ? `<button class="btn quiet" data-act="start">Or start an empty workout</button>` : ''}
  ${tabbar()}`;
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
  const all = [...db.workouts, ...db.watch, ...db.runs], newest = all.reduce((a, w) => (w.start > a ? w.start : a), ''), oldest = all.reduce((a, w) => (!a || w.start < a ? w.start : a), '');
  selDay ||= newest ? dayKey(newest) : today;
  const done = new Set([...db.workouts, ...db.watch].map(w => dayKey(w.start))), ran = new Set(db.runs.map(r => dayKey(r.start)));
  const last = monday(Date.now()), first = monday(oldest || Date.now());
  const start = new Date(Math.min(first, new Date(last).setDate(last.getDate() - 7 * 7))); // at least 8 weeks
  const weeks = [];
  for (const w = new Date(start); w <= last; w.setDate(w.getDate() + 7)) weeks.push(new Date(w));
  const month = d => d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const sel = new Date(selDay + 'T12:00');
  const list = [...db.workouts.map((w, i) => [w, i]), ...db.watch.map(w => [w])].filter(([w]) => dayKey(w.start) === selDay).sort(([a], [b]) => byStart(a, b)), runs = db.runs.filter(r => dayKey(r.start) === selDay);
  const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  const inMonth = [...db.workouts, ...db.watch].filter(w => new Date(w.start) >= m0), total = db.workouts.length + db.watch.length;
  const runsMonth = db.runs.filter(r => new Date(r.start) >= m0), miles = milesOf(runsMonth);
  const mins = inMonth.reduce((n, w) => n + (w.ex ? (new Date(w.end || w.start) - new Date(w.start)) / 1000 : w.sec) / 60, 0) + runsMonth.reduce((n, r) => n + r.sec / 60, 0);
  return `
  <header class="top"><div><p class="date">${plural(total, 'workout')}${db.runs.length ? ` and ${plural(db.runs.length, 'run')}` : ''} logged</p><h1 class="large">History</h1></div></header>
  ${all.length ? `<section class="stats ${db.runs.length ? 'three' : 'two'}">
    <div class="stat">${icon('bolt')}<b class="num">${inMonth.length}</b><small>${inMonth.length === 1 ? 'workout' : 'workouts'} this month</small></div>
    <div class="stat">${icon('clock')}<b class="num">${mins >= 60 ? `${(mins / 60).toFixed(1)}` : Math.round(mins)}</b><small>${mins >= 60 ? 'hours' : 'minutes'} this month</small></div>
    ${db.runs.length ? `<div class="stat run">${icon('shoe')}<b class="num">${miles ? miTxt(miles) : runsMonth.length}</b><small>${miles ? 'miles' : runsMonth.length === 1 ? 'run' : 'runs'} this month</small></div>` : ''}
  </section>` : ''}
  ${storyRow(selDay.slice(0, 7))}
  <section class="card cal">
    <div class="week-top"><h2 id="month">${month(sel)}</h2><span class="muted">Swipe for past weeks</span></div>
    <div class="strip" id="strip">${weeks.map(m => {
      const thu = new Date(m); thu.setDate(m.getDate() + 3);
      return `<div class="week" data-m="${month(thu)}">${[0, 1, 2, 3, 4, 5, 6].map(n => {
        const d = new Date(m); d.setDate(m.getDate() + n);
        const k = dayKey(d);
        return `<button data-act="sel" data-k="${k}" aria-pressed="${k === selDay}"${k === today ? ' class="today"' : ''}${k > today ? ' disabled' : ''}
          aria-label="${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${done.has(k) ? ', workout logged' : ''}${ran.has(k) ? ', run logged' : ''}">
          <small>${dayName(d.getDay())[0]}</small><b>${d.getDate()}</b><span class="dots2">${done.has(k) || !ran.has(k) ? `<i${done.has(k) ? ' class="dot"' : ''}></i>` : ''}${ran.has(k) ? '<i class="dot run"></i>' : ''}</span></button>`;
      }).join('')}</div>`;
    }).join('')}</div>
  </section>
  <div class="sec-head"><h2>${selDay === today ? 'Today' : day(sel, true)}</h2></div>
  ${runs.map(runLog).join('')}
  ${list.length || runs.length ? list.map(([w, i]) => i == null ? watchCard(w) : `<section class="card day-w">
    <div class="dw-head"><div><h3>${esc(w.name || 'Workout')}</h3><p class="muted">${time(w.start)}${w.feel ? ` · ${feltTxt(w)}` : ''}</p></div>
      <button class="icon-btn small" data-act="del-past" data-i="${i}" aria-label="Delete this workout">${icon('trash')}</button></div>
    <div class="kpis small">
      <div><b class="num">${durShort(w.start, w.end)}</b><small>time</small></div>
      <div><b class="num">${setCount(w)}</b><small>sets</small></div>
      <div><b class="num">${fmtNum(volume(w))}</b><small>lbs moved</small></div>
    </div>
    ${coolLine(w)}
    ${beatLine(w)}
    ${pexList(w)}
    ${w.src === 'watch' ? `<button class="btn quiet" data-act="sets-edit" data-id="${esc(w.start)}">Edit sets</button>` : ''}
  </section>`).join('') : `<div class="empty-card center">${icon('history', 'ic big')}<p>${all.length ? 'Nothing logged this day.' : 'Finish a workout or a run and it shows up here.'}</p>${db.runPlan || all.length ? `<button class="btn quiet" data-act="run-log">Log a run</button>` : ''}</div>`}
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
// skip: you moved on before the last set, so Rep treats it as finished and doesn't bring you back.
const isFull = x => (goal(x) ? x.sets.length >= goal(x) : x.sets.length > 0);
const isDone = x => !!x.skip || isFull(x);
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
  for (const x of a.ex) { const g = x.skip ? x.sets.length : goal(x) || Math.max(1, x.sets.length); all += g; done += Math.min(x.sets.length, g) }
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

// One bar per exercise, filled as its sets go in.
const segs = (a, at = -1) => `<div class="segs" role="progressbar" aria-label="Workout progress" aria-valuenow="${Math.round(progressOf(a) * 100)}">${a.ex.map((x, j) => {
  const g = goal(x) || Math.max(1, x.sets.length);
  return `<i${j === at ? ' class="at"' : ''}><b style="width:${isDone(x) ? 100 : x.sets.length / g * 100}%"></b></i>`;
}).join('')}</div>`;
// The start and end of the movement, one fading into the other.
const moves = e => `<div class="moves">${e?.i?.length ? pic(e.i[0], 'alt=""') + (e.i[1] ? pic(e.i[1], 'class="b" alt=""') : '') : `<span>${icon('library')}</span>`}</div>`;
const planTxt = x => (goal(x) ? `${goal(x)} × ${x.t.r}` : x.t?.r || '');

function overview() {
  const a = db.active, n = a.ex.findIndex(x => !isDone(x)), any = setCount(a) > 0;
  if (!a.ex.length) return `<div class="empty-card center">${icon('library', 'ic big')}<p>Add your first exercise</p>
    <button class="btn primary" data-act="pick">${icon('plus')}Add exercises</button></div>`;
  const todo = a.ex.map((x, j) => [x, j]).filter(([x]) => !isDone(x)), over = a.ex.map((x, j) => [x, j]).filter(([x]) => isDone(x));
  const meta = x => [x.sets.length ? `${x.sets.length} of ${goal(x) || x.sets.length} sets` : planTxt(x), !x.sets.length && tip(x)?.w ? `${tip(x).w} lbs` : ''].filter(Boolean).join(' · ');
  const was = x => (x.was ? `<small class="was">${icon('swap')}For ${esc(x.was)}</small>` : '');
  return `
  <h1 class="large wo-h">${esc(a.name || 'Workout')}</h1>
  <p class="wo-sub">${plural(a.ex.length, 'exercise')} · ${estMin(a.ex)} min</p>
  ${segs(a)}
  ${any && isPlain(a.say) ? '' : sayBar(a)}
  ${any ? '' : soreAsk(a) + startNote(a)}
  ${n >= 0 ? `<button class="up-card" data-act="cur" data-i="${n}">${moves(find(a.ex[n].id))}<span class="up-txt"><small>${any ? 'Next' : 'First'}</small><b>${esc(nice(a.ex[n].n))}</b><span>${esc(meta(a.ex[n]))}</span>${was(a.ex[n])}</span></button>` : ''}
  <ul class="ex-list">${todo.filter(([, j]) => j !== n).map(([x, j]) => `<li><button class="ex-card" data-act="cur" data-i="${j}">
    <span class="thumb">${thumb(find(x.id))}</span>
    <span class="ex-main"><b>${esc(nice(x.n))}</b><small>${esc(meta(x))}</small>${was(x)}</span></button>
    ${x.sets.length ? '' : `<button class="swap-btn${gearNote(x.id) || x.off ? ' warn' : ''}" data-act="swap" data-i="${j}" aria-label="Swap ${esc(x.n)}">${icon('swap')}</button>`}</li>`).join('')}</ul>
  ${over.length ? `<details class="over"${n < 0 || overOpen ? ' open' : ''}><summary>${icon('check')}<b>${over.filter(([x]) => x.sets.length).length} done</b>${over.some(([x]) => !x.sets.length) ? `<span>${over.filter(([x]) => !x.sets.length).length} skipped</span>` : ''}${icon('chev', 'ic chev')}</summary>
    <ul class="ex-list">${over.map(([x, j]) => `<li><button class="ex-card done" data-act="cur" data-i="${j}"><span class="thumb">${thumb(find(x.id))}</span>
      <span class="ex-main"><b>${esc(nice(x.n))}</b><small>${x.sets.length ? plural(x.sets.length, 'set') : 'Skipped'}</small></span></button></li>`).join('')}</ul></details>` : ''}
  <div class="wo-tools"><button class="chip-btn" data-act="pick">${icon('plus')}Add</button>${any && canSay(a) ? `<button class="chip-btn" data-act="say">${icon('chat')}Tell Rep</button>` : ''}</div>
  <div class="foot-bar">${a.rest ? restDock() : ''}
    ${n < 0
      ? `<button class="btn primary big" data-act="finish">${icon('check')}Finish workout</button>`
      : `<button class="btn primary big" data-act="cur" data-i="${n}">${icon('play')}${any ? 'Continue' : 'Start'}</button>`}
  </div>`;
}
let overOpen = false; // is the list of finished exercises open?

// --- the effort scale ---
// Seven bars, easiest to hardest. Tap one, or slide across and let go. what: 'set' or 'day', which meaning to show.
function effort(actName, n, what, q, attrs = '', after = '') {
  const e = EFFORT[n];
  return `<div class="eff${n ? ' on' : ''}" style="--c:var(--e${n || 4})">
    <p class="eff-now" aria-live="polite"><b>${e ? e.t : q}</b><small>${e ? e[what] : 'Tap or slide'}</small></p>
    <div class="eff-row" role="group" aria-label="${esc(q)}">${EFFORT.slice(1).map((o, i) =>
      `<button type="button" data-act="${actName}" ${attrs} data-v="${i + 1}" data-t="${o.t}" data-s="${esc(o[what])}" style="--h:${34 + i * 11}%;--k:var(--e${i + 1})" aria-pressed="${n === i + 1}" aria-label="${o.t}. ${esc(o[what])}"><i></i></button>`).join('')}</div>
    <div class="eff-ends" aria-hidden="true"><span>Easy</span><span>Just right</span><span>Hard</span></div>
    ${after}</div>`;
}
// What the rating of the last set changes: the next set, or the next time once this is the last one.
function effLine(x, i) {
  const ls = x.sets.at(-1), e = find(x.id);
  if (!effortOf(ls)) return '';
  if (!isFull(x) || !goal(x)) { const nx = adjust(ls, effortOf(ls), e); return ['Next set', nx.w, nx.r] }
  if (isFix(x.id) || x.ease || x.cap || x.light) return '';
  const sg = suggest(x, e, [x, ...pastOf(x.id)], db.profile);
  return sg ? ['Next time', sg.w, sg.r] : '';
}
document.addEventListener('toggle', e => { if (e.target.matches?.('.over')) overOpen = e.target.open }, true);
let rate = null; // { i, n, off }: show the scale for set n again, or (off) put it away unrated

const diffTxt = (w, r, from) => {
  const d = w - (from.w || 0), k = r - from.r;
  return d ? `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} lbs` : k ? `${Math.abs(k)} ${k > 0 ? 'more' : 'fewer'} rep${Math.abs(k) > 1 ? 's' : ''}` : 'Same again';
};

function step(x, i) {
  const a = db.active, prev = lastTime(x.id), u = unit(x), c = x.sets.length, e = find(x.id), reps = u === 'reps';
  const g = goal(x), full = g ? c >= g : false, rows = g ? Math.max(g, c) : c + 1;
  // Next set's starting numbers: the last set, moved by how it felt; else today's suggestion.
  const sg = reps ? tip(x) : null, ls = x.sets.at(-1), lv = effortOf(ls);
  const seed = ls ? adjust(ls, lv, e)
    : sg ? { w: sg.w || '', r: parseInt(sg.r) || '' }
    : prev?.sets[c] || prev?.sets.at(-1) || { w: '', r: reps ? parseInt(x.t?.r) || '' : timedNum(x.t?.r) };
  // After each set, one question while you rest: how was it? Then the next set.
  const mine = rate?.i === i && rate.n === c, asking = reps && c > 0 && (full || (mine ? !rate.off : !lv && !!a.rest));
  const n = nextEx(i), end = full, old = prev?.sets[c] || prev?.sets.at(-1);
  const pip = (_, j) => {
    const t = x.sets[j], k = effortOf(t);
    return t ? `<li><button data-act="rm-set" data-i="${i}" data-j="${j}"${k ? ` style="--k:var(--e${k})"` : ''} class="${flash?.[0] === i && flash[1] === j ? 'new' : ''}" aria-label="Set ${j + 1}: ${lbs(t.w)} by ${t.r}${k ? `, ${EFFORT[k].t}` : ''}. Tap to remove."><b class="num">${t.w > 0 ? `${t.w}<i>×</i>` : ''}${t.r}</b></button></li>`
      : `<li class="${j === c ? 'at' : ''}"><span class="num">${j + 1}</span></li>`;
  };
  const why = [x.why, sg && !c ? sg.why : '', c ? '' : goalNote(x)].filter(Boolean);
  const line = asking ? effLine(x, i) : '';
  const head = c
    ? lv ? `<button type="button" class="from" data-act="rate" data-i="${i}" style="--k:var(--e${lv})"><i></i>${EFFORT[lv].t}</button><span class="muted">${diffTxt(seed.w, seed.r, ls)}</span>`
      : reps ? `<button type="button" class="from" data-act="rate" data-i="${i}"><i></i>Rate set ${c}</button>` : '<span></span>'
    : why.length ? `<button type="button" class="from why ${sg?.dir || ''}" data-act="why" aria-expanded="false" aria-controls="why">${icon(sg?.dir === 'up' ? 'up' : sg?.dir === 'down' ? 'down' : 'sparkle')}${sg && old && seed.r ? diffTxt(seed.w || 0, seed.r, old) : 'Today'}</button>` : '<span></span>';
  const form = `<form class="log" id="logf" data-i="${i}">
      <div class="log-h">${head}${!c && old ? `<span class="muted num">Last ${old.w > 0 ? `${old.w} × ` : ''}${old.r}</span>` : ''}</div>
      ${!c && why.length ? `<div id="why" hidden>${why.map(t => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
      <div class="io">${stepper('w', seed.w, 5, 'lbs')}${stepper('r', seed.r, 1, u)}</div></form>`;
  const logBtn = `<button class="btn primary big" form="logf">${icon('check')}Log set</button>`;
  const go1 = n < 0
    ? `<button class="btn primary big" data-act="finish">${icon('check')}Finish workout</button>`
    : `<button class="btn primary big" data-act="move-on" data-i="${i}"><span class="lbl">${esc(nice(a.ex[n].n))}</span>${icon('chev')}</button>`;
  const left = g ? g - c : 0, skip = `<button class="btn secondary big skip-btn" data-act="move-on" data-i="${i}" aria-label="${c ? left ? `Skip the last ${plural(left, 'set')}` : 'Done with this' : 'Skip this exercise'}${n < 0 ? ' and finish' : `. Next: ${esc(a.ex[n].n)}`}">${icon('next')}${c ? 'Done' : 'Skip'}</button>`;
  return `
  <div class="stage">
    ${moves(e)}
    <header class="stage-bar"><button class="glass" data-act="cur" aria-label="All exercises">${icon('back')}</button><span class="glass time num" id="elapsed">${clock(a.start)}</span>
      <button class="glass" data-act="ex-more" data-i="${i}" aria-label="More for ${esc(x.n)}">${icon('more')}</button></header>
    ${segs(a, i)}
    <div class="stage-txt"><h2>${esc(nice(x.n))}</h2><p>${esc(planTxt(x))}${reps && x.t ? ' reps' : ''}</p></div>
  </div>
  ${!c && (x.off || gearNote(x.id)) ? `<div class="note-card warn">${icon('swap')}<p>${x.off ? 'This felt off last time' : gearNote(x.id)}</p><button class="chip-btn" data-act="swap" data-i="${i}">Swap</button></div>` : ''}
  <ol class="pips" style="--n:${rows}">${Array.from({ length: rows }, pip).join('')}</ol>
  ${asking ? `<section class="card eff-card">${effort('feel', lv, 'set', full ? 'How was the last set?' : `How was set ${c}?`, `data-i="${i}"`,
      line ? `<p class="eff-next"><span>${line[0]}</span><b class="num">${line[1] > 0 ? `${line[1]}<small>lbs</small><i>×</i>` : ''}${esc(line[2])}</b></p>` : '')}</section>`
    : end && !reps ? '' : reps ? `<section class="card set-card">${form}</section>`
    : `${holdCard(x, i, seed.r)}<details class="by-hand"><summary>Type it in</summary><section class="card set-card">${form}<button class="btn secondary" form="logf">Log set</button></section></details>`}
  <div class="foot-bar${end || !reps ? '' : ' duo'}">${a.rest ? restDock() : ''}
    ${end ? go1 : !reps ? skip : skip + (asking ? `<button class="btn secondary big" data-act="rate" data-off="1" data-i="${i}">Set ${c + 1}</button>` : logBtn)}
  </div>`;
}
// Everything you need now and then for one exercise.
function exMore(i) {
  const x = db.active.ex[i], a = db.active, prev = lastTime(x.id), c = x.sets.length;
  const row = (act, ic, t, cls = '') => `<button class="set-row ${cls}" data-act="${act}" data-i="${i}" data-id="${esc(x.id)}"><span class="tile">${icon(ic)}</span><span><b>${t}</b></span></button>`;
  open(`<h2>${esc(nice(x.n))}</h2>
    ${prev ? `<p class="muted num last-sets">${day(db.workouts.find(w => w.ex.includes(prev)).start)}: ${prev.sets.map(s => `${s.w > 0 ? `${s.w} × ` : ''}${s.r}`).join(', ')}</p>` : ''}
    <div class="menu">${find(x.id) ? row('info', 'play', 'How to do it') : ''}${c ? '' : row('swap', 'swap', 'Swap')}${c ? row('more', 'plus', 'Add a set') : ''}${canSay(a) ? row('say', 'chat', 'Tell Rep') : ''}${row('rm-ex', 'trash', 'Remove', 'danger')}</div>`, 'menu-sheet');
}

// Where you are today, in a few words.
function placeTxt(a) {
  const loc = a.loc || defaultLoc(), n = a.ex.filter(x => x.was).length;
  return `${a.gear?.label || LOCS.find(l => l[0] === loc)[1]}${n ? `, ${n} swapped` : ''}`;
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
function workout() {
  const a = db.active, i = a.ex[a.cur] ? a.cur : null;
  if (a.rest && !restLeft()) a.rest = null;
  if (i != null) return step(a.ex[i], i);
  return `
  <header class="bar">
    <button class="txt" data-act="discard">Discard</button>
    <div class="ttl"><small id="elapsed" class="num">${clock(a.start)}</small></div>
    ${setCount(a) ? '<button class="pill" data-act="finish">Finish</button>' : ''}
  </header>
  ${overview()}`;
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
  ${browse || pickFor === 'sets' ? '' : suggBlock()}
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
let ciAt = null; // start time of the workout the open check-in is about
const ciWorkout = () => db.workouts.find(w => w.start === ciAt);

function checkin(w) {
  const lifts = w.ex.filter(x => unit(x) === 'reps');
  return `<div class="checkin">
    <div class="eff-box">${effort('checkin', effortOf(w), 'day', 'How was the workout?')}</div>
    ${w.feel ? `<p class="ci-note">${icon('check')}<span>${feelNote(w)}</span></p>
    ${lifts.length ? `<h3 class="sheet-h">Did anything hurt?</h3>
    <div class="offs">${lifts.map(x => `<button data-act="off" data-id="${esc(x.id)}" aria-pressed="${(w.off || []).includes(x.id)}">${esc(x.n)}</button>`).join('')}</div>` : ''}` : ''}
  </div>`;
}
function feelNote(w) {
  const r = routineOf(w), n = tuneOf(r), was = w.tb ?? n;
  const k = effortOf(w), more = n > was ? `, and 1 more set on the first two lifts of ${esc(r.name)}` : '';
  return ['', `Weights go up wherever you hit your reps${more}.`, `Weights go up wherever you hit your reps${more}.`, 'A couple more reps next time.', 'Right on plan.', 'Same weights once more.',
    `Same weights next time${n < was ? ', and 1 set less on the smaller lifts' : ''}.`, `A step lighter next time${n < was ? ', and 1 set less on the smaller lifts' : ''}.`][k];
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
// Shown before the first set: what Rep changed for this session and why, a row each. undo = it can be taken back.
const learnCard = (rows, undo) => (rows.length ? `<ul class="learn">${rows.map(([k, ic, t, d]) => `<li>${icon(ic)}<span><b>${esc(t)}</b><small>${esc(d)}</small></span>${undo && k ? `<button class="chip-btn" data-act="unlearn" data-k="${k}">Undo</button>` : ''}</li>`).join('')}</ul>` : '');
function startNote(a) {
  const off = a.ex.filter(x => x.off).map(x => x.n), c = a.ex.find(x => x.carry), rows = learnRows(a.learn, a.ex);
  if (!a.learn?.sets && a.tune > 0) rows.push(['', 'up', `${plural(a.tune, 'more set')} on your first two lifts`, 'The last ones felt easy']);
  if (!a.learn?.sets && a.tune < 0) rows.push(['', 'down', '1 less set on the smaller lifts', 'Last time felt too hard']);
  if (c) rows.push(['', 'clock', c.n, 'Time ran out on it last time']);
  if (off.length) rows.push(['', 'swap', off.length > 1 ? `${off.length} lifts felt off` : `${off[0]} felt off`, `Open ${off.length > 1 ? 'them' : 'it'} to try a swap`]);
  return learnCard(rows, true);
}
// Suggested weight on a routine row. In the plan quiz, your answers stand in for a profile.
function wHint(x) {
  if (unit(x) !== 'reps' || !x.t) return '';
  const sg = (view !== 'quiz' && fixTip(x)) || coachFor(x, view === 'quiz' && quiz ? quiz : db.profile);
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
// a.gear: what today's place has, when you told Rep (a hotel gym, or your gym with the rack taken).
const gearNow = () => db.active?.gear || (db.active?.loc ? gearFor(db.active.loc) : profGear());
const defaultLoc = () => db.loc || (equipOf() === 'gym' ? 'gym' : 'home');
const NOISY = /jump|\bhops?\b|bound|skip|plyo|burpee|slam|throw|toss|sprint|explosive|handstand/i;
const noisy = id => { const e = find(id); return NOISY.test(`${id.replace(/_/g, ' ')} ${e?.n || ''} ${(e?.s || []).slice(0, 2).join(' ')}`) };
const GEAR = { bench: 'a bench', incline: 'an incline bench', bar: 'a pull-up bar', dip: 'dip bars' };
const EQUIP_OK = { gym: () => true, db: e => /^(dumbbell|body only)?$/.test(e.e || ''), bw: e => /^(body only)?$/.test(e.e || '') };
// Why an exercise doesn't work with this gear ("Needs a bench", "Too loud for quiet mode"), or '' when it does.
function gearNote(id, g = gearNow()) {
  const e = find(id);
  if (!e) return '';
  if (g.have) return missing(e, id, g.have) || (g.no?.includes(kindOf(e)) ? 'The rack is taken' : '');
  if (!EQUIP_OK[g.equip](e)) return `Needs ${/barbell|e-z/.test(e.e) ? 'a barbell' : /cable/.test(e.e) ? 'a cable machine' : /machine/.test(e.e) ? 'a machine' : 'equipment you don’t have at home'}`;
  if (!fits(id, g.equip, g.kit, e.s)) return `Needs ${GEAR[needOf(id, e.s)] || 'equipment you don’t have'}`;
  if (g.quiet && noisy(id)) return 'Too loud for quiet mode';
  if (g.no?.includes(kindOf(e))) return 'The rack is taken';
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

// --- say it: tell Rep what's different today ---
// say.js reads the words and refits the day; this part keeps it in the workout and draws it.
// While a day is changed, a.base is the plan it started from, each exercise's b is its place in it,
// and a.say is what you said. So every change starts from the plan again, and taking it back restores it.
const canSay = a => !isStretchDay(a) && a.ex.length > 0;
function sayGear(a, c) {
  if (c.place === 'here') {
    const g = { equip: 'gym', kit: [], have: c.have, label: c.gym || PLACES.here.label, note: gymLine(c.have, c.dbMax) };
    return { loc: a.loc0 || a.loc || defaultLoc(), own: true, g: c.rack ? { ...g, no: ['bar'] } : g };
  }
  const p = PLACES[c.place], loc = p && !p.gear ? c.place : a.loc0 || a.loc || defaultLoc();
  const g = p?.gear ? { ...p.gear, label: p.label, note: p.note } : gearFor(loc);
  return { loc, own: !!p?.gear || !!c.rack, g: c.rack ? { ...g, no: ['bar'] } : g };
}
const planOf = a => a.base || a.ex.map(x => ({ id: x.p?.id || x.id, n: x.p?.n || x.n, ...(x.t ? { t: x.t } : {}), ...(x.off ? { off: 1 } : {}) }));
// What the day would look like with these fields. Changes nothing.
function trySay(a, c) {
  const base = planOf(a), { g } = sayGear(a, c), done = {}, known = knownCounts();
  a.ex.forEach((x, i) => { if (x.sets.length) done[a.base ? x.b : i] = { id: x.id, n: x.n, sets: x.sets.length } });
  return fitDay(base, c, { find, why: id => gearNote(id, g), known: id => !!known[id],
    swaps: (id, inUse) => swapAllOptions({ id }, inUse, g).map(o => o.id),
    per: minPerSet(db.workouts) || 2.5,
    weight: (id, t) => (fixTip({ id }) || coachFor({ id, t }))?.w || 0 }, done);
}
function applySay(a, c) {
  a.loc0 ||= a.loc || defaultLoc();
  if (!a.base) { a.base = planOf(a); a.ex.forEach((x, i) => { x.b = i }) }
  // Exercises you added since then join the plan.
  for (const x of a.ex) if (x.b == null) { x.b = a.base.length; a.base.push({ id: x.id, n: x.n, ...(x.t ? { t: x.t } : {}) }) }
  const fit = trySay(a, c), cur = a.ex[a.cur]?.b, hold = a.ex[a.hold?.i]?.b, { loc, own, g } = sayGear(a, c);
  const next = [];
  for (const row of fit.rows) {
    const old = a.ex.find(x => x.b === row.i), b = a.base[row.i];
    if (row.state === 'kept' || row.state === 'ended') {
      const { why, ...x } = old;
      if (b.t) x.t = row.state === 'ended' ? { ...b.t, s: x.sets.length } : b.t;
      if (row.state === 'ended') delete x.more;
      next.push({ ...x, ...(row.why ? { why: row.why } : {}) });
    } else if (row.id) {
      const same = row.id === b.id;
      next.push({ id: row.id, n: row.n, ...(row.t ? { t: row.t } : {}), sets: [], b: row.i, ...(same ? (b.off ? { off: 1 } : {}) : { was: b.n }),
        ...(a.ex.find(x => x.b === row.i)?.skip ? { skip: 1 } : {}), ...(row.why ? { why: row.why } : {}), ...(row.ease ? { ease: row.ease } : {}), ...(row.cap ? { cap: row.cap } : {}) });
    } else if (row.cause === 'gear' && !c.place) next.push({ id: b.id, n: b.n, ...(b.t ? { t: b.t } : {}), sets: [], b: row.i }); // no swap: it stays, with its warning
  }
  a.ex = next; a.say = c; a.loc = loc; a.said = sayLine(fit, c);
  if (own) a.gear = g; else delete a.gear;
  if (fit.cut) a.cut = { ...fit.cut.was, t: fit.cut.t }; else delete a.cut;
  const at = b => { const i = next.findIndex(x => x.b === b); return i < 0 ? null : i };
  a.cur = cur == null ? null : at(cur);
  if (a.hold) { const i = hold == null ? null : at(hold); if (i == null) { a.hold = null; keepAwake(false) } else a.hold.i = i }
}
// An exercise you remove leaves the plan too, so telling Rep something later doesn't bring it back.
function forget(a, x) {
  if (!a.base || x.b == null) return;
  const k = x.b, shift = l => (l || []).filter(i => i !== k).map(i => (i > k ? i - 1 : i));
  a.base.splice(k, 1);
  for (const y of a.ex) if (y.b > k) y.b--;
  a.say = { ...a.say, swap: shift(a.say.swap), drop: shift(a.say.drop) };
}
// At the end: remember what was sore, and what time ran out on.
function wrapSay(a) {
  for (const j of a.say?.sore || []) (db.sore ||= {})[j] = { since: db.sore?.[j]?.since || a.start, last: a.start };
  if (a.cut && !a.ex.some(x => x.id === a.cut.id && x.sets.length)) db.carry = { ...a.cut, at: a.start };
  if (isPlain(a.say)) delete a.say;
  delete a.said;
}
// The exercise time ran out on joins the next workout, unless that one trains the same muscle anyway.
function carryIn(a) {
  const c = db.carry; delete db.carry;
  if (!c || Date.now() - new Date(c.at) > 7 * 864e5 || !find(c.id)) return;
  const m = find(c.id).m?.[0];
  if (a.ex.some(x => x.id === c.id || (m && find(x.id)?.m?.[0] === m))) return;
  const at = a.ex.findIndex(x => unit(x) !== 'reps'); // before stretches and cardio
  a.ex.splice(at < 0 ? a.ex.length : at, 0, { id: c.id, n: c.n, ...(c.t ? { t: { ...c.t, s: Math.min(3, c.t.s || 3) } } : {}), sets: [], carry: 1 });
}
// Before the first set: was something sore last time, and does today load it?
function soreAsk(a) {
  if (!canSay(a)) return '';
  const now = Date.now(), j = Object.keys(db.sore || {}).find(j => JOINTS[j] && !a.say?.sore?.includes(j) && now - new Date(db.sore[j].last) < 14 * 864e5
    && a.ex.some(x => loads(find(x.id)).has(j)));
  if (!j) return '';
  const { since, last } = db.sore[j], days = Math.floor((now - new Date(since)) / 864e5);
  return `<div class="note-card sore-ask">${icon('chat')}<p>Your ${JOINTS[j]} was sore on ${day(last)}. How is it today?${days >= 7 ? ` It has been bothering you for ${days} days, so it's worth having a doctor or physical therapist look at it.` : ''}</p>
    <div class="two"><button class="chip-btn" data-act="sore-yes" data-j="${j}">Still sore</button><button class="chip-btn" data-act="sore-no" data-j="${j}">It's fine</button></div></div>`;
}
function sayBar(a) {
  if (!canSay(a)) return '';
  if (isPlain(a.say)) return `<button class="say-bar" data-act="say"><span class="ai-dot">${icon('sparkle')}</span><span><b>Anything different today?</b><small>${esc(placeTxt(a))}</small></span>${icon('chev', 'ic chev')}</button>`;
  const names = a.base.map(x => x.n);
  return `<button class="say-now" data-act="say"><span class="say-chips">${sayChips(a.say, names).map(([, l]) => `<i>${esc(l)}</i>`).join('')}</span>
    <small>${esc(a.said)}</small><b>Change</b></button>`;
}

const SAY_EG = ["My shoulder's sore and I only have 25 minutes", 'Hotel gym, dumbbells up to 50', 'Slept four hours, go easy on me', "Someone's camped in the rack"];
// The four things people say most, each a tile that opens its choices. Low energy has none, so it just switches on.
const SAY_TILES = [['sore', 'ache', 'Sore spot'], ['min', 'clock', 'Less time'], ['place', 'pin', 'Other place'], ['tired', 'moon', 'Low energy']];
const SAY_OPTS = { sore: Object.entries(JOINTS).map(([k, v]) => ['sore', k, cap(v)]), min: [15, 25, 35, 45].map(n => ['min', n, `${n} min`]),
  place: [...Object.entries(PLACES).filter(([k]) => k !== 'here').map(([k, v]) => ['place', k, v.label]), ['more', 'rack', 'Rack is taken']] };
// The open sheet: c = the fields so far, msg = who read it, stop = a red-flag word was said, hit = joints named with it.
let sayS = null, aiOff = false;
const canAsk = () => !!acct.token && !aiOff && navigator.onLine !== false;
function saySheet() {
  sayS = { c: { ...emptySay(), ...structuredClone(db.active.say || {}) }, msg: '', stop: null, hit: [], n: 0, log: [], tab: null };
  open(aiShell("What's different?", 'say-out', sayOut(), 'say', 'Tell Rep anything'), 'ai');
  dockUp();
}
function sayOut() {
  const a = db.active, { c, stop, hit, tab, log } = sayS, names = planOf(a).map(x => x.n);
  if (stop) return `${log.length ? `<p class="me">${esc(log.at(-1))}</p>` : ''}<section class="say-stop" role="alert"><h3>${stop === 'chest' ? 'Stop now' : 'Stop here for today'}</h3>
    <p>${stop === 'chest' ? "Chest pain or trouble breathing isn't something to train through. If it doesn't pass right away, call 911 or your local emergency number."
      : "Rep won't build a workout around that. Have a doctor or physical therapist check it before you load it again. Go today if you can't move it, it looks out of place, or it feels numb."}</p></section>
    <div class="sheet-foot two"><button class="btn secondary big" data-act="${stop === 'injury' && hit.length ? 'say-ache' : 'say-clear'}">${stop === 'injury' && hit.length ? "It's only sore" : 'Not what I meant'}</button>
      <button class="btn primary big" data-act="say-end">End workout</button></div>`;
  const got = sayChips(c, names), fit = trySay(a, c), on = (k, v) => (k === 'sore' ? c.sore.includes(v) : k === 'more' ? !!c[v] : c[k] === v);
  const changed = JSON.stringify(cleanSay(c, names.length)) !== JSON.stringify(cleanSay(a.say || emptySay(), names.length));
  const lit = { sore: c.sore.length, min: c.min, place: c.place || c.rack, tired: c.tired };
  const tiles = `<div class="ai-tiles${got.length || log.length ? ' slim' : ''}">${SAY_TILES.map(([k, ic, l]) => `<button ${k === 'tired' ? 'data-act="say-tap" data-k="more" data-v="tired"' : `data-act="say-tab" data-k="${k}" aria-expanded="${tab === k}"`} aria-pressed="${!!lit[k]}">${icon(ic)}<b>${l}</b></button>`).join('')}</div>
    ${tab ? `<div class="ai-opts">${SAY_OPTS[tab].map(([k, v, l]) => `<button data-act="say-tap" data-k="${k}" data-v="${v}" aria-pressed="${on(k, v)}">${l}</button>`).join('')}${tab === 'place' ? `<button class="cam" data-act="snap">${icon('camera')}Snap this gym</button>` : ''}</div>` : ''}`;
  const moved = fit.rows.filter(r => !['same', 'kept'].includes(r.state)), still = fit.rows.length - moved.length;
  return `${got.length ? '' : tiles}
    ${got.length || log.length ? '' : `<div class="ai-eg"><small>Try</small>${SAY_EG.map(t => `<button data-act="say-eg" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}
    ${log.map(t => `<p class="me">${esc(t)}</p>`).join('')}
    ${aiMsg(sayS.msg, sayS.busy)}
    ${got.length ? `<div class="say-got" role="group" aria-label="What Rep heard. Tap one to take it back.">${got.map(([k, l]) => `<button data-act="say-drop" data-k="${k}" aria-label="Take back ${esc(l)}">${esc(l)}${icon('close')}</button>`).join('')}</div>
    <section class="say-fit"><div class="say-top"><b>${esc(a.name || 'Workout')}</b><span class="num">${fit.min !== fit.was ? `<s>${fit.was}</s>` : ''}${fit.min}<small>min</small></span></div>
      ${moved.length ? `<ul>${moved.map(r => {
        const sg = r.id && r.state !== 'ended' ? tip({ id: r.id, n: r.n, t: r.t, ease: r.ease, cap: r.cap }) : null;
        return `<li class="${r.state}"><span class="thumb">${thumb(find(r.id || r.was.id))}</span><span class="ex-main"><b>${esc(nice(r.id ? r.n : r.was.n))}</b><small>${r.state === 'out' ? 'Left out' : r.state === 'ended' ? 'Done for today' : r.state === 'swap' ? `For ${esc(nice(r.was.n))}` : ''}</small></span>
          <span class="num">${!r.id || r.state === 'ended' ? '' : r.t ? tgt(r.t) : ''}${sg?.w && r.state !== 'out' ? `<small>${sg.w} lbs</small>` : ''}</span>${r.why ? `<details><summary aria-label="Why">${icon('info')}</summary><p>${esc(r.why)}</p></details>` : ''}</li>`;
      }).join('')}</ul>` : `<p class="muted">${esc(sayLine(fit, c))}</p>`}
      ${moved.length && still ? `<p class="still">${icon('check')}${still} stay as planned</p>` : ''}
      ${fit.cut ? `<p class="still">${icon('history')}${esc(fit.cut.was.n)} moves to next time</p>` : ''}</section>${tiles}` : ''}
    ${canAsk() && !got.length && !log.length ? `<p class="fine">Claude reads what you type, with today's exercise names and nothing else.</p>` : ''}
    ${changed || got.length ? `<div class="sheet-foot${got.length ? ' two' : ''}">${got.length ? '<button class="btn secondary big" data-act="say-clear">Undo all</button>' : ''}
      <button class="btn primary big" data-act="${changed ? 'say-use' : 'close'}">${changed ? (got.length ? 'Use this' : 'Back to my plan') : 'Keep it'}</button></div>` : ''}`;
}
function drawSay() {
  const el = document.getElementById('say-out');
  if (!el) return;
  el.innerHTML = sayOut(); dockUp();
}
function setSay(c) { sayS.c = c; sayS.stop = null; sayS.busy = false; sayS.n++; drawSay() }
// The phone reads it at once. For a signed-in account with Claude switched on, Claude reads it too and has the last word.
async function readSay(text) {
  const t = text.trim();
  if (!t || !sayS) return;
  sayS.log = [...sayS.log, t].slice(-3); sayS.tab = null;
  const s = sayS, before = s.c, names = planOf(db.active).map(x => x.n), mine = hear(t, before, names), n = ++s.n;
  if (mine.stop) { s.stop = mine.stop; s.hit = Object.keys(JOINT_RE).filter(j => JOINT_RE[j].test(t)); s.msg = ''; return drawSay() }
  const none = JSON.stringify(cleanSay(mine, names.length)) === JSON.stringify(cleanSay(before, names.length));
  const miss = "Rep didn't catch anything to change. Try a sore spot, your minutes or where you are.";
  s.c = mine; s.stop = null; s.busy = canAsk(); s.msg = s.busy ? 'Reading that…' : none ? miss : 'Here is what Rep heard.'; drawSay();
  if (!canAsk()) return;
  const { have, gym, ...now } = cleanSay(before, names.length);
  const r = await syncCall('POST', '/ai/say', { text: t, now, names }, 40000);
  if (r.status === 403) aiOff = true;                       // this account doesn't have Claude switched on
  if (s !== sayS || s.n !== n || !document.getElementById('say-out')) return; // you moved on meanwhile
  s.busy = false;
  if (r.status === 200) {
    const got = r.body.say || {}, c = cleanSay(got.place === 'here' ? { ...got, have, gym } : got, names.length);
    if (c.stop) { s.stop = c.stop; s.hit = Object.keys(JOINT_RE).filter(j => JOINT_RE[j].test(t)) }
    delete c.stop;
    // An exercise you named is certain on the phone, so Claude finding nothing doesn't take it away.
    let same = JSON.stringify(c) === JSON.stringify(cleanSay(before, names.length));
    if (same && !s.stop && (mine.swap.length > c.swap.length || mine.drop.length > c.drop.length)) { Object.assign(c, { swap: mine.swap, drop: mine.drop }); same = false }
    s.c = c; s.msg = same ? 'Claude found nothing in that to change.' : 'Read by Claude.';
  } else s.msg = none ? miss : r.status === 429 ? r.body.message : `Here is what Rep heard.${r.status === 403 || r.status === 401 ? '' : ' Claude did not answer.'}`;
  drawSay();
}

// --- runs ---
// run.js decides how long each run is and where it goes; this part reads your week, draws it and keeps the clock.
// db.runs = finished runs, newest first: { id, start, end, sec, mi, k, feel, hurt, src }. db.runPlan = your days and minutes.
// db.run = the run under way: { start, k, min, steps, paused (ms so far), at (when it was paused) }, null once it is saved.
const milesOf = l => l.reduce((n, r) => n + (r.mi || 0), 0);
const miTxt = mi => String(+mi.toFixed(mi >= 100 ? 0 : mi >= 10 ? 1 : 2));
const runMin = r => Math.max(1, Math.round(r.sec / 60));
const HARD_LEGS = new Set(['quadriceps', 'hamstrings', 'glutes']);
// Five or more hard sets for the thighs and hips make it a leg day. n(x) = sets of an exercise.
const isLegs = (ex, n) => (ex || []).reduce((sum, x) => sum + (HARD_LEGS.has(find(x.id)?.m?.[0]) && unit({ sets: [], ...x }) === 'reps' ? n(x) : 0), 0) >= 5;
const legRoutine = r => isLegs(r.ex, x => x.t?.s || 3), legWorkout = w => isLegs(w.ex, x => x.sets.length);
const runBusy = () => { if (!db.run) return false; if (sheet.open) sheet.close(); go('run'); toast('Finish this run first'); return true };

// This week, Monday first: which days are leg days (done, or coming up in your split), what you ran, and what is planned.
function runWeek() {
  const now = Date.now(), start = monday(now), today = dayKey(now), { cycle, i } = queuePos(db.routines, db.workouts), { todo } = agenda();
  const rp = db.runPlan, played = soccerDays(), byDay = {}, legDays = new Set(db.workouts.filter(w => new Date(w.start) > now - 9 * 864e5 && legWorkout(w)).map(w => dayKey(w.start)));
  for (const r of db.runs) if (new Date(r.start) >= start) (byDay[dayKey(r.start)] ||= []).push(r);
  let q = i;
  const days = DAYS.map((wd, n) => {
    const d = new Date(start); d.setDate(start.getDate() + n);
    const k = dayKey(d), slots = k < today ? 0 : k === today ? todo.length : cycle.filter(s => s.wd === wd).length, coming = Array.from({ length: slots }, () => cycle[q++ % cycle.length].r);
    const ran = byDay[k] || [];
    return { key: k, wd, run: !!rp?.days.includes(wd) && k >= dayKey(rp.at), sport: !!rp?.sport?.includes(wd) || played.has(k), legs: legDays.has(k) || coming.some(legRoutine), past: k < today, today: k === today,
      ran, done: ran.reduce((s, r) => s + r.sec / 60, 0) };
  });
  const top = hrTop(), lv = rp ? runLevel(rp, fairRuns(db.runs, top), now) : { min: 0, light: false, week: 1 }, sun = new Date(start); sun.setDate(sun.getDate() - 1);
  const plan = rp ? planRuns(rp, days, lv, { longest: longestLately(rp, db.runs, now), lastLegs: legDays.has(dayKey(sun)), lastSport: !!rp.sport?.includes(0) || played.has(dayKey(sun)),
    hadLong: days.some(d => d.ran.some(r => r.k === 'long' || r.sec / 60 >= lv.min * 1.3)) }) : days.map(() => null);
  // Your last run was meant to be easy and your heart rate says it wasn't: the next one says how to fix that.
  const hot = db.runs[0], next = plan.findIndex((p, n) => p && !days[n].past && !days[n].done);
  if (next >= 0 && hot && ranHot(hot, top) && now - new Date(hot.start) < 8 * 864e5 && plan[next].k !== 'pick') {
    const pace = paceOf(hot.sec, hot.mi);
    plan[next] = { ...plan[next], hot: 1, tag: pace ? `Slower than ${pace} a mile` : 'Slower than last time', why: `Your heart rate averaged ${hot.hr} last time. That's a hard run, not an easy one.` };
  }
  return { days, plan, lv, sum: days.reduce((s, d) => s + d.done, 0), goal: days.reduce((s, d, n) => s + (d.done || d.past ? Math.max(d.done, plan[n] && !plan[n].opt ? plan[n].min : 0) : plan[n] && !plan[n].opt ? plan[n].min : 0), 0) };
}
const runsAhead = () => { const w = runWeek(); return Object.fromEntries(w.days.map((d, i) => [d, w.plan[i]]).filter(([d, p]) => p && !d.past).map(([d, p]) => [d.key, { n: RUN_KIND[p.k].n, min: p.min }])) };
const todayRun = () => { const w = runWeek(), n = w.days.findIndex(d => d.today); return { ...w.days[n], r: w.plan[n], lv: w.lv } };
// Something hurt on a run in the last two days, and you haven't said it is fine since.
const runHurt = () => { const r = db.runs[0]; return r?.hurt && Date.now() - new Date(r.end || r.start) < 2.5 * 864e5 && !(db.runOk > r.start) ? r : null };
const stepsBar = steps => `<div class="run-bar" aria-hidden="true">${steps.map(s => `<i class="${s.t}" style="flex:${Math.round(s.s)}"></i>`).join('')}</div>`;
const stepsKey = steps => ['walk', 'slow', 'run', 'fast'].filter(t => steps.some(s => s.t === t)).map(t => `<span class="${t}">${{ walk: 'Walk', slow: 'Start slow', run: 'Easy', fast: 'Quick' }[t]}</span>`).join('');

function hero() {
  if (db.run) return `<section class="hero live run">
    <p class="eyebrow"><i class="pulse"></i>${db.run.at ? 'Paused' : 'Running'}</p>
    <h2>${RUN_KIND[db.run.k].n}</h2>
    <p class="meta"><span class="num" data-runclock>${runClock(runSec())}</span>${db.run.min ? ` of ${db.run.min} min` : ''}</p>
    <button class="btn primary big" data-act="run-open">${icon('shoe')}Back to your run</button>
  </section>`;
  const lift = liftHero();
  if (db.active) return lift;
  if (!db.runPlan) return lift + (db.routines.length || db.workouts.length || db.runs.length ? `<button class="row-card run-add" data-act="run-plan"><span class="tile run">${icon('shoe')}</span>
    <span><b>Add runs to your week</b><small>Fitted around your lifting days</small></span>${icon('chev', 'ic chev')}</button>` : '');
  const t = todayRun(), { todo, done, next } = agenda();
  if (t.done) return lift + `<button class="row-card run-add done" data-act="run-info" data-id="${esc(t.ran[0].id)}"><span class="tile run on">${icon('check')}</span>
    <span><b>Ran ${t.ran.some(r => r.mi) ? `${miTxt(milesOf(t.ran))} mi` : `${Math.round(t.done)} min`} today</b><small>${[t.ran.some(r => r.mi) ? `${Math.round(t.done)} min` : '', t.ran.length === 1 && paceOf(t.ran[0].sec, t.ran[0].mi) ? `${paceOf(t.ran[0].sec, t.ran[0].mi)} a mile` : ''].filter(Boolean).join(' · ') || RUN_KIND[t.ran[0].k]?.n || 'Run'}</small></span>${icon('chev', 'ic chev')}</button>`;
  const hurt = runHurt();
  if (hurt) return lift + `<div class="note-card run-hurt">${icon('heart')}<p><b>No run today</b><br>Something hurt on your last run. Give it a couple of days, and see a doctor or physical therapist if walking hurts or it's still there in a week.</p><button class="chip-btn" data-act="run-fine">It feels fine</button></div>`;
  if (!t.r) return lift;
  const steps = runSteps(t.r.k, t.r.min, db.runPlan.lv, t.lv.week);
  // A lifting day keeps its workout on top; otherwise the run is the day's main thing.
  if (todo.length || done.length || !db.routines.length && !db.workouts.length) return lift + `<button class="row-card run-add" data-act="run-today"><span class="tile run">${icon('shoe')}</span>
    <span><b>${t.r.opt ? 'Optional: ' : ''}${RUN_KIND[t.r.k].n}, ${t.r.min} min</b><small>${esc(t.r.tag)}</small></span>${icon('chev', 'ic chev')}</button>`;
  return `<section class="hero run">
    <p class="eyebrow">${icon('shoe')}Today's run</p>
    <h2>${RUN_KIND[t.r.k].n}</h2>
    <p class="meta"><b class="num">${t.r.min} min</b> · ${t.r.hot ? esc(t.r.tag) : RUN_KIND[t.r.k].cue}</p>
    ${t.r.hot ? `<p class="learned">${icon('heart')}<span>${esc(t.r.why)}</span></p>` : ''}
    ${stepsBar(steps)}<p class="run-key">${stepsKey(steps)}</p>
    <button class="btn primary big" data-act="run-go" data-k="${t.r.k}" data-min="${t.r.min}">${icon('play')}Start run</button>
    <div class="hero-two"><button class="btn quiet" data-act="runs">See the week</button><button class="btn quiet" data-act="run-log">Log one instead</button></div>
  </section>
  ${stretchedToday() || !next ? '' : `<button class="row-card run-add" data-act="stretch"><span class="tile">${icon('moon')}</span><span><b>No lifting today</b><small>Stretch for ${stretchPlan().length * 1.5 | 0} min after your run</small></span>${icon('chev', 'ic chev')}</button>`}
  ${next ? `<button class="row-card run-add" data-act="routine" data-id="${next.r.id}"><span class="tile">${icon('library')}</span><span><b>${esc(next.r.name)} ${whenText(next.k)}</b><small>Up next · ${plural(next.r.ex.length, 'exercise')}</small></span>${icon('chev', 'ic chev')}</button>` : ''}`;
}

// The whole week in one sheet: a bar for every day, then what each run is and why.
function runsSheet() {
  const w = runWeek(), top = Math.max(1, ...w.days.map((d, i) => Math.max(d.done, w.plan[i]?.min || 0)));
  const { min, light, week } = w.lv, to = db.runPlan?.to;
  open(`<p class="eyebrow">This week</p><h2>${Math.round(w.sum)}${db.runPlan ? ` of ${Math.round(w.goal)}` : ''} minutes run</h2>
    ${db.runPlan ? `<p class="muted">${light ? `A lighter week. Easy runs are ${min} min.` : `Week ${week}. Easy runs are ${min} min${min < to ? `, building to ${to}` : ''}.`}${milesOf(w.days.flatMap(d => d.ran)) ? ` ${miTxt(milesOf(w.days.flatMap(d => d.ran)))} miles so far.` : ''}</p>` : ''}
    <div class="run-week" aria-hidden="true">${w.days.map((d, i) => { const p = w.plan[i]; return `<div class="${d.today ? 'today' : ''}"><b class="num">${d.done ? Math.round(d.done) : p && !d.past ? p.min : ''}</b>
      <span>${p ? `<i class="p${p.opt ? ' opt' : ''}${d.past ? ' past' : ''}" style="height:${p.min / top * 100}%"></i>` : ''}${d.done ? `<i class="d" style="height:${d.done / top * 100}%"></i>` : ''}</span><small>${dayName(d.wd)[0]}</small></div>` }).join('')}</div>
    <ul class="run-days">${w.days.map((d, i) => { const p = w.plan[i], r = d.ran[0];
      return p || d.done ? `<li class="${d.done ? 'done' : d.past ? 'past' : ''}${d.today ? ' today' : ''}"><small>${d.today ? 'Today' : dayName(d.wd)}</small><div><b>${d.done ? `${Math.round(d.done)} min${milesOf(d.ran) ? `, ${miTxt(milesOf(d.ran))} mi` : ''}` : `${RUN_KIND[p.k].n}, ${p.min} min`}</b>
        <p>${d.done ? (RUN_KIND[r.k]?.n || 'Run') : d.past ? 'Missed. It doesn\'t pile up on the next one.' : esc(p.why)}</p></div>${d.done ? icon('check') : ''}</li>` : '' }).join('')}</ul>
    <div class="sheet-foot two"><button class="btn secondary big" data-act="run-log">Log a run</button><button class="btn primary big" data-act="run-plan">${db.runPlan ? 'Change plan' : 'Make a plan'}</button></div>`);
}

// Setting up: days, how much you run now, and which days already have soccer.
let runDraft = null;
const LV_OPTS = [['new', 'Not lately', 'Walk breaks at first'], ['some', 'Now and then', 'A run most weeks'], ['reg', 'Often', '3 or more a week']];
function runPlanSheet() {
  const p = db.runPlan;
  runDraft = p ? { ...p, days: [...p.days], sport: [...(p.sport || [])], min: runWeek().lv.min } : { days: [...DAYS], sport: [], lv: null, min: 0, to: 0 };
  open(`<div id="runplan">${runPlanBody()}</div>`);
}
function runPlanBody() {
  const d = runDraft, pick = (act, list) => `<div class="days run-pick">${DAYS.map(x => `<button data-act="${act}" data-d="${x}" aria-pressed="${list.includes(x)}" aria-label="${longDay(x)}">${dayName(x)[0]}</button>`).join('')}</div>`;
  const step = (k, label, sub, v) => `<div class="set-row"><span></span><span><b>${label}</b><small>${sub}</small></span><div class="mini-step"><button data-act="run-min" data-k="${k}" data-d="-5" aria-label="Less">${icon('minus')}</button><b class="num">${v} min</b><button data-act="run-min" data-k="${k}" data-d="5" aria-label="More">${icon('plus')}</button></div></div>`;
  return `<h2>Your runs</h2><p class="muted">Rep fits them around your lifting. Leg days stay short, and the long one lands where you're freshest.</p>
    <h3 class="sheet-h">Which days?</h3>${pick('run-day', d.days)}
    <h3 class="sheet-h">How much do you run now?</h3>
    <div class="feelw run-lv" role="group" aria-label="How much you run now">${LV_OPTS.map(([v, l, sub]) => `<button data-act="run-lv" data-v="${v}" aria-pressed="${d.lv === v}"><b>${l}</b><small>${sub}</small></button>`).join('')}</div>
    ${d.lv ? `<section class="set-group run-steps">${step('min', 'An easy run now', 'What you could do and still talk', d.min)}${step('to', 'Build up to', 'About 10% a week, no faster', d.to)}</section>
    <h3 class="sheet-h">Soccer or another hard sport?</h3><p class="muted ci-sub">Pick the usual day, if there is one. Your run is optional then, and short the day after.</p>${pick('run-sport', d.sport)}
    ${d.days.length >= 6 && d.lv !== 'reg' ? `<p class="ci-note">${icon('info')}<span>Going from ${d.lv === 'new' ? 'little running' : 'a run now and then'} to nearly every day is a real jump, so most of these are short and slow. If your shins, knees or feet start to ache, take a day out. The plan waits for you.</span></p>` : ''}` : ''}
    <div class="sheet-foot${db.runPlan ? ' two' : ''}">${db.runPlan ? '<button class="btn secondary big" data-act="run-off">Turn off</button>' : ''}<button class="btn primary big" data-act="run-save"${d.lv && d.days.length ? '' : ' disabled'}>${db.runPlan ? 'Save' : 'Add my runs'}</button></div>`;
}
const drawRunPlan = () => { const el = document.getElementById('runplan'); if (el) el.innerHTML = runPlanBody() };

// The run itself. The clock works from the start time, so it stays right when the phone locks or Rep is closed.
const runSec = (r = db.run) => (r ? Math.max(0, ((r.at || Date.now()) - new Date(r.start) - (r.paused || 0)) / 1000) : 0);
const RRING = 2 * Math.PI * 104;
function runView() {
  const r = db.run;
  if (!r) return '';
  const sec = runSec(), at = stepAtSec(r.steps, sec), over = r.min && !at;
  return `<header class="bar"><button class="txt" data-act="run-drop">Discard</button><div class="ttl"><span>${RUN_KIND[r.k].n}</span><small>${r.min ? `${r.min} min planned` : 'No target'}</small></div>
      <button class="txt end" data-act="home">Home</button></header>
    <section class="run-live${r.at ? ' paused' : ''}">
      <div class="run-ring" role="timer" aria-label="Time run"><svg viewBox="0 0 240 240" aria-hidden="true"><circle cx="120" cy="120" r="104"/><circle id="runring" class="fg" cx="120" cy="120" r="104" stroke-dasharray="${RRING}" stroke-dashoffset="${RRING * (1 - (r.min ? Math.min(1, sec / (r.min * 60)) : 0))}"/></svg>
        <div><small id="runlbl">${r.at ? 'Paused' : over ? 'Extra time' : 'Time'}</small><b class="num" data-runclock>${runClock(sec)}</b><span id="runleft">${runLeftTxt(r, sec)}</span></div></div>
      ${r.steps.length ? `<div class="run-now" id="runnow">${runNow(r, at)}</div>${stepsBar(r.steps)}<p class="run-key">${stepsKey(r.steps)}</p>` : ''}
      <p class="run-cue">${RUN_KIND[r.k].cue}</p>
    </section>
    <div class="foot-bar two"><button class="btn secondary big" data-act="run-pause">${icon(r.at ? 'play' : 'pause')}${r.at ? 'Resume' : 'Pause'}</button><button class="btn primary big" data-act="run-end">${icon('check')}Finish run</button></div>`;
}
const runLeftTxt = (r, sec) => (!r.min ? '' : sec < r.min * 60 ? `${runClock(Math.ceil(r.min * 60 - sec))} left` : 'Planned time done');
const runNow = (r, at) => (at ? `<b>${esc(r.steps[at.i].n)}</b><span class="num">${runClock(at.left)}</span>${r.steps[at.i + 1] ? `<small>Then ${esc(r.steps[at.i + 1].n.toLowerCase())}</small>` : '<small>Last stretch</small>'}` : '<b>That\'s the plan done</b><span></span><small>Finish, or keep going if it feels good</small>');
let runAt = null; // the step last shown, so a change can beep
function runTick() {
  const r = db.run;
  if (!r) return;
  const sec = runSec(), at = stepAtSec(r.steps, sec), i = at ? at.i : r.steps.length;
  document.querySelectorAll('[data-runclock]').forEach(el => { el.textContent = runClock(sec) });
  if (!r.at && r.steps.length && runAt != null && runAt !== i) { beep(); navigator.vibrate?.([200, 100, 200]) }
  runAt = i;
  if (view !== 'run' || r.at) return;
  const now = document.getElementById('runnow'), ring = document.getElementById('runring');
  if (now) now.innerHTML = runNow(r, at);
  if (ring && r.min) ring.setAttribute('stroke-dashoffset', RRING * (1 - Math.min(1, sec / (r.min * 60))));
  document.getElementById('runleft').textContent = runLeftTxt(r, sec);
  document.getElementById('runlbl').textContent = r.min && !at ? 'Extra time' : 'Time';
}
// iOS drops the screen lock when Rep leaves the screen, so ask again on the way back.
document.addEventListener('visibilitychange', () => { if (!document.hidden && db.run && !db.run.at) { wake = null; keepAwake(true) } });

// One form for finishing a timed run, logging one from earlier and fixing one. r = what it starts from.
let runEdit = null;
const localInput = t => { const d = new Date(t); return `${dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` };
function runForm(r, mode) {
  runEdit = { mode, r: { ...r } };
  open(`<h2>${mode === 'end' ? 'Nice run' : mode === 'edit' ? 'Edit run' : 'Log a run'}</h2>
    ${mode === 'end' ? '<p class="muted">Add the distance from your watch or treadmill, or leave it empty.</p>' : ''}
    <form id="runf" autocomplete="off">
      <div class="io"><label class="field"><span>Minutes</span><input class="big-in num" name="t" inputmode="${mode === 'new' ? 'decimal' : 'text'}" required placeholder="20" value="${r.sec ? runClock(r.sec) : ''}" aria-label="Minutes, or minutes and seconds like 24:30"></label>
        <label class="field"><span>Miles</span><input class="big-in num" name="mi" inputmode="decimal" placeholder="0.0" value="${r.mi ? miTxt(r.mi) : ''}"></label></div>
      <p class="run-pace" id="runpace" aria-live="polite">${runPaceTxt(r.sec, r.mi)}</p>
      ${mode === 'end' ? '' : `<label class="field"><span>When</span><input class="when-in" type="datetime-local" name="at" value="${localInput(r.start)}" max="${localInput(Date.now())}" required></label>`}
      <p class="acct-msg" id="run-msg" role="alert" hidden></p>
      <div id="run-eff" class="eff-box">${effort('run-feel', effortOf(r), 'day', 'How did it feel?')}</div>
      <div class="offs run-off"><button type="button" data-act="run-ouch" aria-pressed="${!!r.hurt}">Something hurt</button></div>
      <div class="sheet-foot"><button class="btn primary big">Save run</button></div>
    </form>`);
}
const runPaceTxt = (sec, mi) => (paceOf(sec, mi) ? `${paceOf(sec, mi)} a mile` : '');
function saveRun(f, d) {
  const { mode, r } = runEdit, sec = secOf(d.get('t')), miles = parseFloat(String(d.get('mi') || '').replace(',', '.')), msg = document.getElementById('run-msg');
  const bad = t => { msg.textContent = t; msg.hidden = false };
  if (sec < 30 || sec > 12 * 3600) return bad('Type the time as minutes, like 24 or 24:30.');
  if (miles && (miles < 0 || miles > 100)) return bad('That distance looks off.');
  const start = mode === 'end' ? r.start : new Date(d.get('at')).toISOString();
  if (new Date(start) > Date.now()) return bad("That's in the future.");
  const run = { ...r, start, end: mode === 'end' ? r.end : new Date(+new Date(start) + sec * 1000).toISOString(), sec, id: r.id || `r${Date.now()}` };
  if (mode === 'edit' || Math.abs(sec - r.sec) > 1) run.own = 1; // you typed the time, so the watch's clock doesn't replace it
  if (miles > 0) run.mi = +miles.toFixed(3); else delete run.mi;
  const before = db.runs.filter(x => x.id !== run.id), best = Math.max(0, ...before.map(x => x.sec)), far = Math.max(0, ...before.map(x => x.mi || 0));
  db.runs = [run, ...before].sort((a, b) => (a.start < b.start ? 1 : -1));
  if (mode === 'end') { db.run = null; keepAwake(false) }
  save(); runEdit = null; sheet.close();
  if (mode === 'end') go('home'); else render();
  if (run.hurt) toast('Saved. No run for two days');
  else if (before.length && run.mi > far && far) toast(`Your farthest yet: ${miTxt(run.mi)} miles`, 'pr');
  else if (before.length && run.sec > best) toast(`Your longest yet: ${runMin(run)} min`, 'pr');
  else toast('Run saved');
}
const RUN_SRC = { watch: 'Apple Watch', hand: 'Typed in' };
function runKpis(r) {
  return `<div class="kpis small run"><div><b class="num">${r.mi ? miTxt(r.mi) : '–'}</b><small>miles</small></div><div><b class="num">${runClock(r.sec)}</b><small>time</small></div>
    <div><b class="num">${paceOf(r.sec, r.mi) || '–'}</b><small>a mile</small></div></div>`;
}
const runLog = r => `<section class="card day-w run"><div class="dw-head"><div><h3>${RUN_KIND[r.k]?.n || 'Run'}</h3><p class="muted">${[time(r.start), feltTxt(r), RUN_SRC[r.src]].filter(Boolean).join(' · ')}</p></div>
    <button class="icon-btn small" data-act="run-info" data-id="${esc(r.id)}" aria-label="Open this run">${icon('chev')}</button></div>${runKpis(r)}${beatLine(r)}</section>`;
function runInfo(id) {
  const r = db.runs.find(r => r.id === id);
  if (!r) return;
  open(`<p class="eyebrow">${day(r.start, true)}, ${time(r.start)}</p><h2>${RUN_KIND[r.k]?.n || 'Run'}</h2>${runKpis(r)}${beatLine(r)}
    ${fitBtn('Run', r, r.sec)}
    ${r.hurt ? `<p class="ci-note">${icon('heart')}<span>You said something hurt on this one.</span></p>` : ''}
    <div class="sheet-foot two"><button class="btn secondary big danger" data-act="run-del" data-id="${esc(id)}">Delete</button><button class="btn primary big" data-act="run-edit" data-id="${esc(id)}">Edit</button></div>`);
}
const runActs = {
  runs() { runsSheet() },
  'run-plan'() { runPlanSheet() },
  'run-day'(b) { const d = +b.dataset.d, l = runDraft.days; runDraft.days = l.includes(d) ? l.filter(x => x !== d) : [...l, d]; drawRunPlan() },
  'run-sport'(b) { const d = +b.dataset.d, l = runDraft.sport; runDraft.sport = l.includes(d) ? l.filter(x => x !== d) : [...l, d]; drawRunPlan() },
  'run-lv'(b) { runDraft.lv = b.dataset.v; Object.assign(runDraft, RUN_LV[runDraft.lv]); drawRunPlan() },
  'run-min'(b) {
    const d = runDraft, k = b.dataset.k, v = d[k] + +b.dataset.d;
    d[k] = Math.min(k === 'min' ? 60 : 90, Math.max(10, Math.round(v / 5) * 5));
    if (d.to < d.min) d[k === 'min' ? 'to' : 'min'] = d[k];
    drawRunPlan();
  },
  'run-save'() {
    const d = runDraft, p = db.runPlan;
    // New minutes or a new level start the build again from this week; new days alone don't.
    const same = p && d.lv === p.lv && d.min === runWeek().lv.min;
    db.runPlan = { days: d.days, sport: d.sport, lv: d.lv, to: d.to, min: same ? p.min : d.min, at: same ? p.at : new Date().toISOString() };
    save(); sheet.close(); if (view === 'home') render(); else go('home');
    toast(p ? 'Runs updated' : 'Runs added to your week');
  },
  async 'run-off'() {
    if (!await ask('Turn off planned runs?', 'The runs you logged stay in History.', 'Turn off')) return;
    db.runPlan = null; save(); render(); toast('Planned runs are off');
  },
  // Today's run on a lifting day: what it is, then start.
  'run-today'() {
    const t = todayRun(), r = t.r, steps = runSteps(r.k, r.min, db.runPlan.lv, t.lv.week);
    open(`<p class="eyebrow">Today's run</p><h2>${RUN_KIND[r.k].n}</h2><p class="muted"><b class="num">${r.min} min</b> · ${RUN_KIND[r.k].cue}</p>${stepsBar(steps)}<p class="run-key">${stepsKey(steps)}</p>
      <p class="ci-note">${icon('info')}<span>${esc(r.why)}</span></p>
      <div class="hero-two"><button class="btn quiet" data-act="runs">See the week</button><button class="btn quiet" data-act="run-log">Log one instead</button></div>
      <div class="sheet-foot"><button class="btn primary big" data-act="run-go" data-k="${r.k}" data-min="${r.min}">${icon('play')}Start run</button></div>`);
  },
  'run-go'(b) {
    if (sheet.open) sheet.close();
    if (db.active) { go('workout'); return toast('Finish this workout first') }
    if (db.run) return go('run');
    const k = b.dataset.k, min = +b.dataset.min || 0;
    try { audio ||= new AudioContext(); audio.resume() } catch {}
    db.run = { start: new Date().toISOString(), k, min, steps: runSteps(k, min, db.runPlan?.lv, db.runPlan ? runWeek().lv.week : 1), paused: 0 };
    runAt = 0; keepAwake(true); save(); go('run');
  },
  'run-open'() { go('run') },
  'run-pause'() {
    const r = db.run;
    if (r.at) { r.paused = (r.paused || 0) + Date.now() - r.at; r.at = null; keepAwake(true) } else { r.at = Date.now(); keepAwake(false) }
    try { audio ||= new AudioContext(); audio.resume() } catch {}
    save(); render();
  },
  // The clock keeps going behind the form, so closing it goes back to the run.
  'run-end'() { const r = db.run; runForm({ start: r.start, end: new Date(r.at || Date.now()).toISOString(), sec: Math.round(runSec()), k: r.k, src: 'rep' }, 'end') },
  async 'run-drop'() {
    if (runSec() > 60 && !await ask('Discard this run?', "It won't be saved.", 'Discard run')) return;
    db.run = null; keepAwake(false); save(); go('home');
  },
  'run-log'() { runForm({ start: new Date(Date.now() - 30 * 60000).toISOString(), k: 'free', src: 'hand' }, 'new') },
  'run-edit'(b) { runForm(db.runs.find(r => r.id === b.dataset.id), 'edit') },
  'run-info'(b) { runInfo(b.dataset.id) },
  async 'run-del'(b) {
    const id = b.dataset.id;
    if (!await ask('Delete this run?', "This can't be undone.", 'Delete run')) return;
    const wid = db.runs.find(r => r.id === id)?.wid;
    if (wid) (db.gone ||= {})['n:w' + wid] = Date.now(); // or the watch's copy would bring it back
    db.runs = db.runs.filter(r => r.id !== id); save(); render(); toast('Run deleted');
  },
  'run-feel'(b) {
    const r = runEdit.r, n = +b.dataset.v;
    if (effortOf(r) === n) { delete r.feel; delete r.fl } else { r.feel = wordOf(n, 'good'); r.fl = n }
    document.getElementById('run-eff').innerHTML = effort('run-feel', effortOf(r), 'day', 'How did it feel?');
  },
  'run-ouch'(b) { if (runEdit.r.hurt) delete runEdit.r.hurt; else runEdit.r.hurt = 1; b.setAttribute('aria-pressed', !!runEdit.r.hurt) },
  'run-fine'() { db.runOk = new Date().toISOString(); save(); render() },
};
document.addEventListener('input', e => {
  const f = e.target.form;
  if (f?.id === 'runf' && (e.target.name === 't' || e.target.name === 'mi')) document.getElementById('runpace').textContent = runPaceTxt(secOf(f.elements.t.value), parseFloat(f.elements.mi.value.replace(',', '.')));
});

// --- the stretch after a workout ---
// Offered once, when a workout is saved. Skipping it, or any part of it, is final: nothing asks again. It never becomes part of the
// workout's sets, time or weights; the workout only keeps w.cool, the minutes stretched.
// coolS: { w: the workout's start, prs, done: for its summary, min, at: last touched } and once started { steps, i, ph: 'ready' | 'hold',
// until: when this phase ends, left: what was left when paused, used: ms stretched so far }.
// Kept on this phone only, so iOS closing Rep halfway doesn't lose it.
let coolS = (() => { try { return JSON.parse(localStorage.getItem('rep-cool')) } catch { return null } })();
if (view === 'home' && coolOn()) view = 'cool';
function keepCool() {
  if (coolS) coolS.at = Date.now();
  try { if (coolS) localStorage.setItem('rep-cool', JSON.stringify(coolS)); else localStorage.removeItem('rep-cool') } catch {}
}
function coolFor() { return db.workouts.find(w => w.start === coolS?.w) }
// Left alone for half an hour, it's over.
function coolOn() {
  if (coolS && (!coolFor() || Date.now() - coolS.at > 30 * 6e4)) { coolS = null; keepCool() }
  return !!coolS;
}
const coolMin = () => (COOL_MINS.includes(db.coolMin) ? db.coolMin : 7);
function coolMoves() {
  const w = coolFor();
  return coolPlan({ muscles: trained(w.ex, find), min: coolMin(), sore: w.say?.sore || [], done: w.ex.map(x => x.id), turn: db.workouts.filter(o => o.cool).length });
}
const movePic = (m, attrs) => m.p.map((p, j) => pic(`${m.img}/${p}.jpg`, `${attrs}${j ? ' class="b"' : ''}`)).join('');
const coolLine = w => (w.cool ? `<p class="beat cool">${icon('check')}<span>Stretched for ${w.cool} min</span></p>` : '');

function coolView() {
  if (coolS.steps) return coolStep();
  const w = coolFor(), ks = coolMoves(), ms = trained(w.ex, find).filter(m => ks.some(k => MOVES[k].m?.includes(m))).slice(0, 3);
  return `<section class="cool-ask">
      <div class="win-badge">${icon('check')}</div>
      <p class="eyebrow">${esc(w.name || 'Workout')} saved</p>
      <h1 class="large">Stretch while you're warm</h1>
      <p class="muted">${ms.length ? `For your ${nameList(ms)}, plus hips and posture.` : 'For your whole body, plus hips and posture.'}</p>
      <div class="seg cool-len" role="group" aria-label="How long">${COOL_MINS.map(m => `<button data-act="cool-min" data-v="${m}" aria-pressed="${m === coolMin()}">${m} min</button>`).join('')}</div>
      <div class="faces">${ks.slice(0, 6).map(k => `<span class="face">${pic(`${MOVES[k].img}/${MOVES[k].p.at(-1)}.jpg`, 'alt=""')}</span>`).join('')}${ks.length > 6 ? `<span class="face more">+${ks.length - 6}</span>` : ''}</div>
    </section>
    <div class="foot-bar cool-foot"><button class="btn primary big" data-act="cool-go">${icon('play')}Start stretching</button><button class="btn quiet" data-act="cool-skip">Skip</button></div>`;
}
const coolLeft = () => Math.max(0, coolS.left ?? coolS.until - Date.now());
function coolStep() {
  const { steps, i, ph } = coolS, s = steps[i], m = MOVES[s.k], ks = [...new Set(steps.map(x => x.k))], n = ks.indexOf(s.k), all = (ph === 'ready' ? s.ready : s.sec) * 1000;
  return `<header class="bar"><button class="txt" data-act="cool-end">End</button>
      <div class="ttl"><span class="steps-txt num">${n + 1} of ${ks.length}</span></div><span></span></header>
    <div class="cool-bar" aria-hidden="true">${ks.map((_, j) => `<i${j < n ? ' class="on"' : j === n ? ' class="now"' : ''}></i>`).join('')}</div>
    <section class="cool-step ${ph}${coolS.left != null ? ' paused' : ''}">
      <div class="media${s.side === 'Other' ? ' flip' : ''}">${movePic(m, `alt="${esc(m.n)}"`)}</div>
      <h2>${esc(m.n)}</h2>
      <p class="muted">${esc(m.cue)}</p>
      <div class="hold-ring" role="timer" aria-label="Time left"><svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="70"/>
        <circle id="coolring" class="fg" cx="80" cy="80" r="70" stroke-dasharray="${HRING}" stroke-dashoffset="${HRING * (1 - coolLeft() / all)}"/></svg>
        <div class="hold-txt"><small>${coolS.left != null ? 'Paused' : ph === 'ready' ? 'Get ready' : m.p.length > 1 ? 'Go' : 'Hold'}</small><b id="coolnum" class="num">${Math.ceil(coolLeft() / 1000)}</b></div></div>
      <p class="cool-side">${s.side ? `${s.side} side` : ''}</p>
    </section>
    <div class="foot-bar two"><button class="btn secondary big" data-act="cool-next">Skip</button>
      <button class="btn ${coolS.left != null ? 'primary' : 'secondary'} big" data-act="cool-pause">${icon(coolS.left != null ? 'play' : 'pause')}${coolS.left != null ? 'Resume' : 'Pause'}</button></div>`;
}
// Time spent in the phase so far, kept when it ends or is skipped.
function coolUse() {
  const s = coolS.steps[coolS.i];
  coolS.used += Math.max(0, (coolS.ph === 'ready' ? s.ready : s.sec) * 1000 - coolLeft());
}
function coolTo(i, ph = 'ready') {
  const s = coolS.steps[i];
  if (!s) return coolDone();
  // From now, not from when the last one ran out: if the phone was away, the next move waits for you.
  Object.assign(coolS, { i, ph, until: Date.now() + (ph === 'ready' ? s.ready : s.sec) * 1000 });
  delete coolS.left;
  keepCool(); render();
}
function coolTick() {
  if (!coolS?.steps || view !== 'cool' || coolS.left != null || document.hidden) return;
  const left = coolLeft(), s = coolS.steps[coolS.i];
  if (!left) {
    coolUse(); beep(); navigator.vibrate?.(200);
    return coolS.ph === 'ready' ? coolTo(coolS.i, 'hold') : coolTo(coolS.i + 1);
  }
  const num = document.getElementById('coolnum');
  if (!num) return;
  num.textContent = Math.ceil(left / 1000);
  document.getElementById('coolring').setAttribute('stroke-dashoffset', HRING * (1 - left / ((coolS.ph === 'ready' ? s.ready : s.sec) * 1000)));
}
// Finished, ended early or skipped: on to the workout's summary, and it's never offered again.
function coolDone() {
  const { prs, done, used } = coolS, w = coolFor(), min = Math.round((used || 0) / 6e4);
  coolS = null; keepCool(); keepAwake(false);
  if (w && min) { w.cool = min; save() }
  go('home');
  if (!w) return;
  ciAt = w.start;
  summary(w, prs, done);
}
const coolActs = {
  'cool-min'(b) { db.coolMin = +b.dataset.v; save(); render() },
  'cool-go'() {
    try { audio ||= new AudioContext(); audio.resume() } catch {}
    Object.assign(coolS, { steps: coolSteps(coolMoves()), used: 0 });
    keepAwake(true); coolTo(0); scrollTo(0, 0);
  },
  'cool-pause'() {
    if (coolS.left != null) { coolS.until = Date.now() + coolS.left; delete coolS.left; try { audio ||= new AudioContext(); audio.resume() } catch {} }
    else coolS.left = coolLeft();
    keepAwake(coolS.left == null); keepCool(); render();
  },
  'cool-next'() { // past both sides of this move
    coolUse();
    const { steps, i } = coolS;
    let j = i + 1;
    while (steps[j]?.k === steps[i].k) j++;
    coolTo(j); if (coolS) keepAwake(true);
  },
  'cool-end'() { coolUse(); coolDone() },
  'cool-skip'() { coolDone() },
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && coolS?.steps && coolS.left == null) { wake = null; keepAwake(true) } });

// --- Apple Watch ---
// A shortcut on the phone sends what the watch recorded to the sync server (server/watch.mjs, WATCH.md); this part fetches it,
// lets watch.js match it to your runs and lifts, and holds the setup steps. watchS is this device's last answer from the server.
let watchS = (() => { try { return JSON.parse(localStorage.getItem('rep-watch')) } catch { return null } })() || { key: false, seen: null, items: [] };
const beatLine = w => { const t = [w.hr ? `${w.hr} bpm average` : '', w.max ? `${w.max} peak` : '', w.kcal ? `${w.kcal} cal` : ''].filter(Boolean); return t.length ? `<p class="beat">${icon(w.hr ? 'heart' : 'flame')}<span>${t.join(' · ')}</span></p>` : '' };
const soccerDays = () => new Set(soccerLog().map(w => dayKey(w.start)));
// The run that was planned for the day a watch run started, so it ticks off that one.
function plannedKind(start) {
  if (!db.runPlan) return null;
  const w = runWeek(), n = w.days.findIndex(d => d.key === dayKey(start));
  return n >= 0 && w.plan[n] && !w.days[n].done ? w.plan[n].k : null;
}
async function pullWatch() {
  if (!acct.token) return;
  const r = await syncCall('GET', '/watch');
  if (r.status !== 200 || !Array.isArray(r.body.items)) return; // offline, or a server from before the watch
  watchS = { key: !!r.body.key, seen: r.body.seen, items: r.body.items };
  try { localStorage.setItem('rep-watch', JSON.stringify(watchS)) } catch {}
  drawWatch();
  // You stopped the run on your watch while Rep's own clock was still going.
  const r0 = db.run, it = r0 && watchS.items.find(i => i.t === 'run' && sameTime(i, { start: r0.start, end: new Date().toISOString() }));
  if (it && !(sheet.open && runEdit)) {
    db.runs.unshift({ id: `r${Date.now()}`, start: r0.start, end: it.end, sec: it.sec, k: r0.k, src: 'rep' });
    db.run = null; keepAwake(false);
  }
  const had = new Set(db.watch.map(w => w.id)), got = takeWatch(db, watchS.items, plannedKind), fresh = db.watch.filter(w => !had.has(w.id));
  const top = hrTop(), higher = top > (db.hrTop || 0);
  if (higher) db.hrTop = top; // the server forgets old workouts, this number shouldn't
  if (!it && !got.runs && !got.lifts && !got.more && !higher) return;
  save();
  if (!sheet.open && (view === 'home' || view === 'history' || view === 'run' && !db.run)) render();
  if (it || got.runs && !fresh.length) toast(it ? 'Your watch finished this run' : 'Run added from your watch');
  else if (fresh.length) toast(fresh.length === 1 && !got.runs ? `${fresh[0].name} added from your watch` : `${fresh.length + got.runs} workouts added from your watch`);
}
// --- workouts only the watch knows ---
// db.watch, filled by takeWatch. History shows all of them. Lifting also counts on Home, in goals and in the month's days; a night of
// bowling doesn't. None of them have sets, so weights, muscles and your place in the split only change once you add some.
const watchLifts = () => db.watch.filter(w => w.t === 'lift' && w.sec >= 600); // a minute or two is a test or a slip, not a training day
const otherDays = () => [...db.runs, ...watchLifts()]; // days you trained beyond db.workouts
function watchCard(w) {
  return `<section class="card day-w watch"><div class="dw-head"><div><h3>${esc(w.name)}</h3><p class="muted">${icon('watch')}${time(w.start)} · Apple Watch</p></div>
      <button class="icon-btn small" data-act="watch-del" data-id="${esc(w.id)}" aria-label="Delete this workout">${icon('trash')}</button></div>
    <div class="kpis small"><div><b class="num">${durShort(0, w.sec * 1000)}</b><small>time</small></div>
      <div><b class="num">${w.hr || '–'}</b><small>avg bpm</small></div><div><b class="num">${w.kcal ? fmtNum(w.kcal) : '–'}</b><small>calories</small></div></div>
    ${w.t === 'lift' ? `<button class="btn secondary" data-act="sets-add" data-id="${esc(w.id)}">${icon('plus')}Add sets</button>` : ''}</section>`;
}

// Adding sets afterward: pick the routine it was (or exercises one by one), fix the numbers, save. setsD is a draft, see putSets in watch.js.
// touched: there is something to lose, so Cancel asks first.
function keepSets(touched) {
  if (setsD && touched) setsD.touched = true;
  try { if (setsD) localStorage.setItem('rep-sets', JSON.stringify(setsD)); else localStorage.removeItem('rep-sets') } catch {}
}
// An exercise with the sets you did the time before that workout, ready to correct.
function setsAdd(x) {
  const at = setsD.at, past = db.workouts.filter(w => w.start < at).flatMap(w => w.ex.filter(y => y.id === x.id && y.sets.length))[0] || lastTime(x.id);
  if (past?.sets.length) setsD.filled = true;
  setsD.ex.push({ id: x.id, n: x.n, ...(x.t ? { t: x.t } : {}), sets: rowsFor(past, x.t) });
}
const setsTotal = () => setCount({ ex: setsIn(setsD.ex) });
const setsSave = n => (n ? `Save ${plural(n, 'set')}` : 'Save');
function setsView() {
  const d = setsD, n = setsTotal(), wd = new Date(d.at).getDay();
  const pick = !d.ex.length && !d.edit, rs = [...db.routines].filter(r => r.ex.length).sort((a, b) => b.days.includes(wd) - a.days.includes(wd));
  return `<header class="bar"><button class="txt" data-act="sets-cancel">Cancel</button>
      <div class="ttl"><span>${d.edit ? 'Edit sets' : 'Add sets'}</span><small>${day(d.at)}, ${time(d.at)}</small></div><span></span></header>
    ${pick ? `<div class="sets-ask"><h2>What did you do?</h2><p class="muted">${rs.length ? 'Rep fills in your last numbers.' : 'Pick your exercises, then fill in the sets.'}</p></div>
      ${rs.length ? `<ul class="list">${rs.map(r => `<li><button class="row-card" data-act="sets-from" data-id="${esc(r.id)}"><span class="tile day">${r.days.length ? dayName(r.days.includes(wd) ? wd : DAYS.find(x => r.days.includes(x))) : esc(r.name.trim()[0] || 'R')}</span>
        <span><b>${esc(r.name)}</b><small>${esc(r.ex.map(x => x.n).join(', '))}</small></span>${icon('chev', 'ic chev')}</button></li>`).join('')}</ul>` : ''}
      <button class="dash-btn" data-act="pick">${icon('plus')}Pick exercises</button>`
    : `${d.rid || d.filled ? `<div class="note-card sets-note">${icon('sparkle')}<p>${d.rid ? `<b>${esc(d.name)}.</b> ` : ''}${d.filled ? 'These are your last numbers. Change what was different.' : 'Empty sets are left out.'}</p>${d.rid ? '<button class="chip-btn" data-act="sets-other">Change</button>' : ''}</div>` : ''}
      ${d.ex.map((x, i) => { const u = unit(x); return `<section class="card sx"><div class="sx-head"><button class="thumb" data-act="info" data-id="${esc(x.id)}" aria-label="About ${esc(x.n)}">${thumb(find(x.id))}</button><b>${esc(x.n)}</b>
          <button class="icon-btn small" data-act="sets-rm-ex" data-i="${i}" aria-label="Remove ${esc(x.n)}">${icon('trash')}</button></div>
        ${x.sets.length ? `<div class="sx-row head" aria-hidden="true"><span>Set</span><span>lbs</span><span></span><span>${u}</span><span></span></div>` : ''}
        ${x.sets.map((s, j) => `<div class="sx-row"><span class="sn">${j + 1}</span><input class="num" inputmode="decimal" data-i="${i}" data-j="${j}" data-k="w" value="${esc(s.w)}" placeholder="BW" aria-label="Set ${j + 1}, weight in lbs, empty for bodyweight"><i>×</i>
          <input class="num" inputmode="numeric" data-i="${i}" data-j="${j}" data-k="r" value="${esc(s.r)}" placeholder="${u === 'reps' ? parseInt(x.t?.r) || '0' : timedNum(x.t?.r) || '0'}" aria-label="Set ${j + 1}, ${u}"><button data-act="sets-rm" data-i="${i}" data-j="${j}" aria-label="Remove set ${j + 1}">${icon('close')}</button></div>`).join('')}
        <button class="sx-add" data-act="sets-more" data-i="${i}">${icon('plus')}Add set</button></section>` }).join('')}
      <button class="dash-btn" data-act="pick">${icon('plus')}Add exercises</button>
      <div class="foot-bar"><button class="btn primary big" id="sets-save" data-act="sets-save"${n ? '' : ' disabled'}>${icon('check')}<span>${setsSave(n)}</span></button></div>`}`;
}
document.addEventListener('input', e => {
  const { i, j, k } = e.target.dataset;
  if (view !== 'sets' || !k) return;
  setsD.ex[i].sets[j][k] = e.target.value; keepSets(true);
  const n = setsTotal(), b = document.getElementById('sets-save');
  b.disabled = !n; b.querySelector('span').textContent = setsSave(n);
});
// Tapping a number selects it, so typing replaces it.
document.addEventListener('focusin', e => { if (view === 'sets' && e.target.matches('.sx-row input')) e.target.select() });
const openSets = d => { setsD = d; keepSets(); go('sets') };
const watchOnlyActs = {
  async 'watch-del'(b) {
    if (!await ask('Delete this workout?', 'It leaves Rep on all your devices. Apple Fitness keeps its copy.', 'Delete workout')) return;
    db.watch = db.watch.filter(w => w.id !== b.dataset.id); save(); render(); toast('Workout deleted');
  },
  'sets-add'(b) { const w = db.watch.find(w => w.id === b.dataset.id); if (w) openSets({ id: w.id, at: w.start, name: '', ex: [] }) },
  'sets-edit'(b) {
    const w = db.workouts.find(w => w.start === b.dataset.id);
    if (w) openSets({ id: w.start, edit: true, at: w.start, name: w.name, ex: w.ex.map(x => ({ ...x, sets: x.sets.map(s => ({ ...s, w: s.w > 0 ? String(s.w) : '', r: String(s.r) })) })) });
  },
  'sets-from'(b) {
    const r = db.routines.find(r => r.id === b.dataset.id);
    Object.assign(setsD, { rid: r.id, name: r.name });
    r.ex.forEach(setsAdd); keepSets(true); render(); scrollTo(0, 0);
  },
  async 'sets-other'() {
    if (!await ask('Start over?', 'The numbers on this screen are cleared.', 'Start over')) return;
    openSets({ id: setsD.id, at: setsD.at, name: '', ex: [] });
  },
  'sets-more'(b) { const l = setsD.ex[b.dataset.i].sets; l.push({ w: l.at(-1)?.w || '', r: l.at(-1)?.r || '' }); keepSets(true); render() },
  'sets-rm'(b) { setsD.ex[b.dataset.i].sets.splice(b.dataset.j, 1); keepSets(true); render() },
  'sets-rm-ex'(b) {
    setsD.ex.splice(b.dataset.i, 1);
    if (!setsD.ex.length && !setsD.edit) { setsD.name = ''; delete setsD.rid; delete setsD.filled }
    keepSets(true); render();
  },
  async 'sets-cancel'() {
    if (setsD.touched && setsD.ex.length && !await ask(setsD.edit ? 'Discard your changes?' : 'Discard these sets?', setsD.edit ? 'The workout stays as it was.' : 'The workout from your watch stays in History.', 'Discard')) return;
    selDay = dayKey(setsD.at); setsD = null; keepSets(); go('history');
  },
  'sets-save'() {
    const n = setsTotal(), edit = setsD.edit, w = putSets(db, setsD);
    selDay = dayKey(setsD.at); setsD = null; keepSets();
    storyMemo = stuckMemo = null; // both count sets
    if (w) save();
    go('history'); toast(w ? (edit ? 'Sets updated' : `${plural(n, 'set')} added`) : 'This workout was changed on another device');
  },
};

const syncAll = () => syncNow().then(pullWatch, () => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncAll() });

const RUN_LINE = 'type=|start=|end=|time=|miles=|kcal=|hr=|max=';
const cut = (name, text) => `shortcuts://run-shortcut?name=${encodeURIComponent(name)}${text ? `&input=text&text=${encodeURIComponent(text)}` : ''}`;
const isoLocal = t => { const d = new Date(t), o = -d.getTimezoneOffset(), z = n => String(Math.trunc(Math.abs(n))).padStart(2, '0'); return `${dayKey(d)}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}${o < 0 ? '-' : '+'}${z(o / 60)}:${z(o % 60)}` };
// For a workout done without the watch: a shortcut of yours writes it into Apple Health, where Fitness reads it.
const fitOn = () => localStorage.getItem('rep-fit') === '1';
const fitBtn = (kind, w, sec) => (fitOn() && !w.wid && w.src !== 'watch' && Date.now() - new Date(w.start) < 7 * 864e5
  ? `<a class="btn quiet fit-btn" href="${esc(cut('Rep Fitness', [kind, isoLocal(w.start), Math.max(1, Math.round(sec / 60)), w.mi ? miTxt(w.mi) : 0].join('|')))}">${icon('heart')}No watch on? Save it to Fitness</a>` : '');

let watchTab = 'in';
const copyChip = (what, label = 'Copy') => `<button class="chip-btn copy" data-act="copy" data-what="${what}">${label}</button>`;
const copyText = { line: () => RUN_LINE, url: () => syncUrl() + '/watch', today: () => syncUrl() + '/watch/today', key: () => acct.watchKey || '' };
const WATCH_TABS = [['in', 'Watch to Rep'], ['start', 'Start on watch'], ['fit', 'No watch on']];
function watchBody() {
  if (!acct.token) return `<h2>Apple Watch</h2><p class="muted">Your runs and lifting, with heart rate and distance, straight from your watch. Rep needs your account for it, because your iPhone sends them there.</p>
    <div class="sheet-foot"><button class="btn primary big" data-act="acct">Sign in</button></div>`;
  const s = watchS, li = (b, t) => `<li><div><b>${b}</b><p>${t}</p></div></li>`;
  const key = acct.watchKey ? copyChip('key', 'Copy key') : `<button class="chip-btn copy" data-act="watch-key">${s.key ? 'Make a new key' : 'Make my key'}</button>`;
  const post = (what, more) => `Paste this address ${copyChip(what, 'Copy address')} Tap the arrow, set Method to POST and Request Body to JSON. Add a Text field called <code>key</code> with ${key}${more}`;
  return `<h2>Apple Watch</h2>
    <p class="muted">Rep is a web app, so it can't read Apple Health itself. Shortcuts on your iPhone carry the workouts instead. You set each one up once.</p>
    <div class="watch-state${s.seen ? ' on' : ''}">${icon(s.seen ? 'check' : 'heart')}<span><b>${s.seen ? `Last heard from your watch ${ago(s.seen)}` : s.key ? 'Waiting for the first workout' : 'Not set up yet'}</b>${s.items.length ? `<small>${plural(s.items.length, 'workout')} in the last 30 days</small>` : ''}</span></div>
    ${s.key ? `<a class="btn secondary" href="${cut('Rep Watch')}">Get my latest workouts now</a>` : ''}
    <nav class="seg three" aria-label="Which shortcut">${WATCH_TABS.map(([v, l]) => `<button data-act="watch-tab" data-v="${v}" aria-pressed="${watchTab === v}">${l}</button>`).join('')}</nav>
    ${watchTab === 'in' ? `<p class="muted ci-sub">Finish a workout on your watch, and it lands in History with its time, heart rate and calories. A run also ticks off the one you had planned, and you can add sets to a lift.</p>
      <ol class="watch-steps">
      ${li('Get the free app Actions', 'By Sindre Sorhus, on the App Store. Apple\'s Shortcuts can\'t read workouts on its own, and this adds that. It needs iOS 26.')}
      ${li('New shortcut, called Rep Watch', 'Add <b>Find Workout</b> from Actions. Sort by Start Date, latest first, and limit it to 5.')}
      ${li('Add Repeat with Each, and a Text inside it', `Paste this line ${copyChip('line', 'Copy line')} After each = put that detail of the Repeat Item: workout type, start date, end date, duration, distance, active calories, average and maximum heart rate. Leave out any that aren't offered. Tap both dates and set the format to ISO 8601, with time.`)}
      ${li('After the repeat, add Combine Text', 'Combine the Repeat Results with new lines.')}
      ${li('Add Get Contents of URL', post('url', ', and one called <code>workouts</code> with the Combined Text.'))}
      ${li('Add Show Notification', 'Show the Contents of URL. Run the shortcut once and allow what it asks for.')}
      ${li('Make it run by itself', 'In Automation, add Apple Watch Workout, Ends, any workout, Run Immediately, and pick Rep Watch.')}</ol>
      <p class="fine">No heart rate on offer in step 3? Inside the repeat, before the Text, add Find Health Samples for Heart Rate with a start date between the item's two dates, then Calculate Statistics, Average. Put that after hr=.</p>
      <p class="fine">If your iPhone is locked when a workout ends, Health can be closed to the shortcut. It sends your last five every time, so the next one catches up, or tap the button above.</p>`
    : watchTab === 'start' ? `<p class="muted ci-sub">One tap on your watch starts Apple's Outdoor Run with today's minutes from your plan. Set up Watch to Rep too, and the finished run comes back by itself.</p>
      <ol class="watch-steps">
      ${li('New shortcut, called Rep Run', 'In its details, turn on Show on Apple Watch.')}
      ${li('Add Get Contents of URL', post('today', '.'))}
      ${li('Add Get Dictionary Value', 'Get the value for <code>minutes</code> in the Contents of URL.')}
      ${li('Add Start Workout', 'Choose Outdoor Run, tap the goal, pick time and use the Dictionary Value as minutes.')}
      ${li('Put it on your watch face', 'Add the Shortcuts complication, or say "Hey Siri, Rep Run".')}</ol>
      <p class="fine">It starts on the watch, not from this phone: Apple's Start Workout runs on Apple Watch.</p>`
    : `<p class="muted ci-sub">Left the watch at home? This writes a workout from Rep into Apple Health, so it shows in Fitness. It has the time and distance, but no heart rate.</p>
      <ol class="watch-steps">
      ${li('New shortcut, called Rep Fitness', 'Set it to receive Text. Add <b>Split Text</b> and split the Shortcut Input by Custom, <code>|</code>')}
      ${li('Add Get Item from List four times', 'Items 1, 2, 3 and 4 of the Split Text: kind, start, minutes and miles.')}
      ${li('Add If: item 1 is Run', 'Inside, add <b>Log Workout</b>: Outdoor Run, date item 2, duration item 3 minutes, distance item 4 miles.')}
      ${li('Under Otherwise, add Log Workout', 'Traditional Strength Training, date item 2, duration item 3 minutes.')}</ol>
      <button class="btn ${fitOn() ? 'secondary' : 'primary'}" data-act="fit-toggle">${fitOn() ? 'Hide the Save to Fitness button' : 'I made it, show me the button'}</button>`}
    ${s.key ? `<div class="hero-two">${acct.watchKey ? '<button class="btn quiet" data-act="watch-key">New key</button>' : '<span></span>'}<button class="btn quiet danger" data-act="watch-off">Turn off</button></div>` : ''}
    <p class="fine">Workouts go from your iPhone to your own Rep server and nowhere else. The key can add workouts and read today's run. It can't open your account.</p>
    <div class="sheet-foot"><button class="btn primary big" data-act="close">Done</button></div>`;
}
function drawWatch() { const el = document.getElementById('watch'); if (el) { const y = sheet.scrollTop; el.innerHTML = watchBody(); sheet.scrollTop = y } }
const watchActs = {
  watch() { open(`<div id="watch">${watchBody()}</div>`); pullWatch() },
  'watch-tab'(b) { watchTab = b.dataset.v; drawWatch() },
  async 'watch-key'(b) {
    if (acct.watchKey || watchS.key) { if (!await ask('Make a new key?', 'The old one stops working, so put the new one in each shortcut.', 'Make a new key', false)) return }
    b.disabled = true;
    const r = await syncCall('POST', '/watch/key');
    if (r.status !== 201) { b.disabled = false; return toast(r.status === 404 ? "Your Rep server doesn't do this yet" : r.body.message || 'That did not work. Try again') }
    acct.watchKey = r.body.key; saveAcct(); watchS.key = true;
    if (!document.getElementById('watch')) act.watch(); else drawWatch();
    toast('Key ready to copy');
  },
  async 'watch-off'() {
    if (!await ask('Turn off the watch key?', 'Your shortcuts stop reaching Rep. What already arrived stays.', 'Turn off')) return;
    const r = await syncCall('DELETE', '/watch/key');
    if (r.status !== 200) return toast(r.body.message || 'That did not work. Try again');
    delete acct.watchKey; saveAcct(); watchS.key = false; toast('Watch key is off');
  },
  copy(b) { navigator.clipboard?.writeText(copyText[b.dataset.what]()).then(() => toast('Copied'), () => toast("Couldn't copy")) },
  'fit-toggle'() { localStorage.setItem('rep-fit', fitOn() ? '0' : '1'); drawWatch() },
};

// --- why is it stuck ---
// stuck.js finds the lift, weighs the clues and writes the fix; this part draws the case and runs the fix inside your workouts.
// db.fix = the fix under way, db.fixes = finished ones, db.told = your answers about sleep and food (they count for a month).
const nice = n => n.replace(/ - .*$/, '');
let stuckMemo = null, stuckS = null;
const isFix = id => db.fix?.id === id;
const fixNow = () => fixDay(db.fix, liftLog(db.workouts, db.fix.id));
function stuckNow() {
  const key = `${db.workouts.length}|${db.workouts[0]?.start}|${dayKey(new Date())}|${EX.length}`;
  if (stuckMemo?.key !== key) stuckMemo = { key, list: EX.length ? stuckLifts(db.workouts, find) : [] };
  return stuckMemo.list;
}
const wks = d => plural(Math.max(2, Math.round(d / 7)), 'week');
// While a fix runs, its lift gets this week's numbers instead of the usual suggestion.
function fixTip(x) {
  if (!isFix(x.id)) return null;
  const { i, light } = fixNow(), s = db.fix.steps[i];
  if (!s) return null;
  if (light) return { w: s.lw, r: String(s.r), dir: 'same', why: `The lighter day of your fix. It should feel easy, so stop at ${s.r} reps.` };
  const end = i === db.fix.steps.length - 1;
  return { w: s.w, r: String(s.r), dir: end ? 'up' : 'same', why: end && db.fix.clue !== 'ready' ? `Week 4 of your fix. Go for ${db.fix.goal.r} on the first set${db.fix.goal.r > db.fix.rec.r ? `. Your best is ${db.fix.rec.r}` : ', your best'}.` : `Week ${i + 1} of 4 in your fix. Leave a rep or two in the tank.` };
}
// At the start of a workout: this week's sets, its place, the helper lift, or a lighter day that wasn't in the routine.
function fixIn(a) {
  if (!db.fix || !EX.length || isStretchDay(a)) return;
  const f = db.fix, { i, light, last } = fixNow(), s = f.steps[i], at = a.ex.findIndex(x => x.id === f.id);
  if (!s) return;
  const t = { s: light ? Math.max(2, s.s - 1) : s.s, r: String(s.r) }, ok = id => find(id) && canDo(id, gearFor(defaultLoc()));
  const end = () => { const k = a.ex.findIndex(x => unit(x) !== 'reps'); return k < 0 ? a.ex.length : k }; // before stretches and cardio
  if (at < 0) {
    if (f.twice && light && Date.now() - last > 2 * 864e5 && ok(f.id)) a.ex.splice(end(), 0, { id: f.id, n: f.n, t, sets: [] });
    return;
  }
  a.ex[at].t = t;
  if (f.first && at) a.ex.unshift(...a.ex.splice(at, 1));
  if (f.add && !light && !a.ex.some(x => x.id === f.add.id) && ok(f.add.id)) a.ex.splice(end(), 0, { id: f.add.id, n: find(f.add.id).n, t: { s: f.add.s, r: '10–12' }, sets: [], why: `Back for your ${nice(f.n)} fix.` });
}
// At the end: was that this week's step, or a lighter day? Sore and tired days count as neither.
function fixMark(a) {
  const x = db.fix && a.ex.find(x => x.id === db.fix.id && x.sets.length);
  if (!x || x.ease || x.cap || !x.sets.some(s => s.w)) return;
  const { i } = fixNow(), s = db.fix.steps[i], top = Math.max(...x.sets.map(s => s.w || 0));
  if (s && top >= Math.min(s.w, (s.w + s.lw) / 2 + 0.01)) x.fx = i; else x.light = 1;
}
// After the last step, or as soon as the old best falls: did it work?
function fixEnd() {
  if (!db.fix) return null;
  const f = db.fix, log = liftLog(db.workouts, f.id), v = verdict(f, log), { i } = fixDay(f, log);
  if (!v || (i < f.steps.length && (!v.ok || f.clue === 'food' || f.clue === 'ready'))) return null;
  const done = { id: f.id, n: f.n, clue: f.clue, at: f.at, end: new Date().toISOString(), rec: f.rec, ...v };
  db.fixes = [done, ...(db.fixes || [])].slice(0, 20); db.fix = null; save();
  return done;
}
const fixDone = d => `<section class="case-win${d.ok ? '' : ' no'}">${icon(d.ok ? 'trophy' : 'search')}<div><b>${d.ok ? `${esc(nice(d.n))} is moving again` : `${esc(nice(d.n))} is still stuck`}</b>
  <p>${d.ok ? (d.w > d.rec.w || d.r > d.rec.r ? `${d.w} × ${d.r}, up from ${d.rec.w} × ${d.rec.r}.` : d.clue === 'food' ? `You held ${d.w} × ${d.r}. That's the win while you eat less.` : `Your best session yet at ${d.w} lbs.`)
    : `${d.w} × ${d.r} against your best of ${d.rec.w} × ${d.rec.r}. So that wasn't the reason, and Rep crosses it off.`}</p></div></section>`;

function stuckCard() {
  if (!EX.length || db.active) return '';
  const row = (ic, t, s, id) => `<button class="row-card ci-prompt" data-act="stuck" data-id="${esc(id)}"><span class="tile on">${icon(ic)}</span><span><b>${esc(t)}</b><small>${esc(s)}</small></span>${icon('chev', 'ic chev')}</button>`;
  if (db.fix) {
    const { i, light } = fixNow(), s = db.fix.steps[i];
    return s ? row('search', `${nice(db.fix.n)} fix, week ${i + 1} of 4`, light && db.fix.twice ? `Next: a lighter day at ${s.lw} lbs × ${s.r}` : `Next: ${s.w} lbs × ${s.r}`, db.fix.id) : '';
  }
  const s = stuckNow().find(s => !(Date.now() - new Date(db.hush?.[s.id] || 0) < 21 * 864e5));
  return s ? row('search', `${nice(s.n)} is stuck`, `No progress in ${wks(s.days)}. See why`, s.id) : '';
}

const toldNow = () => (db.told && Date.now() - new Date(db.told.at) < 30 * 864e5 ? { sleep: db.told.sleep, food: db.told.food } : {});
const caseOf = (s, told) => solve(s, db.workouts, find, told, { sore: db.sore, past: (db.fixes || []).filter(f => f.id === s.id) });
function stuckSheet(id) {
  const s = stuckNow().find(s => s.id === id);
  stuckS = { id, s, told: toldNow(), pick: null, story: '', n: 0, msg: '', said: '' };
  open(aiShell(nice(s?.n || find(id)?.n || 'Your lift'), 'stuck', stuckBody(), 'stuckf', "Anything Rep can't see?"), 'ai');
  dockUp();
  if (s && !isFix(id)) askStuck('');
}
const drawStuck = () => { const el = document.getElementById('stuck'); if (el && stuckS) { el.innerHTML = stuckBody(); dockUp() } };
const stepsRow = (f, now = -1) => `<ol class="case-steps">${f.steps.map((s, i) => `<li class="${i < now ? 'done' : i === now ? 'now' : ''}"><small>Week ${i + 1}</small><b class="num">${s.w}</b><span>${s.s} × ${s.r}</span></li>`).join('')}</ol>`;
const notesOf = f => f.notes.map(n => (n === 'add' ? `${find(f.add.id)?.n || 'A helper lift'} is back, ${f.add.s} sets on the same day.` : n).replace(/ × /g, '\u00a0×\u00a0'));
// Best weight of every session, with the stuck stretch marked.
function caseChart(s) {
  const l = s.log.filter(x => !x.soft && x.w).slice(-16), t0 = l[0].t, t1 = Math.max(l.at(-1).t, t0 + 1), vs = l.map(x => x.w), lo = Math.min(...vs), hi = Math.max(...vs);
  const X = t => 8 + (t - t0) / (t1 - t0) * 304, Y = w => (hi === lo ? 40 : 86 - (w - lo) / (hi - lo) * 62), x0 = X(Math.max(s.rec.t, t0));
  return `<svg viewBox="0 0 320 112" class="case-chart" role="img" aria-label="Top weight each session. It reached ${s.rec.w} lbs on ${day(s.rec.t)} and hasn't moved since.">
    <rect x="${x0}" y="6" width="${312 - x0}" height="88" rx="10"/><polyline points="${l.map(x => `${X(x.t)},${Y(x.w)}`).join(' ')}"/>
    ${l.map(x => `<circle cx="${X(x.t)}" cy="${Y(x.w)}" r="${x.t === s.rec.t ? 6 : 3.5}"${x.t > s.rec.t ? ' class="st"' : ''}/>`).join('')}
    <text x="8" y="109">${day(t0)}</text><text x="312" y="109" text-anchor="end">${day(t1)}</text></svg>`;
}
function stuckBody() {
  const { id, s, told, story, msg, stop } = stuckS;
  if (isFix(id)) {
    const f = db.fix, { i, light } = fixNow(), st = f.steps[i] || f.steps.at(-1);
    return `<i class="no-ask" hidden></i><p class="eyebrow">Four-week fix</p><p class="muted">${light && f.twice ? `Next: a lighter day at ${st.lw} lbs × ${st.r}.` : `Next: ${st.w} lbs × ${st.r}.`} Rep has it ready in your workout.</p>
      ${stepsRow(f, i)}<ul class="case-notes">${notesOf(f).map(n => `<li>${icon('check')}${esc(n)}</li>`).join('')}</ul>
      <p class="fine">Your best is ${f.rec.w} × ${f.rec.r}. A week moves on when you do its session, so a missed one just waits.</p>
      <div class="sheet-foot two"><button class="btn secondary big" data-act="fix-stop">Stop the fix</button><button class="btn primary big" data-act="close">Done</button></div>`;
  }
  if (!s) return `<i class="no-ask" hidden></i><p class="muted">Not stuck. It has moved lately, or there isn't enough to go on yet.</p><div class="sheet-foot"><button class="btn primary big" data-act="close">Done</button></div>`;
  if (stop) return `<section class="say-stop" role="alert"><h3>${stop === 'chest' ? 'Stop training for now' : 'Get that looked at first'}</h3><p>${stop === 'chest' ? "Chest pain or trouble breathing isn't something to train through. If you have it now and it doesn't pass right away, call 911 or your local emergency number."
    : "Rep won't build a plan around that. Have a doctor or physical therapist check it before you load it again."}</p>
    <div class="sheet-foot two"><button class="btn secondary big" data-act="stuck-back">Not what I meant</button><button class="btn primary big" data-act="close">OK</button></div></section>`;
  const { hits, clear } = caseOf(s, told), lead = hits.find(h => h.k === stuckS.pick) || hits.find(h => h.k === stuckS.lead) || hits[0], rest = hits.filter(h => h !== lead);
  const f = fixFor(s, hits, find(id), lead.k), hurt = lead.k === 'sore' || !f, seg = (k, q, o) => `<div class="case-q"><span>${q}</span><div class="seg2" role="group" aria-label="${q}">${o.map(([v, l]) => `<button data-act="stuck-told" data-k="${k}" data-v="${v}" aria-pressed="${told[k] === v}">${l}</button>`).join('')}</div></div>`;
  return `<p class="stuck-for"><b class="num">${s.rec.w}<small>lbs</small></b><span>for ${wks(s.days)}</span></p>${caseChart(s)}
    ${stuckS.said ? `<p class="me">${esc(stuckS.said)}</p>` : ''}${aiMsg(msg, stuckS.busy)}
    <section class="case-lead"><small>${lead.k === 'same' && hits.length === 1 ? 'What Rep sees' : 'Most likely'}</small><h3>${esc(lead.t)}</h3>
      ${lead.u && lead.a != null ? `<div class="case-ab"><span><b class="num">${esc(lead.a)}</b></span>${icon('chev')}<span class="to"><b class="num">${esc(lead.b)}</b></span><small>${esc(lead.u)}</small></div>` : ''}
      <p>${esc(lead.d)}</p>${lead.tried ? '<p>You already tried a fix for this one.</p>' : ''}
      ${story && !stuckS.pick ? `<p class="case-story">${icon('sparkle')}<span>${esc(story)}</span></p>` : ''}</section>
    ${hurt ? '' : `<h3 class="sheet-h">Your four-week fix</h3>${stepsRow(f)}<ul class="case-notes">${notesOf(f).map(n => `<li>${icon('check')}${esc(n)}</li>`).join('')}</ul>`}
    ${rest.length ? `<details class="say-taps"><summary>${plural(rest.length, 'other clue')}</summary><div class="case-list">${rest.map(h => `<button data-act="stuck-pick" data-k="${h.k}"${hurt ? ' disabled' : ''}><b>${esc(h.t)}</b><span>${esc(h.d)}</span></button>`).join('')}</div></details>` : ''}
    <div class="case-qs">${seg('sleep', 'Sleeping enough?', [['fine', 'Yes'], ['short', 'Not lately']])}${seg('food', 'Eating enough?', [['enough', 'Yes'], ['less', 'Eating less']])}</div>
    ${clear.length ? `<details class="say-taps"><summary>Ruled out: ${clear.length}</summary><ul class="case-clear">${clear.map(c => `<li>${icon('check')}<span><b>${esc(c.t)}</b> ${esc(c.d)}</span></li>`).join('')}</ul></details>` : ''}
    ${hurt ? `<h3 class="sheet-h">Let it settle first</h3><p>No fix while it hurts. Swap this lift for one that feels fine, and tell Rep it's sore at the start of a workout. If it lasts more than a week or two, see a doctor or physical therapist.</p>
      <div class="sheet-foot"><button class="btn primary big" data-act="stuck-hush">Got it</button></div>`
    : `
      ${canAsk() ? '<p class="fine">You are signed in, so Claude reads the clues above and what you type, and nothing else. Rep picks the weights.</p>' : ''}
      ${db.fix ? `<p class="fine">This replaces your ${esc(nice(db.fix.n))} fix.</p>` : ''}
      <div class="sheet-foot two"><button class="btn secondary big" data-act="stuck-hush">Not now</button><button class="btn primary big" data-act="fix-start">Start the fix</button></div>`}`;
}
// What you type, read on the phone first. For a signed-in account Claude weighs the clues with it and writes the case up.
async function askStuck(text) {
  const S = stuckS, t = text.trim(), n = ++S.n;
  let found = false;
  if (t) {
    const h = hear(t);
    if (h.stop) { S.stop = h.stop; return drawStuck() }
    const e = loads(find(S.id)), sore = h.sore.filter(j => e.has(j));
    if (sore.length) { S.told.sore = sore; found = true }
    if (/\b(cut(ting)?|diet(ing)?|deficit|los(e|ing) weight|eating (less|light)|not eating|skipping meals|fasting|ramadan)\b/i.test(t)) { S.told.food = 'less'; found = true }
    if (h.tired || /\b(sleep(ing)? (badly|poorly|less|\d)|not sleeping|insomnia|new ?born|night shifts?|exams?|finals)\b/i.test(t)) { S.told.sleep = 'short'; found = true }
    S.pick = null; S.story = ''; S.said = t;
    S.msg = canAsk() ? '' : found ? 'Added to the case.' : "Rep can't use that one yet. It listens for sore spots, sleep and food.";
  }
  if (!canAsk()) return drawStuck();
  const { hits, clear } = caseOf(S.s, S.told), key = JSON.stringify([S.id, S.s.last.t, hits.map(h => h.k + (h.b ?? '')), t]);
  if (!t && db.case?.key === key) { S.story = db.case.story; S.lead = db.case.lead; return drawStuck() }
  S.msg = 'Looking at your log…'; S.busy = true; drawStuck();
  const r = await syncCall('POST', '/ai/stuck', { lift: nice(S.s.n), weeks: Math.max(2, Math.round(S.s.days / 7)), best: `${S.s.rec.w} lbs for ${S.s.rec.best}`,
    clues: hits.map(({ k, t, d, tried }) => ({ k, t, d, ...(tried ? { tried: 1 } : {}) })), clear: clear.map(c => `${c.t}: ${c.d}`), note: t }, 45000);
  if (r.status === 403) aiOff = true;
  if (S !== stuckS || S.n !== n || !document.getElementById('stuck')) return;
  S.busy = false;
  if (r.status === 200) {
    const c = r.body.case || {}, e = loads(find(S.id)), sore = (c.sore || []).filter(j => e.has(j));
    if (c.stop) { S.stop = c.stop === 'chest' ? 'chest' : 'injury'; S.msg = ''; return drawStuck() }
    if (sore.length) S.told.sore = sore;
    if (c.sleep === 'short' || c.sleep === 'fine') S.told.sleep = c.sleep;
    if (c.food === 'less' || c.food === 'enough') S.told.food = c.food;
    S.story = typeof c.story === 'string' ? c.story : ''; S.lead = c.lead; S.msg = '';
    if (!t && S.story) { db.case = { key, story: S.story, lead: S.lead }; save() }
  } else S.msg = r.status === 429 ? r.body.message : r.status === 403 || r.status === 401 ? '' : 'Claude did not answer, so this is what Rep found.';
  if (t) keepTold();
  drawStuck();
}
const keepTold = () => { const { sleep, food } = stuckS.told; db.told = { ...(sleep ? { sleep } : {}), ...(food ? { food } : {}), at: new Date().toISOString() }; save() };

// --- your month ---
// month.js counts the month and writes plain lines; this part draws the slides and keeps the goal you pick.
// db.stories[ym] = { seen, words } and db.goals[ym] = the goal for that month.
let storyS = null, storyMemo = null;
const realWorkouts = () => db.workouts.filter(w => !isStretchDay(w));
function monthNow(ym) {
  const key = `${ym}|${db.workouts.length}|${db.workouts[0]?.start}|${db.runs.length}|${db.runs[0]?.start}|${watchLifts().length}|${dayKey(new Date())}|${EX.length}`;
  if (storyMemo?.key !== key) storyMemo = { key, m: EX.length ? monthOf(realWorkouts(), find, ym, Date.now(), db.runs, watchLifts()) : null };
  return storyMemo.m;
}
// In the first two weeks of a month, last month's story waits on Home until you've seen it.
function storyCard() {
  const now = new Date(), ym = ymAdd(ymOf(now), -1);
  if (db.active || now.getDate() > 14 || db.stories?.[ym]?.seen || !monthNow(ym)) return '';
  return `<button class="row-card ci-prompt story-row" data-act="story" data-ym="${ym}"><span class="tile">${icon('play')}</span><span><b>Your ${ymName(ym)}</b><small>Your month in training, in a minute</small></span>${icon('chev', 'ic chev')}</button>`;
}
const storyRow = ym => (monthNow(ym) ? `<button class="row-card story-row" data-act="story" data-ym="${ym}"><span class="tile">${icon('play')}</span><span><b>Your ${ymName(ym)}${ym === ymOf(new Date()) ? ' so far' : ''}</b><small>Your month in training, in a minute</small></span>${icon('chev', 'ic chev')}</button>` : '');
const goalSet = () => { const ym = ymOf(new Date()); return db.goals?.[ym] || db.goals?.[ymAdd(ym, 1)] || null };
function goalCard() {
  const g = EX.length ? goalSet() : null;
  if (!g || db.active) return '';
  const n = goalNow(g, realWorkouts(), find, Date.now(), otherDays());
  return `<button class="card card-hit goal-card${n.done ? ' won' : ''}" data-act="goal"><span class="week-top"><b>${esc(g.t)}</b>${icon(n.done ? 'trophy' : 'chev', 'ic')}</span>
    <span class="meter"><i style="width:${n.pct * 100}%"></i></span><small>${esc(n.done ? 'Done. You said it, you did it' : n.line)}</small></button>`;
}
const goalHow = g => (g.kind === 'lift' ? `Week by week: ${[...new Set([1, 2, 3, 4].map(k => stepAt(g, k)))].join(', then ')} lbs.` : g.kind === 'days' ? `That's about ${Math.max(1, Math.round(g.n / ymDays(g.ym) * 7))} days a week. Home keeps count.`
  : g.kind === 'part' ? `Rep adds ${find(g.id)?.n || 'an exercise'} to your workouts until you reach ${g.n} sets a week.` : 'Home keeps count after every workout.');
// A goal for a neglected part: one exercise joins today's workout while the week is short of it.
function goalIn(a) {
  const g = db.goals?.[ymOf(new Date())];
  if (g?.kind !== 'part' || !EX.length || isStretchDay(a) || !find(g.id) || !canDo(g.id, gearFor(defaultLoc()))) return;
  const ms = PARTS.find(p => p[0] === g.part)[1], load = loadNow();
  if (a.ex.some(x => x.id === g.id || ms.includes(find(x.id)?.m?.[0])) || Math.max(...ms.map(m => load[m]?.sets || 0)) >= g.n) return;
  const at = a.ex.findIndex(x => unit(x) !== 'reps');
  a.ex.splice(at < 0 ? a.ex.length : at, 0, { id: g.id, n: find(g.id).n, t: { s: 4, r: '10–15' }, sets: [], why: `For your goal: ${g.n} sets a week for your ${g.part}.` });
}
// On the lift itself: this week's stop on the way.
function goalNote(x) {
  const g = db.goals?.[ymOf(new Date())];
  if (g?.kind !== 'lift' || g.id !== x.id || isFix(x.id)) return '';
  return `${g.t}. This week's stop is ${stepAt(g, weekOf(Date.now()))} lbs, if today's sets feel good.`;
}

const HEAVY_PIC = {
  car: '<path d="M3 14q0-4 5-5l5-5q1-1 3-1h9q2 0 3 1l5 5q5 1 5 4v2H3z" fill="#fff"/><path d="M12 9l3-3h4v3zM21 6h4l3 3h-7z" fill="#e4572e"/><circle cx="11" cy="16" r="4" fill="#5a1708"/><circle cx="29" cy="16" r="4" fill="#5a1708"/>',
  bus: '<rect x="2" y="2" width="36" height="14" rx="3" fill="#fff"/><path d="M5 5h6v5H5zM13 5h6v5h-6zM21 5h6v5h-6zM29 5h6v5h-6z" fill="#e4572e"/><circle cx="11" cy="17" r="3.5" fill="#5a1708"/><circle cx="29" cy="17" r="3.5" fill="#5a1708"/>',
  piano: '<path d="M6 2h28v9h3v4h-2v5h-3v-5H8v5H5v-5H3v-4h3z" fill="#fff"/><path d="M8 12h24v2H8z" fill="#5a1708"/>',
  plate: '<circle cx="20" cy="11" r="10" fill="#fff"/><circle cx="20" cy="11" r="6.5" fill="none" stroke="#e4572e" stroke-width="1.6"/><circle cx="20" cy="11" r="2" fill="#5a1708"/>',
};
function storyBody(m) {
  const max = Math.max(1, m.parts[0].sets), gone = new Set(m.missed ? PARTS.find(p => p[0] === m.missed.k)[1] : []);
  const cls = k => (gone.has(k) ? 'z' : ((m.load[k]?.sets || 0) / max > 0.66 ? 'a' : (m.load[k]?.sets || 0) / max > 0.33 ? 'b' : m.load[k]?.sets ? 'c' : 'n'));
  const half = l => l.map(([k, d]) => `<path d="${d}" class="${k === 'body' ? 'n' : cls(k)}"/>`).join('');
  return `<svg class="st-body" viewBox="38 6 264 272" role="img" aria-label="Muscle map of the month">
    <circle cx="100" cy="21" r="14" class="n"/>${half(FRONT_HALF)}<g transform="matrix(-1 0 0 1 200 0)">${half(FRONT_HALF)}</g>
    <g transform="translate(-60 0)"><circle cx="300" cy="21" r="14" class="n"/>${half(BACK_HALF)}<g transform="matrix(-1 0 0 1 600 0)">${half(BACK_HALF)}</g></g></svg>`;
}
// Each slide: [background, text color, what goes between the title and the line, the title first or after].
const SLIDE = {
  days: m => ['#d6ff3b', '#0b0c0e', `<div class="st-cal" role="img" aria-label="${m.days.length} training days">${'<b></b>'.repeat((new Date(`${m.ym}-01T12:00`).getDay() + 6) % 7)}${Array.from({ length: ymDays(m.ym) }, (_, i) => `<i class="${m.days.includes(i + 1) ? 'on' : ''}">${i + 1}</i>`).join('')}</div>`],
  lbs: m => ['#c8431b', '#fff', `<div class="st-things" style="--n:${m.heavy.n < 2 ? 1 : m.heavy.n < 7 ? 2 : m.heavy.n < 13 ? 3 : m.heavy.n < 21 ? 4 : 6}" role="img" aria-label="${m.heavy.n} ${m.heavy.name}">${Array.from({ length: Math.min(36, m.heavy.n) }, (_, i) => `<svg viewBox="0 0 40 22" style="animation-delay:${i * 35}ms" aria-hidden="true">${HEAVY_PIC[m.heavy.k]}</svg>`).join('')}</div>`, `<div class="huge num" data-count="${m.lbs}">${m.lbs.toLocaleString('en-US')}</div>`],
  race: m => ['#1c4bd1', '#fff', `<div class="st-race">${m.race.map((r, i) => { const top = Math.max(r.was, r.now); return `<div><span>${esc(r.n.replace(/ - .*$/, ''))}<span class="num">${r.was} → ${r.now}</span></span><i class="old" style="width:${r.was / top * 100}%"></i><i style="width:${r.now / top * 100}%;animation-delay:${i * 150}ms"></i></div>` }).join('')}</div>`],
  body: m => ['#10231c', '#fff', storyBody(m)],
  fix: () => ['#0b0c0e', '#fff', `<div class="st-mark">${icon('search')}</div>`],
  best: m => ['#6b2fb3', '#fff', find(m.best.id)?.i?.length ? `<div class="st-pic" aria-hidden="true">${pic(find(m.best.id).i[0], 'alt="" onerror="this.remove()"')}</div>` : '', `<p class="st-when">${day(m.best.start, true)}</p><div class="huge num">${m.best.w} × ${m.best.r}</div><p class="st-lift">${esc(m.best.n.replace(/ - .*$/, ''))}</p>`],
  goal: () => ['#0a6a5c', '#fff', `<div class="st-mark">${icon('trophy')}</div>`],
};
function storySheet(ym) {
  const m = monthNow(ym);
  if (!m) return;
  const so = ym === ymOf(new Date()), g0 = db.goals?.[ym], end = so ? Date.now() : +new Date(`${ym}-${ymDays(ym)}T23:00`);
  const last = g0 && !so ? { g: g0, ...goalNow(g0, realWorkouts(), find, end, otherDays()) } : null;
  const fixes = (db.fixes || []).filter(f => ymOf(f.end) === ym), g = profGear(), known = knownCounts();
  const pick = ps => { for (const p of ps) { const id = choose(p, g.equip, known, new Set(), new Set(), g.kit); if (id && find(id) && canDo(id, g)) return id } return null };
  const slides = slidesOf(m, { last, fixes, so });
  storyS = { ym, m, so, slides, i: 0, words: (!so && db.stories?.[ym]?.words) || {}, goals: goalsFor(m, find, { pick, perWeek: new Set(db.routines.flatMap(r => r.days)).size }) };
  open('<div id="story" tabindex="-1"></div>', 'story');
  drawStory();
  if (canAsk() && !Object.keys(storyS.words).length) writeStory();
}
function drawStory() {
  const el = document.getElementById('story'), S = storyS;
  if (!el || !S) return;
  const { m, slides, i } = S, n = slides.length + 2, s = slides[i - 1];
  let bg = '#0b0c0e', fg = '#d6ff3b', html;
  if (!i) html = `<div class="st-cover"><p>Your</p><div class="huge">${m.name}</div><p>${S.so ? 'So far. ' : ''}${plural(m.days.length, 'training day')}, ${plural(m.sets, 'set')}, one minute.</p></div><p class="st-tap">Tap to start</p>`;
  else if (s) {
    const w = S.words[s.id] || s, [b, f, mid, first] = SLIDE[s.id](m);
    [bg, fg] = [b, f]; s.shown = w;
    html = `${first || ''}<h2>${esc(w.t)}</h2>${mid || '<div class="st-gap"></div>'}<p>${esc(w.p)}</p>`;
  } else {
    [bg, fg] = ['#f2b705', '#0b0c0e'];
    const g0 = db.goals?.[S.goals[0].ym], on = g => g0 && g0.t === g.t;
    html = `<h2>${g0 ? (S.goals[0].ym === ymOf(new Date()) ? 'It starts today' : `It starts ${ymName(g0.ym)} 1`) : `Pick what ${ymName(S.goals[0].ym)} is about`}</h2><p>${esc(g0 ? goalHow(g0) : 'Rep turns it into weekly steps on your Home.')}</p>
      <div class="st-act">${S.goals.map((g, k) => `<button class="st-goal" data-act="story-goal" data-k="${k}" aria-pressed="${!!on(g)}"><b>${esc(g.t)}</b><small>${esc(g.s)}</small></button>`).join('')}
      <button class="btn st-done" data-act="close">${g0 ? 'Done' : 'Not this month'}</button><button class="st-again" data-act="story-to" data-d="0">Watch again</button></div>`;
  }
  el.innerHTML = `<div class="st-bars" style="color:${fg}" role="img" aria-label="Slide ${i + 1} of ${n}">${Array.from({ length: n }, (_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
    <div class="st-slide" style="background:${bg};color:${fg}">${html}</div>
    ${i ? '<button class="st-hit" data-act="story-to" data-d="-1" aria-label="Back"></button>' : ''}${i < n - 1 ? `<button class="st-hit n${i ? '' : ' all'}" data-act="story-to" data-d="1" aria-label="Next"></button>` : ''}`;
  sheet.style.setProperty('--st-fg', fg);
  const c = el.querySelector('[data-count]');
  if (c && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const to = +c.dataset.count, t0 = performance.now(), tick = t => { const p = Math.min(1, (t - t0) / 900); c.textContent = Math.round(to * (1 - (1 - p) ** 3)).toLocaleString('en-US'); if (p < 1 && c.isConnected) requestAnimationFrame(tick) };
    requestAnimationFrame(tick);
  }
  if (i === n - 1 && !S.so && !db.stories?.[S.ym]?.seen) { (db.stories ||= {})[S.ym] = { ...db.stories[S.ym], seen: new Date().toISOString() }; save() }
}
// Claude writes the words while you look at the cover. A slide you are already on keeps the words it has.
async function writeStory() {
  const S = storyS, r = await syncCall('POST', '/ai/story', storyAsk(S.m, S.slides), 60000);
  if (r.status === 403) aiOff = true;
  if (r.status !== 200 || !r.body.words) return;
  const words = Object.fromEntries(S.slides.filter(s => { const w = r.body.words[s.id]; return typeof w?.t === 'string' && typeof w.p === 'string' && w.t && w.p }).map(s => [s.id, { t: r.body.words[s.id].t, p: r.body.words[s.id].p }]));
  if (!S.so && Object.keys(words).length) { (db.stories ||= {})[S.ym] = { ...db.stories[S.ym], words }; save() }
  if (S !== storyS) return;
  S.words = { ...words, ...Object.fromEntries(S.slides.filter(s => s.shown).map(s => [s.id, s.shown])) };
}
function goalSheet() {
  const g = goalSet();
  if (!g) return;
  const n = goalNow(g, realWorkouts(), find, Date.now(), otherDays());
  open(`<p class="eyebrow">${ymName(g.ym)} goal</p><h2>${esc(g.t)}</h2><div class="meter big"><i style="width:${n.pct * 100}%"></i></div><p>${esc(n.done ? 'Done. You said it, you did it.' : `${n.line}.`)}</p><p class="muted">${esc(goalHow(g))}</p>
    <div class="sheet-foot two"><button class="btn secondary big" data-act="goal-drop">Drop it</button><button class="btn primary big" data-act="close">Keep going</button></div>`);
}

// --- snap the gym ---
// s: have = what this place has, ask = items Claude wasn't sure of, pins = where things are in the photo,
// c = what you had already told Rep. The photo stays in memory while the sheet is open, and is never saved.
let snapS = null;
function closeSnap() { if (snapS?.url) URL.revokeObjectURL(snapS.url); snapS = null }
function snapSheet() {
  const said = document.getElementById('say-out') && sayS ? sayS.c : db.active.say, c = { ...emptySay(), ...structuredClone(said || {}) };
  closeSnap();
  snapS = { c, have: new Set(c.have || []), dbMax: c.dbMax, name: c.gym || '', ask: [], pins: [], url: '', busy: false, msg: '' };
  open(`<h2>What's in this gym?</h2><div id="snap">${snapBody()}</div>`, 'snap');
}
function snapBody() {
  const s = snapS, can = canAsk(), groups = [...new Set(GYM_ITEMS.map(x => x[2]))], old = (db.gyms || []).filter(g => g.name && Array.isArray(g.have));
  return `${s.url ? `<div class="snap-pic${s.busy ? ' busy' : ''}"><img src="${s.url}" alt="Your photo of the gym">${s.busy ? '<i class="scan"></i>' : s.pins.map(p => {
      const ask = s.ask.includes(p.id);
      return `<button class="pin${ask ? ' ask' : s.have.has(p.id) ? '' : ' no'}" style="left:${p.x}%;top:${p.y}%" data-act="snap-item" data-k="${p.id}" aria-pressed="${s.have.has(p.id)}">${GYM_NAME[p.id]}${ask ? '?' : ''}</button>`;
    }).join('')}</div>` : ''}
    <p class="say-msg" role="status">${esc(s.msg || (can ? 'Take one wide photo. Claude finds the equipment and you fix anything it missed.' : 'Tap everything this place has.'))}</p>
    ${can && !s.busy ? `<label class="btn ${s.url ? 'secondary' : 'primary'} big snap-btn">${icon('camera')}${s.url ? 'Add another photo' : 'Take a photo'}<input id="snap-file" type="file" accept="image/*"></label>` : ''}
    ${s.busy ? '' : `${old.length && !s.url && !s.have.size ? `<h3 class="sheet-h">Been here before?</h3><div class="offs plain">${old.map((g, i) => `<button data-act="snap-old" data-i="${i}">${esc(g.name)}</button>`).join('')}</div>` : ''}
    ${s.ask.map(k => `<div class="note-card snap-ask">${icon('search')}<p>Is there a ${GYM_NAME[k].toLowerCase().replace(/^(dumbbell|kettlebell)s$/, 'set of $1s').replace(/^dip bars$/, 'dip station')}?</p><div class="two"><button class="chip-btn" data-act="snap-sure" data-k="${k}" data-yes="1">Yes</button><button class="chip-btn" data-act="snap-sure" data-k="${k}">No</button></div></div>`).join('')}
    ${groups.map(g => `<h3 class="sheet-h">${g}</h3><div class="offs plain">${GYM_ITEMS.filter(x => x[2] === g).map(([k, n]) => `<button data-act="snap-item" data-k="${k}" aria-pressed="${s.have.has(k)}">${n}</button>`).join('')}</div>
      ${g === 'Weights' && s.have.has('db') ? `<div class="set-row snap-max"><span><b>Heaviest dumbbell</b></span><div class="mini-step"><button data-act="snap-max" data-d="-5" aria-label="Lighter">${icon('minus')}</button><b class="num">${s.dbMax ? `${s.dbMax} lbs` : 'Not set'}</b><button data-act="snap-max" data-d="5" aria-label="Heavier">${icon('plus')}</button></div></div>` : ''}`).join('')}
    <label class="field snap-name"><span>Name it to use it again</span><input id="gym-name" value="${esc(s.name)}" maxlength="30" placeholder="Hotel gym, Mom's garage" autocomplete="off"></label>
    ${can ? '<p class="fine">The photo is made smaller on this phone, sent to the Rep server for Claude to read, and not kept anywhere. People in the shot would be in it, so aim at the equipment.</p>' : acct.token ? '' : '<p class="fine">Signed-in accounts with Claude switched on can take a photo instead.</p>'}
    <div class="sheet-foot"><button class="btn primary big" data-act="snap-use">Fit my workout</button></div>`}`;
}
function drawSnap() { const el = document.getElementById('snap'); if (el && snapS) el.innerHTML = snapBody() }
// The photo as a JPEG at most 1280 px on its long side. Drawing it again also drops its location and other details.
async function shrink(url, max = 1280) {
  const img = new Image(); img.src = url; await img.decode();
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .8).split(',')[1];
}
async function readGym(file) {
  const s = snapS;
  if (!s || s.busy) return;
  if (s.url) URL.revokeObjectURL(s.url);
  s.url = URL.createObjectURL(file); s.busy = true; s.pins = []; s.msg = 'Looking for equipment…'; drawSnap(); sheet.scrollTop = 0;
  let r;
  try { r = await syncCall('POST', '/ai/gym', { image: await shrink(s.url) }, 75000) }
  catch { r = { status: -1 } }
  if (r.status === 403) aiOff = true;
  if (s !== snapS) return;                                  // the sheet was closed meanwhile
  s.busy = false;
  if (r.status === 200) {
    const g = cleanGym(r.body.gym), sure = g.items.filter(x => x.sure);
    for (const x of sure) s.have.add(x.id);
    s.ask = [...new Set([...s.ask, ...g.items.filter(x => !x.sure).map(x => x.id)])].filter(k => !s.have.has(k));
    s.pins = g.items.filter(x => x.x != null);
    if (g.dbMax) s.dbMax = Math.max(g.dbMax, s.dbMax || 0);
    s.msg = !g.items.length ? "Claude didn't find any gym equipment in that one. Try a wider shot, or tap what is here." : `Claude found ${plural(g.items.length, 'thing')}. Tap anything that's wrong.`;
  } else s.msg = r.status === -1 ? "That photo couldn't be opened. Try another, or tap what is here." : r.status === 429 ? r.body.message
    : r.status === 403 ? 'Claude is not switched on for your account, so tap what is here.' : "Claude didn't answer. Try again, or tap what is here.";
  drawSnap();
}

// Swaps: other exercises for the same job with your equipment, the ones you've done first.
let swapAll = true;
const swapOptions = (x, inUse, g = gearNow()) => swapAllOptions(x, inUse, g).slice(0, 8);
function swapAllOptions(x, inUse, g) {
  const e = find(x.id), known = knownCounts();
  let ids = alternatives(x.id, g.equip, g.kit);
  if (CARDIO.gym.includes(x.id) || CARDIO.other.includes(x.id)) ids = [...CARDIO.gym, ...CARDIO.other];
  // Not one of Rep's planned lifts: others for the same main muscle that your equipment allows.
  if (ids.filter(id => canDo(id, g)).length < 3 && e?.m?.length) ids = [...ids, ...EX.filter(o => o.m?.[0] === e.m[0] && canDo(o.id, g) && !/stretch|smr|throw|toss|drill|stance|response|release|circles/i.test(o.n)).slice(0, 8).map(o => o.id)];
  return [...new Set(ids)].filter(id => id !== x.id && !inUse.has(id) && find(id) && canDo(id, g))
    .map((id, k) => ({ id, k, last: lastTime(id), n: known[id] || 0 }))
    .sort((a, b) => b.n - a.n || a.k - b.k);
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
  if (view === 'run' && !db.run || view === 'cool' && !coolFor()) view = 'home'; // finished or deleted on another device
  if (view === 'sets' && !setsD) view = 'history';
  app.dataset.view = view;
  app.innerHTML = { home, run: runView, cool: coolView, workout, picker, routine, history, sets: setsView, quiz: quizView }[view]();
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
// The iPhone keyboard covers the bottom of the page and slides everything up behind it. While you type in one of
// these sheets, the sheet takes exactly the part of the screen that is left, with the text box right above the keys.
const eye = window.visualViewport;
let pageY = 0;
function fitKeys() {
  const f = document.activeElement, up = !!eye && sheet.open && sheet.matches('.ai, .snap') && sheet.contains(f) && f.matches('textarea, input:not([type=file])')
    && Math.max(document.documentElement.clientHeight, innerHeight) - eye.height * eye.scale > 120;
  const was = sheet.classList.contains('keys');
  if (up) { sheet.style.setProperty('--eye-y', `${eye.offsetTop}px`); sheet.style.setProperty('--eye-h', `${eye.height}px`) }
  if (up === was) return;
  sheet.classList.toggle('keys', up);
  if (up && sheet.matches('.snap')) f.scrollIntoView({ block: 'center' });
  else if (up) scroller().scrollTo(0, sheet.querySelector('.ai-eg') ? 0 : scroller().scrollHeight);
  else if (scrollY !== pageY) scrollTo(0, pageY); // iOS can leave the page where the keyboard pushed it
}
eye?.addEventListener('resize', fitKeys);
eye?.addEventListener('scroll', fitKeys);
sheet.addEventListener('focusin', fitKeys);
sheet.addEventListener('focusout', () => setTimeout(fitKeys));
const scroller = () => sheet.querySelector('.ai-body') || sheet;
// The text box grows with what you write, up to four lines.
const grow = q => { q.style.height = 'auto'; q.style.height = `${Math.min(q.scrollHeight, 124)}px`; q.form.classList.toggle('has', !!q.value.trim()) };
document.addEventListener('input', e => { if (e.target.matches('.ask-in textarea')) grow(e.target) });
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.matches('.ask-in textarea')) { e.preventDefault(); e.target.form.requestSubmit() }
});
// What the two AI sheets share: a short title, a body that scrolls, and a text box that stays at the bottom.
function aiShell(title, id, body, form, hint) {
  return `<header class="ai-top"><span class="ai-dot">${icon('sparkle')}</span><h2>${esc(title)}</h2></header>
    <div class="ai-body" id="${id}">${body}</div>
    <div class="ai-dock"><div id="ai-btns"></div><form id="${form}" class="ask-in" autocomplete="off"><textarea name="q" rows="1" enterkeyhint="send" maxlength="300" placeholder="${esc(hint)}" aria-label="${esc(hint)}"></textarea>
      <button class="say-send" aria-label="Send">${icon('up')}</button></form></div>`;
}
const aiMsg = (t, busy) => (t ? `<p class="ai-msg${busy ? ' busy' : ''}" role="status">${busy ? '<i></i><i></i><i></i>' : ''}<span>${esc(t)}</span></p>` : '<p class="ai-msg" role="status" hidden></p>');
// Buttons drawn with the body move down next to the text box, which goes away when there is nothing to say.
function dockUp() {
  const d = document.getElementById('ai-btns'), b = sheet.querySelector('.ai-body'), foot = b.querySelector('.sheet-foot');
  d.replaceChildren(...(foot ? [foot] : []));
  d.parentElement.classList.toggle('mute', !!b.querySelector('.say-stop, .no-ask'));
}

let askDone = null; // resolves the open confirm sheet
function open(html, cls = '') {
  if (askDone) { askDone(false); askDone = null }
  sheet.className = cls;
  sheet.innerHTML = `<div class="sheet-in">
    <div class="grab" tabindex="-1"${html.includes('autofocus') ? '' : ' autofocus'}></div>
    <button class="sheet-x icon-btn small" data-act="close" aria-label="Close">${icon('close')}</button>${html}</div>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0; pageY = scrollY; fitKeys();
}
sheet.addEventListener('click', e => e.target === sheet && sheet.close());
sheet.addEventListener('close', () => { closeSnap(); if (storyS) { storyS = null; render() } if (askDone) { askDone(false); askDone = null } });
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
  drag = scroller().scrollTop <= 0 && !e.target.closest('#pg, textarea, .ai-dock, .eff-row') ? { y: e.touches[0].clientY, dy: 0 } : null;
}, { passive: true });
sheet.addEventListener('touchmove', e => {
  if (!drag) return;
  drag.dy = e.touches[0].clientY - drag.y;
  if (drag.dy < 0) { drag = null; sheet.style.transform = ''; return }
  e.preventDefault();
  if (sheet.classList.contains('keys')) { if (drag.dy > 24) { drag = null; document.activeElement.blur() } return } // the first pull puts the keyboard away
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
    ${EX.length && (isFix(id) || stuckNow().some(s => s.id === id)) ? `<button class="row-card stuck-row" data-act="stuck" data-id="${esc(id)}"><span class="tile on">${icon('search')}</span><span><b>${isFix(id) ? 'Four-week fix' : 'Why is it stuck?'}</b><small>${isFix(id) ? `Week ${Math.min(4, fixNow().i + 1)} of 4` : 'See what changed, and a four-week fix'}</small></span>${icon('chev', 'ic chev')}</button>` : ''}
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
sheet.addEventListener('keydown', e => {
  const d = storyS && { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (d) { e.preventDefault(); act['story-to']({ dataset: { d } }) }
});
sheet.addEventListener('pointerdown', readChart);
sheet.addEventListener('pointermove', readChart);

function addEx(list) {
  if (pickFor === 'routine') draft.ex.push(...list.map(e => ({ id: e.id, n: e.n })));
  else if (pickFor === 'sets') { for (const e of list) setsAdd({ id: e.id, n: e.n }); keepSets(true) }
  else {
    const at = db.active.ex.length;
    db.active.ex.push(...list.map(e => ({ id: e.id, n: e.n, sets: [] })));
    db.active.cur = list.length === 1 ? at : null;
    save();
  }
  picked = [];
  if (sheet.open) sheet.close();
  const to = pickFor; pickFor = null;
  go(to, () => to !== 'workout' && scrollTo(0, document.body.scrollHeight));
  toast(list.length === 1 ? `Added ${list[0].n}` : `Added ${list.length} exercises`);
}

const gearSummary = () => {
  const e = equipOf(), k = kitOf();
  if (!db.profile?.equip) return 'Not set yet';
  if (e === 'gym') return 'A full gym';
  const extra = KIT_OPTS.filter(([v]) => k.includes(v)).map(([, l]) => l.replace(/^An? /, '').toLowerCase());
  return `${e === 'db' ? 'Dumbbells' : 'Bodyweight'}${extra.length ? `, ${nameList(extra)}` : ', nothing else'}`;
};
// The account screen: a sign-in form, or who is signed in and when this phone last synced.
function acctSheet() {
  if (acct.token) return open(`<div class="ask">
    <h2>Signed in as ${esc(acct.username)}</h2><p class="muted" id="acct-state">${esc(acctLine())}</p>
    <div class="ask-btns"><button class="btn primary big" data-act="sync-now">Sync now</button>
    <button class="btn secondary big" data-act="sign-out">Sign out</button></div>
    <p class="fine">Signing out keeps everything that is on this phone.</p></div>`, 'small');
  open(`<form id="acct" class="acct">
    <h2>Sign in to sync</h2>
    <p class="muted">Your routines and workouts are saved to your account, so they follow you to another phone or a new address for Rep.</p>
    <label class="field"><span>Username</span><input name="u" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required minlength="3" maxlength="24"></label>
    <label class="field"><span>Password</span><input name="p" type="password" autocomplete="current-password" required minlength="8" maxlength="200"></label>
    <p class="acct-msg" id="acct-msg" role="alert" hidden></p>
    <div class="ask-btns"><button class="btn primary big" name="mode" value="login">Sign in</button>
    <button class="btn secondary big" name="mode" value="signup">Create account</button></div>
    <p class="fine">Passwords need at least 8 characters. There is no email on the account, so a forgotten password can only be reset by Dami.</p>
  </form>`);
}

function settings() {
  const rest = db.restSec || 90;
  open(`
    <h2>Settings</h2>
    <section class="set-group">
      <button class="set-row" data-act="acct"><span class="tile">${icon('cloud')}</span><span><b>${acct.token ? `Signed in as ${esc(acct.username)}` : 'Sign in to sync'}</b><small${acct.token ? ' id="acct-state"' : ''}>${acct.token ? esc(acctLine()) : 'Keep your workouts on every device'}</small></span>${icon('chev', 'ic chev')}</button>
    </section>
    <section class="set-group">
      <div class="set-row"><span class="tile">${icon('timer')}</span><span><b>Rest timer</b><small>Starts after every set</small></span>
        <div class="mini-step"><button data-act="rest-def" data-d="-15" aria-label="Shorter rest">${icon('minus')}</button><b class="num" id="restdef">${mmss(rest)}</b><button data-act="rest-def" data-d="15" aria-label="Longer rest">${icon('plus')}</button></div></div>
      <button class="set-row" data-act="gear"><span class="tile">${icon('stack')}</span><span><b>Equipment</b><small>${esc(gearSummary())}</small></span>${icon('chev', 'ic chev')}</button>
      <button class="set-row" data-act="quiz"><span class="tile">${icon('sparkle')}</span><span><b>${db.routines.length ? 'Get a new recommended plan' : 'Plan my week'}</b><small>From your days, goals and equipment</small></span>${icon('chev', 'ic chev')}</button>
      <button class="set-row" data-act="watch"><span class="tile">${icon('heart')}</span><span><b>Apple Watch</b><small>${!acct.token ? 'Sign in to connect it' : watchS.seen ? `Last heard from ${ago(watchS.seen)}` : 'Bring in runs, heart rate and distance'}</small></span>${icon('chev', 'ic chev')}</button>
      <button class="set-row" data-act="run-plan"><span class="tile">${icon('shoe')}</span><span><b>Runs</b><small>${db.runPlan ? `${db.runPlan.days.length === 7 ? 'Every day' : daysText(db.runPlan.days)} · easy run ${runWeek().lv.min} min` : 'Add them around your lifting days'}</small></span>${icon('chev', 'ic chev')}</button>
      <button class="set-row" data-act="new-routine"><span class="tile">${icon('plus')}</span><span><b>New routine</b><small>Build one exercise by exercise</small></span>${icon('chev', 'ic chev')}</button>
    </section>
    <p class="fine">${acct.token ? 'Your routines and workouts are saved on this phone and to your account.' : 'Your routines and workouts are saved on this phone only.'}</p>
    <p class="fine">Exercise data by <a href="https://repdb.co">RepDB (repdb.co)</a>, <a href="https://wger.de">wger.de</a>
      (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>) and <a href="https://github.com/yuhonas/free-exercise-db">free-exercise-db</a>.</p>`);
}

// What changes next session, now that this one is in History: weights going up first.
function nextTime(w) {
  const rows = w.ex.filter(x => unit(x) === 'reps' && !x.ease && !x.cap).map(x => {
    const sg = tip(x), top = Math.max(0, ...x.sets.map(s => s.w || 0));
    if (!sg || (sg.dir !== 'up' && sg.dir !== 'down')) return null;
    if (top && sg.w === top) return null;
    return { n: x.n, dir: sg.dir, txt: top ? `${top} → ${sg.w} lbs` : `${sg.r} reps` };
  }).filter(Boolean).sort((a, b) => (a.dir === 'up' ? 0 : 1) - (b.dir === 'up' ? 0 : 1));
  const r = routineOf(w), sets = r && planFor(r).why.sets;
  if (sets) rows.unshift({ n: sets.all ? 'Sets per lift' : 'Sets on the ones you skip', dir: 'same', txt: sets.now ? `${sets.was ? `${sets.was} → ` : ''}${sets.now}` : 'as many as you did' });
  if (!rows.length) return '';
  return `<h3 class="sheet-h">${icon('up')}Next time</h3><ul class="pr-list next">${rows.map(r =>
    `<li class="${r.dir}"><b>${esc(r.n)}</b><span class="num">${r.dir === 'same' ? '' : icon(r.dir)}${r.txt}</span></li>`).join('')}</ul>`;
}

// Shown once a workout is saved: what you did, and any new bests.
function summary(w, prs, done) {
  open(`<div class="win">
    <div class="win-badge">${icon('check')}</div>
    <p class="eyebrow">Workout complete</p>
    <h2>${esc(w.name || 'Nice work')}</h2>
    <div class="kpis">
      <div><b class="num">${dur(w.start, w.end)}</b><small>time</small></div>
      <div><b class="num">${setCount(w)}</b><small>sets</small></div>
      <div><b class="num">${fmtNum(volume(w))}</b><small>lbs moved</small></div>
    </div>
    ${coolLine(w)}
    ${done ? fixDone(done) : ''}
    ${isStretchDay(w) ? '' : `<div id="checkin">${checkin(w)}</div>
    <div id="nexttime">${nextTime(w)}</div>`}
    ${prs.length ? `<h3 class="sheet-h">${icon('trophy')}New bests</h3><ul class="pr-list">${prs.map(p => `<li><b>${esc(p.n)}</b><span class="num">${p.w} lbs</span></li>`).join('')}</ul>` : ''}
    <ul class="win-list">${w.ex.map(x => `<li><span>${esc(x.n)}</span><small>${plural(x.sets.length, 'set')}</small></li>`).join('')}</ul>
    ${isStretchDay(w) ? '' : fitBtn('Lift', w, (new Date(w.end) - new Date(w.start)) / 1000)}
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
  delete x.skip; rate = null;
  // Starting another exercise finishes the one you left part way.
  for (const y of a.ex) if (y !== x && y.sets.length && !isDone(y)) y.skip = 1;
  flash = [i, x.sets.length - 1];
  if (best && s.w > best) toast(`New best: ${s.w} lbs`, 'pr');
  // No rest after the very last set of the workout.
  if (!isDone(x) || nextEx(i) >= 0) {
    db.restSec ||= 90;
    const sec = isStretchDay(a) ? 15 : isFix(x.id) && db.fix.rest ? Math.max(db.restSec, db.fix.rest) : db.restSec; // short pause between stretches
    a.rest = Date.now() + sec * 1000; a.restTotal = sec;
  }
  try { audio ||= new AudioContext(); audio.resume() } catch {}
  save(); render();
}

// --- actions ---
const act = {
  start() { if (runBusy()) return; db.active ||= { start: new Date().toISOString(), ex: [], loc: defaultLoc() }; save(); go('workout') },
  loc(b) {
    const a = db.active, before = a.ex.map(x => x.id).join();
    if (a.base) { const c = a.say?.place ? unsay(a.say, 'place') : { ...emptySay(), ...a.say }; a.loc0 = db.loc = b.dataset.v; applySay(a, c) }
    else adapt(a, b.dataset.v);
    save(); render();
    const n = a.ex.filter(x => x.was).length;
    if (a.ex.map(x => x.id).join() !== before) toast(n ? `${plural(n, 'exercise')} swapped to fit` : 'Back to your routine');
  },
  pick() { pickFor = view; picked = []; query = ''; tab = 'All'; shown = PAGE; go('picker') },
  back() { const to = pickFor; pickFor = null; picked = []; go(to) },
  home() { go('home') },
  ...runActs,
  ...coolActs,
  ...watchActs,
  ...watchOnlyActs,
  settings() { settings() },
  acct() { acctSheet() },
  async 'sync-now'(b) { b.disabled = true; const msg = await syncNow(); b.disabled = false; toast(msg || 'Everything is synced') },
  'sign-out'() { signOut(); sheet.close(); toast('Signed out') },
  'new-routine'() { if (sheet.open) sheet.close(); draft = { name: '', days: [], ex: [] }; go('routine') },
  'edit-routine'(b) { draft = structuredClone(db.routines.find(r => r.id === b.dataset.id)); sheet.close(); go('routine') },
  routine(b) {
    const r = db.routines.find(r => r.id === b.dataset.id), { ex, why } = planFor(r);
    open(`
      <p class="eyebrow">${daysText(r.days)}</p>
      <h2>${esc(r.name)}</h2>
      <p class="muted">${plural(r.ex.length, 'exercise')} · about ${estMin(ex)} min</p>
      ${chips(groupsOf(r.ex).slice(0, 4))}
      ${why.sets ? '' : tuneNote(tuneOf(r))}
      ${learnCard(learnRows(why, ex))}
      ${rexList(ex, false)}
      <div class="sheet-foot two">
        <button class="btn secondary big" data-act="edit-routine" data-id="${r.id}">Edit</button>
        <button class="btn primary big" data-act="run" data-id="${r.id}">${icon('play')}Start</button>
      </div>`);
  },
  stretch() {
    if (runBusy()) return;
    if (db.active) { go('workout'); return toast('Finish this workout first') }
    db.active = { start: new Date().toISOString(), name: 'Rest day stretch', kind: 'stretch', loc: defaultLoc(),
      ex: stretchPlan().map(x => ({ ...x, sets: [] })) };
    save(); go('workout');
  },
  run(b) {
    if (sheet.open) sheet.close();
    if (runBusy()) return;
    if (db.active) { go('workout'); return toast('Finish this workout first') }
    const r = db.routines.find(r => r.id === b.dataset.id), n = tuneOf(r), { ex, why } = planFor(r);
    // Exercises you said felt off the last time you did this routine get a swap suggestion.
    const off = new Set(db.workouts.find(w => sameRoutine(w, r))?.off || []);
    db.active = { start: new Date().toISOString(), name: r.name, rid: r.id, ...(n ? { tune: n } : {}), ...(Object.keys(why).length ? { learn: why } : {}),
      ex: ex.map(x => ({ id: x.id, n: x.n, t: x.t, sets: [], ...(off.has(x.id) ? { off: 1 } : {}) })) };
    carryIn(db.active);
    fixIn(db.active);
    goalIn(db.active);
    adapt(db.active, defaultLoc());
    save(); go('workout');
  },
  day(b) {
    const d = +b.dataset.d;
    draft.days = draft.days.includes(d) ? draft.days.filter(x => x !== d) : [...draft.days, d];
    render();
  },
  // "Undo" on one of Rep's changes: today goes back to the plan. For skipped sets it also starts counting afresh.
  unlearn(b) {
    const a = db.active, k = b.dataset.k, l = a.learn?.[k];
    if (!l) return;
    for (const x of [...a.ex, ...(a.base || [])]) if (l.add[x.id] && x.t?.s && !isFix(x.id)) x.t = { ...x.t, s: x.t.s + l.add[x.id] };
    if (k === 'sets' && a.rid) (db.keepSets ||= {})[a.rid] = a.start;
    delete a.learn[k];
    if (!Object.keys(a.learn).length) delete a.learn;
    save(); render(); toast('Back to your plan');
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
      <div class="sheet-foot"><button class="btn primary big">Add to ${pickFor === 'sets' ? 'workout' : pickFor}</button></div>
    </form>`);
  },
  async 'rm-ex'(b) {
    const x = db.active.ex[b.dataset.i];
    if (!x.sets.length) sheet.close();
    else if (!await ask(`Remove ${x.n}?`, `Its ${plural(x.sets.length, 'logged set')} will be removed too.`, 'Remove')) return;
    forget(db.active, x);
    db.active.ex.splice(b.dataset.i, 1); db.active.cur = null; save(); go('workout');
  },
  async 'rm-set'(b) {
    const x = db.active.ex[b.dataset.i], j = +b.dataset.j, t = x.sets[j];
    if (!await ask(`Remove set ${j + 1}?`, `${t.w > 0 ? `${t.w} lbs` : 'Bodyweight'} × ${t.r}`, 'Remove set')) return;
    x.sets.splice(j, 1); delete x.skip; rate = null; save(); render();
  },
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
    const i = +b.dataset.i, ls = db.active.ex[i].sets.at(-1), n = +b.dataset.v;
    if (effortOf(ls) === n) { delete ls.f; delete ls.fl } else { ls.f = wordOf(n); ls.fl = n }
    rate = null; save(); render();
  },
  more(b) {
    const x = db.active.ex[b.dataset.i];
    if (x.skip && !isFull(x)) delete x.skip; else x.more = (x.more || 0) + 1;
    rate = { i: +b.dataset.i, n: x.sets.length, off: true }; save(); sheet.close(); render();
  },
  // On to the next one. Sets you leave are skipped for good; opening the exercise again brings them back.
  'move-on'(b) {
    const a = db.active, i = +b.dataset.i, x = a.ex[i], n = nextEx(i);
    if (!isDone(x)) { x.skip = 1; if (!x.sets.length) { a.rest = null; toast('Skipped') } }
    if (a.hold?.i === i) { a.hold = null; keepAwake(false) }
    if (n < 0) { a.cur = null; save(); return setCount(a) ? act.finish() : go('workout') }
    a.cur = n; save(); render(); scrollTo(0, 0);
  },
  // Show the effort scale again for the last set, or put it away without rating.
  rate(b) { const i = +b.dataset.i; rate = { i, n: db.active.ex[i].sets.length, off: !!b.dataset.off }; render() },
  'ex-more'(b) { exMore(+b.dataset.i) },
  why(b) { const p = document.getElementById('why'), on = p.hidden; p.hidden = !on; b.setAttribute('aria-expanded', on) },
  async discard() {
    if (setCount(db.active) && !await ask('Discard this workout?', "Its sets won't be saved.", 'Discard workout')) return;
    db.active = null; save(); go('home');
  },
  async finish(b, hurt) {
    const a = db.active;
    if (!setCount(a)) return act.discard();
    const left = a.ex.filter(x => !isDone(x)).length;
    if (left && !await ask('Finish workout?', `${plural(left, 'exercise')} still ${left === 1 ? 'has' : 'have'} sets to do. Only logged sets are saved.`, 'Finish now', false)) return;
    const prs = a.ex.flatMap(x => {
      const best = bestBefore(x.id), top = x.sets.length ? topSet(x) : null;
      return best && top && top.w > best ? [{ n: x.n, w: top.w }] : [];
    });
    wrapSay(a);
    learnMark(a);
    fixMark(a);
    a.ex = a.ex.filter(x => x.sets.length).map(({ more, off, p, b, why, carry, skip, ...x }) => (skip ? { ...x, skip } : x));
    for (const k of ['cur', 'rest', 'restTotal', 'base', 'gear', 'loc0', 'cut', 'soreOk']) delete a[k];
    a.end = new Date().toISOString();
    if (isStretchDay(a)) a.noCheck = true; // nothing to tune from a stretch session
    db.workouts.unshift(a); db.active = null;
    takeWatch(db, watchS.items, plannedKind); // your watch may have sent this one before you finished it here
    save();
    const done = fixEnd();
    // Not after a stretch session, and not when pain ended the workout.
    if (!isStretchDay(a) && !hurt) { coolS = { w: a.start, prs, done }; keepCool(); return go('cool') }
    ciAt = a.start;
    go('home'); summary(a, prs, done);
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
    w.feel = wordOf(+v, 'good'); w.fl = +v; delete w.noCheck;
    if (r) {
      // Sets change from where they were before this check-in, so changing your answer never stacks.
      db.tune ||= {};
      if (w.tb === undefined) w.tb = tuneOf(r);
      const prev = db.workouts.find(o => o !== w && sameRoutine(o, r) && o.start < w.start);
      const n = tuneSets(w.tb, +v, effortOf(prev));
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
    // A swap you make by hand is the plan from here on, whatever you tell Rep later.
    if (a.base?.[x.b]) Object.assign(a.base[x.b], { id: e.id, n: e.n });
    a.ex[i] = { id: e.id, n: e.n, ...(x.t ? { t: x.t } : {}), sets: [], ...(x.b != null ? { b: x.b } : {}) };
    const r = a.rid && db.routines.find(r => r.id === a.rid), y = swapAll && r?.ex.find(y => y.id === x.id || (x.was && y.n === x.was));
    if (y) { y.id = e.id; y.n = e.n }
    save(); sheet.close(); render();
    toast(y ? `Swapped in ${r.name}` : `Swapped for today`);
  },
  // Say it: tell Rep what's different today (see say.js).
  story(b) { storySheet(b.dataset.ym) },
  'story-to'(b) { const d = +b.dataset.d; storyS.i = d ? Math.max(0, Math.min(storyS.slides.length + 1, storyS.i + d)) : 0; drawStory(); document.getElementById('story').focus({ preventScroll: true }) },
  'story-goal'(b) { const g = storyS.goals[b.dataset.k], on = db.goals?.[g.ym]?.t === g.t; (db.goals ||= {})[g.ym] = on ? null : g; save(); drawStory() },
  goal() { goalSheet() },
  'goal-drop'() { const g = goalSet(); if (g) db.goals[g.ym] = null; save(); sheet.close(); render() },
  stuck(b) { stuckSheet(b.dataset.id) },
  'stuck-pick'(b) { stuckS.pick = b.dataset.k; drawStuck() },
  'stuck-told'(b) {
    const { k, v } = b.dataset, was = stuckS.told[k];
    if (was === v) delete stuckS.told[k]; else stuckS.told[k] = v;
    stuckS.pick = null; stuckS.story = ''; stuckS.lead = null; keepTold(); askStuck('');
  },
  'stuck-back'() { stuckS.stop = null; drawStuck() },
  'stuck-hush'() { (db.hush ||= {})[stuckS.id] = new Date().toISOString(); save(); sheet.close(); render() },
  'fix-start'() {
    const { s, told } = stuckS, { hits } = caseOf(s, told), lead = hits.find(h => h.k === stuckS.pick) || hits.find(h => h.k === stuckS.lead) || hits[0], f = fixFor(s, hits, find(s.id), lead.k);
    if (!f) return;
    db.fix = { ...f, at: new Date().toISOString() }; delete db.hush?.[s.id]; save(); sheet.close(); render();
    toast(`Your next ${nice(f.n)} opens at ${f.steps[0].w} lbs`);
  },
  async 'fix-stop'() {
    if (!await ask('Stop the fix?', 'Your workouts go back to the usual suggestions. What you logged stays.', 'Stop it')) return;
    (db.hush ||= {})[db.fix.id] = new Date().toISOString(); db.fix = null; save(); render();
  },
  say() { if (!EX.length) return toast('Still loading exercises'); saySheet() },
  'say-start'(b) { act.run(b); if (db.active?.rid === b.dataset.id) act.say() },
  'say-eg'(b) { document.activeElement?.blur(); readSay(b.dataset.t) },
  'say-tab'(b) { const k = b.dataset.k; sayS.tab = sayS.tab === k ? null : k; drawSay() },
  // Snap the gym: a photo or a few taps say what this place has (see gym.js).
  snap() { if (!EX.length) return toast('Still loading exercises'); snapSheet() },
  'snap-item'(b) { const k = b.dataset.k; snapS.ask = snapS.ask.filter(x => x !== k); if (!snapS.have.delete(k)) snapS.have.add(k); drawSnap() },
  'snap-sure'(b) { const k = b.dataset.k; snapS.ask = snapS.ask.filter(x => x !== k); if (b.dataset.yes) snapS.have.add(k); drawSnap() },
  'snap-max'(b) { snapS.dbMax = Math.min(200, Math.max(5, (snapS.dbMax || 50) + +b.dataset.d)); drawSnap() },
  'snap-old'(b) { const g = db.gyms[+b.dataset.i]; Object.assign(snapS, { have: new Set(g.have), dbMax: g.dbMax, name: g.name, ask: [], pins: [], msg: `${g.name}, as you left it.` }); drawSnap() },
  'snap-use'() {
    const s = snapS, have = cleanHave([...s.have]), name = (document.getElementById('gym-name')?.value || '').trim().slice(0, 30);
    // A named gym is kept, so the next visit takes one tap.
    if (name) db.gyms = [{ name, have, ...(s.have.has('db') && s.dbMax ? { dbMax: s.dbMax } : {}), at: Date.now() }, ...(db.gyms || []).filter(g => g.name.toLowerCase() !== name.toLowerCase())].slice(0, 8);
    if (name) save();
    const c = { ...emptySay(), ...structuredClone(s.c), place: 'here', have, ...(name ? { gym: name } : {}) };
    if (s.have.has('db') && s.dbMax) c.dbMax = s.dbMax; else delete c.dbMax;
    closeSnap(); saySheet(); sayS.msg = 'Fitted to what is here.'; setSay(c);
  },
  'say-drop'(b) { setSay(unsay(sayS.c, b.dataset.k)) },
  'say-tap'(b) {
    const c = structuredClone(sayS.c), k = b.dataset.k, v = b.dataset.v;
    if (k === 'sore') c.sore = c.sore.includes(v) ? c.sore.filter(j => j !== v) : [...c.sore, v];
    else if (k === 'min') { if (c.min === +v) delete c.min; else c.min = +v }
    else if (k === 'place') { const on = c.place === v; for (const x of ['place', 'dbMax', 'have', 'gym']) delete c[x]; if (!on) c.place = v }
    else if (c[v]) delete c[v]; else c[v] = true;
    sayS.msg = ''; setSay(c);
  },
  'say-use'() {
    const a = db.active, plain = isPlain(sayS.c);
    if (LOCS.some(l => l[0] === sayS.c.place)) db.loc = sayS.c.place; // where you train is remembered for next time
    applySay(a, sayS.c); a.cur = null; save(); sheet.close(); go('workout');
    toast(plain ? 'Back to your plan' : 'Workout changed');
  },
  'say-clear'() { sayS.msg = ''; sayS.log = []; setSay(emptySay()) },
  'say-ache'() { sayS.stop = null; setSay({ ...sayS.c, sore: [...new Set([...sayS.c.sore, ...sayS.hit])] }) },
  'say-end'() {
    const a = db.active;
    a.say = { ...sayS.c, sore: [...new Set([...sayS.c.sore, ...sayS.hit])] };
    sheet.close(); act.finish(null, true);
  },
  'sore-yes'(b) { const a = db.active, c = a.say || emptySay(); applySay(a, { ...c, sore: [...new Set([...c.sore, b.dataset.j])] }); save(); render(); toast('Workout changed') },
  'sore-no'(b) { delete db.sore[b.dataset.j]; save(); render(); toast('Good to hear') },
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
    const [w] = db.workouts.splice(b.dataset.i, 1);
    // or the watch's copy would take its place; a ride with its own card stays
    for (const id of new Set([w.wid, ...watchS.items.filter(i => i.t !== 'run' && w.end && sameTime(w, i) && !db.watch.some(x => x.wid === i.id)).map(i => i.id)])) if (id) (db.gone ||= {})['a:w' + id] = Date.now();
    save(); render(); toast('Workout deleted');
  },
};

// Sliding across the bars previews each level; letting go picks it. A plain tap stays an ordinary click.
let slide = null, slid = 0;
const slideTo = (row, b) => {
  const box = row.parentElement;
  box.classList.add('sliding');
  row.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  box.querySelector('.eff-now').innerHTML = `<b>${b.dataset.t}</b><small>${esc(b.dataset.s)}</small>`;
};
const barAt = (row, x) => { const r = row.getBoundingClientRect(); return row.children[Math.min(6, Math.max(0, Math.floor((x - r.left) / r.width * 7)))] };
document.addEventListener('pointerdown', e => { const row = e.target.closest?.('.eff-row'); slide = row && e.button === 0 ? { row, was: row.querySelector('[aria-pressed=true]'), b: null, x: e.clientX } : null });
document.addEventListener('pointermove', e => {
  if (!slide || (!slide.b && Math.abs(e.clientX - slide.x) < 8)) return;
  const b = barAt(slide.row, e.clientX);
  if (b !== slide.b) { slide.b = b; slideTo(slide.row, b); navigator.vibrate?.(5) }
});
document.addEventListener('pointerup', () => {
  const s = slide; slide = null;
  if (!s?.b) return;
  slid = Date.now(); // some browsers send a click after this as well
  s.row.parentElement.classList.remove('sliding');
  if (s.b !== s.was) act[s.b.dataset.act](s.b);
});
document.addEventListener('pointercancel', () => { const s = slide; slide = null; if (s?.b) { s.row.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === s.was)); s.row.parentElement.classList.remove('sliding'); if (s.was) slideTo(s.row, s.was) } });

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b?.closest('.eff-row') && Date.now() - slid < 400) return;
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
  } else if (f.id === 'rf') {
    if (!draft.ex.length) return toast('Add at least one exercise');
    draft.name = draft.name.trim();
    draft.ex.forEach(x => { if (!x.t?.s || !x.t?.r) delete x.t });
    const i = db.routines.findIndex(r => r.id === draft.id);
    if (i < 0) db.routines.push({ ...draft, id: 'r' + Date.now() }); else db.routines[i] = draft;
    save(); go('home'); toast('Routine saved');
  } else if (f.id === 'runf') {
    saveRun(f, d);
  } else if (f.id === 'stuckf' || f.id === 'say') {
    const q = f.elements.q, t = q.value.trim();
    q.blur(); if (!t) return;
    q.value = ''; grow(q);
    if (f.id === 'say') readSay(t); else askStuck(t);
  } else if (f.id === 'acct') {
    const btns = f.querySelectorAll('button[name]'), msg = document.getElementById('acct-msg');
    btns.forEach(b => { b.disabled = true });
    msg.hidden = true;
    signIn(e.submitter?.value === 'signup' ? 'signup' : 'login', d.get('u').trim(), d.get('p')).then(err => {
      if (acct.token) { pullWatch(); sheet.close(); return toast(err || `Signed in as ${acct.username}`) }
      btns.forEach(b => { b.disabled = false });
      msg.textContent = err; msg.hidden = false;
    });
  }
});

document.addEventListener('change', e => {
  if (e.target.id !== 'snap-file' || !e.target.files[0]) return;
  const f = e.target.files[0]; e.target.value = '';
  readGym(f);
});

document.addEventListener('input', e => {
  if (e.target.id === 'rname') draft.name = e.target.value;
  if (e.target.id === 'gym-name') snapS.name = e.target.value;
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
setInterval(runTick, 500);
setInterval(coolTick, 250);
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
    // A set you are typing stays as you left it: only the timer goes away.
    if (view !== 'workout' || sheet.open) return;
    if (document.querySelector('form.log') && !document.querySelector('.eff')) document.querySelector('.rest-dock')?.remove(); else render();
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
