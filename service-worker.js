/* TourSetu native Web Push service worker. Root scope covers all dashboards. */
self.addEventListener('push',event=>{
 let payload={};try{payload=event.data?event.data.json():{}}catch(_){payload={body:event.data?.text?.()||''}}
 const title=String(payload.title||'TourSetu notification');
 const options={body:String(payload.body||'You have a new update.'),icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',data:{url:payload.url||payload.target_url||'/signin',...(payload.data||{})},tag:payload.tag||'toursetu-'+(payload.data?.booking_id||Date.now()),renotify:false};
 event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const target=event.notification.data?.url||'/signin';const url=new URL(target,self.location.origin);if(url.origin!==self.location.origin)return;
 event.waitUntil((async()=>{const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of list){if(new URL(client.url).origin===self.location.origin){await client.focus();if('navigate'in client)await client.navigate(url.href);return}}await self.clients.openWindow(url.href)})());
});