// Epic 6 security rules: shared kitchen list, personal list, stock settings.
// Uses its own project id, so it never clears the dev emulator's data.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';

let env;
const entry = (uid, extra = {}) => ({
  name: 'Milk', nameKey: 'milk', catalogId: 'milk', amount: null, unit: null, note: '', priority: false,
  checked: false, checkedBy: null, checkedAt: null, auto: null, reason: null,
  addedBy: uid, addedByName: 'Sara', addedAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules-grocery',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'kitchens/k1'), { name: 'Room 4B', memberIds: ['sara', 'ali'] }));
});
afterAll(() => env.cleanup());

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@example.com' }).firestore();

describe('kitchens/{id}/grocery (F41)', () => {
  it('members can add, tick off and remove', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/grocery/a'), entry('sara')));
    await assertSucceeds(updateDoc(doc(as('ali'), 'kitchens/k1/grocery/a'), { checked: true, checkedBy: 'ali' }));
    await assertSucceeds(deleteDoc(doc(as('ali'), 'kitchens/k1/grocery/a')));
  });
  it('outsiders can neither read nor write', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/grocery/a'), entry('sara')));
    await assertFails(getDoc(doc(as('zara'), 'kitchens/k1/grocery/a')));
    await assertFails(setDoc(doc(as('zara'), 'kitchens/k1/grocery/b'), entry('zara')));
  });
  it('rejects bad fields and pretending to be someone else', async () => {
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/grocery/a'), entry('ali')));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/grocery/a'), entry('sara', { unit: 'cups' })));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/grocery/a'), entry('sara', { price: 5 })));
  });
});

describe('staple entries (F44)', () => {
  it('a ticked staple someone else added is put back by updating it, not rewriting it', async () => {
    const staple = entry('sara', { name: 'Salt', nameKey: 'salt', auto: 'staple', reason: 'Staple · finished', checked: true, checkedBy: 'sara' });
    await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/grocery/staple-salt'), staple));
    await assertFails(setDoc(doc(as('ali'), 'kitchens/k1/grocery/staple-salt'), entry('ali', { name: 'Salt', nameKey: 'salt', auto: 'staple' })));
    await assertSucceeds(updateDoc(doc(as('ali'), 'kitchens/k1/grocery/staple-salt'),
      { checked: false, checkedBy: null, checkedAt: null, auto: 'staple', reason: 'Staple · running low', updatedAt: serverTimestamp() }));
  });
});

describe('users/{uid}/grocery (F41 personal)', () => {
  it('private to its owner', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'users/sara/grocery/a'), entry('sara')));
    await assertFails(getDoc(doc(as('ali'), 'users/sara/grocery/a')));
    await assertFails(setDoc(doc(as('ali'), 'users/sara/grocery/b'), entry('ali')));
  });
});

describe('kitchens/{id}/stock (F43, F44)', () => {
  const stock = (extra = {}) => ({ name: 'Salt', nameKey: 'salt', staple: true, lowAt: null, unit: 'g', setBy: 'sara', setByName: 'Sara', updatedAt: serverTimestamp(), ...extra });
  it('members can set staples and thresholds', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/stock/salt'), stock()));
    await assertSucceeds(updateDoc(doc(as('ali'), 'kitchens/k1/stock/salt'), { lowAt: 200, listedFor: 'low' }));
    await assertSucceeds(updateDoc(doc(as('ali'), 'kitchens/k1/stock/salt'), { lowLevel: 'half' }));
  });
  it('outsiders and bad values are refused', async () => {
    await assertFails(setDoc(doc(as('zara'), 'kitchens/k1/stock/salt'), stock()));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/stock/salt'), stock({ lowAt: -1 })));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/stock/salt'), stock({ staple: 'yes' })));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/stock/salt'), stock({ lowLevel: 'full' })));
  });
});
