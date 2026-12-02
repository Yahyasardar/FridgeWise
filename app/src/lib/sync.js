// Epic 7: offline use and sync (F48–F51, SRS FR8.1–FR8.4).
//
// Firestore already does the heavy lifting: with the persistent local cache
// (src/firebase.js) every write is applied on the device straight away,
// queued in IndexedDB, survives reloads and restarts, never expires, and is
// retried with back-off until the server accepts or refuses it (FR8.2).
// Writes have fixed document ids, so a retry never makes a duplicate.
//
// This module adds what the person sees:
//   - how many changes are still waiting to reach the server (F49),
//   - a notice when the server refused a change, e.g. because someone else
//     had already removed that item (F51),
//   - a save that doesn't hang while offline: the screen moves on as soon
//     as the change is saved on this device.
import { waitForPendingWrites } from 'firebase/firestore';
import { db } from '../firebase';

const KEY = 'fw-pending-writes';
const listeners = new Set();
let pending = 0;
let restored = 0;          // queued before the last reload (we only know the count)
let failures = [];         // [{ id, label, why }]
let nextId = 1;

const read = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
const write = () => { try { localStorage.setItem(KEY, String(pending + restored)); } catch { /* private mode */ } };
const emit = () => { write(); for (const l of listeners) l(state()); };
export const state = () => ({ pending: pending + restored, failures });

// Changes left over from before a reload: Firestore still has them queued.
// Clear the count once it confirms they all reached the server.
if (typeof window !== 'undefined') {
  restored = read();
  if (restored) {
    waitForPendingWrites(db).then(() => { restored = 0; emit(); }).catch(() => {});
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Plain words for why the server refused a change (F51).
export function whyFailed(err) {
  const code = String((err && err.code) || '').replace(/^firestore\//, '');
  if (code === 'not-found') return 'someone else had already removed it';
  // Rules refuse an update to an item that no longer exists, so this is
  // usually the same story as not-found.
  if (code === 'permission-denied') return 'someone else had probably removed or changed it first, or you’re no longer in that kitchen';
  if (code === 'failed-precondition' || code === 'aborted') return 'it clashed with a change someone else made';
  return 'the server refused it';
}

// Tracks a write until the server has it. Resolves as soon as it's safe to
// move on: at once when offline (it's saved on this device), otherwise when
// the server confirms, or after a few seconds on a slow connection.
// Rejects only if the server refuses it before then, so screens can still
// show the error in place. notify: the caller doesn't wait for the result,
// so any refusal gets the notice.
export function queued(commitPromise, label, { waitMs = 4000, notify = false } = {}) {
  pending += 1; emit();
  let settled = false;
  let handedBack = notify;  // the screen already moved on, so a later refusal needs a notice
  const tracked = commitPromise.then(
    () => { settled = true; pending -= 1; emit(); },
    (err) => {
      settled = true; pending -= 1;
      if (handedBack) failures = [...failures, { id: nextId++, label, why: whyFailed(err), code: err && err.code }].slice(-5);
      emit();
      throw err;
    }
  );
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline) { handedBack = true; tracked.catch(() => {}); return Promise.resolve(); }
  return Promise.race([tracked, new Promise((resolve) => setTimeout(() => {
    if (!settled) { handedBack = true; tracked.catch(() => {}); resolve(); }
  }, waitMs))]);
}

export function dismissFailure(id) {
  failures = failures.filter((f) => f.id !== id);
  emit();
}
