// GET /api/cron/reminders   Epic 5 scheduled run (FR5.1: "scheduled function").
//
// Call it once an hour with "Authorization: Bearer <CRON_SECRET>". Each
// person gets their reminders in the hour they picked, in their time zone.
// The repo's GitHub Action (.github/workflows/reminders.yml) calls it hourly;
// Vercel's own cron on the free plan only runs once a day, which would ignore
// people's chosen times.
import crypto from 'node:crypto';
import { runAll } from '../_lib/reminders.js';

function authorized(req) {
  const want = process.env.CRON_SECRET;
  if (!want) return false;
  const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method-not-allowed' });
  }
  if (!authorized(req)) return res.status(401).json({ error: 'unauthorized' });
  try {
    return res.status(200).json(await runAll());
  } catch (err) {
    console.error('[cron]', err);
    return res.status(500).json({ error: 'server-error' });
  }
}
