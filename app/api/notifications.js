// POST /api/notifications  { action, ... }   Epic 5 (F34–F40)
//   subscribe   { subscription, tz }  save this device for web push
//   unsubscribe { endpoint }          forget this device
//   test        {}                    send this person's reminders right now
//   act         { token, what }       Snooze / Dismiss pressed on a notification
// Everything except "act" needs "Authorization: Bearer <Firebase ID token>".
// "act" carries a signed token instead, because the service worker has no
// signed-in session.
import { postHandler } from './_lib/http.js';
import { requireUser, ApiError } from './_lib/auth.js';
import { saveSubscription, removeSubscription, readAction, pushConfigured } from './_lib/push.js';
import { runForUser, actOnToken } from './_lib/reminders.js';

export default postHandler(async (body, { headers }) => {
  const action = body.action;
  if (action === 'act') {
    const data = readAction(body.token);
    if (!data || !data.uid) throw new ApiError(400, 'push/bad-token');
    if (!['snooze', 'dismiss'].includes(body.what)) throw new ApiError(400, 'push/bad-action');
    return { status: 200, body: await actOnToken(data, body.what) };
  }

  const token = await requireUser(headers);
  switch (action) {
    case 'subscribe':
      await saveSubscription(token.uid, body.subscription, headers['user-agent']);
      return { status: 200, body: { ok: true, push: pushConfigured() } };
    case 'unsubscribe':
      await removeSubscription(token.uid, body.endpoint);
      return { status: 200, body: { ok: true } };
    case 'test':
      return { status: 200, body: { ...(await runForUser(token.uid, { force: true })), push: pushConfigured() } };
    default:
      throw new ApiError(400, 'bad-action');
  }
});
