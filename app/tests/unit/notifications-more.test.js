// Epic 5: timing, wording, and in-browser reminder helpers.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { settingsOf, validTime, leadFor, localNow, addDays, daysBetween, dueNow, canSnooze, snoozeEntry, summaryMessage, urgentMessage, lowStockMessage, TIME_CHOICES, MAX_SNOOZES, IGNORED_WEEKS_FOR_WEEKLY } from '../../src/lib/notifications';

const h = vi.hoisted(() => ({ updates: [] }));
vi.mock('../../src/firebase', () => ({ db: {} }));
vi.mock('../../src/lib/profile', () => ({ profileRef: (uid) => ({ path: `users/${uid}` }) }));
vi.mock('../../src/lib/sync', () => ({ queued: (p) => p }));
vi.mock('firebase/firestore', () => ({
  updateDoc: async (ref, data) => { h.updates.push({ path: ref.path, data }); },
  serverTimestamp: () => '__ts__', deleteField: () => '__delete__'
}));
const rem = await import('../../src/lib/reminders.js');
beforeEach(() => { h.updates.length = 0; });

const entry = (name, days, id = name) => ({ id, name, days });

describe('FR5.4 Time and settings', () => {
  it('TC-346 / TC-347 the morning time is 09:00 and the evening time is 19:00', () => expect(TIME_CHOICES).toEqual({ morning: '09:00', evening: '19:00' }));
  it('TC-347 choosing evening gives 19:00; TC-348 a custom time 08:30 is kept', () => {
    expect(settingsOf({ notifications: { time: '19:00' } })).toMatchObject({ time: '19:00', timeChoice: 'evening' });
    expect(settingsOf({ notifications: { time: '08:30' } })).toMatchObject({ time: '08:30', timeChoice: 'custom' });
  });
  it('TC-357 an invalid time (25:99, 24:00, 9:00, "abc") is rejected and 09:00 is used', () => {
    for (const t of ['25:99', '24:00', '9:00', 'abc', '', null, 900, '12:60']) { expect(validTime(t), String(t)).toBe(false); expect(settingsOf({ notifications: { time: t } }).time, String(t)).toBe('09:00'); }
    for (const t of ['00:00', '08:30', '19:00', '23:59']) expect(validTime(t), t).toBe(true);
  });
  it('TC-352 settings that were turned off stay off; everything is on by default', () => {
    expect(settingsOf({ notifications: { daily: false, urgent: false, lowStock: false } })).toMatchObject({ daily: false, urgent: false, lowStock: false });
    expect(settingsOf(null)).toMatchObject({ daily: true, urgent: true, lowStock: true, tz: 'Asia/Karachi', weekly: false });
  });
  it('TC-358 lead time 0 to 30 days is accepted, outside it the default is used', () => {
    expect(leadFor('Dairy & eggs', { 'Dairy & eggs': 0 })).toBe(0);
    expect(leadFor('Dairy & eggs', { 'Dairy & eggs': 30 })).toBe(30);
    expect(leadFor('Dairy & eggs', { 'Dairy & eggs': 45 })).toBe(1);
    expect(leadFor('Dairy & eggs', { 'Dairy & eggs': 2.5 })).toBe(1);
  });
  it('TC-346 local time: 04:00 UTC is 09:00 in Karachi; an invalid time zone falls back to Karachi', () => {
    const now = new Date('2026-12-06T04:00:00Z');
    expect(localNow('Asia/Karachi', now)).toMatchObject({ date: '2026-12-06', hour: 9 });
    expect(localNow('Not/AZone', now)).toMatchObject({ date: '2026-12-06', hour: 9 });
    expect(localNow('UTC', now).hour).toBe(4);
  });
  it('TC-346 (extra) late evening Karachi is already the next day in the date', () => expect(localNow('Asia/Karachi', new Date('2026-12-06T20:00:00Z')).date).toBe('2026-12-07'));
  it('TC-355 the daily summary is due only in the chosen hour and only once a day', () => {
    const s = settingsOf({ notifications: {} });
    expect(dueNow({ settings: s, local: { hour: 9, date: '2026-12-06' }, lastSummary: undefined })).toBe(true);
    expect(dueNow({ settings: s, local: { hour: 10, date: '2026-12-06' }, lastSummary: undefined })).toBe(false);
    expect(dueNow({ settings: s, local: { hour: 9, date: '2026-12-06' }, lastSummary: '2026-12-06' })).toBe(false);
    expect(dueNow({ settings: s, local: { hour: 9, date: '2026-12-06' }, lastSummary: '2026-12-05' })).toBe(true);
  });
  it('TC-347 an evening person is due at 19 and not at 9', () => {
    const s = settingsOf({ notifications: { time: '19:00' } });
    expect(dueNow({ settings: s, local: { hour: 19, date: 'd' } })).toBe(true);
    expect(dueNow({ settings: s, local: { hour: 9, date: 'd' } })).toBe(false);
  });
  it('date helpers cross month ends', () => { expect(addDays('2026-12-31', 1)).toBe('2027-01-01'); expect(daysBetween('2026-12-06', '2027-01-05')).toBe(30); });
});

describe('FR5.6 Snooze rules', () => {
  const s = (snoozed) => settingsOf({ notifications: { snoozed } });
  it('TC-377 three snoozes are allowed, the fourth is not', () => {
    expect(MAX_SNOOZES).toBe(3);
    expect(canSnooze(s({ a: { until: 'x', count: 2 } }), 'a')).toBe(true);
    expect(canSnooze(s({ a: { until: 'x', count: 3 } }), 'a')).toBe(false);
    expect(snoozeEntry(s({ a: { count: 3 } }), 'a', '2026-12-06')).toBeNull();
  });
  it('TC-370 a snooze hides it until tomorrow and counts up', () => expect(snoozeEntry(s({}), 'a', '2026-12-06')).toEqual({ until: '2026-12-07', count: 1 }));
  it('TC-378 the count is per item', () => { expect(canSnooze(s({ milk: { count: 3 } }), 'eggs')).toBe(true); expect(snoozeEntry(s({ milk: { count: 3 } }), 'eggs', '2026-12-06').count).toBe(1); });
  it('TC-375 weekly summary after three ignored weeks', () => expect(IGNORED_WEEKS_FOR_WEEKLY).toBe(3));
});

describe('Notification wording', () => {
  it('TC-346 "1 item to use soon" / "2 items to use soon" and the items are named', () => {
    expect(summaryMessage([entry('Yoghurt', 1)]).title).toBe('1 item to use soon');
    const m = summaryMessage([entry('Yoghurt', 1), entry('Milk', 0)]);
    expect(m.title).toBe('2 items to use soon');
    expect(m.body).toBe('Yoghurt tomorrow · Milk today');
    expect(m.url).toBe('/kitchen/expiry');
  });
  it('TC-346 (extra) more than 4 items says "and N more"; a quiet day sends nothing', () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => entry(n, 2));
    expect(summaryMessage(many).body).toMatch(/· and 2 more$/);
    expect(summaryMessage([])).toBeNull();
  });
  it('TC-375 weekly wording', () => expect(summaryMessage([entry('A', 2), entry('B', 3)], true).title).toBe('Your week: 2 items to use soon'));
  it('TC-349 the urgent alert lists what expires today', () => {
    expect(urgentMessage([entry('Pancake mix', 0)])).toMatchObject({ title: 'Use today: Pancake mix', body: 'It expires today.', url: '/kitchen/expiry' });
    expect(urgentMessage([entry('A', 0), entry('B', 0), entry('C', 0)]).title).toBe('Use today: A, B and 1 more');
    expect(urgentMessage([])).toBeNull();
  });
  it('TC-389 low-stock wording: running low vs finished', () => {
    expect(lowStockMessage([{ name: 'Milk', state: 'low' }]).title).toBe('Running low: Milk');
    expect(lowStockMessage([{ name: 'Oil', state: 'finished' }]).title).toBe('Finished: Oil');
    expect(lowStockMessage([{ name: 'Milk', state: 'low' }, { name: 'Oil', state: 'finished' }]).body).toBe('Also finished: Oil.');
    expect(lowStockMessage([])).toBeNull();
  });
});

describe('FR5.1 Push permission and iPhone guidance (browser helpers)', () => {
  const setEnv = ({ ua = 'Mozilla/5.0 (Windows NT 10.0)', standalone = false, push = true, permission = 'default', touch = 0 } = {}) => {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ua, maxTouchPoints: touch, standalone: false, ...(push ? { serviceWorker: {} } : {}) }, configurable: true });
    const win = { matchMedia: () => ({ matches: standalone }) };
    if (push) { win.Notification = { permission }; win.PushManager = {}; }
    globalThis.window = win;
    globalThis.Notification = win.Notification;
  };
  it('TC-339 iPhone in Safari (not installed) needs "Add to Home Screen"', () => {
    setEnv({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', standalone: false });
    expect(rem.pushSupport()).toMatchObject({ isIOS: true, standalone: false, needsInstall: true });
  });
  it('TC-589 iPhone with the app installed on the Home Screen does not need install', () => {
    setEnv({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', standalone: true });
    expect(rem.pushSupport()).toMatchObject({ isIOS: true, needsInstall: false, supported: true });
  });
  it('TC-342 an old browser without push is reported as unsupported', () => {
    setEnv({ push: false });
    expect(rem.pushSupport()).toMatchObject({ supported: false, permission: 'unsupported' });
  });
  it('TC-343 (state) a fresh visit shows permission "default": the browser box has not been asked for', () => {
    setEnv({ permission: 'default' });
    expect(rem.pushSupport().permission).toBe('default');
  });
  it('TC-341 a blocked browser reports "denied"', () => { setEnv({ permission: 'denied' }); expect(rem.pushSupport().permission).toBe('denied'); });
  it('TC-336 desktop Chrome is supported and needs no install', () => { setEnv(); expect(rem.pushSupport()).toMatchObject({ supported: true, needsInstall: false, isIOS: false }); });
});

describe('FR5.6 In-app snooze / dismiss / back-off', () => {
  it('TC-370 in-app snooze writes the snooze for each item', async () => {
    const r = await rem.snoozeItems('u1', { notifications: {} }, ['a', 'b']);
    expect(r).toEqual({ maxed: 0 });
    expect(Object.keys(h.updates[0].data)).toEqual(expect.arrayContaining(['notifications.snoozed.a', 'notifications.snoozed.b']));
  });
  it('TC-377 an item snoozed 3 times cannot be snoozed again, and is counted as "maxed"', async () => {
    const r = await rem.snoozeItems('u1', { notifications: { snoozed: { a: { until: 'x', count: 3 } } } }, ['a']);
    expect(r).toEqual({ maxed: 1 });
    expect(h.updates).toHaveLength(0);
  });
  it('TC-372 dismiss remembers the date that was dismissed', async () => {
    await rem.dismissItems('u1', [{ id: 'a', expiry: '2026-12-07' }]);
    expect(h.updates[0].data['notifications.dismissed.a']).toBe('2026-12-07');
  });
  it('TC-376 opening the app resets an automatic weekly summary back to daily', async () => {
    await rem.markOpened('u1', { notifications: { weekly: true, weeklyAuto: true, lastOpened: '2020-01-01' } });
    expect(h.updates[0].data).toMatchObject({ 'notifications.weekly': false, 'notifications.weeklyAuto': false, 'notifications.ignoredWeeks': 0 });
  });
  it('TC-376 (extra) opening twice on the same day writes nothing the second time', () => {
    const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    expect(rem.markOpened('u1', { notifications: { lastOpened: iso } })).toBeNull();
  });
  it('TC-260 / TC-344 the instant low-stock call is skipped when offline (no crash)', () => {
    const f = vi.fn(); globalThis.fetch = f;
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
    rem.stockChanged({ id: 'K1' }, { uid: 'u1', getIdToken: async () => 't' });
    expect(f).not.toHaveBeenCalled();
  });
  it('TC-338 / TC-336 the settings write only changes the keys it is given', async () => {
    await rem.saveNotif('u1', { daily: false, snoozed: undefined });
    expect(h.updates[0].data).toMatchObject({ 'notifications.daily': false, 'notifications.snoozed': '__delete__' });
  });
});
