// Epic 3 inventory logic (src/lib/items.js): what gets written when someone adds,
// edits, uses, wastes, removes or restores an item. Firestore is replaced by a
// recorder, so this runs with no emulator. Test names start with the Excel test case number.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ commits: [], existing: new Set(), snap: { docs: [] } }));

vi.mock('../../src/firebase', () => ({ db: {} }));
vi.mock('../../src/lib/sync', () => ({ queued: (p) => p }));
vi.mock('../../src/lib/reminders', () => ({ stockChanged: vi.fn() }));
vi.mock('firebase/firestore', () => {
  let n = 0;
  const colOf = (...s) => ({ path: s.join('/'), isCol: true });
  return {
    collection: (_db, ...segs) => colOf(...segs),
    doc: (a, ...segs) => {
      if (a && a.isCol) { const id = segs[0] || `auto${++n}`; return { id, path: `${a.path}/${id}` }; }
      const parts = segs; return { id: parts[parts.length - 1], path: parts.join('/') };
    },
    getDoc: async (ref) => ({ exists: () => h.existing.has(ref.path) }),
    increment: (v) => ({ __inc: v }),
    serverTimestamp: () => '__ts__',
    limit: () => ({}), orderBy: () => ({}), query: (...a) => a[0],
    onSnapshot: (_q, cb) => { cb(h.snap); return () => {}; },
    writeBatch: () => {
      const ops = [];
      return {
        set: (ref, data, opts) => ops.push({ op: 'set', path: ref.path, data, opts }),
        update: (ref, data) => ops.push({ op: 'update', path: ref.path, data }),
        delete: (ref) => ops.push({ op: 'delete', path: ref.path }),
        commit: async () => { h.commits.push(ops); }
      };
    }
  };
});

const items = await import('../../src/lib/items.js');
const { todayISO } = await import('../../src/lib/dates.js');
const { CATALOG } = await import('../../src/lib/catalog.js');

const kitchen = { id: 'K1', type: 'shared', locations: ['Fridge', 'Pantry', 'Cupboard'], memberIds: ['u1', 'u2'] };
const user = { uid: 'u1', displayName: 'Huzaifa' };
const profile = { name: 'Huzaifa Khan' };
const base = (o = {}) => ({ name: 'Milk', amount: 1, unit: 'l', mode: 'amount', location: 'Fridge', category: 'Dairy & eggs', ownerId: 'u1', shared: false, expiry: null, dateType: 'use-by', ...o });
const lastCommit = () => h.commits.at(-1);
const written = (path) => lastCommit().filter((o) => o.path.includes(path));
const itemWrite = () => lastCommit().find((o) => o.path.startsWith('kitchens/K1/items/') && o.op === 'set').data;
const activityWrite = () => lastCommit().find((o) => o.path.startsWith('kitchens/K1/activity/')).data;
const catalogEntry = (id) => ({ ...CATALOG.find((c) => c.id === id), catalogId: id });

beforeEach(() => { h.commits.length = 0; h.existing.clear(); h.snap = { docs: [] }; });

describe('FR3.7 Units are stored in g / ml / pieces', () => {
  it('TC-217 1 kg and 1000 g are both stored as 1000 g', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Rice', amount: 1, unit: 'kg' }));
    expect(itemWrite()).toMatchObject({ amount: 1000, unit: 'g' });
    await items.addItem(kitchen, user, profile, base({ name: 'Rice', amount: 1000, unit: 'g' }));
    expect(itemWrite()).toMatchObject({ amount: 1000, unit: 'g' });
  });

  it('TC-218 2 l is stored as 2000 ml', async () => {
    await items.addItem(kitchen, user, profile, base({ amount: 2, unit: 'l' }));
    expect(itemWrite()).toMatchObject({ amount: 2000, unit: 'ml' });
  });

  it('TC-226 0.333 kg is stored as 333 g, 0.5 l as 500 ml (TC-212)', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Rice', amount: 0.333, unit: 'kg' }));
    expect(itemWrite()).toMatchObject({ amount: 333, unit: 'g' });
    await items.addItem(kitchen, user, profile, base({ amount: 0.5, unit: 'l' }));
    expect(itemWrite()).toMatchObject({ amount: 500, unit: 'ml' });
  });

  it('TC-224 an unknown unit ("cups", "oz") is refused instead of guessed', async () => {
    await expect(items.addItem(kitchen, user, profile, base({ unit: 'cups' }))).rejects.toThrow(/Unknown unit/);
    await expect(items.addItem(kitchen, user, profile, base({ unit: 'oz' }))).rejects.toThrow(/Unknown unit/);
    expect(h.commits).toHaveLength(0);
  });

  it('TC-214 a negative amount is never saved (it becomes 0)', async () => {
    await items.addItem(kitchen, user, profile, base({ amount: -5, unit: 'g' }));
    expect(itemWrite().amount).toBe(0);
  });

  it('TC-215 a non-number amount is saved as 0', async () => {
    await items.addItem(kitchen, user, profile, base({ amount: 'abc', unit: 'g' }));
    expect(itemWrite().amount).toBe(0);
  });
});

describe('FR3.4 / FR3.20 Item fields are cleaned before saving', () => {
  it('TC-175 / TC-177 / TC-190 a name is trimmed, spaces tidied and cut at 60 characters', async () => {
    await items.addItem(kitchen, user, profile, base({ name: '  Homemade    chutney ' }));
    expect(itemWrite().name).toBe('Homemade chutney');
    await items.addItem(kitchen, user, profile, base({ name: 'N'.repeat(60) }));
    expect(itemWrite().name).toHaveLength(60);
    await items.addItem(kitchen, user, profile, base({ name: 'N'.repeat(70) }));
    expect(itemWrite().name).toHaveLength(60);
  });

  it('TC-188 / TC-191 a note of 200 characters is kept, longer is cut at 200', async () => {
    await items.addItem(kitchen, user, profile, base({ note: 'n'.repeat(200) }));
    expect(itemWrite().note).toHaveLength(200);
    await items.addItem(kitchen, user, profile, base({ note: 'n'.repeat(210) }));
    expect(itemWrite().note).toHaveLength(200);
  });

  it('TC-185 only the name is needed: missing note/brand/calories/expiry become empty values', async () => {
    await items.addItem(kitchen, user, profile, { name: 'Chai masala box', amount: 1, unit: 'pieces', location: 'Cupboard', ownerId: 'u1' });
    expect(itemWrite()).toMatchObject({ amount: 1, unit: 'pieces', expiry: null, note: '', brand: null, calories: null, shared: false, mode: 'amount' });
  });

  it('TC-187 / TC-242 owner "Shared" is saved as shared, "Yours" as not shared', async () => {
    await items.addItem(kitchen, user, profile, base({ shared: true }));
    expect(itemWrite().shared).toBe(true);
    await items.addItem(kitchen, user, profile, base({ shared: false }));
    expect(itemWrite().shared).toBe(false);
  });

  it('TC-182 the person who adds an item is recorded as the adder (name from the profile)', async () => {
    await items.addItem(kitchen, user, profile, base());
    expect(itemWrite()).toMatchObject({ addedBy: 'u1', addedByName: 'Huzaifa Khan', updatedBy: 'u1' });
  });

  it('TC-228 an item tracked by level has no amount and starts Full', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Salt', mode: 'level', unit: 'g', amount: null }));
    expect(itemWrite()).toMatchObject({ mode: 'level', amount: null, level: 'full' });
  });

  it('TC-229 a level of "half" is kept', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Salt', mode: 'level', unit: 'g', amount: null, level: 'half' }));
    expect(itemWrite().level).toBe('half');
  });

  it('TC-310 an item can be saved with no expiry date', async () => {
    await items.addItem(kitchen, user, profile, base({ expiry: '' }));
    expect(itemWrite().expiry).toBeNull();
  });

  it('TC-317 the date type is "use-by" or "best-before" and nothing else', async () => {
    await items.addItem(kitchen, user, profile, base({ dateType: 'use-by' }));
    expect(itemWrite().dateType).toBe('use-by');
    await items.addItem(kitchen, user, profile, base({ dateType: 'whatever' }));
    expect(itemWrite().dateType).toBe('best-before');
  });

  it('TC-186 category and storage spot are saved as chosen', async () => {
    await items.addItem(kitchen, user, profile, base({ category: 'Snacks & sweets', location: 'Cupboard' }));
    expect(itemWrite()).toMatchObject({ category: 'Snacks & sweets', location: 'Cupboard' });
  });

  it('TC-221 a noun ("loaf") is kept only for pieces', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Bread', amount: 1, unit: 'pieces', noun: 'loaf' }));
    expect(itemWrite().noun).toBe('loaf');
    await items.addItem(kitchen, user, profile, base({ name: 'Bread', amount: 200, unit: 'g', noun: 'loaf' }));
    expect(itemWrite().noun).toBeNull();
  });
});

describe('FR3.21 Brand (CR-01)', () => {
  it('TC-538 / TC-544 a brand is saved with the item', async () => {
    await items.addItem(kitchen, user, profile, base({ brand: "Olper's" }));
    expect(itemWrite().brand).toBe("Olper's");
  });

  it('TC-541 / TC-542 an empty brand is saved as nothing (no badge) and does not block saving', async () => {
    await items.addItem(kitchen, user, profile, base({ brand: '' }));
    expect(itemWrite().brand).toBeNull();
    await items.addItem(kitchen, user, profile, base({ brand: undefined }));
    expect(itemWrite().brand).toBeNull();
  });

  it('TC-543 / TC-547 a brand of 60 characters is kept; 70 is cut to 60', async () => {
    await items.addItem(kitchen, user, profile, base({ brand: 'B'.repeat(60) }));
    expect(itemWrite().brand).toHaveLength(60);
    await items.addItem(kitchen, user, profile, base({ brand: 'B'.repeat(70) }));
    expect(itemWrite().brand).toHaveLength(60);
  });

  it('TC-548 extra spaces in a brand are tidied to single spaces', async () => {
    await items.addItem(kitchen, user, profile, base({ brand: "  Olper's    Milk " }));
    expect(itemWrite().brand).toBe("Olper's Milk");
  });
});

describe('FR3.22 Calories (CR-01)', () => {
  const cal = items.cleanCalories;
  it('TC-551 / TC-552 a whole number of kcal is kept', () => { expect(cal(120)).toBe(120); expect(cal('150')).toBe(150); });
  it('TC-553 / TC-554 empty means "no calories"', () => { expect(cal('')).toBeNull(); expect(cal(null)).toBeNull(); expect(cal(undefined)).toBeNull(); expect(cal('   ')).toBeNull(); });
  it('TC-555 the lowest allowed value is 0', () => { expect(cal(0)).toBe(0); expect(cal('0')).toBe(0); });
  it('TC-556 the highest allowed value is 10000', () => expect(cal(10000)).toBe(10000));
  it('TC-561 above 10000 is not kept', () => { expect(cal(10001)).toBeNull(); expect(cal(123456)).toBeNull(); });
  it('TC-562 a negative value is not kept', () => { expect(cal(-5)).toBeNull(); expect(cal('-1')).toBeNull(); });
  it('TC-559 letters are not a number', () => { expect(cal('abc')).toBeNull(); expect(cal('12a')).toBeNull(); });

  it('TC-557 calories on a custom item are saved; TC-551 on a normal one too', async () => {
    await items.addItem(kitchen, user, profile, base({ calories: 95 }), { custom: true });
    expect(itemWrite().calories).toBe(95);
  });
});

describe('FR3.1 / FR3.2 What the app remembers for "You often add"', () => {
  it('TC-164 each add counts towards "You often add" and remembers the usual amount and shelf life', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Eggs', amount: 12, unit: 'pieces', expiry: todayISO(21) }));
    const mine = lastCommit().find((o) => o.path.startsWith('users/u1/myItems/'));
    expect(mine.path).toBe('users/u1/myItems/eggs');
    expect(mine.data).toMatchObject({ name: 'Eggs', amount: 12, unit: 'pieces', shelfDays: 21, count: { __inc: 1 }, custom: false });
    expect(mine.opts).toEqual({ merge: true });
  });

  it('TC-173 a custom item is remembered as custom for that person only (their own myItems)', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Homemade chutney' }), { custom: true });
    const mine = lastCommit().find((o) => o.path.startsWith('users/u1/myItems/'));
    expect(mine.data.custom).toBe(true);
    expect(mine.path).toBe('users/u1/myItems/homemade-chutney');
  });

  it('TC-156 Undo removes the item, its "added" activity entry, and takes back the count', async () => {
    const added = await items.addItem(kitchen, user, profile, base());
    await items.undoAdd(kitchen, user, added, { name: 'Milk' });
    const ops = lastCommit();
    expect(ops.filter((o) => o.op === 'delete').map((o) => o.path)).toEqual([`kitchens/K1/items/${added.id}`, `kitchens/K1/activity/${added.activityId}`]);
    expect(ops.find((o) => o.path.startsWith('users/u1/myItems/')).data.count).toEqual({ __inc: -1 });
  });
});

describe('FR2.6 Activity entries written when items change', () => {
  it('TC-145 adding writes "added" with name, amount and spot', async () => {
    await items.addItem(kitchen, user, profile, base({ name: 'Pancake', amount: 2, unit: 'pieces', location: 'Fridge' }));
    expect(activityWrite()).toMatchObject({ type: 'item-added', actorId: 'u1', actorName: 'Huzaifa Khan', itemName: 'Pancake', quantity: '2 pieces', location: 'Fridge', at: '__ts__' });
  });

  it('TC-146 editing writes an "edited" entry', async () => {
    await items.updateItem(kitchen, user, profile, 'item1', base({ amount: 2, unit: 'l' }));
    expect(activityWrite()).toMatchObject({ type: 'item-edited', quantity: '2 L' });
    expect(written('items/item1')[0]).toMatchObject({ op: 'update' });
  });

  it('TC-299 / TC-305 quick-add writes one item and one "added" entry for each', async () => {
    await items.addMany(kitchen, user, profile, [base({ name: 'Milk' }), base({ name: 'Eggs', amount: 12, unit: 'pieces' }), base({ name: 'Bread', amount: 1, unit: 'pieces' })]);
    const ops = lastCommit();
    expect(ops.filter((o) => o.path.startsWith('kitchens/K1/items/'))).toHaveLength(3);
    expect(ops.filter((o) => o.path.startsWith('kitchens/K1/activity/') && o.data.type === 'item-added')).toHaveLength(3);
    expect(h.commits).toHaveLength(1);   // one batched write
  });

  it('TC-301 ten items are saved in one action', async () => {
    await items.addMany(kitchen, user, profile, Array.from({ length: 10 }, (_, i) => base({ name: `Item ${i}` })));
    expect(lastCommit().filter((o) => o.path.startsWith('kitchens/K1/items/'))).toHaveLength(10);
  });

  it('TC-307 adding the same item twice makes two separate batches, not one merged record', async () => {
    await items.addMany(kitchen, user, profile, [base({ name: 'Milk' }), base({ name: 'Milk' })]);
    const paths = lastCommit().filter((o) => o.path.startsWith('kitchens/K1/items/')).map((o) => o.path);
    expect(new Set(paths).size).toBe(2);
  });
});

describe('FR3.2 / FR4.2 Defaults for a catalogue item', () => {
  it('TC-159 / TC-182 Milk: 1 L in the Fridge, Dairy & eggs, use-by, owned by the adder', () => {
    const d = items.defaultsFor(catalogEntry('milk'), kitchen, user);
    expect(d).toMatchObject({ name: 'Milk', amount: 1000, unit: 'ml', location: 'Fridge', category: 'Dairy & eggs', dateType: 'use-by', ownerId: 'u1', shared: false, catalogId: 'milk', mode: 'amount' });
  });

  it('TC-311 Milk suggests today + 7 days (use-by)', () => {
    const d = items.defaultsFor(catalogEntry('milk'), kitchen, user);
    expect(d.expiry).toBe(todayISO(7));
  });

  it('TC-183 / TC-312 Eggs suggest today + 21 days (best-before)', () => {
    const d = items.defaultsFor(catalogEntry('eggs'), kitchen, user);
    expect(d.expiry).toBe(todayISO(21));
    expect(d.dateType).toBe('best-before');
  });

  it('TC-313 Chicken suggests today + 2 days (use-by)', () => {
    const d = items.defaultsFor(catalogEntry('chicken'), kitchen, user);
    expect(d.expiry).toBe(todayISO(2));
    expect(d.dateType).toBe('use-by');
  });

  it('TC-184 / TC-316 Atta has no suggested date', () => {
    expect(items.defaultsFor(catalogEntry('atta'), kitchen, user).expiry).toBeNull();
  });

  it('TC-228 Salt is tracked by level by default and starts Full', () => {
    const d = items.defaultsFor(catalogEntry('salt'), kitchen, user);
    expect(d).toMatchObject({ mode: 'level', level: 'full', amount: null });
  });

  it('TC-300 each quick-add item keeps its own catalogue spot, unit and shelf life', () => {
    const a = items.defaultsFor(catalogEntry('milk'), kitchen, user);
    const b = items.defaultsFor(catalogEntry('rice'), kitchen, user);
    expect([a.location, a.unit, a.expiry]).toEqual(['Fridge', 'ml', todayISO(7)]);
    expect([b.location, b.unit, b.expiry]).toEqual(['Pantry', 'g', null]);
  });

  it('TC-185 a custom entry (not in the catalogue) gets amount 1 and no date', () => {
    const d = items.defaultsFor({ name: 'Chai masala box', category: 'Other', location: 'Cupboard' }, kitchen, user);
    expect(d).toMatchObject({ amount: 1, unit: 'pieces', expiry: null, catalogId: null });
  });

  it('TC-538 a remembered brand and calories come back as defaults', () => {
    const d = items.defaultsFor({ name: 'Milk', brand: "Olper's", calories: 120, unit: 'ml', amount: 1000 }, kitchen, user);
    expect(d).toMatchObject({ brand: "Olper's", calories: 120 });
  });

  it('TC-282 a spot the kitchen does not have falls back (Freezer -> Fridge)', () => {
    expect(items.pickSpot('Freezer', ['Fridge', 'Pantry'])).toBe('Fridge');
    expect(items.pickSpot('Freezer', ['Fridge', 'Freezer'])).toBe('Freezer');
    expect(items.pickSpot('fridge', ['Fridge'])).toBe('Fridge');
    expect(items.pickSpot('Garage', ['Pantry', 'Fridge'])).toBe('Pantry');
    expect(items.pickSpot('Fridge', [])).toBe('Fridge');
  });

  it('TC-311 (data check) every catalogue item has a sensible unit, category and shelf life', () => {
    for (const c of CATALOG) {
      expect(['g', 'ml', 'pieces'], c.id).toContain(c.unit);
      expect(c.amount, c.id).toBeGreaterThan(0);
      expect(c.shelfDays === null || c.shelfDays > 0, c.id).toBe(true);
      expect(['best-before', 'use-by'], c.id).toContain(c.dateType);
    }
  });
});

describe('FR3.5 / FR3.13 Batches and combined totals', () => {
  const b = (o) => ({ id: Math.random().toString(36).slice(2), name: 'Milk', nameKey: 'milk', location: 'Fridge', ownerId: 'u1', shared: false, mode: 'amount', unit: 'ml', amount: 1000, expiry: null, ...o });

  it('TC-195 / TC-196 / TC-197 two purchases make one group of two batches, total 2 L, earliest expiry first', () => {
    const [g, ...rest] = items.groupItems([b({ id: 'late', expiry: todayISO(6) }), b({ id: 'soon', expiry: todayISO(3) })]);
    expect(rest).toHaveLength(0);
    expect(g.batches.map((x) => x.id)).toEqual(['soon', 'late']);
    expect(g.total).toBe(2000);
    expect(g.expiry).toBe(todayISO(3));
  });

  it('TC-198 editing one batch changes the total but not the other batch', () => {
    const [g] = items.groupItems([b({ id: '1', amount: 500 }), b({ id: '2', amount: 1000 })]);
    expect(g.total).toBe(1500);
  });

  it('TC-200 the same item in different storage spots is kept apart', () => {
    expect(items.groupItems([b({ location: 'Fridge' }), b({ location: 'Cupboard' })])).toHaveLength(2);
  });

  it('TC-201 "Yours" and "Shared" are not combined', () => {
    expect(items.groupItems([b({ shared: false }), b({ shared: true })])).toHaveLength(2);
  });

  it('TC-201 (extra) two different people\'s items are not combined', () => {
    expect(items.groupItems([b({ ownerId: 'u1' }), b({ ownerId: 'u2' })])).toHaveLength(2);
  });

  it('TC-202 / TC-225 grams, ml and pieces are never added together', () => {
    const groups = items.groupItems([
      b({ name: 'Bread', nameKey: 'bread', unit: 'g', amount: 200 }),
      b({ name: 'Bread', nameKey: 'bread', unit: 'pieces', amount: 1 }),
      b({ name: 'Rice', nameKey: 'rice', unit: 'g', amount: 500 }),
      b({ name: 'Rice', nameKey: 'rice', unit: 'ml', amount: 500 })
    ]);
    expect(groups).toHaveLength(4);
    expect(groups.map((g) => g.total).sort((x, y) => x - y)).toEqual([1, 200, 500, 500]);
  });

  it('TC-205 a dated batch comes before an undated one; the group shows the dated expiry', () => {
    const [g] = items.groupItems([b({ id: 'undated', expiry: null }), b({ id: 'dated', expiry: todayISO(4) })]);
    expect(g.batches.map((x) => x.id)).toEqual(['dated', 'undated']);
    expect(g.expiry).toBe(todayISO(4));
  });

  it('TC-272 different items are separate groups (one row each)', () => {
    expect(items.groupItems([b({ nameKey: 'milk' }), b({ nameKey: 'eggs', name: 'Eggs' }), b({ nameKey: 'rice', name: 'Rice' })])).toHaveLength(3);
  });

  it('TC-229 a level-tracked item is a group in "level" mode with the level of its first batch', () => {
    const [g] = items.groupItems([b({ name: 'Salt', nameKey: 'salt', mode: 'level', level: 'half', amount: null, unit: 'g' })]);
    expect(g).toMatchObject({ mode: 'level', level: 'half' });
  });
});

describe('FR3.11 Using, wasting and removing', () => {
  const milk = (o) => ({ id: 'm1', name: 'Milk', nameKey: 'milk', location: 'Fridge', category: 'Dairy & eggs', mode: 'amount', unit: 'ml', amount: 1000, noun: null, expiry: todayISO(3), dateType: 'use-by', ownerId: 'u1', shared: false, note: '', brand: "Olper's", calories: 120, addedBy: 'u1', addedByName: 'Huzaifa', ...o });
  const two = () => [milk({ id: 'late', expiry: todayISO(6) }), milk({ id: 'soon', expiry: todayISO(3) })];

  it('TC-250 / TC-251 / TC-199 using 500 ml takes it from the batch that expires first and leaves the other', async () => {
    const entries = await items.takeOut(kitchen, user, profile, two(), 'used', 500);
    const ops = lastCommit();
    expect(ops.find((o) => o.path === 'kitchens/K1/items/soon')).toMatchObject({ op: 'update', data: { amount: { __inc: -500 } } });
    expect(ops.find((o) => o.path === 'kitchens/K1/items/late')).toBeUndefined();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ how: 'used', amount: 500, itemId: 'soon' });
  });

  it('TC-250 the activity entry says used, with the amount', async () => {
    await items.takeOut(kitchen, user, profile, two(), 'used', 500);
    expect(activityWrite()).toMatchObject({ type: 'item-consumed', quantity: '500 ml', itemName: 'Milk' });
  });

  it('TC-250 (extra) using more than one batch has takes from the next batch too, and deletes the emptied one', async () => {
    await items.takeOut(kitchen, user, profile, two(), 'used', 1500);
    const ops = lastCommit();
    expect(ops.find((o) => o.path === 'kitchens/K1/items/soon').op).toBe('delete');
    expect(ops.find((o) => o.path === 'kitchens/K1/items/late')).toMatchObject({ op: 'update', data: { amount: { __inc: -500 } } });
  });

  it('TC-252 using all of an item removes it from the kitchen', async () => {
    const eggs = [milk({ id: 'e1', name: 'Eggs', nameKey: 'eggs', unit: 'pieces', amount: 12 })];
    await items.takeOut(kitchen, user, profile, eggs, 'used', null);
    expect(lastCommit().find((o) => o.path === 'kitchens/K1/items/e1').op).toBe('delete');
  });

  it('TC-253 "wasted" leaves the kitchen, writes a waste-log entry (how = wasted) and a "wasted" activity', async () => {
    const eggs = [milk({ id: 'e1', name: 'Eggs', nameKey: 'eggs', unit: 'pieces', amount: 12 })];
    await items.takeOut(kitchen, user, profile, eggs, 'wasted', null);
    const ops = lastCommit();
    expect(ops.find((o) => o.path === 'kitchens/K1/items/e1').op).toBe('delete');
    expect(ops.find((o) => o.path.startsWith('kitchens/K1/removed/')).data).toMatchObject({ how: 'wasted', amount: 12 });
    expect(activityWrite().type).toBe('item-wasted');
  });

  it('TC-254 / TC-255 "remove" writes a Recently removed entry that keeps the full item to put back', async () => {
    await items.takeOut(kitchen, user, profile, [milk()], 'removed', null);
    const entry = lastCommit().find((o) => o.path.startsWith('kitchens/K1/removed/')).data;
    expect(entry).toMatchObject({ how: 'removed', name: 'Milk', byId: 'u1', at: '__ts__' });
    expect(entry.item).toMatchObject({ name: 'Milk', brand: "Olper's", calories: 120, location: 'Fridge', ownerId: 'u1' });
    expect(activityWrite().type).toBe('item-removed');
  });

  it('TC-256 asking to use more than is there only takes what is there, never a negative', async () => {
    await items.takeOut(kitchen, user, profile, two(), 'used', 5000);
    const ops = lastCommit();
    const removed = ops.filter((o) => o.path.startsWith('kitchens/K1/removed/'));
    expect(removed.reduce((s, o) => s + o.data.amount, 0)).toBe(2000);
    expect(ops.filter((o) => o.path.startsWith('kitchens/K1/items/')).every((o) => o.op === 'delete')).toBe(true);
  });

  it('TC-202 an amount in grams is never taken from a batch counted in pieces', async () => {
    const mix = [milk({ id: 'g1', unit: 'g', amount: 300, expiry: todayISO(3) }), milk({ id: 'p1', unit: 'pieces', amount: 4, expiry: todayISO(1) })];
    await items.takeOut(kitchen, user, profile, mix, 'used', 100);
    const ops = lastCommit();
    expect(ops.find((o) => o.path === 'kitchens/K1/items/p1')).toBeUndefined();
  });

  it('TC-234 using part of a level item steps the level down and says "some (now half)"', async () => {
    const salt = [milk({ id: 's1', name: 'Salt', nameKey: 'salt', mode: 'level', level: 'full', amount: null, unit: 'g' })];
    const entries = await items.takeLevel(kitchen, user, profile, salt, 'used', 'half');
    expect(lastCommit().find((o) => o.path === 'kitchens/K1/items/s1')).toMatchObject({ op: 'update', data: { level: 'half' } });
    expect(activityWrite().quantity).toBe('some (now half)');
    expect(entries[0]).toMatchObject({ toLevel: 'half', how: 'used', amount: null });
  });

  it('TC-234 (extra) using a level on an item that is not tracked by level is refused', async () => {
    await expect(items.takeLevel(kitchen, user, profile, [milk()], 'used', 'half')).rejects.toMatchObject({ code: 'items/not-level' });
  });

  it('TC-243 deleting an item added by mistake writes "added by mistake" and still keeps it in Recently removed', async () => {
    const entries = await items.deleteItem(kitchen, user, profile, milk());
    const ops = lastCommit();
    expect(ops.find((o) => o.path === 'kitchens/K1/items/m1').op).toBe('delete');
    expect(ops.find((o) => o.path.startsWith('kitchens/K1/removed/')).data.mistake).toBe(true);
    expect(activityWrite()).toMatchObject({ type: 'item-removed', quantity: 'added by mistake' });
    expect(entries[0].mistake).toBe(true);
  });

  it('TC-213 the stepper can never save below zero', async () => {
    await items.setAmount(kitchen, user, profile, milk({ amount: 250, unit: 'g' }), -250);
    expect(lastCommit().find((o) => o.op === 'update').data.amount).toBe(0);
  });

  it('TC-206 / TC-207 setting an amount writes the new amount and an "edited" entry', async () => {
    await items.setAmount(kitchen, user, profile, milk({ unit: 'g', amount: 500 }), 750);
    expect(lastCommit().find((o) => o.path === 'kitchens/K1/items/m1').data.amount).toBe(750);
    expect(activityWrite()).toMatchObject({ type: 'item-edited', quantity: '750 g' });
  });

  it('TC-229 setting a level writes the level', async () => {
    await items.setLevel(kitchen, user, profile, milk({ mode: 'level', level: 'full', amount: null }), 'half');
    expect(lastCommit().find((o) => o.path === 'kitchens/K1/items/m1').data.level).toBe('half');
  });
});

describe('FR4.3 - FR4.6 Expired items go to the waste log by themselves', () => {
  it('TC-328 an item that passed its date writes one waste-log entry and one activity entry with fixed ids', async () => {
    const b = { id: 'x1', name: 'Milk', nameKey: 'milk', location: 'Fridge', mode: 'amount', unit: 'ml', amount: 1000, expiry: '2026-12-04', ownerId: 'u1', shared: false, addedBy: 'u1' };
    await items.wasteExpired(kitchen, user, profile, b);
    const ops = lastCommit();
    expect(ops.find((o) => o.path === 'kitchens/K1/items/x1').op).toBe('delete');
    const rem = ops.find((o) => o.path === 'kitchens/K1/removed/expired-x1-2026-12-04');
    expect(rem.data).toMatchObject({ how: 'wasted', auto: true, amount: 1000 });
    const act = ops.find((o) => o.path === 'kitchens/K1/activity/expired-x1-2026-12-04');
    expect(act.data).toMatchObject({ type: 'item-wasted', quantity: '1 L, past its date' });
  });

  it('TC-328 (extra) running it twice writes the same ids, so a second phone cannot log it twice', async () => {
    const b = { id: 'x1', name: 'Milk', nameKey: 'milk', mode: 'amount', unit: 'ml', amount: 1000, expiry: '2026-12-04' };
    await items.wasteExpired(kitchen, user, profile, b);
    const first = lastCommit().map((o) => o.path).sort();
    await items.wasteExpired(kitchen, user, profile, b);
    expect(lastCommit().map((o) => o.path).sort()).toEqual(first);
  });
});

describe('FR3.12 Recently removed and restore', () => {
  const entry = (o = {}) => ({
    id: 'r1', itemId: 'm1', name: 'Milk', nameKey: 'milk', mode: 'amount', amount: 500, unit: 'ml', level: null, how: 'used',
    item: { name: 'Milk', nameKey: 'milk', location: 'Fridge', mode: 'amount', unit: 'ml', brand: "Olper's", calories: 120, ownerId: 'u1', shared: false, expiry: todayISO(3) }, ...o
  });

  it('TC-262 / TC-263 putting an item back re-creates it with its old amount, brand and calories', async () => {
    await items.restore(kitchen, user, profile, entry({ how: 'removed', amount: 1000 }));
    const w = lastCommit().find((o) => o.path === 'kitchens/K1/items/m1');
    expect(w.op).toBe('set');
    expect(w.data).toMatchObject({ amount: 1000, brand: "Olper's", calories: 120, name: 'Milk', expiry: todayISO(3) });
  });

  it('TC-264 putting back writes a "put back" (restored) activity entry', async () => {
    await items.restore(kitchen, user, profile, entry());
    expect(activityWrite()).toMatchObject({ type: 'item-restored', itemName: 'Milk', quantity: '500 ml' });
  });

  it('TC-265 a consumed amount is added back onto the item if it is still there', async () => {
    h.existing.add('kitchens/K1/items/m1');
    await items.restore(kitchen, user, profile, entry());
    expect(lastCommit().find((o) => o.path === 'kitchens/K1/items/m1')).toMatchObject({ op: 'update', data: { amount: { __inc: 500 } } });
  });

  it('TC-266 a level item comes back at its level, with no amount', async () => {
    await items.restore(kitchen, user, profile, entry({ mode: 'level', amount: null, level: 'half', item: { name: 'Salt', nameKey: 'salt', mode: 'level', level: 'half', unit: 'g', ownerId: 'u1', shared: false } }));
    const w = lastCommit().find((o) => o.path === 'kitchens/K1/items/m1').data;
    expect(w).toMatchObject({ mode: 'level', level: 'half', amount: null });
  });

  it('TC-269 the Recently removed entry is deleted when put back, so it cannot be restored twice', async () => {
    await items.restore(kitchen, user, profile, entry());
    expect(lastCommit().find((o) => o.path === 'kitchens/K1/removed/r1').op).toBe('delete');
  });

  it('TC-262 (extra) if the owner left the kitchen meanwhile, it comes back as the person\'s own', async () => {
    await items.restore(kitchen, user, profile, entry({ item: { ...entry().item, ownerId: 'gone', shared: true } }));
    expect(lastCommit().find((o) => o.path === 'kitchens/K1/items/m1').data).toMatchObject({ ownerId: 'u1', shared: false });
  });

  it('TC-267 entries older than 30 days are hidden', () => {
    const ms = (days) => ({ toMillis: () => Date.now() - days * 864e5 });
    h.snap = { docs: [
      { id: 'new', data: () => ({ name: 'A', at: ms(2) }) },
      { id: 'edge', data: () => ({ name: 'B', at: ms(29) }) },
      { id: 'old', data: () => ({ name: 'C', at: ms(31) }) },
      { id: 'pending', data: () => ({ name: 'D', at: null }) }
    ] };
    let got;
    items.watchRemoved('K1', (list) => { got = list; });
    expect(got.map((e) => e.id)).toEqual(['new', 'edge', 'pending']);
    expect(items.REMOVED_DAYS).toBe(30);
  });

  it('TC-164 "You often add" lists the most-added first, then the most recent', () => {
    const t = (n) => ({ toMillis: () => n });
    h.snap = { docs: [
      { id: 'a', data: () => ({ name: 'Rice', count: 1, lastAddedAt: t(900) }) },
      { id: 'b', data: () => ({ name: 'Eggs', count: 5, lastAddedAt: t(100) }) },
      { id: 'c', data: () => ({ name: 'Milk', count: 5, lastAddedAt: t(500) }) }
    ] };
    let got;
    items.watchMyItems('u1', (l) => { got = l; });
    expect(got.map((x) => x.name)).toEqual(['Milk', 'Eggs', 'Rice']);
  });
});
