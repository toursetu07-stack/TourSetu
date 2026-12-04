/* Admin-only Independent Taxi UTR review. */
(() => {
 'use strict';
 const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{},db=window.supabase?.createClient?.(cfg.url,cfg.publishableKey),$=id=>document.getElementById(id);
 const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const phone=v=>{let p=String(v||'').replace(/\D/g,'');if(p.length===10)p='91'+p;return /^91[6-9]\d{9}$/.test(p)?p:'';};
 const wa=(n,t)=>{const p=phone(n);if(p)window.open('https://wa.me/'+p+'?text='+encodeURIComponent(t),'_blank','noopener,noreferrer');};
 let rows=[],contacts=new Map();
 const status=t=>{if($('taxi-admin-status'))$('taxi-admin-status').textContent=t;};
 async function authorize(){
  if(!db)return false;
  const {data,error}=await db.auth.getSession();if(error)throw error;
  const session=data?.session;if(!session?.user?.id)return false;
  const {data:user,error:userError}=await db.auth.getUser();if(userError||!user?.user?.id||user.user.id!==session.user.id)return false;
  const {data:admin,error:adminError}=await db.from('toursetu_admin_users').select('user_id').eq('user_id',user.user.id).maybeSingle();
  return !adminError&&!!admin;
 }
 async function refresh(){
  status('Loading taxi requests and UTRs…');
  const {data,error}=await db.from('driver_service_requests').select('id,customer_id,driver_id,vehicle_id,trip_details,status,payment_status,driver_base_amount,platform_commission_amount,customer_total_amount,utr_number,utr_status,utr_verification_note,created_at').order('created_at',{ascending:false}).limit(500);
  if(error){status('Taxi bookings load failed: '+error.message);return;}
  rows=data||[];
  const results=await Promise.all(rows.map(async r=>{const {data,error}=await db.rpc('get_driver_service_request_admin_contacts',{p_request_id:r.id});return [r.id,error?{}:(Array.isArray(data)?data[0]||{}:data||{})];}));
  contacts=new Map(results);render();
 }
 function render(){
  const body=$('taxi-bookings-body');if(!body)return;body.replaceChildren();
  const filter=$('taxi-status-filter')?.value||'';
  const q=($('taxi-booking-search')?.value||'').trim().toLowerCase();
  const list=rows.filter(r=>(!filter||r.utr_status===filter)&&[r.id,r.utr_number,r.trip_details?.customer_name,r.trip_details?.driver_name,r.trip_details?.pickup,r.trip_details?.drop].some(v=>String(v||'').toLowerCase().includes(q)));
  if(!list.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.textContent='No matching taxi bookings.';tr.append(td);body.append(tr);return;}
  list.forEach(r=>{
   const t=r.trip_details||{},c=contacts.get(r.id)||{},tr=document.createElement('tr');
   const td=(html)=>{const x=document.createElement('td');x.innerHTML=html;return x;};
   const route='<strong>'+esc(t.customer_name||'Customer')+'</strong><br>'+esc(t.vehicle_type||'Taxi')+' · '+esc(t.vehicle_model||'')+'<br><small>Driver: '+esc(t.driver_name||'Driver')+'</small>';
   const trip='Pickup: '+esc(t.pickup||'—')+'<br>Drop: '+esc(t.drop||'—')+'<br>Date: '+esc(t.travel_date||'—')+' '+esc(t.pickup_time||'');
   const split='Base: <strong>'+money(r.driver_base_amount)+'</strong><br>15% Commission: '+money(r.platform_commission_amount)+'<br>Total: <strong>'+money(r.customer_total_amount)+'</strong>';
   const state=esc(r.utr_status||'not_submitted')+(r.utr_verification_note?'<br><small>'+esc(r.utr_verification_note)+'</small>':'');
   const action=r.utr_status==='pending_verification'?'<button data-taxi-verify="paid" data-id="'+r.id+'">Confirm UTR</button> <button data-taxi-verify="rejected" data-id="'+r.id+'">Reject UTR</button>':'—';
   tr.append(td(route),td(trip),td(split),td('<strong>'+esc(r.utr_number||'—')+'</strong>'),td(state),td(action));
   const customerText='TourSetu taxi request '+r.id+' · '+(t.pickup||'—')+' to '+(t.drop||'—')+' · '+(t.travel_date||'—')+' · Driver base: '+money(r.driver_base_amount)+' payable directly at pickup · 15% TourSetu commission: '+money(r.platform_commission_amount)+' · Total: '+money(r.customer_total_amount)+' · UTR: '+(r.utr_number||'—');
   const driverText='TourSetu taxi booking '+r.id+' · '+(t.pickup||'—')+' to '+(t.drop||'—')+' · '+(t.travel_date||'—')+' · Vehicle: '+(t.vehicle_type||'Taxi')+' '+(t.vehicle_model||'')+' · Collect 100% driver base '+money(r.driver_base_amount)+' directly at pickup. TourSetu 15% commission '+money(r.platform_commission_amount)+' is paid upfront. UTR: '+(r.utr_number||'—');
   const extra=document.createElement('tr'),extraCell=document.createElement('td');extraCell.colSpan=6;extraCell.style.cssText='padding:8px 12px 16px;';
   const cust=document.createElement('button');cust.textContent='WhatsApp customer';cust.addEventListener('click',()=>wa(c.customer_phone,customerText));
   const driver=document.createElement('button');driver.textContent='WhatsApp driver/vendor';driver.disabled=!phone(c.driver_phone);driver.title=driver.disabled?'Driver WhatsApp is unavailable':'';driver.addEventListener('click',()=>wa(c.driver_phone,driverText));
   extraCell.append(cust,driver);extra.append(extraCell);body.append(tr,extra);
  });
 }
 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-taxi-verify]');if(!b)return;
  const r=rows.find(x=>x.id===b.dataset.id);if(!r)return;
  const decision=b.dataset.taxiVerify;
  const note=decision==='rejected'?(window.prompt('Reason for rejecting this taxi UTR:')||'UTR rejected by admin'):'';
  if(decision==='rejected'&&!note.trim())return;
  if(!window.confirm('Mark taxi UTR '+r.utr_number+' as '+decision+'?'))return;
  b.disabled=true;
  const {error}=await db.rpc('verify_driver_service_request_utr',{p_request_id:r.id,p_decision:decision,p_note:note});
  if(error){status('UTR verification failed: '+error.message);b.disabled=false;return;}
  if(decision==='paid'){const {error:notifyError}=await db.functions.invoke('send-booking-notification',{body:{action:'payment_confirmed',booking_type:'driver',booking_id:r.id}});if(notifyError)console.warn('Taxi commission payment notification deferred:',notifyError.message);}
  status('Taxi UTR '+decision+'. Contact reveal follows verified payment only.');await refresh();
 });
 $('taxi-admin-refresh')?.addEventListener('click',refresh);
 $('taxi-status-filter')?.addEventListener('change',render);
 $('taxi-booking-search')?.addEventListener('input',render);
 async function init(){
  $('taxi-admin-panel').hidden=true;
  try{if(await authorize()){$('taxi-admin-panel').hidden=false;await refresh();}}
  catch(e){console.error('Taxi admin authorization failed',e);status('Taxi admin panel remains locked: '+e.message);}
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>void init(),{once:true});else void init();
})();
