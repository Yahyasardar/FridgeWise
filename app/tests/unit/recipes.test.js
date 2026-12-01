// Epic 8: recipe rules (F52–F55, SRS FR7.1, FR7.3–FR7.5).
import { describe, it, expect } from 'vitest';
import { kitchenKeywords, searchTerms, evaluate, rankRecipes, balanceTip, fromMealDb, steps } from '../../src/lib/recipes.js';
import { addDays } from '../../src/lib/notifications.js';
import { CATALOG } from '../../src/lib/catalog.js';

const TODAY = '2026-11-28';
const item = (name, catalogId, days) => ({ name, nameKey: name.toLowerCase(), catalogId, expiry: days == null ? null : addDays(TODAY, days) });
const kitchen = [item('Chicken', 'chicken', 0), item('Basmati rice', 'basmati', 6), item('Tomatoes', 'tomatoes', 3), item('Onions', 'onions', 10),
  item('Yoghurt', 'yoghurt', 1), item('Milk', 'milk', -2), item('Cooking oil', 'cooking-oil', null)];
const kw = kitchenKeywords(kitchen, TODAY, CATALOG);
const recipe = (id, name, category, ings) => ({ id, name, category, ingredients: ings.map((n) => ({ name: n, measure: '' })) });

describe('what to search for (F52)', () => {
  it('soonest-expiring first, no expired items, no oils or spices', () => {
    expect(searchTerms(kw)).toEqual(['Chicken', 'Yogurt', 'Tomatoes', 'Basmati Rice', 'Onions']);
    expect(kw.find((k) => k.nameKey === 'milk')).toBeUndefined();
  });
});

describe('matching ingredients', () => {
  it('links recipe words to kitchen items, ignores water and salt', () => {
    const e = evaluate(recipe('1', 'Biryani', 'Chicken', ['Chicken Thighs', 'Basmati Rice', 'Plum Tomatoes', 'Onion', 'Greek Yogurt', 'Water', 'Salt', 'Garam Masala']), kw);
    expect(e.matched.map((m) => m.from)).toEqual(['Chicken', 'Basmati rice', 'Tomatoes', 'Onions', 'Yoghurt']);
    expect(e.missing.map((m) => m.name)).toEqual(['Garam Masala']);
    expect(e.missingShare).toBe(0);           // spices don't count towards "missing half"
    expect(e.soonest).toBe(0);
  });
});

describe('filters (FR7.4)', () => {
  const peanut = recipe('2', 'Satay chicken', 'Chicken', ['Chicken', 'Peanut Butter', 'Rice', 'Onion']);
  const pork = recipe('3', 'Chorizo rice', 'Chicken', ['Chicken', 'Chorizo', 'Rice', 'Tomatoes']);
  const veg = recipe('4', 'Tomato rice', 'Vegetarian', ['Basmati Rice', 'Tomatoes', 'Onions', 'Yogurt']);
  it('allergens are never shown, not even with a warning', () => {
    expect(rankRecipes([peanut], kw, { allergens: ['Peanuts'] }, { showMismatches: true })).toHaveLength(0);
    expect(rankRecipes([peanut], kw, {})).toHaveLength(1);
  });
  it('halal and vegetarian hide mismatches, or flag them if allowed', () => {
    expect(rankRecipes([pork], kw, { halal: true })).toHaveLength(0);
    const shown = rankRecipes([pork], kw, { halal: true }, { showMismatches: true });
    expect(shown[0].eval.dietIssues).toEqual(['Not halal (pork or alcohol)']);
    expect(rankRecipes([pork, veg], kw, { vegetarian: true }).map((r) => r.name)).toEqual(['Tomato rice']);
  });
  it('wine vinegar is fine for halal; chicken stock is not vegetarian', () => {
    expect(evaluate(recipe('5', 'x', 'Chicken', ['Chicken', 'Red Wine Vinegar']), kw, { halal: true }).dietIssues).toEqual([]);
    expect(evaluate(recipe('6', 'x', 'Side', ['Rice', 'Chicken Stock']), kw, { vegetarian: true }).dietIssues).toEqual(['Not vegetarian']);
  });
});

describe('ranking and nutrition (F52, FR7.5, Q71)', () => {
  it('desserts and recipes missing over half the main ingredients are left out', () => {
    const cake = recipe('7', 'Cake', 'Dessert', ['Milk', 'Eggs', 'Flour', 'Sugar']);
    const far = recipe('8', 'Lamb stew', 'Lamb', ['Lamb', 'Carrots', 'Celery', 'Onion']);
    expect(rankRecipes([cake, far], kw, {})).toHaveLength(0);
  });
  it('nearest expiry first, then balanced meals', () => {
    const a = recipe('9', 'Raita', 'Side', ['Yogurt', 'Cucumber', 'Salt']);
    const b = recipe('10', 'Chicken rice', 'Chicken', ['Chicken', 'Rice', 'Tomatoes', 'Onion']);
    const c = recipe('11', 'Tomato soup', 'Starter', ['Tomatoes', 'Onion', 'Water']);
    expect(rankRecipes([a, b, c], kw, {}).map((r) => r.name)).toEqual(['Chicken rice', 'Raita', 'Tomato soup']);
    expect(rankRecipes([b], kw, {})[0].eval.balanced).toBe(true);
  });
  it('tips when a food group is missing', () => {
    expect(balanceTip(evaluate(recipe('12', 'Curry', 'Chicken', ['Chicken', 'Tomatoes']), kw))).toBe('Serve with rice or roti for a full meal.');
  });
});

describe('TheMealDB format', () => {
  it('reads ingredients and steps', () => {
    const r = fromMealDb({ idMeal: '1', strMeal: 'X', strCategory: 'Chicken', strIngredient1: 'Chicken', strMeasure1: '1 kg', strIngredient2: ' ', strTags: 'Curry,Spicy', strInstructions: 'STEP 1\r\nCut it.\r\nSTEP 2\r\nCook it.' });
    expect(r.ingredients).toEqual([{ name: 'Chicken', measure: '1 kg' }]);
    expect(r.tags).toEqual(['Curry', 'Spicy']);
    expect(steps(r.instructions)).toEqual(['Cut it.', 'Cook it.']);
  });
});

describe('Pakistani recipes', async () => {
  const { PAKISTANI_RECIPES, isLocalRecipe } = await import('../../src/lib/pakistaniRecipes.js');
  const { ALLERGEN_WORDS } = await import('../../src/lib/recipes.js');

  it('are well formed, with unique pk- ids', () => {
    const ids = PAKISTANI_RECIPES.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of PAKISTANI_RECIPES) {
      expect(isLocalRecipe(x.id)).toBe(true);
      expect(x.area).toBe('Pakistani');
      expect(x.ingredients.length).toBeGreaterThan(3);
      expect(steps(x.instructions).length).toBeGreaterThan(2);
    }
  });

  it('are suggested from a Pakistani kitchen', () => {
    const ranked = rankRecipes(PAKISTANI_RECIPES, kw).map((x) => x.name);
    expect(ranked).toContain('Chicken Karahi');
    expect(ranked).toContain('Chicken Biryani');
    expect(ranked[0]).toMatch(/Chicken/);          // chicken expires today
  });

  it('follow the halal and vegetarian checks', () => {
    expect(rankRecipes(PAKISTANI_RECIPES, kw, { halal: true }).length).toBe(rankRecipes(PAKISTANI_RECIPES, kw).length);
    expect(rankRecipes(PAKISTANI_RECIPES, kw, { vegetarian: true }).some((x) => /Chicken|Beef|Mutton|Fish/i.test(x.ingredients.map((i) => i.name).join()))).toBe(false);
  });

  it('atta counts as wheat, besan does not', () => {
    const daal = [item('Masoor daal', 'masoor', 30), item('Basmati rice', 'basmati', 30), item('Onions', 'onions', 30), item('Beef', 'beef', 2), item('Atta', 'atta', 60)];
    const k = kitchenKeywords(daal, TODAY, CATALOG);
    const names = (d) => rankRecipes(PAKISTANI_RECIPES, k, d).map((x) => x.name);
    expect(names({})).toContain('Masoor Daal with Rice');
    expect(names({})).toContain('Beef Nihari');
    expect(names({ allergens: ['Wheat / gluten'] })).not.toContain('Beef Nihari');
    expect(ALLERGEN_WORDS['Wheat / gluten']).toContain(' atta');
  });
});
