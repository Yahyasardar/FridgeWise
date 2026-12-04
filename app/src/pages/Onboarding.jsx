import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/Layouts';
import { ErrorAlert } from '../components/ui';
import { PeopleIcon, HouseIcon, DoorIcon, BellIcon, LeafIcon, CheckIcon } from '../components/Icons';
import { useAuth } from '../auth/AuthProvider';
import { saveProfile, ALLERGENS, addCustomAllergen, MAX_ALLERGEN_LENGTH } from '../lib/profile';
import { useKitchens, pendingInvite } from '../kitchen/KitchenProvider';
import { createKitchen, previewInvite, joinKitchen, normalizeCode } from '../lib/kitchens';
import { friendlyError } from '../auth/errors';
import { enablePush } from '../lib/reminders';

const KITCHEN_OPTIONS = [
  { id: 'create-shared', title: 'Start a shared kitchen', text: 'A dorm or flat. Invite housemates with a link or code.', tile: 'var(--sky)', icon: <PeopleIcon /> },
  { id: 'create-private', title: 'Start my home kitchen', text: 'Just you, or family later.', tile: 'var(--butter)', icon: <HouseIcon /> },
  { id: 'join', title: 'Join a kitchen', text: 'Someone sent you a link or a 6-character code.', tile: 'var(--mint)', icon: <DoorIcon /> }
];

function Steps({ step }) {
  return (
    <div className="steps" aria-label={'Step ' + (step + 1) + ' of 3'} role="img">
      {[0, 1, 2].map((i) => <span key={i} className={i <= step ? 'on' : ''} />)}
    </div>
  );
}

// Shared with Settings so dietary preferences are stored once (F05, F60).
export function DietaryFields({ value, onChange }) {
  const toggle = (k) => onChange({ ...value, [k]: !value[k] });
  const toggleAllergen = (a) => {
    const has = value.allergens.includes(a);
    onChange({ ...value, allergens: has ? value.allergens.filter((x) => x !== a) : [...value.allergens, a] });
  };
  // Allergies that aren't in the list, typed in by the person.
  const [custom, setCustom] = useState('');
  const [customError, setCustomError] = useState(null);
  const customOnes = value.allergens.filter((a) => !ALLERGENS.includes(a));
  const addCustom = () => {
    const r = addCustomAllergen(value.allergens, custom);
    if (r.error) { setCustomError(r.error); return; }
    setCustomError(null); setCustom('');
    onChange({ ...value, allergens: r.allergens });
  };
  return (
    <>
      <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
        <legend className="label" style={{ padding: 0, marginBottom: 10 }}>What do you eat?</legend>
        <div className="pill-group">
          <button type="button" className="pill" aria-pressed={!!value.vegetarian} onClick={() => toggle('vegetarian')}>{value.vegetarian && <CheckIcon color="#fff" />}Vegetarian</button>
          <button type="button" className="pill" aria-pressed={!!value.halal} onClick={() => toggle('halal')}>{value.halal && <CheckIcon color="#fff" />}Halal</button>
        </div>
      </fieldset>
      <fieldset style={{ border: 'none', margin: '20px 0 0', padding: 0 }}>
        <legend className="label" style={{ padding: 0, marginBottom: 4 }}>Allergies</legend>
        <p className="small" style={{ margin: '0 0 10px' }}>Recipes with these will never be suggested.</p>
        <div className="pill-group">
          {ALLERGENS.map((a) => {
            const on = value.allergens.includes(a);
            return <button key={a} type="button" className="pill" aria-pressed={on} onClick={() => toggleAllergen(a)}>{on && <CheckIcon color="#fff" />}{a}</button>;
          })}
          {customOnes.map((a) => (
            <button key={'c-' + a} type="button" className="pill" aria-pressed="true" aria-label={`Remove ${a}`} title="Tap to remove" onClick={() => toggleAllergen(a)}>
              <CheckIcon color="#fff" />{a}<span aria-hidden="true" style={{ marginLeft: 4, fontWeight: 800 }}>×</span>
            </button>
          ))}
        </div>
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label className="label" htmlFor="custom-allergen" style={{ marginBottom: 0 }}>Something else?</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <input id="custom-allergen" className="input" style={{ flex: '1 1 200px', maxWidth: 320, height: 48 }} maxLength={MAX_ALLERGEN_LENGTH}
              placeholder="e.g. Mushrooms, mustard" value={custom} aria-describedby={customError ? 'custom-allergen-err' : undefined}
              onChange={(e) => { setCustom(e.target.value); setCustomError(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={addCustom} disabled={!custom.trim()}>Add allergy</button>
          </div>
          {customError && <span id="custom-allergen-err" className="field-error" role="alert" style={{ fontSize: 14, fontWeight: 700, color: '#B0001F' }}>{customError}</span>}
        </div>
      </fieldset>
    </>
  );
}

export default function Onboarding() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0); // 0 choose, 0.5 create/join, 1 reminders, 2 food
  const { active } = useKitchens();
  const alreadyIn = !!active; // e.g. joined from an invite link already
  const [kitchen, setKitchen] = useState((pendingInvite.get() && 'join') || (profile && profile.onboarding && profile.onboarding.kitchenChoice) || null);
  const [diet, setDiet] = useState((profile && profile.dietary) || { vegetarian: false, halal: false, allergens: [] });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const firstName = ((profile && profile.name) || '').split(' ')[0] || 'Chef';

  const save = async (changes, next) => {
    setBusy(true); setError(null);
    try {
      // Offline writes are queued by Firestore and sync later, so don't wait forever.
      await Promise.race([saveProfile(user.uid, changes), new Promise((r) => setTimeout(r, 4000))]);
      next();
    } catch (err) {
      setError('We couldn’t save that. Please try again.');
    }
    setBusy(false);
  };

  const notificationsSupported = typeof window !== 'undefined' && 'Notification' in window;
  const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);

  // Epic 5 (F34): asks the browser, then subscribes this device for web push.
  const askPermission = async () => {
    setBusy(true); setError(null);
    try {
      await Promise.race([enablePush(user), new Promise((r) => setTimeout(r, 8000))]);
    } catch {
      // Push could not be set up (offline, keys missing): reminders still show in the app.
    }
    setBusy(false);
    setStep(2);
  };

  return (
    <AuthLayout variant="onboarding">
      <Steps step={Math.floor(step)} />
      <ErrorAlert>{error}</ErrorAlert>

      {step === 0 && (
        <section aria-labelledby="ob-1">
          <h1 id="ob-1" className="title" style={{ marginTop: 24 }}>Hey {firstName}! Where do you cook?</h1>
          <p className="lead">FridgeWise works around a kitchen. Pick one to get started.</p>
          <div role="radiogroup" aria-labelledby="ob-1" style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {KITCHEN_OPTIONS.map((o) => (
              <button key={o.id} type="button" role="radio" aria-checked={kitchen === o.id} className="option"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }} onClick={() => setKitchen(o.id)}>
                <span aria-hidden="true" style={{ flexShrink: 0, width: 48, height: 48, borderRadius: 16, background: o.tile, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{o.icon}</span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><strong style={{ color: 'var(--cocoa)' }}>{o.title}</strong><span>{o.text}</span></span>
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 24 }} disabled={!kitchen || busy}
            onClick={() => save({ 'onboarding': { completed: false, kitchenChoice: kitchen } }, () => setStep(alreadyIn ? 1 : 0.5))}>Continue</button>
          <button type="button" className="link-btn" style={{ display: 'block', margin: '16px auto 0' }} disabled={busy}
            onClick={() => save({ 'onboarding': { completed: false, kitchenChoice: 'later' } }, () => setStep(1))}>I'll do this later</button>
        </section>
      )}

      {step === 0.5 && (
        <KitchenStep choice={kitchen} onBack={() => setStep(0)} onDone={() => setStep(1)} />
      )}

      {step === 1 && (
        <section aria-labelledby="ob-2">
          <div className="icon-tile" style={{ marginTop: 24, background: 'var(--lilac)' }}><BellIcon size={34} /></div>
          <h1 id="ob-2" className="title" style={{ marginTop: 20 }}>A nudge before food goes off</h1>
          <p className="lead">If you allow notifications, FridgeWise can remind you:</p>
          <ul style={{ margin: '14px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 16, lineHeight: 1.5 }}>
            <li>Once a day, at a time you choose, with what's expiring soon.</li>
            <li>On the day something expires, so you can still use it.</li>
            <li>Only about your items and shared items you opt into. Never every change your housemates make.</li>
          </ul>
          {!notificationsSupported && isIOS && (
            <div className="alert alert-info" style={{ marginTop: 18 }}>
              <span>On iPhone, first add FridgeWise to your Home Screen: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Open it from there to turn on reminders.</span>
            </div>
          )}
          {!notificationsSupported && !isIOS && (
            <div className="alert alert-info" style={{ marginTop: 18 }}><span>This browser can't show notifications. You'll still see reminders inside the app.</span></div>
          )}
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 24 }} disabled={busy} onClick={askPermission}>
            {notificationsSupported ? 'Turn on reminders' : 'Got it'}
          </button>
          <button type="button" className="link-btn" style={{ display: 'block', margin: '16px auto 0' }} disabled={busy}
            onClick={() => save({ 'notifications': { explained: true, permission: 'not-asked' } }, () => setStep(2))}>Not now</button>
          <p className="small center" style={{ marginTop: 12 }}>You can change this any time in Settings.</p>
        </section>
      )}

      {step === 2 && (
        <section aria-labelledby="ob-3">
          <div className="icon-tile" style={{ marginTop: 24, background: 'var(--mint)' }}><LeafIcon /></div>
          <h1 id="ob-3" className="title" style={{ marginTop: 20 }}>Any food preferences?</h1>
          <p className="lead">Optional. This shapes your recipe ideas.</p>
          <div style={{ marginTop: 24 }}><DietaryFields value={diet} onChange={setDiet} /></div>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 28 }} disabled={busy}
            onClick={() => save({ dietary: diet, 'onboarding': { completed: true, kitchenChoice: kitchen || 'later' } }, () => navigate('/home', { replace: true }))}>Finish</button>
          <button type="button" className="link-btn" style={{ display: 'block', margin: '16px auto 0' }} disabled={busy}
            onClick={() => save({ 'onboarding': { completed: true, kitchenChoice: kitchen || 'later' } }, () => navigate('/home', { replace: true }))}>Skip</button>
        </section>
      )}
    </AuthLayout>
  );
}

// S3a/S3b wireframes: create the kitchen, or type the code, inside onboarding.
function KitchenStep({ choice, onBack, onDone }) {
  const join = choice === 'join';
  const [name, setName] = useState('');
  const [type, setType] = useState(choice === 'create-private' ? 'private' : 'shared');
  const [code, setCode] = useState(() => normalizeCode(pendingInvite.get() || ''));
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setFound(null);
    if (!join || code.length !== 6) return undefined;
    let live = true;
    setBusy(true); setError(null);
    previewInvite(code).then((k) => { if (live) { setFound(k); setBusy(false); } }, (e) => { if (live) { setError(friendlyError(e)); setBusy(false); } });
    return () => { live = false; };
  }, [code, join]);

  const go = async (e) => {
    e.preventDefault();
    setError(null);
    if (!join && !name.trim()) { setError('Give the kitchen a name.'); return; }
    setBusy(true);
    try {
      if (join) { await joinKitchen(code); pendingInvite.clear(); }
      else await createKitchen({ name, type });
      onDone();
    } catch (err) { setError(friendlyError(err)); setBusy(false); }
  };

  return (
    <form aria-labelledby="ob-k" onSubmit={go} noValidate>
      <button type="button" className="link-btn" style={{ marginTop: 16 }} onClick={onBack}>← Back</button>
      <h1 id="ob-k" className="title" style={{ marginTop: 12 }}>{join ? 'Join a kitchen' : 'Name your kitchen'}</h1>
      <p className="lead">{join ? 'Type the 6-character code a housemate sent you.' : 'You can change this and the storage spots later.'}</p>
      {error && <div style={{ marginTop: 16 }}><ErrorAlert>{error}</ErrorAlert></div>}
      {join ? (
        <div className="field" style={{ marginTop: 24 }}>
          <label htmlFor="ob-code" className="label">Invite code</label>
          <input id="ob-code" className="input otp-input" autoFocus autoComplete="off" autoCapitalize="characters" maxLength={7} placeholder="K7P2QX"
            value={code} onChange={(e) => setCode(normalizeCode(e.target.value))} aria-invalid={error ? 'true' : undefined} />
          {found && (
            <div role="status" className="found" style={{ marginTop: 12 }}>
              <strong>{found.alreadyMember ? "You're already in " : 'Found it: '}{found.name}</strong>
              <span className="small">Shared · {found.memberCount} member{found.memberCount === 1 ? '' : 's'}{found.ownerName ? ` · Owner: ${found.ownerName}` : ''}</span>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="field" style={{ marginTop: 24 }}>
            <label htmlFor="ob-name" className="label">Name your kitchen</label>
            <input id="ob-name" className="input" autoFocus maxLength={40} value={name} placeholder={type === 'shared' ? 'e.g. Room 4B kitchen' : 'e.g. Home kitchen'} onChange={(e) => setName(e.target.value)} />
          </div>
          <fieldset style={{ margin: '20px 0 0', padding: 0, border: 'none' }}>
            <legend className="label" style={{ padding: 0, marginBottom: 10 }}>Type</legend>
            <div className="seg" role="radiogroup" aria-label="Type">
              <button type="button" role="radio" aria-checked={type === 'shared'} onClick={() => setType('shared')}>Shared</button>
              <button type="button" role="radio" aria-checked={type === 'private'} onClick={() => setType('private')}>Private</button>
            </div>
          </fieldset>
        </>
      )}
      <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 24 }}
        disabled={busy || (join ? !(found && code.length === 6) : !name.trim())}>
        {busy ? <span className="spinner" /> : join ? (found && found.alreadyMember ? 'Continue' : 'Join and continue') : 'Create and continue'}
      </button>
    </form>
  );
}
