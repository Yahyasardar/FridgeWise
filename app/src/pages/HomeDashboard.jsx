// Home, once you have a kitchen: a quick overview with the most urgent things
// first (FR3.17: expiring soon first; the full inventory is one tap away).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useKitchens } from '../kitchen/KitchenProvider';
import { watchActivity } from '../lib/kitchens';
import { groupItems } from '../lib/items';
import { useItems, useMembers } from '../kitchen/itemUi';
import { useExpiryGroups, SoonGrid, AutoWastedNote } from '../kitchen/expiryUi';
import { ReminderBar } from '../kitchen/ReminderBar';
import { useList, useStock, useStapleSync } from '../kitchen/groceryUi';
import { lowState, byNameKey } from '../lib/grocery.js';
import { CATALOG } from '../lib/catalog';
import { todayISO } from '../lib/dates';
import { KitchenTile, kitchenMeta, Avatar, plural, toDate, timeAgo, PlusGlyph, UserPlusGlyph, Svg } from '../kitchen/kitchenUi';

const ListGlyph = (p) => <Svg sw={2.2} size={18} {...p}><path d="M9 6h11" /><path d="M9 12h11" /><path d="M9 18h11" /><path d="M4 6h.01" /><path d="M4 12h.01" /><path d="M4 18h.01" /></Svg>;
const ClockGlyph = (p) => <Svg sw={2.2} {...p}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2" /><path d="M10 2h4" /></Svg>;

function ShoppingCard({ kitchen, items }) {
  const list = useList({ kind: 'kitchen', id: kitchen.id });
  const stock = useStock(kitchen.id);
  useStapleSync(kitchen, items, stock, list);
  const toBuy = (list || []).filter((e) => !e.checked);
  const low = useMemo(() => {
    if (!items) return 0;
    const fresh = items.filter((b) => !b.expiry || b.expiry >= todayISO());
    const settings = new Map((stock || []).map((s) => [s.nameKey, s]));
    let n = 0;
    for (const [nk, batches] of byNameKey(fresh)) if (lowState(batches, nk, CATALOG, settings.get(nk)) === 'low') n += 1;
    return n;
  }, [items, stock]);
  if (!list) return null;
  return (
    <Link to="/shopping" className="card" style={{ marginTop: 16, padding: 18, display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none' }}>
      <span aria-hidden="true" style={{ width: 48, height: 48, borderRadius: 16, background: 'var(--mint-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ListGlyph /></span>
      <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
        <span style={{ fontSize: 17, fontWeight: 800 }}>Shopping list</span>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--muted)' }}>
          {toBuy.length ? `${plural(toBuy.length, 'thing')} to buy` : 'Nothing on the list'}{low ? ` · ${low} running low` : ''}
        </span>
      </span>
    </Link>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function HomeDashboard() {
  const { user, profile } = useAuth();
  const { active, kitchens, switchTo, canInvite } = useKitchens();
  const navigate = useNavigate();
  // Opening another kitchen makes it the current one, like the switcher.
  const open = async (k) => { if (k.id !== active.id) await switchTo(k.id); navigate('/kitchen'); };
  const items = useItems(active.id);
  const members = useMembers(active.id);
  const [recent, setRecent] = useState(null);
  useEffect(() => watchActivity(active.id, (list) => setRecent(list.filter((e) => e.type === 'item-added').slice(0, 4)), () => setRecent([]), 30), [active.id]);

  const first = ((profile && profile.name) || user.displayName || 'Chef').split(' ')[0];
  const groups = useMemo(() => groupItems(items || []), [items]);
  // Epic 4: inside each category's reminder window (F33); expired ones are counted separately (F32).
  const ex = useExpiryGroups(items, active);
  const soon = ex.soon;
  const expired = ex.expired.length;
  const shared = active.type === 'shared';

  return (
    <>
      <h1 className="title">{greeting()}, {first}!</h1>
      <p className="lead">
        {!items ? 'Checking your kitchen…'
          : soon.length ? `${plural(soon.length, 'thing')} to use soon${expired ? `, and ${expired} already past ${expired === 1 ? 'its' : 'their'} date` : ''}.`
            : expired ? `${plural(expired, 'thing')} already past ${expired === 1 ? 'its' : 'their'} date.`
              : groups.length ? 'Nothing is about to expire. Nice.' : 'Your kitchen is empty. Add what you have to get started.'}
      </p>

      {/* Epic 5: today's reminders, with snooze and dismiss (F34, F39). */}
      <div style={{ marginTop: 20 }}><ReminderBar kitchen={active} items={items} /></div>

      {/* Epic 6: grocery list one tap away (FR3.17 / F28), and staples kept on it (F44). */}
      <ShoppingCard kitchen={active} items={items} />

      <section aria-labelledby="home-kitchens" style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 id="home-kitchens" className="feed-day" style={{ margin: 0 }}>{kitchens.length > 1 ? `Your kitchens (${kitchens.length})` : 'Your kitchen'}</h2>
        {[active, ...kitchens.filter((k) => k.id !== active.id)].map((k) => {
          const current = k.id === active.id;
          return (
            <div key={k.id} className="card" style={{ padding: 20, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, outline: current && kitchens.length > 1 ? '2px solid var(--coral)' : 'none' }}>
              <KitchenTile kitchen={k} size={current ? 'xl' : 'lg'} />
              <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                <h3 className="h2" style={{ fontSize: current ? 26 : 22, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {k.name}{current && kitchens.length > 1 && <span className="badge" style={{ background: 'var(--coral-tint)', fontFamily: 'Nunito, sans-serif' }}>Current</span>}
                </h3>
                <p className="small" style={{ margin: '4px 0 0', fontSize: 15 }}>{kitchenMeta(k, user.uid)}{current && items ? ` · ${plural(groups.length, 'item')}` : ''}</p>
              </div>
              <button type="button" className={'btn btn-sm ' + (current ? 'btn-primary' : 'btn-secondary')} onClick={() => open(k)}>Open kitchen</button>
            </div>
          );
        })}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          <Link to="/kitchen/new" style={{ fontSize: 14 }}>Create a kitchen</Link>
          <Link to="/kitchen/join" style={{ fontSize: 14 }}>Join with a code</Link>
          <Link to="/kitchen/removed" style={{ fontSize: 14 }}>Recently removed</Link>
        </div>
      </section>

      <div style={{ marginTop: 20, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Link to="/kitchen/add" className="pill" style={{ textDecoration: 'none', fontWeight: 800 }}><PlusGlyph size={16} /> Add item</Link>
        <Link to="/kitchen/add/quick" className="pill" style={{ textDecoration: 'none', fontWeight: 800 }}><ListGlyph /> Add lots at once</Link>
        {canInvite && <Link to="/kitchen/members?invite=1" className="pill" style={{ textDecoration: 'none', fontWeight: 800 }}><UserPlusGlyph size={16} /> Invite</Link>}
      </div>

      <section aria-labelledby="home-soon" style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 id="home-soon" className="h2" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span aria-hidden="true" className="ktile sm" style={{ background: 'var(--coral-tint)' }}><ClockGlyph /></span>Use these soon{kitchens.length > 1 ? ` in ${active.name}` : ''}
        </h2>
        <AutoWastedNote kitchen={active} />
        {items && soon.length === 0 && <p className="small" style={{ margin: 0, fontSize: 15 }}>Nothing is about to expire.</p>}
        {soon.length > 0 && <SoonGrid groups={soon} members={members} shared={shared} limit={8} />}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {soon.length > 8 && <Link to="/kitchen/expiry" style={{ fontSize: 14 }}>See all {soon.length} to use soon</Link>}
          {expired > 0 && <Link to="/kitchen/expiry#expired" style={{ fontSize: 14, color: '#8E2C26' }}>{plural(expired, 'item')} kept past {expired === 1 ? 'its' : 'their'} date</Link>}
        </div>
      </section>

      <section aria-labelledby="home-recent" className="card" style={{ marginTop: 32, padding: 24, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 id="home-recent" className="h2" style={{ fontSize: 24, marginBottom: 8 }}>Recently added</h2>
        {recent && recent.length === 0 && <p className="small" style={{ margin: 0, fontSize: 15 }}>Nothing added yet. <Link to="/kitchen/add">Add your first item</Link>.</p>}
        {(recent || []).map((e) => (
          <div key={e.id} className="mrow">
            <Avatar id={e.actorId} name={e.actorName} size="sm" />
            <span style={{ flexGrow: 1, minWidth: 0, fontSize: 15 }}><strong>{e.itemName}</strong>{e.quantity ? `, ${e.quantity}` : ''}{e.location ? ` · ${e.location}` : ''}</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>{e.actorId === user.uid ? 'You' : (e.actorName || '').split(' ')[0]} · {timeAgo(toDate(e.at))}</span>
          </div>
        ))}
      </section>
    </>
  );
}
