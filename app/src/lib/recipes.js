// Epic 8: recipe rules (F52–F57, SRS FR7.1–FR7.8). Pure logic, no network,
// so it can be unit-tested. Recipes come from TheMealDB (src/lib/recipeApi.js)
// plus the team's own Pakistani recipes (src/lib/pakistaniRecipes.js).
//
// A recipe here: { id, name, thumb, category, area, tags, instructions,
//   youtube, ingredients: [{ name, measure }] }
import { nameKey } from './catalog.js';
import { daysBetween } from './notifications.js';
import { customAllergenWords } from './allergens.js';

export const PAGE_SIZE = 5;                   // Q72: five at a time, with refresh
export const MAX_MISSING_SHARE = 0.5;         // Q71: hide if missing more than half

// What to search TheMealDB for, per catalogue item. null = don't search by it
// (spices, oils and sauces match almost everything and say little).
export const MEALDB_NAME = {
  milk: 'Milk', yoghurt: 'Yogurt', eggs: 'Eggs', butter: 'Butter', cheese: 'Cheese', paneer: 'Paneer', cream: 'Cream',
  chicken: 'Chicken', beef: 'Beef', mutton: 'Lamb', mince: 'Minced Beef', fish: 'White Fish', 'frozen-chicken': 'Chicken',
  onions: 'Onions', potatoes: 'Potatoes', tomatoes: 'Tomatoes', spinach: 'Spinach', cabbage: 'Cabbage', carrots: 'Carrots',
  peas: 'Peas', aubergine: 'Aubergine', cucumber: 'Cucumber', capsicum: 'Red Pepper', cauliflower: 'Cauliflower', okra: 'Okra',
  lemons: 'Lemon', bananas: 'Banana', apples: 'Apples', mangoes: 'Mango', dates: 'Medjool Dates',
  bread: 'Bread', naan: 'Naan Bread', basmati: 'Basmati Rice', rice: 'Rice', oats: 'Oats', vermicelli: 'Rice Vermicelli',
  pasta: 'Spaghetti', noodles: 'Noodles', masoor: 'Lentils', moong: 'Lentils', 'chana-daal': 'Lentils', chickpeas: 'Chickpeas',
  'kidney-beans': 'Kidney Beans', atta: 'Flour', maida: 'Plain Flour', garlic: null, ginger: null
};

// Words that link a recipe ingredient back to what's in the kitchen.
const SYNONYMS = {
  yoghurt: ['yogurt', 'yoghurt', 'dahi'], eggs: ['egg'], onions: ['onion', 'shallot'], tomatoes: ['tomato', 'passata'],
  potatoes: ['potato'], 'green chillies': ['chilli', 'chili', 'jalapeno'], capsicum: ['pepper', 'capsicum'], lemons: ['lemon'],
  aubergine: ['aubergine', 'eggplant', 'egg plant'], coriander: ['coriander', 'cilantro'], mutton: ['lamb', 'mutton', 'goat'],
  mince: ['mince', 'minced', 'ground beef'], fish: ['fish', 'cod', 'haddock', 'salmon'], atta: ['flour', 'whole wheat'], maida: ['flour'],
  'basmati rice': ['rice'], 'masoor daal': ['lentil', 'dal'], 'moong daal': ['lentil', 'dal'], 'chana daal': ['lentil', 'dal', 'chickpea'],
  chickpeas: ['chickpea'], 'cooking oil': ['oil'], ghee: ['ghee', 'butter'], 'red chilli powder': ['chilli powder', 'chili powder'],
  'cumin seeds': ['cumin'], naan: ['naan'], 'tea leaves': ['tea'], bananas: ['banana'], apples: ['apple'], carrots: ['carrot']
};

// Assumed to be in any kitchen, so never counted as missing.
const ASSUMED = ['water', 'salt', 'pepper', 'black pepper', 'sea salt', 'kosher salt', 'ice', 'boiling water', 'warm water', 'cold water'];

// Seasonings, oils and flavourings: listed as missing if you don't have them,
// but not counted towards "missing more than half" (Q71), which is about the
// main ingredients. Otherwise almost every recipe would be hidden.
const SEASONING = ['oil', 'spice', 'powder', 'seasoning', 'masala', 'cumin', 'turmeric', 'paprika', 'chilli flakes', 'chili flakes', 'cinnamon', 'cardamom', 'clove', 'nutmeg', 'thyme', 'oregano', 'basil', 'bay lea', 'rosemary', 'sage', 'dill', 'parsley', 'mint', 'coriander', 'cilantro', 'fenugreek', 'fennel seed', 'mustard', 'saffron', 'allspice', 'star anise', 'vanilla', 'sugar', 'honey', 'vinegar', 'soy sauce', 'stock', 'bouillon', 'garlic', 'ginger', 'lemon juice', 'lime juice', 'zest', 'tomato puree', 'tomato paste', 'ketchup', 'worcestershire', 'tabasco', 'hot sauce', 'baking powder', 'bicarbonate', 'yeast', 'cornstarch', 'cornflour', 'corn flour', 'seeds', 'herbs', 'chives', 'tarragon', 'marjoram', 'sesame', 'harissa', 'curry paste', 'ras el hanout', 'ghee', 'ajwain', 'curry lea', 'red chilli', 'anardana', 'pomegranate seed'];
export const isSeasoning = (name) => has(norm(name), SEASONING);

// FR7.4: allergens are a hard exclusion (never shown).
export const ALLERGEN_WORDS = {
  Peanuts: ['peanut'],
  'Tree nuts': ['almond', 'cashew', 'walnut', 'pecan', 'hazelnut', 'hazlenut', 'pistachio', 'pine nut', 'macadamia', 'brazil nut', 'chestnut', 'marzipan', 'nutella', 'praline'],
  Milk: ['milk', 'butter', 'cheese', 'cream', 'yogurt', 'yoghurt', 'ghee', 'paneer', 'mozzarella', 'parmesan', 'cheddar', 'ricotta', 'mascarpone', 'feta', 'custard', 'creme fraiche', 'fromage', 'brie', 'gouda', 'gruy', 'pecorino', 'stilton', 'curd', 'whey', 'ice cream', 'condensed'],
  Eggs: ['egg', 'mayonnaise', 'meringue'],
  'Wheat / gluten': ['flour', 'bread', 'pasta', 'spaghetti', 'noodle', 'naan', 'tortilla', 'couscous', 'bulgur', 'breadcrumb', 'pastry', 'lasagne', 'macaroni', 'penne', 'rigatoni', 'farfalle', 'tagliatelle', 'fettuccine', 'linguine', 'pappardelle', 'semolina', 'barley', 'rye', 'biscuit', 'bun', 'baguette', 'ciabatta', 'muffin', 'pita', 'udon', 'wonton', 'soy sauce', 'worcestershire', 'stout', 'beer', 'khus khus', ' atta', 'maida', 'paratha', 'chapati'],
  Soy: ['soy', 'soya', 'tofu', 'edamame', 'miso', 'doubanjiang', 'black bean sauce'],
  Fish: ['fish', 'salmon', 'tuna', 'cod', 'haddock', 'mackerel', 'sardine', 'anchov', 'herring', 'snapper', 'monkfish', 'barramundi', 'pilchard', 'trout'],
  Shellfish: ['prawn', 'shrimp', 'crab', 'lobster', 'mussel', 'clam', 'oyster', 'scallop', 'squid', 'calamari', 'langoustine'],
  Sesame: ['sesame', 'tahini']
};

const MEAT_WORDS = ['chicken', 'beef', 'lamb', 'mutton', 'goat', 'pork', 'bacon', 'ham', 'sausage', 'chorizo', 'mince', 'steak', 'veal', 'duck', 'turkey', 'kidney ', 'oxtail', 'tripe', 'prosciutto', 'salami', 'pepperoni', 'kielbasa', 'black pudding', 'suet', 'lard', 'gelatine', 'anchov', 'fish', 'prawn', 'shrimp', 'salmon', 'tuna', 'cod', 'haddock', 'mackerel', 'squid', 'mussel', 'clam', 'oyster', 'crab', 'sardine', 'herring', 'snapper', 'monkfish', 'stock cube', 'beef stock', 'chicken stock', 'doner', 'corned beef', 'meat'];
const NOT_MEAT = ['kidney bean', 'vegetable stock', 'fish sauce-free'];
const HARAM_WORDS = ['pork', 'bacon', 'ham', 'prosciutto', 'parma', 'chorizo', 'salami', 'pepperoni', 'kielbasa', 'polish sausage', 'lard', 'black pudding', 'wine', 'beer', 'stout', 'rum', 'brandy', 'sherry', 'sake', 'mirin', 'cider', 'grand marnier', 'liqueur', 'vodka', 'whisky', 'gelatine'];
const NOT_HARAM = ['wine vinegar', 'cider vinegar', 'rice wine vinegar', 'red wine vinegar', 'white wine vinegar', 'hamburger bun'];

// FR7.5: protein, carbohydrate and fruit or vegetables (team-written, for the PO to approve).
const PROTEIN = ['chicken', 'beef', 'lamb', 'mutton', 'goat', 'mince', 'fish', 'salmon', 'tuna', 'cod', 'prawn', 'egg', 'lentil', 'dal', 'bean', 'chickpea', 'paneer', 'cheese', 'yogurt', 'yoghurt', 'tofu', 'turkey', 'duck', 'pea', 'quinoa', 'milk'];
const CARB = ['rice', 'bread', 'pasta', 'spaghetti', 'noodle', 'potato', 'flour', 'naan', 'tortilla', 'couscous', 'oat', 'bulgur', 'quinoa', 'roti', 'paratha', 'macaroni', 'penne', 'lasagne', 'bun', 'pitta', 'pita', 'chapati', 'vermicelli', 'barley', 'corn', 'sweet potato', 'pastry', 'dough'];
const PRODUCE = ['tomato', 'onion', 'spinach', 'carrot', 'pepper', 'aubergine', 'cabbage', 'pea', 'bean', 'cauliflower', 'broccoli', 'okra', 'courgette', 'zucchini', 'cucumber', 'lettuce', 'kale', 'leek', 'celery', 'mushroom', 'squash', 'pumpkin', 'potato', 'lemon', 'lime', 'apple', 'banana', 'mango', 'orange', 'berry', 'berries', 'date', 'fig', 'raisin', 'apricot', 'peach', 'pear', 'avocado', 'chilli', 'garlic', 'ginger', 'coriander', 'mint', 'herb', 'vegetable', 'salad', 'beetroot', 'turnip', 'sweetcorn', 'corn'];

const norm = (s) => ` ${String(s || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
// Short words must start a word ("egg" matches "eggs", not "veggie").
const has = (text, words) => words.some((w) => text.includes(w.trim().length <= 3 ? ` ${w.trim()}` : w));
const hasAnyIngredient = (ings, words, except = []) => ings.some((i) => { const n = norm(i.name); return has(n, words) && !has(n, except); });

// Keywords for each thing in the kitchen (non-expired), with its soonest expiry.
export function kitchenKeywords(items, today, catalog) {
  const out = new Map();
  for (const it of items || []) {
    if (it.expiry && daysBetween(today, it.expiry) < 0) continue;      // FR7.1: no expired items
    const nk = it.nameKey || nameKey(it.name);
    const c = (catalog || []).find((x) => x.id === it.catalogId) || (catalog || []).find((x) => nameKey(x.name) === nk);
    const words = new Set([nk, ...(SYNONYMS[nk] || [])]);
    const md = c && MEALDB_NAME[c.id];
    if (md) words.add(md.toLowerCase());
    if (nk.endsWith('s')) words.add(nk.slice(0, -1));
    const days = it.expiry ? daysBetween(today, it.expiry) : null;
    const prev = out.get(nk);
    if (!prev || (days !== null && (prev.days === null || days < prev.days))) {
      out.set(nk, { nameKey: nk, name: it.name, words: [...words], days, catalogId: c ? c.id : null, search: c ? MEALDB_NAME[c.id] ?? null : it.name });
    }
  }
  return [...out.values()];
}

// What to search for: soonest-expiring first (F52), main ingredients only.
export function searchTerms(keywords, max = 6) {
  const list = keywords.filter((k) => k.search).sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  const seen = new Set();
  const out = [];
  for (const k of list) { if (!seen.has(k.search)) { seen.add(k.search); out.push(k.search); } if (out.length >= max) break; }
  return out;
}

function matchIngredient(ing, keywords) {
  const n = norm(ing.name);
  return keywords.find((k) => k.words.some((w) => n.includes(` ${w} `) || n.includes(` ${w}s `) || n.trim() === w || (w.length > 4 && n.includes(w))));
}

// Matched / missing ingredients, diet and allergen checks, nutrition rules.
export function evaluate(recipe, keywords, dietary = {}) {
  const ings = recipe.ingredients || [];
  const matched = [];
  const missing = [];
  let soonest = null;
  for (const ing of ings) {
    const n = norm(ing.name);
    const k = matchIngredient(ing, keywords);
    if (k) { matched.push({ ...ing, from: k.name }); if (k.days !== null && (soonest === null || k.days < soonest)) soonest = k.days; }
    else if (!ASSUMED.includes(n.trim())) missing.push(ing);
  }
  // Typed-in allergies (not in ALLERGEN_WORDS) match on their own name.
  const allergens = (dietary.allergens || []).filter((a) => hasAnyIngredient(ings, ALLERGEN_WORDS[a] || customAllergenWords(a)));
  const meat = recipe.category === 'Vegetarian' || recipe.category === 'Vegan' ? false
    : ['Beef', 'Chicken', 'Lamb', 'Goat', 'Pork', 'Seafood'].includes(recipe.category) || hasAnyIngredient(ings, MEAT_WORDS, NOT_MEAT);
  const haram = recipe.category === 'Pork' || hasAnyIngredient(ings, HARAM_WORDS, NOT_HARAM);
  const dietIssues = [];
  if (dietary.vegetarian && meat) dietIssues.push('Not vegetarian');
  if (dietary.halal && haram) dietIssues.push('Not halal (pork or alcohol)');
  const nutrition = {
    protein: hasAnyIngredient(ings, PROTEIN),
    carb: hasAnyIngredient(ings, CARB),
    produce: hasAnyIngredient(ings, PRODUCE),
    dessert: recipe.category === 'Dessert'
  };
  const mainMissing = missing.filter((m) => !isSeasoning(m.name));
  const mainMatched = matched.filter((m) => !isSeasoning(m.name));
  const counted = mainMatched.length + mainMissing.length || 1;
  return {
    matched, missing, soonest,
    missingMain: mainMissing,
    missingShare: mainMissing.length / counted,
    allergens, dietIssues, nutrition,
    balanced: nutrition.protein && nutrition.carb && nutrition.produce && !nutrition.dessert
  };
}

// F52 + FR7.4 + FR7.5 + Q71: which recipes to show, best first.
//   - allergens: never shown;
//   - diet mismatch: hidden, or shown with a warning if the person allows it;
//   - desserts never suggested as a meal; missing more than half: hidden;
//   - nearest expiry first, then balanced meals, then fewest missing.
export function rankRecipes(recipes, keywords, dietary = {}, { showMismatches = false } = {}) {
  const out = [];
  for (const r of recipes) {
    const e = evaluate(r, keywords, dietary);
    if (e.allergens.length) continue;
    if (e.dietIssues.length && !showMismatches) continue;
    if (e.nutrition.dessert) continue;
    if (!e.matched.length || e.missingShare > MAX_MISSING_SHARE) continue;
    out.push({ ...r, eval: e });
  }
  const s = (x) => (x.eval.soonest === null ? 9999 : x.eval.soonest);
  return out.sort((a, b) => s(a) - s(b)
    || Number(b.eval.balanced) - Number(a.eval.balanced)
    || a.eval.dietIssues.length - b.eval.dietIssues.length
    || a.eval.missingShare - b.eval.missingShare
    || a.name.localeCompare(b.name));
}

// A tip when a recipe is short of one food group (FR7.5 without calorie counting).
export function balanceTip(e) {
  if (e.balanced) return null;
  if (!e.nutrition.carb) return 'Serve with rice or roti for a full meal.';
  if (!e.nutrition.produce) return 'Add a salad or some vegetables on the side.';
  if (!e.nutrition.protein) return 'Add daal, eggs or yoghurt for some protein.';
  return null;
}

// TheMealDB's flat format -> our recipe shape.
export function fromMealDb(m) {
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    const name = String(m['strIngredient' + i] || '').trim();
    if (name) ingredients.push({ name, measure: String(m['strMeasure' + i] || '').trim() });
  }
  return {
    id: String(m.idMeal), name: m.strMeal, thumb: m.strMealThumb || null, category: m.strCategory || null,
    area: m.strArea || null, tags: String(m.strTags || '').split(',').map((t) => t.trim()).filter(Boolean),
    instructions: String(m.strInstructions || '').trim(), youtube: m.strYoutube || null, source: m.strSource || null, ingredients
  };
}

// Instructions as numbered steps (FR7.7).
export function steps(text) {
  const raw = String(text || '').replace(/\r/g, '').split(/\n+/).map((s) => s.replace(/^\s*(step\s*)?\d+[.):-]?\s*/i, '').trim()).filter((s) => s.length > 2);
  if (raw.length > 1) return raw;
  return String(text || '').split(/(?<=\.)\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
}
