(() => {
  const cfg = window.__TOURSETU_SUPABASE_CONFIG__ || {};
  const client = window.supabase?.createClient?.(cfg.url, cfg.publishableKey);
  const $ = (id) => document.getElementById(id);
  let packages = [], bookings = [], legacyBookings = [], agencyProfiles = [], bookingManifests = [], vehicleAssignments = [];
  const money = (v) => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const msg = (text, error=false) => { $('status').textContent=text; $('status').classList.toggle('error',error); };
  const phoneForWa = (value) => { let p=String(value||'').replace(/\D/g,''); if(p.length===10)p='91'+p; return /^91[6-9]\d{9}$/.test(p)?p:''; };
  const wa = (phone, text) => { const p=phoneForWa(phone); if(!p){msg('A valid WhatsApp phone number is unavailable for this contact.',true);return;} window.open('https://wa.me/'+p+'?text='+encodeURIComponent(text),'_blank','noopener,noreferrer'); };
  async function init(){
    // Fail closed before any asynchronous auth/config work. The [hidden] CSS
    // rule in admin.html also prevents first-paint exposure if styles elsewhere
    // happen to override the browser's default hidden behavior.
    $('app').hidden=true;
    $('denied').hidden=true;
    $('signout').hidden=true;
    if(!client){
      msg('Supabase configuration is unavailable. Admin dashboard remains locked.',true);
      $('denied').hidden=false;
      return;
    }

    let session=null;
    try {
      const {data,error}=await client.auth.getSession();
      if(error) throw error;
      session=data?.session||null;
      if(session){
        // getUser() validates the access token with Supabase Auth; do not trust
        // a stale local session object alone for an administrative page.
        const {data:userData,error:userError}=await client.auth.getUser();
        if(userError) throw userError;
        if(!userData?.user?.id || userData.user.id!==session.user.id) session=null;
        else session={...session,user:userData.user};
      }
    } catch(authError) {
      console.warn('Admin session validation failed:',authError);
      session=null;
    }

    if(!session?.user?.id){
      const next='/admin';
      window.location.replace('/signin.html?next='+encodeURIComponent(next));
      return;
    }

    $('admin-email').textContent=session.user.email||'Signed in';
    const {data:admin,error:adminError}=await client.from('toursetu_admin_users')
      .select('user_id').eq('user_id',session.user.id).maybeSingle();
    if(adminError||!admin){
      window.location.replace('/signin.html?next='+encodeURIComponent('/admin')+'&reason=admin-required');
      return;
    }
    $('app').hidden=false;
    $('signout').hidden=false;
    await refresh();
  }
  async function refresh(){
    msg('Refreshing…');
    const [p,b,legacy]=await Promise.all([
      client.from('packages').select('id,title,destination,starting_location,vehicles,start_tour_timing,agency_id,agency_base_price').order('created_at',{ascending:false}).limit(250),
      client.from('agency_package_bookings').select('*').order('created_at',{ascending:false}).limit(500),
      client.from('bookings').select('id,package_id,package_title,created_at,customer_email,customer_phone,customer_address,travel_date,selected_vehicles,total_price,status,agency_id,agency_contact,booked_ghoda_qty,booked_dandi_qty,booked_kandi_qty,booked_pitthu_qty,keda_ghoda_qty,keda_dandi_qty,keda_kandi_qty,keda_pitthu_qty,vaishno_ghoda_qty,vaishno_dandi_qty,vaishno_pitthu_qty,vaishno_palki_qty').order('created_at',{ascending:false}).limit(1000)
    ]);
    if(p.error){msg('Could not load packages: '+p.error.message,true);return;}
    if(b.error){msg('Could not load UTR bookings: '+b.error.message,true);return;}
    if(legacy.error){msg('Could not load platform bookings: '+legacy.error.message,true);return;}
    packages=p.data||[];bookings=b.data||[];legacyBookings=legacy.data||[];
    const agencyIds=[...new Set(bookings.map(x=>x.agency_id).concat(legacyBookings.map(x=>x.agency_id)).filter(Boolean))];
    const legacyIds=[...new Set(bookings.map(x=>Number(x.legacy_booking_id)).concat(legacyBookings.map(x=>Number(x.id))).filter(Number.isFinite))];
    const [profilesResult,manifestResult,assignmentResult]=await Promise.all([
      agencyIds.length?client.from('profiles').select('id,company_name,phone,role').in('id',agencyIds):Promise.resolve({data:[],error:null}),
      legacyIds.length?client.from('customer_passenger_manifests').select('booking_id,leader_traveler_name,whatsapp_mobile_number,exact_pickup_address,adults_count,kids_count,total_passengers').in('booking_id',legacyIds):Promise.resolve({data:[],error:null}),
      legacyIds.length?client.from('agency_booking_vehicle_assignments').select('booking_id,agency_id,vehicle_model_name,vehicle_registration_number,assigned_driver_name,driver_contact_number,vendor_whatsapp_number').in('booking_id',legacyIds):Promise.resolve({data:[],error:null})
    ]);
    agencyProfiles=profilesResult.data||[];
    bookingManifests=manifestResult.data||[];
    vehicleAssignments=assignmentResult.data||[];
    const detailErrors=[profilesResult.error,manifestResult.error,assignmentResult.error].filter(Boolean);
    if(detailErrors.length) console.warn('Some admin booking detail lookups were unavailable:',detailErrors.map(x=>x.message));
    $('kpi-total').textContent=bookings.length;
    $('kpi-pending').textContent=bookings.filter(x=>x.payment_status==='pending_verification').length;
    $('kpi-confirmed').textContent=bookings.filter(x=>x.payment_status==='confirmed').length;
    $('kpi-token').textContent=money(bookings.filter(x=>x.payment_status==='confirmed').reduce((s,x)=>s+Number(x.platform_token_amount||0),0));
    $('kpi-vendor-received').textContent=bookings.filter(x=>x.vendor_balance_status==='received').length;
    renderPackages();renderBookings();renderLegacyBookings();msg('Dashboard updated.');if(typeof window.loadAdminReferralPayouts==='function')await window.loadAdminReferralPayouts();
  }
  function renderPackages(){
    const q=$('package-search').value.trim().toLowerCase();
    const rows=packages.filter(p=>(p.title||p.destination||'').toLowerCase().includes(q));
    $('packages-body').replaceChildren();
    if(!rows.length){$('packages-body').innerHTML='<tr><td colspan="6">No matching packages.</td></tr>';return;}
    rows.forEach(p=>{
      const tr=document.createElement('tr');
      const base=Number(p.agency_base_price||0),token=base*.15;
      tr.innerHTML='<td><strong>'+esc(p.title||p.destination||'Package #'+p.id)+'</strong><br><small>#'+p.id+'</small></td><td><small>'+esc(p.agency_id)+'</small></td><td><input aria-label="Vendor base price" type="number" min="1" step="0.01" value="'+(base||'')+'" data-price-id="'+p.id+'"></td><td>'+money(token)+'</td><td>'+money(base+token)+'</td><td><button class="secondary" data-save-price="'+p.id+'">Save price</button></td>';
      $('packages-body').append(tr);
    });
  }
  function renderLegacyBookings(){
    const q=$('legacy-booking-search').value.trim().toLowerCase();
    const rows=legacyBookings.filter(b=>[b.id,b.package_id,b.package_title,b.customer_email,b.customer_phone,b.customer_address,b.status,b.agency_id,b.agency_contact].some(v=>String(v??'').toLowerCase().includes(q)));
    const body=$('legacy-bookings-body');body.replaceChildren();
    if(!rows.length){body.innerHTML='<tr><td colspan="8">No matching platform bookings.</td></tr>';return;}
    const value=(v)=>v===null||v===undefined||v===''?'—':String(v);
    const cell=(label,v)=>'<div class="booking-detail"><strong>'+esc(label)+'</strong><span>'+esc(value(v))+'</span></div>';
    rows.forEach(b=>{
      const linked=bookings.find(x=>Number(x.legacy_booking_id)===Number(b.id));
      const base=Number(linked?.vendor_base_price??b.total_price??0);
      const token=Number(linked?.platform_token_amount??Math.round(base*.15*100)/100);
      const total=Number(linked?.customer_total_amount??base+token),vendor=base;
      const tr=document.createElement('tr');
      tr.innerHTML='<td><strong>#'+esc(b.id)+'</strong><br>'+esc(b.package_title)+'<br><small>Package ID: '+esc(b.package_id)+'</small></td><td>'+esc(b.customer_email)+'<br>'+esc(b.customer_phone)+'</td><td>'+esc(b.travel_date)+'</td><td>'+esc(b.selected_vehicles)+'</td><td><strong>'+money(total)+'</strong><br><small>15% commission: '+money(token)+'<br>100% vendor base: '+money(vendor)+'</small></td><td>'+esc(b.status)+'</td><td>'+esc(b.created_at?new Date(b.created_at).toLocaleString('en-IN'):'—')+'</td><td><details><summary>View all fields</summary><div class="booking-details-grid">'+
        cell('Booking ID',b.id)+cell('Package ID',b.package_id)+cell('Package title',b.package_title)+cell('Created at',b.created_at)+
        cell('Customer email',b.customer_email)+cell('Customer phone',b.customer_phone)+cell('Customer address',b.customer_address)+cell('Travel date',b.travel_date)+
        cell('Selected vehicles',b.selected_vehicles)+cell('Vendor base price (100%)',money(vendor))+cell('TourSetu commission (15%)',money(token))+cell('Customer total',money(total))+
        cell('Status',b.status)+cell('Agency ID',b.agency_id)+cell('Agency contact',b.agency_contact)+
        cell('UTR / payment reference',linked?.utr_number)+cell('Platform token status',linked?.payment_status||'pending')+cell('Vendor balance amount',money(linked?.vendor_balance_amount ?? (linked?.legacy_booking_id ? vendor : (linked?.vendor_base_price ?? vendor))))+cell('100% vendor base settlement',linked?.vendor_balance_status==='received'?'Received by Agency':'Pending Tour Start')+cell('Settlement method note',linked?.vendor_balance_method_note)+cell('Settlement received at',linked?.vendor_balance_received_at ? new Date(linked.vendor_balance_received_at).toLocaleString('en-IN') : null)+
        '</div></details></td>';
      body.append(tr);
    });
  }
  const packageFor = (b, legacy) => packages.find(p=>Number(p.id)===Number(b.package_id||legacy?.package_id));
  const agencyFor = (b, legacy) => agencyProfiles.find(p=>p.id===(b.agency_id||legacy?.agency_id));
  const manifestFor = (b, legacy) => {
    const id=Number(b.legacy_booking_id||legacy?.id);
    return Number.isFinite(id)?bookingManifests.find(x=>Number(x.booking_id)===id):null;
  };
  const assignmentFor = (b, legacy) => {
    const id=Number(b.legacy_booking_id||legacy?.id);
    return Number.isFinite(id)?vehicleAssignments.find(x=>Number(x.booking_id)===id):null;
  };
  const formatTourTime = (value) => {
    if(!value)return '';
    const m=String(value).match(/^(\d{1,2}):(\d{2})/);
    if(!m)return String(value);
    const h=Number(m[1]),minute=m[2],suffix=h>=12?'PM':'AM';
    return (h%12||12)+':'+minute+' '+suffix;
  };
  const vehicleSummary = (b, legacy, pkg) => {
    const assigned=vehicleAssignments.filter(x=>Number(x.booking_id)===Number(b.legacy_booking_id||legacy?.id));
    const items=[];
    assigned.forEach(v=>items.push([v.vehicle_model_name||'Vehicle',v.vehicle_registration_number?'Reg. '+v.vehicle_registration_number:'',v.assigned_driver_name?'Driver '+v.assigned_driver_name:'',v.driver_contact_number?'Driver phone '+v.driver_contact_number:''].filter(Boolean).join(' — ')));
    const raw=pkg?.vehicles;
    if(!items.length&&raw){
      let parsed=raw;
      if(typeof parsed==='string'){try{parsed=JSON.parse(parsed);}catch{}}
      if(Array.isArray(parsed)) parsed.forEach(v=>{
        if(typeof v==='string')items.push(v);
        else if(v&&typeof v==='object'){
          const name=v.vehicle_name||v.name||v.model||v.vehicle_type||v.type||v.title||'Vehicle';
          const qty=v.quantity??v.qty??v.count;
          items.push(String(name)+(qty!==undefined?' × '+qty:''));
        }
      });
      else if(parsed&&typeof parsed==='object') Object.entries(parsed).forEach(([name,v])=>{
        if(v===null||v===false||v===0)return;
        if(typeof v==='number')items.push(name+' × '+v);
        else if(typeof v==='string')items.push(name+': '+v);
        else if(typeof v==='object')items.push(name+(v.quantity||v.qty?' × '+(v.quantity||v.qty):''));
        else items.push(name);
      });
    }
    if(!items.length&&legacy?.selected_vehicles)items.push(String(legacy.selected_vehicles));
    if(!items.length){
      const qtyFields=['booked_ghoda_qty','booked_dandi_qty','booked_kandi_qty','booked_pitthu_qty','keda_ghoda_qty','keda_dandi_qty','keda_kandi_qty','keda_pitthu_qty','vaishno_ghoda_qty','vaishno_dandi_qty','vaishno_pitthu_qty','vaishno_palki_qty'];
      qtyFields.forEach(k=>{if(Number(legacy?.[k]||0)>0)items.push(k.replace(/_qty$/,'').replaceAll('_',' ')+' × '+legacy[k]);});
    }
    return items.length?items.map((v,i)=>(i+1)+'. '+v).join('\n'):'Not recorded on this booking';
  };
  function vendorOperationalMessage(b){
    const legacy=legacyBookings.find(x=>Number(x.id)===Number(b.legacy_booking_id));
    const pkg=packageFor(b,legacy),agency=agencyFor(b,legacy),manifest=manifestFor(b,legacy);
    const bookingId=b.legacy_booking_id||legacy?.id||b.id;
    const date=b.travel_date||legacy?.travel_date||'Not recorded';
    const timing=formatTourTime(pkg?.start_tour_timing)||'Not recorded';
    const pickup=manifest?.exact_pickup_address||legacy?.customer_address||pkg?.starting_location||'Not recorded';
    const leader=manifest?.leader_traveler_name||b.customer_name||legacy?.customer_email||'Not recorded';
    const leaderPhone=manifest?.whatsapp_mobile_number||b.customer_phone||legacy?.customer_phone||'Not recorded';
    const adults=manifest?.adults_count,kids=manifest?.kids_count,total=manifest?.total_passengers||b.guest_count;
    const passengerLine=adults!==null&&adults!==undefined
      ? 'Adults: '+adults+' | Kids: '+(kids??0)+' | Total: '+(total??(Number(adults)+Number(kids||0)))
      : 'Total guests/passengers: '+(total??'Not recorded')+' (adult/kid split not recorded)';
    const base=Number(b.vendor_base_price??legacy?.total_price??pkg?.agency_base_price??0);
    const token=Number(b.platform_token_amount??Math.round(base*.15*100)/100);
    const packageTotal=Number(b.customer_total_amount??base+token);
    const vendorBalance=Number(b.vendor_balance_amount??base);
    const tokenStatus=['confirmed','verified','paid'].includes(String(b.payment_status||'').toLowerCase())?'Paid / verified to TourSetu':String(b.payment_status||'Status not recorded');
    const vehicleText=vehicleSummary(b,legacy,pkg);
    return [
      'TOURSETU — VENDOR BOOKING OPERATIONS',
      'Booking / Request ID: '+bookingId+(b.id!==bookingId?' | Payment ledger ID: '+b.id:''),
      'Package: '+(b.package_title||legacy?.package_title||pkg?.title||'Not recorded'),
      'Assigned Agency: '+(agency?.company_name||'Agency profile name unavailable')+' ('+(agency?.id||b.agency_id||legacy?.agency_id||'ID unavailable')+')',
      'Travel date: '+date,
      'Tour start timing: '+timing,
      'Exact pickup address / location: '+pickup,
      'Leader traveler: '+leader,
      'Leader contact / WhatsApp: '+leaderPhone,
      'Passengers: '+passengerLine,
      'Booked vehicles:\n'+vehicleText,
      'PAYMENT DETAILS',
      'Vendor Base Price (100%) — payable directly to agency on tour start: '+money(base),
      'TourSetu Platform Commission (15%) — paid upfront: '+money(token)+' ('+tokenStatus+')',
      'Customer Total (base + commission): '+money(packageTotal),
      'UTR: '+(b.utr_number||'Not recorded'),
      '100% Vendor Base Price to collect directly from customer on tour start date: '+money(vendorBalance),
      'Please coordinate the tour and collect the full vendor base price directly from the customer on the tour start date. TourSetu commission is paid separately upfront.'
    ].join('\n');
  }
  const vendorPhoneFor = (b) => {
    const legacy=legacyBookings.find(x=>Number(x.id)===Number(b.legacy_booking_id));
    const assignment=assignmentFor(b,legacy);
    // Use the booking-specific payment contact only; never substitute the admin
    // number or a generic agency profile phone for this operational contact.
    return phoneForWa(assignment?.vendor_whatsapp_number)||phoneForWa(b.vendor_phone_snapshot)||'';
  };
  const vendorPhoneLabelFor = (b) => {
    const phone=vendorPhoneFor(b);
    return phone ? '+'+phone : 'Not saved';
  };
  function renderBookings(){
    const status=$('status-filter').value,q=$('booking-search').value.trim().toLowerCase();
    const rows=bookings.filter(b=>(!status||b.payment_status===status)&&[b.customer_name,b.customer_phone,b.utr_number,b.package_title].some(v=>String(v||'').toLowerCase().includes(q)));
    $('bookings-body').replaceChildren();
    if(!rows.length){$('bookings-body').innerHTML='<tr><td colspan="6">No matching bookings.</td></tr>';return;}
    rows.forEach(b=>{
      const tr=document.createElement('tr');
      const badge='<span class="badge '+esc(b.payment_status)+'">'+esc(b.payment_status.replaceAll('_',' '))+'</span>';
      const actions=b.payment_status==='pending_verification'
        ? '<button class="primary" data-verify="confirmed" data-id="'+b.id+'">Confirm</button><button class="danger" data-verify="rejected" data-id="'+b.id+'">Reject</button>'
        : b.payment_status==='confirmed'
          ? '<button class="secondary" data-wa-customer="'+b.id+'">WhatsApp customer</button>'+(vendorPhoneFor(b)?'<button class="secondary" data-wa-vendor="'+b.id+'">WhatsApp vendor</button>':'<button class="secondary" disabled title="Assigned agency WhatsApp number is missing or invalid">Vendor phone unavailable</button><small class="error">Cannot open WhatsApp: assigned agency has no valid phone number.</small>')
          : '—';
      const legacy=legacyBookings.find(x=>Number(x.id)===Number(b.legacy_booking_id));const expectedToken=Number(b.platform_token_amount??(Number(b.vendor_base_price||legacy?.total_price||0)*.15));
      const roundedExpectedToken=Math.round(expectedToken*100)/100;
      tr.innerHTML='<td><strong>'+esc(b.customer_name)+'</strong><br>'+esc(b.customer_phone)+'<br><small>'+esc(b.package_title)+'</small><br><small>Vendor WhatsApp: <strong>'+esc(vendorPhoneLabelFor(b))+'</strong></small>'+(b.legacy_booking_id?'<br><small>Existing request #'+esc(b.legacy_booking_id)+'</small>':'')+'</td><td>'+esc(b.travel_date)+'<br>'+esc(b.guest_count)+' guests</td><td>Base '+money(b.vendor_base_price)+'<br>Token '+money(roundedExpectedToken)+'<br><strong>Total '+money(b.customer_total_amount)+'</strong></td><td><strong>'+esc(b.utr_number)+'</strong><br><small>Expected 15% commission: <strong>'+money(roundedExpectedToken)+'</strong></small></td><td>'+badge+'<br><small>Vendor: <strong>'+esc(b.vendor_balance_status==='received'?'Received by Agency':'Pending Tour Start')+'</strong></small>'+(b.vendor_balance_method_note?'<br><small>'+esc(b.vendor_balance_method_note)+'</small>':'')+(b.verification_note?'<br><small>'+esc(b.verification_note)+'</small>':'')+'</td><td><div class="row-actions">'+actions+'</div></td>';
      $('bookings-body').append(tr);
    });
  }
  document.addEventListener('click',async e=>{
    const save=e.target.closest('[data-save-price]');
    if(save){
      const id=Number(save.dataset.savePrice),input=document.querySelector('[data-price-id="'+id+'"]'),price=Number(input?.value);
      if(!Number.isFinite(price)||price<=0){msg('Enter a valid vendor base price.',true);return;}
      save.disabled=true;
      const {error}=await client.from('packages').update({agency_base_price:price}).eq('id',id);
      save.disabled=false;if(error){msg('Price save failed: '+error.message,true);return;}
      msg('Vendor base price saved. Token and total are recalculated on checkout.');await refresh();return;
    }
    const verify=e.target.closest('[data-verify]');
    if(verify){
      const b=bookings.find(x=>x.id===verify.dataset.id);if(!b)return;
      if(!window.confirm('Mark UTR '+b.utr_number+' as '+verify.dataset.verify+'?'))return;
      verify.disabled=true;
      const {error}=await client.from('agency_package_bookings').update({payment_status:verify.dataset.verify,verification_note:verify.dataset.verify==='rejected'?'UTR rejected by admin':null}).eq('id',b.id).eq('payment_status','pending_verification');
      if(error){msg('Verification failed: '+error.message,true);verify.disabled=false;return;}
      if(verify.dataset.verify==='confirmed'){const {error:notifyError}=await client.functions.invoke('send-booking-notification',{body:{action:'payment_confirmed',booking_type:'agency',booking_id:b.id}});if(notifyError)console.warn('Agency commission payment notification deferred:',notifyError.message);}
      msg('UTR decision saved and audit logged by the database.');await refresh();return;
    }
    const customer=e.target.closest('[data-wa-customer]');const vendor=e.target.closest('[data-wa-vendor]');
    if(customer||vendor){
      const target=customer||vendor;
      const b=bookings.find(x=>String(x.id)===String(customer?customer.dataset.waCustomer:vendor.dataset.waVendor));if(!b)return;
      if(customer){
        const text='Hello '+b.customer_name+', your TourSetu booking for '+b.package_title+' is confirmed. Travel date: '+b.travel_date+'. Guests: '+b.guest_count+'. Vendor base (100%) payable directly to agency on tour start: '+money(b.vendor_base_price)+'. TourSetu commission (15%) paid upfront: '+money(b.platform_token_amount)+'. Customer total: '+money(b.customer_total_amount)+'. Booking ID: '+b.id+'.';
        wa(b.customer_phone,text);
      }else{
        const phone=vendorPhoneFor(b);
        if(!phone){msg('WhatsApp not opened. The assigned agency/vendor phone number is missing or invalid on this booking and agency profile.',true);return;}
        wa(phone,vendorOperationalMessage(b));
      }
    }
  });
  $('refresh').addEventListener('click',refresh);
  $('package-search').addEventListener('input',renderPackages);
  $('status-filter').addEventListener('change',renderBookings);
  $('booking-search').addEventListener('input',renderBookings);
  $('legacy-booking-search').addEventListener('input',renderLegacyBookings);
  $('signout').addEventListener('click',async()=>{await client.auth.signOut();location.href='/signin.html';});
  init().catch(e=>{console.error(e);msg(e.message||'Unable to initialize admin dashboard.',true);});
})();