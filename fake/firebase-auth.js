// Stand-in for Firebase Auth, kept in localStorage. Test only.
const wait = () => new Promise(r => setTimeout(r, 500));
const users = () => JSON.parse(localStorage.getItem('fake-users') || '{}');
const err = code => Object.assign(new Error(code), { code: 'auth/' + code });
export const indexedDBLocalPersistence = 'idb', browserLocalPersistence = 'local';
export function initializeAuth() {
  const s = JSON.parse(localStorage.getItem('fake-session') || 'null');
  return { currentUser: s, authStateReady: () => Promise.resolve() };
}
function begin(auth, u) { auth.currentUser = u; localStorage.setItem('fake-session', JSON.stringify(u)); return { user: u } }
export async function createUserWithEmailAndPassword(auth, email, pass) {
  await wait();
  if (!/@/.test(email)) throw err('invalid-email');
  if (pass.length < 6) throw err('weak-password');
  const all = users();
  if (all[email]) throw err('email-already-in-use');
  all[email] = { uid: 'u' + Date.now(), pass }; localStorage.setItem('fake-users', JSON.stringify(all));
  return begin(auth, { uid: all[email].uid, email });
}
export async function signInWithEmailAndPassword(auth, email, pass) {
  await wait();
  const u = users()[email];
  if (!u || u.pass !== pass) throw err('invalid-credential');
  return begin(auth, { uid: u.uid, email });
}
export async function sendPasswordResetEmail() { await wait() }
export async function signOut(auth) { auth.currentUser = null; localStorage.removeItem('fake-session') }
