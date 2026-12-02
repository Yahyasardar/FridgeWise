// Epic 4: Expiry tracker. Everything in the kitchen by how soon it expires:
// Expired (F32), Use these soon (F33), Later, and No date (F30).
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useKitchens } from '../kitchen/KitchenProvider';
import { KitchenLayout } from '../kitchen/KitchenLayout';
import { useItems, useMembers, ExpiryBadge, OwnerBadge, dateLine } from '../kitchen/itemUi';
import { useExpiryGroups, SoonGrid, ExpiredSection, itemHref } from '../kitchen/expiryUi';
import { ReminderBar } from '../kitchen/ReminderBar';
import { plural } from '../kitchen/kitchenUi';
import { leadDaysFor } from '../lib/expiry';
import { CATEGORIES } from '../lib/catalog';
import { WithKitchen } from './KitchenPages';

export function ExpiryTracker() {
  return <WithKitchen><KitchenLayout tab="expiry"><Body /></KitchenLayout></WithKitchen>;
}

function Body() {
  const { active } = useKitchens();
  const items = useItems(active.id);
  const members = useMembers(active.id);
  const ex = useExpiryGroups(items, active);
  const shared = active.type === 'shared';
  const { hash } = useLocation();

  // "/kitchen/expiry#expired" from Home: jump to that section once it's drawn.
  useEffect(() => {
    if (!items || !hash) return;
    const el = document.getElementById(hash.slice(1));
    if (el) el.scrollIntoView({ block: 'start' });
  }, [items, hash]);

  if (!items) return <div role="status" aria-label="Loading" style={{ padding: 48, display: 'flex', justifyContent: 'center' }}><span className="spinner" /></div>;

  const total = ex.expired.length + ex.soon.length + ex.fresh.length + ex.none.length;
  return (
    <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div>
        <h1 className="h2" style={{ fontSize: 32 }}>Expiry tracker</h1>
        <p className="lead" style={{ margin: '6px 0 0' }}>
          {total === 0 ? <>Nothing in {active.name} yet. <Link to="/kitchen/add">Add an item</Link>.</>
            : [ex.expired.length && `${ex.expired.length} expired`, `${ex.soon.length} to use soon`, `${ex.fresh.length} later`, ex.none.length && `${ex.none.length} with no date`].filter(Boolean).join(' · ')}
        </p>
      </div>

      <ReminderBar kitchen={active} items={items} />

      <ExpiredSection groups={ex.expired} kitchen={active} members={members} shared={shared} />

      <section aria-labelledby="soon-h" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 id="soon-h" className="h2">Use these soon</h2>
        {ex.soon.length === 0
          ? <p className="small" style={{ margin: 0, fontSize: 15 }}>Nothing is inside its reminder window.</p>
          : <SoonGrid groups={ex.soon} members={members} shared={shared} overrides={ex.overrides} />}
      </section>

      <DateList id="later" title="Later" empty="Nothing else with a date." groups={ex.fresh} members={members} shared={shared} />
      <DateList id="nodate" title="No date" empty="Everything has a date." groups={ex.none} members={members} shared={shared}
        hint="Tracked as normal, with no reminders." />

      <Windows overrides={ex.overrides} />
    </div>
  );
}

function DateList({ id, title, hint, empty, groups, members, shared }) {
  return (
    <section aria-labelledby={`${id}-h`} className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 id={`${id}-h`} className="h2" style={{ fontSize: 24 }}>{title}{groups.length ? ` · ${groups.length}` : ''}</h2>
      {hint && <p className="small" style={{ margin: 0, fontSize: 14 }}>{hint}</p>}
      {groups.length === 0 && <p className="small" style={{ margin: 0, fontSize: 15 }}>{empty}</p>}
      {groups.map((g) => (
        <Link key={g.key} to={itemHref(g)} className="inv-row">
          <span style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 16, fontWeight: 800 }}>{g.name}</span>
            <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>{g.location} · {dateLine(g.first)}</span>
          </span>
          {shared && <OwnerBadge item={g.first} members={members} />}
          <ExpiryBadge expiry={g.expiry} wide />
        </Link>
      ))}
    </section>
  );
}

// How early each category counts as "use soon" (SRS FR5.1). Each person can
// change these in Settings > Reminders (Epic 5, F38).
function Windows({ overrides }) {
  const by = {};
  for (const c of CATEGORIES) {
    const d = leadDaysFor(c, overrides);
    (by[d] = by[d] || []).push(c);
  }
  const days = Object.keys(by).map(Number).sort((a, b) => a - b);
  return (
    <section aria-labelledby="win-h" className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 id="win-h" className="h2" style={{ fontSize: 22 }}>When things count as "use soon"</h2>
      {days.map((d) => (
        <p key={d} style={{ margin: 0, fontSize: 15 }}>
          <strong>{d === 0 ? 'On the day' : `${plural(d, 'day')} before`}:</strong> {by[d].join(', ')}
        </p>
      ))}
    </section>
  );
}
