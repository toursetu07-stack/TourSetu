(() => {
  const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{},upi=window.TOURSETU_MANUAL_UPI_CONFIG||{};
  const client=window.supabase?.createClient?.(cfg.url,cfg.publishableKey),$=id=>document.getElementById(id);
  const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
  const status=(text,error=false)=>{$('checkout-status').textContent=text;$('checkout-status').classList.toggle('error',error);};
  let pkg=null,token=0,total=0;
  async function init(){
    if(!client){status('Supabase configuration unavailable.',true);return;}
    const {data:{session}}=await client.auth.getSession();
    if(!session){status('Please sign in before checkout.');const a=document.createElement('a');a.href='/signin.html';a.textContent='Sign in to continue';$('checkout-status').append(' ',a);$('checkout-form').hidden=true;return;}
    const id=new URLSearchParams(location.search).get('package');
    if(!/^\d+$/.test(id||'')){status('A valid package ID is required.',true);return;}
    const {data,error}=await client.from('packages').select('id,title,destination,description,agency_base_price').eq('id',Number(id)).maybeSingle();
    if(error||!data||!Number(data.agency_base_price)){status('This package is not enabled for manual-UPI checkout yet.',true);return;}
    pkg=data;const base=Number(pkg.agency_base_price);token=Math.round(base*.15*100)/100;total=base+token;
    $('package-info').innerHTML='<h2></h2><p class="hint"></p>';$('package-info').querySelector('h2').textContent=pkg.title||pkg.destination||'Agency package';$('package-info').querySelector('p').textContent=pkg.description||'Agency tour package';
    $('base-price').textContent=money(base);$('token-price').textContent=money(token);$('total-price').textContent=money(total);
    $('upi-id').textContent=upi.upiId||'UPI ID not configured';
    $('upi-qr').src=upi.qrPath||'/upi-qr.png';$('upi-qr').addEventListener('error',()=>{$('upi-qr').hidden=true;});
    if(!upi.upiId){
      const submitButton=$('checkout-form').querySelector('button[type=submit]');
      submitButton.disabled=true;
      submitButton.title='UPI ID must be configured before UTR submission can be enabled.';
      status('Manual UPI checkout is not active yet. TourSetu admin must configure the verified UPI ID first.');
    }
    if(upi.upiId){
      const params=new URLSearchParams({pa:upi.upiId,pn:upi.payeeName||'TourSetu',am:token.toFixed(2),cu:'INR',tn:'TourSetu package token '+pkg.id});
      $('upi-pay').href='upi://pay?'+params.toString();$('upi-pay').classList.remove('disabled');$('upi-pay').removeAttribute('aria-disabled');
    }
    $('copy-upi').addEventListener('click',async()=>{if(!upi.upiId){status('UPI ID has not been configured.',true);return;}try{await navigator.clipboard.writeText(upi.upiId);status('UPI ID copied.');}catch{status('Unable to copy UPI ID on this browser.',true);}});
    const today=new Date();$('travel-date').min=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
    $('checkout-form').addEventListener('submit',submit);
  }
  async function submit(e){
    e.preventDefault();if(!pkg)return;
    const name=$('customer-name').value.trim(),phone=$('customer-phone').value.trim(),date=$('travel-date').value,guests=Number($('guest-count').value),utr=$('utr').value.trim();
    if(!/^[6-9]\d{9}$/.test(phone)){status('Enter a valid 10-digit Indian mobile number.',true);return;}
    if(!/^\d{12}$/.test(utr)){status('UTR must contain exactly 12 digits.',true);return;}
    const button=$('checkout-form').querySelector('button[type=submit]');button.disabled=true;button.textContent='Submitting…';
    const {data,error}=await client.rpc('submit_agency_package_utr',{p_package_id:pkg.id,p_customer_name:name,p_customer_phone:phone,p_travel_date:date,p_guest_count:guests,p_utr_number:utr});
    button.disabled=false;button.textContent='Submit UTR for verification';
    if(error){status(error.message||'Unable to submit UTR.',true);return;}
    status('UTR submitted successfully. Booking is pending manual verification. Reference: '+data);
    $('checkout-form').reset();
  }
  init().catch(e=>{console.error(e);status(e.message||'Checkout could not load.',true);});
})();