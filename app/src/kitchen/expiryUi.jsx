// Epic 4 pieces shared by Home, the kitchen screen and the Expiry tracker:
// the "Use these soon" grid (F33) and the Expired section (F32).
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { friendlyError } from '../auth/errors';
import { ErrorAlert } from '../components/ui';
import { groupItems, takeOut, undoRemoval } from '../lib/items';
import { splitByState, leadOverrides, leadDaysFor } from '../lib/expiry';
import { formatAmount, LEVEL_LABEL } from '../lib/units';
import { ExpiryBadge, OwnerBadge, dateLine } from './itemUi';
import { plural, CheckGlyph } from './kitchenUi';

const groupsOf = (list) => groupItems(list).sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
export const itemHref = (g) => `/kitchen/items/${encodeURIComponent(g.key)}`;
const amountText = (g) => (g.mode === 'level' ? LEVEL_LABEL[g.level] : formatAmount({ mode: 'amount', amount: g.total, unit: g.unit, noun: g.noun }));

// Items split by state and grouped (batches of the same item together).
// An item with one expired batch and one fresh batch shows up in both places.
export function useExpiryGroups(items) {
  const { profile } = useAuth();
  const overrides = leadOverrides(profile);
  return useMemo(() => {
    const s = splitByState(items || [], overrides);
    return {
      expired: groupsOf(s.expired),
      soon: groupsOf(s.soon),
      fresh: groupsOf(s.fresh),
      none: groupsOf(s.none),
      // The normal stock view: everything that hasn't expired (FR4.3).
      inStock: groupItems([...s.soon, ...s.fresh, ...s.none]),
      overrides
    };
  }, [items, overrides]);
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

// F32: items past their date, kept until someone marks them wasted or removes
// them. Nothing here is deleted automatically.
export function ExpiredSection({ groups, kitchen, members, shared, compact = false }) {
  const { user, profile } = useAuth();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  if (!groups.length && !done) return null;

  const waste = async (list, label) => {
    setBusy(label); setError(null);
    try {
      const entries = [];
      // Only the expired batches go; fresh batches of the same item stay.
      for (const g of list) entries.push(...await takeOut(kitchen, user, profile, g.batches, 'wasted'));
      setDone({ text: `Marked ${label} as wasted.`, entries });
    } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };
  const undo = async () => {
    setBusy('undo');
    try { await undoRemoval(kitchen, user, profile, done.entries); setDone(null); } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };

  return (
    <section id="expired" aria-labelledby="expired-h" className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12, border: '2px solid #FFE3E1' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 id="expired-h" className="h2" style={{ fontSize: compact ? 24 : 28, display: 'flex', alignItems: 'center', gap: 10, color: '#8E2C26' }}>
          <WarnGlyph />Expired{groups.length ? ` · ${plural(groups.length, 'item')}` : ''}
        </h2>
        {groups.length > 1 && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => waste(groups, `all ${groups.length} expired items`)}>
            {busy && busy.startsWith('all') ? <span className="spinner" /> : 'Mark all as wasted'}
          </button>
        )}
      </div>
      {groups.length > 0 && <p className="small" style={{ margin: 0, fontSize: 14 }}>These are past their date and aren't counted as in stock. They stay here until you deal with them.</p>}
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {done && (
        <div role="status" className="undo-bar">
          <span><CheckGlyph size={16} /> {done.text}</span>
          <button type="button" className="link-btn" onClick={undo} disabled={!!busy}>{busy === 'undo' ? 'Putting it back…' : 'Undo'}</button>
        </div>
      )}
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
            {busy === g.name ? <span className="spinner" /> : 'Mark wasted'}
          </button>
        </div>
      ))}
    </section>
  );
}
