// Epic 6: what the shopping-list screens write (src/lib/groceryStore.js). Firestore is recorded, not real.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ commits: [], sets: [] }));
vi.mock('../../src/firebase', () => ({ db: {} }));
vi.mock('../../src/lib/sync', () => ({ queued: (p) => p }));
vi.mock('../../src/lib/reminders', () => ({ stockChanged: vi.fn() }));
vi.mock('firebase/firestore', () => {
  let n = 0;
  return {
    collection: (_d, ...s) => ({ path: s.join('/'), isCol: true }),
    doc: (a, ...s) => (a && a.isCol ? { id: s[0] || `auto${++n}`, path: `${a.path}/${s[0] || `auto${n}`}` } : { id: s[s.length - 1], path: s.join('/') }),
    getDoc: async () => ({ exists: () => false }),
    setDoc: async (ref, data) => { h.sets.push({ path: ref.path, data }); },
    updateDoc: async () => {}, deleteDoc: async () => {}, deleteField: () => '__delete__',
    increment: (v) => ({ __inc: v }), serverTimestamp: () => '__ts__',
    limit: () => ({}), orderBy: () => ({}), query: (...a) => a[0], onSnapshot: () => () => {},
    writeBatch: () => { const ops = []; return { set: (r, d) => ops.push({ op: 'set', path: r.path, data: d }), update: (r, d) => ops.push({ op: 'update', path: r.path, data: d }), delete: (r) => ops.push({ op: 'delete', path: r.path }), commit: async () => { h.commits.push(ops); } }; }
  };
});

const store = await import('../../src/lib/groceryStore.js');
const { todayISO } = await import('../../src/lib/dates.js');
const user = { uid: 'u1', displayName: 'Huzaifa' };
const profile = { name: 'Huzaifa Khan' };
const shared = { id: 'K1', type: 'shared', locations: ['Fridge', 'Pantry', 'Cupboard'], memberIds: ['u1'] };
const priv = { ...shared, type: 'private' };
const kScope = { kind: 'kitchen', id: 'K1' };
const uScope = { kind: 'user', id: 'u1' };

beforeEach(() => { h.commits.length = 0; h.sets.length = 0; });

describe('FR6.1 Adding to the lists', () => {
  it('TC-393 adding to the shared list writes under the kitchen', () => {
    store.addToList(kScope, user, profile, { name: 'Oil' });
    expect(h.sets[0].path).toMatch(/^kitchens\/K1\/grocery\//);
    expect(h.sets[0].data).toMatchObject({ name: 'Oil', checked: false, addedBy: 'u1', addedByName: 'Huzaifa Khan' });
  });
  it('TC-394 / TC-395 the personal list is stored under the person, not the kitchen', () => {
    store.addToList(uScope, user, profile, { name: 'Face wash' });
    expect(h.sets[0].path).toMatch(/^users\/u1\/grocery\//);
  });
  it('TC-396 an amount and note are saved: 2 kg for aloo gosht', () => {
    store.addToList(kScope, user, profile, { name: 'Beef', amount: 2000, unit: 'g', note: 'for aloo gosht' });
    expect(h.sets[0].data).toMatchObject({ amount: 2000, unit: 'g', note: 'for aloo gosht' });
  });
  it('TC-397 priority is saved', () => { store.addToList(kScope, user, profile, { name: 'Milk', priority: true }); expect(h.sets[0].data.priority).toBe(true); });
  it('TC-402 a note over 200 characters is cut at 200', () => { store.addToList(kScope, user, profile, { name: 'Milk', note: 'n'.repeat(210) }); expect(h.sets[0].data.note).toHaveLength(200); });
  it('TC-403 a negative amount is saved as 0, never negative', () => { store.addToList(kScope, user, profile, { name: 'Milk', amount: -2, unit: 'ml' }); expect(h.sets[0].data.amount).toBe(0); });
  it('TC-396 (extra) no amount means no unit either', () => { store.addToList(kScope, user, profile, { name: 'Oil' }); expect(h.sets[0].data).toMatchObject({ amount: null, unit: null }); });
  it('TC-393 (extra) the name is tidied and cut at 60 characters, and a catalogue id is found', () => {
    store.addToList(kScope, user, profile, { name: '  Milk  ' });
    expect(h.sets[0].data).toMatchObject({ name: 'Milk', nameKey: 'milk', catalogId: 'milk' });
    store.addToList(kScope, user, profile, { name: 'N'.repeat(80) });
    expect(h.sets[1].data.name).toHaveLength(60);
  });
  it('TC-398 / TC-399 catalogFor finds an entry by id or by name', () => {
    expect(store.catalogFor('Eggs')).toMatchObject({ id: 'eggs' });
    expect(store.catalogFor('x', 'milk')).toMatchObject({ id: 'milk' });
    expect(store.catalogFor('Homemade chutney')).toBeNull();
  });
});

describe('FR6.5 Check off and add to the kitchen', () => {
  const entry = (o) => ({ id: 'e1', name: 'Milk', catalogId: 'milk', ...o });
  const itemOps = () => h.commits[0].filter((o) => o.path.startsWith('kitchens/K1/items/'));
  it('TC-429 / TC-430 the basket is added with the usual spot, unit and shelf life, then leaves the list', async () => {
    await store.addBasketToKitchen(shared, user, profile, kScope, [entry(), entry({ id: 'e2', name: 'Eggs', catalogId: 'eggs' })]);
    const [milk, eggs] = itemOps().map((o) => o.data);
    expect(milk).toMatchObject({ name: 'Milk', location: 'Fridge', unit: 'ml', amount: 1000, expiry: todayISO(7) });
    expect(eggs).toMatchObject({ name: 'Eggs', location: 'Fridge', unit: 'pieces', amount: 12, expiry: todayISO(21) });
    const clear = h.commits[1];
    expect(clear.map((o) => o.op)).toEqual(['delete', 'delete']);
    expect(clear.map((o) => o.path)).toEqual(['kitchens/K1/grocery/e1', 'kitchens/K1/grocery/e2']);
  });
  it('TC-429 (extra) what was on the list is kept: 1500 g stays grams, never pieces', async () => {
    await store.addBasketToKitchen(shared, user, profile, kScope, [entry({ name: 'Rice', catalogId: 'rice', amount: 1500, unit: 'g' })]);
    expect(itemOps()[0].data).toMatchObject({ amount: 1500, unit: 'g' });
  });
  it('TC-429 (extra) an item not in the catalogue is added as 1 piece in the Fridge', async () => {
    await store.addBasketToKitchen(shared, user, profile, kScope, [entry({ name: 'Homemade chutney', catalogId: null })]);
    expect(itemOps()[0].data).toMatchObject({ name: 'Homemade chutney', amount: 1, unit: 'pieces', location: 'Fridge', expiry: null });
  });
  it('TC-436 from the personal list, items are the person\'s own (not shared); from the shared list in a shared kitchen they are shared', async () => {
    await store.addBasketToKitchen(shared, user, profile, uScope, [entry()]);
    expect(itemOps()[0].data.shared).toBe(false);
    h.commits.length = 0;
    await store.addBasketToKitchen(shared, user, profile, kScope, [entry()]);
    expect(itemOps()[0].data.shared).toBe(true);
    h.commits.length = 0;
    await store.addBasketToKitchen(priv, user, profile, kScope, [entry()]);
    expect(itemOps()[0].data.shared).toBe(false);
  });
  it('TC-305 (grocery) each item added from the basket is logged as "added"', async () => {
    await store.addBasketToKitchen(shared, user, profile, kScope, [entry(), entry({ id: 'e2', name: 'Eggs', catalogId: 'eggs' })]);
    expect(h.commits[0].filter((o) => o.path.startsWith('kitchens/K1/activity/') && o.data.type === 'item-added')).toHaveLength(2);
  });
  it('TC-431 removing one entry only deletes that entry (clearChecked deletes the ticked ones)', async () => {
    await store.clearChecked(kScope, [{ id: 'a' }, { id: 'b' }]);
    expect(h.commits[0].map((o) => o.path)).toEqual(['kitchens/K1/grocery/a', 'kitchens/K1/grocery/b']);
  });
});

describe('FR3.19 / FR6.4 Staples written to the list', () => {
  const stockRow = { id: 'cooking-oil', nameKey: 'cooking oil', name: 'Cooking oil' };
  it('TC-417 / TC-425 a low staple is added with one fixed id and the reason "Staple · running low"', () => {
    store.syncStaples(shared, user, profile, { add: [{ stock: stockRow, state: 'low', existing: null }], reset: [] });
    const ops = h.commits[0];
    const add = ops.find((o) => o.path === 'kitchens/K1/grocery/staple-cooking-oil');
    expect(add.data).toMatchObject({ name: 'Cooking oil', auto: 'staple', reason: 'Staple · running low' });
    expect(ops.find((o) => o.path === 'kitchens/K1/stock/cooking-oil').data.listedFor).toBe('low');
  });
  it('TC-418 / TC-425 a finished staple says "Staple · finished"', () => {
    store.syncStaples(shared, user, profile, { add: [{ stock: stockRow, state: 'finished', existing: null }], reset: [] });
    expect(h.commits[0].find((o) => o.path.includes('staple-')).data.reason).toBe('Staple · finished');
  });
  it('TC-421 restocking clears the "already listed" mark', () => {
    store.syncStaples(shared, user, profile, { add: [], reset: [stockRow] });
    expect(h.commits[0][0].data.listedFor).toBe('__delete__');
  });
  it('TC-421 (extra) a staple already ticked in the basket is reused, not rewritten', () => {
    store.syncStaples(shared, user, profile, { add: [{ stock: stockRow, state: 'low', existing: { id: 'staple-cooking-oil' } }], reset: [] });
    const w = h.commits[0].find((o) => o.path === 'kitchens/K1/grocery/staple-cooking-oil');
    expect(w.op).toBe('update');
    expect(w.data).toMatchObject({ checked: false });
  });
  it('TC-419 nothing to do means no write at all', () => { store.syncStaples(shared, user, profile, { add: [], reset: [] }); expect(h.commits).toHaveLength(0); });
  it('TC-416 / TC-384 saving a staple flag or a low level writes it on the item\'s stock settings for this kitchen only', async () => {
    await store.saveStock('K1', user, profile, { name: 'Cooking oil', nameKey: 'cooking oil', unit: 'ml' }, { staple: true, lowAt: 1000 });
    expect(h.sets[0].path).toBe('kitchens/K1/stock/cooking-oil');
    expect(h.sets[0].data).toMatchObject({ staple: true, lowAt: 1000, setBy: 'u1', unit: 'ml' });
  });
});
