// Epic 7: the sync tracker (F49 pending count, F51 refused-change notices).
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ waitForPendingWrites: () => new Promise(() => {}) }));

const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
globalThis.window = globalThis;
const setOnline = (v) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: v }, configurable: true });

const sync = await import('../../src/lib/sync.js');
const deferred = () => { let res; let rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };

describe('queued writes', () => {
  beforeEach(() => { setOnline(true); for (const f of sync.state().failures) sync.dismissFailure(f.id); });

  it('offline: moves on at once and counts the change until the server has it', async () => {
    setOnline(false);
    const d = deferred();
    await sync.queued(d.p, 'Adding Milk');
    expect(sync.state().pending).toBe(1);
    d.res();
    await new Promise((r) => setTimeout(r, 0));
    expect(sync.state().pending).toBe(0);
  });

  it('a refusal after moving on becomes a notice with the reason', async () => {
    setOnline(false);
    const d = deferred();
    await sync.queued(d.p, 'Taking out Eggs');
    d.rej(Object.assign(new Error('x'), { code: 'not-found' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(sync.state().failures).toEqual([expect.objectContaining({ label: 'Taking out Eggs', why: 'someone else had already removed it' })]);
  });

  it('online: a quick refusal goes back to the screen, not a notice', async () => {
    const d = deferred();
    const p = sync.queued(d.p, 'Editing Rice');
    d.rej(Object.assign(new Error('x'), { code: 'permission-denied' }));
    await expect(p).rejects.toThrow();
    expect(sync.state().failures).toHaveLength(0);
  });

  it('notify: even a quick refusal becomes a notice (the screen did not wait)', async () => {
    const d = deferred();
    const p = sync.queued(d.p, 'Adding Milk to the list', { notify: true });
    d.rej(Object.assign(new Error('x'), { code: 'permission-denied' }));
    await expect(p).rejects.toThrow();
    expect(sync.state().failures).toEqual([expect.objectContaining({ label: 'Adding Milk to the list' })]);
  });

  it('online but slow: stops waiting after a few seconds', async () => {
    vi.useFakeTimers();
    const d = deferred();
    const p = sync.queued(d.p, 'Adding Salt', { waitMs: 100 });
    vi.advanceTimersByTime(150);
    await expect(p).resolves.toBeUndefined();
    vi.useRealTimers();
    d.res();
  });
});
