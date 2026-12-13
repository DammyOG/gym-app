// Your Rep account: sign-in with email and password (Firebase Authentication), and a copy of your data
// in Cloud Firestore. Rep keeps working on this phone exactly as before; the account is a copy that
// follows you to any phone. Firebase only loads once you log in, so signed out, nothing changes.
//
// In Firestore, users/{uid} holds { n, ver, saved } and users/{uid}/parts/0..n-1 hold the data as text,
// in pieces because a document can't be over 1 MiB. Every piece carries the same ver, so a read that
// lands in the middle of a save can tell and try again.
const Cloud = (() => {
  const SDK = window.REP_FIREBASE_SDK || 'https://www.gstatic.com/firebasejs/13.5.0/'; // the override is only for trying Rep against a stand-in
  const cfg = window.REP_FIREBASE;
  const ready = !!(cfg && cfg.apiKey && cfg.projectId && cfg.appId);
  const KEY = 'rep-acct'; // this phone's sign-in: { uid, email, ver, dirty, at }. Not part of your data.
  const acct = () => { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } };
  const keep = a => { try { a ? localStorage.setItem(KEY, JSON.stringify(a)) : localStorage.removeItem(KEY) } catch {} };

  let fb = null, hooks = null, timer = null, chain = Promise.resolve(), gen = 0, wired = false;
  let state = { s: 'idle', at: acct()?.at || 0, msg: '' };
  const set = (s, msg = '') => { state = { s, at: s === 'ok' ? Date.now() : state.at, msg }; hooks?.status(state) };

  function load() {
    return fb ||= Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore-lite.js'].map(f => import(SDK + f)))
      .then(([app, A, F]) => {
        const a = app.initializeApp(cfg);
        // Signed in stays signed in after Rep is closed. No pop-ups or redirects, which a Home Screen app can't come back from.
        const auth = A.initializeAuth(a, { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence] });
        return { A, F, auth, store: F.getFirestore(a) };
      })
      .catch(err => { fb = null; throw err });
  }

  // Plain words for what went wrong.
  function why(err) {
    const c = String(err?.code || '').replace(/^(auth|firestore)\//, '');
    if (!navigator.onLine || c === 'network-request-failed' || c === 'unavailable' || /Failed to fetch|import|Load failed/i.test(err?.message || ''))
      return "You're offline. Try again when you have a connection.";
    return {
      'invalid-credential': "That email and password don't match.",
      'wrong-password': "That email and password don't match.",
      'user-not-found': "There's no account with that email yet. Tap Create account.",
      'invalid-email': 'Check the email address.',
      'missing-password': 'Enter your password.',
      'email-already-in-use': 'There’s already an account with that email. Tap Log in.',
      'weak-password': 'Use at least 6 characters for your password.',
      'too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
      'user-disabled': 'This account has been turned off.',
      'operation-not-allowed': 'Email sign-in isn’t turned on in Firebase yet (setup step 3).',
      'permission-denied': 'Your account wouldn’t accept the save. Check the Firestore rules (setup step 5).',
      'unauthenticated': 'Log in again to keep saving.',
    }[c] || 'Something went wrong. Try again.';
  }

  const meta = ({ F, store }, uid) => F.doc(store, 'users', uid);
  const part = ({ F, store }, uid, i) => F.doc(store, 'users', uid, 'parts', String(i));

  async function pull(f, uid) {
    for (let tries = 0; tries < 3; tries++) {
      const m = await f.F.getDoc(meta(f, uid));
      if (!m.exists()) return null;
      const { n, ver } = m.data();
      const ps = await Promise.all(Array.from({ length: n }, (_, i) => f.F.getDoc(part(f, uid, i))));
      if (ps.every(p => p.exists() && p.data().ver === ver)) return { n, ver, data: JSON.parse(ps.map(p => p.data().d).join('')) };
    }
    throw Object.assign(new Error('changing'), { code: 'unavailable' });
  }

  async function push(f, uid, data, oldN) {
    const parts = Sync.split(JSON.stringify(data)), ver = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const b = f.F.writeBatch(f.store); // all pieces land together or not at all
    parts.forEach((d, i) => b.set(part(f, uid, i), { d, ver }));
    for (let i = parts.length; i < oldN; i++) b.delete(part(f, uid, i));
    b.set(meta(f, uid), { n: parts.length, ver, saved: data.saved || 0, app: 'Rep', v: 1 });
    await b.commit();
    return { n: parts.length, ver };
  }

  // Brings this phone and the account level: takes in anything new from the account, then saves this phone's changes.
  async function run() {
    const a = acct();
    if (!ready || !a) return;
    let f;
    try { f = await load() } catch (err) { return set(navigator.onLine ? 'error' : 'offline', why(err)) }
    if (!f.auth.currentUser) { await f.auth.authStateReady(); if (!f.auth.currentUser) return out() }
    if (!navigator.onLine) return set('offline');
    set('saving');
    const uid = f.auth.currentUser.uid, startGen = gen;
    try {
      const m = await f.F.getDoc(meta(f, uid));
      let n = m.exists() ? m.data().n : 0, data = hooks.get(), send = !m.exists() || a.dirty;
      if (m.exists() && m.data().ver !== a.ver) {
        // Something else saved since this phone last did: combine both, keeping everything.
        const r = await pull(f, uid);
        if (r) {
          n = r.n; a.ver = r.ver;
          const merged = Sync.merge(data, r.data);
          if (!Sync.same(merged, data)) { hooks.apply(merged); data = hooks.get() }
          send = !Sync.same(data, r.data);
        }
      }
      if (send) a.ver = (await push(f, uid, data, n)).ver;
      a.dirty = gen !== startGen; // changed again while this ran: go again
      a.at = Date.now();
      keep(a); set('ok');
      if (a.dirty) later(800);
    } catch (err) {
      if (err?.code === 'unauthenticated') return out();
      set(navigator.onLine ? 'error' : 'offline', why(err));
      throw err;
    }
  }
  const sync = () => (chain = chain.then(run).catch(() => {}));
  function later(ms = 2500) { clearTimeout(timer); timer = setTimeout(sync, ms) }

  function out() { keep(null); set('idle'); hooks?.signedOut?.() }

  function start() {
    if (!ready || !acct()) return;
    sync();
    if (wired) return;
    wired = true;
    document.addEventListener('visibilitychange', () => {
      if (!acct()) return;
      if (document.visibilityState === 'visible') sync(); // pick up what another phone saved
      else if (timer) { clearTimeout(timer); timer = null; sync() } // closing: send what's waiting now
    });
    addEventListener('online', () => acct() && sync());
  }

  return {
    ready,
    signedIn: () => ready && !!acct(),
    email: () => acct()?.email || '',
    state: () => state,
    // hooks: get() returns the data, apply(data) replaces it, status(state) and signedOut() keep the screen current.
    init(h) { hooks = h; start() },
    // Called after every save on this phone.
    changed() {
      const a = acct();
      if (!ready || !a) return;
      gen++;
      if (!a.dirty) { a.dirty = true; keep(a) }
      later();
    },
    sync,
    async logIn(email, pass, create) {
      const f = await load();
      const fn = create ? f.A.createUserWithEmailAndPassword : f.A.signInWithEmailAndPassword;
      const { user } = await fn(f.auth, email.trim(), pass);
      const before = hooks.get().workouts.length;
      keep({ uid: user.uid, email: user.email, dirty: true });
      start();
      await chain;
      if (state.s !== 'ok') return { saved: false, msg: state.msg };
      return { saved: true, added: hooks.get().workouts.length - before };
    },
    async reset(email) { const f = await load(); await f.A.sendPasswordResetEmail(f.auth, email.trim()) },
    async logOut() {
      clearTimeout(timer); timer = null;
      await chain;
      try { if (acct()?.dirty) await run() } catch {} // one last save, if one is waiting
      try { const f = await load(); await f.A.signOut(f.auth) } catch {}
      keep(null); set('idle');
    },
    why,
  };
})();
