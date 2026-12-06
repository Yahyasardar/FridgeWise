// Epic 2: kitchens, invites, joining, leaving, owner transfer (server side).
// Runs the real code in api/_lib/kitchens.js against an in-memory fake of
// Firestore, so it needs no emulator. Test names start with the test case
// number from FridgeWise_Test_Cases_v1_1.xlsx.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({}));
vi.mock('../../api/_lib/admin.js', async () => {
  const m = await import('../helpers/fakeAdmin.js');
  h.db = m.makeFirestore();
  h.auth = m.makeAuth();
  return { adminDb: () => h.db, adminAuth: () => h.auth };
});
vi.mock('firebase-admin/firestore', async () => {
  const m = await import('../helpers/fakeAdmin.js');
  return { FieldValue: m.FieldValue };
});
vi.mock('../../api/_lib/mailer.js', () => ({ sendOtpEmail: vi.fn(async () => {}), sendInviteEmail: vi.fn(async () => {}) }));

const { handleKitchen } = await import('../../api/_lib/kitchens.js');
const kitchensHandler = (await import('../../api/kitchens.js')).default;
const mailer = await import('../../api/_lib/mailer.js');

const people = { usman: 'Usman Ali', huzaifa: 'Huzaifa Khan', emaan: 'Emaan Raza', outsider: 'Zed Outsider' };
const tok = (uid) => ({ uid, email: `${uid}@example.com`, name: people[uid] });

// Calls an action as a person; always returns { status, error?, ...body }.
async function call(uid, body, ctx) {
  try {
    const r = await handleKitchen(body, tok(uid), ctx);
    return { status: r.status, ...r.body };
  } catch (e) {
    if (e.httpStatus) return { status: e.httpStatus, error: e.code, retryAfter: e.retryAfter };
    throw e;
  }
}

const makeShared = async (name = 'Git Happens') => (await call('usman', { action: 'create', name, type: 'shared' })).kitchenId;
async function makeFullKitchen() {
  const kid = await makeShared();
  const inv = await call('usman', { action: 'invite', kitchenId: kid });
  for (const u of ['huzaifa', 'emaan']) await call(u, { action: 'join', code: inv.code });
  return { kid, code: inv.code };
}

beforeEach(() => {
  h.db.reset();
  for (const [uid, name] of Object.entries(people)) h.db.seed(`users/${uid}`, { name });
  mailer.sendInviteEmail.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('FR2.1 Create kitchen', () => {
  it('TC-083 creates a shared kitchen: user is owner, it becomes active, Fridge/Pantry/Cupboard exist', async () => {
    const r = await call('usman', { action: 'create', name: 'Git Happens', type: 'shared' });
    expect(r.status).toBe(200);
    const k = h.db.read(`kitchens/${r.kitchenId}`);
    expect(k.name).toBe('Git Happens');
    expect(k.type).toBe('shared');
    expect(k.ownerId).toBe('usman');
    expect(k.memberIds).toEqual(['usman']);
    expect(k.locations).toEqual(['Fridge', 'Pantry', 'Cupboard']);
    expect(h.db.read('users/usman').activeKitchenId).toBe(r.kitchenId);
    expect(h.db.read(`kitchens/${r.kitchenId}/members/usman`).role).toBe('owner');
  });

  it('TC-084 creates a private kitchen with one member and no invite code', async () => {
    const r = await call('usman', { action: 'create', name: 'Home', type: 'private' });
    expect(h.db.read(`kitchens/${r.kitchenId}`)).toMatchObject({ type: 'private', memberCount: 1 });
    const inv = await call('usman', { action: 'invite', kitchenId: r.kitchenId });
    expect(inv.error).toBe('kitchen/private');
  });

  it('TC-085 a custom storage spot is kept (four spots including Freezer)', async () => {
    const r = await call('usman', { action: 'create', name: 'Home', type: 'shared', locations: ['Fridge', 'Pantry', 'Cupboard', 'Freezer'] });
    expect(h.db.read(`kitchens/${r.kitchenId}`).locations).toEqual(['Fridge', 'Pantry', 'Cupboard', 'Freezer']);
  });

  it('TC-086 a default spot can be removed (Fridge and Pantry only)', async () => {
    const r = await call('usman', { action: 'create', name: 'Home', type: 'shared', locations: ['Fridge', 'Pantry'] });
    expect(h.db.read(`kitchens/${r.kitchenId}`).locations).toEqual(['Fridge', 'Pantry']);
  });

  it('TC-087 a name of exactly 40 characters is accepted', async () => {
    const name = 'K'.repeat(40);
    const r = await call('usman', { action: 'create', name, type: 'shared' });
    expect(r.status).toBe(200);
    expect(h.db.read(`kitchens/${r.kitchenId}`).name).toBe(name);
  });

  it('TC-088 an empty or spaces-only name is refused', async () => {
    expect((await call('usman', { action: 'create', name: '', type: 'shared' })).error).toBe('kitchen/invalid-name');
    expect((await call('usman', { action: 'create', name: '   ', type: 'shared' })).error).toBe('kitchen/invalid-name');
  });

  it('TC-089 a name longer than 40 characters is refused by the server', async () => {
    expect((await call('usman', { action: 'create', name: 'K'.repeat(41), type: 'shared' })).error).toBe('kitchen/invalid-name');
  });

  it('TC-090 up to 8 storage spots are fine, the ninth is refused', async () => {
    const eight = Array.from({ length: 8 }, (_, i) => `Spot ${i + 1}`);
    expect((await call('usman', { action: 'create', name: 'Eight', type: 'shared', locations: eight })).status).toBe(200);
    const nine = [...eight, 'Spot 9'];
    expect((await call('usman', { action: 'create', name: 'Nine', type: 'shared', locations: nine })).error).toBe('kitchen/invalid-locations');
  });

  it('TC-091 a spot name of 24 characters is fine, 25 is refused', async () => {
    expect((await call('usman', { action: 'create', name: 'A', type: 'shared', locations: ['S'.repeat(24)] })).status).toBe(200);
    expect((await call('usman', { action: 'create', name: 'B', type: 'shared', locations: ['S'.repeat(25)] })).error).toBe('kitchen/invalid-locations');
  });

  it('TC-091 (extra) a kitchen needs at least one spot and no blank spot names', async () => {
    expect((await call('usman', { action: 'create', name: 'A', type: 'shared', locations: [] })).error).toBe('kitchen/invalid-locations');
    expect((await call('usman', { action: 'create', name: 'A', type: 'shared', locations: ['Fridge', '  '] })).error).toBe('kitchen/invalid-locations');
  });

  it('TC-092 an eleventh kitchen is refused', async () => {
    for (let i = 1; i <= 10; i++) expect((await call('usman', { action: 'create', name: `K${i}`, type: 'private' })).status).toBe(200);
    const r = await call('usman', { action: 'create', name: 'K11', type: 'private' });
    expect(r.status).toBe(409);
    expect(r.error).toBe('kitchen/too-many-kitchens');
  });

  it('TC-083 (extra) an unknown kitchen type is refused', async () => {
    expect((await call('usman', { action: 'create', name: 'X', type: 'public' })).error).toBe('kitchen/invalid-type');
  });
});

describe('FR2.2 Data visibility and kitchen switching', () => {
  it('TC-095 the kitchen you create or join becomes the active kitchen', async () => {
    const a = await makeShared('One');
    expect(h.db.read('users/usman').activeKitchenId).toBe(a);
    const b = await makeShared('Two');
    expect(h.db.read('users/usman').activeKitchenId).toBe(b);
  });

  it('TC-099 / TC-105 a non-member gets "not found" for every action on someone else\'s kitchen', async () => {
    const kid = await makeShared();
    for (const action of ['invite', 'update', 'leave', 'revokeInvite']) {
      const r = await call('outsider', { action, kitchenId: kid, name: 'Hacked' });
      expect(r.error, action).toBe('kitchen/not-found');
    }
  });

  it('TC-105 a made-up kitchen id is "not found", not a crash', async () => {
    expect((await call('usman', { action: 'invite', kitchenId: 'nope' })).error).toBe('kitchen/not-found');
    expect((await call('usman', { action: 'invite', kitchenId: 'A'.repeat(20) })).error).toBe('kitchen/not-found');
  });

  it('TC-102 / TC-131 a removed member can no longer act on the kitchen', async () => {
    const { kid } = await makeFullKitchen();
    await call('usman', { action: 'removeMember', kitchenId: kid, memberId: 'emaan' });
    expect((await call('emaan', { action: 'invite', kitchenId: kid })).error).toBe('kitchen/not-found');
  });

  it('unknown actions are refused', async () => {
    expect((await call('usman', { action: 'dropEverything' })).error).toBe('kitchen/unknown-action');
    expect((await call('usman', { action: 'constructor' })).error).toBe('kitchen/unknown-action');
  });

  it('TC-034 (API) a call with no sign-in token is refused with 401', async () => {
    const res = { status(c) { this.code = c; return this; }, json(b) { this.out = b; return this; }, setHeader() {} };
    await kitchensHandler({ method: 'POST', headers: {}, body: { action: 'create' } }, res);
    expect(res.code).toBe(401);
    expect(res.out.error).toBe('auth/not-signed-in');
  });

  it('only POST is accepted by the kitchens endpoint', async () => {
    const res = { status(c) { this.code = c; return this; }, json(b) { this.out = b; return this; }, setHeader() {} };
    await kitchensHandler({ method: 'GET', headers: {} }, res);
    expect(res.code).toBe(405);
  });
});

describe('FR2.3 / FR2.9 Invites and joining', () => {
  it('TC-106 an invite code is 6 characters with no look-alikes (no 0, O, 1, I, L)', async () => {
    const seen = new Set();
    // Different people each make a kitchen, so the hourly limit never gets in the way.
    for (let i = 0; i < 60; i++) {
      const uid = `u${i}`;
      h.db.seed(`users/${uid}`, { name: `Person ${i}` });
      const r = await handleKitchen({ action: 'create', name: 'K', type: 'shared' }, tok(uid));
      const inv = await handleKitchen({ action: 'invite', kitchenId: r.body.kitchenId }, tok(uid));
      seen.add(inv.body.code);
    }
    expect(seen.size).toBeGreaterThan(55);
    for (const code of seen) {
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });

  it('TC-106 the code lasts 7 days and asking again returns the same code', async () => {
    const kid = await makeShared();
    const a = await call('usman', { action: 'invite', kitchenId: kid });
    expect(Math.abs(a.expiresAt - Date.now() - 7 * 864e5)).toBeLessThan(60e3);
    expect((await call('usman', { action: 'invite', kitchenId: kid })).code).toBe(a.code);
  });

  it('TC-107 a valid code shows a preview, then joining makes the person a member', async () => {
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    const pv = await call('huzaifa', { action: 'preview', code });
    expect(pv).toMatchObject({ kitchenId: kid, name: 'Git Happens', memberCount: 1, ownerName: 'Usman Ali', alreadyMember: false });
    const j = await call('huzaifa', { action: 'join', code });
    expect(j.status).toBe(200);
    const k = h.db.read(`kitchens/${kid}`);
    expect(k.memberIds).toContain('huzaifa');
    expect(k.memberCount).toBe(2);
    expect(h.db.read(`kitchens/${kid}/members/huzaifa`).role).toBe('member');
    expect(h.db.read('users/huzaifa').activeKitchenId).toBe(kid);
  });

  it('TC-107 (extra) joining twice is harmless', async () => {
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    await call('huzaifa', { action: 'join', code });
    const again = await call('huzaifa', { action: 'join', code });
    expect(again.alreadyMember).toBe(true);
    expect(h.db.read(`kitchens/${kid}`).memberCount).toBe(2);
  });

  it('TC-109 the code is accepted in lower case, with spaces or dashes', async () => {
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    const typed = code.slice(0, 3).toLowerCase() + ' - ' + code.slice(3).toLowerCase();
    expect((await call('huzaifa', { action: 'preview', code: typed })).name).toBe('Git Happens');
  });

  it('TC-110 invite by email sends the link and code to that address', async () => {
    const kid = await makeShared();
    const r = await call('usman', { action: 'inviteEmail', kitchenId: kid, email: 'Friend@Example.com' }, { headers: { origin: 'https://fridgewise.example' } });
    expect(r.status).toBe(200);
    expect(mailer.sendInviteEmail).toHaveBeenCalledTimes(1);
    const [to, info] = mailer.sendInviteEmail.mock.calls[0];
    expect(to).toBe('friend@example.com');
    expect(info.kitchenName).toBe('Git Happens');
    expect(info.inviter).toBe('Usman Ali');
    expect(info.link).toBe(`https://fridgewise.example/join/${info.code}`);
    expect(info.code).toMatch(/^[A-Z2-9]{6}$/);
  });

  it('TC-111 "New code" makes a different code and the old one stops working', async () => {
    const kid = await makeShared();
    const a = await call('usman', { action: 'invite', kitchenId: kid });
    const b = await call('usman', { action: 'invite', kitchenId: kid, renew: true });
    expect(b.code).not.toBe(a.code);
    expect((await call('huzaifa', { action: 'preview', code: a.code })).error).toBe('kitchen/bad-code');
    expect((await call('huzaifa', { action: 'preview', code: b.code })).name).toBe('Git Happens');
  });

  it('TC-112 an unused code gets the "That code isn\'t working" error', async () => {
    await makeShared();
    expect((await call('huzaifa', { action: 'join', code: 'ZZZZZZ' })).error).toBe('kitchen/bad-code');
    expect((await call('huzaifa', { action: 'join', code: 'ab' })).error).toBe('kitchen/bad-code');
    expect((await call('huzaifa', { action: 'join', code: '' })).error).toBe('kitchen/bad-code');
  });

  it('TC-113 a code older than 7 days is refused with the same message', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    vi.setSystemTime(Date.now() + 6 * 864e5);
    expect((await call('huzaifa', { action: 'preview', code })).name).toBe('Git Happens');
    vi.setSystemTime(Date.now() + 2 * 864e5);   // now 8 days old
    expect((await call('huzaifa', { action: 'preview', code })).error).toBe('kitchen/bad-code');
  });

  it('TC-114 a revoked code is refused', async () => {
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    expect((await call('usman', { action: 'revokeInvite', kitchenId: kid })).status).toBe(200);
    expect((await call('huzaifa', { action: 'join', code })).error).toBe('kitchen/bad-code');
  });

  it('TC-115 five wrong codes lock joining for 10 minutes, even for a correct code', async () => {
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    for (let i = 0; i < 5; i++) expect((await call('huzaifa', { action: 'join', code: 'ZZZZZZ' })).error).toBe('kitchen/bad-code');
    const locked = await call('huzaifa', { action: 'join', code });
    expect(locked.status).toBe(429);
    expect(locked.error).toBe('kitchen/too-many-tries');
    expect(locked.retryAfter).toBeGreaterThan(500);
    expect(locked.retryAfter).toBeLessThanOrEqual(600);
    expect(h.db.read(`kitchens/${kid}`).memberIds).not.toContain('huzaifa');
  });

  it('TC-115 (extra) the lock ends after 10 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    for (let i = 0; i < 5; i++) await call('huzaifa', { action: 'join', code: 'ZZZZZZ' });
    vi.setSystemTime(Date.now() + 10 * 60e3 + 1000);
    expect((await call('huzaifa', { action: 'join', code })).status).toBe(200);
  });

  it('TC-116 the sixth new code within an hour is refused', async () => {
    const kid = await makeShared();
    for (let i = 0; i < 5; i++) expect((await call('usman', { action: 'invite', kitchenId: kid, renew: true })).status).toBe(200);
    const sixth = await call('usman', { action: 'invite', kitchenId: kid, renew: true });
    expect(sixth.status).toBe(429);
    expect(sixth.error).toBe('kitchen/too-many-codes');
  });

  it('TC-117 when the owner chose "Only me", a member cannot invite (owner still can)', async () => {
    const { kid } = await makeFullKitchen();
    expect((await call('usman', { action: 'update', kitchenId: kid, invitePolicy: 'owner' })).status).toBe(200);
    expect((await call('huzaifa', { action: 'invite', kitchenId: kid })).error).toBe('kitchen/invites-owner-only');
    expect((await call('huzaifa', { action: 'inviteEmail', kitchenId: kid, email: 'a@b.com' })).error).toBe('kitchen/invites-owner-only');
    expect((await call('usman', { action: 'invite', kitchenId: kid })).status).toBe(200);
  });

  it('TC-117 (extra) only the owner can change who may invite', async () => {
    const { kid } = await makeFullKitchen();
    expect((await call('huzaifa', { action: 'update', kitchenId: kid, invitePolicy: 'owner' })).error).toBe('kitchen/owner-only');
    expect((await call('usman', { action: 'update', kitchenId: kid, invitePolicy: 'nobody' })).error).toBe('kitchen/invalid-policy');
  });

  it('TC-118 a private kitchen has no invite code and cannot send invite emails', async () => {
    const r = await call('usman', { action: 'create', name: 'Home', type: 'private' });
    expect((await call('usman', { action: 'invite', kitchenId: r.kitchenId })).error).toBe('kitchen/private');
    expect((await call('usman', { action: 'inviteEmail', kitchenId: r.kitchenId, email: 'a@b.com' })).error).toBe('kitchen/private');
  });

  it('TC-119 a kitchen with 30 members is full', async () => {
    const kid = await makeShared();
    const { code } = await call('usman', { action: 'invite', kitchenId: kid });
    h.db.seed(`kitchens/${kid}`, { ...h.db.read(`kitchens/${kid}`), memberCount: 30 });
    const r = await call('huzaifa', { action: 'join', code });
    expect(r.status).toBe(409);
    expect(r.error).toBe('kitchen/full');
  });

  it('TC-120 an invite email with a bad address is refused and nothing is sent', async () => {
    const kid = await makeShared();
    for (const bad of ['friend@', 'friend', '@x.com', 'a b@c.com', '']) {
      expect((await call('usman', { action: 'inviteEmail', kitchenId: kid, email: bad })).error, bad).toBe('kitchen/invalid-email');
    }
    expect(mailer.sendInviteEmail).not.toHaveBeenCalled();
  });

  // KNOWN BUG (found by this test): the first invite email is not counted, because
  // invite() rewrites kitchens/{id}/private/invite without merge and wipes the
  // "emails" list that inviteEmail() had just saved. So 11 emails get through.
  it('Invite emails: at most 10 an hour per kitchen [FAILS TODAY: 11 get through]', async () => {
    const kid = await makeShared();
    for (let i = 0; i < 10; i++) expect((await call('usman', { action: 'inviteEmail', kitchenId: kid, email: `f${i}@example.com` })).status).toBe(200);
    expect((await call('usman', { action: 'inviteEmail', kitchenId: kid, email: 'f11@example.com' })).error).toBe('kitchen/too-many-emails');
  });

  it('TC-110 (extra) if the email cannot be sent the person is told (so they can share the link)', async () => {
    const kid = await makeShared();
    mailer.sendInviteEmail.mockRejectedValueOnce(new Error('smtp down'));
    const r = await call('usman', { action: 'inviteEmail', kitchenId: kid, email: 'a@example.com' });
    expect(r.error).toBe('kitchen/email-failed');
  });
});

describe('FR2.4 / FR2.8 Leave, remove, transfer', () => {
  const addItem = (kid, id, ownerId, shared) => h.db.seed(`kitchens/${kid}/items/${id}`, { name: id, ownerId, shared, addedBy: ownerId });

  it('TC-121 a member leaves: personal items go, shared items stay, activity says left', async () => {
    const { kid } = await makeFullKitchen();
    addItem(kid, 'atta', 'huzaifa', false);
    addItem(kid, 'rice', 'huzaifa', false);
    addItem(kid, 'milk', 'huzaifa', true);
    const r = await call('huzaifa', { action: 'leave', kitchenId: kid });
    expect(r).toMatchObject({ status: 200, deleted: false });
    const k = h.db.read(`kitchens/${kid}`);
    expect(k.memberIds).not.toContain('huzaifa');
    expect(k.memberCount).toBe(2);
    expect(h.db.has(`kitchens/${kid}/items/atta`)).toBe(false);
    expect(h.db.has(`kitchens/${kid}/items/rice`)).toBe(false);
    expect(h.db.has(`kitchens/${kid}/items/milk`)).toBe(true);
    expect(h.db.list(`kitchens/${kid}/activity`).map((a) => a.type)).toContain('member-left');
  });

  it('TC-121 (extra) leaving clears that kitchen as the person\'s active one', async () => {
    const { kid } = await makeFullKitchen();
    expect(h.db.read('users/huzaifa').activeKitchenId).toBe(kid);
    await call('huzaifa', { action: 'leave', kitchenId: kid });
    expect(h.db.read('users/huzaifa').activeKitchenId).toBeNull();
  });

  it('TC-122 the owner removes a member and an activity entry is written', async () => {
    const { kid } = await makeFullKitchen();
    expect((await call('usman', { action: 'removeMember', kitchenId: kid, memberId: 'emaan' })).status).toBe(200);
    expect(h.db.read(`kitchens/${kid}`).memberIds).not.toContain('emaan');
    const entry = h.db.list(`kitchens/${kid}/activity`).find((a) => a.type === 'member-removed');
    expect(entry).toMatchObject({ actorId: 'usman', targetId: 'emaan', targetName: 'Emaan Raza' });
  });

  it('TC-122 (extra) removing a member also removes their personal items', async () => {
    const { kid } = await makeFullKitchen();
    addItem(kid, 'tea', 'emaan', false);
    await call('usman', { action: 'removeMember', kitchenId: kid, memberId: 'emaan' });
    expect(h.db.has(`kitchens/${kid}/items/tea`)).toBe(false);
  });

  it('TC-123 the owner transfers ownership and stays as a member', async () => {
    const { kid } = await makeFullKitchen();
    expect((await call('usman', { action: 'transfer', kitchenId: kid, newOwnerId: 'huzaifa' })).status).toBe(200);
    expect(h.db.read(`kitchens/${kid}`).ownerId).toBe('huzaifa');
    expect(h.db.read(`kitchens/${kid}/members/huzaifa`).role).toBe('owner');
    expect(h.db.read(`kitchens/${kid}/members/usman`).role).toBe('member');
    expect(h.db.read(`kitchens/${kid}`).memberIds).toContain('usman');
  });

  it('TC-124 "make owner and leave": new owner is set and the old owner is gone', async () => {
    const { kid } = await makeFullKitchen();
    const r = await call('usman', { action: 'transfer', kitchenId: kid, newOwnerId: 'huzaifa', andLeave: true });
    expect(r.status).toBe(200);
    const k = h.db.read(`kitchens/${kid}`);
    expect(k.ownerId).toBe('huzaifa');
    expect(k.memberIds).not.toContain('usman');
  });

  it('TC-125 the last member leaving deletes the kitchen', async () => {
    const kid = await makeShared();
    const r = await call('usman', { action: 'leave', kitchenId: kid });
    expect(r.deleted).toBe(true);
    expect(h.db.has(`kitchens/${kid}`)).toBe(false);
    expect(h.db.has(`kitchens/${kid}/members/usman`)).toBe(false);
  });

  it('TC-127 the owner cannot leave without handing over', async () => {
    const { kid } = await makeFullKitchen();
    const r = await call('usman', { action: 'leave', kitchenId: kid });
    expect(r.status).toBe(409);
    expect(r.error).toBe('kitchen/transfer-first');
    expect(h.db.read(`kitchens/${kid}`).memberIds).toContain('usman');
  });

  it('TC-128 a member cannot remove another member', async () => {
    const { kid } = await makeFullKitchen();
    const r = await call('huzaifa', { action: 'removeMember', kitchenId: kid, memberId: 'emaan' });
    expect(r.status).toBe(403);
    expect(r.error).toBe('kitchen/owner-only');
    expect(h.db.read(`kitchens/${kid}`).memberIds).toContain('emaan');
  });

  it('TC-129 a member cannot transfer ownership', async () => {
    const { kid } = await makeFullKitchen();
    const r = await call('huzaifa', { action: 'transfer', kitchenId: kid, newOwnerId: 'huzaifa' });
    // Naming yourself is refused first; naming someone else is refused as owner-only.
    expect(['kitchen/already-owner', 'kitchen/owner-only']).toContain(r.error);
    const r2 = await call('huzaifa', { action: 'transfer', kitchenId: kid, newOwnerId: 'emaan' });
    expect(r2.error).toBe('kitchen/owner-only');
    expect(h.db.read(`kitchens/${kid}`).ownerId).toBe('usman');
  });

  it('TC-130 transferring to someone who is not a member is refused', async () => {
    const { kid } = await makeFullKitchen();
    const r = await call('usman', { action: 'transfer', kitchenId: kid, newOwnerId: 'outsider' });
    expect(r.status).toBe(404);
    expect(r.error).toBe('kitchen/not-a-member');
    expect(h.db.read(`kitchens/${kid}`).ownerId).toBe('usman');
  });

  it('TC-122 (extra) the owner cannot "remove" themselves (must use leave)', async () => {
    const { kid } = await makeFullKitchen();
    expect((await call('usman', { action: 'removeMember', kitchenId: kid, memberId: 'usman' })).error).toBe('kitchen/use-leave');
  });
});

describe('FR2.6 Activity written by the server', () => {
  it('TC-149 create, join and leave each write an activity entry', async () => {
    const { kid } = await makeFullKitchen();
    await call('emaan', { action: 'leave', kitchenId: kid });
    const types = h.db.list(`kitchens/${kid}/activity`).map((a) => a.type);
    expect(types).toContain('kitchen-created');
    expect(types.filter((t) => t === 'member-joined')).toHaveLength(2);
    expect(types).toContain('member-left');
  });

  it('TC-123 (extra) a transfer writes an "owner-changed" entry', async () => {
    const { kid } = await makeFullKitchen();
    await call('usman', { action: 'transfer', kitchenId: kid, newOwnerId: 'huzaifa' });
    expect(h.db.list(`kitchens/${kid}/activity`).map((a) => a.type)).toContain('owner-changed');
  });

  it('TC-138 the member name shown comes from the profile, never from the email', async () => {
    h.db.reset();   // no profile at all for this person
    const r = await handleKitchen({ action: 'create', name: 'K', type: 'shared' }, { uid: 'noprofile', email: 'secret@example.com' });
    const member = h.db.read(`kitchens/${r.body.kitchenId}/members/noprofile`);
    expect(member.name).toBe('Member');
    expect(member.name).not.toContain('@');
  });
});
