// Epic 5 server side: the hourly reminder run, who gets what, snooze/dismiss
// buttons on notifications, and the cron endpoint. In-memory Firestore, no
// emulator, no real push messages. Test names start with the Excel test case number.
import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.CRON_SECRET = 'cron-test-secret';
process.env.OTP_SECRET = 'signing-test-secret';
delete process.env.VAPID_PRIVATE_KEY;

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
vi.mock('../../api/_lib/push.js', async (orig) => {
  const real = await orig();
  h.sent = [];
  return { ...real, sendToUser: vi.fn(async (uid, msg) => { h.sent.push({ uid, ...msg }); return { sent: 1, devices: 1 }; }) };
});

const { runForUser, runAll, actOnToken, lowStockNow } = await import('../../api/_lib/reminders.js');
const push = await import('../../api/_lib/push.js');
const cron = (await import('../../api/cron/reminders.js')).default;

// 09:00 on Sun 6 Dec 2026 in Karachi (UTC+5) is 04:00 UTC.
const AT_9AM = new Date('2026-12-06T04:00:00Z');
const AT_7PM = new Date('2026-12-06T14:00:00Z');
const AT_830 = new Date('2026-12-06T03:30:00Z');
const TODAY = '2026-12-06';
const day = (n) => new Date(Date.UTC(2026, 11, 6 + n)).toISOString().slice(0, 10);

const KID = 'kitchenAAAAAAAA1';
function seedKitchen(members = ['huzaifa', 'emaan', 'usman']) {
  h.db.seed(`kitchens/${KID}`, { name: 'Git Happens', memberIds: members, ownerId: 'usman', type: 'shared' });
}
const seedUser = (uid, notifications = {}) => h.db.seed(`users/${uid}`, { name: uid, notifications: { permission: 'granted', tz: 'Asia/Karachi', ...notifications } });
const seedItem = (id, o = {}) => h.db.seed(`kitchens/${KID}/items/${id}`, {
  name: 'Yoghurt', nameKey: 'yoghurt', category: 'Dairy & eggs', expiry: day(1), mode: 'amount', amount: 500, unit: 'g',
  addedBy: 'huzaifa', ownerId: 'huzaifa', shared: true, ...o
});
const seedStock = (nk, o = {}) => h.db.seed(`kitchens/${KID}/stock/${nk.replace(/ /g, '-')}`, { name: nk, nameKey: nk, staple: false, setBy: 'huzaifa', ...o });
const msgsFor = (uid, tag) => h.sent.filter((m) => m.uid === uid && (!tag || m.tag === tag));

beforeEach(() => {
  h.db.reset();
  h.sent.length = 0;
  push.sendToUser.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('FR5.4 Daily summary, urgent alert', () => {
  it('TC-346 at 9am one summary says how many items to use soon', async () => {
    seedUser('huzaifa'); seedKitchen();
    seedItem('a', { name: 'Yoghurt', expiry: day(1) });
    seedItem('b', { name: 'Milk', nameKey: 'milk', expiry: day(1) });
    const r = await runForUser('huzaifa', { now: AT_9AM });
    expect(r.sent).toContain('summary');
    const m = msgsFor('huzaifa', 'fw-summary');
    expect(m).toHaveLength(1);
    expect(m[0].title).toBe('2 items to use soon');
    expect(m[0].body).toContain('Yoghurt tomorrow');
    expect(h.db.read('users/huzaifa').notifications.lastSummary).toBe(TODAY);
  });

  it('TC-347 an evening person gets it at 19:00 and not at 09:00', async () => {
    seedUser('huzaifa', { time: '19:00', timeChoice: 'evening' }); seedKitchen(); seedItem('a');
    expect(await runForUser('huzaifa', { now: AT_9AM })).toEqual({ skipped: 'not-their-hour' });
    expect(h.sent).toHaveLength(0);
    const r = await runForUser('huzaifa', { now: AT_7PM });
    expect(r.sent).toContain('summary');
  });

  it('TC-348 a custom time of 08:30 sends from the first run in the 8 o\'clock hour only', async () => {
    seedUser('huzaifa', { time: '08:30', timeChoice: 'custom' }); seedKitchen(); seedItem('a');
    expect(await runForUser('huzaifa', { now: AT_9AM })).toEqual({ skipped: 'not-their-hour' });
    expect((await runForUser('huzaifa', { now: AT_830 })).sent).toContain('summary');
  });

  it('TC-349 items expiring today get one urgent alert listing them all', async () => {
    seedUser('huzaifa'); seedKitchen();
    seedItem('a', { name: 'Pancake mix', nameKey: 'pancake mix', expiry: TODAY });
    seedItem('b', { name: 'Cream', nameKey: 'cream', expiry: TODAY });
    const r = await runForUser('huzaifa', { now: AT_9AM });
    expect(r.sent).toContain('urgent');
    const u = msgsFor('huzaifa', 'fw-urgent');
    expect(u).toHaveLength(1);
    expect(u[0].title).toBe('Use today: Pancake mix and Cream');
    expect(u[0].body).toBe('2 items expire today.');
    expect(u[0]).not.toHaveProperty('itemIds');
  });

  it('TC-350 a summary opens the Expiry tracker', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a');
    await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-summary')[0].url).toBe('/kitchen/expiry');
  });

  it('TC-351 a changed lead time for a category changes what is "use soon"', async () => {
    seedUser('huzaifa', { leadDays: { 'Dairy & eggs': 2 } }); seedKitchen();
    seedItem('a', { expiry: day(2) });         // 2 days away: only inside the window because of the setting
    expect((await runForUser('huzaifa', { now: AT_9AM })).soon).toBe(1);
    h.db.reset(); seedUser('huzaifa'); seedKitchen(); seedItem('a', { expiry: day(2) });
    expect((await runForUser('huzaifa', { now: AT_9AM })).soon).toBe(0);   // default dairy window is 1 day
  });

  it('TC-353 with the daily summary off, no summary is sent', async () => {
    seedUser('huzaifa', { daily: false }); seedKitchen(); seedItem('a');
    const r = await runForUser('huzaifa', { now: AT_9AM });
    expect(r.sent).not.toContain('summary');
    expect(msgsFor('huzaifa', 'fw-summary')).toHaveLength(0);
  });

  it('TC-354 with the urgent alert off, no urgent alert is sent', async () => {
    seedUser('huzaifa', { urgent: false }); seedKitchen(); seedItem('a', { expiry: TODAY });
    const r = await runForUser('huzaifa', { now: AT_9AM });
    expect(r.sent).not.toContain('urgent');
    expect(r.sent).toContain('summary');
  });

  it('TC-355 running the job three times still sends one summary (and one urgent alert) a day', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a', { expiry: TODAY });
    for (let i = 0; i < 3; i++) await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-summary')).toHaveLength(1);
    expect(msgsFor('huzaifa', 'fw-urgent')).toHaveLength(1);
  });

  it('TC-356 / TC-318 / TC-368 an item with no date never appears in any notification', async () => {
    seedUser('huzaifa'); seedKitchen();
    seedItem('a', { name: 'Salt', nameKey: 'salt', category: 'Spices', expiry: null });
    const r = await runForUser('huzaifa', { now: AT_9AM });
    expect(r).toMatchObject({ soon: 0, today: 0, sent: [] });
    expect(h.sent).toHaveLength(0);
  });

  it('TC-356 (extra) an item already past its date is not reminded about', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a', { expiry: day(-2) });
    expect((await runForUser('huzaifa', { now: AT_9AM })).soon).toBe(0);
  });

  it('TC-357 (server) an invalid time value in settings falls back to 9am', async () => {
    seedUser('huzaifa', { time: '25:99' }); seedKitchen(); seedItem('a');
    expect((await runForUser('huzaifa', { now: AT_9AM })).sent).toContain('summary');
  });

  it('TC-346 (extra) a person with no profile is skipped, not crashed on', async () => {
    expect(await runForUser('ghost', { now: AT_9AM })).toEqual({ skipped: 'no-profile' });
  });

  it('TC-336 (test button) "send a test reminder" ignores the hour', async () => {
    seedUser('huzaifa', { time: '19:00' }); seedKitchen(); seedItem('a');
    const r = await runForUser('huzaifa', { now: AT_9AM, force: true });
    expect(r.sent).toContain('summary');
  });
});

describe('FR5.2 Shared-item reminder routing', () => {
  async function runEveryone() {
    for (const u of ['huzaifa', 'emaan', 'usman']) await runForUser(u, { now: AT_9AM });
  }

  it('TC-359 / TC-360 / TC-361 the person who added it and opted-in members are reminded, others are not', async () => {
    seedKitchen();
    seedUser('huzaifa');
    seedUser('emaan', { sharedKitchens: { [KID]: true } });
    seedUser('usman');
    seedItem('yog');   // shared, added by huzaifa
    await runEveryone();
    expect(msgsFor('huzaifa', 'fw-summary')).toHaveLength(1);   // TC-359
    expect(msgsFor('emaan', 'fw-summary')).toHaveLength(1);     // TC-360
    expect(msgsFor('usman', 'fw-summary')).toHaveLength(0);     // TC-361
  });

  it('TC-362 / TC-363 opting in adds a person, opting out removes them', async () => {
    seedKitchen(); seedUser('huzaifa'); seedUser('emaan'); seedUser('usman', { sharedKitchens: { [KID]: true } });
    seedItem('yog');
    await runEveryone();
    expect(msgsFor('usman')).not.toHaveLength(0);      // TC-362
    h.sent.length = 0;
    h.db.seed('users/usman', { name: 'usman', notifications: { permission: 'granted', tz: 'Asia/Karachi', sharedKitchens: { [KID]: false } } });
    await runForUser('usman', { now: AT_9AM });
    expect(msgsFor('usman')).toHaveLength(0);          // TC-363
  });

  it('TC-364 a personal item only reaches its owner, even if everyone opted in', async () => {
    seedKitchen();
    for (const u of ['huzaifa', 'emaan', 'usman']) seedUser(u, { sharedKitchens: { [KID]: true } });
    seedItem('mine', { shared: false });   // personal, huzaifa
    await runEveryone();
    expect(msgsFor('huzaifa', 'fw-summary')).toHaveLength(1);
    expect(msgsFor('emaan')).toHaveLength(0);
    expect(msgsFor('usman')).toHaveLength(0);
  });

  it('TC-365 only the chosen kitchen\'s shared items send reminders', async () => {
    seedKitchen(['huzaifa', 'emaan']);
    h.db.seed('kitchens/otherKitchen0001', { name: 'Hostel', memberIds: ['huzaifa', 'emaan'], ownerId: 'huzaifa', type: 'shared' });
    h.db.seed('kitchens/otherKitchen0001/items/x', { name: 'Paneer', nameKey: 'paneer', category: 'Dairy & eggs', expiry: day(1), addedBy: 'huzaifa', ownerId: 'huzaifa', shared: true });
    seedUser('huzaifa'); seedUser('emaan', { sharedKitchens: { [KID]: true } });
    seedItem('yog');
    await runForUser('emaan', { now: AT_9AM });
    const body = msgsFor('emaan', 'fw-summary')[0].body;
    expect(body).toContain('Yoghurt');
    expect(body).not.toContain('Paneer');
  });

  it('TC-366 an adder who left the kitchen gets nothing, opted-in members still do', async () => {
    seedKitchen(['emaan', 'usman']);          // huzaifa left
    seedUser('huzaifa'); seedUser('emaan', { sharedKitchens: { [KID]: true } }); seedUser('usman');
    seedItem('yog');
    await runEveryone();
    expect(msgsFor('huzaifa')).toHaveLength(0);
    expect(msgsFor('emaan', 'fw-summary')).toHaveLength(1);
  });

  it('TC-367 the adder who is also opted in receives only one reminder', async () => {
    seedKitchen(); seedUser('huzaifa', { sharedKitchens: { [KID]: true } });
    seedItem('yog');
    await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-summary')).toHaveLength(1);
    expect(msgsFor('huzaifa', 'fw-summary')[0].title).toBe('1 item to use soon');
  });
});

describe('FR3.18 / FR5.3 Low-stock alerts', () => {
  it('TC-369 low-stock goes to the person who set it and to opted-in members, not everyone', async () => {
    seedKitchen();
    seedUser('huzaifa'); seedUser('emaan', { sharedKitchens: { [KID]: true } }); seedUser('usman');
    seedStock('cooking oil', { staple: true, name: 'Cooking oil', unit: 'ml' });   // no oil in the kitchen: finished
    for (const u of ['huzaifa', 'emaan', 'usman']) await runForUser(u, { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-lowstock')).toHaveLength(1);
    expect(msgsFor('emaan', 'fw-lowstock')).toHaveLength(1);
    expect(msgsFor('usman', 'fw-lowstock')).toHaveLength(0);
    expect(msgsFor('huzaifa', 'fw-lowstock')[0].title).toBe('Finished: Cooking oil');
  });

  it('TC-389 an item with a level set sends one alert when it drops to that level, and not again', async () => {
    seedKitchen(); seedUser('huzaifa');
    seedStock('milk', { name: 'Milk', lowAt: 1000, unit: 'ml' });
    h.db.seed(`kitchens/${KID}/items/m1`, { name: 'Milk', nameKey: 'milk', category: 'Dairy & eggs', expiry: day(10), mode: 'amount', amount: 500, unit: 'ml', addedBy: 'huzaifa', ownerId: 'huzaifa', shared: true });
    await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-lowstock')).toHaveLength(1);
    expect(msgsFor('huzaifa', 'fw-lowstock')[0].title).toBe('Running low: Milk');
    await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-lowstock')).toHaveLength(1);   // not told twice
  });

  it('TC-390 no alert for an item with no level that is not a staple', async () => {
    seedKitchen(); seedUser('huzaifa');
    seedStock('milk', { name: 'Milk', staple: false });
    await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-lowstock')).toHaveLength(0);
  });

  it('TC-391 with low-stock alerts off, none are sent', async () => {
    seedKitchen(); seedUser('huzaifa', { lowStock: false });
    seedStock('cooking oil', { staple: true, name: 'Cooking oil', unit: 'ml' });
    await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-lowstock')).toHaveLength(0);
  });

  it('TC-389 (instant) taking something out triggers the low-stock push straight away, once', async () => {
    seedKitchen(); seedUser('huzaifa'); seedUser('emaan');
    seedStock('milk', { name: 'Milk', lowAt: 1000, unit: 'ml' });
    h.db.seed(`kitchens/${KID}/items/m1`, { name: 'Milk', nameKey: 'milk', category: 'Dairy & eggs', expiry: day(10), mode: 'amount', amount: 400, unit: 'ml', addedBy: 'huzaifa', ownerId: 'huzaifa', shared: true });
    const a = await lowStockNow(KID, 'huzaifa', AT_9AM);
    expect(a).toEqual({ ok: true, sent: 1 });
    expect(msgsFor('emaan')).toHaveLength(0);                   // did not set it, did not opt in
    expect(await lowStockNow(KID, 'huzaifa', AT_9AM)).toEqual({ ok: true, sent: 0 });
  });

  it('TC-389 (extra) a person who is not in the kitchen cannot trigger the check', async () => {
    seedKitchen(); seedUser('huzaifa');
    expect(await lowStockNow(KID, 'outsider', AT_9AM)).toEqual({ ok: false });
  });
});

describe('FR5.6 Snooze, dismiss, weekly back-off', () => {
  it('TC-370 / TC-371 snooze (from the notification button) hides it until tomorrow', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a');
    const r = await actOnToken({ uid: 'huzaifa', ids: ['a'] }, 'snooze', AT_9AM);
    expect(r).toMatchObject({ ok: true, snoozed: 1, maxed: 0 });
    expect(h.db.read('users/huzaifa').notifications.snoozed.a).toEqual({ until: day(1), count: 1 });
    // hidden today...
    expect((await runForUser('huzaifa', { now: AT_9AM, force: true })).soon).toBe(0);
  });

  it('TC-370 (extra) ...and back the next day if still inside the window', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a', { expiry: day(2) });
    h.db.seed('users/huzaifa', { name: 'h', notifications: { permission: 'granted', tz: 'Asia/Karachi', leadDays: { 'Dairy & eggs': 3 }, snoozed: { a: { until: day(1), count: 1 } } } });
    expect((await runForUser('huzaifa', { now: AT_9AM, force: true })).soon).toBe(0);
    const tomorrow9am = new Date('2026-12-07T04:00:00Z');
    expect((await runForUser('huzaifa', { now: tomorrow9am, force: true })).soon).toBe(1);
  });

  it('TC-372 / TC-374 dismiss hides it until the date changes (TC-373)', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a');
    expect(await actOnToken({ uid: 'huzaifa', ids: ['a'] }, 'dismiss', AT_9AM)).toMatchObject({ ok: true });
    expect(h.db.read('users/huzaifa').notifications.dismissed.a).toBe(day(1));
    expect((await runForUser('huzaifa', { now: AT_9AM, force: true })).soon).toBe(0);
    seedItem('a', { expiry: day(2), category: 'Vegetables' });   // date changed
    expect((await runForUser('huzaifa', { now: AT_9AM, force: true })).soon).toBe(1);
  });

  it('TC-375 after three ignored weeks the summary switches to weekly', async () => {
    seedUser('huzaifa', { lastOpened: day(-21) }); seedKitchen(); seedItem('a');
    await runForUser('huzaifa', { now: AT_9AM });
    const n = h.db.read('users/huzaifa').notifications;
    expect(n.weekly).toBe(true);
    expect(n.weeklyAuto).toBe(true);
    expect(n.ignoredWeeks).toBe(3);
  });

  it('TC-375 (extra) a weekly summary has the "Your week" wording and is sent at most every 7 days', async () => {
    seedUser('huzaifa', { weekly: true, weeklyAuto: true, lastOpened: day(-21), lastSummary: day(-3) }); seedKitchen(); seedItem('a');
    await runForUser('huzaifa', { now: AT_9AM });
    expect(h.sent).toHaveLength(0);                                      // only 3 days since the last one
    h.db.seed('users/huzaifa', { name: 'h', notifications: { permission: 'granted', tz: 'Asia/Karachi', weekly: true, weeklyAuto: true, lastOpened: day(-21), lastSummary: day(-7) } });
    await runForUser('huzaifa', { now: AT_9AM });
    expect(msgsFor('huzaifa', 'fw-summary')[0].title).toMatch(/^Your week: /);
  });

  it('TC-376 opening the app (or pressing a button) resets the back-off to daily', async () => {
    seedUser('huzaifa', { weekly: true, weeklyAuto: true, lastOpened: day(-30) }); seedKitchen();
    await actOnToken({ uid: 'huzaifa', ids: [] }, 'snooze', AT_9AM);
    const n = h.db.read('users/huzaifa').notifications;
    expect(n.weekly).toBe(false);
    expect(n.weeklyAuto).toBe(false);
    expect(n.lastOpened).toBe(TODAY);
  });

  it('TC-377 the fourth snooze is refused (only dismiss is left)', async () => {
    seedUser('huzaifa', { snoozed: { a: { until: day(-1), count: 3 } } }); seedKitchen(); seedItem('a');
    const r = await actOnToken({ uid: 'huzaifa', ids: ['a'] }, 'snooze', AT_9AM);
    expect(r).toMatchObject({ snoozed: 0, maxed: 1 });
    expect(h.db.read('users/huzaifa').notifications.snoozed.a.count).toBe(3);
  });

  it('TC-378 the snooze count is per item: Eggs can still be snoozed after Milk used all 3', async () => {
    seedUser('huzaifa', { snoozed: { milk: { until: day(-1), count: 3 } } }); seedKitchen();
    const r = await actOnToken({ uid: 'huzaifa', ids: ['milk', 'eggs'] }, 'snooze', AT_9AM);
    expect(r).toMatchObject({ snoozed: 1, maxed: 1 });
    expect(h.db.read('users/huzaifa').notifications.snoozed.eggs.count).toBe(1);
  });

  it('TC-380 snoozing or dismissing an item that no longer exists does not crash', async () => {
    seedUser('huzaifa'); seedKitchen();
    await expect(actOnToken({ uid: 'huzaifa', ids: ['gone'] }, 'dismiss', AT_9AM)).resolves.toMatchObject({ ok: true });
    await expect(actOnToken({ uid: 'huzaifa', ids: ['gone'] }, 'snooze', AT_9AM)).resolves.toMatchObject({ ok: true });
    expect(h.db.read('users/huzaifa').notifications.dismissed || {}).not.toHaveProperty('gone');
  });

  it('TC-380 (extra) odd item ids in a token are ignored', async () => {
    seedUser('huzaifa'); seedKitchen();
    const r = await actOnToken({ uid: 'huzaifa', ids: ['../../x', 'a b', 123, 'ok_id-1'] }, 'snooze', AT_9AM);
    expect(r.snoozed).toBe(1);
  });

  it('TC-380 (extra) a token for a person with no profile does nothing', async () => {
    expect(await actOnToken({ uid: 'ghost', ids: ['a'] }, 'snooze', AT_9AM)).toEqual({ ok: false });
  });
});

describe('Forged and signed notification buttons (TC-379)', () => {
  it('TC-379 a token made by the server is read back correctly', () => {
    const t = push.signAction({ uid: 'huzaifa', ids: ['a', 'b'], d: TODAY });
    expect(push.readAction(t)).toEqual({ uid: 'huzaifa', ids: ['a', 'b'], d: TODAY });
  });

  it('TC-379 a tampered token is refused', () => {
    const t = push.signAction({ uid: 'huzaifa', ids: ['a'], d: TODAY });
    const [body, sig] = t.split('.');
    const forgedBody = Buffer.from(JSON.stringify({ uid: 'emaan', ids: ['a'], d: TODAY })).toString('base64url');
    expect(push.readAction(`${forgedBody}.${sig}`)).toBeNull();
    expect(push.readAction(`${body}.${sig.slice(0, -2)}AA`)).toBeNull();
    expect(push.readAction(`${body}.`)).toBeNull();
    expect(push.readAction('garbage')).toBeNull();
    expect(push.readAction('')).toBeNull();
    expect(push.readAction(undefined)).toBeNull();
  });

  it('TC-379 (HTTP) the notifications endpoint rejects a forged snooze link and leaves data alone', async () => {
    const handler = (await import('../../api/notifications.js')).default;
    seedUser('emaan');
    const res = { status(c) { this.code = c; return this; }, json(b) { this.out = b; return this; }, setHeader() {} };
    await handler({ method: 'POST', headers: {}, body: { action: 'act', what: 'snooze', token: 'forged.token' } }, res);
    expect(res.code).toBe(400);
    expect(res.out.error).toBe('push/bad-token');
    expect(h.db.read('users/emaan').notifications.snoozed).toBeUndefined();
  });

  it('TC-379 (HTTP) only "snooze" and "dismiss" are accepted as actions', async () => {
    const handler = (await import('../../api/notifications.js')).default;
    const res = { status(c) { this.code = c; return this; }, json(b) { this.out = b; return this; }, setHeader() {} };
    const token = push.signAction({ uid: 'emaan', ids: ['a'], d: TODAY });
    await handler({ method: 'POST', headers: {}, body: { action: 'act', what: 'delete-everything', token } }, res);
    expect(res.code).toBe(400);
    expect(res.out.error).toBe('push/bad-action');
  });

  it('TC-336 (HTTP) subscribing or testing needs a signed-in user', async () => {
    const handler = (await import('../../api/notifications.js')).default;
    const res = { status(c) { this.code = c; return this; }, json(b) { this.out = b; return this; }, setHeader() {} };
    await handler({ method: 'POST', headers: {}, body: { action: 'test' } }, res);
    expect(res.code).toBe(401);
  });
});

describe('FR5.1 Push set-up on the server', () => {
  it('TC-344 with no push keys nothing breaks: the message is only logged and in-app reminders still work', async () => {
    const real = await vi.importActual('../../api/_lib/push.js');
    h.db.seed('pushSubs/s1', { uid: 'huzaifa', endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } });
    delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; delete process.env.FIREBASE_SERVICE_ACCOUNT;
    const r = await real.sendToUser('huzaifa', { title: 'T', body: 'B' });
    expect(r).toMatchObject({ sent: 0, dev: true });
    expect(real.pushConfigured()).toBe(false);
  });

  it('TC-336 only https push addresses with keys can be saved as a device', async () => {
    const real = await vi.importActual('../../api/_lib/push.js');
    await expect(real.saveSubscription('huzaifa', { endpoint: 'http://insecure', keys: { p256dh: 'a', auth: 'b' } })).rejects.toMatchObject({ code: 'push/bad-subscription' });
    await expect(real.saveSubscription('huzaifa', { endpoint: 'https://ok.example/1' })).rejects.toMatchObject({ code: 'push/bad-subscription' });
    await expect(real.saveSubscription('huzaifa', null)).rejects.toMatchObject({ code: 'push/bad-subscription' });
    await real.saveSubscription('huzaifa', { endpoint: 'https://ok.example/1', keys: { p256dh: 'a', auth: 'b' } }, 'Chrome');
    expect(h.db.list('pushSubs')).toHaveLength(1);
  });

  it('TC-338 turning reminders off removes this device, but only for its owner', async () => {
    const real = await vi.importActual('../../api/_lib/push.js');
    await real.saveSubscription('huzaifa', { endpoint: 'https://ok.example/1', keys: { p256dh: 'a', auth: 'b' } });
    await real.removeSubscription('emaan', 'https://ok.example/1');
    expect(h.db.list('pushSubs')).toHaveLength(1);
    await real.removeSubscription('huzaifa', 'https://ok.example/1');
    expect(h.db.list('pushSubs')).toHaveLength(0);
  });
});

describe('Hourly job (cron)', () => {
  const res = () => ({ status(c) { this.code = c; return this; }, json(b) { this.out = b; return this; }, setHeader() {} });

  it('TC-346 (cron) refuses anyone without the secret', async () => {
    for (const authorization of [undefined, 'Bearer wrong', 'Bearer ', 'Bearer cron-test-secre']) {
      const r = res();
      await cron({ method: 'GET', headers: authorization ? { authorization } : {} }, r);
      expect(r.code, String(authorization)).toBe(401);
    }
  });

  it('TC-346 (cron) with the secret it runs for everyone who has a device subscribed', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a');
    h.db.seed('pushSubs/s1', { uid: 'huzaifa', endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } });
    const r = res();
    // Not at 9am Karachi time, so it should run but send nothing; we only check it works and counts people.
    await cron({ method: 'GET', headers: { authorization: 'Bearer cron-test-secret' } }, r);
    expect(r.code).toBe(200);
    expect(r.out.users).toBe(1);
  });

  it('TC-346 (cron) runAll counts one person once even with two devices', async () => {
    seedUser('huzaifa'); seedKitchen(); seedItem('a');
    h.db.seed('pushSubs/s1', { uid: 'huzaifa', endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } });
    h.db.seed('pushSubs/s2', { uid: 'huzaifa', endpoint: 'https://push.example/2', keys: { p256dh: 'a', auth: 'b' } });
    expect((await runAll(AT_9AM)).users).toBe(1);
  });

  it('TC-346 (cron) other methods are refused', async () => {
    const r = res();
    await cron({ method: 'DELETE', headers: {} }, r);
    expect(r.code).toBe(405);
  });
});
