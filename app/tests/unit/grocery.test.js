// Epic 6: grocery list rules (F42–F47, SRS FR3.18, FR3.19).
import { describe, it, expect } from 'vitest';
import { lowState, onHand, staplePlan, suggestions, estimate, sortList, formatPKR } from '../../src/lib/grocery.js';
import { addDays } from '../../src/lib/notifications.js';
import { CATALOG } from '../../src/lib/catalog.js';

const TODAY = '2026-11-28';
const b = (name, amount, unit, days, extra = {}) => ({
  id: name + amount + days, name, nameKey: name.toLowerCase(), mode: 'amount', amount, unit,
  expiry: days == null ? null : addDays(TODAY, days), dateType: 'best-before', ...extra
});
const ts = (msAgo) => ({ toMillis: () => Date.now() - msAgo });

describe('running low (F43, FR3.18)', () => {
  it('default: below 20% of a usual pack, or below one piece', () => {
    expect(lowState([b('Basmati rice', 900, 'g', 30)], 'basmati rice', CATALOG)).toBe('low');     // pack 5 kg
    expect(lowState([b('Basmati rice', 1500, 'g', 30)], 'basmati rice', CATALOG)).toBeNull();
    expect(lowState([b('Eggs', 0.5, 'pieces', 5)], 'eggs', CATALOG)).toBe('low');
    expect(lowState([], 'salt', CATALOG)).toBe('finished');
  });
  it('a threshold replaces the default', () => {
    const s = { lowAt: 2000, unit: 'g' };
    expect(lowState([b('Basmati rice', 1500, 'g', 30)], 'basmati rice', CATALOG, s)).toBe('low');
    expect(lowState([b('Basmati rice', 2500, 'g', 30)], 'basmati rice', CATALOG, s)).toBeNull();
    expect(lowState([b('Basmati rice', 2000, 'g', 30)], 'basmati rice', CATALOG, s)).toBe('low');  // "at or below"
  });
  it('level-tracked items are low when set to Low', () => {
    expect(lowState([{ mode: 'level', level: 'low' }], 'atta', CATALOG)).toBe('low');
    expect(lowState([{ mode: 'level', level: 'half' }], 'atta', CATALOG)).toBeNull();
  });
});

describe('in-stock warning (F42)', () => {
  it('shows what is on hand and the earliest date, ignoring expired batches', () => {
    const items = [b('Milk', 1000, 'ml', 2, { dateType: 'use-by' }), b('Milk', 500, 'ml', 5), b('Milk', 1000, 'ml', -1)];
    expect(onHand('milk', items, TODAY)).toMatchObject({ total: 1500, unit: 'ml', expiry: addDays(TODAY, 2), dateType: 'use-by' });
    expect(onHand('eggs', items, TODAY)).toBeNull();
    expect(onHand('milk', [b('Milk', 1000, 'ml', -1)], TODAY)).toBeNull();
  });
});

describe('staples (F44, FR3.19)', () => {
  const stock = [{ id: 'salt', nameKey: 'salt', name: 'Salt', staple: true }];
  it('a finished staple goes on the list once', () => {
    const p = staplePlan({ items: [], stock, list: [], catalog: CATALOG, today: TODAY });
    expect(p.add).toEqual([expect.objectContaining({ state: 'finished' })]);
    expect(staplePlan({ items: [], stock, list: [{ nameKey: 'salt', checked: false }], catalog: CATALOG, today: TODAY }).add).toHaveLength(0);
    // Deleted from the list but not restocked: stays off.
    expect(staplePlan({ items: [], stock: [{ ...stock[0], listedFor: 'finished' }], list: [], catalog: CATALOG, today: TODAY }).add).toHaveLength(0);
  });
  it('restocking resets it, so it comes back next time it runs out', () => {
    const p = staplePlan({ items: [b('Salt', 800, 'g', null)], stock: [{ ...stock[0], listedFor: 'finished' }], list: [], catalog: CATALOG, today: TODAY });
    expect(p.add).toHaveLength(0);
    expect(p.reset).toHaveLength(1);
  });
  it('non-staples are never added by themselves', () => {
    expect(staplePlan({ items: [], stock: [{ id: 'x', nameKey: 'x', name: 'X', staple: false }], list: [], catalog: CATALOG, today: TODAY }).add).toHaveLength(0);
  });
});

describe('suggestions with reasons (F45)', () => {
  it('low, finished and expired, not ones already on the list', () => {
    const items = [b('Basmati rice', 900, 'g', 30), b('Milk', 1000, 'ml', -2), b('Eggs', 12, 'pieces', 10)];
    const removed = [{ how: 'used', name: 'Ketchup', nameKey: 'ketchup', at: ts(3 * 864e5) }, { how: 'wasted', name: 'Bread', nameKey: 'bread', at: ts(864e5) }];
    const s = suggestions({ items, stock: [], removed, list: [], catalog: CATALOG, today: TODAY });
    expect(s.map((x) => [x.name, x.kind])).toEqual([['Basmati rice', 'low'], ['Ketchup', 'finished'], ['Milk', 'expired']]);
    const s2 = suggestions({ items, stock: [], removed, list: [{ nameKey: 'milk', checked: false }], catalog: CATALOG, today: TODAY });
    expect(s2.map((x) => x.name)).not.toContain('Milk');
  });
});

describe('cost estimate (F47)', () => {
  it('adds up a rough PKR range and counts unknown items', () => {
    const e = estimate([{ nameKey: 'milk', catalogId: 'milk' }, { nameKey: 'eggs', catalogId: 'eggs', amount: 24, unit: 'pieces' }, { nameKey: 'saffron' }], CATALOG);
    expect(e.priced).toBe(2);
    expect(e.unpriced).toBe(1);
    expect(e.min).toBe(230 + 2 * 360);
    expect(e.max).toBe(300 + 2 * 450);
    expect(formatPKR(2400)).toMatch(/^Rs 2,?400$/);
  });
});

describe('list order', () => {
  it('to-buy first, priority on top', () => {
    const l = sortList([{ id: 'a', checked: true, priority: false }, { id: 'b', checked: false, priority: false }, { id: 'c', checked: false, priority: true }]);
    expect(l.map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('after expired items go to the waste log by themselves (Epic 4)', () => {
  it('still suggests them as Expired, from the waste log', () => {
    const removed = [
      { how: 'wasted', auto: true, nameKey: 'yoghurt', name: 'Yoghurt', at: ts(3600e3), item: { catalogId: 'yoghurt', expiry: addDays(TODAY, -1) } },
      { how: 'wasted', nameKey: 'bread', name: 'Bread', at: ts(3600e3), item: {} }   // thrown out by hand: not suggested
    ];
    const s = suggestions({ items: [], stock: [], removed, list: [], catalog: CATALOG, today: TODAY });
    expect(s).toEqual([expect.objectContaining({ nameKey: 'yoghurt', kind: 'expired', reason: 'Expired', expiry: addDays(TODAY, -1) })]);
  });
  it('a staple ticked off last time is reused, not written again as a new entry', () => {
    const stock = [{ id: 'salt', nameKey: 'salt', name: 'Salt', staple: true }];
    const list = [{ id: 'staple-salt', nameKey: 'salt', checked: true, addedBy: 'someone-else' }];
    const p = staplePlan({ items: [], stock, list, catalog: CATALOG, today: TODAY });
    expect(p.add).toEqual([expect.objectContaining({ state: 'finished', existing: list[0] })]);
  });
});
