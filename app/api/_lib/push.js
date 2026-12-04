// Epic 5: web push (FR5.1). Uses the standard Web Push protocol with VAPID
// keys, which works in Chrome, Edge, Firefox and Safari (iPhone: only when
// FridgeWise is added to the Home Screen, iOS 16.4+). Free, no extra service.
//
// Data model (server only, no client rules):
//   pushSubs/{sha256(endpoint)}  uid, endpoint, keys {p256dh, auth}, ua, createdAt
//   serverConfig/vapid           publicKey, privateKey (only when not set in env)
//
// Without VAPID keys (emulator / local dev), nothing is sent: the message is
// printed in the dev server terminal instead, like the email codes.
import crypto from 'node:crypto';
import webpush from 'web-push';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from './admin.js';

const subId = (endpoint) => crypto.createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 40);

// VAPID keys: from the environment (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY) when
// they are set. Otherwise the server makes a key pair once and keeps it in
// Firestore at serverConfig/vapid (server only: no client rule matches it),
// so push works on a deployment that has FIREBASE_SERVICE_ACCOUNT but no
// VAPID variables. The browser asks the server for the public key
// (POST /api/notifications { action: 'config' }), so it always matches.
// In the emulator / local dev without keys nothing is sent (see sendToUser).
const envKeys = () => (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
  ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } : null);
const storedAllowed = () => !process.env.FIREBASE_AUTH_EMULATOR_HOST && !!process.env.FIREBASE_SERVICE_ACCOUNT;

export const pushConfigured = () => !!envKeys() || storedAllowed();

let keysPromise = null;
export function vapidKeys() {
  const env = envKeys();
  if (env) return Promise.resolve(env);
  if (!storedAllowed()) return Promise.resolve(null);
  if (!keysPromise) {
    keysPromise = (async () => {
      const db = adminDb();
      const ref = db.doc('serverConfig/vapid');
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists && snap.get('publicKey') && snap.get('privateKey')) return { publicKey: snap.get('publicKey'), privateKey: snap.get('privateKey') };
        const k = webpush.generateVAPIDKeys();
        tx.set(ref, { publicKey: k.publicKey, privateKey: k.privateKey, createdAt: FieldValue.serverTimestamp() });
        return k;
      });
    })().catch((err) => { keysPromise = null; throw err; });
  }
  return keysPromise;
}

async function setup() {
  const k = await vapidKeys();
  if (!k) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:fridgewise@example.com', k.publicKey, k.privateKey);
  return true;
}

export async function saveSubscription(uid, sub, ua) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000
    || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') {
    const e = new Error('bad-subscription'); e.httpStatus = 400; e.code = 'push/bad-subscription'; throw e;
  }
  await adminDb().doc(`pushSubs/${subId(sub.endpoint)}`).set({
    uid, endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    ua: String(ua || '').slice(0, 200), createdAt: FieldValue.serverTimestamp()
  });
}

export async function removeSubscription(uid, endpoint) {
  const ref = adminDb().doc(`pushSubs/${subId(endpoint)}`);
  const snap = await ref.get();
  if (snap.exists && snap.data().uid === uid) await ref.delete();
}

export async function subscriptionsOf(uid) {
  const q = await adminDb().collection('pushSubs').where('uid', '==', uid).get();
  return q.docs.map((d) => ({ ref: d.ref, ...d.data() }));
}

// Sends one notification to every device the person turned reminders on for.
// Returns how many devices got it (or 'dev' when only printed).
export async function sendToUser(uid, message) {
  const subs = await subscriptionsOf(uid);
  if (!(await setup())) {
    console.log(`[push] dev mode, not sent (no VAPID keys). To ${uid}: ${message.title} — ${message.body}`);
    return { sent: 0, devices: subs.length, dev: true };
  }
  let sent = 0;
  const payload = JSON.stringify(message);
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 12 * 3600, urgency: message.tag === 'fw-urgent' ? 'high' : 'normal' });
      sent += 1;
    } catch (err) {
      // Gone: the person turned notifications off or uninstalled.
      if (err && (err.statusCode === 404 || err.statusCode === 410)) await s.ref.delete().catch(() => {});
      else console.error('[push]', err && err.statusCode, err && err.body);
    }
  }));
  return { sent, devices: subs.length };
}

// Signed tokens let the buttons on a notification (Snooze, Dismiss) work
// without the app being open. Bound to one person, items and day.
const secret = () => process.env.VAPID_PRIVATE_KEY || process.env.OTP_SECRET || 'fridgewise-dev-only';
export function signAction(data) {
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}
export function readAction(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
}
