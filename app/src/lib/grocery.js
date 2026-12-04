// Epic 6: grocery list rules (F41–F47, SRS FR3.18, FR3.19, FR6.1), pure
// logic with no Firebase, shared by the list screen, Home and the server.
//
// Data (see groceryStore.js):
//   kitchens/{kid}/grocery/{id}   the kitchen's shared list (F41)
//   users/{uid}/grocery/{id}      a private personal list (F41)
//     name, nameKey, catalogId, amount (base units) | null, unit | null,
//     note, priority, checked, checkedBy, checkedAt, auto ('staple' | 'suggestion' | null),
//     reason, addedBy, addedByName, addedAt, updatedAt
//   kitchens/{kid}/stock/{key}    per-item stock settings for the kitchen
//     name, nameKey, staple (F44), lowAt (base units, F43) | null, unit,
//     lowLevel ('low' | 'half', for items tracked by level) | null,
//     listedFor ('low' | 'finished' | null: staple already put on the list), setBy, setByName, updatedAt
import { daysBetween } from './notifications.js';
import { PRICES } from './prices.js';
import { formatTotals } from './units.js';

export const stockId = (nk) => String(nk || 'item').replace(/\s+/g, '-').slice(0, 100) || 'item';
export const SUGGEST_FINISHED_DAYS = 14;

const fresh = (items, today) => items.filter((b) => !b.expiry || daysBetween(today, b.expiry) >= 0);
export const byNameKey = (items) => {
  const m = new Map();
  for (const it of items) { if (!m.has(it.nameKey)) m.set(it.nameKey, []); m.get(it.nameKey).push(it); }
  return m;
};

// F43 / FR3.18: "running low" when at or below the item's threshold, or by
// the global default (below one unit, or below 20% of a usual pack, Q18).
// Returns 'finished' | 'low' | null. batches = the item's non-expired batches.
export function lowState(batches, nk, catalog, setting) {
  if (!batches.length) return 'finished';
  const amountOnes = batches.filter((b) => b.mode !== 'level');
  if (!amountOnes.length) {
    // Tracked by level: low when every batch is at or below the item's
    // running-low level ('low' by default, or 'half').
    const at = setting && setting.lowLevel === 'half' ? ['low', 'half'] : ['low'];
    return batches.every((b) => at.includes(b.level)) ? 'low' : null;
  }
  // Only add up batches in one unit (grams and pieces don't mix): the
  // threshold's unit, else the catalogue's, else the first batch's.
  const c = (catalog || []).find((x) => x.name.toLowerCase() === nk || x.nameKey === nk);
  const wanted = [setting && setting.unit, c && c.unit, amountOnes[0].unit].find((u) => u && amountOnes.some((b) => b.unit === u));
  const unit = wanted || amountOnes[0].unit;
  const total = amountOnes.filter((b) => b.unit === unit).reduce((s, b) => s + (Number(b.amount) || 0), 0);
  if (total <= 0) return 'finished';
  if (setting && Number.isFinite(setting.lowAt) && setting.lowAt !== null && (!setting.unit || setting.unit === unit)) {
    return total <= setting.lowAt ? 'low' : null;
  }
  if (unit === 'pieces' && total < 1) return 'low';
  if (c && c.unit === unit && c.amount && total < c.amount * 0.2) return 'low';
  return null;
}

// What's on hand, for the in-stock warning (F42).
export function onHand(nk, items, today) {
  const list = fresh(items.filter((b) => b.nameKey === nk), today)
    .sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  if (!list.length) return null;
  const amountOnes = list.filter((b) => b.mode !== 'level');
  const unit = (amountOnes[0] || list[0]).unit;
  return {
    name: list[0].name,
    total: amountOnes.filter((b) => b.unit === unit).reduce((s, b) => s + (Number(b.amount) || 0), 0),
    unit,
    amountText: formatTotals(amountOnes), // every unit, e.g. "1.5 kg + 3 pieces"
    noun: (amountOnes[0] || list[0]).noun || null,
    mode: amountOnes.length ? 'amount' : 'level',
    level: amountOnes.length ? null : list[0].level,
    expiry: list[0].expiry || null,
    dateType: list[0].dateType
  };
}

const openKeys = (list) => new Set((list || []).filter((e) => !e.checked).map((e) => e.nameKey));

// F44: staples that are low or finished and not on the list yet. A staple
// is put on once per run-down: after someone deletes it from the list it
// stays off until the item is restocked (listedFor resets).
export const stapleEntryId = (nk) => 'staple-' + stockId(nk);

export function staplePlan({ items, stock, list, catalog, today }) {
  const groups = byNameKey(fresh(items, today));
  const onList = openKeys(list);
  const byId = new Map((list || []).map((e) => [e.id, e]));
  const add = [];
  const reset = [];
  for (const s of stock) {
    if (!s.staple) continue;
    const state = lowState(groups.get(s.nameKey) || [], s.nameKey, catalog, s);
    if (!state) { if (s.listedFor) reset.push(s); continue; }
    if (onList.has(s.nameKey) || s.listedFor) continue;
    // A ticked entry from the last run-down may still sit in the basket
    // under the same id: reuse it (rewriting it as a new entry is refused
    // when someone else had added it).
    add.push({ stock: s, state, existing: byId.get(stapleEntryId(s.nameKey)) || null });
  }
  return { add, reset };
}

// F45: suggestions with the reason shown: running low, finished, expired.
export function suggestions({ items, stock, removed, list, catalog, today }) {
  const groups = byNameKey(fresh(items, today));
  const all = byNameKey(items);
  const settings = new Map(stock.map((s) => [s.nameKey, s]));
  const onList = openKeys(list);
  const out = new Map();
  const put = (nk, s) => { if (!onList.has(nk) && !out.has(nk)) out.set(nk, { nameKey: nk, ...s }); };

  for (const [nk, batches] of groups) {
    if (lowState(batches, nk, catalog, settings.get(nk)) === 'low') {
      put(nk, { name: batches[0].name, kind: 'low', reason: settings.get(nk)?.lowAt != null ? 'At or below your low-stock level' : 'Running low', catalogId: batches[0].catalogId || null });
    }
  }
  for (const [nk, batches] of all) {
    if (groups.has(nk)) continue;
    const latest = batches.map((b) => b.expiry).filter(Boolean).sort().pop();
    put(nk, { name: batches[0].name, kind: 'expired', reason: 'Expired', catalogId: batches[0].catalogId || null, expiry: latest });
  }
  for (const s of stock) {
    if (s.staple && !groups.has(s.nameKey) && !all.has(s.nameKey)) put(s.nameKey, { name: s.name, kind: 'finished', reason: 'Finished (always keep in stock)' });
  }
  const recent = (removed || []).filter((r) => r.at && r.at.toMillis && Date.now() - r.at.toMillis() < SUGGEST_FINISHED_DAYS * 864e5);
  for (const r of recent) {
    if (all.has(r.nameKey)) continue;
    const catalogId = (r.item && r.item.catalogId) || null;
    // Expired batches go to the waste log by themselves (Epic 4), so they
    // are no longer in `items`: suggest them from the log instead.
    if (r.how === 'wasted' && r.auto) put(r.nameKey, { name: r.name, kind: 'expired', reason: 'Expired', catalogId, expiry: (r.item && r.item.expiry) || null });
    else if (r.how === 'used') put(r.nameKey, { name: r.name, kind: 'finished', reason: 'Finished recently', catalogId });
  }
  const rank = { low: 0, finished: 1, expired: 2 };
  return [...out.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name));
}

// F47: rough PKR range. Unknown items are counted, not guessed.
export function estimate(list, catalog) {
  let min = 0; let max = 0; let priced = 0; let unpriced = 0;
  for (const e of list || []) {
    const c = (catalog || []).find((x) => (e.catalogId && x.id === e.catalogId) || x.name.toLowerCase() === e.nameKey);
    const p = c && PRICES[c.id];
    if (!p) { unpriced += 1; continue; }
    const packs = e.amount && e.unit === c.unit && c.amount ? Math.max(e.amount / c.amount, 0.25) : 1;
    min += p[0] * packs; max += p[1] * packs; priced += 1;
  }
  const r = (n) => Math.round(n / 10) * 10;
  return { min: r(min), max: r(max), priced, unpriced };
}

export const formatPKR = (n) => 'Rs ' + Math.round(n).toLocaleString('en-PK');

// Sort: not checked first; priority first; then newest.
export function sortList(list) {
  const t = (e) => (e.addedAt && e.addedAt.toMillis ? e.addedAt.toMillis() : Date.now());
  return [...list].sort((a, b) => (a.checked - b.checked) || (b.priority - a.priority) || t(b) - t(a));
}
