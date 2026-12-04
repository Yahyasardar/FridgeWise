// Epic 5 in the browser: turning web push on and off for this device (F34),
// saving notification settings (F38), and snoozing or dismissing reminders
// inside the app (F39), which is also the fallback when push is off.
import { updateDoc, serverTimestamp, deleteField } from 'firebase/firestore';
import { profileRef } from './profile';
import { queued } from './sync';
import { todayISO } from './dates';
import { settingsOf, snoozeEntry } from './notifications.js';

// The push key comes from the server (POST /api/notifications { action:
// 'config' }), so the app works without a build-time key. A build-time
// VITE_VAPID_PUBLIC_KEY is only used if the server can't be reached.
const BUILD_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';
let serverKey = null;   // promise of the key, or '' when push isn't set up
export function pushServerKey() {
  if (!serverKey) {
    serverKey = fetch('/api/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'config' }) })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => d.publicKey || BUILD_KEY)
      .catch(() => { serverKey = null; return BUILD_KEY; });
  }
  return serverKey;
}

export function pushSupport() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true);
  const supported = typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  return {
    supported,
    isIOS,
    standalone,
    // iPhone: web push only from the Home Screen app, iOS 16.4+ (Q28).
    needsInstall: isIOS && !standalone,
    permission: supported ? Notification.permission : 'unsupported'
  };
}

export const deviceTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi'; } catch { return 'Asia/Karachi'; }
};

// Saves notification settings without touching the rest of the map.
export function saveNotif(uid, changes) {
  const out = { updatedAt: serverTimestamp() };
  for (const [k, v] of Object.entries(changes)) out[`notifications.${k}`] = v === undefined ? deleteField() : v;
  return queued(updateDoc(profileRef(uid), out), 'Saving your reminder settings');
}

async function registration() {
  // Production: the app's own service worker (it imports push-sw.js).
  // Dev has no app service worker, so register the push one directly.
  if (import.meta.env.DEV) {
    await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
  }
  return navigator.serviceWorker.ready;
}

function keyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(sub, key) {
  const k = sub.options && sub.options.applicationServerKey;
  if (!k) return true;
  const a = new Uint8Array(k);
  const b = keyBytes(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

async function api(user, action, body = {}) {
  let res;
  try {
    res = await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
      body: JSON.stringify({ action, ...body })
    });
  } catch {
    const e = new Error('offline'); e.code = 'auth/network-request-failed'; throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'server-error'); e.code = data.error || 'server-error'; throw e; }
  return data;
}

// Asks for permission (after the explanation on screen), subscribes this
// device and saves it on the server. Returns the browser's permission.
export async function enablePush(user) {
  const s = pushSupport();
  if (!s.supported) {
    await saveNotif(user.uid, { explained: true, permission: 'unsupported', tz: deviceTimeZone() });
    return 'unsupported';
  }
  const permission = await Notification.requestPermission();
  await saveNotif(user.uid, { explained: true, permission, tz: deviceTimeZone() });
  if (permission !== 'granted') return permission;
  const key = await pushServerKey();
  if (!key) return 'granted';              // keys not set up yet: in-app reminders only
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // Made with another key (e.g. before the server's keys changed): start again.
  if (sub && !sameKey(sub, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await api(user, 'subscribe', { subscription: sub.toJSON(), tz: deviceTimeZone() });
  return 'granted';
}

// Is this device subscribed right now?
export async function deviceSubscribed() {
  const s = pushSupport();
  if (!s.supported || s.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg) return false;
  return !!(await reg.pushManager.getSubscription());
}

export async function disablePush(user) {
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) {
      await api(user, 'unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe();
    }
  } finally {
    await saveNotif(user.uid, { permission: 'not-asked' });
  }
}

export const sendTestReminder = (user) => api(user, 'test');

// After an amount or level goes down: the server sends the low-stock push
// straight away to whoever should hear (staple or running-low level), instead
// of waiting for the reminder hour. Fire and forget; offline it is skipped
// and the hourly run catches it.
export function stockChanged(kitchen, user) {
  if (!kitchen || !kitchen.id || !user || typeof fetch === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  api(user, 'stock-check', { kitchenId: kitchen.id }).catch(() => {});
}

// ---------- in-app snooze / dismiss (F39) ----------

export async function snoozeItems(uid, profile, ids) {
  const settings = settingsOf(profile);
  const changes = {};
  let maxed = 0;
  for (const id of ids) {
    const e = snoozeEntry(settings, id, todayISO());
    if (e) changes[`snoozed.${id}`] = e; else maxed += 1;
  }
  if (Object.keys(changes).length) await saveNotif(uid, changes);
  return { maxed };
}

// Dismissed until the item's date changes.
export function dismissItems(uid, entries) {
  const changes = {};
  for (const e of entries) changes[`dismissed.${e.id}`] = e.expiry;
  return saveNotif(uid, changes);
}

// F39: opening the app counts as paying attention, so an automatic switch
// to weekly summaries goes back to daily. At most one write a day.
export function markOpened(uid, profile) {
  const n = (profile && profile.notifications) || {};
  const today = todayISO();
  if (n.lastOpened === today && !n.weeklyAuto) return null;
  const changes = { lastOpened: today, ignoredWeeks: 0 };
  if (n.weeklyAuto) { changes.weekly = false; changes.weeklyAuto = false; }
  return saveNotif(uid, changes).catch(() => {});
}
