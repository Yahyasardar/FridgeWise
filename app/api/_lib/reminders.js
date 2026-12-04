// Epic 5: the scheduled reminder run (FR5.1–FR5.3, F35–F40), server side.
//
// Called every hour by the scheduler (api/cron/reminders.js). For each person
// with reminders on for at least one device, it works out in *their* time
// zone whether it is their reminder hour, then sends at most:
//   - one daily summary of what to use soon (F35), or weekly after 3
//     ignored weeks (F39, Q31),
//   - one urgent alert for items expiring today (F36),
//   - one low-stock alert for staples that are low or finished (F40).
// Shared items go only to the person who added them and to members who
// opted in for that kitchen (F37). Snoozed and dismissed items are skipped.
import { adminDb } from './admin.js';
import { sendToUser, signAction } from './push.js';
import { CATALOG } from '../../src/lib/catalog.js';
import {
  settingsOf, localNow, buildReminders, summaryMessage, urgentMessage, lowStockMessage,
  dueNow, daysBetween, snoozeEntry, IGNORED_WEEKS_FOR_WEEKLY
} from '../../src/lib/notifications.js';

async function kitchensWithItems(uid) {
  const db = adminDb();
  const ks = await db.collection('kitchens').where('memberIds', 'array-contains', uid).get();
  return Promise.all(ks.docs.map(async (k) => {
    const [items, stock] = await Promise.all([
      db.collection(`kitchens/${k.id}/items`).get(),
      db.collection(`kitchens/${k.id}/stock`).get()
    ]);
    return {
      id: k.id, name: k.get('name'),
      items: items.docs.map((d) => ({ id: d.id, ...d.data() })),
      stock: stock.docs.map((d) => ({ id: d.id, ...d.data() }))   // Epic 6 staples and thresholds (F40)
    };
  }));
}

// Runs the reminder check for one person. force = send now, whatever the
// hour (the "Send a test reminder" button).
export async function runForUser(uid, { force = false, now = new Date() } = {}) {
  const db = adminDb();
  const ref = db.doc(`users/${uid}`);
  const snap = await ref.get();
  if (!snap.exists) return { skipped: 'no-profile' };
  const raw = snap.get('notifications') || {};
  const settings = settingsOf({ notifications: raw });
  const local = localNow(settings.tz, now);
  const [hour] = settings.time.split(':').map(Number);
  const atHour = force || local.hour === hour;
  if (!atHour) return { skipped: 'not-their-hour' };

  const kitchens = await kitchensWithItems(uid);
  const r = buildReminders({ uid, kitchens, settings, today: local.date, catalog: CATALOG });
  const updates = {};
  const out = { soon: r.soon.length, today: r.dueToday.length, low: r.low.length, sent: [], devices: 0 };
  const send = async (msg) => { const res = await sendToUser(uid, msg); out.devices = Math.max(out.devices, res.devices); return res; };

  // F35 daily summary (or weekly, F39).
  if (settings.daily && (force || dueNow({ settings, local, lastSummary: raw.lastSummary }))) {
    const msg = summaryMessage(r.soon, settings.weekly);
    if (msg) {
      const ids = r.soon.map((s) => s.id);
      msg.token = signAction({ uid, ids, d: local.date });
      msg.actions = [{ action: 'snooze', title: 'Snooze 1 day' }, { action: 'dismiss', title: 'Dismiss' }];
      await send(msg);
      out.sent.push('summary');
      updates['notifications.lastSummary'] = local.date;
      // Q31: no app visit for 3 weeks of summaries -> weekly summary.
      const opened = raw.lastOpened || raw.lastSummary || local.date;
      if (!raw.lastOpened) updates['notifications.lastOpened'] = opened;
      const weeks = Math.floor(daysBetween(opened, local.date) / 7);
      updates['notifications.ignoredWeeks'] = weeks;
      if (!settings.weekly && weeks >= IGNORED_WEEKS_FOR_WEEKLY) {
        updates['notifications.weekly'] = true;
        updates['notifications.weeklyAuto'] = true;
      }
    }
  }

  // F36 urgent same-day alert, once a day.
  if (settings.urgent && r.dueToday.length && (force || raw.lastUrgent !== local.date)) {
    const msg = urgentMessage(r.dueToday);
    msg.token = signAction({ uid, ids: msg.itemIds, d: local.date });
    msg.actions = [{ action: 'snooze', title: 'Snooze 1 day' }, { action: 'dismiss', title: 'Dismiss' }];
    delete msg.itemIds;
    await send(msg);
    out.sent.push('urgent');
    updates['notifications.lastUrgent'] = local.date;
  }

  // F40 low-stock: once per item each time it becomes low or finished.
  if (settings.lowStock) {
    const alerted = raw.lowAlerted || {};
    const fresh = r.low.filter((l) => alerted[l.key] !== l.state);
    const next = Object.fromEntries(r.low.map((l) => [l.key, l.state]));
    if (fresh.length) {
      await send(lowStockMessage(fresh));
      out.sent.push('low-stock');
    }
    if (JSON.stringify(next) !== JSON.stringify(alerted)) updates['notifications.lowAlerted'] = next;
  }

  if (Object.keys(updates).length) await ref.update(updates);
  return out;
}

// Everyone with at least one device subscribed.
export async function runAll(now = new Date()) {
  const subs = await adminDb().collection('pushSubs').select('uid').get();
  const uids = [...new Set(subs.docs.map((d) => d.get('uid')).filter(Boolean))];
  const results = {};
  for (const uid of uids) {
    try { results[uid] = await runForUser(uid, { now }); } catch (err) { console.error('[reminders]', uid, err); results[uid] = { error: true }; }
  }
  return { users: uids.length, sent: Object.values(results).filter((r) => r.sent && r.sent.length).length };
}

// Snooze or Dismiss pressed on a notification (F39).
export async function actOnToken(data, what, now = new Date()) {
  const ref = adminDb().doc(`users/${data.uid}`);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false };
  const raw = snap.get('notifications') || {};
  const settings = settingsOf({ notifications: raw });
  const today = localNow(settings.tz, now).date;
  const updates = { 'notifications.lastOpened': today };
  if (raw.weeklyAuto) { updates['notifications.weekly'] = false; updates['notifications.weeklyAuto'] = false; }
  const ids = (data.ids || []).slice(0, 100).filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id));
  let snoozed = 0; let maxed = 0;
  if (what === 'snooze') {
    for (const id of ids) {
      const e = snoozeEntry(settings, id, today);
      if (e) { updates[`notifications.snoozed.${id}`] = e; snoozed += 1; } else maxed += 1;
    }
  } else if (what === 'dismiss') {
    // Dismissed until the date changes: look up each item's current expiry.
    const kitchens = await adminDb().collection('kitchens').where('memberIds', 'array-contains', data.uid).get();
    for (const k of kitchens.docs) {
      for (const id of ids) {
        const it = await adminDb().doc(`kitchens/${k.id}/items/${id}`).get();
        if (it.exists && it.get('expiry')) updates[`notifications.dismissed.${id}`] = it.get('expiry');
      }
    }
  }
  await ref.update(updates);
  return { ok: true, snoozed, maxed };
}

// Low-stock push straight away (F40, FR5.3), called by the app after
// someone takes something out or lowers a level. Everyone in the kitchen
// who would get this item's low-stock alert (whoever set the staple or the
// running-low level, and members who opted in to shared reminders) hears
// about it once, the moment it drops to or below its level. The same
// lowAlerted bookkeeping as the hourly run, so nobody is told twice.
export async function lowStockNow(kitchenId, actorUid, now = new Date()) {
  const db = adminDb();
  const k = await db.doc(`kitchens/${kitchenId}`).get();
  if (!k.exists || !(k.get('memberIds') || []).includes(actorUid)) return { ok: false };
  const [items, stock] = await Promise.all([
    db.collection(`kitchens/${kitchenId}/items`).get(),
    db.collection(`kitchens/${kitchenId}/stock`).get()
  ]);
  const kitchen = {
    id: kitchenId, name: k.get('name'),
    items: items.docs.map((d) => ({ id: d.id, ...d.data() })),
    stock: stock.docs.map((d) => ({ id: d.id, ...d.data() }))
  };
  if (!kitchen.stock.length) return { ok: true, sent: 0 };
  let sent = 0;
  for (const uid of k.get('memberIds') || []) {
    try {
      const ref = db.doc(`users/${uid}`);
      const snap = await ref.get();
      if (!snap.exists) continue;
      const raw = snap.get('notifications') || {};
      const settings = settingsOf({ notifications: raw });
      if (!settings.lowStock) continue;
      const today = localNow(settings.tz, now).date;
      const { low } = buildReminders({ uid, kitchens: [kitchen], settings, today, catalog: CATALOG });
      const alerted = raw.lowAlerted || {};
      const fresh = low.filter((l) => alerted[l.key] !== l.state);
      const next = Object.fromEntries(Object.entries(alerted).filter(([key]) => !key.startsWith(kitchenId + ':')));
      for (const l of low) next[l.key] = l.state;
      if (fresh.length) {
        const res = await sendToUser(uid, lowStockMessage(fresh));
        if (res.sent) sent += 1;
      }
      if (JSON.stringify(next) !== JSON.stringify(alerted)) await ref.update({ 'notifications.lowAlerted': next });
    } catch (err) { console.error('[low-stock]', uid, err); }
  }
  return { ok: true, sent };
}
