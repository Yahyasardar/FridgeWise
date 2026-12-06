// Epic 8: recipe caching (FR7.8) and favourites (FR7.6).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ sets: [], deletes: [], snap: { docs: [] } }));
vi.mock('../../src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_d, ...s) => ({ path: s.join('/') }),
  doc: (c, id) => ({ path: `${c.path}/${id}` }),
  query: (c) => c, limit: () => ({}),
  onSnapshot: (_q, cb) => { cb(h.snap); return () => {}; },
  serverTimestamp: () => '__ts__',
  setDoc: async (ref, data) => { h.sets.push({ path: ref.path, data }); },
  deleteDoc: async (ref) => { h.deletes.push(ref.path); }
}));

// A tiny localStorage (keys are own properties, like a browser) that can also be "full".
const mem = {};
let full = false;
const ls = mem;
const method = (name, fn) => Object.defineProperty(ls, name, { value: fn, enumerable: false, configurable: true });
method('getItem', (k) => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null));
method('setItem', (k, v) => { if (full) throw new Error('QuotaExceededError'); mem[k] = String(v); });
method('removeItem', (k) => { delete mem[k]; });
Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });

const api = await import('../../src/lib/recipeApi.js');
const fav = await import('../../src/lib/favourites.js');
const { PAKISTANI_RECIPES } = await import('../../src/lib/pakistaniRecipes.js');

const setOnline = (v) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: v }, configurable: true });
const mealJson = (id) => ({ meals: [{ idMeal: id, strMeal: 'Meal ' + id, strIngredient1: 'Chicken', strMeasure1: '1', strCategory: 'Chicken', strInstructions: 'Cook.' }] });
let fetchMock;
beforeEach(() => {
  for (const k of Object.keys(mem)) delete mem[k];
  full = false; setOnline(true);
  h.sets.length = 0; h.deletes.length = 0;
  fetchMock = vi.fn(async (url) => ({ ok: true, json: async () => (String(url).includes('filter.php') ? { meals: [{ idMeal: '1' }, { idMeal: '2' }] } : mealJson(String(url).split('=').pop())) }));
  globalThis.fetch = fetchMock;
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => vi.useRealTimers());
const day = 864e5;

describe('FR7.8 Recipe caching', () => {
  it('TC-518 the second search for the same ingredient comes from the cache (no new call)', async () => {
    expect(await api.mealsWith('Chicken')).toEqual(['1', '2']);
    expect(await api.mealsWith('Chicken')).toEqual(['1', '2']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('TC-518 (extra) a different ingredient is a new search', async () => { await api.mealsWith('Chicken'); await api.mealsWith('Rice'); expect(fetchMock).toHaveBeenCalledTimes(2); });
  it('TC-520 a search is fresh for a day: after a day and a bit, a new search is made when online', async () => {
    await api.mealsWith('Chicken');
    vi.setSystemTime(Date.now() + 23 * 3600e3);
    await api.mealsWith('Chicken');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2 * 3600e3);
    await api.mealsWith('Chicken');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('TC-519 a recipe is cached for 30 days', async () => {
    await api.getRecipe('100');
    vi.setSystemTime(Date.now() + 29 * day);
    await api.getRecipe('100');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2 * day);
    await api.getRecipe('100');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('TC-521 / TC-461 offline, even an old cached recipe or search is still served', async () => {
    await api.getRecipe('100'); await api.mealsWith('Chicken');
    vi.setSystemTime(Date.now() + 40 * day); setOnline(false);
    expect((await api.getRecipe('100')).name).toBe('Meal 100');
    expect(await api.mealsWith('Chicken')).toEqual(['1', '2']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('TC-482 if the service fails but an old copy exists, the old copy is used', async () => {
    await api.getRecipe('100');
    vi.setSystemTime(Date.now() + 40 * day);
    globalThis.fetch = vi.fn(async () => { throw new Error('network'); });
    expect((await api.getRecipe('100')).name).toBe('Meal 100');
  });
  it('TC-522 a recipe that was never cached cannot be opened offline (it fails cleanly)', async () => {
    setOnline(false);
    globalThis.fetch = vi.fn(async () => { throw new Error('offline'); });
    await expect(api.getRecipe('999')).rejects.toThrow();
    expect(api.cachedRecipe('999')).toBeNull();
  });
  it('TC-515 an unknown recipe id gives a clean "not found" error', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ meals: null }) }));
    await expect(api.getRecipe('0')).rejects.toMatchObject({ code: 'recipes/not-found' });
    await expect(api.getRecipe('pk-nothing')).rejects.toMatchObject({ code: 'recipes/not-found' });
  });
  it('TC-525 the built-in Pakistani dishes never use the network', async () => {
    const r = await api.getRecipe(PAKISTANI_RECIPES[0].id);
    expect(r.name).toBe(PAKISTANI_RECIPES[0].name);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(api.cachedRecipe(PAKISTANI_RECIPES[0].id).id).toBe(PAKISTANI_RECIPES[0].id);
  });
  it('TC-482 if the recipe service is down, suggestions still include the Pakistani dishes', async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error('down'); });
    const list = await api.candidates(['Chicken']);
    expect(list.length).toBe(PAKISTANI_RECIPES.length);
  });
  it('TC-524 when storage is full, the oldest recipes are removed instead of failing', async () => {
    for (let i = 1; i <= 6; i++) { await api.getRecipe(String(i)); vi.setSystemTime(Date.now() + 1000); }
    expect(Object.keys(mem).filter((k) => k.includes('meal:'))).toHaveLength(6);
    full = true;
    await expect(api.getRecipe('7')).resolves.toBeTruthy();   // does not throw
    full = false;
    const left = Object.keys(mem).filter((k) => k.includes('meal:'));
    expect(left.length).toBeLessThan(6);
    expect(left).not.toContain('fw-recipes:meal:1');           // the oldest went first
    expect(left).toContain('fw-recipes:meal:6');
  });
  it('TC-526 / TC-527 the count of offline recipes = built-in dishes + cached ones on this device', async () => {
    expect(api.offlineCount()).toBe(PAKISTANI_RECIPES.length);
    await api.getRecipe('1'); await api.getRecipe('2');
    expect(api.offlineCount()).toBe(PAKISTANI_RECIPES.length + 2);
  });
  it('TC-523 photos are pre-loaded while online, and skipped offline', async () => {
    await api.saveForOffline([{ id: '5', thumb: 'https://www.themealdb.com/images/media/meals/a.jpg' }]);
    const urls = fetchMock.mock.calls.map((c) => c[0]);
    expect(urls).toEqual(expect.arrayContaining(['https://www.themealdb.com/images/media/meals/a.jpg/preview', 'https://www.themealdb.com/images/media/meals/a.jpg']));
    fetchMock.mockClear(); setOnline(false);
    await api.saveForOffline([{ id: '6', thumb: 'https://www.themealdb.com/images/media/meals/b.jpg' }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('TC-518 (extra) suggestions combine TheMealDB results with the Pakistani dishes', async () => {
    const list = await api.candidates(['Chicken']);
    expect(list.length).toBe(2 + PAKISTANI_RECIPES.length);
  });
});

describe('FR7.6 Favourite recipes', () => {
  it('TC-528 saving a favourite writes the recipe under the person, with the recipe id as its key', () => {
    fav.setFavourite('u1', { id: 52772, name: 'Teriyaki', thumb: 'x.jpg', category: 'Chicken', area: 'Japanese' }, true);
    expect(h.sets[0]).toMatchObject({ path: 'users/u1/favourites/52772', data: { mealId: '52772', name: 'Teriyaki', thumb: 'x.jpg', savedAt: '__ts__' } });
  });
  it('TC-536 favouriting twice writes to the same place, so there can be no duplicate', () => {
    fav.setFavourite('u1', { id: 'a', name: 'A' }, true); fav.setFavourite('u1', { id: 'a', name: 'A' }, true);
    expect(new Set(h.sets.map((s) => s.path)).size).toBe(1);
  });
  it('TC-530 removing a favourite deletes it', () => { fav.setFavourite('u1', { id: 'a', name: 'A' }, false); expect(h.deletes).toEqual(['users/u1/favourites/a']); });
  it('TC-528 (extra) a long name is cut at 120 characters (database limit)', () => { fav.setFavourite('u1', { id: 'a', name: 'N'.repeat(200) }, true); expect(h.sets[0].data.name).toHaveLength(120); });
  it('TC-529 / TC-534 the Favourites list is newest first, and empty when there are none', () => {
    const t = (n) => ({ toMillis: () => n });
    h.snap = { docs: [{ id: 'old', data: () => ({ name: 'Old', savedAt: t(1) }) }, { id: 'new', data: () => ({ name: 'New', savedAt: t(9) }) }] };
    let got; fav.watchFavourites('u1', (l) => { got = l; });
    expect(got.map((x) => x.id)).toEqual(['new', 'old']);
    h.snap = { docs: [] };
    fav.watchFavourites('u1', (l) => { got = l; });
    expect(got).toEqual([]);
  });
  it('TC-532 favourites are stored per person, so they survive sign-out (not on the device only)', () => {
    fav.setFavourite('u1', { id: 'a', name: 'A' }, true);
    expect(h.sets[0].path.startsWith('users/u1/')).toBe(true);
  });
});
