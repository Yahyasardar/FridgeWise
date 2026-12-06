// Epic 3: quantity editing and units display (FR3.6, FR3.7, FR3.9).
import { describe, it, expect } from 'vitest';
import { UNITS, STEP, START, toBase, fromBase, entryUnit, formatAmount, formatTotals, savedAs, nounFor, takeChoices, LEVEL_LABEL } from '../../src/lib/units';

const batch = (o) => ({ mode: 'amount', ...o });

describe('FR3.6 Quantity steppers', () => {
  it('TC-206 / TC-207 grams step by 250', () => { expect(STEP.g).toBe(250); expect(500 + STEP.g).toBe(750); expect(500 - STEP.g).toBe(250); });
  it('TC-208 pieces step by 1', () => expect(STEP.pieces).toBe(1));
  it('TC-209 litres step by 0.5', () => { expect(STEP.l).toBe(0.5); expect(STEP.kg).toBe(0.5); expect(STEP.ml).toBe(250); });
  it('TC-222 switching unit gives a sensible start: g 500, kg 1, ml 500, l 1, pieces 1', () => expect(START).toEqual({ g: 500, kg: 1, ml: 500, l: 1, pieces: 1 }));
  it('TC-210 a large typed number is kept', () => expect(toBase(5000, 'g').amount).toBe(5000));
});

describe('FR3.7 Units and display', () => {
  it('TC-223 only metric units are offered: g, kg, ml, l, pieces', () => expect(UNITS).toEqual(['g', 'kg', 'ml', 'l', 'pieces']));
  it('TC-217 1 kg = 1000 g', () => expect(toBase(1, 'kg')).toEqual({ amount: 1000, unit: 'g' }));
  it('TC-218 2 l = 2000 ml; the display shows "2 L"', () => { expect(toBase(2, 'l')).toEqual({ amount: 2000, unit: 'ml' }); expect(formatAmount({ amount: 2000, unit: 'ml' })).toBe('2 L'); });
  it('TC-212 0.5 l shows as 500 ml', () => expect(formatAmount({ amount: toBase(0.5, 'l').amount, unit: 'ml' })).toBe('500 ml'));
  it('TC-219 1500 g shows as 1.5 kg', () => expect(formatAmount({ amount: 1500, unit: 'g' })).toBe('1.5 kg'));
  it('TC-220 750 g stays 750 g; 999 g stays g, 1000 g becomes 1 kg', () => {
    expect(formatAmount({ amount: 750, unit: 'g' })).toBe('750 g');
    expect(formatAmount({ amount: 999, unit: 'g' })).toBe('999 g');
    expect(formatAmount({ amount: 1000, unit: 'g' })).toBe('1 kg');
  });
  it('TC-221 pieces use a noun: 1 loaf, 2 loaves', () => {
    expect(formatAmount({ amount: 1, unit: 'pieces', noun: 'loaf' })).toBe('1 loaf');
    expect(formatAmount({ amount: 2, unit: 'pieces', noun: 'loaf' })).toBe('2 loaves');
    expect(nounFor(3, 'bunch')).toBe('bunches');
    expect(formatAmount({ amount: 12, unit: 'pieces' })).toBe('12 pieces');
    expect(formatAmount({ amount: 1, unit: 'pieces' })).toBe('1 piece');
  });
  it('TC-226 0.333 kg is stored as 333 g', () => expect(toBase(0.333, 'kg').amount).toBe(333));
  it('TC-227 1.5 kg survives a reload: stored 1500 g, edited as 1.5 kg', () => {
    const stored = toBase(1.5, 'kg');
    expect(stored).toEqual({ amount: 1500, unit: 'g' });
    expect(entryUnit(stored.amount, 'g')).toBe('kg');
    expect(fromBase(1500, 'kg')).toBe(1.5);
    expect(formatAmount({ ...stored })).toBe('1.5 kg');
  });
  it('TC-224 converting with an unknown unit throws', () => { expect(() => toBase(5, 'cups')).toThrow(); expect(() => toBase(5, '')).toThrow(); expect(() => toBase(5, undefined)).toThrow(); });
  it('TC-202 totals keep different units apart: "1.5 kg + 3 pieces"', () => {
    expect(formatTotals([batch({ unit: 'g', amount: 1000 }), batch({ unit: 'g', amount: 500 }), batch({ unit: 'pieces', amount: 3 })])).toBe('1.5 kg + 3 pieces');
    expect(formatTotals([batch({ unit: 'g', amount: 200 }), batch({ unit: 'pieces', amount: 1, noun: 'loaf' })])).toBe('200 g + 1 loaf');
  });
  it('TC-196 total of two 1 L batches reads "2 L"', () => expect(formatTotals([batch({ unit: 'ml', amount: 1000 }), batch({ unit: 'ml', amount: 1000 })])).toBe('2 L'));
  it('TC-222 "Saved as 1.5 kg" hint appears only when the unit changes the number', () => {
    expect(savedAs(1.5, 'kg')).toBeNull();
    expect(savedAs(1500, 'g')).toBe('1.5 kg');
    expect(savedAs(2, 'pieces')).toBeNull();
    expect(savedAs(0, 'g')).toBeNull();
  });
});

describe('FR3.9 Loose items tracked by level', () => {
  it('TC-229 levels are shown as Low, Half, Full', () => {
    expect(formatAmount({ mode: 'level', level: 'low' })).toBe('Low');
    expect(formatAmount({ mode: 'level', level: 'half' })).toBe('Half');
    expect(formatAmount({ mode: 'level', level: 'full' })).toBe('Full');
    expect(Object.keys(LEVEL_LABEL)).toEqual(['low', 'half', 'full']);
  });
  it('TC-231 / TC-232 Atta (flour) in grams offers 150 g, 250 g and 500 g, and all', () => {
    const c = takeChoices([batch({ unit: 'g', amount: 2000, category: 'Flour & baking' })]);
    expect(c.map((x) => x.amount)).toEqual([150, 250, 500, 2000]);
    expect(c.at(-1).label).toBe('All 2 kg');
    expect(c[2].label).toBe('500 g');
  });
  it('TC-236 a take-out choice is never more than what is on hand', () => {
    const c = takeChoices([batch({ unit: 'g', amount: 200, category: 'Flour & baking' })]);
    expect(Math.max(...c.map((x) => x.amount))).toBe(200);
    expect(c.every((x) => x.amount <= 200)).toBe(true);
  });
  it('TC-250 milk offers a quarter and a half of a usual pack, one batch, and everything', () => {
    const c = takeChoices([batch({ unit: 'ml', amount: 1000, category: 'Dairy & eggs' }), batch({ unit: 'ml', amount: 1000, category: 'Dairy & eggs' })]);
    expect(c.map((x) => x.amount)).toEqual([250, 500, 1000, 2000]);
  });
  it('TC-252 pieces offer 1, 2, half, and all', () => {
    const c = takeChoices([batch({ unit: 'pieces', amount: 12, category: 'Dairy & eggs' })]);
    expect(c.map((x) => x.amount)).toEqual([1, 2, 6, 12]);
  });
  it('TC-237 a level item has no gram presets (only some/all)', () => {
    const c = takeChoices([{ mode: 'level', level: 'full' }]);
    expect(c.every((x) => x.amount == null || x.amount === undefined)).toBe(true);
    expect(c.map((x) => x.id)).toEqual(['some', 'most', 'all']);
  });
});
