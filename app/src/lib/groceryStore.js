// Epic 6 in the browser: reading and writing grocery lists and per-item
// stock settings. Data model and rules: src/lib/grocery.js and
// firestore.rules. Plain writes and batches (no transactions), so
// everything also works offline and syncs later (F46, FR8.2).
import {
  collection, doc, onSnapshot, query, limit, serverTimestamp, setDoc, updateDoc, deleteDoc, writeBatch, deleteField
} from 'firebase/firestore';
import { db } from '../firebase';
import { CATALOG, nameKey } from './catalog';
import { addMany, defaultsFor, todayISO } from './items';
import { stockId, stapleEntryId } from './grocery.js';
import { queued } from './sync';

export const listCol = (scope) => (scope.kind === 'kitchen'
  ? collection(db, 'kitchens', scope.id, 'grocery')
  : collection(db, 'users', scope.id, 'grocery'));
const stockCol = (kid) => collection(db, 'kitchens', kid, 'stock');
const who = (user, profile) => ((profile && profile.name) || user.displayName || 'Someone');
const withId = (d) => ({ id: d.id, ...d.data() });

export function watchList(scope, onChange, onError) {
  return onSnapshot(query(listCol(scope), limit(300)), (snap) => onChange(snap.docs.map(withId)), onError);
}

export function watchStock(kitchenId, onChange, onError) {
  return onSnapshot(query(stockCol(kitchenId), limit(500)), (snap) => onChange(snap.docs.map(withId)), onError);
}

export const catalogFor = (name, catalogId) => CATALOG.find((c) => (catalogId && c.id === catalogId) || nameKey(c.name) === nameKey(name)) || null;

function entryFields(user, profile, f) {
  const c = catalogFor(f.name, f.catalogId);
  return {
    name: String(f.name).replace(/\s+/g, ' ').trim().slice(0, 60),
    nameKey: nameKey(f.name),
    catalogId: (c && c.id) || null,
    amount: f.amount == null || f.amount === '' ? null : Math.max(0, Number(f.amount) || 0),
    unit: f.amount == null || f.amount === '' ? null : (f.unit || (c && c.unit) || 'pieces'),
    note: String(f.note || '').slice(0, 200),
    priority: !!f.priority,
    checked: false,
    checkedBy: null,
    checkedAt: null,
    auto: f.auto || null,
    reason: f.reason ? String(f.reason).slice(0, 80) : null,
    addedBy: user.uid,
    addedByName: who(user, profile),
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
}

// F41. Resolves straight away offline (the write is queued).
export function addToList(scope, user, profile, fields) {
  const ref = doc(listCol(scope));
  // The screen has already moved on, so a refusal must show the "Not saved" notice.
  queued(setDoc(ref, entryFields(user, profile, fields)), `Adding ${fields.name} to the list`, { notify: true }).catch(() => {});
  return ref.id;
}

export function updateEntry(scope, id, changes) {
  return queued(updateDoc(doc(listCol(scope), id), { ...changes, updatedAt: serverTimestamp() }), 'Changing a list entry');
}

// F46: check off while shopping (works offline).
export function setChecked(scope, user, entry, checked) {
  return updateEntry(scope, entry.id, { checked, checkedBy: checked ? user.uid : null, checkedAt: checked ? serverTimestamp() : null });
}

export const removeEntry = (scope, id) => queued(deleteDoc(doc(listCol(scope), id)), 'Removing a list entry');

// F46: everything in the basket goes into the kitchen in one tap, with the
// usual defaults (spot, unit, shelf life). Then it leaves the list.
export async function addBasketToKitchen(kitchen, user, profile, scope, entries) {
  const list = entries.map((e) => {
    const c = catalogFor(e.name, e.catalogId);
    const base = defaultsFor(c ? { ...c, catalogId: c.id } : { name: e.name, category: 'Other', location: 'Fridge', amount: 1, unit: 'pieces' }, kitchen, user);
    // Keep what was on the list: "1500 g" stays 1500 g, never 1500 pieces.
    if (e.amount && e.unit) {
      base.mode = 'amount'; base.level = null; base.amount = e.amount; base.unit = e.unit;
      if (e.unit !== 'pieces') base.noun = null;
    }
    // Shared kitchen list -> shared item; personal list -> yours.
    base.shared = scope.kind === 'kitchen' && kitchen.type === 'shared';
    return base;
  });
  await addMany(kitchen, user, profile, list);
  const batch = writeBatch(db);
  for (const e of entries) batch.delete(doc(listCol(scope), e.id));
  await queued(batch.commit(), 'Clearing the basket');
}

export async function clearChecked(scope, entries) {
  const batch = writeBatch(db);
  for (const e of entries) batch.delete(doc(listCol(scope), e.id));
  await queued(batch.commit(), 'Clearing the basket');
}

// F43 / F44: per-item settings for the kitchen. lowAt in base units (g, ml, pieces).
export function saveStock(kitchenId, user, profile, item, changes) {
  const nk = item.nameKey || nameKey(item.name);
  const out = { name: item.name, nameKey: nk, unit: item.unit || null, setBy: user.uid, setByName: who(user, profile), updatedAt: serverTimestamp() };
  for (const [k, v] of Object.entries(changes)) out[k] = v;
  return queued(setDoc(doc(stockCol(kitchenId), stockId(nk)), out, { merge: true }), `Stock settings for ${item.name}`);
}

// F44: put low or finished staples on the kitchen list (one fixed id per
// staple, so two phones doing this at once don't make duplicates).
export function syncStaples(kitchen, user, profile, plan) {
  if (!plan.add.length && !plan.reset.length) return;
  const batch = writeBatch(db);
  for (const { stock, state, existing } of plan.add) {
    const ref = doc(listCol({ kind: 'kitchen', id: kitchen.id }), stapleEntryId(stock.nameKey));
    const reason = state === 'finished' ? 'Staple · finished' : 'Staple · running low';
    if (existing) batch.update(ref, { checked: false, checkedBy: null, checkedAt: null, auto: 'staple', reason, updatedAt: serverTimestamp() });
    else batch.set(ref, entryFields(user, profile, { name: stock.name, auto: 'staple', reason }));
    batch.update(doc(stockCol(kitchen.id), stock.id), { listedFor: state, updatedAt: serverTimestamp() });
  }
  for (const s of plan.reset) batch.update(doc(stockCol(kitchen.id), s.id), { listedFor: deleteField(), updatedAt: serverTimestamp() });
  queued(batch.commit(), 'Adding staples to the list').catch(() => {});
}

export { todayISO };
