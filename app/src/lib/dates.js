// Local-date helpers. Expiry dates are plain 'YYYY-MM-DD' strings and are
// compared with the device's local date, so they work offline.

export const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toISO(d);
}
// Whole days from today to the expiry date (0 = today, negative = past). null = no date.
export function daysLeft(expiry) {
  if (!expiry) return null;
  const [y, m, d] = expiry.split('-').map(Number);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - t) / 864e5);
}
// FR3.16: soonest first, undated last.
export const byExpiry = (a, b) => (a.expiry || '9999') .localeCompare(b.expiry || '9999');

