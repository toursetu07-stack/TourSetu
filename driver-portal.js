/* Render destination checkboxes independently of Supabase/auth setup. This must run first. */
(function renderDriverDestinationFallback(){
  'use strict';
  const destinations = [
    'Char Dham Yatra (Uttarakhand)','Kedarnath','Kedarnath Temple','Badrinath','Badrinath Temple',
    'Gangotri','Gangotri Temple','Yamunotri','Yamunotri Temple','Tungnath Temple','Rudranath Temple',
    'Madhyamaheshwar Temple','Kalpeshwar Temple','Yogadhyan Badri','Bhavishya Badri','Vridha Badri',
    'Adi Badri','Devprayag (Panch Prayag)','Rudraprayag (Panch Prayag)','Karnaprayag (Panch Prayag)',
    'Nandprayag (Panch Prayag)','Vishnuprayag (Panch Prayag)','Neem Karoli Baba Kainchi Dham',
    'Jageshwar Dham','Kasar Devi Temple','Chitai Golu Devta Temple','Naina Devi Temple (Nainital)',
    'Purnagiri Temple','Surkanda Devi Temple','Chandrabadni Temple','Dhari Devi Temple',
    'Kartik Swami Temple','Triyuginarayan Temple','Kalimath Temple','Har Ki Pauri',
    'Har Ki Pauri (Haridwar)','Mansa Devi Temple (Haridwar)','Chandi Devi Temple (Haridwar)',
    'Neelkanth Mahadev Temple (Rishikesh)','Haidakhan Babaji Temple','Mahasu Devta Temple',
    'Baijnath Temple','Bagnath Temple (Bageshwar)','Bhairav Temple (Almora)','Katarmal Sun Temple',
    'Binsar Mahadev Temple','Golu Devta Temple (Ghorakhal)','Garjiya Devi Temple',
    'Anusuya Devi Temple','Raghunath Temple (Devprayag)','Lakhamandal Temple',
    'Tapkeshwar Mahadev Temple','Prakasheshwar Mahadev Temple','Santala Devi Temple',
    'Kunjapuri Devi Temple','Baleshwar Temple (Champawat)','Nagnath Temple (Pithoragarh)',
    'Kapileshwar Mahadev Temple','Patal Bhuvaneshwar Cave Temple','Haat Kalika Temple (Gangolihat)',
    'Thal Kedar Temple','Maya Devi Temple (Haridwar)','Daksha Mahadev Temple (Kankhal)',
    'Bharat Mandir (Rishikesh)','Raghunath Temple (Joshimath)','Narsingh Temple (Joshimath)'
  ];
  const cities = ['Almora','Ranikhet','Bageshwar','Champawat','Gopeshwar','Joshimath','Dehradun',
    'Rishikesh','Haridwar','Haldwani','Nainital','Pauri','Srinagar','Pithoragarh','Rudraprayag',
    'Guptkashi','Ukhimath','Uttarkashi','Barkot','Gangotri','Yamunotri','Kedarnath','Badrinath'];
  function render(){
    const list=document.getElementById('vehicle-tour-destination-list');
    if(!list)return;
    const shared=window.TOURSETU_UK_TEMPLES;
    const options=Array.isArray(shared)&&shared.length?shared:destinations;
    list.replaceChildren();
    options.forEach(value=>{
      const name=String(value);
      const label=document.createElement('label');
      label.className='destination-option';
      const input=document.createElement('input');
      input.type='radio';
      input.name='vehicle-tour-destination';
      input.value=name;
      const span=document.createElement('span');
      span.textContent=name;
      label.append(input,span);
      list.append(label);
    });
    const city=document.getElementById('vehicle-starting-location');
    if(city && city.options.length<=1){
      const cityOptions=Array.isArray(window.TOURSETU_UK_CITIES)&&window.TOURSETU_UK_CITIES.length
        ?window.TOURSETU_UK_CITIES:cities;
      cityOptions.forEach(value=>city.add(new Option(String(value),String(value))));
    }
    list.dataset.renderedCount=String(options.length);
    list.setAttribute('aria-live','polite');
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});
  else render();
})();
(() => {
'use strict';
const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{};
const url=cfg.url||'',key=cfg.publishableKey||'';
const $=id=>document.getElementById(id);
const setText=(id,value)=>{const el=$(id);if(el)el.textContent=value??'';};
const msg=(id,s)=>setText(id,s||'');
if(!window.supabase||!url||!key){msg('auth-message','TourSetu secure connection is not configured. Please contact support.');return;}
const db=window.supabase.createClient(url,key);
window.__toursetuSupabaseClient=db;
let mode='register';
let editingVehicleId=null;
let currentDriverProfile=null;
let driverRealtimeChannel=null;
// Use the exact shared master-data arrays loaded by the customer dashboard.
const DRIVER_CITY_OPTIONS=Array.isArray(window.TOURSETU_UK_CITIES)?window.TOURSETU_UK_CITIES:[];
const DRIVER_TEMPLE_OPTIONS=Array.isArray(window.TOURSETU_UK_TEMPLES)?window.TOURSETU_UK_TEMPLES:[];
function setSelectValuePreservingLegacy(select,value,placeholder){
 if(!select)return;
 const saved=String(value??'').trim();
 if(!saved){select.value='';return;}
 let option=[...select.options].find(item=>item.value===saved);
 if(!option){option=new Option(saved+' (saved value)',saved);option.dataset.legacy='true';select.add(option);}
 select.value=saved;
}
function populateDriverSelect(select,values,placeholder){
 if(!select)return;
 const previous=select.value;
 select.replaceChildren(new Option(placeholder,''));
 values.forEach(value=>select.add(new Option(String(value),String(value))));
 setSelectValuePreservingLegacy(select,previous,placeholder);
}
function getSelectedVehicleDestinations(){const selected=document.querySelector('#vehicle-tour-destination-list input[name="vehicle-tour-destination"]:checked');return selected?[selected.value]:[];}
function populateVehicleLocationOptions(){
 const city=$('vehicle-starting-location');
 populateDriverSelect(city,DRIVER_CITY_OPTIONS,'Select starting city');
 const dest=$('vehicle-tour-destination-list');
 if(dest){
  dest.replaceChildren();
  DRIVER_TEMPLE_OPTIONS.forEach(value=>{
   const label=document.createElement('label');label.className='destination-option';
   const input=document.createElement('input');input.type='radio';input.name='vehicle-tour-destination';input.value=String(value);input.required=true;
   const text=document.createElement('span');text.textContent=String(value);
   label.append(input,text);dest.append(label);
  });
  if(!dest.children.length){
   const empty=document.createElement('p');empty.className='field-note';empty.textContent='Tour destinations could not be loaded. Please refresh this page or contact support.';dest.append(empty);
  }
 }
 populateDriverSelect($('reg-starting-location'),DRIVER_CITY_OPTIONS,'Select starting city');
 populateDriverSelect($('reg-tour-destination'),DRIVER_TEMPLE_OPTIONS,'Select tour destination');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',populateVehicleLocationOptions,{once:true});
else populateVehicleLocationOptions();
const requiredDocs=['id-doc','pan-doc','lic-front','lic-back','police-doc','bank-doc','car-rc','car-insurance','car-front-photo','car-back-photo','car-number-plate-photo'];
function errorText(e){
  if(!e)return 'Unknown error. Please try again.';
  const parts=[e.message,e.error_description,e.details,e.hint,e.code].filter(v=>typeof v==='string'&&v.trim());
  if(parts.length)return [...new Set(parts)].join(' — ');
  if(typeof e==='string')return e;
  try{const raw=JSON.stringify(e);if(raw&&raw!=='{}')return raw;}catch(_){}
  return 'The server returned an empty error response. Please check the Supabase configuration, database migration and storage permissions.';
}
function setMode(){mode='register';$('register-fields').classList.remove('driver-hidden');$('login-fields')?.classList.add('driver-hidden');$('registration-legal-consent')?.classList.remove('driver-hidden');$('auth-title').textContent='Driver registration';$('auth-submit').textContent='Create driver account';}
async function upload(file,uid,label){if(!file)return null;if(file.size>10*1024*1024)throw Error(label+' must be 10 MB or smaller.');if(!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type))throw Error(label+' must be JPG, PNG, WEBP or PDF.');const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-80);const path=uid+'/'+label+'/'+crypto.randomUUID()+'-'+safe;const {error}=await db.storage.from('driver-verification-documents').upload(path,file,{upsert:false,contentType:file.type});if(error)throw error;return path;}
const driverDocumentSpecs=[['id_document_path','Government ID','id-doc','government-id'],['pan_document_path','PAN card','pan-doc','pan'],['licence_front_path','Driving licence front','lic-front','licence-front'],['licence_back_path','Driving licence back','lic-back','licence-back'],['police_verification_path','Police verification','police-doc','police-verification'],['bank_proof_path','Bank passbook / cancelled cheque','bank-doc','bank-proof'],['car_rc_url','Car RC','car-rc','car-rc'],['car_insurance_url','Car Insurance','car-insurance','car-insurance'],['car_front_photo_url','Car Front Photo','car-front-photo','car-front-photo'],['car_back_photo_url','Car Back Photo','car-back-photo','car-back-photo'],['car_number_plate_photo_url','Car Number Plate Photo','car-number-plate-photo','car-number-plate-photo']];
const DRIVER_KYC_DB='toursetu-driver-kyc-drafts-v1';
function openDriverKycDraftDb(){return new Promise((resolve,reject)=>{if(!('indexedDB' in window)){reject(Error('This browser cannot securely preserve selected files across email verification. Please use an updated browser.'));return;}const request=indexedDB.open(DRIVER_KYC_DB,1);request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('drafts'))db.createObjectStore('drafts',{keyPath:'email'});};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||Error('Could not open secure local document storage.'));});}
async function saveDriverKycDraft(email,details){const dbi=await openDriverKycDraftDb();try{await new Promise((resolve,reject)=>{const tx=dbi.transaction('drafts','readwrite');tx.objectStore('drafts').put({email:String(email).trim().toLowerCase(),full_name:details.full_name,phone:details.phone,files:details.files,vehicle:details.vehicle||null,saved_at:new Date().toISOString()});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||Error('Could not preserve your selected documents on this device.'));tx.onabort=()=>reject(tx.error||Error('Document draft storage was interrupted.'));});}finally{dbi.close();}}
async function getDriverKycDraft(email){const dbi=await openDriverKycDraftDb();try{return await new Promise((resolve,reject)=>{const tx=dbi.transaction('drafts','readonly'),request=tx.objectStore('drafts').get(String(email).trim().toLowerCase());request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>reject(request.error||Error('Could not retrieve your saved document draft.'));});}finally{dbi.close();}}
async function clearDriverKycDraft(email){const dbi=await openDriverKycDraftDb();try{await new Promise((resolve,reject)=>{const tx=dbi.transaction('drafts','readwrite');tx.objectStore('drafts').delete(String(email).trim().toLowerCase());tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||Error('Could not clear the completed local document draft.'));});}finally{dbi.close();}}
function selectedDriverKycFiles(){const files={};for(const [, ,inputId] of driverDocumentSpecs){const file=$(inputId)?.files?.[0];if(file)files[inputId]=file;}for(const id of ['reg-vehicle-permit','reg-vehicle-fitness','reg-vehicle-puc','reg-vehicle-photo']){const file=$(id)?.files?.[0];if(file)files[id]=file;}return files;}


async function uploadRegistrationDocuments(user,sourceFiles={}){const docs={},uploaded=[];try{for(const [column,label,inputId,folder] of driverDocumentSpecs){const file=sourceFiles[inputId]||$(inputId)?.files?.[0];if(!file)throw Error('Please select '+label+'.');const path=await upload(file,user.id,folder);docs[column]=path;uploaded.push(path);}return {docs,uploaded};}catch(error){if(uploaded.length){const {error:cleanupError}=await db.storage.from('driver-verification-documents').remove(uploaded);if(cleanupError)console.warn('Could not clean incomplete KYC uploads',cleanupError);}throw error;}}
async function completeDriverApplication(user,profile,draft){const sourceFiles=draft?.files||selectedDriverKycFiles();const remaining=driverDocumentSpecs.filter(([column])=>!profile?.[column]);const columns=driverDocumentSpecs.map(([column])=>column).join(',');if(!remaining.length){const {data:verified,error}=await db.from('driver_profiles').select(columns).eq('user_id',user.id).maybeSingle();if(error)throw error;const absent=driverDocumentSpecs.filter(([column])=>!verified?.[column]);if(absent.length)throw Error('Database verification failed. Missing saved documents: '+absent.map(x=>x[1]).join(', ')+'.');return verified;}const missing=remaining.filter(([,label,inputId])=>!(sourceFiles[inputId]||$(inputId)?.files?.[0]));if(missing.length)throw Error('Your account is verified, but the driver application is not complete. Please reselect these required files on this device: '+missing.map(x=>x[1]).join(', ')+'. Your saved draft remains available if this browser stored it.');const docs={},uploaded=[];let databaseWriteConfirmed=false;try{for(const [column,label,inputId,folder] of remaining){const file=sourceFiles[inputId]||$(inputId)?.files?.[0];const path=await upload(file,user.id,folder);docs[column]=path;uploaded.push(path);}let write;if(profile?.user_id){write=await db.from('driver_profiles').update({...docs,updated_at:new Date().toISOString()}).eq('user_id',user.id).select('user_id').maybeSingle();}else{write=await db.from('driver_profiles').upsert({user_id:user.id,full_name:draft?.full_name||user.user_metadata?.full_name||'',phone:draft?.phone||user.user_metadata?.phone||'',email:user.email,status:'pending',...docs,updated_at:new Date().toISOString()},{onConflict:'user_id'}).select('user_id').maybeSingle();}if(write.error)throw write.error;if(!write.data?.user_id)throw Error('Files uploaded, but Supabase did not confirm the driver_profiles database write. No application completion was recorded.');databaseWriteConfirmed=true;const profileSync=await db.from('profiles').upsert({id:user.id,email:user.email||null,role:'driver',phone:draft?.phone||user.user_metadata?.phone||null,updated_at:new Date().toISOString()},{onConflict:'id'});if(profileSync.error)throw profileSync.error;const {data:verified,error:verifyError}=await db.from('driver_profiles').select(columns).eq('user_id',user.id).maybeSingle();if(verifyError)throw verifyError;const absent=driverDocumentSpecs.filter(([column])=>!verified?.[column]);if(absent.length)throw Error('Database verification failed. These required documents are still not saved: '+absent.map(x=>x[1]).join(', ')+'. Please retry.');return verified;}catch(error){if(uploaded.length&&!databaseWriteConfirmed){const {error:cleanupError}=await db.storage.from('driver-verification-documents').remove(uploaded);if(cleanupError)console.warn('Could not clean KYC uploads after failed application write',cleanupError);}throw error;}}
async function ensureInitialDriverVehicle(user,profile,draft){
 const vehicle=draft?.vehicle;if(!vehicle)return;
 const {data:existing,error:lookupError}=await db.from('driver_vehicles').select('id').eq('driver_id',user.id).limit(1);
 if(lookupError)throw lookupError;if(existing?.length)return;
 const files=draft?.files||{},docs={};
 for(const [input,column,label] of [['reg-vehicle-permit','permit_document_path','vehicle-permit'],['reg-vehicle-fitness','fitness_document_path','vehicle-fitness'],['reg-vehicle-puc','puc_document_path','vehicle-puc']]){if(files[input])docs[column]=await upload(files[input],user.id,label);}
 if(files['reg-vehicle-photo'])docs.vehicle_photo_path=await uploadVehiclePhoto(files['reg-vehicle-photo'],user.id);
 const payload={driver_id:user.id,driver_name:profile.full_name||user.user_metadata?.full_name||'Independent Driver',vehicle_type:vehicle.vehicle_type,make_model:vehicle.make_model,registration_number:vehicle.registration_number,seating_capacity:Number(vehicle.seating_capacity),price_per_km:Number(vehicle.price_per_km||0),fixed_package_price:vehicle.fixed_package_price===''?null:Number(vehicle.fixed_package_price),starting_location:vehicle.starting_location,tour_destination:[vehicle.tour_destination],rc_document_path:profile.car_rc_url,insurance_document_path:profile.car_insurance_url,status:'active',...docs};
 if(!payload.make_model||!payload.registration_number||!payload.seating_capacity||!payload.starting_location||!payload.tour_destination[0]||(!payload.price_per_km&&!(payload.fixed_package_price>0))||!payload.rc_document_path||!payload.insurance_document_path)throw Error('The initial vehicle record is incomplete. Please complete all required vehicle details and documents.');
 const {error:insertError}=await db.from('driver_vehicles').insert(payload);if(insertError)throw insertError;
}
function isAllowedDriverVehiclePhotoReference(value){
 let reference=String(value||'').trim();
 if(!reference)return false;
 try{reference=decodeURIComponent(reference);}catch(_){return false;}
 if(/(49dbfc86-5791-467a-a2d3-b321f4da9381|seminar|classroom|training|conference|lecture|workshop|non[-_ ]?vehicle|auditorium|presentation|identity[-_ ]?proof|id[-_ ]?proof|pan[-_ ]?card|insurance[-_ ]?document|permit[-_ ]?document|fitness[-_ ]?document|puc[-_ ]?document|registration[-_ ]?document|rc[-_ ]?document)/i.test(reference))return false;
 return /\.(jpe?g|png|webp)(?:$|[?#])/i.test(reference);
}
async function uploadVehiclePhoto(file,uid){
 if(!file)return null;
 if(file.size>10*1024*1024)throw Error('Vehicle photo must be 10 MB or smaller.');
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Vehicle photo must be JPG, PNG or WEBP.');
 if(!isAllowedDriverVehiclePhotoReference(file.name))throw Error('Please upload a genuine vehicle photo, not a seminar, document or non-vehicle image.');
 const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-80);
 const path=uid+'/'+crypto.randomUUID()+'-'+safe;
 const {error}=await db.storage.from('driver-vehicle-photos').upload(path,file,{upsert:false,contentType:file.type});
 if(error)throw error;
 return path;
}
async function saveDriver(user,docs){const missing=driverDocumentSpecs.filter(([column])=>!docs?.[column]);if(missing.length)throw Error('Refusing to save an incomplete driver application. Missing: '+missing.map(x=>x[1]).join(', ')+'.');return completeDriverApplication(user,null,{files:{}});}

$('auth-submit').addEventListener('click',async()=>{const btn=$('auth-submit');btn.disabled=true;let stage='starting registration';try{msg('auth-message','Please wait…');stage='validating registration details';const full_name=$('full-name').value.trim(),phone=$('phone').value.trim(),email=$('email').value.trim(),password=$('password').value;const vehicle={vehicle_type:$('reg-vehicle-type').value,make_model:$('reg-vehicle-model').value.trim(),registration_number:$('reg-vehicle-reg').value.trim(),seating_capacity:$('reg-vehicle-seats').value,price_per_km:$('reg-vehicle-rate').value,fixed_package_price:$('reg-vehicle-fixed-price').value,starting_location:$('reg-starting-location').value,tour_destination:$('reg-tour-destination').value};if(!full_name||!phone||!email||password.length<8)throw Error('Enter full name, mobile number, email and a password of at least 8 characters.');if(!/^[+0-9()\s-]{7,20}$/.test(phone)||phone.replace(/\D/g,'').length<10)throw Error('Enter a valid mobile number.');if(!vehicle.make_model||!vehicle.registration_number||!Number(vehicle.seating_capacity)||!DRIVER_CITY_OPTIONS.includes(vehicle.starting_location)||!DRIVER_TEMPLE_OPTIONS.includes(vehicle.tour_destination)||(!Number(vehicle.price_per_km||0)&&!(Number(vehicle.fixed_package_price)>0)))throw Error('Complete all required vehicle details, starting location, destination and either per-km or fixed package price.');if(!$('registration-legal-agree')?.checked)throw Error('Please read and accept the Driver Terms & Conditions and Privacy Policy.');const files=selectedDriverKycFiles();const missing=driverDocumentSpecs.filter(([,label,inputId])=>!files[inputId]);if(missing.length)throw Error('Please upload all required personal and vehicle documents. Missing: '+missing.map(x=>x[1]).join(', ')+'.');for(const [column,label,inputId] of driverDocumentSpecs){const file=files[inputId];if(file.size>10*1024*1024)throw Error(label+' must be 10 MB or smaller.');if(!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type))throw Error(label+' must be JPG, PNG, WEBP or PDF.');}for(const id of ['reg-vehicle-permit','reg-vehicle-fitness','reg-vehicle-puc','reg-vehicle-photo']){const file=files[id];if(file&&file.size>10*1024*1024)throw Error('Each optional vehicle document/photo must be 10 MB or smaller.');}stage='preserving registration documents on this device';await saveDriverKycDraft(email,{full_name,phone,files,vehicle});stage='creating your secure account';const {data,error}=await db.auth.signUp({email,password,options:{data:{role:'driver',full_name,phone},emailRedirectTo:'https://toursetu.in/driver/'}});if(error)throw error;if(!data?.user)throw Error('Supabase did not return a user account. Your local registration draft has been retained.');if(!data.session){msg('auth-message','Verification link sent to your email. Your registration details and selected documents are safely retained in this browser. Verify your email; TourSetu will reopen this Driver registration flow and complete the uploads automatically.');return;}stage='saving your legal acceptance';const accepted=await window.TourSetuDriverLegal.record(data.user.id);if(accepted.error)throw accepted.error;stage='uploading documents and saving your driver and vehicle records';const draft=await getDriverKycDraft(email);await completeDriverApplication(data.user,null,draft);const {data:profile,error:profileError}=await db.from('driver_profiles').select('*').eq('user_id',data.user.id).single();if(profileError)throw profileError;await ensureInitialDriverVehicle(data.user,profile,draft);await clearDriverKycDraft(data.user.email);stage='opening your driver dashboard';await loadDashboard(data.user);}catch(e){console.error('[TourSetu driver portal]',stage,e);msg('auth-message','Could not complete '+stage+': '+errorText(e));}finally{btn.disabled=false;}});
const kycMap=[['id_document_path','Government ID','id-doc'],['pan_document_path','PAN card','pan-doc'],['licence_front_path','Driving licence front','lic-front'],['licence_back_path','Driving licence back','lic-back'],['police_verification_path','Police verification','police-doc'],['bank_proof_path','Bank proof','bank-doc'],['car_rc_url','Car RC','car-rc'],['car_insurance_url','Car Insurance','car-insurance'],['car_front_photo_url','Car Front Photo','car-front-photo'],['car_back_photo_url','Car Back Photo','car-back-photo'],['car_number_plate_photo_url','Car Number Plate Photo','car-number-plate-photo']];
async function ensureKyc(profile,user){const missing=kycMap.filter(([col])=>!profile[col]);$('kyc-completion').classList.toggle('driver-hidden',missing.length===0);$('kyc-fields').replaceChildren();missing.forEach(([col,label,id])=>{const wrap=document.createElement('label');wrap.textContent=label;const input=document.createElement('input');input.type='file';input.accept='.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';input.id='kyc-'+id;input.required=true;wrap.append(input);$('kyc-fields').append(wrap);});const submit=$('submit-kyc');if(!submit.dataset.bound){submit.dataset.bound='1';submit.addEventListener('click',async()=>{const b=submit;b.disabled=true;const uploaded=[];try{const active=kycMap.filter(([col])=>!currentDriverProfile?.[col]);const patch={updated_at:new Date().toISOString()};for(const [col,label,id] of active){const file=$('kyc-'+id)?.files?.[0];if(!file)throw Error('Please upload '+label+'.');const path=await upload(file,user.id,id);patch[col]=path;uploaded.push(path);}const {data:saved,error}=await db.from('driver_profiles').update(patch).eq('user_id',user.id).select('*').maybeSingle();if(error)throw error;if(!saved?.user_id)throw Error('No driver application row was updated. Please sign in again or contact support.');currentDriverProfile=saved;alert('All 11 required documents are uploaded and saved successfully.');await loadDashboard(user);}catch(e){if(uploaded.length){const {error:cleanupError}=await db.storage.from('driver-verification-documents').remove(uploaded);if(cleanupError)console.warn('Could not clean incomplete KYC uploads',cleanupError);}alert('Document submission failed: '+errorText(e));}finally{b.disabled=false;}});}}

function closeDriverDrawer(){const d=$('driver-slide-drawer'),b=$('driver-drawer-backdrop');if(!d||!b)return;d.classList.remove('is-open');b.classList.remove('is-open');d.setAttribute('aria-hidden','true');d.setAttribute('inert','');b.setAttribute('aria-hidden','true');document.body.classList.remove('driver-drawer-locked');$('driver-menu-open')?.setAttribute('aria-expanded','false');}
async function loadDriverReferralSummary(){const input=$('driver-referral-link'),stats=$('driver-referral-stats');if(!input||input.dataset.loaded==='1')return;try{const {data:code,error}=await db.rpc('get_or_create_referral_code');if(error)throw error;input.value=location.origin+'/signin.html?ref='+encodeURIComponent(String(code));input.dataset.loaded='1';const {data,error:se}=await db.rpc('get_referral_dashboard_stats');if(se)throw se;const row=Array.isArray(data)?data[0]||{}:data||{};if(stats)stats.textContent='Visits: '+Number(row.referral_visits||0)+' · Logins: '+Number(row.login_events||0)+' · Referred users: '+Number(row.referred_users||0)+' · Earnings: ₹'+Number(row.referral_earnings||0).toLocaleString('en-IN');}catch(e){input.value='Referral link unavailable until referral access is enabled.';if(stats)stats.textContent='Referral analytics are not available for this account yet.';console.warn('[driver referral]',e);}}
function initDriverDrawer(){const t=$('driver-menu-open'),d=$('driver-slide-drawer'),b=$('driver-drawer-backdrop');if(!t||!d||!b||t.dataset.bound)return;t.dataset.bound='1';const open=()=>{d.removeAttribute('inert');d.setAttribute('aria-hidden','false');b.setAttribute('aria-hidden','false');d.classList.add('is-open');b.classList.add('is-open');document.body.classList.add('driver-drawer-locked');t.setAttribute('aria-expanded','true');$('driver-menu-close').focus();void loadDriverReferralSummary();};t.addEventListener('click',open);$('driver-menu-close').addEventListener('click',closeDriverDrawer);b.addEventListener('click',closeDriverDrawer);d.querySelectorAll('[data-driver-target]').forEach(x=>x.addEventListener('click',()=>{const id=String(x.dataset.driverTarget||'').replace(/[^a-z0-9_-]/gi,'');if(id){history.replaceState(null,'',location.pathname+location.search+'#driver-'+id);sessionStorage.setItem('toursetu_driver_location',id);}const target=$(id);closeDriverDrawer();target?.scrollIntoView({behavior:'smooth',block:'start'});}));d.querySelector('[data-driver-action="pricing"]').addEventListener('click',()=>{closeDriverDrawer();$('vehicle-card').scrollIntoView({behavior:'smooth',block:'start'});});async function openDriverReferralPayoutContact(){
 let modal=$('driver-referral-payout-modal');
 if(!modal){
  modal=document.createElement('div');modal.id='driver-referral-payout-modal';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','driver-referral-payout-title');
  modal.style.cssText='position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;background:rgba(15,23,42,.72);backdrop-filter:blur(3px);';
  const card=document.createElement('section');card.style.cssText='width:min(100%,460px);max-height:90vh;overflow:auto;background:#fff;border-radius:18px;padding:24px;box-shadow:0 24px 70px rgba(0,0,0,.3);box-sizing:border-box;font-family:Inter,system-ui,sans-serif;color:#263238;';
  const title=document.createElement('h2');title.id='driver-referral-payout-title';title.textContent='Referral Payout Number';title.style.cssText='margin:0 0 8px;font-size:21px;font-weight:800;';
  const note=document.createElement('p');note.textContent='Enter your 10-digit mobile / UPI number where you would like to receive your referral payouts.';note.style.cssText='margin:0 0 18px;color:#59665f;font-size:13px;line-height:1.6;';
  const input=document.createElement('input');input.id='driver-referral-payout-phone';input.type='tel';input.inputMode='numeric';input.autocomplete='tel-national';input.maxLength=10;input.placeholder='10-digit mobile / UPI number';input.style.cssText='display:block;width:100%;box-sizing:border-box;padding:13px 14px;border:1px solid #cbd5d1;border-radius:10px;font-size:16px;background:#fff;';
  const status=document.createElement('p');status.id='driver-referral-payout-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.style.cssText='min-height:18px;margin:12px 0 0;font-size:12px;';
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:10px;margin-top:18px;justify-content:flex-end;flex-wrap:wrap;';
  const save=document.createElement('button');save.type='button';save.textContent='Save & Confirm';save.style.cssText='flex:1;min-width:140px;padding:12px 16px;border:0;border-radius:10px;background:#17634f;color:#fff;font-weight:800;cursor:pointer;';
  save.addEventListener('click',async()=>{const phone=input.value.replace(/\D/g,'');if(!/^[6-9]\d{9}$/.test(phone)){status.textContent='Please enter a valid 10-digit Indian mobile number.';status.style.color='#b42318';input.focus();return;}save.disabled=true;save.textContent='Saving…';try{const {data,error}=await db.auth.getUser();if(error)throw error;if(!data?.user)throw Error('Please sign in again.');const {error:saveError}=await db.from('profiles').update({referral_payout_phone:phone}).eq('id',data.user.id);if(saveError)throw saveError;input.value=phone;status.textContent='✓ Referral payout number saved successfully.';status.style.color='#16734f';const badge=$('driver-referral-payout-badge');if(badge){badge.textContent='Payout number: '+phone;badge.hidden=false;}}catch(e){status.textContent='Could not save payout number: '+errorText(e);status.style.color='#b42318';}finally{save.disabled=false;save.textContent='Save & Confirm';}});
  const close=document.createElement('button');close.type='button';close.textContent='Cancel / Close';close.style.cssText='padding:12px 16px;border:1px solid #cbd5d1;border-radius:10px;background:#fff;color:#34443e;font-weight:700;cursor:pointer;';
  const closeModal=()=>{modal.remove();document.removeEventListener('keydown',onKeyDown);};close.addEventListener('click',closeModal);modal.addEventListener('click',e=>{if(e.target===modal)closeModal();});const onKeyDown=e=>{if(e.key==='Escape')closeModal();};
  actions.append(save,close);card.append(title,note,input,status,actions);modal.append(card);document.body.append(modal);document.addEventListener('keydown',onKeyDown);
 }
 const input=$('driver-referral-payout-phone'),status=$('driver-referral-payout-status');status.textContent='Loading saved payout number…';
 try{const {data,error}=await db.auth.getUser();if(error)throw error;if(!data?.user)throw Error('Please sign in again.');const result=await db.from('profiles').select('referral_payout_phone').eq('id',data.user.id).maybeSingle();if(result.error)throw result.error;input.value=result.data?.referral_payout_phone||'';status.textContent=input.value?'Saved number loaded. You can keep it or edit it.':'No payout number saved yet.';status.style.color='#64746d';const badge=$('driver-referral-payout-badge');if(badge){badge.textContent=input.value?'Payout number: '+input.value:'Payout number not set';badge.hidden=false;}}catch(e){status.textContent='Could not load saved number: '+errorText(e);status.style.color='#b42318';}
 input.focus();
}
$('driver-referral-copy').addEventListener('click',async()=>{const x=$('driver-referral-link');if(!x.value||x.value.startsWith('Referral link unavailable'))return;try{await navigator.clipboard.writeText(x.value);}catch(e){x.select();document.execCommand('copy');}await openDriverReferralPayoutContact();});
$('driver-referral-share').addEventListener('click',async()=>{const url=$('driver-referral-link').value;if(!url||url.startsWith('Referral link unavailable'))return;try{if(navigator.share)await navigator.share({title:'Join TourSetu',text:'Join TourSetu using my referral link.',url});else await navigator.clipboard.writeText(url);}catch(e){}await openDriverReferralPayoutContact();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&d.classList.contains('is-open')){closeDriverDrawer();t.focus();}});}

async function loadDashboard(user){showDriverLoading('Loading your Driver Dashboard…');let {data:profile,error}=await db.from('driver_profiles').select('*').eq('user_id',user.id).maybeSingle();if(error)throw error;const draft=await getDriverKycDraft(user.email||'').catch(()=>null);if(!profile||driverDocumentSpecs.some(([column])=>!profile[column])){if(draft){await completeDriverApplication(user,profile,draft);const refreshed=await db.from('driver_profiles').select('*').eq('user_id',user.id).maybeSingle();if(refreshed.error)throw refreshed.error;profile=refreshed.data;}}if(!profile){const created=await db.from('driver_profiles').upsert({user_id:user.id,full_name:user.user_metadata?.full_name||'',phone:user.user_metadata?.phone||'',email:user.email||null,status:'pending'},{onConflict:'user_id'}).select('*').single();if(created.error)throw created.error;profile=created.data;}if(!await window.TourSetuDriverLegal.ensure(user))return;await ensureInitialDriverVehicle(user,profile,draft);if(draft)await clearDriverKycDraft(user.email);currentDriverProfile=profile;initDriverDrawer();setText('driver-drawer-name',profile.full_name||user.user_metadata?.full_name||'Driver');setText('driver-drawer-meta',profile.email||user.email||'');setText('driver-drawer-status',String(profile.status||'pending').toUpperCase());await ensureKyc(profile,user);
$('driver-auth-loading')?.classList.add('driver-hidden');$('auth-card').classList.add('driver-hidden');$('dashboard').classList.remove('driver-hidden');$('vehicle-card').classList.remove('driver-hidden');$('approval-status').textContent='Application status: '+String(profile.status||'pending').toUpperCase()+(profile.denial_reason?' — '+profile.denial_reason:'')+' • Vehicle listings publish immediately; profile verification is handled separately.';$('driver-name').textContent=profile.full_name||user.user_metadata?.full_name||'Driver';$('driver-avatar').textContent=String(profile.full_name||'D').trim().charAt(0).toUpperCase();$('profile-status').textContent=String(profile.status||'pending').toUpperCase();$('profile-email').textContent=profile.email||user.email||'—';$('profile-phone').textContent=profile.phone||user.user_metadata?.phone||'—';$('verification-summary').textContent=profile.status==='approved'?'Your driver profile has been approved. Keep your documents and vehicle records up to date.':profile.status==='rejected'?'Your application needs attention. Review the rejection reason above and contact TourSetu support.' :'Your application is under review. Your saved vehicle listings can already be discovered by customers.';$('today-label').textContent=new Intl.DateTimeFormat('en-IN',{dateStyle:'full'}).format(new Date());await loadVehicles(user.id);await loadRequests(user.id);
const savedDriverHash=String(location.hash||'').match(/^#driver-(.+)$/i)?.[1]||sessionStorage.getItem('toursetu_driver_location');
if(savedDriverHash){setTimeout(()=>$(savedDriverHash)?.scrollIntoView({behavior:'instant',block:'start'}),100);}
subscribeDriverRequests(user.id);}
async function loadVehicles(uid){
 const {data,error}=await db.from('driver_vehicles').select('id,driver_id,vehicle_type,make_model,registration_number,seating_capacity,price_per_km,fixed_package_price,vehicle_photo_path,status,created_at,driver_name,starting_location,tour_destination').eq('driver_id',uid).order('created_at',{ascending:false});
 if(error)throw error;
 $('stat-vehicles').textContent=String((data||[]).length);if($('driver-drawer-vehicle-count'))$('driver-drawer-vehicle-count').textContent=String((data||[]).length)+' total';
 $('vehicles').replaceChildren();
 if(!(data||[]).length){const empty=document.createElement('div');empty.className='empty';empty.textContent='No vehicles published yet. Add a vehicle to make it visible to customers.';$('vehicles').append(empty);}
 (data||[]).forEach(v=>{
   const d=document.createElement('div');d.className='driver-row';
   const info=document.createElement('div');info.style.flex='1';
   const title=document.createElement('strong');title.textContent=(v.vehicle_type||'Vehicle')+' · '+(v.make_model||'');
   const detail=document.createElement('div');detail.className='muted';const destinations=Array.isArray(v.tour_destination)?v.tour_destination:[v.tour_destination].filter(Boolean);
   detail.textContent=(v.registration_number||'')+' · '+v.seating_capacity+' seats · '+(Number(v.fixed_package_price||0)>0?'Package ₹'+Number(v.fixed_package_price).toLocaleString('en-IN'):'₹'+Number(v.price_per_km||0).toLocaleString('en-IN')+'/km')+' · From '+(v.starting_location||'—')+' · To '+(destinations.join(', ')||'—')+' · Live';
   info.append(title,detail);d.append(info);
   const actions=document.createElement('div');actions.className='driver-actions';
   const edit=document.createElement('button');edit.className='btn light';edit.type='button';edit.textContent='Edit';edit.addEventListener('click',()=>editVehicle(v));
   const del=document.createElement('button');del.className='btn light';del.type='button';del.textContent='Delete';del.addEventListener('click',()=>deleteVehicle(v.id));
   actions.append(edit,del);d.append(actions);$('vehicles').append(d);
 });
}
function editVehicle(v){
 editingVehicleId=v.id;
 $('vehicle-type').value=v.vehicle_type||'Hatchback';
 $('vehicle-model').value=v.make_model||'';
 $('vehicle-reg').value=v.registration_number||'';
 $('vehicle-seats').value=v.seating_capacity||'';
 $('vehicle-rate').value=v.price_per_km||'';
 $('vehicle-fixed-package-price').value=v.fixed_package_price||'';
 setSelectValuePreservingLegacy($('vehicle-starting-location'),v.starting_location,'Select starting city');
 const savedDestinations=Array.isArray(v.tour_destination)?v.tour_destination:[v.tour_destination].filter(Boolean);
 const savedDestination=String(savedDestinations.find(Boolean)||'');
 const destinationList=$('vehicle-tour-destination-list');
 if(savedDestination&&!DRIVER_TEMPLE_OPTIONS.includes(savedDestination)){
  const label=document.createElement('label');label.className='destination-option';
  const legacy=document.createElement('input');legacy.type='radio';legacy.name='vehicle-tour-destination';legacy.value=savedDestination;legacy.required=true;
  const text=document.createElement('span');text.textContent=savedDestination+' (saved value)';
  label.append(legacy,text);destinationList.append(label);
 }
 document.querySelectorAll('#vehicle-tour-destination-list input[name="vehicle-tour-destination"]').forEach(input=>{input.checked=input.value===savedDestination;});
 ['vehicle-rc','vehicle-permit','vehicle-insurance','vehicle-fitness','vehicle-puc','vehicle-photo'].forEach(id=>{$(id).value='';});
 $('vehicle-edit-note').textContent='Existing uploaded documents/photos will be kept unless you choose replacement files.';
 $('vehicle-edit-files').textContent='Saved vehicle documents remain attached. Upload a replacement only if you want to update a document.';
 const preview=$('vehicle-edit-photo');preview.classList.add('driver-hidden');preview.removeAttribute('src');const savedPhotoPath=String(v.vehicle_photo_path||'').trim();if(isAllowedDriverVehiclePhotoReference(savedPhotoPath)){const u=db.storage.from('driver-vehicle-photos').getPublicUrl(savedPhotoPath).data?.publicUrl;if(u&&isAllowedDriverVehiclePhotoReference(u)){preview.src=u;preview.classList.remove('driver-hidden');}}
 $('vehicle-form-title').textContent='Edit vehicle';
 $('save-vehicle').textContent='Save Vehicle Changes';
 $('vehicle-card').classList.remove('driver-hidden');
 $('vehicle-card').scrollIntoView({behavior:'smooth',block:'start'});
}
async function deleteVehicle(id){
 if(!confirm('Delete this vehicle listing? Customers will no longer see it.'))return;
 const {data:{user}}=await db.auth.getUser();
 const {error}=await db.from('driver_vehicles').delete().eq('id',id).eq('driver_id',user.id);
 if(error){alert(error.message);return;}
 await loadVehicles(user.id);
}

async function loadRequests(uid){
 const {data,error}=await db.from('driver_service_requests').select('id,vehicle_id,trip_details,status,payment_status,driver_base_amount,platform_commission_amount,customer_total_amount,utr_status,created_at').eq('driver_id',uid).order('created_at',{ascending:false});
 if(error)throw error;const rows=data||[];
 const contactResults=await Promise.all(rows.map(async r=>{const {data:contactData,error:contactError}=await db.rpc('get_driver_service_request_contacts',{p_request_id:r.id});if(contactError){console.warn('Taxi contact status unavailable:',contactError);return [r.id,{is_shared:false}];}return [r.id,Array.isArray(contactData)?contactData[0]:(contactData||{is_shared:false})];}));
 const contactByRequest=new Map(contactResults);
 $('stat-total').textContent=String(rows.length);
 $('stat-pending').textContent=String(rows.filter(r=>r.status==='pending').length);
 $('stat-confirmed').textContent=String(rows.filter(r=>r.status==='approved').length);
 $('requests').replaceChildren();
 if(!rows.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='No customer taxi requests yet. New requests will appear here.';$('requests').append(empty);}
 rows.forEach(r=>{
   const t=r.trip_details||{},d=document.createElement('div');d.className='driver-row';d.style.alignItems='flex-start';
   const info=document.createElement('div');info.style.flex='1';
   const heading=document.createElement('strong');heading.textContent='Taxi request · '+String(r.status||'pending').toUpperCase();
   const details=document.createElement('div');details.className='muted';
   const contact=contactByRequest.get(r.id)||{};
   const listedBase=Number(t.fixed_package_price||t.fare_estimate||t.price_per_km||0);
   const base=Number(r.driver_base_amount||listedBase),commission=Number(r.platform_commission_amount||Math.round(base*.15*100)/100),total=Number(r.customer_total_amount||Math.round((base+commission)*100)/100);
   const destination=t.tour_destination||t.destination||t.drop||'—';
   const priceText=base>0?'Driver Base (100%): ₹'+base.toLocaleString('en-IN')+' · TourSetu 15%: ₹'+commission.toLocaleString('en-IN')+' · Customer Total: ₹'+total.toLocaleString('en-IN'):'Listed trip price unavailable — please contact support';
   details.textContent='Route: '+(t.pickup||'—')+' → '+destination+' · Drop: '+(t.drop||'—')+' · Destination: '+destination+' · Vehicle: '+(t.vehicle_type||'Taxi')+' '+(t.vehicle_model||'')+' · Scheduled: '+(t.travel_date||'—')+(t.pickup_time?' at '+t.pickup_time:'')+' · '+priceText+' · Customer: '+(t.customer_name||'Customer')+' · '+(contact.is_shared&&contact.customer_phone?'Customer WhatsApp: '+contact.customer_phone:'Customer WhatsApp: masked until UTR verified as paid');
   info.append(heading,details);d.append(info);
   if(r.status==='pending'||(r.status==='approved'&&!r.driver_base_amount)){const actions=document.createElement('div');actions.className='driver-actions';actions.style.cssText='display:grid;gap:8px;min-width:min(220px,100%);';
     const phoneLabel=document.createElement('label');phoneLabel.className='muted';phoneLabel.textContent='Your WhatsApp Contact Number (shared only after verified payment)';phoneLabel.style.cssText='display:grid;gap:5px;font-size:12px;';
     const phoneInput=document.createElement('input');phoneInput.type='tel';phoneInput.inputMode='tel';phoneInput.maxLength=20;phoneInput.autocomplete='tel';phoneInput.placeholder='Enter driver WhatsApp number';phoneInput.value=String(currentDriverProfile?.phone||'');phoneInput.required=true;phoneInput.style.cssText='width:100%;box-sizing:border-box;min-height:42px;padding:9px 11px;border:1px solid #d8e1e8;border-radius:9px;font:inherit;';phoneLabel.append(phoneInput);actions.append(phoneLabel);
     const approve=document.createElement('button');approve.className='btn';approve.textContent='Approve Request';approve.addEventListener('click',()=>{if(!/^[+0-9()\\s-]{7,20}$/.test(phoneInput.value.trim())||phoneInput.value.replace(/\\D/g,'').length<7){alert('Enter a valid driver WhatsApp number.');phoneInput.focus();return;}void decide(r.id,'approved',phoneInput.value.trim());});
     actions.append(approve);if(r.status==='pending'){const deny=document.createElement('button');deny.className='btn light';deny.textContent='Deny';deny.addEventListener('click',()=>void decide(r.id,'denied',''));actions.append(deny);}d.append(actions);
   }
   $('requests').append(d);
 });
}
async function decide(id,status,driverPhone){
 const result=await db.rpc('respond_to_driver_service_request',{p_request_id:id,p_status:status,p_driver_phone:driverPhone||null});
 if(result.error){alert(result.error.message);return;}
 try {
  console.info('[TourSetu notifications] Invoking send-booking-notification for driver decision.',{bookingId:String(id),status});
  const {data:notifyData,error:notifyError}=await db.functions.invoke('send-booking-notification',{body:{action:'decision',booking_id:String(id),booking_type:'driver'}});
  if(notifyError)console.error('[TourSetu notifications] Driver decision invocation failed.',{bookingId:String(id),status,error:notifyError});
  else console.info('[TourSetu notifications] Driver decision response.',{bookingId:String(id),status,data:notifyData});
 } catch(notifyError) { console.error('[TourSetu notifications] Driver decision invocation exception.',{bookingId:String(id),status,error:notifyError}); }
 if(status==='approved')alert('Request approved. The listed trip price is your 100% base payable directly at pickup; the customer pays TourSetu 15% upfront by UPI.');
 const {data}=await db.auth.getUser();await loadRequests(data.user.id);
}
function subscribeDriverRequests(uid){
 window.TourSetuRefreshDriverRequests=loadRequests;
 if(driverRealtimeChannel)db.removeChannel(driverRealtimeChannel);
 driverRealtimeChannel=db.channel('driver-requests-'+uid)
  .on('postgres_changes',{event:'*',schema:'public',table:'driver_service_requests',filter:'driver_id=eq.'+uid},()=>{void loadRequests(uid).catch(e=>console.error('Taxi request sync failed',e));})
  .subscribe();
}

$('save-vehicle').addEventListener('click',async()=>{
 const b=$('save-vehicle');b.disabled=true;
 try{
   const {data:{user}}=await db.auth.getUser();if(!user)throw Error('Please log in again.');if(!$('vehicle-legal-agree')?.checked)throw Error('Please accept the Driver Terms & Conditions and Privacy Policy before publishing this vehicle.');if(!await window.TourSetuDriverLegal.ensure(user))throw Error('Current driver legal acceptance is required.');
   const existing=editingVehicleId?await db.from('driver_vehicles').select('id,vehicle_photo_path').eq('id',editingVehicleId).eq('driver_id',user.id).single():{data:null,error:null};
   if(existing.error)throw existing.error;
   const old=existing.data||{};
   const rcFile=$('vehicle-rc').files[0],insuranceFile=$('vehicle-insurance').files[0];
   if(!editingVehicleId&&!rcFile)throw Error('RC document is required.');
   if(!editingVehicleId&&!insuranceFile)throw Error('Insurance document is required.');
   const docs={};
   if(rcFile)docs.rc_document_path=await upload(rcFile,user.id,'vehicle-rc');
   if(insuranceFile)docs.insurance_document_path=await upload(insuranceFile,user.id,'vehicle-insurance');
   if($('vehicle-permit').files[0])docs.permit_document_path=await upload($('vehicle-permit').files[0],user.id,'vehicle-permit');
   if($('vehicle-fitness').files[0])docs.fitness_document_path=await upload($('vehicle-fitness').files[0],user.id,'vehicle-fitness');
   if($('vehicle-puc').files[0])docs.puc_document_path=await upload($('vehicle-puc').files[0],user.id,'vehicle-puc');
   if($('vehicle-photo').files[0])docs.vehicle_photo_path=await uploadVehiclePhoto($('vehicle-photo').files[0],user.id);
   const payload={driver_id:user.id,driver_name:currentDriverProfile?.full_name||user.user_metadata?.full_name||'Independent Driver',vehicle_type:$('vehicle-type').value,make_model:$('vehicle-model').value.trim(),registration_number:$('vehicle-reg').value.trim(),seating_capacity:Number($('vehicle-seats').value),price_per_km:Number($('vehicle-rate').value||0),fixed_package_price:$('vehicle-fixed-package-price').value===''?null:Number($('vehicle-fixed-package-price').value),status:'active',starting_location:$('vehicle-starting-location').value,tour_destination:getSelectedVehicleDestinations(),...docs};
   if(!payload.make_model||!payload.registration_number||!payload.seating_capacity||(!Number.isFinite(payload.price_per_km)||payload.price_per_km<0)||(!payload.price_per_km&&!(payload.fixed_package_price>0))||!payload.starting_location||payload.tour_destination.length!==1)throw Error('Complete vehicle model, registration, seats, either a per-km rate or fixed package price, starting location and exactly one tour destination.');
   const result=editingVehicleId
    ?await db.from('driver_vehicles').update(payload).eq('id',editingVehicleId).eq('driver_id',user.id)
    :await db.from('driver_vehicles').insert(payload);
   if(result.error)throw result.error;
   alert(editingVehicleId?'Vehicle updated and published.':'Vehicle saved and published.');
   editingVehicleId=null;$('vehicle-form-title').textContent='Add a vehicle';$('save-vehicle').textContent='Save & Publish Vehicle';$('vehicle-edit-note').textContent='';$('vehicle-edit-files').textContent='';$('vehicle-edit-photo').classList.add('driver-hidden');$('vehicle-edit-photo').removeAttribute('src');
   $('vehicle-starting-location').value='';
   document.querySelectorAll('#vehicle-tour-destination-list input[name="vehicle-tour-destination"]').forEach(input=>{input.checked=false;});
   ['vehicle-model','vehicle-reg','vehicle-seats','vehicle-rate','vehicle-fixed-package-price','vehicle-rc','vehicle-permit','vehicle-insurance','vehicle-fitness','vehicle-puc','vehicle-photo'].forEach(id=>{$(id).value='';});
   await loadVehicles(user.id);
 }catch(e){alert(e.message||'Unable to save vehicle.');}
 finally{b.disabled=false;}
});

$('refresh-requests').addEventListener('click',async()=>{const {data}=await db.auth.getUser();if(data.user){try{await loadRequests(data.user.id);}catch(e){msg('auth-message','Could not refresh requests: '+errorText(e));}}});
async function returnToTourSetuSignIn(){
  try{
    sessionStorage.removeItem('toursetu_driver_location');
    sessionStorage.removeItem('toursetu_dashboard_location');
    history.replaceState(null,'','/driver/');
    const {error}=await db.auth.signOut();
    if(error)console.warn('[TourSetu driver sign out]',error);
  }catch(e){console.warn('[TourSetu driver sign out]',e);}
  location.replace('/signin');
}
document.querySelectorAll('.back-link[href="/signin"],[data-driver-signout]').forEach(link=>{
  link.addEventListener('click',event=>{event.preventDefault();void returnToTourSetuSignIn();});
});
$('logout').addEventListener('click',async()=>{await returnToTourSetuSignIn();});
function showDriverLoading(message){
  $('dashboard')?.classList.add('driver-hidden');$('vehicle-card')?.classList.add('driver-hidden');$('auth-card')?.classList.add('driver-hidden');
  const loading=$('driver-auth-loading');if(loading){loading.classList.remove('driver-hidden');const status=$('driver-auth-loading-message');if(status)status.textContent=message||'Checking your secure driver account…';}
}
function showDriverRegistration(message){
  $('dashboard').classList.add('driver-hidden');$('vehicle-card').classList.add('driver-hidden');$('driver-auth-loading')?.classList.add('driver-hidden');$('auth-card').classList.remove('driver-hidden');setMode();
  if(message)msg('auth-message',message);
}
async function isExistingDriverAccount(user){
  const {data:driverProfile,error:driverError}=await db.from('driver_profiles').select('user_id').eq('user_id',user.id).maybeSingle();
  if(driverError)throw driverError;
  if(driverProfile?.user_id)return true;
  const {data:accountProfile,error:profileError}=await db.from('profiles').select('role').eq('id',user.id).maybeSingle();
  if(profileError)throw profileError;
  return String(accountProfile?.role||user.app_metadata?.role||user.user_metadata?.role||'').toLowerCase()==='driver';
}
async function initializeDriverPortal(){
 showDriverLoading('Checking your secure driver account…');
 try{
  // Supabase normally consumes PKCE codes during client initialization. Explicitly
  // recover a code only if auto-detection has not already established a session.
  let {data,error}=await db.auth.getSession();
  if(error)throw error;
  if(!data?.session){
   const code=new URLSearchParams(location.search).get('code');
   if(code){
    const exchanged=await db.auth.exchangeCodeForSession(code);
    if(exchanged.error)throw exchanged.error;
    data={session:exchanged.data?.session||null};
   }
  }
  const user=data?.session?.user;
  if(user){
   const isDriver=await isExistingDriverAccount(user);
   if(!isDriver){showDriverRegistration('This account does not have a driver application yet. Register your independent driver account below.');return;}
   // Email-confirmation returns have no prior authenticated signup callback;
   // record the already-required registration consent before opening the dashboard.
   const draft=await getDriverKycDraft(user.email||'').catch(()=>null);
   if(draft&&window.TourSetuDriverLegal?.record){
    const accepted=await window.TourSetuDriverLegal.record(user.id);
    if(accepted?.error)throw accepted.error;
   }
   if(location.search||location.hash)history.replaceState(null,'','/driver/');
   await loadDashboard(user);
  }else{
   showDriverRegistration('Create your independent driver account below.');
  }
  db.auth.onAuthStateChange((event)=>{
   if(event==='SIGNED_OUT'){
    sessionStorage.removeItem('toursetu_driver_location');
    location.replace('/signin');
   }
  });
  window.addEventListener('pageshow',async(event)=>{if(!event.persisted)return;try{const {data:sessionState}=await db.auth.getSession();if(!sessionState?.session)location.replace('/signin');}catch(_){location.replace('/signin');}});
 }catch(e){
  console.error('[TourSetu driver portal] session/profile initialization failed',e);
  showDriverLoading('We could not verify your driver account. Please refresh or return to sign in. '+errorText(e));
 }
}
void initializeDriverPortal();
})();
