// Units: grams, millilitres and pieces are stored apart and never added together.
import { describe, it, expect } from 'vitest';
import { toBase, baseOf, totalsByUnit, formatTotals, formatAmount } from '../../src/lib/units.js';
import { lowState, onHand } from '../../src/lib/grocery.js';
import { CATALOG } from '../../src/lib/catalog.js';

const onion = (amount, unit, extra = {}) => ({ id: unit + amount, name: 'Onions', nameKey: 'onions', mode: 'amount', amount, unit, expiry: null, ...extra });

describe('units', () => {
  it('converts kg and l to their base unit', () => {
    expect(toBase(1.5, 'kg')).toEqual({ amount: 1500, unit: 'g' });
    expect(toBase(1500, 'g')).toEqual({ amount: 1500, unit: 'g' });
    expect(toBase(2, 'l')).toEqual({ amount: 2000, unit: 'ml' });
    expect(toBase(3, 'pieces')).toEqual({ amount: 3, unit: 'pieces' });
    expect(baseOf('KG')).toBe('g');
  });
  it('never turns an unknown unit into pieces', () => {
    expect(() => toBase(1500, 'grams')).toThrow();
    expect(() => baseOf('')).toThrow();
  });
  it('keeps grams and pieces apart when adding up', () => {
    const batches = [onion(1500, 'g'), onion(3, 'pieces'), onion(500, 'g')];
    expect(totalsByUnit(batches)).toEqual([{ unit: 'g', amount: 2000, noun: null }, { unit: 'pieces', amount: 3, noun: null }]);
    expect(formatTotals(batches)).toBe('2 kg + 3 pieces');
    expect(formatAmount({ mode: 'amount', amount: 1500, unit: 'g' })).toBe('1.5 kg');
  });
  it('in-stock warning and running low use one unit', () => {
    const items = [onion(1500, 'g'), onion(3, 'pieces')];
    const h = onHand('onions', items, '2026-12-01');
    expect(h.total).toBe(1500);
    expect(h.unit).toBe('g');
    expect(h.amountText).toBe('1.5 kg + 3 pieces');
    // Usual pack is 1 kg: 150 g + 3 pieces is low (the 3 pieces aren't 3 grams).
    expect(lowState([onion(150, 'g'), onion(3, 'pieces')], 'onions', CATALOG)).toBe('low');
    expect(lowState([onion(1500, 'g'), onion(3, 'pieces')], 'onions', CATALOG)).toBeNull();
  });
});
