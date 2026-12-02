// Epic 4 pieces shared by Home, the kitchen screen and the Expiry tracker:
// the "Use these soon" grid (F33), expired items going to the waste log by
// themselves, and the Expired section (F32) for the few that don't.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { friendlyError } from '../auth/errors';
import { ErrorAlert } from '../components/ui';
import { groupItems, takeOut, wasteExpired } from '../lib/items';
import { splitByState, leadOverrides, leadDaysFor, autoWasteDue } from '../lib/expiry';
import { formatAmount, LEVEL_LABEL } from '../lib/units';
import { ExpiryBadge, OwnerBadge, dateLine } from './itemUi';
import { plural, CheckGlyph } from './kitchenUi';

const groupsOf = (list) => groupItems(list).sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
export const itemHref = (g) => `/kitchen/items/${encodeURIComponent(g.key)}`;
const amountText = (g) => (g.mode === 'level' ? LEVEL_LABEL[g.level] : formatAmount({ mode: 'amount', amount: g.total, unit: g.unit, noun: g.noun }));

// What went to the waste log by itself while the app was open, per kitchen,
// so the note can say so on whichever screen is showing.
const tried = new Set();            // batch ids already sent this session
const moved = new Map();            // kitchenId -> [names]
const movedListeners = new Set();
const emitMoved = () => { for (const l of movedListeners) l(); };
const subscribeMoved = (fn) => { movedListeners.add(fn); return () => movedListeners.delete(fn); };
const EMPTY = [];
export const useAutoWasted = (kitchenId) => useSyncExternalStore(subscribeMoved, () => moved.get(kitchenId) || EMPTY);
const touchedOf = (b) => (b.updatedAt && typeof b.updatedAt.toDate === 'function' ? b.updatedAt.toDate() : null);

// Items split by state and grouped (batches of the same item together).
// An item with one expired batch and one fresh batch shows up in both places.
// With `kitchen`, expired batches that went off while in the kitchen are
// moved to the waste log straight away; `expired` then only holds the ones
// someone added, put back or edited after their date.
export function useExpiryGroups(items, kitchen) {
  const { user, profile } = useAuth();
  const overrides = leadOverrides(profile);
  const s = useMemo(() => splitByState(items || [], overrides), [items, overrides]);
  const due = useMemo(() => (kitchen ? s.expired.filter((b) => autoWasteDue(b, touchedOf(b))) : []), [s, kitchen]);

  useEffect(() => {
    if (!kitchen || !user) return;
    for (const b of due) {
      if (tried.has(b.id)) continue;
      tried.add(b.id);
      wasteExpired(kitchen, user, profile, b).then(() => {
        moved.set(kitchen.id, [...(moved.get(kitchen.id) || []), b.name]);
        emitMoved();
      }).catch(() => { /* another phone in the kitchen got there first */ });
    }
  }, [due, kitchen, user, profile]);

  return useMemo(() => {
    const kept = due.length ? s.expired.filter((b) => !due.includes(b)) : s.expired;
    return {
      expired: groupsOf(kept),
      soon: groupsOf(s.soon),
      fresh: groupsOf(s.fresh),
      none: groupsOf(s.none),
      // The normal stock view: everything that hasn't expired (FR4.3).
      inStock: groupItems([...s.soon, ...s.fresh, ...s.none]),
      overrides
    };
  }, [s, due, overrides]);
}

// "Moved 3 expired items to the waste log", with a way to check or put back.
export function AutoWastedNote({ kitchen }) {
  const names = useAutoWasted(kitchen.id);
  if (!names.length) return null;
  const unique = [...new Set(names)];
  const list = unique.length <= 3 ? unique.join(', ') : `${unique.slice(0, 3).join(', ')} and ${unique.length - 3} more`;
  return (
    <p role="status" className="note" style={{ margin: 0, background: 'var(--error-tint)', color: '#B0001F', fontWeight: 700, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      <span><CheckGlyph size={16} /> {list} went past {unique.length === 1 ? 'its' : 'their'} date, so {unique.length === 1 ? 'it was' : 'they were'} moved to the waste log.</span>
      <Link to="/kitchen/removed" style={{ color: 'inherit' }}>Still have {unique.length === 1 ? 'it' : 'one'}? Put it back</Link>
    </p>
  );
}

export function SoonGrid({ groups, members, shared, limit, overrides }) {
  const list = limit ? groups.slice(0, limit) : groups;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
      {list.map((g) => (
        <Link key={g.key} to={itemHref(g)} className="soon-card" aria-label={`${g.name}, ${dateLine(g.first)}`}>
          <ExpiryBadge expiry={g.expiry} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 17, fontWeight: 800 }}>{g.name}</span>
            <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>{amountText(g)} · {g.location}</span>
            {overrides !== undefined && <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>Reminder window: {plural(leadDaysFor(g.category, overrides), 'day')}</span>}
          </span>
          {shared && <OwnerBadge item={g.first} members={members} />}
        </Link>
      ))}
    </div>
  );
}

const WarnGlyph = () => (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4" /><path d="M12 17h.01" />
  </svg>
);

// F32: expired items that didn't go to the waste log by themselves, because
// someone added, put back or edited them after their date. They stay here
// until someone throws them out (or uses them from the item screen).
export function ExpiredSection({ groups, kitchen, members, shared, compact = false }) {
  const { user, profile } = useAuth();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  if (!groups.length && !done) return <AutoWastedNote kitchen={kitchen} />;

  const waste = async (list, label) => {
    setBusy(label); setError(null);
    try {
      // Only the expired batches go; fresh batches of the same item stay.
      for (const g of list) await takeOut(kitchen, user, profile, g.batches, 'wasted');
      setDone(`Threw out ${label}.`);
    } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };

  return (
    <section id="expired" aria-labelledby="expired-h" className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12, border: '2px solid #E8002D' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 id="expired-h" className="h2" style={{ fontSize: compact ? 24 : 28, display: 'flex', alignItems: 'center', gap: 10, color: '#B0001F' }}>
          <WarnGlyph />Expired{groups.length ? ` · ${plural(groups.length, 'item')}` : ''}
        </h2>
        {groups.length > 1 && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => waste(groups, `all ${groups.length} expired items`)}>
            {busy && busy.startsWith('all') ? <span className="spinner" /> : 'Throw all out'}
          </button>
        )}
      </div>
      {groups.length > 0 && <p className="small" style={{ margin: 0, fontSize: 14 }}>These were added, put back or edited after their date, so they weren't thrown out by themselves. They aren't counted as in stock.</p>}
      <AutoWastedNote kitchen={kitchen} />
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {done && <p role="status" className="small" style={{ margin: 0, fontSize: 14, fontWeight: 700 }}><CheckGlyph size={16} /> {done} <Link to="/kitchen/removed">Recently removed</Link></p>}
      {groups.map((g) => (
        <div key={g.key} className="inv-row" style={{ background: 'var(--error-tint)' }}>
          <Link to={itemHref(g)} style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, textDecoration: 'none' }}>
            <span style={{ fontSize: 16, fontWeight: 800 }}>{g.name}</span>
            <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>
              {amountText(g)} · {g.location} · {dateLine(g.first)}{g.batches.length > 1 ? ` · ${plural(g.batches.length, 'batch', 'batches')}` : ''}
            </span>
          </Link>
          {shared && <OwnerBadge item={g.first} members={members} />}
          <ExpiryBadge expiry={g.expiry} wide />
          <button type="button" className="pill" style={{ fontWeight: 800, fontSize: 14 }} disabled={!!busy} onClick={() => waste([g], g.name)}>
            {busy === g.name ? <span className="spinner" /> : 'Throw out'}
          </button>
        </div>
      ))}
    </section>
  );
}
