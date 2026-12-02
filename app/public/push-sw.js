// Epic 5: shows reminder notifications and handles their buttons (FR5.1, F39).
// In production this file is loaded into the app's service worker
// (vite.config.js, workbox.importScripts). In local dev, where there is no
// app service worker, src/lib/reminders.js registers it on its own.
/* eslint-env serviceworker */

self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch { msg = { title: 'FridgeWise', body: event.data && event.data.text() }; }
  const title = msg.title || 'FridgeWise';
  event.waitUntil(self.registration.showNotification(title, {
    body: msg.body || '',
    tag: msg.tag || 'fw',
    renotify: true,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    requireInteraction: msg.tag === 'fw-urgent',
    actions: (msg.actions || []).slice(0, 2),
    data: { url: msg.url || '/kitchen/expiry', token: msg.token || null }
  }));
});

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const data = n.data || {};
  n.close();
  if ((event.action === 'snooze' || event.action === 'dismiss') && data.token) {
    event.waitUntil(fetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'act', what: event.action, token: data.token })
    }).catch(() => {}));
    return;
  }
  // Opens the expiring-soon view (FR5.1 outputs), reusing an open tab.
  const url = new URL(data.url || '/kitchen/expiry', self.location.origin).href;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const t of tabs) {
      if (new URL(t.url).origin === self.location.origin) {
        await t.focus();
        if ('navigate' in t) return t.navigate(url);
        return undefined;
      }
    }
    return self.clients.openWindow(url);
  })());
});
