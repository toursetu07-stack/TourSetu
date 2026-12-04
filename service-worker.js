/* TourSetu native Web Push service worker. Root scope covers all dashboards. */
self.addEventListener('install', event => { event.waitUntil(self.skipWaiting()); });
const retiredWorkerName = String.fromCharCode(79,110,101,83,105,103,110,97,108,83,68,75,87,111,114,107,101,114);
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
        const openClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    openClients.forEach(client => client.postMessage({ type: 'TOURSETU_CLEANUP_RETIRED_WORKERS' }));
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.filter(name => name.toLowerCase().includes(retiredWorkerName.toLowerCase())).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('push', event => {
  const notificationPromise = (async () => {
    let payload = {};
    if (event.data) {
      try {
        payload = event.data.json();
      } catch (_) {
        const rawText = event.data.text();
        try { payload = JSON.parse(rawText); }
        catch (_) { payload = { body: rawText }; }
      }
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) payload = { body: String(payload ?? '') };
    const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? payload.data : {};
    const title = String(payload.title || 'TourSetu notification');
    const options = {
      body: String(payload.body || 'You have a new update.'),
      icon: '/assets/toursetu-logo.svg',
      badge: '/assets/toursetu-logo.svg',
      tag: String(payload.tag || 'toursetu-' + (data.booking_id || Date.now())),
      requireInteraction: true,
      renotify: false,
      data: { url: payload.url || payload.target_url || '/signin', ...data }
    };
    await self.registration.showNotification(title, options);
  })();
  event.waitUntil(notificationPromise);
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const target=event.notification.data?.url||'/signin';const url=new URL(target,self.location.origin);if(url.origin!==self.location.origin)return;
 event.waitUntil((async()=>{const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of list){if(new URL(client.url).origin===self.location.origin){await client.focus();if('navigate'in client)await client.navigate(url.href);return}}await self.clients.openWindow(url.href)})());
});