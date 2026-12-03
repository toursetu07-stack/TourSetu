(() => {
  const cfg = window.__TOURSETU_SUPABASE_CONFIG__ || {};
  const client = window.supabase?.createClient?.(cfg.url, cfg.publishableKey);
  const $ = (id) => document.getElementById(id);
  let packages = [], bookings = [], legacyBookings = [];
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
      client.from('packages').select('id,title,destination,agency_id,agency_base_price').order('created_at',{ascending:false}).limit(250),
      client.from('agency_package_bookings').select('*').order('created_at',{ascending:false}).limit(500),
      client.from('bookings').select('id,package_id,package_title,created_at,customer_email,customer_phone,customer_address,travel_date,selected_vehicles,total_price,status,agency_id,agency_contact').order('created_at',{ascending:false}).limit(1000)
    ]);
    if(p.error){msg('Could not load packages: '+p.error.message,true);return;}
    if(b.error){msg('Could not load UTR bookings: '+b.error.message,true);return;}
    if(legacy.error){msg('Could not load platform bookings: '+legacy.error.message,true);return;}
    packages=p.data||[];bookings=b.data||[];legacyBookings=legacy.data||[];
    $('kpi-total').textContent=bookings.length;
    $('kpi-pending').textContent=bookings.filter(x=>x.payment_status==='pending_verification').length;
    $('kpi-confirmed').textContent=bookings.filter(x=>x.payment_status==='confirmed').length;
    $('kpi-token').textContent=money(bookings.filter(x=>x.payment_status==='confirmed').reduce((s,x)=>s+Number(x.platform_token_amount||0),0));
    $('kpi-vendor-received').textContent=bookings.filter(x=>x.vendor_balance_status==='received').length;
    renderPackages();renderBookings();renderLegacyBookings();msg('Dashboard updated.');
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
      const total=Number(b.total_price||0);
      const token=total*.15,vendor=total*.85;
      const tr=document.createElement('tr');
      tr.innerHTML='<td><strong>#'+esc(b.id)+'</strong><br>'+esc(b.package_title)+'<br><small>Package ID: '+esc(b.package_id)+'</small></td><td>'+esc(b.customer_email)+'<br>'+esc(b.customer_phone)+'</td><td>'+esc(b.travel_date)+'</td><td>'+esc(b.selected_vehicles)+'</td><td><strong>'+money(total)+'</strong><br><small>15% token: '+money(token)+'<br>85% vendor: '+money(vendor)+'</small></td><td>'+esc(b.status)+'</td><td>'+esc(b.created_at?new Date(b.created_at).toLocaleString('en-IN'):'—')+'</td><td><details><summary>View all fields</summary><div class="booking-details-grid">'+
        cell('Booking ID',b.id)+cell('Package ID',b.package_id)+cell('Package title',b.package_title)+cell('Created at',b.created_at)+
        cell('Customer email',b.customer_email)+cell('Customer phone',b.customer_phone)+cell('Customer address',b.customer_address)+cell('Travel date',b.travel_date)+
        cell('Selected vehicles',b.selected_vehicles)+cell('Total price',money(total))+cell('15% token portion',money(token))+cell('85% vendor portion',money(vendor))+
        cell('Status',b.status)+cell('Agency ID',b.agency_id)+cell('Agency contact',b.agency_contact)+
        cell('UTR / payment reference',linked?.utr_number)+cell('Platform token status',linked?.payment_status||'pending')+cell('Vendor balance amount',money(linked?.vendor_balance_amount ?? (linked?.legacy_booking_id ? vendor : (linked?.vendor_base_price ?? vendor))))+cell('85% meetup settlement',linked?.vendor_balance_status==='received'?'Received by Operator':'Pending Meetup')+cell('Settlement method note',linked?.vendor_balance_method_note)+cell('Settlement received at',linked?.vendor_balance_received_at ? new Date(linked.vendor_balance_received_at).toLocaleString('en-IN') : null)+
        '</div></details></td>';
      body.append(tr);
    });
  }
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
          ? '<button class="secondary" data-wa-customer="'+b.id+'">WhatsApp customer</button><button class="secondary" data-wa-vendor="'+b.id+'">WhatsApp vendor</button>'
          : '—';
      const expectedToken=Number(b.platform_token_amount||((b.legacy_booking_id?Number(b.package_total_amount||0):Number(b.vendor_base_price||0))*.15));
      const roundedExpectedToken=Math.round(expectedToken*100)/100;
      tr.innerHTML='<td><strong>'+esc(b.customer_name)+'</strong><br>'+esc(b.customer_phone)+'<br><small>'+esc(b.package_title)+'</small>'+(b.legacy_booking_id?'<br><small>Existing request #'+esc(b.legacy_booking_id)+'</small>':'')+'</td><td>'+esc(b.travel_date)+'<br>'+esc(b.guest_count)+' guests</td><td>Base '+money(b.vendor_base_price)+'<br>Token '+money(roundedExpectedToken)+'<br><strong>Total '+money(b.customer_total_amount)+'</strong></td><td><strong>'+esc(b.utr_number)+'</strong><br><small>Expected 15% token: <strong>'+money(roundedExpectedToken)+'</strong></small></td><td>'+badge+'<br><small>Vendor: <strong>'+esc(b.vendor_balance_status==='received'?'Received by Operator':'Pending Meetup')+'</strong></small>'+(b.vendor_balance_method_note?'<br><small>'+esc(b.vendor_balance_method_note)+'</small>':'')+(b.verification_note?'<br><small>'+esc(b.verification_note)+'</small>':'')+'</td><td><div class="row-actions">'+actions+'</div></td>';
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
      msg('UTR decision saved and audit logged by the database.');await refresh();return;
    }
    const customer=e.target.closest('[data-wa-customer]');const vendor=e.target.closest('[data-wa-vendor]');
    if(customer||vendor){
      const b=bookings.find(x=>x.id===(customer||vendor).dataset.waCustomer||(x.id===(vendor||{}).dataset.waVendor));if(!b)return;
      const text=customer
        ? 'Hello '+b.customer_name+', your TourSetu booking for '+b.package_title+' is confirmed. Travel date: '+b.travel_date+'. Guests: '+b.guest_count+'. TourSetu token received: '+money(b.platform_token_amount)+'. Vendor balance to pay directly: '+money(b.vendor_base_price)+'. Booking ID: '+b.id+'.'
        : 'Hello, a TourSetu customer booking is confirmed for your package '+b.package_title+'. Customer: '+b.customer_name+'. Phone: '+b.customer_phone+'. Travel date: '+b.travel_date+'. Guests: '+b.guest_count+'. Vendor base amount payable directly to you: '+money(b.vendor_base_price)+'. Booking ID: '+b.id+'.';
      wa(customer?b.customer_phone:b.vendor_phone_snapshot,text);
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