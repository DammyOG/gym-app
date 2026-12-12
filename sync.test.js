// Run: node sync.test.js — checks that combining this phone's data with the account's never loses anything.
const assert = require('assert');
const Sync = require('./sync.js');

const w = (start, extra = {}) => ({ start, name: 'Push', ex: [{ id: 'Pushups', n: 'Pushups', sets: [{ w: 0, r: 10 }] }], ...extra });
const r = (id, extra = {}) => ({ id, name: id, days: [1], ex: [], ...extra });

// First sign-in: the account is empty, so the phone's data goes up as it is.
{
  const phone = { workouts: [w('2026-12-01T10:00:00Z')], routines: [r('r1')], custom: [], active: null, restSec: 120, saved: 5 };
  const m = Sync.merge(phone, null);
  assert(Sync.same(m, phone), 'phone data changed when the account was empty');
}

// A phone that's never been used picks up the account's data, settings included.
{
  const account = { workouts: [w('2026-12-01T10:00:00Z')], routines: [r('r1')], custom: [{ id: 'custom-1', n: 'Sled' }], profile: { exp: 'mid' }, restSec: 75, saved: 9 };
  const fresh = { workouts: [], active: null, custom: [], routines: [] };
  const m = Sync.merge(fresh, account);
  assert.deepStrictEqual(m.workouts, account.workouts);
  assert.deepStrictEqual(m.routines, account.routines);
  assert.deepStrictEqual(m.custom, account.custom);
  assert.deepStrictEqual(m.profile, account.profile);
  assert.strictEqual(m.restSec, 75);
}

// Both sides have different data: everything from both is kept, newest workout first.
{
  const phone = { workouts: [w('2026-12-10T10:00:00Z'), w('2026-12-03T10:00:00Z')], routines: [r('r1')], custom: [{ id: 'custom-1', n: 'Sled' }], restSec: 90, saved: 20 };
  const account = { workouts: [w('2026-12-05T10:00:00Z')], routines: [r('r2')], custom: [{ id: 'custom-2', n: 'Rope' }], restSec: 60, profile: { exp: 'new' }, saved: 10 };
  const m = Sync.merge(phone, account);
  assert.deepStrictEqual(m.workouts.map(x => x.start), ['2026-12-10T10:00:00Z', '2026-12-05T10:00:00Z', '2026-12-03T10:00:00Z']);
  assert.deepStrictEqual(m.routines.map(x => x.id), ['r1', 'r2']);
  assert.deepStrictEqual(m.custom.map(x => x.id), ['custom-1', 'custom-2']);
  assert.strictEqual(m.restSec, 90, 'newer copy should decide settings');
  assert.deepStrictEqual(m.profile, { exp: 'new' }, 'a setting only the older copy has is kept');
  assert.strictEqual(m.saved, 20);
  // Merging the other way round gives the same data.
  assert(Sync.same(m, Sync.merge(account, phone)), 'merge depends on argument order');
}

// Deleting on one phone is not undone by the other copy.
{
  const d = { workouts: [w('2026-12-01T10:00:00Z'), w('2026-12-02T10:00:00Z')], routines: [r('r1'), r('r2')], custom: [] };
  let seen = Sync.track(d);
  const account = structuredClone(d); account.saved = 1;
  d.workouts.splice(0, 1); d.routines = d.routines.filter(x => x.id !== 'r2');
  seen = Sync.track(d, seen, 100); d.saved = 100;
  assert(d.gone['w:2026-12-01T10:00:00Z'] && d.gone['r:r2'], 'deletions not recorded');
  const m = Sync.merge(account, d, 200);
  assert.deepStrictEqual(m.workouts.map(x => x.start), ['2026-12-02T10:00:00Z']);
  assert.deepStrictEqual(m.routines.map(x => x.id), ['r1']);
  // And the deletion travels on, so a third copy drops them too.
  const third = { ...structuredClone(account), saved: 300 };
  const m2 = Sync.merge(third, m, 400);
  assert.deepStrictEqual(m2.workouts.map(x => x.start), ['2026-12-02T10:00:00Z']);
}

// An edit made on the older copy (a check-in) survives when the other copy was saved later for something else.
{
  const base = { workouts: [w('2026-12-01T10:00:00Z')], routines: [r('r1')], custom: [] };
  const a = structuredClone(base), b = structuredClone(base);
  let sa = Sync.track(a), sb = Sync.track(b);
  a.workouts[0].feel = 'hard'; sa = Sync.track(a, sa, 100); a.saved = 100;
  b.routines[0].name = 'Upper'; sb = Sync.track(b, sb, 200); b.saved = 200;
  const m = Sync.merge(a, b, 300);
  assert.strictEqual(m.workouts[0].feel, 'hard', 'check-in from the older copy was lost');
  assert.strictEqual(m.routines[0].name, 'Upper', 'routine rename from the newer copy was lost');
}

// Nothing changed: tracking twice leaves items alone, and no time gets stamped.
{
  const d = { workouts: [w('2026-12-01T10:00:00Z')], routines: [r('r1')], custom: [] };
  const s1 = Sync.track(d), s2 = Sync.track(d, s1, 50);
  assert(!d.workouts[0].u && !d.routines[0].u && !d.gone, 'unchanged items were stamped');
  assert.strictEqual(s2.size, 2);
}

// A quiz finished on the newer copy doesn't come back from the older one.
{
  const older = { workouts: [], routines: [], custom: [], quiz: { step: 3 }, saved: 1 };
  const newer = { workouts: [], routines: [r('r1')], custom: [], saved: 2 };
  assert.strictEqual(Sync.merge(older, newer).quiz, undefined);
}

// Old deletions are let go after a year or so.
{
  const a = { workouts: [], routines: [], custom: [], gone: { 'w:x': 1 }, saved: 1 };
  assert.strictEqual(Sync.merge(a, {}, 1 + 401 * 864e5).gone, undefined);
}

// Splitting into pieces gives back exactly the same text, including emoji and accents.
{
  const big = JSON.stringify({ workouts: Array.from({ length: 3000 }, (_, i) => w(new Date(1.7e12 + i * 864e5).toISOString(), { name: `Día ${i} 💪` })) });
  const parts = Sync.split(big);
  assert(parts.length > 1, 'big data should need several pieces');
  assert(parts.every(p => new TextEncoder().encode(p).length < 1048000), 'a piece is over Firestore’s 1 MiB limit');
  assert.strictEqual(parts.join(''), big);
  assert.deepStrictEqual(Sync.split(''), ['']);
  const emoji = '💪'.repeat(10);
  for (let n = 1; n < 6; n++) {
    const p = Sync.split(emoji, n);
    assert.strictEqual(p.join(''), emoji);
    assert(p.every(x => !/[\ud800-\udbff]$/.test(x)), `split ${n} cut an emoji in half`);
  }
}

console.log('sync ok');
