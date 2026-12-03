/* Independent Taxi 15% commission-on-top manual UPI checkout. */
(() => {
 'use strict';
 const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{},upi=window.TOURSETU_MANUAL_UPI_CONFIG||{};
 const db=window.supabase?.createClient?.(cfg.url,cfg.publishableKey);
 const $=id=>document.getElementById(id);
 const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
 const phone=v=>String(v||'').replace(/\D/g,'');
 let channel=null;
 function notifyAdminText(r){
  const t=r.trip_details||{};
  return ['TourSetu Independent Taxi UTR submitted / payment update','Request ID: '+r.id,'Customer: '+(t.customer_name||'Customer'),'Pickup: '+(t.pickup||'—'),'Drop: '+(t.drop||'—'),'Travel date: '+(t.travel_date||'—'),'Vehicle: '+(t.vehicle_type||'Taxi')+' '+(t.vehicle_model||''),'Driver: '+(t.driver_name||'Driver'),'Driver Base (100%, payable directly at pickup): '+money(r.driver_base_amount),'TourSetu Commission (15%, paid upfront): '+money(r.platform_commission_amount),'Customer Total: '+money(r.customer_total_amount),'UTR: '+(r.utr_number||'Not submitted'),'UTR status: '+(r.utr_status||'not_submitted')].join('\n');
 }
 function notifyButton(r){
  const b=document.createElement('a');b.href='https://wa.me/919286166994?text='+encodeURIComponent(notifyAdminText(r));b.target='_blank';b.rel='noopener noreferrer';b.textContent='Notify Admin on WhatsApp';b.style.cssText='display:inline-block;padding:10px 13px;border-radius:9px;background:#128c7e;color:#fff;font-weight:800;text-decoration:none;';return b;
 }
 function openPayment(r){
  if(!db||r.payment_status==='paid'||r.utr_status==='pending_verification')return;
  const old=$('taxi-manual-upi-modal');old?.remove();
  const amount=Number(r.platform_commission_amount||0);if(!(amount>0))return;
  const overlay=document.createElement('div');overlay.id='taxi-manual-upi-modal';overlay.style.cssText='position:fixed;inset:0;z-index:100005;background:#101828cc;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;';
  const panel=document.createElement('section');panel.style.cssText='width:min(520px,100%);max-height:calc(100vh - 32px);overflow:auto;background:#fff;border-radius:18px;padding:22px;display:grid;gap:13px;font-family:inherit;';
  const title=document.createElement('h2');title.textContent='Pay TourSetu Platform Commission';title.style.cssText='margin:0;color:#173b32;';
  const split=document.createElement('div');split.style.cssText='padding:14px;background:#f4faf7;border:1px solid #d6eee2;border-radius:12px;line-height:1.9;';
  split.textContent='Driver Base (100%, payable directly to driver at pickup): '+money(r.driver_base_amount)+'\nTourSetu Commission (15%, due now): '+money(amount)+'\nCustomer Total: '+money(r.customer_total_amount);
  split.style.whiteSpace='pre-line';
  const upiId=String(upi.upiId||'manish66884@okicici'),payee=upi.payeeName||'TourSetu';
  const params=new URLSearchParams({pa:upiId,pn:payee,am:amount.toFixed(2),cu:'INR',tn:'Taxi '+r.id+' TourSetu Commission'});
  const uri='upi://pay?'+params.toString();
  const qr=document.createElement('img');qr.alt='UPI QR for exact TourSetu taxi commission';qr.width=210;qr.height=210;qr.style.cssText='width:210px;height:210px;object-fit:contain;justify-self:center';qr.src='https://api.qrserver.com/v1/create-qr-code/?size=240x240&format=png&data='+encodeURIComponent(uri);
  const copy=document.createElement('button');copy.type='button';copy.textContent='Copy UPI ID';copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(upiId);copy.textContent='UPI ID copied';}catch{copy.textContent=upiId;}});
  const open=document.createElement('a');open.href=uri;open.textContent='Open UPI App';open.style.cssText='display:block;text-align:center;padding:11px;background:#0b805d;color:#fff;border-radius:9px;text-decoration:none;font-weight:800;';
  const form=document.createElement('form');form.style.cssText='display:grid;gap:10px;';
  const label=document.createElement('label');label.textContent='12-digit UTR';label.style.cssText='display:grid;gap:6px;font-weight:800;';
  const input=document.createElement('input');input.type='text';input.inputMode='numeric';input.autocomplete='off';input.maxLength=12;input.pattern='[0-9]{12}';input.required=true;input.placeholder='Enter exactly 12 digits';input.style.cssText='min-height:46px;padding:10px;border:1px solid #cbd5e1;border-radius:9px;font-size:16px;letter-spacing:2px;';
  input.addEventListener('input',()=>{input.value=input.value.replace(/\D/g,'').slice(0,12);});
  label.append(input);
  const status=document.createElement('p');status.setAttribute('role','status');status.style.cssText='margin:0;color:#b42318;font-size:13px;';
  const submit=document.createElement('button');submit.type='submit';submit.textContent='Submit UTR for Verification';submit.style.cssText='min-height:46px;border:0;border-radius:9px;background:#ff9f43;color:#263238;font-weight:900;';
  const close=document.createElement('button');close.type='button';close.textContent='Close';close.style.cssText='min-height:42px;border:1px solid #d0d5dd;border-radius:9px;background:#fff;';close.addEventListener('click',()=>overlay.remove());
  form.append(label,status,submit);panel.append(title,split,qr,copy,open,form,close);overlay.append(panel);overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});
  form.addEventListener('submit',async e=>{e.preventDefault();const utr=input.value.trim();if(!/^\d{12}$/.test(utr)){status.textContent='Enter the exact 12-digit UTR.';return;}submit.disabled=true;status.textContent='Submitting securely…';try{const {error}=await db.rpc('submit_driver_service_request_utr',{p_request_id:r.id,p_utr_number:utr});if(error)throw error;status.style.color='#067647';status.textContent='UTR submitted. Admin verification is pending; duplicate submission is locked.';submit.textContent='UTR Submitted';await renderTaxiRequests();setTimeout(()=>overlay.remove(),900);}catch(err){status.style.color='#b42318';status.textContent=err.message||'UTR submission failed.';submit.disabled=false;}});
  document.body.append(overlay);input.focus();
 }
 async function renderTaxiRequests(){
  const container=$('customer-pkg-list');if(!container)return;
  container.dataset.view='taxi-requests';
  const title=$('result-title'),subtitle=$('result-subtitle');if(title)title.textContent='My Taxi Requests';if(subtitle)subtitle.textContent='Driver fare confirmation, 15% commission checkout and contact privacy';
  container.replaceChildren();const loading=document.createElement('p');loading.textContent='Loading taxi requests…';container.append(loading);
  const {data:{user},error:authError}=await db.auth.getUser();if(authError||!user){loading.textContent='Please sign in to view taxi requests.';return;}
  if(channel)db.removeChannel(channel);
  channel=db.channel('taxi-manual-upi-customer-'+user.id).on('postgres_changes',{event:'*',schema:'public',table:'driver_service_requests',filter:'customer_id=eq.'+user.id},()=>{void renderTaxiRequests();}).subscribe();
  const {data,error}=await db.from('driver_service_requests').select('id,vehicle_id,driver_id,trip_details,status,payment_status,driver_base_amount,platform_commission_amount,customer_total_amount,utr_number,utr_status,created_at').eq('customer_id',user.id).order('created_at',{ascending:false});
  if(error){loading.textContent='Unable to load taxi requests: '+error.message;return;}
  container.replaceChildren();
  if(!data?.length){const p=document.createElement('p');p.textContent='No taxi requests yet. Choose Independent Taxis and request a vehicle.';container.append(p);return;}
  const contacts=await Promise.all(data.map(async r=>{const {data,error}=await db.rpc('get_driver_service_request_contacts',{p_request_id:r.id});return [r.id,error?{}:(Array.isArray(data)?data[0]||{}:data||{})];}));
  const contactMap=new Map(contacts);
  data.forEach(r=>{
   const t=r.trip_details||{},status=String(r.status||'pending').toLowerCase(),contact=contactMap.get(r.id)||{};
   const card=document.createElement('article');card.className='card';card.style.cssText='background:#fff;padding:20px;border:1px solid #e4e7ec;border-radius:14px;margin:12px 0;display:grid;gap:10px;';
   const h=document.createElement('h3');h.textContent=(t.vehicle_type||'Taxi')+' · '+(t.vehicle_model||'Vehicle');
   const badge=document.createElement('strong');badge.textContent=status==='pending'?'Waiting for taxi approval':status==='approved'?'Driver fare confirmed':status==='denied'?'Request declined':status==='cancelled'?'Cancelled':status.toUpperCase();
   const route=document.createElement('p');route.textContent='Pickup: '+(t.pickup||'—')+' · Drop: '+(t.drop||'—')+' · Travel: '+(t.travel_date||'—')+' '+(t.pickup_time||'');
   const split=document.createElement('p');split.style.cssText='white-space:pre-line;line-height:1.7;margin:0;';
   if(Number(r.driver_base_amount)>0){split.textContent='Driver Base (100%, payable directly at pickup): '+money(r.driver_base_amount)+'\nTourSetu Commission (15%): '+money(r.platform_commission_amount)+'\nCustomer Total: '+money(r.customer_total_amount);}
   else if(Number(t.fixed_package_price)>0){const base=Number(t.fixed_package_price),comm=Math.round(base*.15*100)/100;split.textContent='Listed Driver Base (100%): '+money(base)+'\nEstimated TourSetu Commission (15%): '+money(comm)+'\nEstimated Customer Total: '+money(base+comm)+'\nAwaiting driver confirmation of final fare.';}
   else{split.textContent='Per-km rate: '+money(t.price_per_km)+'/km\nCommission: pending driver fare confirmation. No route distance has been set.';}
   const contactLine=document.createElement('p');contactLine.style.cssText='margin:0;font-weight:800;color:#92400e;';contactLine.textContent=contact.is_shared&&contact.driver_phone?'Driver WhatsApp: '+contact.driver_phone:'Driver contact: Locked until commission UTR is verified.';
   card.append(h,badge,route,split,contactLine);
   if(status==='approved'&&Number(r.driver_base_amount)>0&&Number(r.platform_commission_amount)>0&&r.payment_status!=='paid'){
    const payment=document.createElement('button');payment.type='button';payment.textContent=r.utr_status==='pending_verification'?'UTR submitted — awaiting admin verification':'PROCEED TO PAYMENT ('+money(r.platform_commission_amount)+')';payment.disabled=r.utr_status==='pending_verification';payment.style.cssText='padding:12px;border:0;border-radius:9px;background:#087f5b;color:white;font-weight:900;';payment.addEventListener('click',()=>openPayment(r));card.append(payment);
   }else if(status==='approved'&&!Number(r.driver_base_amount)){
    const pendingFare=document.createElement('p');pendingFare.textContent='Waiting for the driver to confirm the final trip base fare and WhatsApp contact before payment can begin.';pendingFare.style.cssText='margin:0;color:#92400e;font-weight:800;';card.append(pendingFare);
   }
   if(r.payment_status==='paid'){
    const reminder=document.createElement('p');reminder.textContent='Pickup payment reminder: pay 100% confirmed driver base '+money(r.driver_base_amount)+' directly to the driver at pickup / trip start. TourSetu commission is paid separately.';reminder.style.cssText='color:#067647;font-weight:800;line-height:1.6;';
    card.append(reminder);
   }
   if(r.utr_number){const utr=document.createElement('p');utr.textContent='UTR: '+r.utr_number+' · '+String(r.utr_status||'').replaceAll('_',' ');card.append(utr);}
   if(r.utr_status==='rejected'){const rejected=document.createElement('p');rejected.textContent='Previous UTR rejected: '+(r.utr_verification_note||'Please submit a new valid UTR.');rejected.style.color='#b42318';card.append(rejected);}
   if(r.utr_status==='pending_verification'||r.payment_status==='paid')card.append(notifyButton(r));
   if(status==='pending'||status==='approved'){const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel Request';cancel.addEventListener('click',async()=>{if(!confirm('Cancel this taxi request?'))return;const {error}=await db.from('driver_service_requests').update({status:'cancelled'}).eq('id',r.id).eq('customer_id',user.id);if(error)alert(error.message);else await renderTaxiRequests();});card.append(cancel);}
   container.append(card);
  });
 }
 const prior=window.renderCustomerRequests;
 window.renderCustomerRequests=async function(){
  const selected=document.querySelector('input[name="search-type"]:checked')?.value||'agency';
  if(selected==='taxi')return renderTaxiRequests();
  if(typeof prior==='function')return prior();
 };
 window.renderTourSetuTaxiRequests=renderTaxiRequests;
})();
