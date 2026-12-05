/* TourSetu native browser Web Push + in-app notification inbox. */
(()=>{'use strict';
const ROOT='toursetu-notification-center',STYLE='toursetu-notification-center-style';
const VAPID_PUBLIC_KEY='BBAQWjG2AAOQ4AR30hecc651jTM5Eh_3MMhobAcvFCTvDUMxwL9Yqh10ypG0VVU8VHbO-OTphaNzL8-GxHCSWFe';let db=null,user=null,bookingChannel=null,refreshTimer=null,refreshBusy=false;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function getDb(){try{return typeof window.getClient==='function'?window.getClient():(window.__toursetuSupabaseClient||window.supabaseClient||window.supabase||window._supabase||null)}catch(_){return null}}
function base64UrlToBytes(value){const padding='='.repeat((4-value.length%4)%4);const raw=atob((value+padding).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function bytesToBase64Url(value){const bytes=value instanceof ArrayBuffer?new Uint8Array(value):new Uint8Array(value||[]);let binary='';bytes.forEach(byte=>binary+=String.fromCharCode(byte));return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function hasCurrentApplicationServerKey(subscription){const actual=subscription?.options?.applicationServerKey;if(!actual)return false;const expected=base64UrlToBytes(VAPID_PUBLIC_KEY),received=new Uint8Array(actual);return expected.length===received.length&&expected.every((byte,index)=>byte===received[index])}
async function ensureCurrentSubscription(){
if(!('PushManager'in window)||Notification.permission!=='granted')return null;
const registration=await navigator.serviceWorker.register('/service-worker.js',{scope:'/'});
await navigator.serviceWorker.ready;
let subscription=await registration.pushManager.getSubscription();
if(subscription&&!hasCurrentApplicationServerKey(subscription)){
 const staleEndpoint=subscription.endpoint;
 const unsubscribed=await subscription.unsubscribe();
 if(!unsubscribed&&await registration.pushManager.getSubscription())throw Error('The old browser push subscription could not be removed. Please retry or reset this site notification permission.');
 const {error:cleanupError}=await db.from('user_push_subscriptions').delete().eq('user_id',user.id).eq('provider','webpush').eq('subscription_id',staleEndpoint);
 if(cleanupError)throw Error('Old browser subscription was removed, but Supabase could not clean up its stale row: '+cleanupError.message);
 subscription=null;
}
if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToBytes(VAPID_PUBLIC_KEY)});
const json=subscription.toJSON(),keys=json.keys||{},endpoint=subscription.endpoint;
if(!endpoint||!keys.p256dh||!keys.auth)throw Error('The browser did not return a complete push subscription. Please retry.');
const row={user_id:user.id,provider:'webpush',subscription_id:endpoint,endpoint,p256dh:keys.p256dh,auth:keys.auth,subscription_token:null,user_agent:navigator.userAgent,updated_at:new Date().toISOString()};
const {data:saved,error:saveError}=await db.from('user_push_subscriptions').upsert(row,{onConflict:'user_id,subscription_id'}).select('id,endpoint,subscription_id').single();
if(saveError)throw Error('Supabase rejected this device subscription upsert: '+saveError.message);
if(!saved?.id||saved.endpoint!==endpoint||saved.subscription_id!==endpoint)throw Error('Supabase did not confirm saving this exact browser endpoint. Please press Enable again.');
const {data:verified,error:verifyError}=await db.from('user_push_subscriptions').select('id').eq('user_id',user.id).eq('provider','webpush').eq('subscription_id',endpoint).maybeSingle();
if(verifyError)throw Error('Subscription was upserted, but Supabase could not verify the saved device row: '+verifyError.message);
if(!verified?.id)throw Error('Subscription upsert returned successfully, but this device row could not be found afterward.');
console.info('[TourSetu push] Subscription saved and verified for current user.',{subscriptionRowId:verified.id});
return subscription
}
function css(){if(document.getElementById(STYLE))return;const s=document.createElement('style');s.id=STYLE;s.textContent='#toursetu-push-preferences{display:block;width:100%;min-width:0;margin-top:2px}#toursetu-notification-center{width:100%;box-sizing:border-box;margin:0 0 8px;padding:14px;border:1px solid #dce6e1;border-radius:12px;background:#f7fbf8;color:#26332f;font:14px Inter,Arial,sans-serif}#toursetu-notification-center .title{font-weight:900;margin-bottom:6px}#toursetu-notification-center .status{font-size:12px;color:#52635b;margin:5px 0 10px;line-height:1.5}#toursetu-notification-center .actions{display:flex;gap:8px;flex-wrap:wrap}#toursetu-notification-center .actions button{flex:1 1 76px;padding:9px 8px}#toursetu-notification-center button{border:0;border-radius:8px;padding:9px 14px;font-weight:800;cursor:pointer}#toursetu-notification-center .enable{background:#17624e;color:#fff}#toursetu-notification-center .deny{background:#eef1ef;color:#34443c;border:1px solid #cbd5cf}#toursetu-notification-center .test{background:#fff;color:#17624e;border:1px solid #17624e}#toursetu-notification-center button:disabled{opacity:.55;cursor:wait}#toursetu-notification-center .message{font-size:12px;line-height:1.45;margin-top:8px;color:#8a4b08}#toursetu-notification-center .message:empty{display:none}#toursetu-notification-center .inbox{border-top:1px solid #e2e9e5;margin-top:12px;padding-top:10px}#toursetu-notification-center .bell{background:transparent;color:#17624e;padding:4px 0}#toursetu-notification-center .items{max-height:220px;overflow:auto}#toursetu-notification-center .item{padding:9px 0;border-bottom:1px solid #e8eeea}#toursetu-notification-center .item strong{display:block;font-size:12px}#toursetu-notification-center .item p{margin:4px 0;color:#58655f;font-size:11px;line-height:1.4}#toursetu-notification-center .item a{font-size:11px;color:#17624e;font-weight:800;text-decoration:none}';document.head.appendChild(s)}
function mount(){const slot=document.getElementById('toursetu-push-preferences');if(!slot)return;css();let r=document.getElementById(ROOT);if(!r){r=document.createElement('section');r.id=ROOT;r.setAttribute('aria-label','Push notification preferences');r.innerHTML='<div class="title">🔔 Push Notifications</div><div class="status" id="ts-push-status">Checking notification status…</div><div class="actions"><button type="button" class="enable">Enable</button><button type="button" class="deny">Deny</button><button type="button" class="test">Test Push</button></div><div class="message" role="status" aria-live="polite"></div><div class="inbox"><button type="button" class="bell">Notifications <span class="count">(0)</span></button><div class="items"><div class="status">Loading notifications…</div></div></div>';r.querySelector('.enable').addEventListener('click',enable);r.querySelector('.deny').addEventListener('click',deny);r.querySelector('.test').addEventListener('click',testPush);r.querySelector('.bell').addEventListener('click',()=>{const x=r.querySelector('.items');x.hidden=!x.hidden})}if(r.parentElement!==slot)slot.appendChild(r)}function say(t){const x=document.querySelector('#'+ROOT+' .message');if(x)x.textContent=t||''}
function busy(v){const r=document.getElementById(ROOT);if(!r)return;r.querySelectorAll('.actions button').forEach(b=>b.disabled=v);r.querySelector('.enable').textContent=v?'Working…':'Enable'}
async function pref(){const {data,error}=await db.from('user_push_preferences').select('consent_status').eq('user_id',user.id).maybeSingle();if(error)throw error;return data?.consent_status||'not_enabled'}
async function status(){const x=document.querySelector('#'+ROOT+' #ts-push-status');if(!x)return;try{const v=await pref(),p=('Notification'in window)?Notification.permission:'unsupported';let label=({enabled:'Enabled in account',denied:'Denied',not_enabled:'Not enabled yet'}[v]||'Not enabled yet');if(v==='enabled'){let endpoint='';if(p==='granted'&&'serviceWorker'in navigator){const registration=await navigator.serviceWorker.getRegistration('/');endpoint=(await registration?.pushManager?.getSubscription())?.endpoint||''}if(endpoint){const {data,error}=await db.from('user_push_subscriptions').select('id').eq('user_id',user.id).eq('provider','webpush').eq('subscription_id',endpoint).maybeSingle();if(error)throw error;label=data?.id?'Enabled — this device subscription is saved':'Account enabled, but this device subscription is not saved. Press Enable to repair.'}else{const {count,error}=await db.from('user_push_subscriptions').select('id',{count:'exact',head:true}).eq('user_id',user.id).eq('provider','webpush');if(error)throw error;label=count>0?'Account enabled — '+count+' other device subscription(s) saved':'Account enabled, but no device subscription is saved. Press Enable to repair.'}}x.textContent='Status: '+label+(p==='denied'?' — Browser has blocked notifications. Allow them in site settings.':p==='unsupported'?' — This browser does not support notifications.':'')}catch(e){x.textContent='Status unavailable: '+e.message}}
async function save(v){const {error}=await db.from('user_push_preferences').upsert({user_id:user.id,consent_status:v,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error}
async function enable(){busy(true);say('');try{
if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window))throw Error('This browser does not support native web push. Use a supported browser over HTTPS.');
if(Notification.permission==='denied')throw Error('Your browser has blocked notifications. Allow them in site settings, then retry.');
const permission=await Notification.requestPermission();
if(permission!=='granted')throw Error(permission==='denied'?'Notification permission was denied in browser settings.':'Notification permission was not granted.');
await ensureCurrentSubscription();await save('enabled');say('Native browser notifications enabled on this device.');
}catch(e){console.warn('[TourSetu native push opt-in]',e);say(e?.message||'Could not enable notifications. Please retry.')}finally{busy(false);await status()}}
async function testPush(){busy(true);say('Sending a test push to this signed-in account…');try{const {data,error}=await db.functions.invoke('send-booking-notification',{body:{action:'test_push'}});if(error)throw error;if(!data?.success)throw Error(data?.error||'The test push was not accepted.');const delivery=data.push_delivery||{},found=Number(delivery.found??delivery.subscriptionsFound??0),sent=Number(delivery.sent??0),failed=Number(delivery.failed??0),expired=Number(delivery.expired??0);if(sent>0)say('Test push sent: found '+found+', sent '+sent+', failed '+failed+', expired '+expired+'. The push provider accepted '+sent+' notification(s); check your device notification tray.');else say('Test push not sent: found '+found+', sent 0, failed '+failed+', expired '+expired+(delivery.skipped?' ('+delivery.skipped+')':'.'));console.info('[TourSetu test push]',data)}catch(e){console.error('[TourSetu test push]',e);say(e?.message||'Test push failed. Check Supabase subscription and function logs.')}finally{busy(false);await status()}}
async function deny(){busy(true);say('');try{
if('serviceWorker'in navigator){const registration=await navigator.serviceWorker.getRegistration('/');const subscription=await registration?.pushManager?.getSubscription();if(subscription)await subscription.unsubscribe()}
await save('denied');const {error}=await db.from('user_push_subscriptions').delete().eq('user_id',user.id).eq('provider','webpush');if(error)throw error;
say('Push notifications denied on your account. In-app notifications remain available.');
}catch(e){console.warn('[TourSetu push opt-out]',e);say(e?.message||'Could not save your preference. Please retry.')}finally{busy(false);await status()}}
async function refresh(){const {data,error}=await db.from('user_notifications').select('id,title,body,target_url,created_at,read_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(20);if(error){console.warn(error);return}const r=document.getElementById(ROOT);if(!r)return;const rows=data||[];r.querySelector('.count').textContent='('+rows.filter(n=>!n.read_at).length+')';r.querySelector('.items').innerHTML=rows.length?rows.map(n=>'<article class="item"><strong>'+esc(n.title)+'</strong><p>'+esc(n.body)+'</p><a href="'+esc(n.target_url||'/signin')+'">View update</a></article>').join(''):'<div class="status">You’re all caught up.</div>'}
async function refreshActiveDashboard(){if(refreshBusy||!user?.id)return;refreshBusy=true;try{if(document.querySelector('.toursetu-agency-dashboard')){const {data,error}=await db.from('bookings').select('status').eq('agency_id',user.id);if(error)throw error;const count=(data||[]).filter(row=>String(row.status||'').toLowerCase()==='pending').length;const badge=document.getElementById('bell-badge'),side=document.getElementById('side-notif-count');if(badge){badge.textContent=String(count);badge.style.display=count>0?'block':'none'}if(side){side.textContent=String(count);side.style.display=count>0?'inline-block':'none'}}}catch(e){console.warn('[TourSetu silent dashboard count refresh]',e)}finally{refreshBusy=false}}
function startBookingSync(){if(bookingChannel)db.removeChannel(bookingChannel);bookingChannel=db.channel('ts-booking-live-'+user.id);['bookings','hotel_bookings','driver_service_requests','agency_package_bookings','user_notifications'].forEach(table=>{bookingChannel.on('postgres_changes',{event:'*',schema:'public',table},()=>{void refreshActiveDashboard();void refresh()})});bookingChannel.subscribe((state)=>{if(state!=='SUBSCRIBED')console.warn('[TourSetu live dashboard sync] Realtime status:',state)});if(refreshTimer)clearInterval(refreshTimer);refreshTimer=setInterval(()=>{void refreshActiveDashboard();void refresh()},15000)}
let initializedUserId='';async function init(){db=getDb();if(!db?.auth)return;const {data,error}=await db.auth.getUser();if(error||!data?.user)return;if(initializedUserId===data.user.id&&document.getElementById(ROOT))return;initializedUserId=data.user.id;user=data.user;mount();const observer=new MutationObserver(()=>{const before=document.getElementById(ROOT)?.parentElement;mount();const current=document.getElementById(ROOT);if(current&&current.parentElement!==before)Promise.all([status(),refresh()])});observer.observe(document.body,{childList:true,subtree:true});await Promise.all([status(),refresh()]);try{if('serviceWorker'in navigator)await navigator.serviceWorker.register('/service-worker.js',{scope:'/'});startBookingSync();const consent=await pref();if(consent==='enabled'&&Notification.permission==='granted'){await ensureCurrentSubscription().catch(e=>{console.warn('[TourSetu VAPID key rotation] Subscription refresh deferred:',e);say('Push subscription repair failed: '+(e?.message||'Unknown database or browser error'))})}}catch(e){console.warn('[TourSetu live dashboard sync] Initialization deferred:',e)}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,700),{once:true});else setTimeout(init,700);const authClient=getDb();authClient?.auth?.onAuthStateChange((event,session)=>{if(event==='SIGNED_IN'&&session?.user){initializedUserId='';user=session.user;void init()}else if(event==='SIGNED_OUT'){initializedUserId='';user=null;document.getElementById(ROOT)?.remove();document.getElementById('toursetu-push-preferences')?.remove()}});
window.TourSetuNotificationCenter={refresh,enable,deny,testPush};
})();

// Remove registrations from the retired push SDK both on page load and when
// the root worker announces its activation.
const cleanupRetiredPushWorkers = async () => {
  const retiredWorkerName = String.fromCharCode(79,110,101,83,105,103,110,97,108,83,68,75,87,111,114,107,101,114);
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.filter(registration => {
      const workers = [registration.active, registration.waiting, registration.installing].filter(Boolean);
      return workers.some(worker => worker.scriptURL.toLowerCase().includes(retiredWorkerName.toLowerCase()));
    }).map(registration => registration.unregister()));
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.filter(name => name.toLowerCase().includes(retiredWorkerName.toLowerCase())).map(name => caches.delete(name)));
  } catch (error) {
    console.warn('Retired service-worker cleanup was deferred:', error);
  }
};
if ('serviceWorker' in navigator) {
  void cleanupRetiredPushWorkers();
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'TOURSETU_CLEANUP_RETIRED_WORKERS') {
      void cleanupRetiredPushWorkers();
    }
  });
}
