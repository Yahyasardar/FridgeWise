// One-off privacy clean-up: removes the `email` field from every kitchen
// member record (kitchens/{id}/members/{uid}). Older versions copied each
// person's email there, where every member of the kitchen could read it.
//
// Usage (from the app folder, with .env.local pointing at the real project):
//   node scripts/remove-member-emails.mjs          # dry run: only counts
//   node scripts/remove-member-emails.mjs --apply  # removes the emails
// Prints counts only, never the emails themselves.
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
Object.assign(process.env, loadEnv('development', root, ''));
const { initializeApp, cert } = await import('firebase-admin/app');
const { getFirestore, FieldValue } = await import('firebase-admin/firestore');

const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
const db = getFirestore(initializeApp({ credential: cert(account) }));
const apply = process.argv.includes('--apply');

const snap = await db.collectionGroup('members').get();
const withEmail = snap.docs.filter((d) => d.get('email') !== undefined);
console.log(`Project ${account.project_id}: ${snap.size} member records, ${withEmail.length} still have an email.`);

if (!apply) {
  console.log('Dry run. Run again with --apply to remove them.');
} else {
  for (let i = 0; i < withEmail.length; i += 400) {
    const batch = db.batch();
    withEmail.slice(i, i + 400).forEach((d) => batch.update(d.ref, { email: FieldValue.delete() }));
    await batch.commit();
  }
  console.log(`Removed the email from ${withEmail.length} member records.`);
}
