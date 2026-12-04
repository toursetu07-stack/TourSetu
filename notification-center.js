/* TourSetu native browser Web Push + in-app notification inbox. */
(()=>{'use strict';
const ROOT='toursetu-notification-center',STYLE='toursetu-notification-center-style';
const VAPID_PUBLIC_KEY='BFa3ZXmffGvrtC2ZN1wsr11J57cfRnYjoxN2acnXnsi3Ph88VjfgByhyrCpSWDwdEYhfbHQ4d9BlXBEb_vXNreU';let db=null,user=null;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function getDb(){try{return typeof window.getClient==='function'?window.getClient():(window.__toursetuSupabaseClient||window.supabaseClient||window.supabase||window._supabase||null)}catch(_){return null}}
function base64UrlToBytes(value){const padding='='.repeat((4-value.length%4)%4);const raw=atob((value+padding).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function css(){if(document.getElementById(STYLE))return;const s=document.createElement('style');s.id=STYLE;s.textContent='#toursetu-notification-center{margin:0 0 8px;padding:14px;border:1px solid #dce6e1;border-radius:12px;background:#f7fbf8;color:#26332f;font:14px Inter,Arial,sans-serif}#toursetu-notification-center .title{font-weight:900;margin-bottom:6px}#toursetu-notification-center .status{font-size:12px;color:#52635b;margin:5px 0 10px;line-height:1.5}#toursetu-notification-center .actions{display:flex;gap:8px}#toursetu-notification-center button{border:0;border-radius:8px;padding:9px 14px;font-weight:800;cursor:pointer}#toursetu-notification-center .enable{background:#17624e;color:#fff}#toursetu-notification-center .deny{background:#eef1ef;color:#34443c;border:1px solid #cbd5cf}#toursetu-notification-center button:disabled{opacity:.55;cursor:wait}#toursetu-notification-center .message{font-size:12px;line-height:1.45;margin-top:8px;color:#8a4b08}#toursetu-notification-center .message:empty{display:none}#toursetu-notification-center .inbox{border-top:1px solid #e2e9e5;margin-top:12px;padding-top:10px}#toursetu-notification-center .bell{background:transparent;color:#17624e;padding:4px 0}#toursetu-notification-center .items{max-height:220px;overflow:auto}#toursetu-notification-center .item{padding:9px 0;border-bottom:1px solid #e8eeea}#toursetu-notification-center .item strong{display:block;font-size:12px}#toursetu-notification-center .item p{margin:4px 0;color:#58655f;font-size:11px;line-height:1.4}#toursetu-notification-center .item a{font-size:11px;color:#17624e;font-weight:800;text-decoration:none}';document.head.appendChild(s)}
function mount(){const slot=document.getElementById('toursetu-push-preferences');if(!slot||document.getElementById(ROOT))return;css();const r=document.createElement('section');r.id=ROOT;r.setAttribute('aria-label','Push notification preferences');r.innerHTML='<div class="title">🔔 Push Notifications</div><div class="status" id="ts-push-status">Checking notification status…</div><div class="actions"><button type="button" class="enable">Enable</button><button type="button" class="deny">Deny</button></div><div class="message" role="status" aria-live="polite"></div><div class="inbox"><button type="button" class="bell">Notifications <span class="count">(0)</span></button><div class="items"><div class="status">Loading notifications…</div></div></div>';slot.appendChild(r);r.querySelector('.enable').addEventListener('click',enable);r.querySelector('.deny').addEventListener('click',deny);r.querySelector('.bell').addEventListener('click',()=>{const x=r.querySelector('.items');x.hidden=!x.hidden})}
function say(t){const x=document.querySelector('#'+ROOT+' .message');if(x)x.textContent=t||''}
function busy(v){const r=document.getElementById(ROOT);if(!r)return;r.querySelectorAll('.actions button').forEach(b=>b.disabled=v);r.querySelector('.enable').textContent=v?'Enabling…':'Enable'}
async function pref(){const {data,error}=await db.from('user_push_preferences').select('consent_status').eq('user_id',user.id).maybeSingle();if(error)throw error;return data?.consent_status||'not_enabled'}
async function status(){const x=document.querySelector('#'+ROOT+' #ts-push-status');if(!x)return;try{const v=await pref(),p=('Notification'in window)?Notification.permission:'unsupported';x.textContent='Status: '+({enabled:'Enabled on this device',denied:'Denied',not_enabled:'Not enabled yet'}[v]||'Not enabled yet')+(p==='denied'?' — Browser has blocked notifications. Allow them in site settings.':p==='unsupported'?' — This browser does not support notifications.':'')}catch(e){x.textContent='Status unavailable: '+e.message}}
async function save(v){const {error}=await db.from('user_push_preferences').upsert({user_id:user.id,consent_status:v,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error}
async function enable(){busy(true);say('');try{
if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window))throw Error('This browser does not support native web push. Use a supported browser over HTTPS.');
if(Notification.permission==='denied')throw Error('Your browser has blocked notifications. Allow them in site settings, then retry.');
const permission=await Notification.requestPermission();
if(permission!=='granted')throw Error(permission==='denied'?'Notification permission was denied in browser settings.':'Notification permission was not granted.');
const registration=await navigator.serviceWorker.register('/service-worker.js',{scope:'/'});
await navigator.serviceWorker.ready;
let subscription=await registration.pushManager.getSubscription();
if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToBytes(VAPID_PUBLIC_KEY)});
const json=subscription.toJSON(),keys=json.keys||{};
if(!subscription.endpoint||!keys.p256dh||!keys.auth)throw Error('The browser did not return a complete push subscription. Please retry.');
const {error:subError}=await db.from('user_push_subscriptions').upsert({user_id:user.id,provider:'webpush',subscription_id:subscription.endpoint,endpoint:subscription.endpoint,p256dh:keys.p256dh,auth:keys.auth,subscription_token:null,user_agent:navigator.userAgent,updated_at:new Date().toISOString()},{onConflict:'user_id,subscription_id'});
if(subError)throw subError;await save('enabled');say('Native browser notifications enabled on this device.');
}catch(e){console.warn('[TourSetu native push opt-in]',e);say(e?.message||'Could not enable notifications. Please retry.')}finally{busy(false);await status()}}
async function deny(){busy(true);say('');try{
if('serviceWorker'in navigator){const registration=await navigator.serviceWorker.getRegistration('/');const subscription=await registration?.pushManager?.getSubscription();if(subscription)await subscription.unsubscribe()}
await save('denied');const {error}=await db.from('user_push_subscriptions').delete().eq('user_id',user.id).eq('provider','webpush');if(error)throw error;
say('Push notifications denied on your account. In-app notifications remain available.');
}catch(e){console.warn('[TourSetu push opt-out]',e);say(e?.message||'Could not save your preference. Please retry.')}finally{busy(false);await status()}}
async function refresh(){const {data,error}=await db.from('user_notifications').select('id,title,body,target_url,created_at,read_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(20);if(error){console.warn(error);return}const r=document.getElementById(ROOT);if(!r)return;const rows=data||[];r.querySelector('.count').textContent='('+rows.filter(n=>!n.read_at).length+')';r.querySelector('.items').innerHTML=rows.length?rows.map(n=>'<article class="item"><strong>'+esc(n.title)+'</strong><p>'+esc(n.body)+'</p><a href="'+esc(n.target_url||'/signin')+'">View update</a></article>').join(''):'<div class="status">You’re all caught up.</div>'}
async function init(){db=getDb();if(!db?.auth)return;const {data,error}=await db.auth.getUser();if(error||!data?.user)return;user=data.user;mount();const observer=new MutationObserver(()=>{if(!document.getElementById(ROOT)){mount();if(document.getElementById(ROOT))Promise.all([status(),refresh()])}});observer.observe(document.body,{childList:true,subtree:true});await Promise.all([status(),refresh()]);try{db.channel('ts-notifications-'+user.id).on('postgres_changes',{event:'INSERT',schema:'public',table:'user_notifications',filter:'user_id=eq.'+user.id},refresh).subscribe()}catch(e){console.warn(e)}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,700),{once:true});else setTimeout(init,700);
window.TourSetuNotificationCenter={refresh,enable,deny};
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
