// Epic 5: expiry notifications (F34–F40, SRS FR5.1–FR5.3).
//
// Pure logic shared by the browser (in-app reminders, settings) and the
// server (api/_lib/reminders.js, which sends the web push). No Firebase
// imports here, and explicit ".js" import paths, so Node can load it too.
//
// Settings live on the person's profile, users/{uid}.notifications:
//   explained, permission        from onboarding (F34)
//   daily, urgent, lowStock      on/off per notification type (F38)
//   time 'HH:MM', timeChoice     'morning' | 'evening' | 'custom' (FR5.1, Q29)
//   tz                           IANA time zone of their device
//   leadDays { [category]: n }   per-category lead times (Q26)
//   sharedKitchens { [kitchenId]: true }  opted in to shared-item reminders (F37)
//   staples { ['kitchenId:nameKey']: true }  low-stock alerts for these (F40)
//   snoozed { [itemId]: { until: 'YYYY-MM-DD', count } }  (F39)
//   dismissed { [itemId]: 'YYYY-MM-DD' }  the expiry date that was dismissed
//   ignoredWeeks, weekly, lastOpened  weekly back-off (F39, Q31)
// Server-only bookkeeping (lastSummary, lastUrgent, lowAlerted, ignoredDays)
// sits in the same map.
import { LEAD_DAYS, DEFAULT_LEAD_DAYS } from './expiry.js';

export const TIME_CHOICES = { morning: '09:00', evening: '19:00' };
export const MAX_SNOOZES = 3;                 // Q30: 1 day, up to 3 times
export const IGNORED_WEEKS_FOR_WEEKLY = 3;    // Q31: weekly after 3 weeks ignored
export const DEFAULT_TZ = 'Asia/Karachi';

export function settingsOf(profile) {
  const n = (profile && profile.notifications) || {};
  return {
    permission: n.permission || 'default',
    daily: n.daily !== false,          // Q32: on by default once enabled
    urgent: n.urgent !== false,
    lowStock: n.lowStock !== false,
    time: validTime(n.time) ? n.time : TIME_CHOICES.morning,
    timeChoice: n.timeChoice || (validTime(n.time) && n.time !== TIME_CHOICES.morning ? (n.time === TIME_CHOICES.evening ? 'evening' : 'custom') : 'morning'),
    tz: n.tz || DEFAULT_TZ,
    leadDays: n.leadDays || {},
    sharedKitchens: n.sharedKitchens || {},
    staples: n.staples || {},
    snoozed: n.snoozed || {},
    dismissed: n.dismissed || {},
    weekly: !!n.weekly,
    ignoredWeeks: n.ignoredWeeks || 0
  };
}

export const validTime = (t) => typeof t === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(t);

export function leadFor(category, leadDays) {
  const o = leadDays && leadDays[category];
  if (Number.isInteger(o) && o >= 0 && o <= 30) return o;
  return LEAD_DAYS[category] ?? DEFAULT_LEAD_DAYS;
}

// ---------- dates, in a given time zone (the server runs in UTC) ----------

export function localNow(tz, now = new Date()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz || DEFAULT_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(now);
  } catch {
    return localNow(DEFAULT_TZ, now);
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), weekday: p.weekday };
}

const dayNum = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
export const daysBetween = (fromIso, toIso) => Math.round(dayNum(toIso) - dayNum(fromIso));
export function addDays(iso, n) {
  const t = new Date((dayNum(iso) + n) * 864e5);
  return t.toISOString().slice(0, 10);
}

// ---------- who gets reminded about what (F37, FR5.2) ----------

// Your own items, items you added, and shared items in kitchens where you
// turned on shared-item reminders. Not everyone by default.
export function isRecipient(item, uid, kitchenId, settings) {
  if (item.addedBy === uid || item.ownerId === uid) return true;
  return !!item.shared && !!settings.sharedKitchens[kitchenId];
}

function snoozedOrDismissed(item, settings, today) {
  const s = settings.snoozed[item.id];
  if (s && s.until && s.until > today) return true;
  const d = settings.dismissed[item.id];
  return !!d && d === item.expiry;
}

// Everything one person should hear about today, across their kitchens.
// kitchens: [{ id, name, items: [{ id, name, nameKey, category, expiry, ... }] }]
export function buildReminders({ uid, kitchens, settings, today, catalog }) {
  const soon = [];
  const dueToday = [];
  const low = [];
  for (const k of kitchens) {
    for (const it of k.items) {
      if (!it.expiry) continue;                                   // Q20: no date, no reminder
      if (!isRecipient(it, uid, k.id, settings)) continue;
      const days = daysBetween(today, it.expiry);
      if (days < 0) continue;                                     // already in the Expired section
      if (days > leadFor(it.category, settings.leadDays)) continue;
      if (snoozedOrDismissed(it, settings, today)) continue;
      const entry = { id: it.id, kitchenId: k.id, kitchenName: k.name, name: it.name, days, expiry: it.expiry };
      soon.push(entry);
      if (days === 0) dueToday.push(entry);
    }
    // F40: low-stock alerts only for items marked as staples (FR5.3).
    for (const key of Object.keys(settings.staples)) {
      if (!settings.staples[key]) continue;
      const i = key.indexOf(':'); const kid = key.slice(0, i); const nk = key.slice(i + 1);
      if (kid !== k.id) continue;
      const batches = k.items.filter((it) => it.nameKey === nk && (!it.expiry || daysBetween(today, it.expiry) >= 0));
      const state = stockState(batches, nk, catalog);
      if (state) low.push({ key, kitchenId: k.id, kitchenName: k.name, name: (batches[0] && batches[0].name) || nameFromKey(nk, catalog), state });
    }
  }
  soon.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
  return { soon, dueToday, low };
}

const nameFromKey = (nk, catalog) => {
  const c = (catalog || []).find((x) => x.name.toLowerCase() === nk);
  return c ? c.name : nk.replace(/\b\w/g, (m) => m.toUpperCase());
};

// 'finished' | 'low' | null. Q18: below one unit, or below 20 percent of the
// typical amount (the catalogue's default pack size).
export function stockState(batches, nk, catalog) {
  if (!batches.length) return 'finished';
  if (batches.some((b) => b.mode === 'level')) {
    return batches.every((b) => b.mode !== 'level' || b.level === 'low') && batches.every((b) => b.mode === 'level') ? 'low' : null;
  }
  const total = batches.reduce((s, b) => s + (Number(b.amount) || 0), 0);
  if (total <= 0) return 'finished';
  const unit = batches[0].unit;
  if (unit === 'pieces' && total < 1) return 'low';
  const c = (catalog || []).find((x) => x.name.toLowerCase() === nk);
  if (c && c.unit === unit && c.amount && total < c.amount * 0.2) return 'low';
  return null;
}

// ---------- wording ----------

const when = (d) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`);
const listNames = (names) => names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;

// One summary a day (FR5.1, Q27), e.g. "3 items expiring this week".
export function summaryMessage(soon, weekly = false) {
  if (!soon.length) return null;
  const n = soon.length;
  const title = weekly
    ? `Your week: ${n} ${n === 1 ? 'item' : 'items'} to use soon`
    : `${n} ${n === 1 ? 'item' : 'items'} to use soon`;
  const body = soon.slice(0, 4).map((s) => `${s.name} ${when(s.days)}`).join(' · ') + (n > 4 ? ` · and ${n - 4} more` : '');
  return { title, body, url: '/kitchen/expiry', tag: 'fw-summary' };
}

// F36: one urgent alert for everything expiring today.
export function urgentMessage(dueToday) {
  if (!dueToday.length) return null;
  const names = dueToday.map((s) => s.name);
  return {
    title: `Use today: ${listNames(names)}`,
    body: dueToday.length === 1 ? 'It expires today.' : `${dueToday.length} items expire today.`,
    url: '/kitchen/expiry',
    tag: 'fw-urgent',
    itemIds: dueToday.map((s) => s.id)
  };
}

export function lowStockMessage(low) {
  if (!low.length) return null;
  const finished = low.filter((l) => l.state === 'finished').map((l) => l.name);
  const running = low.filter((l) => l.state === 'low').map((l) => l.name);
  const title = running.length ? `Running low: ${listNames(running)}` : `Finished: ${listNames(finished)}`;
  const body = running.length && finished.length ? `Also finished: ${listNames(finished)}.` : 'Add it to your shopping list.';
  return { title, body, url: '/kitchen', tag: 'fw-lowstock' };
}

// ---------- snooze, dismiss, back-off (F39) ----------

export function canSnooze(settings, itemId) {
  const s = settings.snoozed[itemId];
  return !s || (s.count || 0) < MAX_SNOOZES;
}

// Returns the new snoozed entry, or null if it was already snoozed 3 times.
export function snoozeEntry(settings, itemId, today) {
  const prev = settings.snoozed[itemId] || { count: 0 };
  if ((prev.count || 0) >= MAX_SNOOZES) return null;
  return { until: addDays(today, 1), count: (prev.count || 0) + 1 };
}

// Should the scheduled run send this person's summary now?
// Daily at their chosen hour; weekly (same hour, 7 days apart) after
// ignoring 3 weeks of summaries.
export function dueNow({ settings, local, lastSummary }) {
  const [h] = settings.time.split(':').map(Number);
  if (local.hour !== h) return false;
  if (lastSummary === local.date) return false;
  if (settings.weekly && lastSummary && daysBetween(lastSummary, local.date) < 7) return false;
  return true;
}
