// Extra security-rules tests (NFR12 and the "refused by the database" cases in the Excel sheet).
// Needs the Firestore emulator, like the other files in tests/rules:  npm run test:rules
// Uses its own project id so it never clears data used by the other rules tests.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules-more',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'kitchens/k1'), { name: 'Git Happens', type: 'shared', ownerId: 'sara', memberIds: ['sara', 'ali'], memberCount: 2 });
    await setDoc(doc(db, 'kitchens/k1/members/sara'), { name: 'Sara', role: 'owner' });
    await setDoc(doc(db, 'kitchens/k1/items/i1'), item('sara'));
    await setDoc(doc(db, 'kitchens/k1/activity/a1'), { type: 'item-added', actorId: 'sara', actorName: 'Sara', itemName: 'Milk', at: new Date() });
    await setDoc(doc(db, 'kitchens/k1/activity/a2'), { type: 'item-edited', actorId: 'sara', actorName: 'Sara', itemName: 'Milk', at: new Date() });
    await setDoc(doc(db, 'kitchens/k1/private/invite'), { code: 'ABC234' });
    await setDoc(doc(db, 'invites/ABC234'), { kitchenId: 'k1' });
    await setDoc(doc(db, 'joinAttempts/sara'), { fails: [] });
    await setDoc(doc(db, 'pushSubs/s1'), { uid: 'sara', endpoint: 'https://x' });
    await setDoc(doc(db, 'serverConfig/vapid'), { privateKey: 'secret' });
    await setDoc(doc(db, 'passwordResetOtps/abc'), { codeHash: 'x' });
    await setDoc(doc(db, 'users/sara'), profile('sara@example.com'));
    await setDoc(doc(db, 'users/ali'), profile('ali@example.com'));
  });
});
afterAll(() => env.cleanup());

const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();

function profile(email, extra = {}) {
  return { name: 'Sara Khan', email, createdAt: new Date(), updatedAt: new Date(), onboarding: { completed: false, kitchenChoice: null }, notifications: { explained: false, permission: 'default' }, dietary: { vegetarian: false, halal: true, allergens: [] }, ...extra };
}
function item(uid, extra = {}) {
  return {
    name: 'Milk', nameKey: 'milk', catalogId: 'milk', category: 'Dairy & eggs', location: 'Fridge', mode: 'amount', amount: 1000, unit: 'ml', noun: null,
    level: null, expiry: null, dateType: 'use-by', ownerId: uid, shared: false, note: '', brand: null, calories: null,
    addedBy: uid, addedByName: 'Sara', addedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: uid, ...extra
  };
}
const itemRef = (db, id = 'new1') => doc(db, `kitchens/k1/items/${id}`);

describe('NFR12 / FR2.2 Kitchen data is only for members', () => {
  it('TC-564 a member reads and lists the kitchen items', async () => {
    await assertSucceeds(getDoc(doc(as('sara'), 'kitchens/k1/items/i1')));
    await assertSucceeds(getDocs(collection(as('ali'), 'kitchens/k1/items')));
  });
  it('TC-565 / TC-100 / TC-144 a non-member cannot read or listen to the items', async () => {
    await assertFails(getDoc(doc(as('zara'), 'kitchens/k1/items/i1')));
    await assertFails(getDocs(collection(as('zara'), 'kitchens/k1/items')));
  });
  it('TC-566 / TC-104 signed-out reads are refused', async () => {
    await assertFails(getDoc(doc(signedOut(), 'kitchens/k1')));
    await assertFails(getDoc(doc(signedOut(), 'kitchens/k1/items/i1')));
  });
  it('TC-099 a person can list only kitchens they belong to', async () => {
    await assertSucceeds(getDocs(query(collection(as('sara'), 'kitchens'), where('memberIds', 'array-contains', 'sara'))));
    await assertFails(getDocs(query(collection(as('zara'), 'kitchens'), where('memberIds', 'array-contains', 'sara'))));
    await assertFails(getDocs(collection(as('zara'), 'kitchens')));
  });
  it('TC-102 / TC-141 a member who was removed (no longer in memberIds) loses access', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'kitchens/k1'), { name: 'Git Happens', type: 'shared', ownerId: 'sara', memberIds: ['sara'], memberCount: 1 }));
    await assertFails(getDoc(doc(as('ali'), 'kitchens/k1/items/i1')));
    await assertFails(getDoc(doc(as('ali'), 'kitchens/k1')));
  });
  it('TC-567 a client cannot create, change or delete a kitchen (server only)', async () => {
    await assertFails(setDoc(doc(as('sara'), 'kitchens/new'), { name: 'X', memberIds: ['sara'] }));
    await assertFails(updateDoc(doc(as('sara'), 'kitchens/k1'), { ownerId: 'ali' }));
    await assertFails(updateDoc(doc(as('ali'), 'kitchens/k1'), { memberIds: ['ali'] }));
    await assertFails(deleteDoc(doc(as('sara'), 'kitchens/k1')));
  });
  it('TC-128 / TC-129 a client cannot edit the members list (remove, transfer) itself', async () => {
    await assertSucceeds(getDoc(doc(as('ali'), 'kitchens/k1/members/sara')));
    await assertFails(setDoc(doc(as('ali'), 'kitchens/k1/members/ali'), { name: 'Ali', role: 'owner' }));
    await assertFails(deleteDoc(doc(as('ali'), 'kitchens/k1/members/sara')));
  });
  it('TC-572 / TC-573 server-only collections are closed to everyone, even members', async () => {
    for (const path of ['passwordResetOtps/abc', 'pushSubs/s1', 'serverConfig/vapid', 'invites/ABC234', 'joinAttempts/sara', 'kitchens/k1/private/invite']) {
      await assertFails(getDoc(doc(as('sara'), path)));
      await assertFails(setDoc(doc(as('sara'), path), { x: 1 }));
    }
  });
});

describe('FR3.4 / FR3.6 / NFR12 Item rules', () => {
  it('TC-185 a valid item is accepted', async () => { await assertSucceeds(setDoc(itemRef(as('sara')), item('sara'))); });
  it('TC-101 / TC-144 a non-member cannot add or change an item', async () => {
    await assertFails(setDoc(itemRef(as('zara')), item('zara')));
    await assertFails(updateDoc(doc(as('zara'), 'kitchens/k1/items/i1'), { amount: 5 }));
    await assertFails(deleteDoc(doc(as('zara'), 'kitchens/k1/items/i1')));
  });
  it('TC-192 a unit other than g, ml or pieces is refused', async () => {
    for (const unit of ['oz', 'kg', 'l', 'cups']) await assertFails(setDoc(itemRef(as('sara')), item('sara', { unit })));
  });
  it('TC-193 an owner who is not a member of the kitchen is refused', async () => { await assertFails(setDoc(itemRef(as('sara')), item('sara', { ownerId: 'zara' }))); });
  it('TC-216 an amount of 1,000,000 or more is refused; 999,999 is fine', async () => {
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { amount: 1000000 })));
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { amount: 999999 })));
  });
  it('TC-571 / TC-214 a negative amount is refused; 0 is allowed', async () => {
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { amount: -1 })));
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { amount: 0 })));
  });
  it('TC-235 a level other than low, half or full is refused', async () => {
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { mode: 'level', amount: null, level: 'empty' })));
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { mode: 'level', amount: null, level: 'half' })));
  });
  it('TC-284 a storage spot name of 25 characters is refused; 24 is fine', async () => {
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { location: 'S'.repeat(25) })));
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { location: 'S'.repeat(24) })));
  });
  it('TC-190 / TC-175 a name must be 1 to 60 characters', async () => {
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { name: '' })));
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { name: 'N'.repeat(61) })));
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { name: 'N'.repeat(60) })));
  });
  it('TC-188 / TC-191 a note of 200 characters is fine, 201 is refused', async () => {
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { note: 'n'.repeat(200) })));
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { note: 'n'.repeat(201) })));
  });
  it('TC-319 a date that is not YYYY-MM-DD is refused', async () => {
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { expiry: '2026-12-20' })));
    for (const expiry of ['20 Dec 2026', 'abc', '2026-1-2', 12345]) await assertFails(setDoc(itemRef(as('sara')), item('sara', { expiry })));
  });
  it('TC-317 a date type other than best-before / use-by is refused', async () => { await assertFails(setDoc(itemRef(as('sara')), item('sara', { dateType: 'whenever' }))); });
  it('TC-549 a brand over 60 characters is refused; 60 is fine', async () => {
    await assertFails(setDoc(itemRef(as('sara')), item('sara', { brand: 'B'.repeat(61) })));
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { brand: 'B'.repeat(60) })));
  });
  it('TC-550 a brand that is a number is refused', async () => { await assertFails(setDoc(itemRef(as('sara')), item('sara', { brand: 12345 }))); });
  it('TC-555 / TC-556 calories of 0 and 10000 are fine', async () => {
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { calories: 0 })));
    await assertSucceeds(setDoc(itemRef(as('sara')), item('sara', { calories: 10000 })));
  });
  it('TC-561 / TC-562 calories above 10000, negative, or with decimals are refused', async () => {
    for (const calories of [10001, -5, 1.5, '120']) await assertFails(setDoc(itemRef(as('sara')), item('sara', { calories })));
  });
  it('TC-571 an extra, unknown field is refused', async () => { await assertFails(setDoc(itemRef(as('sara')), item('sara', { price: 5 }))); });
  it('TC-244 a member may edit an item someone else added, but cannot change who added it', async () => {
    await assertSucceeds(setDoc(doc(as('ali'), 'kitchens/k1/items/i1'), item('sara', { amount: 500 })));
    await assertFails(setDoc(doc(as('ali'), 'kitchens/k1/items/i1'), item('ali', { amount: 500 })));
  });
  it('TC-243 any member can delete an item', async () => { await assertSucceeds(deleteDoc(doc(as('ali'), 'kitchens/k1/items/i1'))); });
});

describe('FR2.6 Activity feed rules', () => {
  const entry = (uid, extra = {}) => ({ type: 'item-added', actorId: uid, actorName: 'Sara', itemId: 'i1', itemName: 'Milk', location: 'Fridge', quantity: '1 L', at: serverTimestamp(), ...extra });
  it('TC-145 a member can write an item entry as themselves', async () => { await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/activity/x1'), entry('sara'))); });
  it('TC-157 an entry cannot name another member as the actor', async () => { await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/activity/x1'), entry('ali'))); });
  it('TC-158 an entry cannot be back-dated (time must be the server time)', async () => {
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/activity/x1'), entry('sara', { at: Timestamp.fromDate(new Date('2020-01-01')) })));
  });
  it('TC-149 a client cannot write membership events (joined, left, removed)', async () => {
    for (const type of ['member-joined', 'member-left', 'member-removed', 'owner-changed', 'kitchen-created']) await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/activity/x1'), entry('sara', { type })));
  });
  it('TC-154 an entry cannot be edited', async () => { await assertFails(updateDoc(doc(as('sara'), 'kitchens/k1/activity/a1'), { itemName: 'Hacked' })); });
  it('TC-154 / TC-156 only the person\'s own "added" entry can be deleted (Undo); edits and others\' entries cannot', async () => {
    await assertSucceeds(deleteDoc(doc(as('sara'), 'kitchens/k1/activity/a1')));
    await assertFails(deleteDoc(doc(as('sara'), 'kitchens/k1/activity/a2')));
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'kitchens/k1/activity/a3'), { type: 'item-added', actorId: 'sara', at: new Date() }));
    await assertFails(deleteDoc(doc(as('ali'), 'kitchens/k1/activity/a3')));
  });
  it('TC-103 / TC-155 a non-member cannot read the feed', async () => {
    await assertFails(getDocs(collection(as('zara'), 'kitchens/k1/activity')));
    await assertSucceeds(getDocs(collection(as('ali'), 'kitchens/k1/activity')));
  });
  it('TC-145 an entry with an extra field is refused', async () => { await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/activity/x1'), entry('sara', { secret: 'x' }))); });
});

describe('FR3.11 / FR3.12 Recently removed rules', () => {
  const rem = (uid, extra = {}) => ({ name: 'Milk', how: 'used', byId: uid, at: serverTimestamp(), item: {}, ...extra });
  it('TC-255 a member can log a removal as themselves', async () => { await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/removed/r1'), rem('sara'))); });
  it('TC-255 a removal cannot name someone else, use an unknown "how", or be back-dated', async () => {
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/removed/r1'), rem('ali')));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/removed/r1'), rem('sara', { how: 'stolen' })));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/removed/r1'), rem('sara', { at: Timestamp.fromDate(new Date('2020-01-01')) })));
  });
  it('TC-262 a member can put an item back (delete the entry), but never edit an entry; outsiders can do nothing', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'kitchens/k1/removed/r1'), rem('sara', { at: new Date() })));
    await assertFails(updateDoc(doc(as('sara'), 'kitchens/k1/removed/r1'), { how: 'wasted' }));
    await assertFails(getDoc(doc(as('zara'), 'kitchens/k1/removed/r1')));
    await assertFails(deleteDoc(doc(as('zara'), 'kitchens/k1/removed/r1')));
    await assertSucceeds(deleteDoc(doc(as('ali'), 'kitchens/k1/removed/r1')));
  });
});

describe('FR3.18 / FR3.19 / FR6.1 Stock settings and grocery rules', () => {
  const stock = (uid, extra = {}) => ({ name: 'Milk', nameKey: 'milk', staple: true, lowAt: 200, unit: 'ml', setBy: uid, updatedAt: serverTimestamp(), ...extra });
  const entry = (uid, extra = {}) => ({ name: 'Milk', nameKey: 'milk', checked: false, addedBy: uid, addedAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
  it('TC-416 a member can save a staple flag and a low level', async () => { await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/stock/milk'), stock('sara'))); });
  it('TC-426 a staple value that is not true/false is refused', async () => { await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/stock/milk'), stock('sara', { staple: 'yes' }))); });
  it('TC-392 a negative low level is refused', async () => { await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/stock/milk'), stock('sara', { lowAt: -1 }))); });
  it('TC-386 a running-low level of "full" is refused (only low or half)', async () => {
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/stock/milk'), stock('sara', { lowLevel: 'full' })));
    await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/stock/salt'), stock('sara', { lowAt: null, lowLevel: 'half' })));
  });
  it('TC-404 a non-member cannot use the shared list or stock settings', async () => {
    await assertFails(setDoc(doc(as('zara'), 'kitchens/k1/grocery/g1'), entry('zara')));
    await assertFails(getDocs(collection(as('zara'), 'kitchens/k1/grocery')));
    await assertFails(setDoc(doc(as('zara'), 'kitchens/k1/stock/milk'), stock('zara')));
  });
  it('TC-576 a valid shared-list entry is allowed', async () => { await assertSucceeds(setDoc(doc(as('sara'), 'kitchens/k1/grocery/g1'), entry('sara'))); });
  it('TC-403 a negative amount, or one over a million, is refused', async () => {
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/grocery/g1'), entry('sara', { amount: -2, unit: 'g' })));
    await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/grocery/g1'), entry('sara', { amount: 1000000, unit: 'g' })));
  });
  it('TC-402 a note over 200 characters is refused', async () => { await assertFails(setDoc(doc(as('sara'), 'kitchens/k1/grocery/g1'), entry('sara', { note: 'n'.repeat(201) }))); });
  it('TC-400 / TC-574 the personal list can only be read and written by its owner', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'users/sara/grocery/g1'), entry('sara')));
    await assertFails(getDoc(doc(as('ali'), 'users/sara/grocery/g1')));
    await assertFails(getDocs(collection(as('ali'), 'users/sara/grocery')));
    await assertFails(setDoc(doc(as('ali'), 'users/sara/grocery/g2'), entry('ali')));
    await assertFails(getDoc(doc(signedOut(), 'users/sara/grocery/g1')));
  });
});

describe('FR7.6 Favourites rules', () => {
  const fav = (extra = {}) => ({ mealId: 'm1', name: 'Teriyaki', thumb: null, category: 'Chicken', area: 'Japanese', savedAt: serverTimestamp(), ...extra });
  it('TC-578 a valid favourite is allowed', async () => { await assertSucceeds(setDoc(doc(as('sara'), 'users/sara/favourites/m1'), fav())); });
  it('TC-535 / TC-575 favourites are private to their owner', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'users/sara/favourites/m1'), fav()));
    await assertFails(getDoc(doc(as('ali'), 'users/sara/favourites/m1')));
    await assertFails(setDoc(doc(as('ali'), 'users/sara/favourites/m2'), fav({ mealId: 'm2' })));
    await assertFails(getDoc(doc(signedOut(), 'users/sara/favourites/m1')));
  });
  it('TC-528 the stored mealId must match the document id; extra fields and long names are refused', async () => {
    await assertFails(setDoc(doc(as('sara'), 'users/sara/favourites/m1'), fav({ mealId: 'other' })));
    await assertFails(setDoc(doc(as('sara'), 'users/sara/favourites/m1'), fav({ extra: 1 })));
    await assertFails(setDoc(doc(as('sara'), 'users/sara/favourites/m1'), fav({ name: 'N'.repeat(121) })));
  });
});

describe('FR1.6 / NFR12 Profile rules', () => {
  it('TC-577 a valid profile update is allowed', async () => { await assertSucceeds(updateDoc(doc(as('sara'), 'users/sara'), { dietary: { vegetarian: true, halal: false, allergens: ['Peanuts'] }, updatedAt: serverTimestamp() })); });
  it('TC-568 a user cannot make themselves admin (unknown keys are refused)', async () => {
    await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { role: 'admin' }));
    await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { isAdmin: true }));
  });
  it('TC-569 a user cannot read another user\'s profile', async () => {
    await assertSucceeds(getDoc(doc(as('sara'), 'users/sara')));
    await assertFails(getDoc(doc(as('sara'), 'users/ali')));
    await assertFails(updateDoc(doc(as('sara'), 'users/ali'), { name: 'Hacked' }));
  });
  it('TC-570 the profile email must match the sign-in email', async () => { await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { email: 'someone@else.com' })); });
  it('TC-009 / TC-010 the name must be 1 to 60 characters', async () => {
    await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { name: '' }));
    await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { name: 'A'.repeat(61) }));
    await assertSucceeds(updateDoc(doc(as('sara'), 'users/sara'), { name: 'A'.repeat(60) }));
  });
  it('TC-073 no more than 20 allergies can be saved', async () => {
    const many = Array.from({ length: 21 }, (_, i) => `Allergy ${i}`);
    await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { dietary: { vegetarian: false, halal: false, allergens: many } }));
    await assertSucceeds(updateDoc(doc(as('sara'), 'users/sara'), { dietary: { vegetarian: false, halal: false, allergens: many.slice(0, 20) } }));
  });
  it('TC-006 (rules) diet flags must be true/false', async () => { await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { dietary: { vegetarian: 'yes', halal: false, allergens: [] } })); });
  it('TC-095 the active kitchen is only a short text pointer', async () => {
    await assertSucceeds(updateDoc(doc(as('sara'), 'users/sara'), { activeKitchenId: 'k1' }));
    await assertFails(updateDoc(doc(as('sara'), 'users/sara'), { activeKitchenId: 'k'.repeat(41) }));
  });
  it('TC-577 (rules) a profile can never be deleted by the client, and signed-out users get nothing', async () => {
    await assertFails(deleteDoc(doc(as('sara'), 'users/sara')));
    await assertFails(getDoc(doc(signedOut(), 'users/sara')));
  });
  it('TC-164 "You often add" (myItems) is private to its owner', async () => {
    await assertSucceeds(setDoc(doc(as('sara'), 'users/sara/myItems/milk'), { name: 'Milk', count: 1 }));
    await assertFails(getDoc(doc(as('ali'), 'users/sara/myItems/milk')));
    await assertFails(setDoc(doc(as('ali'), 'users/sara/myItems/x'), { name: 'X' }));
  });
});
