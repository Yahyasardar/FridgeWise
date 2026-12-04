// Epic 6 pieces shared by the Shopping list, Home and the item page.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { friendlyError } from '../auth/errors';
import { ErrorAlert } from '../components/ui';
import { CATALOG, nameKey } from '../lib/catalog';
import { todayISO } from '../lib/dates';
import { watchRemoved } from '../lib/items';
import { formatAmount, entryUnit, fromBase, toBase } from '../lib/units';
import { lowState, staplePlan, stockId } from '../lib/grocery.js';
import { watchList, watchStock, saveStock, syncStaples } from '../lib/groceryStore';
import { Switch } from '../pages/ReminderSettings';
import { stockChanged } from '../lib/reminders';

// Each hook keeps the data with the list or kitchen it came from, so right
// after a switch the old kitchen's data is never handed back for the new one.
export function useList(scope) {
  const key = scope ? scope.kind + ':' + scope.id : null;
  const [state, setState] = useState({ key: null, data: null });
  useEffect(() => {
    if (!scope) { setState({ key, data: [] }); return undefined; }
    setState({ key, data: null });
    return watchList(scope, (data) => setState({ key, data }), () => setState({ key, data: [] }));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state.data : (scope ? null : []);
}

export function useStock(kitchenId) {
  const [state, setState] = useState({ key: null, data: null });
  useEffect(() => {
    if (!kitchenId) { setState({ key: kitchenId, data: [] }); return undefined; }
    setState({ key: kitchenId, data: null });
    return watchStock(kitchenId, (data) => setState({ key: kitchenId, data }), () => setState({ key: kitchenId, data: [] }));
  }, [kitchenId]);
  return state.key === kitchenId ? state.data : (kitchenId ? null : []);
}

export function useRemoved(kitchenId) {
  const [state, setState] = useState({ key: null, data: null });
  useEffect(() => {
    if (!kitchenId) { setState({ key: kitchenId, data: [] }); return undefined; }
    setState({ key: kitchenId, data: null });
    return watchRemoved(kitchenId, (data) => setState({ key: kitchenId, data }), () => setState({ key: kitchenId, data: [] }));
  }, [kitchenId]);
  return state.key === kitchenId ? state.data : (kitchenId ? null : []);
}

// F44: keeps low or finished staples on the kitchen list. Runs wherever the
// kitchen's items are open (Home, Shopping list), on any member's device.
export function useStapleSync(kitchen, items, stock, list) {
  const { user, profile } = useAuth();
  useEffect(() => {
    if (!kitchen || !items || !stock || !list) return;
    syncStaples(kitchen, user, profile, staplePlan({ items, stock, list, catalog: CATALOG, today: todayISO() }));
  }, [kitchen, items, stock, list, user, profile]);
}

const sameItem = (it) => (b) => b.nameKey === it.nameKey && (!b.expiry || b.expiry >= todayISO());

// F43 / F44 on the item page: running-low level and "always keep in stock".
export function StockCard({ kitchen, item, items }) {
  const { user, profile } = useAuth();
  const stock = useStock(kitchen.id);
  const nk = item.nameKey || nameKey(item.name);
  const setting = useMemo(() => (stock || []).find((s) => s.id === stockId(nk)) || null, [stock, nk]);
  const batches = useMemo(() => (items || []).filter(sameItem({ nameKey: nk })), [items, nk]);
  const state = lowState(batches, nk, CATALOG, setting);
  const amountItem = item.mode !== 'level';
  const showUnit = amountItem ? entryUnit(Math.max(setting?.lowAt || 0, 1), item.unit) : null;
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setValue(setting && setting.lowAt != null && showUnit ? String(fromBase(setting.lowAt, showUnit)) : '');
  }, [setting && setting.lowAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (changes) => {
    setError(null); setSaved(false);
    try {
      const p = saveStock(kitchen.id, user, profile, { ...item, nameKey: nk }, changes);
      // A new level or staple can make it low right now: alert straight away.
      p.then(() => stockChanged(kitchen, user)).catch(() => {});
      await Promise.race([p, new Promise((r) => setTimeout(r, 3000))]); setSaved(true);
    } catch (err) { setError(friendlyError(err)); }
  };
  const saveLevel = () => {
    const t = String(value).trim();
    if (t === '') return save({ lowAt: null });
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) { setError('Enter a number, or leave it empty for the default.'); return undefined; }
    return save({ lowAt: toBase(n, showUnit).amount, unit: item.unit });
  };
  const c = CATALOG.find((x) => nameKey(x.name) === nk);
  const def = c && c.unit === item.unit && c.amount ? `below ${formatAmount({ mode: 'amount', amount: c.amount * 0.2, unit: c.unit })}` : item.unit === 'pieces' ? 'below 1 piece' : 'when it’s nearly gone';

  return (
    <section aria-labelledby="stock-h" className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 560 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <h2 id="stock-h" className="h2" style={{ fontSize: 22 }}>Stock</h2>
        <span className="badge" style={{ background: state ? '#FF9F0A' : 'var(--mint-tint)', color: state ? '#241400' : '#2B4200', fontSize: 13 }}>
          {state === 'finished' ? 'Finished' : state === 'low' ? 'Running low' : 'In stock'}
        </span>
        {saved && <span className="small" role="status">Saved</span>}
      </div>
      <Switch id="staple" label="Always keep in stock"
        hint="Goes on the kitchen’s shopping list by itself when it runs low or is finished. You also get a low-stock alert."
        checked={!!(setting && setting.staple)} onChange={(v) => save({ staple: v })} />
      {amountItem && (
        <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="low-at" style={{ fontSize: 16, fontWeight: 800 }}>Running low at</label>
          <span className="small" style={{ margin: 0 }}>Leave empty for the default: {def}. When it drops to this, you get a push notification (if low-stock alerts are on in <Link to="/settings/reminders">Reminders</Link>).</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input id="low-at" className="input" inputMode="decimal" style={{ width: 120, height: 48 }} value={value}
              onChange={(e) => setValue(e.target.value)} onBlur={saveLevel} onKeyDown={(e) => { if (e.key === 'Enter') saveLevel(); }} placeholder="Default" />
            <span style={{ fontWeight: 800 }}>{showUnit === 'pieces' ? (item.noun ? item.noun + 's' : 'pieces') : showUnit}</span>
          </div>
        </div>
      )}
      {!amountItem && (
        <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="low-level" style={{ fontSize: 16, fontWeight: 800 }}>Running low at</label>
          <span className="small" style={{ margin: 0 }}>When it drops to this level, you get a push notification (if low-stock alerts are on in <Link to="/settings/reminders">Reminders</Link>).</span>
          <select id="low-level" className="input" style={{ width: 200, height: 48 }} value={(setting && setting.lowLevel) || 'low'}
            onChange={(e) => save({ lowLevel: e.target.value === 'low' ? null : e.target.value })}>
            <option value="low">Low (default)</option>
            <option value="half">Half</option>
          </select>
        </div>
      )}
      {error && <ErrorAlert>{error}</ErrorAlert>}
    </section>
  );
}
