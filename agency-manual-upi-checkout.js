(() => {
  const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{},upi=window.TOURSETU_MANUAL_UPI_CONFIG||{};
  const client=window.supabase?.createClient?.(cfg.url,cfg.publishableKey),$=id=>document.getElementById(id);
  const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
  const status=(text,error=false)=>{$('checkout-status').textContent=text;$('checkout-status').classList.toggle('error',error);};
  let pkg=null,legacyBookingId=null,bookingAgencyId=null,legacyBooking=null,token=0;
  async function init(){
    if(!client){status('Supabase configuration unavailable.',true);return;}
    const {data:{session}}=await client.auth.getSession();
    if(!session){status('Please sign in before checkout.');const a=document.createElement('a');a.href='/signin.html?next='+encodeURIComponent(location.pathname+location.search);a.textContent='Sign in to continue';$('checkout-status').append(' ',a);$('checkout-form').hidden=true;return;}
    const params=new URLSearchParams(location.search),bookingParam=params.get('booking');let packageParam=params.get('package');
    if(bookingParam){
      if(!/^\d+$/.test(bookingParam)){status('A valid existing booking ID is required.',true);return;}
      legacyBookingId=Number(bookingParam);
      const {data:booking,error:bookingError}=await client.from('bookings')
        .select('id,customer_id,status,package_id,agency_id,package_title,travel_date,total_price,hotel_id,booking_type')
        .eq('id',legacyBookingId).eq('customer_id',session.user.id).maybeSingle();
      if(bookingError||!booking||!['approved','confirmed'].includes(String(booking.status||'').toLowerCase())||booking.hotel_id||booking.booking_type==='taxi'){
        status('This approved Agency booking is not available for manual-UPI checkout.',true);return;
      }
      legacyBooking=booking;bookingAgencyId=booking.agency_id;
      if(!/^\d+$/.test(String(booking.package_id||''))){status('This booking is not linked to an eligible Agency package.',true);return;}
      const {data:manifest,error:manifestError}=await client.from('customer_passenger_manifests')
        .select('leader_traveler_name,whatsapp_mobile_number,total_passengers')
        .eq('booking_id',legacyBookingId).eq('customer_id',session.user.id).maybeSingle();
      if(manifestError||!manifest){status('Passenger manifest was not found. Please save it before payment.',true);return;}
      $('customer-name').value=manifest.leader_traveler_name||'';
      $('customer-phone').value=manifest.whatsapp_mobile_number||'';
      $('travel-date').value=booking.travel_date||'';
      $('guest-count').value=String(manifest.total_passengers||1);
      ['customer-name','customer-phone','travel-date','guest-count'].forEach(id=>$(id).readOnly=true);
      $('package-info').innerHTML='<h2></h2><p class="hint"></p>';
      $('package-info').querySelector('h2').textContent=(booking.package_title||'Agency package')+' — existing request #'+legacyBookingId;
      $('package-info').querySelector('p').textContent='Your passenger manifest is already saved. This UTR will be attached to the existing approved booking; no duplicate booking will be created.';
      packageParam=String(booking.package_id);
    }
    if(!/^\d+$/.test(packageParam||'')){status('A valid package ID is required.',true);return;}
    const {data,error}=await client.from('packages').select('id,title,destination,description,agency_base_price,agency_id').eq('id',Number(packageParam)).maybeSingle();
    if(error||!data||(!legacyBookingId&&!Number(data.agency_base_price))){status('This package is not available for manual-UPI checkout.',true);return;}
    if(legacyBookingId&&pkgAgencyMismatch(data,legacyBookingId)){status('The package does not match the approved booking. Please contact TourSetu support.',true);return;}
    pkg=data;
    const packageAmount=legacyBookingId?Number(legacyBooking?.total_price):Number(pkg.agency_base_price);
    if(!Number.isFinite(packageAmount)||packageAmount<=0){status('The approved booking does not have a valid package total. Please contact TourSetu support.',true);return;}
    token=Math.round(packageAmount*.15*100)/100;
    const vendorBalance=packageAmount;
    const customerTotal=Math.round((packageAmount+token)*100)/100;
    if(!legacyBookingId){
      $('package-info').innerHTML='<h2></h2><p class="hint"></p>';$('package-info').querySelector('h2').textContent=pkg.title||pkg.destination||'Agency package';$('package-info').querySelector('p').textContent=pkg.description||'Agency tour package';
    }
    $('base-price').textContent=money(vendorBalance);$('token-price').textContent=money(token);$('total-price').textContent=money(customerTotal);$('base-price-label').textContent='Vendor base price (100%) — payable on tour start';$('total-price-label').textContent='Customer total (base + 15% commission)';
    $('upi-id').textContent=upi.upiId||'UPI ID not configured';
    $('upi-qr').alt='Booking-specific TourSetu UPI QR code with the exact 15% platform token amount';
    $('upi-qr').addEventListener('error',()=>{$('upi-qr').hidden=true;});
    if(!upi.upiId){
      const submitButton=$('checkout-form').querySelector('button[type=submit]');
      submitButton.disabled=true;submitButton.title='UPI ID must be configured before UTR submission can be enabled.';
      status('Manual UPI checkout is not active yet. TourSetu admin must configure the verified UPI ID first.');
    }else{
      const paymentReference='TourSetu '+(legacyBookingId?'Booking '+legacyBookingId:'Package '+pkg.id)+' UTR';
      const params=new URLSearchParams({pa:upi.upiId,pn:upi.payeeName||'TourSetu',am:token.toFixed(2),cu:'INR',tn:paymentReference});
      const upiUri='upi://pay?'+params.toString();
      $('upi-qr').src='https://api.qrserver.com/v1/create-qr-code/?size=260x260&format=png&data='+encodeURIComponent(upiUri);
      $('upi-pay').href=upiUri;$('upi-pay').classList.remove('disabled');$('upi-pay').removeAttribute('aria-disabled');
    }
    $('copy-upi').addEventListener('click',async()=>{if(!upi.upiId){status('UPI ID has not been configured.',true);return;}try{await navigator.clipboard.writeText(upi.upiId);status('UPI ID copied.');}catch{status('Unable to copy UPI ID on this browser.',true);}});
    const today=new Date();$('travel-date').min=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
    $('checkout-form').addEventListener('submit',submit);
  }
  function pkgAgencyMismatch(data){
    return !data.agency_id || String(data.agency_id)!==String(bookingAgencyId);
  }
  function showWhatsAppConfirmation(bookingId,customerName,customerPhone,utr,baseAmount,customerTotal){
    const message=[
      'TourSetu booking / UTR submitted',
      'Booking ID: '+bookingId,
      'Package: '+(pkg?.title||pkg?.destination||'Agency package'),
      'Customer: '+customerName,
      'Phone: '+customerPhone,
      'Vendor Base Price (100%): '+money(baseAmount),
      'TourSetu Platform Commission (15%): '+money(token),
      'Customer Total: '+money(customerTotal),
      '12-digit UTR: '+utr
    ].join('\n');
    const link=document.createElement('a');
    link.className='whatsapp-notify full';
    link.href='https://wa.me/919286166994?text='+encodeURIComponent(message);
    link.target='_blank';link.rel='noopener noreferrer';
    link.textContent='Notify Admin on WhatsApp';
    link.setAttribute('aria-label','Notify TourSetu admin on WhatsApp with booking and UTR details');
    $('checkout-form').append(link);
  }
  async function submit(e){
    e.preventDefault();if(!pkg)return;
    const utr=$('utr').value.trim();
    if(!/^\d{12}$/.test(utr)){status('UTR must contain exactly 12 digits.',true);return;}
    const button=$('checkout-form').querySelector('button[type=submit]');button.disabled=true;button.textContent='Submitting…';
    const customerName=$('customer-name').value.trim(),customerPhone=$('customer-phone').value.trim();
    const result=legacyBookingId
      ? await client.rpc('submit_agency_booking_utr',{p_booking_id:legacyBookingId,p_utr_number:utr})
      : await client.rpc('submit_agency_package_utr',{p_package_id:pkg.id,p_customer_name:customerName,p_customer_phone:customerPhone,p_travel_date:$('travel-date').value,p_guest_count:Number($('guest-count').value),p_utr_number:utr});
    button.disabled=false;button.textContent='Submit UTR for verification';
    if(result.error){status(result.error.message||'Unable to submit UTR.',true);return;}
    const bookingId=legacyBookingId||result.data;
    status('UTR submitted successfully. Booking '+bookingId+' is pending manual verification. Use the WhatsApp button below to notify the admin.');
    button.disabled=true;$('utr').disabled=true;
    showWhatsAppConfirmation(bookingId,customerName,customerPhone,utr,packageAmount,customerTotal);
  }
  init().catch(e=>{console.error(e);status(e.message||'Checkout could not load.',true);});
})();
