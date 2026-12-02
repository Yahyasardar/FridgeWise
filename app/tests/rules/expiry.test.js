// Epic 4 security rules: an expired batch going to the waste log by itself.
// Uses its own project id, so it never clears the dev emulator's data.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

let env;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules-expiry',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'kitchens/k1'), { name: 'Room 4B', memberIds: ['sara', 'ali'] });
    await setDoc(doc(db, 'kitchens/k1/items/b1'), { name: 'Milk', expiry: '2026-11-20' });
  });
});
afterAll(() => env.cleanup());

const as = (uid) => env.authenticatedContext(uid, { email: uid + '@example.com' }).firestore();

// The same write wasteExpired() in src/lib/items.js makes.
function wasteExpired(db, uid) {
  const id = 'expired-b1-2026-11-20';
  const batch = writeBatch(db);
  batch.delete(doc(db, 'kitchens/k1/items/b1'));
  batch.set(doc(db, `kitchens/k1/removed/${id}`), {
    itemId: 'b1', name: 'Milk', nameKey: 'milk', location: 'Fridge', how: 'wasted', mode: 'amount', amount: 1000, unit: 'ml',
    noun: null, level: null, byId: uid, byName: uid, at: serverTimestamp(), item: { name: 'Milk' }, auto: true
  });
  batch.set(doc(db, `kitchens/k1/activity/${id}`), {
    type: 'item-wasted', actorId: uid, actorName: uid, itemId: 'b1', itemName: 'Milk', location: 'Fridge',
    quantity: '1 litre, past its date', at: serverTimestamp()
  });
  return batch.commit();
}

describe('expired items going to the waste log (Epic 4)', () => {
  it('any member can do it', async () => {
    await assertSucceeds(wasteExpired(as('ali'), 'ali'));
  });
  it('a second phone doing it again is refused, so it is not logged twice', async () => {
    await assertSucceeds(wasteExpired(as('sara'), 'sara'));
    await assertFails(wasteExpired(as('ali'), 'ali'));
  });
  it('someone outside the kitchen cannot', async () => {
    await assertFails(wasteExpired(as('zed'), 'zed'));
  });
});
