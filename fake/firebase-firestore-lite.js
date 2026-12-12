// Stand-in for Firestore Lite, kept in localStorage, with the same rule as the real setup:
// only the signed-in person can read or write users/{their uid}/... Test only.
const wait = () => new Promise(r => setTimeout(r, 300));
const all = () => JSON.parse(localStorage.getItem('fake-fs') || '{}');
const me = () => JSON.parse(localStorage.getItem('fake-session') || 'null')?.uid;
const check = path => { if (path.split('/')[1] !== me()) throw Object.assign(new Error('denied'), { code: 'permission-denied' }) };
export const getFirestore = () => ({});
export const doc = (store, ...p) => ({ path: p.join('/') });
export async function getDoc(ref) {
  await wait(); check(ref.path);
  const d = all()[ref.path];
  return { exists: () => d !== undefined, data: () => structuredClone(d) };
}
export function writeBatch() {
  const ops = [];
  return {
    set(ref, data) { ops.push([ref.path, structuredClone(data)]) },
    delete(ref) { ops.push([ref.path, undefined]) },
    async commit() {
      await wait();
      for (const [p, d] of ops) { check(p); if (d !== undefined && new TextEncoder().encode(JSON.stringify(d)).length > 1048487) throw Object.assign(new Error('too big'), { code: 'invalid-argument' }) }
      const s = all();
      for (const [p, d] of ops) d === undefined ? delete s[p] : (s[p] = d);
      localStorage.setItem('fake-fs', JSON.stringify(s));
    },
  };
}
