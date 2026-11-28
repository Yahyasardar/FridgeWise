// Epic 7: what the person sees about sync (F49, F51).
import { useEffect, useState } from 'react';
import { subscribe, state, dismissFailure } from '../lib/sync';
import { useOnline } from './ui';

export function useSync() {
  const [s, setS] = useState(state());
  useEffect(() => subscribe(setS), []);
  return s;
}

const changes = (n) => `${n} ${n === 1 ? 'change' : 'changes'}`;

// Kitchen bar badge: synced / syncing N / offline with N saved on this device.
export function SyncBadge() {
  const online = useOnline();
  const { pending } = useSync();
  let cls = 'ok'; let text = 'All changes synced';
  if (!online) { cls = 'off'; text = pending ? `Offline · ${changes(pending)} saved on this device` : 'Offline · saved on this device'; }
  else if (pending) { cls = 'busy'; text = `Syncing ${changes(pending)}…`; }
  return <span role="status" className={'sync ' + cls}><i aria-hidden="true" />{text}</span>;
}

// F51: a change the server refused after the screen had moved on, e.g.
// taking out an item someone else had already removed.
export function SyncNotices() {
  const { failures } = useSync();
  if (!failures.length) return null;
  return (
    <div className="sync-notices" aria-live="assertive">
      {failures.map((f) => (
        <div key={f.id} className="alert alert-error" role="alert" style={{ alignItems: 'center' }}>
          <span style={{ flexGrow: 1 }}><strong>Not saved: {f.label}.</strong> {f.why[0].toUpperCase() + f.why.slice(1)}. Your screen now shows the latest version.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => dismissFailure(f.id)}>OK</button>
        </div>
      ))}
    </div>
  );
}
