// Epic 4: expiry tracking (F30–F33, SRS FR4.1–FR4.4).
//
// Every batch is in one of four states, worked out on this device from the
// local date (so it also works offline, F50):
//   'expired' – past its date. Left out of the normal stock view. A batch
//               that goes past its date while sitting in the kitchen moves
//               to the waste log by itself (see autoWasteDue), so nobody has
//               to mark it wasted. One that was added, put back or edited
//               after its date stays in the Expired section instead.
//   'soon'    – inside its reminder window (FR4.4).
//   'fresh'   – dated, but not yet inside the window.
//   'none'    – no date. Tracked normally, never reminded about (FR4.1).
//
// The reminder window ("lead time") is set per category (SRS FR5.1):
// 1 day for highly perishable food, 7 days for long-life food, 3 days for
// everything else. People will be able to change these per category with the
// notification settings (Epic 5); pass their choices as `overrides`
// ({ [category]: days }).
import { daysLeft, byExpiry, toISO } from './dates.js';

export const DEFAULT_LEAD_DAYS = 3;

export const LEAD_DAYS = {
  'Dairy & eggs': 1,
  'Meat & fish': 1,
  Leftovers: 1,
  'Grains & rice': 7,
  'Lentils & beans': 7,
  'Flour & baking': 7,
  Spices: 7,
  'Oils & ghee': 7,
  'Sauces & condiments': 7,
  'Tea & coffee': 7,
  'Snacks & sweets': 7,
  Frozen: 7
};

export function leadDaysFor(category, overrides) {
  const o = overrides && overrides[category];
  if (Number.isInteger(o) && o >= 0 && o <= 30) return o;
  return LEAD_DAYS[category] ?? DEFAULT_LEAD_DAYS;
}

export function expiryState(item, overrides) {
  const d = daysLeft(item.expiry);
  if (d === null) return 'none';
  if (d < 0) return 'expired';
  if (d <= leadDaysFor(item.category, overrides)) return 'soon';
  return 'fresh';
}

// Should this expired batch go to the waste log by itself? Yes if it was
// still in date the last time anyone added, edited or put it back
// (`touched`, a Date or 'YYYY-MM-DD'). No if someone touched it after its
// date had passed: they did that on purpose (US16, or Put back from
// Recently removed), so it stays until they deal with it. No while the
// write is still waiting for its server time (touched is null).
export function autoWasteDue(item, touched) {
  if (expiryState(item) !== 'expired' || !touched) return false;
  const day = typeof touched === 'string' ? touched : toISO(touched);
  return day <= item.expiry;
}

// Batches split by state. Each list is soonest first, undated last.
export function splitByState(items, overrides) {
  const out = { expired: [], soon: [], fresh: [], none: [] };
  for (const it of items || []) out[expiryState(it, overrides)].push(it);
  for (const k of Object.keys(out)) out[k].sort(byExpiry);
  return out;
}

// The lead-time choices saved by the person, if any (Epic 5 fills these in).
export const leadOverrides = (profile) => (profile && profile.notifications && profile.notifications.leadDays) || null;

// Plain words for a date that has passed. Use-by is about safety, best-before
// about quality (US16).
export function passedAdvice(dateType) {
  return dateType === 'use-by'
    ? 'The use-by date has passed. For safety, don’t eat it, even if it looks and smells fine.'
    : 'The best-before date has passed. It is often still fine: check how it looks, smells and tastes.';
}
