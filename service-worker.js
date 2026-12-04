/* TourSetu native Web Push service worker. Root scope covers all dashboards. */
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
self.addEventListener('push',event=>{
 let payload={};try{payload=event.data?event.data.json():{}}catch(_){payload={body:event.data?.text?.()||''}}
 const title=String(payload.title||'TourSetu notification');
 const options={body:String(payload.body||'You have a new update.'),data:{url:payload.url||payload.target_url||'/signin',...(payload.data||{})},tag:payload.tag||'toursetu-'+(payload.data?.booking_id||Date.now()),renotify:false};
 event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const target=event.notification.data?.url||'/signin';const url=new URL(target,self.location.origin);if(url.origin!==self.location.origin)return;
 event.waitUntil((async()=>{const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of list){if(new URL(client.url).origin===self.location.origin){await client.focus();if('navigate'in client)await client.navigate(url.href);return}}await self.clients.openWindow(url.href)})());
});