// Epic 8: TheMealDB (free, no key) with a cache on the device (F56, FR7.8):
// recipes stay readable offline, and the free API isn't asked twice for the
// same thing. Search results are fresh for a day, recipe details for 30 days.
import { fromMealDb } from './recipes.js';

const BASE = 'https://www.themealdb.com/api/json/v1/1/';
const DAY = 864e5;
const P = 'fw-recipes:';

function read(key, maxAge) {
  try {
    const v = JSON.parse(localStorage.getItem(P + key));
    if (!v) return null;
    return { data: v.data, stale: Date.now() - v.at > maxAge };
  } catch { return null; }
}
function write(key, data) {
  try { localStorage.setItem(P + key, JSON.stringify({ at: Date.now(), data })); } catch { trim(); }
}
// Storage full: drop the oldest cached recipes.
function trim() {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(P + 'meal:'));
    keys.map((k) => [k, (JSON.parse(localStorage.getItem(k)) || {}).at || 0]).sort((a, b) => a[1] - b[1])
      .slice(0, Math.ceil(keys.length / 3)).forEach(([k]) => localStorage.removeItem(k));
  } catch { /* nothing to do */ }
}

async function getJson(path) {
  const res = await fetch(BASE + path);
  if (!res.ok) throw Object.assign(new Error('recipes-unavailable'), { code: 'recipes/unavailable' });
  return res.json();
}

// Cached when fresh; fetched when online and stale (FR7.8); the stale copy
// is used if the network fails.
async function cached(key, maxAge, load) {
  const c = read(key, maxAge);
  if (c && (!c.stale || (typeof navigator !== 'undefined' && navigator.onLine === false))) return c.data;
  try {
    const data = await load();
    write(key, data);
    return data;
  } catch (err) {
    if (c) return c.data;
    throw err;
  }
}

// Meal ids that use this ingredient.
export const mealsWith = (ingredient) => cached('with:' + ingredient.toLowerCase(), DAY, async () => {
  const j = await getJson('filter.php?i=' + encodeURIComponent(ingredient.replace(/ /g, '_')));
  return (j.meals || []).map((m) => String(m.idMeal));
});

export const getRecipe = (id) => cached('meal:' + id, 30 * DAY, async () => {
  const j = await getJson('lookup.php?i=' + encodeURIComponent(id));
  if (!j.meals || !j.meals[0]) throw Object.assign(new Error('not-found'), { code: 'recipes/not-found' });
  return fromMealDb(j.meals[0]);
});

export const cachedRecipe = (id) => { const c = read('meal:' + id, Infinity); return c ? c.data : null; };

// Recipes worth checking for these ingredients: the ones that use the most
// of them come first. Fetches up to `max` full recipes.
export async function candidates(terms, max = 24) {
  const hits = new Map();
  const lists = await Promise.all(terms.map((t) => mealsWith(t).catch(() => [])));
  lists.forEach((ids, i) => ids.forEach((id) => hits.set(id, (hits.get(id) || 0) + (terms.length - i) / terms.length + 1)));
  const ids = [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([id]) => id);
  const out = await Promise.all(ids.map((id) => getRecipe(id).catch(() => null)));
  return out.filter(Boolean);
}
