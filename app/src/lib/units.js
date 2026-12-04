// F21: metric units with automatic conversion. Amounts are stored in a base
// unit (g, ml or pieces), so 1 kg and 1000 g are the same stored amount.
// F22: loose items can be tracked by level instead (low, half, full).

export const UNITS = ['g', 'kg', 'ml', 'l', 'pieces'];
const TO_BASE = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], l: ['ml', 1000], pieces: ['pieces', 1] };

// Stepper size per entry unit (ItemForm mockup).
export const STEP = { g: 250, kg: 0.5, ml: 250, l: 0.5, pieces: 1 };
// Starting amount when switching unit in the form.
export const START = { g: 500, kg: 1, ml: 500, l: 1, pieces: 1 };

export const LEVELS = ['low', 'half', 'full'];
export const LEVEL_LABEL = { low: 'Low', half: 'Half', full: 'Full' };

const round = (n) => Math.round(n * 1000) / 1000;

// The unit an amount is stored in: 'kg' -> 'g', 'l' -> 'ml'. Throws on
// anything else, so a typo can never turn 1500 g into 1500 pieces.
export function baseOf(unit) {
  const hit = TO_BASE[String(unit || '').toLowerCase()];
  if (!hit) throw new Error(`Unknown unit "${unit}"`);
  return hit[0];
}

export function toBase(value, unit) {
  const hit = TO_BASE[String(unit || '').toLowerCase()];
  if (!hit) throw new Error(`Unknown unit "${unit}"`);
  const [base, factor] = hit;
  return { amount: round(Number(value) * factor), unit: base };
}

// The unit to show a stored amount in when editing it.
export function entryUnit(amount, base) {
  if (base === 'g') return amount >= 1000 && amount % 100 === 0 ? 'kg' : 'g';
  if (base === 'ml') return amount >= 1000 && amount % 100 === 0 ? 'l' : 'ml';
  return 'pieces';
}
export function fromBase(amount, unit) {
  const [, factor] = TO_BASE[unit] || ['pieces', 1];
  return round(amount / factor);
}

const fmt = (n) => String(Math.round(n * 100) / 100);

const IRREGULAR = { loaf: 'loaves', bunch: 'bunches', box: 'boxes', dozen: 'dozen', piece: 'pieces' };
export function nounFor(n, noun) {
  const one = noun || 'piece';
  if (n === 1) return one;
  return IRREGULAR[one] || one + 's';
}

// "500 g", "1.5 kg", "2 L", "12 pieces", "1 loaf". Level items: "Half".
export function formatAmount(item) {
  if (!item) return '';
  if (item.mode === 'level') return LEVEL_LABEL[item.level] || 'Some';
  const a = Number(item.amount) || 0;
  if (item.unit === 'g') return a >= 1000 ? `${fmt(a / 1000)} kg` : `${fmt(a)} g`;
  if (item.unit === 'ml') return a >= 1000 ? `${fmt(a / 1000)} L` : `${fmt(a)} ml`;
  return `${fmt(a)} ${nounFor(a, item.noun)}`;
}

// Totals per stored unit, so grams and pieces are never added together:
// [{ unit: 'g', amount: 1500, noun: null }, { unit: 'pieces', amount: 3, noun: null }].
export function totalsByUnit(batches) {
  const out = [];
  for (const b of batches || []) {
    if (b.mode === 'level') continue;
    let t = out.find((x) => x.unit === b.unit);
    if (!t) { t = { unit: b.unit, amount: 0, noun: b.noun || null }; out.push(t); }
    t.amount = round(t.amount + (Number(b.amount) || 0));
  }
  return out;
}

// "1.5 kg", or "1.5 kg + 3 pieces" when the batches use different units.
export const formatTotals = (batches) => totalsByUnit(batches).map((t) => formatAmount({ mode: 'amount', ...t })).join(' + ');

// "Saved as 1.5 kg" hint under the amount (shown when the unit changes).
export function savedAs(value, unit) {
  const { amount, unit: base } = toBase(value, unit);
  const shown = formatAmount({ mode: 'amount', amount, unit: base }).replace(/ L$/, ' l');
  if (unit === 'pieces' || !(Number(value) > 0)) return null;
  return shown === `${fmt(Number(value))} ${unit}` ? null : shown;
}

// Sensible "how much did you take" choices (ItemDetail mockup): a quarter and
// half of a typical pack, one batch, and everything.
// Rice, flour, daal and the like: taken out in set gram amounts.
export const DRY_STAPLES = ['Grains & rice', 'Flour & baking', 'Lentils & beans'];

export function takeChoices(batches) {
  const amountBatches = batches.filter((b) => b.mode !== 'level');
  if (!amountBatches.length) {
    // Tracked by level (e.g. basmati rice, atta): use some of it and the
    // level goes down, or all of it. Based on the batch that expires first.
    const level = (batches.find((b) => b.mode === 'level') || {}).level;
    const out = [];
    if (level === 'full') {
      out.push({ id: 'some', label: 'Some (leaves it Half)', amount: null, level: 'half' });
      out.push({ id: 'most', label: 'Most (leaves it Low)', amount: null, level: 'low' });
    } else if (level === 'half') {
      out.push({ id: 'some', label: 'Some (leaves it Low)', amount: null, level: 'low' });
    } else if (level === 'low') {
      out.push({ id: 'some', label: 'Some (still Low)', amount: null, level: 'low' });
    }
    out.push({ id: 'all', label: 'All of it', amount: null });
    return out;
  }
  const unit = amountBatches[0].unit;
  const total = amountBatches.reduce((s, b) => s + (Number(b.amount) || 0), 0);
  const first = Number(amountBatches[0].amount) || 0;
  const typical = Math.max(...amountBatches.map((b) => Number(b.amount) || 0)); // a full pack
  const label = (a) => formatAmount({ mode: 'amount', amount: a, unit, noun: amountBatches[0].noun });
  const out = [];
  const add = (id, amount, text) => { if (amount > 0 && amount < total && !out.some((o) => o.amount === amount)) out.push({ id, amount, label: text || label(amount) }); };
  if (unit === 'pieces') { add('one', 1); add('two', 2); add('half', Math.floor(total / 2)); }
  else if (unit === 'g' && DRY_STAPLES.includes(amountBatches[0].category)) { add('g150', 150); add('g250', 250); add('g500', 500); }
  else { add('quarter', round(typical / 4)); add('half', round(typical / 2)); }
  if (amountBatches.length > 1) add('batch', first, `${label(first)} (one batch)`);
  out.push({ id: 'all', amount: total, label: `All ${label(total)}` });
  return out;
}
