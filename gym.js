// Snap the gym: what a place has, from one photo (read by Claude on the server) or a few taps,
// and which exercises that allows. Pure functions, so gym.test.js can run them in Node.
if (typeof module !== 'undefined') Object.assign(globalThis, require('./plan.js'), require('./coach.js'));

// [key, name, group]. The server's list (ITEMS in server/ai.mjs) uses the same keys.
const GYM_ITEMS = [
  ['db', 'Dumbbells', 'Weights'], ['kb', 'Kettlebells', 'Weights'], ['bar', 'Barbell and rack', 'Weights'], ['ez', 'Curl bar', 'Weights'], ['smith', 'Smith machine', 'Weights'],
  ['bench', 'Flat bench', 'Benches and bars'], ['incline', 'Adjustable bench', 'Benches and bars'], ['pullbar', 'Pull-up bar', 'Benches and bars'], ['dip', 'Dip bars', 'Benches and bars'],
  ['cable', 'Cable machine', 'Machines'], ['pulldown', 'Lat pulldown', 'Machines'], ['row', 'Seated row', 'Machines'], ['chestpress', 'Chest press', 'Machines'], ['shoulderpress', 'Shoulder press', 'Machines'], ['pecdeck', 'Chest fly machine', 'Machines'],
  ['legpress', 'Leg press', 'Machines'], ['legext', 'Leg extension', 'Machines'], ['legcurl', 'Leg curl', 'Machines'], ['hack', 'Hack squat', 'Machines'], ['calf', 'Calf raise', 'Machines'],
  ['bike', 'Bike', 'Cardio'], ['rower', 'Rowing machine', 'Cardio'], ['elliptical', 'Elliptical', 'Cardio'], ['stairs', 'Stair climber', 'Cardio'], ['treadmill', 'Treadmill', 'Cardio'],
];
const GYM_NAME = Object.fromEntries(GYM_ITEMS);
const FLAT = ['bench', 'incline']; // an adjustable bench also works flat

// What an exercise needs, as a list where each entry is a choice: [['bar'], ['bench', 'incline']] = a barbell and either bench.
// null = a machine Rep can't place, so it is never offered from a photo.
const MACHINE = [[/smith/i, 'smith'], [/hack squat/i, 'hack'], [/leg press/i, 'legpress'], [/leg curl|glute.?ham/i, 'legcurl'], [/leg extension/i, 'legext'], [/calf/i, 'calf'],
  [/shoulder|military/i, 'shoulderpress'], [/butterfly|reverse machine|pec deck|machine fly/i, 'pecdeck'], [/bench press|chest press/i, 'chestpress'], [/lying t-bar|machine row|leverage.*row/i, 'row'],
  [/bicycling|bike/i, 'bike'], [/rowing/i, 'rower'], [/elliptical/i, 'elliptical'], [/stair|step mill/i, 'stairs'], [/treadmill|jogging|running|walking, tread/i, 'treadmill']];
function itemsFor(e, id = e?.id) {
  const k = kindOf(e), n = e?.n || '', need = needOf(id, e?.s), out = [];
  if (k === 'bar') out.push(['bar']);
  else if (k === 'ez') out.push(['ez', 'bar']);
  else if (k === 'db') out.push(['db']);
  else if (k === 'kb') out.push(['kb', 'db']);
  else if (k === 'cable') out.push(/pulldown/i.test(n) ? ['pulldown', 'cable'] : /seated.*row/i.test(n) ? ['row', 'cable'] : ['cable']);
  else if (k === 'machine') { const m = MACHINE.find(([re]) => re.test(n))?.[1]; if (!m) return null; out.push([m]); if (m !== 'smith') return out }
  if (need === 'bar') out.push(['pullbar']);
  else if (need === 'dip') out.push(['dip']);
  else if (need === 'incline') out.push(['incline']);
  else if (need === 'bench' || /hip thrust/i.test(n)) out.push(FLAT);
  return out;
}
// Why it can't be done with these items ("No cable machine here"), or '' when it can.
function missing(e, id, have) {
  const need = itemsFor(e, id);
  if (!need) return 'Needs a machine that is not here';
  const gap = need.find(any => !any.some(i => have.includes(i)));
  if (!gap) return '';
  const n = GYM_NAME[gap[0]].toLowerCase();
  return `No ${n === 'barbell and rack' ? 'barbell' : n} here`;
}
const cleanHave = v => GYM_ITEMS.map(x => x[0]).filter(k => Array.isArray(v) && v.includes(k));

// What Claude saw, checked: items it is sure of, items to ask about, and where they are in the photo (percent).
function cleanGym(o) {
  const pct = v => (typeof v === 'number' && v >= 0 && v <= 100 ? Math.min(94, Math.max(6, v)) : null), seen = new Map();
  for (const x of Array.isArray(o?.items) ? o.items.slice(0, 40) : []) {
    if (!Object.hasOwn(GYM_NAME, String(x?.id))) continue;
    const old = seen.get(x.id), sure = x.sure !== false;
    if (old && (old.sure || !sure)) continue;
    const px = pct(x.x), py = pct(x.y);
    seen.set(x.id, { id: x.id, sure, ...(px != null && py != null ? { x: px, y: py } : {}) });
  }
  const m = o?.dbMax, out = { items: [...seen.values()] };
  if (seen.has('db') && Number.isFinite(m) && m >= 5 && m <= 200) out.dbMax = Math.max(5, Math.round(m / 5) * 5);
  return out;
}
// A short line about a place: "Dumbbells to 50, bench, cables and 3 more".
function gymLine(have, dbMax) {
  const n = cleanHave(have).filter(k => !['treadmill', 'bike', 'elliptical', 'stairs', 'rower'].includes(k)).map(k => (k === 'db' && dbMax ? `Dumbbells to ${dbMax}` : GYM_NAME[k]));
  const s = n.map((t, i) => (i ? t.toLowerCase() : t));
  return !s.length ? 'Bodyweight only' : s.length > 3 ? `${s.slice(0, 3).join(', ')} and ${s.length - 3} more` : s.length > 1 ? `${s.slice(0, -1).join(', ')} and ${s.at(-1)}` : s[0];
}

if (typeof module !== 'undefined') module.exports = { GYM_ITEMS, GYM_NAME, itemsFor, missing, cleanHave, cleanGym, gymLine };
