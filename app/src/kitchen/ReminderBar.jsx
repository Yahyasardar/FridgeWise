// Epic 5: today's reminders inside the app (F34 fallback when push is off or
// blocked, F39 snooze and dismiss). Shows the same items the push summary
// would: your items, and shared ones only if you opted in (F37).
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { friendlyError } from '../auth/errors';
import { ErrorAlert } from '../components/ui';
import { BellIcon } from '../components/Icons';
import { CATALOG } from '../lib/catalog';
import { todayISO } from '../lib/dates';
import { settingsOf, buildReminders, canSnooze, MAX_SNOOZES } from '../lib/notifications.js';
import { snoozeItems, dismissItems, markOpened, pushSupport } from '../lib/reminders';

const when = (d) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`);

export function useMyReminders(kitchen, items) {
  const { user, profile } = useAuth();
  const settings = useMemo(() => settingsOf(profile), [profile]);
  const r = useMemo(() => (items ? buildReminders({
    uid: user.uid, kitchens: [{ id: kitchen.id, name: kitchen.name, items }], settings, today: todayISO(), catalog: CATALOG
  }) : null), [items, kitchen.id, kitchen.name, settings, user.uid]);
  return { r, settings };
}

export function ReminderBar({ kitchen, items }) {
  const { user, profile } = useAuth();
  const { r, settings } = useMyReminders(kitchen, items);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);

  // F39: opening the app resets the "ignored" count (and auto weekly mode).
  useEffect(() => { if (profile) markOpened(user.uid, profile); }, [user.uid, profile]);

  if (!r || (!r.soon.length && !r.low.length)) return null;

  const run = async (label, fn) => {
    setBusy(label); setError(null); setNote(null);
    try { const out = await fn(); if (out && out.maxed) setNote(`Some items were already snoozed ${MAX_SNOOZES} times, so they stay.`); } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };
  const s = pushSupport();
  const pushOff = !s.supported || s.permission !== 'granted';

  return (
    <section className="reminder-bar" aria-labelledby="rem-h">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <h2 id="rem-h" className="h2" style={{ fontSize: 22, display: 'flex', alignItems: 'center', gap: 10 }}>
          <BellIcon /> Today’s reminders
        </h2>
        {r.soon.length > 1 && (
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="pill" disabled={!!busy} onClick={() => run('all-s', () => snoozeItems(user.uid, profile, r.soon.map((x) => x.id)))}>Snooze all 1 day</button>
            <button type="button" className="pill" disabled={!!busy} onClick={() => run('all-d', () => dismissItems(user.uid, r.soon))}>Dismiss all</button>
          </span>
        )}
      </div>
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {note && <p role="status" className="small" style={{ margin: 0 }}>{note}</p>}
      {r.soon.map((x) => (
        <div key={x.id} className="reminder-row">
          <Link to="/kitchen/expiry" style={{ flex: '1 1 180px', textDecoration: 'none' }}>
            <span style={{ fontSize: 16, fontWeight: 800 }}>{x.name}</span>
            <span style={{ fontSize: 14, fontWeight: 700, color: x.days === 0 ? 'var(--error)' : 'var(--muted)' }}> · expires {when(x.days)}</span>
            {settings.snoozed[x.id] && <span className="small"> · snoozed {settings.snoozed[x.id].count} of {MAX_SNOOZES}</span>}
          </Link>
          <button type="button" className="pill" style={{ height: 40 }} disabled={!!busy || !canSnooze(settings, x.id)}
            aria-label={`Snooze ${x.name} for 1 day`} onClick={() => run(x.id + 's', () => snoozeItems(user.uid, profile, [x.id]))}>
            {canSnooze(settings, x.id) ? 'Snooze 1 day' : 'Snoozed 3 times'}
          </button>
          <button type="button" className="pill" style={{ height: 40 }} disabled={!!busy}
            aria-label={`Dismiss reminder for ${x.name}`} onClick={() => run(x.id + 'd', () => dismissItems(user.uid, [x]))}>Dismiss</button>
        </div>
      ))}
      {r.low.map((l) => (
        <div key={l.key} className="reminder-row">
          <span style={{ flex: '1 1 180px' }}>
            <span style={{ fontSize: 16, fontWeight: 800 }}>{l.name}</span>
            <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}> · {l.state === 'finished' ? 'finished' : 'running low'}</span>
          </span>
        </div>
      ))}
      {pushOff && <p className="small" style={{ margin: 0 }}>Want these as notifications? <Link to="/settings/reminders">Turn on reminders</Link>.</p>}
    </section>
  );
}
