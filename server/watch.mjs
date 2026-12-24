// Workouts from an Apple Watch, sent by a shortcut on the person's iPhone. See WATCH.md for the shortcut.
// The shortcut can only paste values into text, and how it writes a date, a distance or a duration depends on the
// phone's settings. So each workout is one line of "name=value|name=value", and this file reads whatever turns up.
// Pure functions, no storage: server.mjs keeps the results.

export const MAX_LINES = 40;
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u00a0\u202f]+/g, ' ').trim().slice(0, max);

// "1,234.5" and "1.234,5" and "3,2" all as numbers. null when there is none.
export function num(txt) {
  const m = /-?\d[\d.,\u2019' ]*/.exec(String(txt ?? ''));
  if (!m) return null;
  let s = m[0].replace(/[\u2019' ]/g, '').replace(/[.,]+$/, '');
  const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Only a date with its own time zone is certain, which is what the shortcut's ISO 8601 setting gives.
export function when(txt) {
  const s = str(txt, 60);
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return null;
  const t = Date.parse(s.replace(' ', 'T').replace(/\s+/g, '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(t) ? null : t;
}

const TYPES = [
  ['run', /\brun(ning)?\b|treadmill|jog/i], ['lift', /strength|weight ?lift|functional|core training|cross ?training/i], ['soccer', /soccer|football(?!.*american)/i],
];
export const typeOf = (name) => (/american football/i.test(name) ? 'other' : TYPES.find(([, re]) => re.test(name))?.[0] || 'other');

// Seconds, from "24:30", "0:24:30", "24 min", "1 hr 4 min" or a bare number, never longer than the workout itself.
export function duration(txt, span) {
  const s = str(txt, 40), c = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?$/.exec(s);
  let sec = null;
  if (c) sec = (+c[1] || 0) * 3600 + +c[2] * 60 + +c[3];
  else if (/[a-z]/i.test(s)) {
    const part = (re) => { const m = re.exec(s); return m ? num(m[1]) || 0 : 0; };
    sec = part(/([\d.,]+)\s*h/i) * 3600 + part(/([\d.,]+)\s*m(?!s)/i) * 60 + part(/([\d.,]+)\s*s/i);
  } else {
    // No unit: seconds, minutes or hours, whichever comes closest to the workout without passing it.
    const n = num(s);
    if (n > 0) sec = [n, n * 60, n * 3600].filter((x) => x <= span * 1.02 + 1).sort((a, b) => b - a)[0] ?? null;
  }
  return sec > 0 && sec <= span * 1.02 + 60 && sec >= span * 0.2 ? Math.round(sec) : Math.round(span);
}

const MI = { mi: 1, km: 0.621371, m: 0.000621371 };
// Miles. With no unit, the one that makes a sensible pace: 4 to 30 minutes a mile.
export function miles(txt, sec) {
  const s = str(txt, 40), n = num(s);
  if (!(n > 0)) return null;
  const u = /\b(km|kilom)/i.test(s) || /\dkm/i.test(s) ? 'km' : /mi/i.test(s) ? 'mi' : /\d\s*m\b|met(er|re)/i.test(s) ? 'm' : null;
  const ok = (mi) => mi > 0.05 && mi < 100 && sec / mi > 200 && sec / mi < 2400;
  if (u) { const mi = n * MI[u]; return mi > 0.05 && mi < 100 ? +mi.toFixed(3) : null; }
  const mi = [n, n * MI.km, n * MI.m].find((x) => ok(x) && sec / x >= 240 && sec / x <= 1800);
  return mi ? +mi.toFixed(3) : null;
}

const beats = (txt) => { const n = num(txt); return n >= 30 && n <= 240 ? Math.round(n) : null; };

/**
 * What the shortcut sent, as clean workouts. text: one workout per line, or a list of such lines.
 * Returns { items, bad } where bad is why the first unreadable line failed: 'date', 'empty' or null.
 */
export function readWorkouts(text, now = Date.now()) {
  const items = [], lines = (Array.isArray(text) ? text.join('\n') : String(text ?? '')).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, MAX_LINES);
  let bad = lines.length ? null : 'empty';
  for (const line of lines) {
    const f = {};
    for (const part of line.split('|')) { const i = part.indexOf('='); if (i > 0) f[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim(); }
    const name = str(f.type, 40), start = when(f.start), end = when(f.end);
    if (start == null || end == null) { bad ||= 'date'; continue; }
    const span = (end - start) / 1000;
    if (span < 60 || span > 12 * 3600 || start > now + 3600e3 || start < now - 400 * 86400e3) continue;
    const t = typeOf(name), sec = duration(f.time, span), mi = t === 'run' ? miles(f.miles, sec) : null, kcal = num(f.kcal), hr = beats(f.hr), max = beats(f.max);
    items.push({ id: `${new Date(start).toISOString()} ${t}`, t, name: name || 'Workout', start: new Date(start).toISOString(), end: new Date(end).toISOString(), sec,
      ...(mi ? { mi } : {}), ...(kcal > 0 && kcal < 10000 ? { kcal: Math.round(/kj/i.test(f.kcal) ? kcal / 4.184 : kcal) } : {}),
      ...(hr ? { hr } : {}), ...(max && max >= (hr || 0) ? { max } : {}) });
  }
  return { items, bad };
}

// The answer the shortcut shows as a notification.
export function sayWorkouts({ items, bad }, fresh) {
  if (items.length) return fresh ? `Rep got ${fresh} new ${fresh === 1 ? 'workout' : 'workouts'}.` : 'Rep is up to date.';
  return bad === 'date' ? "Rep couldn't read the dates. Set both dates in the shortcut to ISO 8601, with time."
    : 'No workouts arrived. Check that the shortcut may read Health, and that your iPhone is unlocked.';
}
