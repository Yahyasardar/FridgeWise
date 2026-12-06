// A small in-memory stand-in for the Firebase Admin SDK (Firestore + Auth), so
// the server code in api/ can be tested with no emulator, no Java and no
// internet. It only supports what the FridgeWise API files actually use.
//
// Used by tests/api/*.test.js through vi.mock (see those files).

const AUTO = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const autoId = () => Array.from({ length: 20 }, () => AUTO[Math.floor(Math.random() * AUTO.length)]).join('');

// ---------- field values (stand-ins for FieldValue.*) ----------
export const FieldValue = {
  serverTimestamp: () => ({ __fv: 'serverTimestamp' }),
  arrayUnion: (...vals) => ({ __fv: 'arrayUnion', vals }),
  arrayRemove: (...vals) => ({ __fv: 'arrayRemove', vals }),
  increment: (n) => ({ __fv: 'increment', n }),
  delete: () => ({ __fv: 'delete' })
};
const isFv = (v) => v && typeof v === 'object' && typeof v.__fv === 'string';
const clone = (v) => (v instanceof Date ? new Date(v.getTime()) : Array.isArray(v) ? v.map(clone)
  : v && typeof v === 'object' && !isFv(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v);

function resolve(prev, v) {
  if (!isFv(v)) return clone(v);
  if (v.__fv === 'serverTimestamp') return new Date();
  if (v.__fv === 'increment') return (Number(prev) || 0) + v.n;
  if (v.__fv === 'arrayUnion') { const a = Array.isArray(prev) ? [...prev] : []; for (const x of v.vals) if (!a.includes(x)) a.push(x); return a; }
  if (v.__fv === 'arrayRemove') return (Array.isArray(prev) ? prev : []).filter((x) => !v.vals.includes(x));
  return undefined;
}

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {}; o = o[k]; }
  const last = keys[keys.length - 1];
  const next = resolve(o[last], value);
  if (isFv(value) && value.__fv === 'delete') delete o[last]; else o[last] = next;
}
function applyData(prev, data) {
  const out = {};
  for (const [k, v] of Object.entries(data)) { if (!(isFv(v) && v.__fv === 'delete')) out[k] = resolve(prev && prev[k], v); }
  return out;
}

export function makeFirestore() {
  const store = new Map(); // 'a/b/c' -> data

  const snapOf = (ref) => {
    const has = store.has(ref.path);
    const data = has ? store.get(ref.path) : undefined;
    return {
      id: ref.id, ref, exists: has,
      data: () => (has ? clone(data) : undefined),
      get: (f) => (has ? getPath(data, f) : undefined)
    };
  };

  // ----- writes (applied straight away, or buffered in a transaction/batch) -----
  const ops = {
    set(path, data, opts) {
      if (opts && opts.merge && store.has(path)) {
        const cur = store.get(path);
        const merged = { ...cur };
        for (const [k, v] of Object.entries(data)) {
          if (isFv(v) && v.__fv === 'delete') delete merged[k]; else merged[k] = resolve(cur[k], v);
        }
        store.set(path, merged);
      } else store.set(path, applyData(null, data));
    },
    create(path, data) {
      if (store.has(path)) { const e = new Error('ALREADY_EXISTS'); e.code = 6; throw e; }
      store.set(path, applyData(null, data));
    },
    update(path, data) {
      if (!store.has(path)) { const e = new Error('NOT_FOUND'); e.code = 5; throw e; }
      const cur = clone(store.get(path));
      for (const [k, v] of Object.entries(data)) setPath(cur, k, v);
      store.set(path, cur);
    },
    delete(path) { store.delete(path); }
  };

  const docRef = (path) => {
    const parts = path.split('/');
    const ref = {
      id: parts[parts.length - 1], path,
      get parent() { return colRef(parts.slice(0, -1).join('/')); },
      async get() { return snapOf(ref); },
      async set(d, o) { ops.set(path, d, o); },
      async create(d) { ops.create(path, d); },
      async update(d) { ops.update(path, d); },
      async delete() { ops.delete(path); },
      collection: (name) => colRef(`${path}/${name}`)
    };
    return ref;
  };

  const listDocs = (colPath) => [...store.keys()]
    .filter((p) => p.startsWith(colPath + '/') && !p.slice(colPath.length + 1).includes('/'))
    .map((p) => docRef(p));

  function query(colPath, filters = [], order = null, max = null) {
    const q = {
      where: (field, op, value) => query(colPath, [...filters, { field, op, value }], order, max),
      orderBy: (field, dir = 'asc') => query(colPath, filters, { field, dir }, max),
      limit: (n) => query(colPath, filters, order, n),
      select: () => q,
      count: () => ({ get: async () => ({ data: () => ({ count: run().length }) }) }),
      async get() { const docs = run(); return { docs, size: docs.length, empty: !docs.length }; }
    };
    function run() {
      let snaps = listDocs(colPath).map(snapOf);
      for (const f of filters) {
        snaps = snaps.filter((s) => {
          const v = s.get(f.field);
          if (f.op === '==') return v === f.value;
          if (f.op === 'array-contains') return Array.isArray(v) && v.includes(f.value);
          throw new Error('fake db: unsupported operator ' + f.op);
        });
      }
      if (order) {
        const key = (s) => { const v = s.get(order.field); return v instanceof Date ? v.getTime() : v; };
        snaps.sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * (order.dir === 'desc' ? -1 : 1));
      }
      if (max != null) snaps = snaps.slice(0, max);
      return snaps;
    }
    return q;
  }

  function colRef(path) {
    return {
      path,
      doc: (id) => docRef(`${path}/${id || autoId()}`),
      add: async (d) => { const r = docRef(`${path}/${autoId()}`); ops.set(r.path, d); return r; },
      ...query(path)
    };
  }

  const fake = {
    _store: store,
    collection: colRef,
    doc: docRef,
    batch() {
      const list = [];
      const b = {
        set: (ref, d, o) => { list.push(() => ops.set(ref.path, d, o)); return b; },
        update: (ref, d) => { list.push(() => ops.update(ref.path, d)); return b; },
        delete: (ref) => { list.push(() => ops.delete(ref.path)); return b; },
        create: (ref, d) => { list.push(() => ops.create(ref.path, d)); return b; },
        commit: async () => { list.forEach((f) => f()); }
      };
      return b;
    },
    // Writes are buffered and only applied if the callback finishes, like a real transaction.
    async runTransaction(fn) {
      const list = [];
      const tx = {
        get: async (x) => (typeof x.update === 'function' ? snapOf(x) : x.get()),
        set: (ref, d, o) => { list.push(() => ops.set(ref.path, d, o)); },
        create: (ref, d) => { list.push(() => ops.create(ref.path, d)); },
        update: (ref, d) => { list.push(() => ops.update(ref.path, d)); },
        delete: (ref) => { list.push(() => ops.delete(ref.path)); }
      };
      const result = await fn(tx);
      list.forEach((f) => f());
      return result;
    },
    async recursiveDelete(ref) {
      for (const p of [...store.keys()]) if (p === ref.path || p.startsWith(ref.path + '/')) store.delete(p);
    },
    // test helpers
    seed(path, data) { store.set(path, applyData(null, data)); },
    read(path) { return store.has(path) ? clone(store.get(path)) : undefined; },
    has(path) { return store.has(path); },
    list(colPath) { return listDocs(colPath).map((r) => ({ id: r.id, ...clone(store.get(r.path)) })); },
    reset() { store.clear(); }
  };
  return fake;
}

// ---------- Auth ----------
export function makeAuth() {
  const users = new Map();        // uid -> { uid, email, password, emailVerified }
  const tokens = new Map();       // token string -> claims
  const calls = { updateUser: [], revoke: [] };
  const auth = {
    _users: users, _calls: calls,
    addUser(u) { users.set(u.uid, { emailVerified: false, ...u }); return users.get(u.uid); },
    // makes a fake ID token for a user: returns the string to put in "Authorization: Bearer ..."
    tokenFor(uid, extra = {}) {
      const u = users.get(uid);
      const str = `tok-${uid}-${tokens.size}`;
      tokens.set(str, { uid, email: u && u.email, email_verified: !!(u && u.emailVerified), ...extra });
      return str;
    },
    async getUserByEmail(email) {
      const u = [...users.values()].find((x) => x.email === email);
      if (!u) { const e = new Error('no user'); e.code = 'auth/user-not-found'; throw e; }
      return u;
    },
    async updateUser(uid, props) { calls.updateUser.push({ uid, ...props }); Object.assign(users.get(uid), props); },
    async revokeRefreshTokens(uid) { calls.revoke.push(uid); },
    async verifyIdToken(t) { if (!tokens.has(t)) throw new Error('bad token'); return tokens.get(t); }
  };
  return auth;
}
