// Epic 6: Shopping list (F41–F47). The kitchen's shared list and a private
// personal list; in-stock warning when adding; staples added by themselves;
// suggestions with reasons; check off while shopping (works offline) and
// add the basket to the kitchen in one tap; rough PKR estimate.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppLayout } from '../components/Layouts';
import { ErrorAlert } from '../components/ui';
import { useAuth } from '../auth/AuthProvider';
import { friendlyError } from '../auth/errors';
import { useKitchens } from '../kitchen/KitchenProvider';
import { useItems } from '../kitchen/itemUi';
import { plural, PlusGlyph, CheckGlyph, CloseGlyph, Svg } from '../kitchen/kitchenUi';
import { useList, useStock, useRemoved, useStapleSync } from '../kitchen/groceryUi';
import { CATALOG, nameKey, searchCatalog } from '../lib/catalog';
import { todayISO } from '../lib/dates';
import { formatAmount, toBase, LEVEL_LABEL } from '../lib/units';
import { onHand, suggestions, estimate, formatPKR, sortList } from '../lib/grocery.js';
import { addToList, updateEntry, setChecked, removeEntry, addBasketToKitchen, clearChecked } from '../lib/groceryStore';

const StarGlyph = ({ on, ...p }) => <Svg sw={2.2} size={20} {...p}><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" fill={on ? 'currentColor' : 'none'} /></Svg>;
const NoteGlyph = (p) => <Svg sw={2.2} size={18} {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></Svg>;
const shortDate = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function ShoppingList() {
  const { user } = useAuth();
  const { active, loading } = useKitchens();
  const [tab, setTab] = useState('kitchen');
  const showKitchen = !!active && tab === 'kitchen';
  const scope = loading ? null : showKitchen ? { kind: 'kitchen', id: active.id } : { kind: 'personal', id: user.uid };

  return (
    <AppLayout>
      <h1 className="title">Shopping list</h1>
      {active && (
        <div className="seg" role="tablist" aria-label="Which list" style={{ marginTop: 16, maxWidth: 520 }}>
          <button type="button" role="tab" aria-checked={tab === 'kitchen'} aria-selected={tab === 'kitchen'} onClick={() => setTab('kitchen')}>{active.name}{active.type === 'shared' ? ' · shared' : ''}</button>
          <button type="button" role="tab" aria-checked={tab === 'mine'} aria-selected={tab === 'mine'} onClick={() => setTab('mine')}>My list · private</button>
        </div>
      )}
      {scope && <ListBody key={scope.kind + scope.id} scope={scope} kitchen={active} />}
    </AppLayout>
  );
}

function ListBody({ scope, kitchen }) {
  const { user, profile } = useAuth();
  const list = useList(scope);
  const kitchenList = useList(kitchen ? { kind: 'kitchen', id: kitchen.id } : null);
  const items = useItems(kitchen ? kitchen.id : null);
  const stock = useStock(kitchen ? kitchen.id : null);
  const removed = useRemoved(kitchen ? kitchen.id : null);
  useStapleSync(kitchen, items, stock, kitchenList);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [done, setDone] = useState(null);

  const sorted = useMemo(() => sortList(list || []), [list]);
  const toBuy = sorted.filter((e) => !e.checked);
  const basket = sorted.filter((e) => e.checked);
  const est = useMemo(() => estimate(toBuy, CATALOG), [toBuy]);
  const ideas = useMemo(() => (items && stock && removed && list
    ? suggestions({ items, stock, removed, list, catalog: CATALOG, today: todayISO() }) : []), [items, stock, removed, list]);

  if (!list) return <div role="status" aria-label="Loading" style={{ padding: 48, display: 'flex', justifyContent: 'center' }}><span className="spinner" /></div>;

  const run = async (label, fn) => {
    setBusy(label); setError(null); setDone(null);
    try { await fn(); } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };
  const add = (fields) => addToList(scope, user, profile, fields);

  return (
    <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <p className="lead" style={{ margin: 0 }}>
        {scope.kind === 'kitchen'
          ? `Everyone in ${kitchen.name} sees this list. `
          : 'Only you can see this list. '}
        {toBuy.length ? `${plural(toBuy.length, 'thing')} to buy` : 'Nothing to buy yet'}{basket.length ? `, ${basket.length} in the basket` : ''}.
      </p>

      <AddBar scope={scope} kitchen={kitchen} items={items} list={list} onAdd={add} />
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {done && <div className="undo-bar" role="status"><span><CheckGlyph size={16} /> {done}</span></div>}

      <div className="card-row" style={{ marginTop: 0, alignItems: 'flex-start' }}>
        <section aria-labelledby="buy-h" className="card" style={{ flex: '1 1 460px', minWidth: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 id="buy-h" className="h2" style={{ fontSize: 24 }}>To buy{toBuy.length ? ` · ${toBuy.length}` : ''}</h2>
          {toBuy.length === 0 && <p className="small" style={{ margin: 0, fontSize: 15 }}>Add things above, or tap a suggestion.</p>}
          {toBuy.map((e) => <Row key={e.id} e={e} scope={scope} onError={setError} />)}
          {toBuy.length > 0 && (
            <p className="small" style={{ margin: '8px 0 0', fontSize: 14 }}>
              <strong>Estimate: {est.priced ? `about ${formatPKR(est.min)}–${formatPKR(est.max).replace('Rs ', '')}` : 'no prices yet'}</strong>
              {' '}· rough Pakistani shop prices, not exact{est.unpriced ? ` · ${plural(est.unpriced, 'item')} without a price` : ''}.
            </p>
          )}
        </section>

        <div style={{ flex: '1 1 340px', minWidth: 0, maxWidth: 460, display: 'flex', flexDirection: 'column', gap: 24 }}>
          <section aria-labelledby="basket-h" className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 id="basket-h" className="h2" style={{ fontSize: 24 }}>In the basket{basket.length ? ` · ${basket.length}` : ''}</h2>
            {basket.length === 0 && <p className="small" style={{ margin: 0, fontSize: 15 }}>Tick things off as you shop. It works without signal too.</p>}
            {basket.map((e) => <Row key={e.id} e={e} scope={scope} onError={setError} />)}
            {basket.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                {kitchen && (
                  <button type="button" className="btn btn-primary btn-sm" disabled={!!busy}
                    onClick={() => run('stock', async () => { await addBasketToKitchen(kitchen, user, profile, scope, basket); setDone(`Added ${plural(basket.length, 'item')} to ${kitchen.name}.`); })}>
                    {busy === 'stock' ? <span className="spinner" /> : `Add ${basket.length} to ${kitchen.name}`}
                  </button>
                )}
                <button type="button" className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => run('clear', () => clearChecked(scope, basket))}>Remove from list</button>
              </div>
            )}
          </section>

          {kitchen && (
            <section aria-labelledby="ideas-h" className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 id="ideas-h" className="h2" style={{ fontSize: 24 }}>Suggestions</h2>
              <p className="small" style={{ margin: 0, fontSize: 14 }}>From {kitchen.name}: running low, finished or expired.</p>
              {ideas.length === 0 && <p className="small" style={{ margin: 0, fontSize: 15 }}>Nothing to suggest right now.</p>}
              {ideas.slice(0, 12).map((s) => (
                <div key={s.nameKey} className="inv-row" style={{ gap: 10 }}>
                  <span style={{ flex: '1 1 160px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: 16, fontWeight: 800 }}>{s.name}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: s.kind === 'expired' ? '#8E2C26' : 'var(--muted)' }}>{s.reason}{s.expiry ? ` ${shortDate(s.expiry)}` : ''}</span>
                  </span>
                  <button type="button" className="pill" aria-label={`Add ${s.name} to the list`} onClick={() => add({ name: s.name, catalogId: s.catalogId, auto: 'suggestion', reason: s.reason })}><PlusGlyph size={16} /> Add</button>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

// The unit to type a catalogue item's amount in: kg for g items, L for ml items.
const unitFor = (c) => (c.unit === 'g' ? 'kg' : c.unit === 'ml' ? 'l' : 'pieces');

// F42: warn before adding something that's already in stock.
function AddBar({ scope, kitchen, items, list, onAdd }) {
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('pieces');
  const [unitTouched, setUnitTouched] = useState(false); // picked by hand, so don't guess
  const [warn, setWarn] = useState(null);
  const matches = useMemo(() => (name.trim().length >= 2 ? searchCatalog(name).slice(0, 6) : []), [name]);

  const fields = () => {
    const c = CATALOG.find((x) => nameKey(x.name) === nameKey(name));
    const f = { name: c ? c.name : name.trim(), catalogId: c ? c.id : null };
    if (qty !== '' && Number(qty) > 0) { const b = toBase(Number(qty), unit); f.amount = b.amount; f.unit = b.unit; }
    return f;
  };
  const reset = () => { setName(''); setQty(''); setWarn(null); setUnit('pieces'); setUnitTouched(false); };
  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const nk = nameKey(name);
    const already = (list || []).find((x) => !x.checked && x.nameKey === nk);
    const have = kitchen && items ? onHand(nk, items, todayISO()) : null;
    if (already || have) { setWarn({ already, have }); return; }
    onAdd(fields()); reset();
  };
  const pick = (c) => { setName(c.name); setUnit(unitFor(c)); setUnitTouched(false); };

  return (
    <section aria-labelledby="add-h" className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 id="add-h" className="sr-only">Add to the list</h2>
      <form onSubmit={submit} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: '1 1 240px' }}>
          <label className="label" htmlFor="g-name">Add to {scope.kind === 'kitchen' ? 'the kitchen list' : 'my list'}</label>
          <input id="g-name" className="input" value={name} autoComplete="off" placeholder="e.g. Milk, atta, eggs"
            onChange={(e) => {
              setName(e.target.value); setWarn(null);
              // Typed "Onions" without picking a suggestion: switch to the catalogue's
              // unit (kg), so "1500" isn't saved as 1500 pieces. Not if the unit was picked by hand.
              const c = CATALOG.find((x) => nameKey(x.name) === nameKey(e.target.value));
              if (c && !unitTouched) setUnit(unitFor(c));
            }} />
        </div>
        <div className="field" style={{ flex: '0 0 96px' }}>
          <label className="label" htmlFor="g-qty">Amount</label>
          <input id="g-qty" className="input" inputMode="decimal" value={qty} placeholder="Any" onChange={(e) => setQty(e.target.value)} />
        </div>
        <div className="field" style={{ flex: '0 0 110px' }}>
          <label className="label" htmlFor="g-unit">Unit</label>
          <select id="g-unit" className="input" value={unit} onChange={(e) => { setUnit(e.target.value); setUnitTouched(true); }}>
            {['pieces', 'g', 'kg', 'ml', 'l'].map((u) => <option key={u} value={u}>{u === 'l' ? 'L' : u}</option>)}
          </select>
        </div>
        <button type="submit" className="btn btn-primary" style={{ height: 56 }} disabled={!name.trim()}><PlusGlyph size={18} /> Add</button>
      </form>
      {matches.length > 0 && nameKey(matches[0].name) !== nameKey(name) && (
        <div className="pill-group" aria-label="Suggestions">
          {matches.map((c) => <button key={c.id} type="button" className="pill" style={{ height: 40 }} onClick={() => pick(c)}>{c.name}</button>)}
        </div>
      )}
      {warn && (
        <div className="alert alert-info" role="alert" style={{ flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 260px' }}>
            {warn.already && <><strong>{warn.already.name}</strong> is already on this list. </>}
            {warn.have && (
              <>You already have <strong>{warn.have.mode === 'level' ? `${LEVEL_LABEL[warn.have.level] || 'some'} ${warn.have.name}` : `${warn.have.amountText} of ${warn.have.name}`}</strong>
                {warn.have.expiry ? ` (${warn.have.dateType === 'use-by' ? 'use by' : 'best before'} ${shortDate(warn.have.expiry)})` : ''} in {kitchen.name}. </>
            )}
            Add it anyway?
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { onAdd(fields()); reset(); }}>Add anyway</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={reset}>Cancel</button>
          </span>
        </div>
      )}
    </section>
  );
}

// One entry: tick, name, amount, note, priority, remove (F41, F46).
function Row({ e, scope, onError }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(e.note || '');
  const save = (p) => p.catch((err) => onError(friendlyError(err)));
  const amount = e.amount ? formatAmount({ mode: 'amount', amount: e.amount, unit: e.unit }) : null;
  return (
    <div className="inv-row" style={{ gap: 10, alignItems: 'flex-start', background: e.priority && !e.checked ? '#FFF9E6' : undefined }}>
      <button type="button" role="checkbox" aria-checked={!!e.checked} aria-label={`${e.checked ? 'Untick' : 'Tick off'} ${e.name}`}
        onClick={() => save(setChecked(scope, user, e, !e.checked))}
        style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 14, border: '2px solid var(--cocoa)', background: e.checked ? 'var(--mint)' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        {e.checked && <CheckGlyph size={20} />}
      </button>
      <span style={{ flex: '1 1 160px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 2 }}>
        <span style={{ fontSize: 16, fontWeight: 800, textDecoration: e.checked ? 'line-through' : 'none' }}>
          {e.name}{amount && <span style={{ fontWeight: 700, color: 'var(--muted)' }}> · {amount}</span>}
          {e.priority && <span className="badge" style={{ marginLeft: 8, background: '#FFF3C4', color: '#5C4300', fontSize: 12 }}>Priority</span>}
        </span>
        {(e.reason || (scope.kind === 'kitchen' && e.addedByName)) && (
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
            {e.reason || ''}{e.reason && scope.kind === 'kitchen' ? ' · ' : ''}{scope.kind === 'kitchen' ? `added by ${e.addedBy === user.uid ? 'you' : e.addedByName}` : ''}
          </span>
        )}
        {e.note && !editing && <span style={{ fontSize: 14 }}>“{e.note}”</span>}
        {editing && (
          <form onSubmit={(ev) => { ev.preventDefault(); save(updateEntry(scope, e.id, { note: note.slice(0, 200) })); setEditing(false); }} style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <label htmlFor={`n-${e.id}`} className="sr-only">Note for {e.name}</label>
            <input id={`n-${e.id}`} className="input" style={{ height: 44 }} autoFocus value={note} maxLength={200} placeholder="e.g. the big pack, Olper's" onChange={(ev) => setNote(ev.target.value)} />
            <button type="submit" className="btn btn-secondary btn-sm">Save</button>
          </form>
        )}
      </span>
      {!e.checked && (
        <>
          <button type="button" className="icon-btn" aria-pressed={!!e.priority} aria-label={`Priority: ${e.name}`} title="Priority"
            onClick={() => save(updateEntry(scope, e.id, { priority: !e.priority }))} style={{ color: e.priority ? '#B07A00' : 'var(--muted)' }}><StarGlyph on={e.priority} /></button>
          <button type="button" className="icon-btn" aria-label={`Note for ${e.name}`} title="Note" onClick={() => setEditing((v) => !v)}><NoteGlyph /></button>
        </>
      )}
      <button type="button" className="icon-btn" aria-label={`Remove ${e.name} from the list`} title="Remove" onClick={() => save(removeEntry(scope, e.id))}><CloseGlyph size={18} /></button>
    </div>
  );
}

export const ShoppingLink = () => <Link to="/shopping">Shopping list</Link>;
