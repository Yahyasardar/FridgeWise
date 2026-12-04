import { describe, it, expect } from 'vitest';
import { addCustomAllergen, customAllergenWords, MAX_ALLERGENS } from '../../src/lib/allergens.js';
import { evaluate } from '../../src/lib/recipes.js';
import { takeChoices } from '../../src/lib/units.js';
import { lowState } from '../../src/lib/grocery.js';

describe('custom allergens', () => {
  it('adds a typed allergy, capitalised, once', () => {
    expect(addCustomAllergen(['Milk'], '  mushrooms ')).toEqual({ allergens: ['Milk', 'Mushrooms'] });
    expect(addCustomAllergen(['Mushrooms'], 'MUSHROOMS').error).toMatch(/already/);
    expect(addCustomAllergen([], '').error).toBeTruthy();
    expect(addCustomAllergen([], '123').error).toBeTruthy();
  });
  it('ticks a built-in one when typed', () => {
    expect(addCustomAllergen([], 'sesame')).toEqual({ allergens: ['Sesame'] });
  });
  it('stops at the limit', () => {
    const full = Array.from({ length: MAX_ALLERGENS }, (_, i) => 'A' + i);
    expect(addCustomAllergen(full, 'Kiwi').error).toMatch(/up to/);
  });
  it('matches recipe ingredients by name, singular or plural', () => {
    expect(customAllergenWords('Mushrooms')).toContain('mushroom');
    expect(customAllergenWords('Strawberries')).toContain('strawberry');
    const r = { ingredients: [{ name: 'Button mushroom' }, { name: 'Rice' }] };
    expect(evaluate(r, [], { allergens: ['Mushrooms'] }).allergens).toEqual(['Mushrooms']);
    expect(evaluate(r, [], { allergens: ['Kiwi'] }).allergens).toEqual([]);
  });
});

describe('using part of a level-tracked item', () => {
  it('offers some / most / all for a full one', () => {
    const c = takeChoices([{ mode: 'level', level: 'full', unit: 'g' }]);
    expect(c.map((x) => x.id)).toEqual(['some', 'most', 'all']);
    expect(c[0].level).toBe('half');
  });
  it('offers some / all for half and low', () => {
    expect(takeChoices([{ mode: 'level', level: 'half', unit: 'g' }]).map((x) => x.level || x.id)).toEqual(['low', 'all']);
    expect(takeChoices([{ mode: 'level', level: 'low', unit: 'g' }]).map((x) => x.id)).toEqual(['some', 'all']);
  });
});

describe('taking grams out of rice and flour', () => {
  it('offers 150 g, 250 g, 500 g and all', () => {
    const c = takeChoices([{ mode: 'amount', amount: 5000, unit: 'g', category: 'Grains & rice' }]);
    expect(c.map((x) => x.amount)).toEqual([150, 250, 500, 5000]);
  });
  it('leaves other gram items as they were', () => {
    const c = takeChoices([{ mode: 'amount', amount: 1000, unit: 'g', category: 'Meat & fish' }]);
    expect(c.map((x) => x.amount)).toEqual([250, 500, 1000]);
  });
});

describe('running-low level for level-tracked staples', () => {
  const half = [{ mode: 'level', level: 'half', unit: 'g' }];
  it('defaults to low', () => {
    expect(lowState(half, 'atta', [], { staple: true })).toBe(null);
    expect(lowState([{ mode: 'level', level: 'low', unit: 'g' }], 'atta', [], null)).toBe('low');
  });
  it('can be set to half', () => {
    expect(lowState(half, 'atta', [], { staple: true, lowLevel: 'half' })).toBe('low');
  });
});
