// Offline sync notices (Epic 7), activity wording (FR2.6) and static app configuration checks (PWA, offline).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { describe as describeEntry, KIND_STYLE } from '../../src/kitchen/activityText';

vi.mock('../../src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ waitForPendingWrites: () => new Promise(() => {}) }));
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
globalThis.window = globalThis;
const setOnline = (v) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: v }, configurable: true });
const sync = await import('../../src/lib/sync.js');
const deferred = () => { let res; let rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('FR8.1 - FR8.5 Offline changes and sync notices', () => {
  beforeEach(() => { setOnline(false); for (const f of sync.state().failures) sync.dismissFailure(f.id); });

  it('TC-452 / TC-453 each change made offline adds 1 to the "saved on this device" count (3 changes = 3)', async () => {
    const d = [deferred(), deferred(), deferred()];
    for (const x of d) await sync.queued(x.p, 'Change');
    expect(sync.state().pending).toBe(3);
    d.forEach((x) => x.res()); await tick();
    expect(sync.state().pending).toBe(0);
  });
  it('TC-455 the pending count is saved on the device so it survives a reload', async () => {
    const d = deferred();
    await sync.queued(d.p, 'Add rice');
    expect(store['fw-pending-writes']).toBe('1');
    d.res(); await tick();
    expect(store['fw-pending-writes']).toBe('0');
  });
  it('TC-460 a refused change gets a "Not saved" notice and the rest of the queue still goes through', async () => {
    const bad = deferred(); const good = deferred();
    await sync.queued(bad.p, 'Using Milk'); await sync.queued(good.p, 'Adding Eggs');
    bad.rej(Object.assign(new Error('x'), { code: 'permission-denied' })); good.res(); await tick();
    expect(sync.state().failures).toHaveLength(1);
    expect(sync.state().failures[0]).toMatchObject({ label: 'Using Milk' });
    expect(sync.state().pending).toBe(0);
  });
  it('TC-466 / TC-467 the reason says someone else already removed it', async () => {
    expect(sync.whyFailed({ code: 'not-found' })).toBe('someone else had already removed it');
    expect(sync.whyFailed({ code: 'firestore/not-found' })).toBe('someone else had already removed it');
    expect(sync.whyFailed({ code: 'permission-denied' })).toMatch(/removed or changed it first/);
  });
  it('TC-470 a change refused for another reason gets a reason too, never a blank', () => {
    expect(sync.whyFailed({ code: 'aborted' })).toMatch(/clashed/);
    expect(sync.whyFailed({ code: 'weird' })).toBe('the server refused it');
    expect(sync.whyFailed(null)).toBe('the server refused it');
  });
  it('TC-468 a notice can be dismissed', async () => {
    const d = deferred(); await sync.queued(d.p, 'X'); d.rej({ code: 'not-found' }); await tick();
    const id = sync.state().failures[0].id;
    sync.dismissFailure(id);
    expect(sync.state().failures).toEqual([]);
  });
  it('TC-469 only the last 5 notices are kept: the oldest is dropped', async () => {
    for (let i = 1; i <= 6; i++) { const d = deferred(); await sync.queued(d.p, `Change ${i}`); d.rej({ code: 'not-found' }); await tick(); }
    const labels = sync.state().failures.map((f) => f.label);
    expect(labels).toEqual(['Change 2', 'Change 3', 'Change 4', 'Change 5', 'Change 6']);
  });
  it('TC-454 listeners are told when the count changes (that drives "Syncing…" / "All changes synced")', async () => {
    const seen = []; const off = sync.subscribe((s) => seen.push(s.pending));
    const d = deferred(); await sync.queued(d.p, 'X'); d.res(); await tick(); off();
    expect(seen[0]).toBe(1);
    expect(seen.at(-1)).toBe(0);
  });
  it('TC-457 two changes are two separate entries (a retry is the same write, so no duplicate item)', async () => {
    const a = deferred(); const b = deferred();
    await sync.queued(a.p, 'A'); await sync.queued(b.p, 'B');
    expect(sync.state().pending).toBe(2);
    a.res(); b.res(); await tick();
  });
});

describe('FR2.6 Activity feed wording', () => {
  const e = (o) => ({ actorId: 'u2', actorName: 'Huzaifa Khan', itemName: 'Pancake', quantity: '2 pieces', location: 'Fridge', ...o });
  it('TC-145 "Huzaifa added Pancake, 2 pieces" with the spot', () => expect(describeEntry(e({ type: 'item-added' }), 'u1')).toEqual({ who: 'Huzaifa', verb: 'added', item: 'Pancake, 2 pieces', where: 'Fridge', kind: 'added' }));
  it('TC-146 edits are "changed"', () => expect(describeEntry(e({ type: 'item-edited' }), 'u1')).toMatchObject({ verb: 'changed', kind: 'edited' }));
  it('TC-147 using something up is "used up" with the amount', () => expect(describeEntry(e({ type: 'item-consumed', itemName: 'Atta', quantity: '500 g' }), 'u1')).toMatchObject({ verb: 'used up', item: 'Atta, 500 g', kind: 'used' }));
  it('TC-148 removing is "removed", wasting is "threw out"', () => {
    expect(describeEntry(e({ type: 'item-removed' }), 'u1')).toMatchObject({ verb: 'removed', kind: 'removed' });
    expect(describeEntry(e({ type: 'item-wasted' }), 'u1')).toMatchObject({ verb: 'threw out', kind: 'removed' });
  });
  it('TC-264 putting back is "brought back"', () => expect(describeEntry(e({ type: 'item-restored' }), 'u1')).toMatchObject({ verb: 'brought back', kind: 'added' }));
  it('TC-149 joined and left are shown as people events', () => {
    expect(describeEntry({ type: 'member-joined', actorId: 'u2', actorName: 'Emaan Raza' }, 'u1')).toMatchObject({ who: 'Emaan', verb: 'joined the kitchen', kind: 'people' });
    expect(describeEntry({ type: 'member-left', actorId: 'u2', actorName: 'Emaan Raza' }, 'u1')).toMatchObject({ verb: 'left the kitchen', kind: 'people' });
  });
  it('TC-122 / TC-123 removed and handed-over entries name the other person; "you" for yourself', () => {
    expect(describeEntry({ type: 'member-removed', actorId: 'u1', actorName: 'Usman Ali', targetId: 'u3', targetName: 'Emaan Raza' }, 'u1')).toMatchObject({ who: 'You', verb: 'removed', item: 'Emaan Raza' });
    expect(describeEntry({ type: 'owner-changed', actorId: 'u1', actorName: 'Usman', targetId: 'u2', targetName: 'Huzaifa' }, 'u2')).toMatchObject({ verb: 'handed the kitchen over to', item: 'you' });
  });
  it('TC-150 / TC-151 each entry has a kind that the Added / Removed filters use', () => expect(Object.keys(KIND_STYLE)).toEqual(expect.arrayContaining(['added', 'removed', 'used', 'edited', 'people'])));
  it('TC-145 (extra) an unknown or incomplete entry never crashes', () => {
    expect(describeEntry({ type: 'mystery' }, 'u1')).toMatchObject({ who: 'Someone', kind: 'edited' });
    expect(describeEntry({ type: 'item-added' }, 'u1').item).toBe('an item');
  });
});

// ---- static checks on the project files (PWA, offline, session) ----
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
function pngSize(p) { const b = readFileSync(new URL('../../' + p, import.meta.url)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }

describe('NFR25 Installable PWA and offline set-up (project files)', () => {
  const cfg = read('vite.config.js');
  it('TC-583 the manifest has a name, short name, theme colour and standalone display', () => {
    expect(cfg).toMatch(/name: 'FridgeWise'/);
    expect(cfg).toMatch(/short_name: 'FridgeWise'/);
    expect(cfg).toMatch(/theme_color: '#[0-9A-Fa-f]{6}'/);
    expect(cfg).toMatch(/display: 'standalone'/);
  });
  it('TC-583 the manifest lists 192, 512 and maskable icons', () => {
    expect(cfg).toMatch(/icon-192\.png', sizes: '192x192'/);
    expect(cfg).toMatch(/icon-512\.png', sizes: '512x512'/);
    expect(cfg).toMatch(/maskable-512\.png', sizes: '512x512', type: 'image\/png', purpose: 'maskable'/);
  });
  it('TC-584 the icon files exist and are the right size', () => {
    expect(pngSize('public/icons/icon-192.png')).toEqual([192, 192]);
    expect(pngSize('public/icons/icon-512.png')).toEqual([512, 512]);
    expect(pngSize('public/icons/maskable-512.png')).toEqual([512, 512]);
    expect(existsSync(new URL('../../public/icons/apple-touch-icon.png', import.meta.url))).toBe(true);
  });
  it('TC-580 / TC-581 the iPhone home-screen icon and a viewport are in index.html', () => {
    const html = read('index.html');
    expect(html).toMatch(/viewport/);
    expect(html).toMatch(/apple-touch-icon|apple-mobile-web-app/i);
  });
  it('TC-585 a new deploy updates itself (autoUpdate)', () => expect(cfg).toMatch(/registerType: 'autoUpdate'/));
  it('TC-582 / TC-588 the app shell is cached for offline, API calls are not', () => {
    expect(cfg).toMatch(/navigateFallback: '\/index\.html'/);
    expect(cfg).toMatch(/navigateFallbackDenylist: \[\/\^\\\/api\\\/\/\]/);
  });
  it('TC-523 / TC-525 recipe photos are cached for 30 days and recipe data is network-first', () => {
    expect(cfg).toMatch(/cacheName: 'recipe-images'/);
    expect(cfg).toMatch(/cacheName: 'recipe-data'/);
    expect(cfg).toMatch(/30 \* 24 \* 3600/);
  });
  it('TC-025 / TC-026 / TC-458 the sign-in is kept on the device (IndexedDB, then localStorage)', () => {
    const fb = read('src/firebase.js');
    expect(fb).toMatch(/indexedDBLocalPersistence, browserLocalPersistence/);
    expect(fb).toMatch(/persistentLocalCache/);
    expect(fb).toMatch(/persistentMultipleTabManager/);
  });
  it('TC-589 / TC-371 the notification service worker handles push, taps, Snooze and Dismiss', () => {
    const sw = read('public/push-sw.js');
    expect(sw).toMatch(/addEventListener\('push'/);
    expect(sw).toMatch(/addEventListener\('notificationclick'/);
    expect(sw).toMatch(/snooze/);
    expect(sw).toMatch(/dismiss/);
  });
  it('TC-587 the service worker is loaded by the production build, not hard-wired into dev code', () => expect(read('src/main.jsx')).not.toMatch(/serviceWorker\.register\(['"]\/sw\.js/));
  it('TC-572 / TC-573 security rules: reset-code store is closed and no rule opens push subscriptions or invites', () => {
    const rules = read('firestore.rules');
    expect(rules).toMatch(/match \/passwordResetOtps\/\{key\}[\s\S]*?allow read, write: if false/);
    expect(rules).not.toMatch(/match \/pushSubs/);
    expect(rules).not.toMatch(/match \/invites/);
    expect(rules).not.toMatch(/match \/joinAttempts/);
    expect(rules).not.toMatch(/match \/serverConfig/);
  });
  it('TC-567 clients can never write a kitchen document (server only)', () => expect(read('firestore.rules')).toMatch(/match \/kitchens\/\{kitchenId\}\s*\{[\s\S]*?allow write: if false;/));
  it('TC-568 the profile key list has no admin/role field', () => {
    const m = read('firestore.rules').match(/function allowedKeys\(\) \{\s*return \[([^\]]+)\]/);
    expect(m[1]).not.toMatch(/role|admin/i);
  });
});
