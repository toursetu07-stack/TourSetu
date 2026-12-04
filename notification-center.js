/* TourSetu notification inbox + OneSignal opt-in. Server-authored notifications only. */
(() => {
'use strict';
const ROOT='toursetu-notification-center', STYLE='toursetu-notification-center-style';
let db=null,user=null,channel=null,isOpen=false;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function getDb(){try{if(typeof window.getClient==='function')return window.getClient();return window.__toursetuSupabaseClient||window.supabaseClient||window.supabase||window._supabase||null;}catch(_){return null;}}
function styles(){if(document.getElementById(STYLE))return;const s=document.createElement('style');s.id=STYLE;s.textContent=`
#${ROOT}{position:fixed;right:18px;bottom:18px;z-index:999990;font:14px Inter,Arial,sans-serif;color:#26332f}
#${ROOT} .bell{border:0;border-radius:999px;background:#174d40;color:#fff;padding:12px 16px;box-shadow:0 6px 24px #102e2833;font-weight:800;cursor:pointer}
#${ROOT} .count{display:inline-grid;place-items:center;min-width:19px;height:19px;margin-left:6px;border-radius:99px;background:#ff9f43;color:#1f2937;font-size:11px}
#${ROOT} .panel{display:none;position:absolute;right:0;bottom:58px;width:min(370px,calc(100vw - 28px));max-height:min(70vh,560px);overflow:auto;background:#fff;border:1px solid #e2e8e4;border-radius:16px;box-shadow:0 18px 50px #102e2830}
#${ROOT}.open .panel{display:block}#${ROOT} .head{padding:15px 16px;border-bottom:1px solid #edf0ee;display:flex;justify-content:space-between}
#${ROOT} .enable{margin:12px;padding:12px;border-radius:12px;background:#fff7ed;border:1px solid #fed7aa}
#${ROOT} .enable button{margin-top:8px;border:0;border-radius:8px;background:#174d40;color:white;padding:9px 12px;font-weight:700;cursor:pointer}
#${ROOT} .item{padding:13px 16px;border-bottom:1px solid #f0f2f1}#${ROOT} .item.unread{background:#f4faf6}
#${ROOT} .item strong{display:block;font-size:13px}#${ROOT} .item p{margin:5px 0;color:#58655f;font-size:12px;line-height:1.45}
#${ROOT} .item a{color:#17624e;font-weight:700;text-decoration:none;font-size:12px}#${ROOT} .empty{padding:22px;text-align:center;color:#77827c;font-size:13px}
@media(max-width:600px){#${ROOT}{right:12px;bottom:12px}}`;document.head.appendChild(s);}
function mount(){if(document.getElementById(ROOT))return;styles();const r=document.createElement('div');r.id=ROOT;r.innerHTML='<section class="panel" aria-label="Notifications"><header class="head"><strong>Notifications</strong><button type="button" class="close" aria-label="Close">×</button></header><div class="enable"><strong>Enable Instant Booking Alerts</strong><div>Receive booking updates when TourSetu is in the background.</div><button type="button" class="enable-button">Enable alerts</button></div><div class="items"><div class="empty">Loading notifications…</div></div></section><button type="button" class="bell" aria-expanded="false">🔔 <span class="count">0</span></button>';document.body.appendChild(r);
r.querySelector('.bell').addEventListener('click',()=>{isOpen=!isOpen;r.classList.toggle('open',isOpen);r.querySelector('.bell').setAttribute('aria-expanded',String(isOpen));});
r.querySelector('.close').addEventListener('click',()=>{isOpen=false;r.classList.remove('open');});
r.querySelector('.enable-button').addEventListener('click',enable);
r.querySelector('.items').addEventListener('click',async e=>{const a=e.target.closest('[data-id]');if(!a)return;await db.from('user_notifications').update({read_at:new Date().toISOString()}).eq('id',a.dataset.id).eq('user_id',user.id);refresh();});
}
async function enable(){const b=document.querySelector('#'+ROOT+' .enable-button');b.disabled=true;b.textContent='Enabling…';try{if(!window.OneSignalDeferred)throw Error('Push service is not loaded. Refresh and retry.');window.OneSignalDeferred.push(async OS=>{try{await OS.Notifications.requestPermission();await OS.User.PushSubscription.optIn();const sub=OS.User.PushSubscription;if(sub?.id){const {error}=await db.from('user_push_subscriptions').upsert({user_id:user.id,provider:'onesignal',subscription_id:String(sub.id),subscription_token:sub.token?String(sub.token):null,user_agent:navigator.userAgent},{onConflict:'user_id,subscription_id'});if(error)throw error;}b.textContent='Alerts enabled';b.disabled=false;}catch(e){console.warn(e);b.textContent='Try again';b.disabled=false;}});}catch(e){console.warn(e);b.textContent='Try again';b.disabled=false;}}
async function refresh(){if(!db||!user)return;const {data,error}=await db.from('user_notifications').select('id,title,body,target_url,created_at,read_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(30);if(error){console.warn('Notification inbox:',error);return;}const rows=data||[],root=document.getElementById(ROOT);if(!root)return;root.querySelector('.count').textContent=String(rows.filter(n=>!n.read_at).length);root.querySelector('.items').innerHTML=rows.length?rows.map(n=>'<article class="item '+(!n.read_at?'unread':'')+'"><strong>'+esc(n.title)+'</strong><p>'+esc(n.body)+'</p><a href="'+esc(n.target_url||'/signin')+'" data-id="'+esc(n.id)+'">View update</a><p>'+esc(new Date(n.created_at).toLocaleString())+'</p></article>').join(''):'<div class="empty">You’re all caught up.</div>';}
async function init(){db=getDb();if(!db?.auth)return;const {data,error}=await db.auth.getUser();if(error||!data?.user)return;user=data.user;mount();await refresh();try{channel=db.channel('ts-notifications-'+user.id).on('postgres_changes',{event:'INSERT',schema:'public',table:'user_notifications',filter:'user_id=eq.'+user.id},refresh).subscribe();}catch(e){console.warn(e);}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,800),{once:true});else setTimeout(init,800);
window.TourSetuNotificationCenter={refresh};
})();