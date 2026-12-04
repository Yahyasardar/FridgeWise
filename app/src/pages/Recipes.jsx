// Epic 8: Discover Recipes (F52–F57, SRS FR7.1–FR7.8).
//   /recipes      five suggestions from what's in the kitchen (soonest-expiring
//                 first), Refresh for more, dietary filters, Favourites tab
//   /recipes/:id  ingredients (have / missing), steps, add missing to a list
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AppLayout } from '../components/Layouts';
import { ErrorAlert, useOnline } from '../components/ui';
import { useAuth } from '../auth/AuthProvider';
import { useKitchens } from '../kitchen/KitchenProvider';
import { useItems } from '../kitchen/itemUi';
import { plural, BackGlyph, CheckGlyph, PlusGlyph, RefreshGlyph, Svg } from '../kitchen/kitchenUi';
import { CATALOG } from '../lib/catalog';
import { todayISO } from '../lib/dates';
import { kitchenKeywords, searchTerms, rankRecipes, evaluate, balanceTip, steps, PAGE_SIZE } from '../lib/recipes.js';
import { candidates, getRecipe, cachedRecipe, saveForOffline, offlineCount } from '../lib/recipeApi.js';
import { watchFavourites, setFavourite } from '../lib/favourites.js';
import { addToList } from '../lib/groceryStore';

const HeartGlyph = ({ on, ...p }) => <Svg sw={2.2} size={20} {...p}><path d="M12 20s-7-4.4-9-8.6C1.6 8.4 3.4 5 6.8 5c2 0 3.4 1.1 4.2 2.4C11.8 6.1 13.2 5 15.2 5c3.4 0 5.2 3.4 3.8 6.4C19 15.6 12 20 12 20z" fill={on ? 'currentColor' : 'none'} /></Svg>;
const MISMATCH_KEY = 'fw-show-diet-mismatches';
const readFlag = () => { try { return localStorage.getItem(MISMATCH_KEY) === '1'; } catch { return false; } };
const CUISINE_KEY = 'fw-recipe-cuisine';
const readCuisine = () => { try { return localStorage.getItem(CUISINE_KEY) === 'Pakistani' ? 'Pakistani' : 'all'; } catch { return 'all'; } };

// Our Pakistani recipes have no photo: show a plain tile with the dish's initial.
function Thumb({ r, preview }) {
  if (r.thumb) return <img src={preview ? r.thumb + '/preview' : r.thumb} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', background: 'var(--cream)' }} />;
  return <span aria-hidden="true" style={{ width: '100%', aspectRatio: '4 / 3', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--mint-tint)', color: '#2B4200', fontSize: 56, fontWeight: 800 }}>{String(r.name || '?').charAt(0)}</span>;
}

function useFavourites(uid) {
  const [favs, setFavs] = useState(null);
  useEffect(() => watchFavourites(uid, setFavs, () => setFavs([])), [uid]);
  return favs;
}

const daysText = (d) => (d === null ? null : d === 0 ? 'uses something that expires today' : d === 1 ? 'uses something that expires tomorrow' : `uses something that expires in ${d} days`);

export function Recipes() {
  const { user, profile } = useAuth();
  const { active } = useKitchens();
  const items = useItems(active ? active.id : null);
  const favs = useFavourites(user.uid);
  const online = useOnline();
  const [tab, setTab] = useState('ideas');
  const [all, setAll] = useState(null);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [showMismatches, setShowMismatches] = useState(readFlag);
  const [cuisine, setCuisine] = useState(readCuisine);
  const dietary = (profile && profile.dietary) || {};

  const keywords = useMemo(() => kitchenKeywords(items || [], todayISO(), CATALOG), [items]);
  const terms = useMemo(() => searchTerms(keywords), [keywords]);
  const termsKey = terms.join('|');

  useEffect(() => {
    if (!items || !terms.length) { setAll(items ? [] : null); return undefined; }
    let gone = false;
    setLoading(true); setError(null);
    candidates(terms).then((list) => { if (!gone) { setAll(list); setPage(0); } })
      .catch(() => { if (!gone) { setError('We couldn’t reach the recipe service. Check your connection and try again.'); setAll([]); } })
      .finally(() => { if (!gone) setLoading(false); });
    return () => { gone = true; };
  }, [termsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const ranked = useMemo(() => rankRecipes((all || []).filter((r) => cuisine === 'all' || r.area === cuisine), keywords, dietary, { showMismatches }),
    [all, keywords, dietary, showMismatches, cuisine]);
  const pickCuisine = (c) => { setCuisine(c); setPage(0); try { localStorage.setItem(CUISINE_KEY, c); } catch { /* ignore */ } };
  const pages = Math.max(1, Math.ceil(ranked.length / PAGE_SIZE));
  const shown = ranked.slice((page % pages) * PAGE_SIZE, (page % pages) * PAGE_SIZE + PAGE_SIZE);
  const favIds = new Set((favs || []).map((f) => f.id));
  // F56: keep what's suggested, and every favourite, readable offline.
  const rankedIds = ranked.map((r) => r.id).join('|');
  useEffect(() => { if (online && ranked.length) saveForOffline(ranked); }, [rankedIds, online]); // eslint-disable-line react-hooks/exhaustive-deps
  const favKey = (favs || []).map((f) => f.id).join('|');
  useEffect(() => { if (online && favs && favs.length) saveForOffline(favs, { details: true }); }, [favKey, online]); // eslint-disable-line react-hooks/exhaustive-deps
  const diet = [dietary.vegetarian && 'vegetarian', dietary.halal && 'halal', ...(dietary.allergens || []).map((a) => 'no ' + a.toLowerCase())].filter(Boolean);

  return (
    <AppLayout>
      <h1 className="title">Discover Recipes</h1>
      <div className="seg" role="tablist" aria-label="Recipes" style={{ marginTop: 16, maxWidth: 420 }}>
        <button type="button" role="tab" aria-selected={tab === 'ideas'} aria-checked={tab === 'ideas'} onClick={() => setTab('ideas')}>What can I make?</button>
        <button type="button" role="tab" aria-selected={tab === 'favs'} aria-checked={tab === 'favs'} onClick={() => setTab('favs')}>Favourites{favs && favs.length ? ` · ${favs.length}` : ''}</button>
      </div>

      {tab === 'favs' && <Favourites favs={favs} />}

      {tab === 'ideas' && (
        <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1080 }}>
          <p className="lead" style={{ margin: 0 }}>
            {!active ? 'Start or join a kitchen first, and we’ll suggest recipes from what’s in it.'
              : `From what's in ${active.name}, using things that expire soonest first.`}
            {diet.length ? <> Following your preferences: {diet.join(', ')}. <Link to="/settings/preferences">Change</Link></> : <> <Link to="/settings/preferences">Set dietary preferences</Link></>}
          </p>
          <div className="seg" role="radiogroup" aria-label="Cuisine" style={{ maxWidth: 360 }}>
            <button type="button" role="radio" aria-checked={cuisine === 'all'} onClick={() => pickCuisine('all')}>All cuisines</button>
            <button type="button" role="radio" aria-checked={cuisine === 'Pakistani'} onClick={() => pickCuisine('Pakistani')}>Pakistani</button>
          </div>
          {(dietary.vegetarian || dietary.halal) && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, fontWeight: 700 }}>
              <input type="checkbox" checked={showMismatches} style={{ width: 22, height: 22 }}
                onChange={(e) => { setShowMismatches(e.target.checked); try { localStorage.setItem(MISMATCH_KEY, e.target.checked ? '1' : '0'); } catch { /* ignore */ } }} />
              Also show recipes that don’t match my diet, with a warning
            </label>
          )}
          {!online && <div className="alert alert-info"><span>You’re offline. Showing recipes saved on this device ({offlineCount()} saved, including your favourites).</span></div>}
          {error && <ErrorAlert>{error}</ErrorAlert>}
          {active && items && !terms.length && <p className="small" style={{ fontSize: 15 }}>Add some food to {active.name} (meat, vegetables, rice, daal…) and recipes will show up here.</p>}
          {(loading || (active && !items)) && <div role="status" aria-label="Finding recipes" style={{ padding: 32, display: 'flex', justifyContent: 'center' }}><span className="spinner" /></div>}
          {!loading && all && terms.length > 0 && ranked.length === 0 && (
            <p className="small" style={{ fontSize: 15 }}>No good matches right now. {cuisine !== 'all' ? `Showing ${cuisine} dishes only. ` : ''}Recipes missing more than half their ingredients, desserts{diet.length ? ' and ones that don’t fit your preferences' : ''} are left out.</p>
          )}
          {!loading && shown.length > 0 && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
                {shown.map((r) => <RecipeCard key={r.id} r={r} fav={favIds.has(r.id)} uid={user.uid} />)}
              </div>
              {ranked.length > PAGE_SIZE && (
                <button type="button" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setPage((p) => p + 1)}>
                  <RefreshGlyph size={18} /> Show 5 more ideas
                </button>
              )}
              <p className="small" style={{ margin: 0 }}>Recipes from TheMealDB, plus Pakistani dishes written by the FridgeWise team. Matching is automatic, so check the ingredients, especially for allergies.</p>
            </>
          )}
        </div>
      )}
    </AppLayout>
  );
}

function RecipeCard({ r, fav, uid }) {
  const e = r.eval;
  return (
    <article className="card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <Link to={`/recipes/${r.id}`} style={{ textDecoration: 'none', display: 'flex', flexDirection: 'column', flexGrow: 1 }}>
        <Thumb r={r} preview />
        <span style={{ padding: '14px 16px 4px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 17, fontWeight: 800, lineHeight: 1.25 }}>{r.name}</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>{[r.area, r.category].filter(Boolean).join(' · ')}</span>
          <span style={{ fontSize: 14 }}><strong>You have {e.matched.length}</strong> · missing {e.missing.length}</span>
          {e.soonest !== null && e.soonest <= 3 && <span className="badge" style={{ alignSelf: 'flex-start', background: '#FF9F0A', color: '#241400', fontSize: 12 }}>{daysText(e.soonest)}</span>}
          {e.balanced && <span className="badge" style={{ alignSelf: 'flex-start', background: 'var(--mint-tint)', color: '#2B4200', fontSize: 12 }}>Balanced meal</span>}
          {e.dietIssues.map((d) => <span key={d} className="badge" style={{ alignSelf: 'flex-start', background: 'var(--danger-tint)', color: '#B0001F', fontSize: 12 }}>⚠ {d}</span>)}
        </span>
      </Link>
      <div style={{ padding: '4px 8px 10px', display: 'flex', justifyContent: 'flex-end' }}>
        <button type="button" className="icon-btn" aria-pressed={fav} aria-label={`${fav ? 'Remove' : 'Save'} ${r.name} ${fav ? 'from' : 'to'} favourites`}
          style={{ color: fav ? '#B5009A' : 'var(--muted)' }} onClick={() => setFavourite(uid, r, !fav)}><HeartGlyph on={fav} /></button>
      </div>
    </article>
  );
}

function Favourites({ favs }) {
  if (!favs) return <div role="status" aria-label="Loading" style={{ padding: 32 }}><span className="spinner" /></div>;
  if (!favs.length) return <p className="lead" style={{ marginTop: 20 }}>No favourites yet. Tap the heart on a recipe to save it here.</p>;
  return (
    <div style={{ marginTop: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16, maxWidth: 1080 }}>
      {favs.map((f) => (
        <Link key={f.id} to={`/recipes/${f.id}`} className="card" style={{ padding: 0, overflow: 'hidden', textDecoration: 'none' }}>
          <Thumb r={f} preview />
          <span style={{ display: 'block', padding: '14px 16px', fontSize: 17, fontWeight: 800 }}>{f.name}</span>
        </Link>
      ))}
    </div>
  );
}

// FR7.7: ingredients and instructions; F55: add missing ingredients to a list.
export function RecipeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { active } = useKitchens();
  const items = useItems(active ? active.id : null);
  const favs = useFavourites(user.uid);
  const [recipe, setRecipe] = useState(() => cachedRecipe(id));
  const [error, setError] = useState(null);
  const [pick, setPick] = useState(null);
  const [where, setWhere] = useState(active ? 'kitchen' : 'mine');
  const [added, setAdded] = useState(null);

  useEffect(() => {
    let gone = false;
    getRecipe(id).then((r) => { if (!gone) setRecipe(r); }).catch(() => { if (!gone && !recipe) setError('We couldn’t load this recipe. Check your connection and try again.'); });
    return () => { gone = true; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const keywords = useMemo(() => kitchenKeywords(items || [], todayISO(), CATALOG), [items]);
  const e = useMemo(() => (recipe ? evaluate(recipe, keywords, (profile && profile.dietary) || {}) : null), [recipe, keywords, profile]);
  useEffect(() => { if (e && pick === null) setPick(new Set(e.missing.map((m) => m.name))); }, [e]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <AppLayout><Link to="/recipes" className="back"><BackGlyph /> Recipes</Link><div style={{ marginTop: 16, maxWidth: 560 }}><ErrorAlert>{error}</ErrorAlert></div></AppLayout>;
  if (!recipe || !e) return <AppLayout><div role="status" aria-label="Loading" style={{ padding: 48, display: 'flex', justifyContent: 'center' }}><span className="spinner" /></div></AppLayout>;

  const fav = (favs || []).some((f) => f.id === recipe.id);
  const tip = balanceTip(e);
  const missingNames = new Set(e.missing.map((m) => m.name));
  const chosen = e.missing.filter((m) => pick && pick.has(m.name));
  const addMissing = () => {
    const scope = where === 'kitchen' && active ? { kind: 'kitchen', id: active.id } : { kind: 'personal', id: user.uid };
    for (const m of chosen) addToList(scope, user, profile, { name: m.name, note: m.measure ? `${m.measure} for ${recipe.name}`.slice(0, 200) : `For ${recipe.name}`.slice(0, 200), auto: 'suggestion', reason: 'For a recipe' });
    setAdded(chosen.length);
  };

  return (
    <AppLayout>
      <button type="button" className="back link-plain" onClick={() => navigate(-1)}><BackGlyph /> Back</button>
      <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start', maxWidth: 1080 }}>
        {recipe.thumb && <img src={recipe.thumb} alt="" style={{ width: 'min(360px, 100%)', aspectRatio: '1', objectFit: 'cover', borderRadius: 28, background: 'var(--cream)' }} />}
        <div style={{ flex: '1 1 340px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h1 className="title" style={{ lineHeight: 1.1 }}>{recipe.name}</h1>
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--muted)' }}>{[recipe.area, recipe.category, ...recipe.tags].filter(Boolean).join(' · ')}</span>
          {e.allergens.length > 0 && <ErrorAlert>Contains {e.allergens.join(', ').toLowerCase()}, which you’re allergic to. Don’t cook this as it is.</ErrorAlert>}
          {e.dietIssues.map((d) => <div key={d} className="alert alert-error"><span>⚠ {d}. It doesn’t match your preferences.</span></div>)}
          {tip && <p className="note" style={{ margin: 0 }}>{tip}</p>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button type="button" className="btn btn-secondary btn-sm" aria-pressed={fav} onClick={() => setFavourite(user.uid, recipe, !fav)} style={{ color: fav ? '#B5009A' : undefined }}>
              <HeartGlyph on={fav} /> {fav ? 'Saved' : 'Save to favourites'}
            </button>
            {recipe.youtube && <a className="btn btn-secondary btn-sm" href={recipe.youtube} target="_blank" rel="noreferrer">Watch video</a>}
          </div>
        </div>
      </div>

      <div className="card-row" style={{ alignItems: 'flex-start', maxWidth: 1080 }}>
        <section aria-labelledby="ing-h" className="card" style={{ flex: '1 1 340px', padding: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 id="ing-h" className="h2" style={{ fontSize: 24 }}>Ingredients</h2>
          <p className="small" style={{ margin: 0, fontSize: 14 }}>You have {e.matched.length} of {e.matched.length + e.missing.length}{active ? ` in ${active.name}` : ''}.</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {recipe.ingredients.map((ing, i) => {
              const miss = missingNames.has(ing.name);
              const have = e.matched.find((m) => m.name === ing.name);
              return (
                <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '4px 8px', borderRadius: 12, background: have ? 'var(--mint-tint)' : 'transparent' }}>
                  {miss ? (
                    <input type="checkbox" aria-label={`Add ${ing.name} to the list`} checked={!!pick && pick.has(ing.name)} style={{ width: 22, height: 22 }}
                      onChange={(ev) => setPick((p) => { const n = new Set(p); if (ev.target.checked) n.add(ing.name); else n.delete(ing.name); return n; })} />
                  ) : <span aria-hidden="true" style={{ width: 22, display: 'flex', justifyContent: 'center' }}>{have ? <CheckGlyph size={18} /> : '·'}</span>}
                  <span style={{ flexGrow: 1 }}><strong>{ing.name}</strong>{ing.measure ? <span style={{ color: 'var(--muted)' }}> · {ing.measure}</span> : null}</span>
                  <span className="small" style={{ margin: 0 }}>{have ? `have (${have.from})` : miss ? 'missing' : 'pantry basic'}</span>
                </li>
              );
            })}
          </ul>
          {e.missing.length > 0 && (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {active && (
                <div className="seg" role="radiogroup" aria-label="Which list">
                  <button type="button" role="radio" aria-checked={where === 'kitchen'} onClick={() => setWhere('kitchen')}>{active.name} list</button>
                  <button type="button" role="radio" aria-checked={where === 'mine'} onClick={() => setWhere('mine')}>My list</button>
                </div>
              )}
              <button type="button" className="btn btn-primary btn-sm" disabled={!chosen.length} onClick={addMissing}>
                <PlusGlyph size={18} /> Add {plural(chosen.length, 'missing ingredient')} to the shopping list
              </button>
              {added !== null && <div className="undo-bar" role="status"><span><CheckGlyph size={16} /> Added {plural(added, 'item')}. <Link to="/shopping">Open the shopping list</Link></span></div>}
            </div>
          )}
        </section>
        <section aria-labelledby="steps-h" className="card" style={{ flex: '2 1 420px', padding: 24 }}>
          <h2 id="steps-h" className="h2" style={{ fontSize: 24 }}>Method</h2>
          <ol style={{ margin: '12px 0 0', paddingLeft: 24, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 16, lineHeight: 1.6 }}>
            {steps(recipe.instructions).map((s, i) => <li key={i}>{s}</li>)}
          </ol>
          <p className="small" style={{ marginTop: 16 }}>Recipe from TheMealDB, shown as provided.</p>
        </section>
      </div>
    </AppLayout>
  );
}
