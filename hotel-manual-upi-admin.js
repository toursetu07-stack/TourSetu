(() => {
  'use strict';
  const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{};
  const client=window.supabase?.createClient?.(cfg.url,cfg.publishableKey);
  const $=id=>document.getElementById(id);
  const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const phone=value=>{let p=String(value||'').replace(/\D/g,'');if(p.length===10)p='91'+p;return /^91[6-9]\d{9}$/.test(p)?p:'';};
  const wa=(number,message)=>{const p=phone(number);if(!p)return '';return 'https://wa.me/'+p+'?text='+encodeURIComponent(message);};
  let bookings=[],contacts=new Map(),hotels=new Map();
  const status=text=>{const node=$('hotel-admin-status');if(node)node.textContent=text;};
  async function authorize(){
    if(!client){status('Supabase configuration unavailable. Hotel admin panel remains locked.');return false;}
    try{
      const {data,error}=await client.auth.getSession();if(error)throw error;
      const session=data?.session;if(!session?.user?.id)return false;
      const {data:userData,error:userError}=await client.auth.getUser();if(userError)throw userError;
      if(!userData?.user?.id||userData.user.id!==session.user.id)return false;
      const {data:admin,error:adminError}=await client.from('toursetu_admin_users').select('user_id').eq('user_id',userData.user.id).maybeSingle();
      if(adminError||!admin)return false;
      return true;
    }catch(error){console.error('Hotel admin authorization failed:',error);return false;}
  }
  async function refresh(){
    status('Loading Registered Hotel UTR submissions…');
    const {data,error}=await client.from('hotel_bookings')
      .select('id,customer_id,hotel_name,room_type,location,check_in_date,check_out_date,rooms_booked,guests_count,hotel_base_amount,platform_commission_amount,customer_total_amount,utr_number,manual_upi_status,customer_email,created_at,utr_verification_note')
      .order('created_at',{ascending:false}).limit(500);
    if(error){status('Hotel booking load failed: '+error.message);return;}
    bookings=data||[];
    const ids=[...new Set(bookings.map(x=>x.id))];
    const results=await Promise.all(bookings.map(async b=>{
      const {data,error}=await client.rpc('get_hotel_booking_admin_contacts',{p_booking_id:b.id});
      if(error){console.warn('Hotel admin contact lookup failed',b.id,error.message);return [b.id,{}];}
      return [b.id,Array.isArray(data)?(data[0]||{}):(data||{})];
    }));
    contacts=new Map(results);
    render();status('Hotel UTR records updated.');
  }
  function render(){
    const body=$('hotel-bookings-body');if(!body)return;body.replaceChildren();
    const q=String($('hotel-booking-search')?.value||'').trim().toLowerCase();
    const filter=String($('hotel-status-filter')?.value||'');
    const rows=bookings.filter(b=>(!filter||b.manual_upi_status===filter)&&[
      b.hotel_name,b.room_type,b.customer_email,b.utr_number,b.id,b.location
    ].some(v=>String(v||'').toLowerCase().includes(q)));
    if(!rows.length){const tr=document.createElement('tr');tr.innerHTML='<td colspan="6">No matching hotel bookings.</td>';body.appendChild(tr);return;}
    rows.forEach(b=>{
      const c=contacts.get(b.id)||{},base=Number(b.hotel_base_amount||0),commission=Number(b.platform_commission_amount||Math.round(base*.15*100)/100),total=Number(b.customer_total_amount||base+commission);
      const tr=document.createElement('tr');
      const statusLabel=b.manual_upi_status==='pending_verification'?'Pending verification':b.manual_upi_status==='paid'?'PAID':b.manual_upi_status==='rejected'?'Rejected':'Not submitted';
      const customerMessage=[
        'TOURSETU — HOTEL BOOKING UPDATE','Booking ID: '+b.id,'Hotel: '+b.hotel_name,
        'Room: '+b.room_type,'Check-in: '+b.check_in_date,'Check-out: '+b.check_out_date,
        'Rooms: '+b.rooms_booked,'Guests: '+(b.guests_count||1),
        'Hotel Base: '+money(base),'TourSetu Platform Commission (15%): '+money(commission),
        'Customer Total: '+money(total),'UTR: '+(b.utr_number||'Not submitted'),
        'UTR status: '+statusLabel,
        b.manual_upi_status==='paid'?'Your hotel contact is now unlocked. Pay the hotel base directly at check-in.':'Hotel contact remains locked until UTR verification.'
      ].join('\n');
      const hotelMessage=[
        'TOURSETU — CONFIRMED HOTEL BOOKING','Booking ID: '+b.id,'Hotel: '+b.hotel_name,
        'Room: '+b.room_type,'Check-in: '+b.check_in_date,'Check-out: '+b.check_out_date,
        'Rooms: '+b.rooms_booked,'Guests: '+(b.guests_count||1),
        'Hotel Base Balance to collect directly at check-in: '+money(base),
        'TourSetu Commission (15%) collected upfront: '+money(commission),
        'Customer Total: '+money(total),'Please coordinate guest arrival and collect the full hotel base directly from the customer at check-in.'
      ].join('\n');
      const actions=document.createElement('div');actions.className='row-actions';
      const cust=document.createElement('a');cust.className='secondary';cust.href=wa(c.customer_phone,customerMessage)||'#';cust.target='_blank';cust.rel='noopener noreferrer';cust.textContent='WhatsApp customer';
      const owner=document.createElement('a');owner.className='secondary';owner.href=wa(c.owner_phone,hotelMessage)||'#';owner.target='_blank';owner.rel='noopener noreferrer';owner.textContent='WhatsApp hotel';
      if(!c.customer_phone){cust.removeAttribute('href');cust.title='Customer WhatsApp number unavailable';}
      if(!c.owner_phone){owner.removeAttribute('href');owner.title='Hotel owner WhatsApp number unavailable';}
      actions.append(cust,owner);
      if(b.manual_upi_status==='pending_verification'){
        const confirm=document.createElement('button');confirm.className='primary';confirm.dataset.hotelVerify='paid';confirm.dataset.id=b.id;confirm.textContent='Confirm UTR';
        const reject=document.createElement('button');reject.className='danger';reject.dataset.hotelVerify='rejected';reject.dataset.id=b.id;reject.textContent='Reject UTR';
        actions.append(confirm,reject);
      }
      const price=document.createElement('td');price.innerHTML='<strong>Base: '+esc(money(base))+'</strong><br><small>15% Token: '+esc(money(commission))+'<br>Total: '+esc(money(total))+'</small>';
      const identity=document.createElement('td');identity.innerHTML='<strong>'+esc(b.hotel_name)+'</strong><br><small>'+esc(b.room_type)+' · '+esc(b.customer_email||b.customer_id)+'</small><br><small>Booking: '+esc(b.id)+'</small>';
      const dates=document.createElement('td');dates.textContent=b.check_in_date+' → '+b.check_out_date+' · '+b.rooms_booked+' room(s) · '+(b.guests_count||1)+' guest(s)';
      const utr=document.createElement('td');utr.textContent=b.utr_number||'—';
      const state=document.createElement('td');const badge=document.createElement('span');badge.className='badge '+(b.manual_upi_status==='paid'?'confirmed':b.manual_upi_status==='rejected'?'rejected':'');badge.textContent=statusLabel;state.appendChild(badge);
      const actionCell=document.createElement('td');actionCell.appendChild(actions);
      tr.append(identity,dates,price,utr,state,actionCell);body.appendChild(tr);
    });
  }
  async function verify(id,decision){
    const booking=bookings.find(x=>x.id===id);if(!booking)return;
    let note='';
    if(decision==='rejected'){note=window.prompt('Reason for rejecting this hotel UTR (optional):','')??null;if(note===null)return;}
    else if(!window.confirm('Confirm this 12-digit UTR as PAID? Hotel contact will be revealed to the customer.'))return;
    status('Saving verification decision…');
    const {error}=await client.from('hotel_bookings').update({
      manual_upi_status:decision,
      utr_verification_note:note
    }).eq('id',id).eq('manual_upi_status','pending_verification');
    if(error){status('Verification failed: '+error.message);return;}
    if(decision==='paid'){const {error:notifyError}=await client.functions.invoke('send-booking-notification',{body:{action:'payment_confirmed',booking_type:'hotel',booking_id:id}});if(notifyError)console.warn('Hotel commission payment notification deferred:',notifyError.message);}
    await refresh();
  }
  document.addEventListener('click',event=>{
    const button=event.target instanceof Element?event.target.closest('[data-hotel-verify][data-id]'):null;
    if(!button)return;event.preventDefault();if(button.disabled)return;
    button.disabled=true;void verify(button.dataset.id,button.dataset.hotelVerify).finally(()=>{if(button.isConnected)button.disabled=false;});
  });
  $('hotel-admin-refresh')?.addEventListener('click',refresh);
  $('hotel-booking-search')?.addEventListener('input',render);
  $('hotel-status-filter')?.addEventListener('change',render);
  (async()=>{
    if(!await authorize()){const panel=$('hotel-admin-panel');if(panel)panel.hidden=true;return;}
    const panel=$('hotel-admin-panel');if(panel)panel.hidden=false;
    await refresh();
  })();
})();