// Epic 5: notification settings (F38), push on this device with iPhone
// guidance (F34), and a test button. Every change saves straight away.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppLayout } from '../components/Layouts';
import { ErrorAlert } from '../components/ui';
import { ChevronIcon, CheckIcon, BellIcon } from '../components/Icons';
import { useAuth } from '../auth/AuthProvider';
import { useKitchens } from '../kitchen/KitchenProvider';
import { friendlyError } from '../auth/errors';
import { CATEGORIES } from '../lib/catalog';
import { LEAD_DAYS, DEFAULT_LEAD_DAYS } from '../lib/expiry';
import { settingsOf, leadFor, TIME_CHOICES, validTime } from '../lib/notifications.js';
import { pushSupport, pushServerKey, enablePush, disablePush, deviceSubscribed, saveNotif, sendTestReminder, deviceTimeZone } from '../lib/reminders';

export function Switch({ id, checked, onChange, label, hint, disabled }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 0', borderTop: '1px solid var(--line-soft)' }}>
      <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span id={`${id}-l`} style={{ fontSize: 16, fontWeight: 800 }}>{label}</span>
        {hint && <span id={`${id}-h`} style={{ fontSize: 14, fontWeight: 600, color: 'var(--muted)' }}>{hint}</span>}
      </span>
      <button type="button" role="switch" aria-checked={!!checked} aria-labelledby={`${id}-l`} aria-describedby={hint ? `${id}-h` : undefined}
        disabled={disabled} onClick={() => onChange(!checked)} className="fw-switch">
        <span aria-hidden="true" />
        <span className="fw-switch-text">{checked ? 'On' : 'Off'}</span>
      </button>
    </div>
  );
}

function Saved({ state }) {
  return (
    <span aria-live="polite" style={{ minHeight: 22 }}>
      {state === 'saved' && <span className="field-ok"><CheckIcon /> Saved</span>}
    </span>
  );
}

export function ReminderSettings() {
  const { user, profile } = useAuth();
  const { kitchens } = useKitchens();
  const s = settingsOf(profile);
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);

  const save = async (changes) => {
    setState('saving'); setError(null);
    try {
      await Promise.race([saveNotif(user.uid, changes), new Promise((r) => setTimeout(r, 4000))]);
      setState('saved');
    } catch (err) { setError(friendlyError(err)); setState(null); }
  };

  // Keep the time zone up to date (people travel).
  const tz = deviceTimeZone();
  useEffect(() => {
    if (profile && profile.notifications && profile.notifications.tz !== tz) saveNotif(user.uid, { tz }).catch(() => {});
  }, [profile, tz, user.uid]);

  const shared = kitchens.filter((k) => k.type === 'shared');

  return (
    <AppLayout>
      <nav aria-label="Breadcrumb" className="crumbs"><Link to="/settings">Profile &amp; Settings</Link><ChevronIcon /><span aria-current="page">Reminders</span></nav>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 16, marginTop: 12 }}>
        <h1 className="title" style={{ margin: 0 }}>Reminders</h1>
        <Saved state={state} />
      </div>
      <p className="lead">A nudge before food goes off, not after. One summary a day at most, plus a single alert for anything that expires today.</p>
      {error && <div style={{ marginTop: 12, maxWidth: 680 }}><ErrorAlert>{error}</ErrorAlert></div>}

      <div className="card-row">
        <ThisDevice />

        <section className="card" aria-labelledby="what-h" style={{ flex: '1 1 380px', maxWidth: 560 }}>
          <h2 id="what-h" className="h2" style={{ marginBottom: 8 }}>What to send</h2>
          <Switch id="sw-daily" label="Daily summary" hint={'What to use soon, e.g. "3 items to use soon". Opens the Expiry tracker.'}
            checked={s.daily} onChange={(v) => save({ daily: v })} />
          <Switch id="sw-weekly" label="Weekly instead of daily" disabled={!s.daily}
            hint={profile?.notifications?.weeklyAuto
              ? 'Switched on because the last 3 weeks of summaries went unopened. Opening the app switches it back.'
              : 'One summary a week. Turns on by itself after 3 weeks of unopened summaries.'}
            checked={s.weekly} onChange={(v) => save({ weekly: v, weeklyAuto: false })} />
          <Switch id="sw-urgent" label="Urgent same-day alert" hint="One alert for everything that expires today."
            checked={s.urgent} onChange={(v) => save({ urgent: v })} />
          <Switch id="sw-low" label="Low-stock alerts" hint="Only for items marked “Always keep in stock” or given a running-low level on the item page."
            checked={s.lowStock} onChange={(v) => save({ lowStock: v })} />
        </section>
      </div>

      <div className="card-row">
        <WhenCard s={s} save={save} tz={tz} />
        {shared.length > 0 && (
          <section className="card" aria-labelledby="shared-h" style={{ flex: '1 1 380px', maxWidth: 560 }}>
            <h2 id="shared-h" className="h2">Shared items</h2>
            <p className="small" style={{ fontSize: 15, lineHeight: 1.5, margin: '6px 0 8px' }}>
              You always hear about items you added. Turn this on to also hear about everyone’s shared items in that kitchen.
            </p>
            {shared.map((k) => (
              <Switch key={k.id} id={`sw-k-${k.id}`} label={k.name} hint="Remind me about shared items others added"
                checked={!!s.sharedKitchens[k.id]} onChange={(v) => save({ [`sharedKitchens.${k.id}`]: v })} />
            ))}
          </section>
        )}
      </div>

      <LeadTimes s={s} save={save} />
    </AppLayout>
  );
}

function WhenCard({ s, save, tz }) {
  const [custom, setCustom] = useState(s.time);
  useEffect(() => setCustom(s.time), [s.time]);
  const pick = (choice) => {
    if (choice === 'custom') save({ timeChoice: 'custom', time: validTime(custom) ? custom : s.time });
    else save({ timeChoice: choice, time: TIME_CHOICES[choice] });
  };
  return (
    <section className="card" aria-labelledby="when-h" style={{ flex: '1 1 380px', maxWidth: 560 }}>
      <h2 id="when-h" className="h2">When</h2>
      <p className="small" style={{ fontSize: 15, margin: '6px 0 14px' }}>Reminders arrive within the hour you pick, in your time zone ({tz}).</p>
      <div className="seg" role="radiogroup" aria-labelledby="when-h">
        {[['morning', 'Morning · 9am'], ['evening', 'Evening · 7pm'], ['custom', 'Custom']].map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={s.timeChoice === id} onClick={() => pick(id)}>{label}</button>
        ))}
      </div>
      {s.timeChoice === 'custom' && (
        <div className="field" style={{ marginTop: 16, maxWidth: 220 }}>
          <label className="label" htmlFor="rem-time">Time</label>
          <input id="rem-time" className="input" type="time" step="3600" value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onBlur={() => { if (validTime(custom) && custom !== s.time) save({ time: custom }); }} />
        </div>
      )}
    </section>
  );
}

// Q26: lead time per category, starting from the SRS defaults.
function LeadTimes({ s, save }) {
  const changed = Object.keys(s.leadDays).length > 0;
  return (
    <section className="card" aria-labelledby="lead-h" style={{ marginTop: 24, maxWidth: 1144 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 id="lead-h" className="h2">How early to remind me</h2>
        {changed && <button type="button" className="link-btn" onClick={() => save({ leadDays: {} })}>Reset to defaults</button>}
      </div>
      <p className="small" style={{ fontSize: 15, margin: '6px 0 16px' }}>Days before the date that an item counts as “use soon”. This also changes the Expiry tracker.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
        {CATEGORIES.map((c) => {
          const id = 'lead-' + c.replace(/[^a-z]/gi, '');
          const def = LEAD_DAYS[c] ?? DEFAULT_LEAD_DAYS;
          const v = leadFor(c, s.leadDays);
          return (
            <div key={c} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 14, background: 'var(--cream)' }}>
              <label htmlFor={id} style={{ flexGrow: 1, fontSize: 15, fontWeight: 700 }}>{c}</label>
              <select id={id} className="input" style={{ width: 110, height: 44, padding: '0 10px' }} value={v}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  save({ [`leadDays.${c}`]: n === def ? undefined : n });
                }}>
                {[0, 1, 2, 3, 4, 5, 7, 10, 14].map((n) => <option key={n} value={n}>{n === 0 ? 'On the day' : `${n} day${n === 1 ? '' : 's'}`}{n === def ? ' ★' : ''}</option>)}
              </select>
            </div>
          );
        })}
      </div>
      <p className="small" style={{ margin: '12px 0 0' }}>★ = default</p>
    </section>
  );
}

// F34: explain first, then ask. iPhone needs the Home Screen app (Q28).
function ThisDevice() {
  const { user, profile } = useAuth();
  const [sup, setSup] = useState(pushSupport());
  const [subscribed, setSubscribed] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);

  const [configured, setConfigured] = useState(true);
  useEffect(() => { deviceSubscribed().then(setSubscribed).catch(() => setSubscribed(false)); }, [sup.permission]);
  useEffect(() => { pushServerKey().then((k) => setConfigured(!!k)); }, []);
  // Allowed earlier, before push was connected to the server: subscribe this
  // device now, without asking again (the browser already said yes).
  const autoTried = useRef(false);
  useEffect(() => {
    if (autoTried.current || subscribed !== false || !configured || sup.permission !== 'granted') return;
    if (!profile || !profile.notifications || profile.notifications.permission !== 'granted') return;
    autoTried.current = true;
    enablePush(user).then(() => deviceSubscribed()).then(setSubscribed).catch(() => {});
  }, [subscribed, configured, sup.permission, profile, user]);

  const on = async () => {
    setBusy('on'); setError(null); setMsg(null);
    try {
      const p = await enablePush(user);
      setSup(pushSupport());
      setSubscribed(await deviceSubscribed());
      if (p === 'denied') setError('Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.');
    } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };
  const off = async () => {
    setBusy('off'); setError(null); setMsg(null);
    try { await disablePush(user); setSubscribed(false); } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };
  const test = async () => {
    setBusy('test'); setError(null); setMsg(null);
    try {
      const r = await sendTestReminder(user);
      const what = r.sent && r.sent.length ? r.sent.join(', ').replace('summary', 'daily summary').replace('urgent', 'urgent alert') : null;
      setMsg(!what ? 'Nothing to remind you about right now: no items you get reminders for are inside their window.'
        : !r.devices ? `Built: ${what}. No device has reminders turned on yet, so nothing was sent. Turn them on above.`
          : r.push ? `Sent to ${r.devices === 1 ? 'this device' : r.devices + ' devices'}: ${what}. It should appear in a few seconds.`
          : `Built: ${what}. Push keys aren’t set up on this server, so it was printed in the dev server terminal instead.`);
    } catch (err) { setError(friendlyError(err)); }
    setBusy(null);
  };

  let status;
  if (sup.needsInstall) status = 'On iPhone, reminders only work from the Home Screen app.';
  else if (!sup.supported) status = 'This browser can’t show notifications. You’ll still see reminders inside the app.';
  else if (sup.permission === 'denied') status = 'Notifications are blocked for this site in your browser.';
  else if (subscribed) status = 'Reminders are on for this device.';
  else if (sup.permission === 'granted' && !configured) status = 'Allowed, but push isn’t set up on this server yet. Reminders show inside the app.';
  else status = 'Reminders are off for this device.';

  return (
    <section className="card" aria-labelledby="dev-h" style={{ flex: '1 1 380px', maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 id="dev-h" className="h2" style={{ display: 'flex', alignItems: 'center', gap: 10 }}><BellIcon /> This device</h2>
      <p style={{ margin: 0, fontSize: 16, fontWeight: 700 }} aria-live="polite">{status}</p>
      {sup.needsInstall && (
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 15, lineHeight: 1.6 }}>
          <li>In Safari, tap <strong>Share</strong> (the square with an arrow).</li>
          <li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
          <li>Open FridgeWise from your Home Screen and come back here. Needs iOS 16.4 or later.</li>
        </ol>
      )}
      {sup.permission === 'denied' && <p className="small" style={{ margin: 0, fontSize: 15 }}>Click the lock icon next to the address, set Notifications to Allow, then reload.</p>}
      {error && <ErrorAlert>{error}</ErrorAlert>}
      {msg && <div className="alert alert-ok" role="status"><span className="alert-dot"><CheckIcon color="#fff" /></span><span>{msg}</span></div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {sup.supported && !sup.needsInstall && sup.permission !== 'denied' && !subscribed && (
          <button type="button" className="btn btn-primary btn-sm" onClick={on} disabled={!!busy}>{busy === 'on' ? <span className="spinner" /> : 'Turn on reminders'}</button>
        )}
        {subscribed && <button type="button" className="btn btn-secondary btn-sm" onClick={off} disabled={!!busy}>{busy === 'off' ? <span className="spinner" /> : 'Turn off on this device'}</button>}
        <button type="button" className="btn btn-secondary btn-sm" onClick={test} disabled={!!busy}>{busy === 'test' ? <span className="spinner" /> : 'Send a test reminder now'}</button>
      </div>
      {profile && profile.notifications && profile.notifications.permission === 'not-asked' && !subscribed && (
        <p className="small" style={{ margin: 0 }}>Without notifications, reminders still show at the top of Home and the Expiry tracker.</p>
      )}
    </section>
  );
}
