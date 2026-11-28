// Epic 5: reminder rules (F35–F40, SRS FR5.1–FR5.3).
import { describe, it, expect } from 'vitest';
import {
  settingsOf, buildReminders, summaryMessage, urgentMessage, lowStockMessage,
  snoozeEntry, canSnooze, dueNow, localNow, daysBetween, addDays, leadFor
} from '../../src/lib/notifications.js';
import { CATALOG } from '../../src/lib/catalog.js';

const TODAY = '2026-11-28';
const item = (id, name, category, days, extra = {}) => ({
  id, name, nameKey: name.toLowerCase(), category, mode: 'amount', amount: 1000, unit: 'g',
  expiry: days === null ? null : addDays(TODAY, days), addedBy: 'me', ownerId: 'me', shared: false, ...extra
});
const run = (items, notifications = {}, uid = 'me', stock = []) => buildReminders({
  uid, kitchens: [{ id: 'k1', name: 'Hostel B', items, stock }], settings: settingsOf({ notifications }), today: TODAY, catalog: CATALOG
});

describe('defaults (SRS settings table)', () => {
  it('on by default, 9am, Karachi time', () => {
    const s = settingsOf({});
    expect(s.daily && s.urgent && s.lowStock).toBe(true);
    expect(s.time).toBe('09:00');
    expect(s.timeChoice).toBe('morning');
    expect(s.tz).toBe('Asia/Karachi');
  });
  it('lead times per category, with overrides (Q26)', () => {
    expect(leadFor('Dairy & eggs')).toBe(1);
    expect(leadFor('Vegetables')).toBe(3);
    expect(leadFor('Grains & rice')).toBe(7);
    expect(leadFor('Vegetables', { Vegetables: 5 })).toBe(5);
  });
});

describe('what goes in the reminders', () => {
  it('only items inside their window, soonest first; no date or expired = no reminder', () => {
    const r = run([
      item('a', 'Tomatoes', 'Vegetables', 3),
      item('b', 'Spinach', 'Vegetables', 5),
      item('c', 'Chicken', 'Meat & fish', 0),
      item('d', 'Salt', 'Spices', null),
      item('e', 'Milk', 'Dairy & eggs', -2)
    ]);
    expect(r.soon.map((x) => x.name)).toEqual(['Chicken', 'Tomatoes']);
    expect(r.dueToday.map((x) => x.name)).toEqual(['Chicken']);
  });

  it('shared items: the person who added it, and opted-in members only (F37)', () => {
    const shared = item('s', 'Yoghurt', 'Dairy & eggs', 1, { addedBy: 'ali', ownerId: 'ali', shared: true });
    expect(run([shared], {}, 'me').soon).toHaveLength(0);
    expect(run([shared], { sharedKitchens: { k1: true } }, 'me').soon).toHaveLength(1);
    expect(run([shared], {}, 'ali').soon).toHaveLength(1);
    const private_ = item('p', 'Paneer', 'Dairy & eggs', 1, { addedBy: 'ali', ownerId: 'ali', shared: false });
    expect(run([private_], { sharedKitchens: { k1: true } }, 'me').soon).toHaveLength(0);
  });

  it('snoozed until tomorrow, dismissed until the date changes (F39)', () => {
    const it1 = item('a', 'Tomatoes', 'Vegetables', 2);
    expect(run([it1], { snoozed: { a: { until: addDays(TODAY, 1), count: 1 } } }).soon).toHaveLength(0);
    expect(run([it1], { snoozed: { a: { until: TODAY, count: 1 } } }).soon).toHaveLength(1);
    expect(run([it1], { dismissed: { a: it1.expiry } }).soon).toHaveLength(0);
    expect(run([it1], { dismissed: { a: addDays(TODAY, 9) } }).soon).toHaveLength(1);
  });

  it('snooze: 1 day, up to 3 times (Q30)', () => {
    let s = settingsOf({});
    for (let i = 1; i <= 3; i++) {
      const e = snoozeEntry(s, 'a', TODAY);
      expect(e).toEqual({ until: '2026-11-29', count: i });
      s = settingsOf({ notifications: { snoozed: { a: e } } });
    }
    expect(canSnooze(s, 'a')).toBe(false);
    expect(snoozeEntry(s, 'a', TODAY)).toBeNull();
  });
});

describe('messages', () => {
  it('one summary that names the items', () => {
    const r = run([item('a', 'Tomatoes', 'Vegetables', 3), item('c', 'Chicken', 'Meat & fish', 0)]);
    const m = summaryMessage(r.soon);
    expect(m.title).toBe('2 items to use soon');
    expect(m.body).toBe('Chicken today · Tomatoes in 3 days');
    expect(m.url).toBe('/kitchen/expiry');
    expect(summaryMessage([])).toBeNull();
    expect(summaryMessage(r.soon, true).title).toMatch(/^Your week/);
  });
  it('one urgent alert for everything due today (F36)', () => {
    const r = run([item('c', 'Chicken', 'Meat & fish', 0), item('y', 'Yoghurt', 'Dairy & eggs', 0)]);
    expect(urgentMessage(r.dueToday).title).toBe('Use today: Chicken and Yoghurt');
    expect(urgentMessage([])).toBeNull();
  });
});

describe('low stock (F40, FR5.3)', () => {
  const rice = () => item('r', 'Basmati rice', 'Grains & rice', 30, { amount: 500 });
  it('only for staples and items with a threshold', () => {
    expect(run([rice()]).low).toHaveLength(0);
    const r = run([rice()], {}, 'me', [{ nameKey: 'basmati rice', name: 'Basmati rice', staple: true, setBy: 'me' }]);
    expect(r.low).toEqual([expect.objectContaining({ name: 'Basmati rice', state: 'low' })]);
    expect(lowStockMessage(r.low).title).toBe('Running low: Basmati rice');
    const t = run([rice()], {}, 'me', [{ nameKey: 'basmati rice', name: 'Basmati rice', staple: false, lowAt: 400, unit: 'g', setBy: 'me' }]);
    expect(t.low).toHaveLength(0);
  });
  it('goes to whoever set it up, or members who opted in (F37)', () => {
    const stock = [{ nameKey: 'basmati rice', name: 'Basmati rice', staple: true, setBy: 'ali' }];
    expect(run([rice()], {}, 'me', stock).low).toHaveLength(0);
    expect(run([rice()], { sharedKitchens: { k1: true } }, 'me', stock).low).toHaveLength(1);
  });
  it('a finished staple is reported as finished', () => {
    const r = run([], {}, 'me', [{ nameKey: 'salt', name: 'Salt', staple: true, setBy: 'me' }]);
    expect(r.low).toEqual([expect.objectContaining({ name: 'Salt', state: 'finished' })]);
    expect(lowStockMessage(r.low).title).toBe('Finished: Salt');
  });
});

describe('timing', () => {
  it('works out local date and hour in the person’s time zone', () => {
    const t = new Date('2026-11-28T04:30:00Z');
    expect(localNow('Asia/Karachi', t)).toMatchObject({ date: '2026-11-28', hour: 9 });
    expect(localNow('America/New_York', t)).toMatchObject({ date: '2026-11-27', hour: 23 });
    expect(localNow('Not/AZone', t)).toMatchObject({ hour: 9 });
  });
  it('daily at the chosen hour, once; weekly is 7 days apart (Q31)', () => {
    const s = settingsOf({});
    expect(dueNow({ settings: s, local: { date: TODAY, hour: 9 }, lastSummary: '2026-11-27' })).toBe(true);
    expect(dueNow({ settings: s, local: { date: TODAY, hour: 10 }, lastSummary: '2026-11-27' })).toBe(false);
    expect(dueNow({ settings: s, local: { date: TODAY, hour: 9 }, lastSummary: TODAY })).toBe(false);
    const w = settingsOf({ notifications: { weekly: true } });
    expect(dueNow({ settings: w, local: { date: TODAY, hour: 9 }, lastSummary: '2026-11-25' })).toBe(false);
    expect(dueNow({ settings: w, local: { date: TODAY, hour: 9 }, lastSummary: '2026-11-21' })).toBe(true);
  });
  it('date maths', () => {
    expect(daysBetween('2026-11-28', '2026-12-01')).toBe(3);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
