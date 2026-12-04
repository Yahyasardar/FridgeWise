// Allergies on the profile (F05, FR7.4). The built-in list, plus allergies
// the person types in themselves. Both are stored in users/{uid}.dietary.allergens
// (at most 20, the limit in firestore.rules). Pure logic, no Firebase.

export const ALLERGENS = ['Peanuts', 'Tree nuts', 'Milk', 'Eggs', 'Wheat / gluten', 'Soy', 'Fish', 'Shellfish', 'Sesame'];
export const MAX_ALLERGENS = 20;
export const MAX_ALLERGEN_LENGTH = 40;

const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// Adds a typed-in allergy. Returns { allergens } or { error }.
// Typing a built-in one (any case) just ticks it.
export function addCustomAllergen(current, typed) {
  const list = current || [];
  const t = tidy(typed);
  if (!t) return { error: 'Type an allergy first.' };
  if (t.length > MAX_ALLERGEN_LENGTH) return { error: `Keep it under ${MAX_ALLERGEN_LENGTH} characters.` };
  if (!/[a-z]/i.test(t)) return { error: 'Use letters, e.g. “Mushrooms”.' };
  const builtIn = ALLERGENS.find((a) => a.toLowerCase() === t.toLowerCase());
  const name = builtIn || t.charAt(0).toUpperCase() + t.slice(1);
  if (list.some((a) => a.toLowerCase() === name.toLowerCase())) return { error: `${name} is already on your list.` };
  if (list.length >= MAX_ALLERGENS) return { error: `You can save up to ${MAX_ALLERGENS} allergies.` };
  return { allergens: [...list, name] };
}

// Words to look for in recipe ingredients for a typed-in allergy:
// "Mushrooms" matches "mushroom" and "mushrooms"; "Mustard, celery" both.
export function customAllergenWords(name) {
  const out = new Set();
  for (const part of String(name || '').toLowerCase().split(/[,/&]| and /)) {
    const w = part.replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (w.length < 2) continue;
    out.add(w);
    if (w.length > 3 && w.endsWith('ies')) out.add(w.slice(0, -3) + 'y');
    else if (w.length > 3 && w.endsWith('es') && /(s|x|z|ch|sh|o)es$/.test(w)) out.add(w.slice(0, -2));
    else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) out.add(w.slice(0, -1));
  }
  return [...out];
}
