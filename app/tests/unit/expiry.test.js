// Epic 4: expiry states and reminder windows (F30–F33).
import { describe, it, expect } from 'vitest';
import { todayISO } from '../../src/lib/dates';
import { expiryState, leadDaysFor, splitByState, passedAdvice, autoWasteDue } from '../../src/lib/expiry';

const item = (days, category = 'Vegetables', extra = {}) => ({ expiry: days === null ? null : todayISO(days), category, ...extra });

describe('leadDaysFor', () => {
  it('uses 1 day for perishables, 7 for long-life and 3 otherwise', () => {
    expect(leadDaysFor('Dairy & eggs')).toBe(1);
    expect(leadDaysFor('Leftovers')).toBe(1);
    expect(leadDaysFor('Grains & rice')).toBe(7);
    expect(leadDaysFor('Vegetables')).toBe(3);
    expect(leadDaysFor('Something new')).toBe(3);
  });
  it('lets a saved choice win, and ignores bad values', () => {
    expect(leadDaysFor('Vegetables', { Vegetables: 5 })).toBe(5);
    expect(leadDaysFor('Vegetables', { Vegetables: 0 })).toBe(0);
    expect(leadDaysFor('Vegetables', { Vegetables: -2 })).toBe(3);
    expect(leadDaysFor('Vegetables', { Vegetables: '5' })).toBe(3);
  });
});

describe('expiryState', () => {
  it('is none without a date (F30)', () => expect(expiryState(item(null))).toBe('none'));
  it('is expired the day after the date (F32)', () => expect(expiryState(item(-1))).toBe('expired'));
  it('is soon on the day itself', () => expect(expiryState(item(0))).toBe('soon'));
  it('follows the category window (F33)', () => {
    expect(expiryState(item(3))).toBe('soon');
    expect(expiryState(item(4))).toBe('fresh');
    expect(expiryState(item(2, 'Dairy & eggs'))).toBe('fresh');
    expect(expiryState(item(1, 'Dairy & eggs'))).toBe('soon');
    expect(expiryState(item(7, 'Spices'))).toBe('soon');
    expect(expiryState(item(8, 'Spices'))).toBe('fresh');
  });
});

describe('splitByState', () => {
  it('splits batches and sorts each list soonest first', () => {
    const s = splitByState([item(2, 'Vegetables', { id: 'b' }), item(-3, 'Fruit', { id: 'x' }), item(1, 'Fruit', { id: 'a' }), item(null, 'Other', { id: 'n' }), item(30, 'Fruit', { id: 'f' }), item(-1, 'Fruit', { id: 'y' })]);
    expect(s.expired.map((i) => i.id)).toEqual(['x', 'y']);
    expect(s.soon.map((i) => i.id)).toEqual(['a', 'b']);
    expect(s.fresh.map((i) => i.id)).toEqual(['f']);
    expect(s.none.map((i) => i.id)).toEqual(['n']);
  });
});

describe('passedAdvice', () => {
  it('talks about safety for use-by and quality for best-before (US16)', () => {
    expect(passedAdvice('use-by')).toMatch(/safety/i);
    expect(passedAdvice('best-before')).toMatch(/still fine/i);
  });
});

describe('autoWasteDue', () => {
  it('throws out a batch that went off while in the kitchen', () => {
    expect(autoWasteDue(item(-1), todayISO(-5))).toBe(true);
    expect(autoWasteDue(item(-3), todayISO(-3))).toBe(true);
  });
  it('accepts a Date for when it was last touched', () => {
    const d = new Date(); d.setDate(d.getDate() - 10);
    expect(autoWasteDue(item(-2), d)).toBe(true);
  });
  it('keeps one added, put back or edited after its date', () => {
    expect(autoWasteDue(item(-3), todayISO(-2))).toBe(false);
    expect(autoWasteDue(item(-3), todayISO(0))).toBe(false);
  });
  it('leaves anything not expired alone', () => {
    expect(autoWasteDue(item(0), todayISO(-5))).toBe(false);
    expect(autoWasteDue(item(null), todayISO(-5))).toBe(false);
  });
  it('waits while the write has no server time yet', () => expect(autoWasteDue(item(-1), null)).toBe(false));
});
