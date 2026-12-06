// Epic 4 (expiry) and Epic 6 (grocery) rules not covered by the first test files.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { todayISO, daysLeft } from '../../src/lib/dates';
import { expiryState, leadDaysFor, splitByState, passedAdvice, autoWasteDue } from '../../src/lib/expiry';
import { lowState, onHand, staplePlan, suggestions, estimate, formatPKR, sortList, stockId, stapleEntryId } from '../../src/lib/grocery';
import { CATALOG, nameKey } from '../../src/lib/catalog';

afterEach(() => vi.useRealTimers());
const it_ = (days, category = 'Vegetables', extra = {}) => ({ expiry: days === null ? null : todayISO(days), category, ...extra });
const TODAY = todayISO();
const day = (n) => todayISO(n);
const cat = CATALOG.map((c) => ({ ...c, nameKey: nameKey(c.name) }));
const batch = (o) => ({ id: Math.random().toString(36).slice(2), name: 'Milk', nameKey: 'milk', mode: 'amount', unit: 'ml', amount: 1000, expiry: day(5), dateType: 'best-before', ...o });

describe('FR4.3 - FR4.6 Expired, use soon, fresh', () => {
  it('TC-321 a past date is "expired" (not in normal stock)', () => expect(expiryState(it_(-2))).toBe('expired'));
  it('TC-322 use-by wording: safety, do not eat even if it looks and smells fine', () => {
    const t = passedAdvice('use-by');
    expect(t).toMatch(/use-by date has passed/);
    expect(t).toMatch(/don.t eat it/);
    expect(t).toMatch(/looks and smells fine/);
  });
  it('TC-323 best-before wording: often still fine, check look, smell and taste', () => {
    const t = passedAdvice('best-before');
    expect(t).toMatch(/best-before date has passed/);
    expect(t).toMatch(/often still fine/);
    expect(t).toMatch(/looks, smells and tastes/);
  });
  it('TC-324 dairy window is 1 day, long-life 7 days: Milk +1 and Rice +6 are both "use soon"', () => {
    expect(expiryState(it_(1, 'Dairy & eggs'))).toBe('soon');
    expect(expiryState(it_(6, 'Grains & rice'))).toBe('soon');
    expect(expiryState(it_(2, 'Dairy & eggs'))).toBe('fresh');
  });
  it('TC-325 other categories use 3 days: +3 soon, +4 fresh', () => { expect(expiryState(it_(3, 'Vegetables'))).toBe('soon'); expect(expiryState(it_(4, 'Vegetables'))).toBe('fresh'); expect(expiryState(it_(3, 'Fruit'))).toBe('soon'); });
  it('TC-326 the soon list is soonest first', () => {
    const s = splitByState([it_(3, 'Vegetables', { id: 'c' }), it_(0, 'Vegetables', { id: 'a' }), it_(2, 'Vegetables', { id: 'b' })]);
    expect(s.soon.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('TC-327 a fresh batch of an item stays in stock while its expired batch is in Expired', () => {
    const s = splitByState([it_(-1, 'Dairy & eggs', { id: 'old' }), it_(5, 'Dairy & eggs', { id: 'new' })]);
    expect(s.expired.map((x) => x.id)).toEqual(['old']);
    expect(s.fresh.map((x) => x.id)).toEqual(['new']);
  });
  it('TC-329 an item edited after its date stays Expired, it is not wasted by itself', () => {
    const x = it_(-2);
    expect(autoWasteDue(x, day(0))).toBe(false);
    expect(autoWasteDue(x, day(-3))).toBe(true);  // last touched while still in date
  });
  it('TC-333 an item with no date never appears as expired or soon', () => {
    const s = splitByState([it_(null, 'Spices', { id: 'salt' })]);
    expect(s.none).toHaveLength(1);
    expect(s.expired).toHaveLength(0);
    expect(s.soon).toHaveLength(0);
  });
  it('TC-334 the state uses the device date: tomorrow the same item is expired (works offline)', () => {
    const item = it_(0, 'Vegetables');
    expect(expiryState(item)).toBe('soon');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.now() + 36 * 3600e3));
    expect(expiryState(item)).toBe('expired');
  });
  it('TC-351 a changed lead time for a category: Dairy 2 makes Milk +2 "use soon"', () => {
    expect(expiryState(it_(2, 'Dairy & eggs'))).toBe('fresh');
    expect(expiryState(it_(2, 'Dairy & eggs'), { 'Dairy & eggs': 2 })).toBe('soon');
  });
  it('TC-358 a lead time outside 0 to 30 is rejected and the default is used', () => {
    expect(leadDaysFor('Dairy & eggs', { 'Dairy & eggs': 45 })).toBe(1);
    expect(leadDaysFor('Dairy & eggs', { 'Dairy & eggs': 31 })).toBe(1);
    expect(leadDaysFor('Dairy & eggs', { 'Dairy & eggs': 30 })).toBe(30);
    expect(leadDaysFor('Dairy & eggs', { 'Dairy & eggs': -1 })).toBe(1);
  });
  it('TC-314 / TC-315 daysLeft of a chosen date, and none for a cleared date', () => { expect(daysLeft(day(14))).toBe(14); expect(daysLeft('')).toBeNull(); expect(daysLeft(null)).toBeNull(); });
});

describe('FR3.18 / FR5.3 Running low', () => {
  it('TC-381 below one piece is low', () => expect(lowState([batch({ unit: 'pieces', amount: 0.5 })], 'eggs', cat)).toBe('low'));
  it('TC-381 (extra) nothing left at all is "finished"', () => { expect(lowState([], 'eggs', cat)).toBe('finished'); expect(lowState([batch({ unit: 'pieces', amount: 0 })], 'eggs', cat)).toBe('finished'); });
  it('TC-382 Milk 150 ml (under 20% of a 1 L pack) is low', () => expect(lowState([batch({ amount: 150 })], 'milk', cat)).toBe('low'));
  it('TC-383 Milk 500 ml is not low', () => expect(lowState([batch({ amount: 500 })], 'milk', cat)).toBeNull());
  it('TC-383 (boundary) exactly 20% (200 ml) is not low, 199 ml is', () => { expect(lowState([batch({ amount: 200 })], 'milk', cat)).toBeNull(); expect(lowState([batch({ amount: 199 })], 'milk', cat)).toBe('low'); });
  it('TC-384 "Running low at 2 pieces": 2 or fewer is low, 3 is not', () => {
    const s = { lowAt: 2, unit: 'pieces' };
    expect(lowState([batch({ name: 'Eggs', nameKey: 'eggs', unit: 'pieces', amount: 2 })], 'eggs', cat, s)).toBe('low');
    expect(lowState([batch({ name: 'Eggs', nameKey: 'eggs', unit: 'pieces', amount: 3 })], 'eggs', cat, s)).toBeNull();
  });
  it('TC-385 / TC-386 a level item is low at Low, and at Half when the person chose Half', () => {
    const lv = (level) => [{ mode: 'level', level, nameKey: 'salt' }];
    expect(lowState(lv('low'), 'salt', cat)).toBe('low');
    expect(lowState(lv('half'), 'salt', cat)).toBeNull();
    expect(lowState(lv('half'), 'salt', cat, { lowLevel: 'half' })).toBe('low');
    expect(lowState(lv('full'), 'salt', cat, { lowLevel: 'half' })).toBeNull();
  });
  it('TC-392 a negative threshold never makes anything low', () => expect(lowState([batch({ amount: 0.5 })], 'milk', cat, { lowAt: -1, unit: 'ml' })).toBeNull());
});

describe('FR6.2 / FR6.3 In-stock warning and suggestions', () => {
  it('TC-405 on hand: 12 Eggs with the earliest date', () => {
    const h = onHand('eggs', [batch({ name: 'Eggs', nameKey: 'eggs', unit: 'pieces', amount: 12, expiry: day(10) })], TODAY);
    expect(h).toMatchObject({ name: 'Eggs', total: 12, amountText: '12 pieces', expiry: day(10), dateType: 'best-before' });
  });
  it('TC-407 expired stock does not count as on hand', () => expect(onHand('eggs', [batch({ nameKey: 'eggs', expiry: day(-1) })], TODAY)).toBeNull());
  it('TC-405 (extra) nothing on hand gives null (no warning)', () => expect(onHand('eggs', [], TODAY)).toBeNull());

  const sugg = (o) => suggestions({ items: [], stock: [], removed: [], list: [], catalog: cat, today: TODAY, ...o });
  const ts = (daysAgo) => ({ toMillis: () => Date.now() - daysAgo * 864e5 });
  it('TC-408 a running-low item is suggested with the reason "Running low"', () => {
    const r = sugg({ items: [batch({ amount: 100 })] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ name: 'Milk', kind: 'low', reason: 'Running low' });
  });
  it('TC-409 an item used up recently is suggested as "Finished recently"', () => {
    const r = sugg({ removed: [{ nameKey: 'beef', name: 'Beef', how: 'used', at: ts(3), item: { catalogId: 'beef' } }] });
    expect(r[0]).toMatchObject({ name: 'Beef', kind: 'finished', reason: 'Finished recently' });
  });
  it('TC-410 an expired item is suggested as "Expired"', () => {
    const r = sugg({ items: [batch({ name: 'Tomatoes', nameKey: 'tomatoes', expiry: day(-1) })] });
    expect(r[0]).toMatchObject({ name: 'Tomatoes', kind: 'expired', reason: 'Expired' });
  });
  it('TC-412 used up 15 days ago is not suggested (window is 14 days)', () => {
    expect(sugg({ removed: [{ nameKey: 'beef', name: 'Beef', how: 'used', at: ts(15) }] })).toEqual([]);
    expect(sugg({ removed: [{ nameKey: 'beef', name: 'Beef', how: 'used', at: ts(13) }] })).toHaveLength(1);
  });
  it('TC-413 an item already on the list is not suggested again', () => {
    expect(sugg({ items: [batch({ amount: 100 })], list: [{ nameKey: 'milk', checked: false }] })).toEqual([]);
  });
  it('TC-414 an item still in stock (partly used) is not suggested as finished', () => {
    const r = sugg({ items: [batch({ name: 'Beef', nameKey: 'beef', unit: 'g', amount: 600 })], removed: [{ nameKey: 'beef', name: 'Beef', how: 'used', at: ts(1) }] });
    expect(r).toEqual([]);
  });
  it('TC-411 once added to the list a suggestion leaves the suggestions', () => {
    const before = sugg({ removed: [{ nameKey: 'beef', name: 'Beef', how: 'used', at: ts(1) }] });
    expect(before).toHaveLength(1);
    expect(sugg({ removed: [{ nameKey: 'beef', name: 'Beef', how: 'used', at: ts(1) }], list: [{ nameKey: 'beef', checked: false }] })).toEqual([]);
  });
});

describe('FR3.19 / FR6.4 Staples', () => {
  const stock = (o) => ({ id: 'oil', nameKey: 'cooking oil', name: 'Cooking oil', unit: 'ml', staple: true, setBy: 'u1', ...o });
  const plan = (o) => staplePlan({ items: [], stock: [stock()], list: [], catalog: cat, today: TODAY, ...o });
  it('TC-417 a staple that is low goes on the list', () => {
    const p = plan({ items: [batch({ name: 'Cooking oil', nameKey: 'cooking oil', amount: 500 })] });
    expect(p.add).toHaveLength(1);
    expect(p.add[0].state).toBe('low');
  });
  it('TC-418 a finished staple goes on the list', () => expect(plan().add[0].state).toBe('finished'));
  it('TC-419 it is added only once (already on the list, or already listed)', () => {
    expect(plan({ list: [{ nameKey: 'cooking oil', checked: false }] }).add).toEqual([]);
    expect(plan({ stock: [stock({ listedFor: 'finished' })] }).add).toEqual([]);
  });
  it('TC-420 a staple deleted from the list stays off until restocked', () => expect(plan({ stock: [stock({ listedFor: 'finished' })], list: [] }).add).toEqual([]));
  it('TC-421 restocking resets it, so it is added again next time', () => {
    const p = plan({ stock: [stock({ listedFor: 'finished' })], items: [batch({ name: 'Cooking oil', nameKey: 'cooking oil', amount: 5000 })] });
    expect(p.reset).toHaveLength(1);
    expect(p.add).toEqual([]);
  });
  it('TC-422 / TC-423 a non-staple, or an un-flagged staple, is never added automatically', () => {
    expect(plan({ stock: [stock({ staple: false })] }).add).toEqual([]);
    expect(plan({ stock: [stock({ staple: undefined })] }).add).toEqual([]);
  });
  it('TC-424 staples are per kitchen: another kitchen with no staple flag adds nothing', () => expect(plan({ stock: [] }).add).toEqual([]));
  it('TC-419 a staple has one fixed entry id, so two phones cannot add it twice', () => {
    expect(stapleEntryId('cooking oil')).toBe('staple-cooking-oil');
    expect(stockId('cooking oil')).toBe('cooking-oil');
    expect(stockId('')).toBe('item');
  });
});

describe('FR6.6 Cost estimate', () => {
  const e = (...names) => names.map((n) => ({ name: n, nameKey: nameKey(n) }));
  it('TC-438 Milk + Eggs is about Rs 590 to 750', () => expect(estimate(e('Milk', 'Eggs'), cat)).toEqual({ min: 590, max: 750, priced: 2, unpriced: 0 }));
  it('TC-439 adding Beef raises the range by the price of Beef (1400-1800)', () => expect(estimate(e('Milk', 'Eggs', 'Beef'), cat)).toMatchObject({ min: 1990, max: 2550 }));
  it('TC-446 removing Eggs lowers the range by Eggs\' price (360-450)', () => expect(estimate(e('Milk'), cat)).toMatchObject({ min: 230, max: 300 }));
  it('TC-440 500 ml of Milk is half a pack; tiny amounts are never below a quarter', () => {
    expect(estimate([{ name: 'Milk', nameKey: 'milk', amount: 500, unit: 'ml' }], cat)).toMatchObject({ min: 120, max: 150 });
    expect(estimate([{ name: 'Milk', nameKey: 'milk', amount: 10, unit: 'ml' }], cat)).toMatchObject({ min: 60, max: 80 });
  });
  it('TC-441 an item with no price is counted as "not priced" and adds nothing', () => expect(estimate(e('Milk', 'Homemade chutney'), cat)).toEqual({ min: 230, max: 300, priced: 1, unpriced: 1 }));
  it('TC-442 both ends are multiples of 10', () => {
    const r = estimate([{ name: 'Milk', nameKey: 'milk', amount: 333, unit: 'ml' }, { name: 'Eggs', nameKey: 'eggs' }], cat);
    expect(r.min % 10).toBe(0);
    expect(r.max % 10).toBe(0);
  });
  it('TC-443 shown as "Rs 590" with thousands separators', () => { expect(formatPKR(590)).toBe('Rs 590'); expect(formatPKR(1300)).toBe('Rs 1,300'); expect(formatPKR(1234567)).toBe('Rs 1,234,567'); });
  it('TC-444 an empty list is Rs 0 and nothing priced', () => { expect(estimate([], cat)).toEqual({ min: 0, max: 0, priced: 0, unpriced: 0 }); expect(estimate(undefined, cat).min).toBe(0); });
  it('TC-445 only unpriced items: nothing could be priced', () => expect(estimate(e('Chutney', 'Face wash'), cat)).toEqual({ min: 0, max: 0, priced: 0, unpriced: 2 }));
  it('TC-448 each list is estimated from its own entries only', () => expect(estimate(e('Milk'), cat).max).not.toBe(estimate(e('Milk', 'Eggs'), cat).max));
});

describe('FR6.1 List order', () => {
  it('TC-397 a priority entry moves higher; ticked entries go to the bottom', () => {
    const l = sortList([{ id: 'a', checked: false, priority: false }, { id: 'b', checked: true, priority: true }, { id: 'c', checked: false, priority: true }]);
    expect(l.map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
});
