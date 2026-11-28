// Epic 8 security rules: favourite recipes are private (F57).
// Own project id, so the dev emulator's data is never cleared.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';

let env;
const fav = (extra = {}) => ({ mealId: '52940', name: 'Brown Stew Chicken', thumb: 'https://www.themealdb.com/images/x.jpg', category: 'Chicken', area: 'Jamaican', savedAt: serverTimestamp(), ...extra });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules-favourites',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
beforeEach(() => env.clearFirestore());
afterAll(() => env.cleanup());
const as = (uid) => env.authenticatedContext(uid, { email: uid + '@example.com' }).firestore();

describe('users/{uid}/favourites', () => {
  it('owner can save, read and remove', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'users/sara/favourites/52940'), fav()));
    await assertSucceeds(getDoc(doc(as('sara'), 'users/sara/favourites/52940')));
    await assertSucceeds(deleteDoc(doc(as('sara'), 'users/sara/favourites/52940')));
  });
  it('nobody else can see or write them', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'users/sara/favourites/52940'), fav()));
    await assertFails(getDoc(doc(as('ali'), 'users/sara/favourites/52940')));
    await assertFails(setDoc(doc(as('ali'), 'users/sara/favourites/1'), fav({ mealId: '1' })));
  });
  it('rejects a mismatched id or extra fields', async () => {
    await assertFails(setDoc(doc(as('sara'), 'users/sara/favourites/1'), fav()));
    await assertFails(setDoc(doc(as('sara'), 'users/sara/favourites/52940'), fav({ notes: 'x' })));
  });
});
