// Epic 8: recipe suggestions, filters and nutrition rules (extra cases).
import { describe, it, expect } from 'vitest';
import { kitchenKeywords, rankRecipes, evaluate, balanceTip, steps, fromMealDb, searchTerms, PAGE_SIZE, MAX_MISSING_SHARE } from '../../src/lib/recipes';
import { PAKISTANI_RECIPES } from '../../src/lib/pakistaniRecipes';
import { CATALOG } from '../../src/lib/catalog';
import { todayISO } from '../../src/lib/dates';

const TODAY = todayISO();
const cat = CATALOG;
const it_ = (name, days = 5, extra = {}) => ({ name, nameKey: name.toLowerCase(), expiry: days === null ? null : todayISO(days), ...extra });
const R = (name, ings, o = {}) => ({ id: name, name, category: 'Miscellaneous', ingredients: ings.map((n) => ({ name: n, measure: '1' })), ...o });
const kw = (...items) => kitchenKeywords(items, TODAY, cat);
const names = (rs) => rs.map((r) => r.name);

describe('FR7.1 - FR7.3 Suggestions and ranking', () => {
  it('TC-473 / TC-474 pages are 5 recipes at a time', () => expect(PAGE_SIZE).toBe(5));
  it('TC-475 the recipe using the soonest-expiring item comes first', () => {
    const keys = kw(it_('Chicken', 1), it_('Rice', 10, { nameKey: 'rice' }), it_('Potatoes', 20));
    const ranked = rankRecipes([R('Potato bake', ['Potatoes', 'Onion']), R('Chicken rice', ['Chicken', 'Rice']), R('Rice only', ['Rice'])], keys);
    expect(ranked[0].name).toBe('Chicken rice');
    expect(ranked[0].eval.soonest).toBe(1);
  });
  it('TC-476 the card counts what you have and what is missing', () => {
    const e = evaluate(R('Karahi', ['Chicken', 'Tomatoes', 'Onions', 'Cream']), kw(it_('Chicken'), it_('Tomatoes'), it_('Onions')));
    expect([e.matched.length, e.missing.length]).toEqual([3, 1]);
  });
  it('TC-477 the built-in dishes are all Pakistani and offline-ready', () => {
    expect(PAKISTANI_RECIPES.length).toBeGreaterThan(5);
    expect(PAKISTANI_RECIPES.every((r) => r.area === 'Pakistani' && r.id.startsWith('pk-'))).toBe(true);
    expect(PAKISTANI_RECIPES.some((r) => /Aloo Gosht/i.test(r.name))).toBe(true);
  });
  it('TC-478 / TC-332 an expired item is never used to suggest a recipe', () => {
    const keys = kw(it_('Chicken', -1), it_('Rice', 5));
    expect(keys.map((k) => k.nameKey)).not.toContain('chicken');
    expect(names(rankRecipes([R('Chicken only', ['Chicken'])], keys))).toEqual([]);
  });
  it('TC-479 a recipe missing more than half of its main ingredients is hidden; exactly half is shown', () => {
    const keys = kw(it_('Chicken'));
    expect(MAX_MISSING_SHARE).toBe(0.5);
    expect(names(rankRecipes([R('Half', ['Chicken', 'Beans'])], keys))).toEqual(['Half']);
    expect(names(rankRecipes([R('Mostly missing', ['Chicken', 'Beans', 'Pasta'])], keys))).toEqual([]);
  });
  it('TC-480 spices you do not have are listed as missing but do not hide the recipe', () => {
    const keys = kw(it_('Chicken'), it_('Rice', 5, { nameKey: 'rice' }));
    const r = rankRecipes([R('Plain', ['Chicken', 'Rice', 'Cumin', 'Turmeric', 'Garam masala', 'Vegetable oil'])], keys);
    expect(r).toHaveLength(1);
    expect(r[0].eval.missing.map((m) => m.name)).toEqual(expect.arrayContaining(['Cumin', 'Turmeric']));
    expect(r[0].eval.missingMain).toHaveLength(0);
  });
  it('TC-481 an empty kitchen gives no keywords and no suggestions', () => { expect(kw()).toEqual([]); expect(rankRecipes([R('X', ['Chicken'])], [])).toEqual([]); });
  it('TC-484 "Yoghurt" in the kitchen matches "Greek yogurt" and "natural yoghurt" in a recipe', () => {
    const keys = kw(it_('Yoghurt'));
    expect(evaluate(R('A', ['Greek yogurt']), keys).matched).toHaveLength(1);
    expect(evaluate(R('B', ['Natural Yoghurt']), keys).matched).toHaveLength(1);
  });
  it('TC-484 (extra) eggs/onions/tomatoes match singular recipe words', () => {
    const keys = kw(it_('Eggs'), it_('Onions'), it_('Tomatoes'));
    const e = evaluate(R('A', ['egg', 'onion', 'tomato']), keys);
    expect(e.matched).toHaveLength(3);
  });
  it('TC-475 (extra) what to search for starts with the soonest-expiring item and skips spices', () => {
    const keys = kw(it_('Chicken', 1), it_('Milk', 5), it_('Cumin seeds', 2, { nameKey: 'cumin seeds' }));
    expect(searchTerms(keys)[0]).toBe('Chicken');
    expect(searchTerms(keys)).not.toContain('Cumin seeds');
  });
});

describe('FR7.4 Dietary filters and allergens', () => {
  const keys = kw(it_('Chicken'), it_('Rice', 5, { nameKey: 'rice' }), it_('Butter'), it_('Fish'), it_('Yoghurt'), it_('Onions'));
  const rank = (recipes, dietary, opts) => names(rankRecipes(recipes, keys, dietary, opts));
  it('TC-485 vegetarian hides chicken, beef and mutton dishes', () => {
    const rs = [R('Chicken curry', ['Chicken', 'Onions']), R('Beef stew', ['Beef', 'Onions']), R('Mutton karahi', ['Mutton', 'Onions']), R('Onion rice', ['Onions', 'Rice'])];
    expect(rank(rs, { vegetarian: true })).toEqual(['Onion rice']);
  });
  it('TC-486 halal hides pork, bacon, wine and beer', () => {
    const rs = [R('Pork rice', ['Pork', 'Rice']), R('Bacon rice', ['Bacon', 'Rice']), R('Wine chicken', ['Chicken', 'Red wine']), R('Beer chicken', ['Chicken', 'Beer']), R('Plain chicken', ['Chicken', 'Rice'])];
    expect(rank(rs, { halal: true })).toEqual(['Plain chicken']);
  });
  it('TC-487 wine vinegar is not treated as alcohol for halal', () => expect(rank([R('Salad', ['Onions', 'Red wine vinegar'])], { halal: true })).toEqual(['Salad']));
  it('TC-488 mismatches can be shown, with a clear warning', () => {
    const r = rankRecipes([R('Chicken curry', ['Chicken', 'Onions'])], keys, { vegetarian: true }, { showMismatches: true });
    expect(r).toHaveLength(1);
    expect(r[0].eval.dietIssues).toEqual(['Not vegetarian']);
  });
  it('TC-489 a peanut allergy hides peanut recipes', () => expect(rank([R('Satay', ['Chicken', 'Peanut butter']), R('Plain', ['Chicken', 'Rice'])], { allergens: ['Peanuts'] })).toEqual(['Plain']));
  it('TC-490 a typed-in allergy ("Mushrooms") hides mushroom recipes', () => expect(rank([R('Mushroom rice', ['Rice', 'Mushrooms', 'Onions']), R('Plain', ['Rice', 'Onions'])], { allergens: ['Mushrooms'] })).toEqual(['Plain']));
  it('TC-491 / TC-081 an allergen is never shown, even when mismatches are allowed', () => {
    const r = rankRecipes([R('Satay', ['Chicken', 'Peanuts'])], keys, { allergens: ['Peanuts'], vegetarian: true }, { showMismatches: true });
    expect(r).toEqual([]);
  });
  it('TC-493 a milk allergy covers butter, ghee, cream and paneer', () => {
    for (const w of ['Butter', 'Ghee', 'Cream', 'Paneer', 'Cheddar cheese', 'Yogurt']) expect(rank([R('Dish', ['Chicken', w])], { allergens: ['Milk'] }), w).toEqual([]);
  });
  it('TC-494 a fish allergy covers tuna and salmon', () => {
    for (const w of ['Tuna', 'Salmon', 'Cod', 'Anchovies']) expect(rank([R('Dish', ['Rice', w])], { allergens: ['Fish'] }), w).toEqual([]);
  });
  it('TC-495 with no preferences set, every matching recipe may appear', () => expect(rank([R('A', ['Chicken', 'Rice']), R('B', ['Fish', 'Onions'])], {})).toHaveLength(2));
  it('TC-492 / TC-537 a recipe\'s allergens are reported so a warning can be shown (evaluate on a favourite)', () => {
    expect(evaluate(R('Satay', ['Chicken', 'Peanuts']), keys, { allergens: ['Peanuts'] }).allergens).toEqual(['Peanuts']);
  });
  it('TC-065 wheat/gluten and sesame allergens work as well', () => {
    expect(evaluate(R('Naan', ['Flour', 'Yoghurt']), keys, { allergens: ['Wheat / gluten'] }).allergens).toEqual(['Wheat / gluten']);
    expect(evaluate(R('Salad', ['Tahini']), keys, { allergens: ['Sesame'] }).allergens).toEqual(['Sesame']);
  });
});

describe('FR7.5 Sensible-nutrition rules', () => {
  const keys = kw(it_('Chicken'), it_('Rice', 5, { nameKey: 'rice' }), it_('Tomatoes'), it_('Onions'));
  it('TC-497 protein + carbohydrate + vegetables is a "balanced" meal', () => expect(evaluate(R('Karahi with roti', ['Chicken', 'Tomatoes', 'Roti']), keys).balanced).toBe(true));
  it('TC-498 balanced meals rank above unbalanced ones when expiry is equal', () => {
    const r = rankRecipes([R('Aaa chicken only', ['Chicken']), R('Zzz balanced', ['Chicken', 'Rice', 'Tomatoes'])], keys);
    expect(r[0].name).toBe('Zzz balanced');
  });
  it('TC-499 / TC-500 / TC-501 tips for a missing carbohydrate, vegetables or protein', () => {
    expect(balanceTip(evaluate(R('Curry', ['Chicken', 'Tomatoes']), keys))).toBe('Serve with rice or roti for a full meal.');
    expect(balanceTip(evaluate(R('Chicken rice', ['Chicken', 'Rice']), keys))).toBe('Add a salad or some vegetables on the side.');
    expect(balanceTip(evaluate(R('Rice and veg', ['Rice', 'Onions']), keys.filter((k) => k.nameKey !== 'chicken')))).toMatch(/Add daal, eggs or yoghurt for some protein\./);
  });
  it('TC-505 no tip is shown when the meal is already balanced', () => expect(balanceTip(evaluate(R('Full', ['Chicken', 'Rice', 'Tomatoes']), keys))).toBeNull());
  it('TC-502 a dessert is never suggested as a meal', () => expect(rankRecipes([R('Kheer', ['Rice', 'Milk'], { category: 'Dessert' })], kw(it_('Rice', 5, { nameKey: 'rice' }), it_('Milk')))).toEqual([]));
  it('TC-503 / TC-563 no calories or macros anywhere in the recipe evaluation', () => {
    const e = evaluate(R('Karahi', ['Chicken', 'Tomatoes']), keys);
    expect(JSON.stringify(e)).not.toMatch(/calor|kcal|macro/i);
  });
  it('TC-504 / TC-563 item calories do not change the order of suggestions', () => {
    const rs = [R('Alpha', ['Chicken', 'Rice']), R('Beta', ['Tomatoes', 'Onions'])];
    const plain = names(rankRecipes(rs, kw(it_('Chicken', 2), it_('Rice', 5, { nameKey: 'rice' }), it_('Tomatoes', 3), it_('Onions', 3))));
    const heavy = names(rankRecipes(rs, kw(it_('Chicken', 2, { calories: 9000 }), it_('Rice', 5, { nameKey: 'rice', calories: 1 }), it_('Tomatoes', 3, { calories: 500 }), it_('Onions', 3, { calories: 10000 }))));
    expect(heavy).toEqual(plain);
  });
});

describe('FR7.7 Recipe detail', () => {
  it('TC-507 each ingredient is "have" (with the kitchen item) or "missing"', () => {
    const e = evaluate(R('X', ['Chicken', 'Cream']), kw(it_('Chicken')));
    expect(e.matched[0]).toMatchObject({ name: 'Chicken', from: 'Chicken' });
    expect(e.missing.map((m) => m.name)).toEqual(['Cream']);
  });
  it('TC-507 (extra) water and salt are "pantry basics": never listed as missing', () => expect(evaluate(R('X', ['Water', 'Salt', 'Black pepper']), kw(it_('Chicken'))).missing).toEqual([]));
  it('TC-508 the method is shown as numbered steps (from lines or from sentences)', () => {
    expect(steps('1. Chop the onions.\r\n2. Fry them.\r\nstep 3: Add chicken.')).toEqual(['Chop the onions.', 'Fry them.', 'Add chicken.']);
    expect(steps('Chop the onions. Fry them well. Add the chicken.')).toEqual(['Chop the onions.', 'Fry them well.', 'Add the chicken.']);
    expect(steps('')).toEqual([]);
  });
  it('TC-517 / TC-515 TheMealDB records are converted, blanks are dropped', () => {
    const r = fromMealDb({ idMeal: 52772, strMeal: 'Teriyaki', strIngredient1: 'Soy sauce', strMeasure1: '3 tbsp', strIngredient2: '', strMeasure2: ' ', strCategory: 'Chicken', strInstructions: 'Cook.' });
    expect(r).toMatchObject({ id: '52772', name: 'Teriyaki', category: 'Chicken' });
    expect(r.ingredients).toEqual([{ name: 'Soy sauce', measure: '3 tbsp' }]);
  });
  it('TC-514 the missing ingredients are all named, so the list can skip ones already added', () => {
    const e = evaluate(R('X', ['Chicken', 'Cream', 'Paneer']), kw(it_('Chicken')));
    expect(e.missing.map((m) => m.name)).toEqual(['Cream', 'Paneer']);
  });
});
