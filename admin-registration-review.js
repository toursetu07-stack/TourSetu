/* Admin-only vendor registration verification and document review. */
(() => {
  'use strict';
  const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{},db=window.supabase?.createClient?.(cfg.url,cfg.publishableKey);
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pretty=v=>String(v??'').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
  const statusText=v=>pretty(v||'pending');
  const money=v=>v===null||v===undefined||v===''?'—':new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v));
  const date=v=>v?new Date(v).toLocaleString('en-IN'):'—';
  let records=[];
  const fields=(items)=>items.filter(x=>x&&x[1]!==null&&x[1]!==undefined&&x[1]!=='').map(([k,v])=>'<div class="reg-field"><b>'+esc(k)+'</b><span>'+esc(Array.isArray(v)?v.join(', '):typeof v==='object'?JSON.stringify(v):v)+'</span></div>').join('');
  async function authorize(){
    if(!db)return false;
    const {data:s,error:e}=await db.auth.getSession();if(e)throw e;
    if(!s?.session?.user?.id)return false;
    const {data:u,error:ue}=await db.auth.getUser();if(ue||!u?.user?.id||u.user.id!==s.session.user.id)return false;
    const {data:a,error:ae}=await db.from('toursetu_admin_users').select('user_id').eq('user_id',u.user.id).maybeSingle();
    return !ae&&!!a;
  }
  async function signed(bucket,path){
    if(!path)return null;
    const raw=String(path);
    if(/^https?:\/\//i.test(raw))return raw;
    const clean=raw.replace(/^\/+/,'').replace(new RegExp('^'+bucket+'/'),'');
    if(['hotel-images','hotel-media','driver-vehicle-photos'].includes(bucket)){const {data}=db.storage.from(bucket).getPublicUrl(clean);return data?.publicUrl||null;}
    const {data,error}=await db.storage.from(bucket).createSignedUrl(clean,3600);
    if(error){console.warn('Could not sign admin document URL',bucket,error.message);return null;}
    return data?.signedUrl||null;
  }
  async function doc(bucket,path,label){
    const url=await signed(bucket,path);if(!url)return '<span class="reg-doc-missing">'+esc(label)+': unavailable</span>';
    const image=/\.(png|jpe?g|webp|gif|heic)(\?|$)/i.test(String(path||url));
    return '<div class="reg-doc">'+(image?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="'+esc(url)+'" alt="'+esc(label)+' preview"></a>':'<span class="reg-doc-icon">▤</span>')+'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' · View / download</a></div>';
  }
  async function photo(url,label,bucket='hotel-images'){
    if(!url)return '';
    const href=(bucket==='driver-vehicle-photos'?await signed(bucket,url):(await signed('hotel-images',url)||await signed('hotel-media',url)))||String(url);
    return '<a class="reg-photo" href="'+esc(href)+'" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="'+esc(href)+'" alt="'+esc(label)+'"></a>';
  }
  async function buildCard(type,row,profile,extra){
    const id=row.user_id;
    const state=String(row.status||profile?.approval_status||'pending').toLowerCase();
    const name=type==='agency'?(profile?.company_name||extra?.agency?.business_name||'Agency'):type==='hotel'?(extra?.hotel?.hotel_name||profile?.hotel_name||profile?.company_name||'Hotel'):row.full_name||'Driver';
    const phone=row.phone||profile?.phone||extra?.hotel?.owner_phone||'';
    const email=row.email||profile?.email||'';
    let detail=[],docs=[],photos=[];
    if(type==='agency'){
      detail=[['Agency / business name',name],['Owner / contact',profile?.full_name],['Phone / WhatsApp',phone],['Email',email],['GST number',row.gst_no||profile?.gst_no],['Business registration',row.business_reg_no||profile?.reg_no],['License',profile?.license],['Location / active package routes',extra?.routes?.join(' · ')||'Not recorded'],['Submitted',date(row.created_at)],['Verification status',state],['Denial note',row.denial_reason]];
      const paths=[['GST certificate',row.gst_document_path],['Business registration',row.business_reg_document_path],['UTDB registration certificate',row.utdb_registration_certificate_path],['PAN card',row.pan_card_path],['Aadhaar card',row.aadhaar_card_path],['Bank proof',row.cancelled_cheque_or_bank_passbook_path],['Commercial RC',row.commercial_rc_path],['AITP commercial permit',row.aitp_commercial_permit_path],['Vehicle insurance',row.vehicle_insurance_path],['Fitness certificate',row.fitness_certificate_path],['Commercial driving licence',row.commercial_driving_license_path],['Police verification / ID',row.police_verification_id_proof_path]];
      docs=await Promise.all(paths.filter(x=>x[1]).map(x=>doc('agency-verification-documents',x[1],x[0])));
    }else if(type==='hotel'){
      const h=extra?.hotel||{};
      detail=[['Hotel / property name',name],['Owner name',profile?.full_name],['Owner phone / WhatsApp',phone],['Email',email],['Address',h.address],['City',h.city],['Nearest temple / landmark',h.nearest_temple],['Total rooms',h.total_rooms],['Available rooms',h.available_rooms],['Room price / night',money(h.room_price_per_night)],['Room categories',extra?.rooms?.map(x=>x.room_type+' · '+money(x.price_per_night??x.specific_price)+' · '+(x.total_rooms??'')+' rooms').join('; ')],['Submitted',date(row.created_at)],['Verification status',state],['Denial note',row.denial_reason]];
      const paths=[['Uttarakhand tourism registration',row.uttarakhand_tourism_utbm_registration_path],['Trade / local authority licence',row.trade_license_local_authority_license_path],['GST / MSME / Udyam certificate',row.gst_certificate_msme_udyam_path],['Fire safety NOC',row.fire_safety_noc_path],['Police NOC',row.police_noc_path]];
      docs=await Promise.all(paths.filter(x=>x[1]).map(x=>doc('hotel-verification-documents',x[1],x[0])));
      const urls=[...(h.hotel_photos||[]),...(h.parking_photos||[]),...(h.front_pictures_urls||[]),...(h.room_image?[h.room_image]:[]),...(extra?.rooms||[]).flatMap(x=>x.room_photos_urls||[]),...(extra?.roomItems||[]).flatMap(x=>x.room_photos_urls||[])].filter(Boolean);
      photos=await Promise.all(urls.map((x,i)=>photo(x,'Hotel photo '+(i+1))));
    }else{
      const vehicles=extra?.vehicles||[];
      detail=[['Driver name',name],['Phone / WhatsApp',phone],['Email',email],['Verification status',state],['Submitted',date(row.created_at)],['Reviewed at',date(row.reviewed_at)],['Denial note',row.denial_reason]];
      for(const v of vehicles){
        detail.push(['Vehicle', [v.vehicle_type,v.make_model].filter(Boolean).join(' · ')],['Registration number',v.registration_number],['Seating capacity',v.seating_capacity],['Starting location',v.starting_location],['Destination',v.tour_destination],['Per-km listed price',money(v.price_per_km)],['Fixed package price',money(v.fixed_package_price)],['Vehicle status',v.status]);
        const paths=[['RC document',v.rc_document_path],['Permit',v.permit_document_path],['Insurance',v.insurance_document_path],['Fitness certificate',v.fitness_document_path],['PUC certificate',v.puc_document_path],['Vehicle photo',v.vehicle_photo_path]];
        docs.push(...await Promise.all(paths.filter(x=>x[1]).map(x=>doc(x[0]==='Vehicle photo'?'driver-vehicle-photos':'driver-verification-documents',x[1],x[0]))));
        if(v.vehicle_photo_path)photos.push(await photo(v.vehicle_photo_path,'Vehicle photo','driver-vehicle-photos'));
      }
      const paths=[['Government ID',row.id_document_path],['PAN document',row.pan_document_path],['Driving licence front',row.licence_front_path],['Driving licence back',row.licence_back_path],['Police verification',row.police_verification_path],['Bank proof',row.bank_proof_path],['Car RC',row.car_rc_url],['Car Insurance',row.car_insurance_url],['Car Front Photo',row.car_front_photo_url],['Car Back Photo',row.car_back_photo_url],['Car Number Plate Photo',row.car_number_plate_photo_url]];
      docs.push(...await Promise.all(paths.map(([label,path])=>path?doc('driver-verification-documents',path,label):Promise.resolve('<span class="reg-doc-missing">'+esc(label)+': not uploaded</span>'))));
    }
    const canReview=state!=='approved'&&state!=='denied';
    const driverDocsComplete=type!=='driver'||['id_document_path','pan_document_path','licence_front_path','licence_back_path','police_verification_path','bank_proof_path','car_rc_url','car_insurance_url','car_front_photo_url','car_back_photo_url','car_number_plate_photo_url'].every(k=>!!row[k]);
    return '<article class="reg-card" data-user-id="'+esc(id)+'" data-type="'+type+'" data-status="'+esc(state)+'" data-search="'+esc([name,phone,email,id,detail.map(x=>x[1]).join(' ')].join(' ').toLowerCase())+'"><header><div><span class="reg-kind">'+pretty(type==='driver'?'Independent taxi / driver':type)+'</span><h3>'+esc(name)+'</h3><small>'+esc(email||phone||id)+'</small></div><span class="reg-status '+esc(state)+'">'+esc(statusText(state))+'</span></header><div class="reg-fields">'+fields(detail)+'</div>'+(photos.length?'<h4>Property / vehicle photos</h4><div class="reg-photos">'+photos.join('')+'</div>':'')+'<h4>Registration documents</h4><div class="reg-docs">'+(docs.length?docs.join(''):'<span class="reg-doc-missing">No uploaded documents found for this record.</span>')+'</div>'+(canReview?'<div class="reg-actions"><button class="primary" data-reg-action="approved" data-kind="'+type+'" data-id="'+esc(id)+'" data-registration-id="'+esc(row.id||id)+'" '+(driverDocsComplete?'':'disabled title="All 11 driver documents must be uploaded before approval"')+'>Approve & unhide</button><button class="danger" data-reg-action="denied" data-kind="'+type+'" data-id="'+esc(id)+'" data-registration-id="'+esc(row.id||id)+'">Deny & permanently delete+'</button></div>':'')+'</article>';
  }
  async function load(){
    const root=$('registration-review-list');root.innerHTML='<p>Loading registrations and private document previews…</p>';
    const [a,h,d]=await Promise.all([
      db.from('agency_verification_requests').select('*').order('created_at',{ascending:false}).limit(500),
      db.from('hotel_verification_requests').select('*').order('created_at',{ascending:false}).limit(500),
      db.from('driver_profiles').select('*').order('created_at',{ascending:false}).limit(500)
    ]);
    const errors=[a.error,h.error,d.error].filter(Boolean);if(errors.length){root.textContent='Registration load failed: '+errors.map(x=>x.message).join(' · ');return;}
    const allA=a.data||[],allH=h.data||[],allD=d.data||[];
    const userIds=[...new Set([...allA.map(x=>x.user_id),...allH.map(x=>x.user_id),...allD.map(x=>x.user_id)].filter(Boolean))];
    const [profiles,agencies,hotels,vehicles,packages]=await Promise.all([
      userIds.length?db.from('profiles').select('*').in('id',userIds):Promise.resolve({data:[],error:null}),
      userIds.length?db.from('agency_profiles').select('*').in('id',userIds):Promise.resolve({data:[],error:null}),
      userIds.length?db.from('hotels').select('*').in('owner_id',userIds):Promise.resolve({data:[],error:null}),
      userIds.length?db.from('driver_vehicles').select('*').in('driver_id',userIds).order('created_at',{ascending:false}):Promise.resolve({data:[],error:null}),
      userIds.length?db.from('packages').select('agency_id,starting_location,destination').in('agency_id',userIds):Promise.resolve({data:[],error:null})
    ]);
    const maps={p:new Map((profiles.data||[]).map(x=>[x.id,x])),a:new Map((agencies.data||[]).map(x=>[x.id,x])),h:new Map((hotels.data||[]).map(x=>[x.owner_id,x]))};
    const vmap=new Map(),rmap=new Map();
    (vehicles.data||[]).forEach(x=>{if(!vmap.has(x.driver_id))vmap.set(x.driver_id,[]);vmap.get(x.driver_id).push(x);});
    (packages.data||[]).forEach(x=>{if(!rmap.has(x.agency_id))rmap.set(x.agency_id,[]);rmap.get(x.agency_id).push([x.starting_location,x.destination].filter(Boolean).join(' → '));});
    records=[];
    for(const x of allA)records.push({type:'agency',row:x,profile:maps.p.get(x.user_id),extra:{agency:maps.a.get(x.user_id),routes:[...new Set(rmap.get(x.user_id)||[])]}});
    for(const x of allH)records.push({type:'hotel',row:x,profile:maps.p.get(x.user_id),extra:{hotel:maps.h.get(x.user_id)}});
    for(const x of allD)records.push({type:'driver',row:x,profile:maps.p.get(x.user_id),extra:{vehicles:vmap.get(x.user_id)||[]}});
    // Load room details only for hotels, retaining a bounded query.
    for(const item of records.filter(x=>x.type==='hotel')){
      const hotel= item.extra.hotel;
      if(hotel){const [rr,ri]=await Promise.all([db.from('room_categories').select('room_type,price_per_night,total_rooms,available_rooms').eq('hotel_id',hotel.hotel_id),db.from('rooms').select('room_type,specific_price,total_rooms,available_rooms,room_photos_urls').eq('hotel_id',hotel.hotel_id)]);item.extra.rooms=rr.data||[];item.extra.roomItems=ri.data||[];}
      else item.extra.rooms=[];
    }
    const html=[];
    for(const item of records)html.push(await buildCard(item.type,item.row,item.profile,item.extra));
    root.innerHTML=html.join('')||'<p>No partner registrations found.</p>';
    applyFilters();
    $('registration-review-status').textContent='Loaded '+records.length+' registration record(s).';
  }
  function applyFilters(){
    const kind=$('registration-type-filter').value,state=$('registration-status-filter').value,q=$('registration-search').value.trim().toLowerCase();let shown=0;
    document.querySelectorAll('.reg-card').forEach(card=>{
      const visible=(!kind||card.dataset.type===kind)&&(!state||card.dataset.status===state)&&(!q||card.dataset.search.includes(q));
      card.hidden=!visible;if(visible)shown++;
    });
    $('registration-review-count').textContent=shown+' shown';
  }
  async function decide(button){
    const kind=button.dataset.kind,id=button.dataset.id,registrationId=button.dataset.registrationId||id,decision=button.dataset.regAction;
    const prompt=decision==='approved'?(kind==='driver'?'Approve and unhide this driver account and activate its vehicle listings?':'Approve and unhide this '+kind+' registration?'):'PERMANENTLY DELETE this '+(kind==='driver'?'independent driver':kind)+' account? This removes the partner registration, associated listings, KYC files and Supabase Auth user. Existing booking/payment history is protected. This cannot be undone.';
    if(!window.confirm(prompt))return;
    button.disabled=true;
    const {data:authData,error:authError}=await db.auth.getUser();
    if(authError||!authData?.user?.id){$('registration-review-status').textContent='Admin session expired. Sign in again.';button.disabled=false;return;}
    let result;
    if(decision==='denied'){
      const {data,error}=await db.functions.invoke('admin-delete-partner',{body:{partnerType:kind,partnerUserId:id}});
      let detail=data?.error||error?.message||'Partner deletion was not confirmed by the server.';
      if(error?.context?.json){try{const body=await error.context.json();if(body?.error)detail=body.error;}catch(_){}}
      result={data,error:error||(!data?.success?new Error(detail):null)};
    }else if(kind==='agency'){
      const {data,error}=await db.from('agency_verification_requests').update({status:'approved',denial_reason:null,reviewed_by:authData.user.id,reviewed_at:new Date().toISOString()}).eq('id',registrationId).select('id').maybeSingle();result={data,error:error||(!data?new Error('Registration not found or update not authorized'):null)};
    }else if(kind==='hotel'){
      const {data,error}=await db.from('hotel_verification_requests').update({status:'approved',denial_reason:null,reviewed_by:authData.user.id,reviewed_at:new Date().toISOString()}).eq('id',registrationId).select('id').maybeSingle();result={data,error:error||(!data?new Error('Registration not found or update not authorized'):null)};
    }else{
      const {data,error}=await db.from('driver_profiles').update({status:'approved',denial_reason:null,reviewed_by:authData.user.id,reviewed_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('user_id',id).select('user_id,status').maybeSingle();
      if(error||!data?.user_id)result={data,error:error||new Error('Driver registration not found or update not authorized')};
      else{const {data:vehicles,error:vehiclesError}=await db.from('driver_vehicles').select('id,status').eq('driver_id',id);const inactive=(vehicles||[]).filter(v=>v.status!=='active');result={data,error:vehiclesError||(inactive.length?new Error('Approval saved but one or more vehicle listings are not active. Please retry or inspect the approval trigger.'):null)};}
    }
    if(result?.error){$('registration-review-status').textContent='Could not '+(decision==='denied'?'permanently delete':'save approval')+': '+result.error.message;button.disabled=false;return;}
    if(decision==='denied'){
      const card=button.closest('.reg-card');if(card)card.remove();
      records=records.filter(item=>item.row.user_id!==id);applyFilters();
      $('registration-review-status').textContent=kind+' registration, partner records, uploaded files and Supabase Auth account permanently deleted.';
      try{await load();}catch(refreshError){$('registration-review-status').textContent+=' Dashboard refresh failed: '+refreshError.message;}
      return;
    }
    $('registration-review-status').textContent=kind==='driver'?'Driver registration approved and vehicle listings activated in the database.':kind+' registration approved.';
    await load();
  }
  document.addEventListener('click',e=>{const b=e.target instanceof Element?e.target.closest('[data-reg-action]'):null;if(b&&!b.disabled)void decide(b);});
  ['registration-type-filter','registration-status-filter'].forEach(id=>$(id).addEventListener('change',applyFilters));
  $('registration-search').addEventListener('input',applyFilters);
  $('registration-review-refresh').addEventListener('click',()=>void load());
  (async()=>{const panel=$('registration-review-panel');panel.hidden=true;try{if(await authorize()){panel.hidden=false;await load();}}catch(e){console.error('Registration review authorization failed',e);$('registration-review-status').textContent='Registration review locked: '+e.message;}})();
})();