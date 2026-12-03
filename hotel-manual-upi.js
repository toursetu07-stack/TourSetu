/* Registered Hotel commission-on-top + manual UPI workflow.
 * Loaded after script.js; Agency and Taxi flows are intentionally untouched.
 */
(() => {
  'use strict';
  const cfg=window.TOURSETU_MANUAL_UPI_CONFIG||{};
  const upiId=String(cfg.upiId||'manish66884@okicici');
  const payee=String(cfg.payeeName||'TourSetu');
  const $=id=>document.getElementById(id);
  const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
  const round=v=>Math.round((Number(v||0)+Number.EPSILON)*100)/100;
  const client=()=>typeof window.getClient==='function'?window.getClient():null;

  // Persist the guest count from the hotel booking modal without altering the
  // existing booking function's public signature or other marketplace inserts.
  const originalGetClient=window.getClient;
  if(typeof originalGetClient==='function'&&!originalGetClient.__hotelGuestWrapped){
    const wrappedGetClient=function(){
      const c=originalGetClient();
      if(c&&!c.__hotelGuestInsertWrapped){
        const from=c.from.bind(c);
        c.from=function(table){
          const builder=from(table);
          if(table==='hotel_bookings'&&builder&&typeof builder.insert==='function'){
            const insert=builder.insert.bind(builder);
            builder.insert=function(values,options){
              const field=$('modal-guests-count');
              const guests=Math.min(50,Math.max(1,parseInt(field?.value||'1',10)||1));
              const rows=Array.isArray(values)?values.map(row=>({...row,guests_count:guests})):{...values,guests_count:guests};
              return insert(rows,options);
            };
          }
          if(table==='hotels'&&builder&&typeof builder.select==='function'){
            const select=builder.select.bind(builder);
            builder.select=function(columns='*',options){
              const requested=String(columns||'*').trim();
              if(requested==='*'||requested.includes('*, rooms(*)')){
                columns='hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image'+(requested.includes('rooms(*)')?', rooms(*)':'');
              }
              return select(columns,options);
            };
          }
          return builder;
        };
        c.__hotelGuestInsertWrapped=true;
      }
      return c;
    };
    wrappedGetClient.__hotelGuestWrapped=true;
    window.getClient=wrappedGetClient;
  }

  function appendPriceBreakdown(parent,base,commission,total,label){
    if(!parent)return;
    let box=parent.querySelector('[data-hotel-price-split]');
    if(!box){box=document.createElement('div');box.dataset.hotelPriceSplit='true';}
    box.replaceChildren();
    box.style.cssText='display:grid;gap:5px;margin-top:10px;padding:11px 13px;background:#f5f8f4;border:1px solid #e1e9df;border-radius:10px;font-size:12px;color:#334155;';
    const row=(name,value,strong=false)=>{
      const line=document.createElement('div');line.style.cssText='display:flex;justify-content:space-between;gap:10px;'+(strong?'font-weight:900;color:#166534;border-top:1px solid #d9e4d6;padding-top:6px;margin-top:3px;':'');
      const a=document.createElement('span');a.textContent=name;const b=document.createElement('span');b.textContent=money(value);line.append(a,b);box.appendChild(line);
    };
    row(label||'Hotel Base',base);
    row('Platform Commission (15%)',commission);
    row('Total',total,true);
    parent.appendChild(box);
  }

  const originalLoad=window.loadCustomerHotelPackages;
  if(typeof originalLoad==='function'){
    window.loadCustomerHotelPackages=async function(...args){
      const result=await originalLoad.apply(this,args);
      const container=$('customer-pkg-list');
      if(!container)return result;
      container.querySelectorAll('.result-card').forEach(card=>{
        const button=card.querySelector('.customer-hotel-book-btn');
        const item=window.__tourSetuHotelBookingItems?.get(button?.dataset.roomCategoryId);
        if(!item)return;
        const base=round(Number(item.price_per_night||item.price||0));
        const commission=round(base*.15),total=round(base+commission);
        const priceEl=card.querySelector('.marketplace-card-content > div:first-child > span:nth-child(2)');
        if(priceEl){priceEl.replaceChildren(document.createTextNode(money(base)+' base/night'));}
        appendPriceBreakdown(card.querySelector('.marketplace-card-content'),base,commission,total,'Hotel Base / night');
      });
      return result;
    };
  }

  const originalOpenModal=window.openHotelBookingModal;
  if(typeof originalOpenModal==='function'){
    window.openHotelBookingModal=function(...args){
      const result=originalOpenModal.apply(this,args);
      const modal=$('hotel-booking-modal');
      if(modal&&!$('modal-guests-count')){
        const wrap=document.createElement('label');
        wrap.style.cssText='display:grid;gap:7px;margin:12px 0;color:#334155;font-weight:700;font-size:13px;';
        wrap.textContent='Number of Guests';
        const input=document.createElement('input');
        input.id='modal-guests-count';input.type='number';input.min='1';input.max='50';input.step='1';input.value='1';
        input.required=true;input.style.cssText='width:100%;min-height:44px;padding:10px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box;';
        wrap.appendChild(input);
        const display=$('modal-total-price-display');
        (display?.parentElement||modal.querySelector('form')||modal).appendChild(wrap);
      }
      return result;
    };
  }

  const originalCalculate=window.calculateHotelTotalPrice;
  if(typeof originalCalculate==='function'){
    window.calculateHotelTotalPrice=function(...args){
      const result=originalCalculate.apply(this,args);
      const display=$('modal-total-price-display');
      const match=String(display?.textContent||'').match(/=\s*₹?([\d,.]+)/);
      const base=match?Number(match[1].replace(/,/g,'')):0;
      if(display&&Number.isFinite(base)){
        const commission=round(base*.15),total=round(base+commission);
        appendPriceBreakdown(display.parentElement,base,commission,total,'Hotel Base for selected stay');
      }
      return result;
    };
  }

  function upiUri(amount,bookingId){
    const params=new URLSearchParams({pa:upiId,pn:payee,am:Number(amount).toFixed(2),cu:'INR',tn:'TourSetu Hotel Booking '+String(bookingId).slice(0,8)});
    return 'upi://pay?'+params.toString();
  }
  function makeButton(label,kind){
    const b=document.createElement('button');b.type='button';b.textContent=label;
    b.style.cssText='border:0;border-radius:9px;padding:11px 15px;font-weight:850;cursor:pointer;background:'+(kind==='primary'?'#167c43':'#e8f0e8')+';color:'+(kind==='primary'?'#fff':'#164b3f')+';';
    return b;
  }
  function showHotelUtrModal(booking){
    $('hotel-manual-upi-modal')?.remove();
    const base=Number(booking.hotel_base_amount||booking.subtotal_amount||0);
    const commission=Number(booking.platform_commission_amount||round(base*.15));
    const total=Number(booking.customer_total_amount||round(base+commission));
    const uri=upiUri(commission,booking.id);
    const qr='https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data='+encodeURIComponent(uri);
    const overlay=document.createElement('div');overlay.id='hotel-manual-upi-modal';
    overlay.style.cssText='position:fixed;inset:0;z-index:1000005;background:rgba(15,23,42,.78);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;';
    const panel=document.createElement('section');panel.style.cssText='width:min(100%,620px);max-height:94vh;overflow:auto;background:#fff;border-radius:18px;padding:22px;box-shadow:0 24px 70px rgba(0,0,0,.3);font-family:Inter,Arial,sans-serif;';
    const title=document.createElement('h2');title.textContent='TourSetu Hotel Commission Payment';title.style.cssText='margin:0 0 8px;color:#17332f;';
    const hint=document.createElement('p');hint.textContent='Pay only the 15% TourSetu platform commission now. Pay the full hotel base directly to the hotel at check-in.';hint.style.cssText='color:#64736e;line-height:1.55;font-size:13px;';
    const split=document.createElement('div');split.style.cssText='display:grid;gap:8px;background:#f5f8f4;border-radius:12px;padding:14px;';
    [['Total Stay Amount',total],['Due Now — 15% Platform Commission',commission],['100% Hotel Base Balance at Check-in',base]].forEach(([label,value])=>{const row=document.createElement('div');row.style.cssText='display:flex;justify-content:space-between;gap:12px;font-size:13px;';const a=document.createElement('span');a.textContent=label;const b=document.createElement('strong');b.textContent=money(value);row.append(a,b);split.appendChild(row);});
    const qrArea=document.createElement('div');qrArea.style.cssText='display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin:16px 0;padding:14px;background:#fafcf9;border:1px dashed #cad8c8;border-radius:12px;';
    const img=document.createElement('img');img.src=qr;img.alt='UPI QR code for the exact TourSetu hotel commission amount';img.width=180;img.height=180;img.style.cssText='width:180px;height:180px;object-fit:contain;background:#fff;border-radius:8px;';
    const qrInfo=document.createElement('div');qrInfo.style.cssText='display:grid;gap:9px;min-width:180px;';
    const id=document.createElement('strong');id.textContent='UPI ID: '+upiId;
    const copy=makeButton('Copy UPI ID','secondary');copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(upiId);copy.textContent='Copied ✓';}catch{copy.textContent='Copy unavailable';}});
    const open=document.createElement('a');open.href=uri;open.textContent='Open UPI App';open.style.cssText='display:inline-flex;justify-content:center;padding:11px 15px;border-radius:9px;background:#167c43;color:#fff;font-weight:850;text-decoration:none;';
    qrInfo.append(id,copy,open);qrArea.append(img,qrInfo);
    const form=document.createElement('form');form.style.cssText='display:grid;gap:10px;';
    const label=document.createElement('label');label.textContent='12-digit UTR / Transaction Reference';label.style.cssText='font-size:13px;font-weight:850;color:#17332f;';
    const input=document.createElement('input');input.type='text';input.inputMode='numeric';input.autocomplete='off';input.maxLength=12;input.pattern='[0-9]{12}';input.required=true;input.placeholder='Enter exactly 12 digits';input.style.cssText='width:100%;min-height:48px;padding:12px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;box-sizing:border-box;';
    const status=document.createElement('p');status.setAttribute('role','status');status.style.cssText='margin:0;font-size:13px;color:#b42318;';
    const actions=document.createElement('div');actions.style.cssText='display:flex;gap:9px;flex-wrap:wrap;';
    const submit=makeButton('Submit UTR for Verification','primary');submit.type='submit';
    const close=makeButton('Close','secondary');close.addEventListener('click',()=>overlay.remove());
    form.addEventListener('submit',async event=>{
      event.preventDefault();const utr=input.value.trim();
      if(!/^\d{12}$/.test(utr)){status.textContent='UTR must contain exactly 12 digits.';input.focus();return;}
      submit.disabled=true;submit.textContent='Submitting…';status.textContent='';
      const c=client();if(!c){status.textContent='Authentication service unavailable.';submit.disabled=false;submit.textContent='Submit UTR for Verification';return;}
      const {data,error}=await c.rpc('submit_hotel_booking_utr',{p_booking_id:booking.id,p_utr_number:utr});
      if(error){status.textContent=error.message||'Unable to submit UTR.';submit.disabled=false;submit.textContent='Submit UTR for Verification';return;}
      status.style.color='#166534';status.textContent='UTR submitted — Pending admin verification. Hotel contact remains locked until verification.';
      input.disabled=true;submit.disabled=true;submit.textContent='UTR Submitted';
      const msg=['TOURSETU HOTEL COMMISSION UTR SUBMITTED','Booking ID: '+booking.id,'Hotel: '+booking.hotel_name,'Check-in: '+booking.check_in_date,'Check-out: '+booking.check_out_date,'Rooms: '+booking.rooms_booked,'Guests: '+(booking.guests_count||1),'Hotel Base: '+money(base),'Platform Commission (15%): '+money(commission),'Customer Total: '+money(total),'UTR: '+utr,'Status: Pending admin verification'].join('\n');
      const wa=document.createElement('a');wa.href='https://wa.me/919286166994?text='+encodeURIComponent(msg);wa.target='_blank';wa.rel='noopener noreferrer';wa.textContent='Notify Admin on WhatsApp';wa.style.cssText='display:inline-flex;margin-top:8px;padding:12px 15px;border-radius:9px;background:#167c43;color:white;font-weight:850;text-decoration:none;';
      panel.appendChild(wa);
      await window.renderCustomerRequests?.();
    });
    label.appendChild(input);actions.append(submit,close);form.append(label,status,actions);
    panel.append(title,hint,split,qrArea,form);overlay.appendChild(panel);
    overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});
    document.body.appendChild(overlay);input.focus();
  }

  // Keep the legacy button entry point but replace the old "customer marks
  // payment paid" behavior with the secure 12-digit UTR flow.
  window.confirmHotelPayment=async function(bookingId){
    const c=client();if(!c)throw new Error('Database connection unavailable.');
    const {data:{user},error:authError}=await c.auth.getUser();if(authError)throw authError;
    if(!user?.id)throw new Error('Please sign in first.');
    const {data:booking,error}=await c.from('hotel_bookings').select('*').eq('id',bookingId).eq('customer_id',user.id).single();
    if(error)throw error;
    if(!['approved','confirmed'].includes(String(booking.booking_status||'').toLowerCase())){alert('Waiting for hotel approval. Hotel contact details remain locked.');return;}
    if(booking.manual_upi_status==='pending_verification'){alert('UTR submitted — Pending admin verification.');return;}
    if(booking.manual_upi_status==='paid'){alert('The 15% commission UTR is already verified. Hotel contact is unlocked.');return;}
    showHotelUtrModal(booking);
  };

  async function enhanceHotelRequests(){
    const container=$('customer-pkg-list');if(!container)return;
    const selected=document.querySelector('input[name="search-type"]:checked')?.value;
    if(selected!=='hotel')return;
    const c=client();if(!c)return;
    const {data:{user},error:authError}=await c.auth.getUser();if(authError||!user?.id)return;
    const {data:rows,error}=await c.from('hotel_bookings').select('*').eq('customer_id',user.id).order('created_at',{ascending:false});
    if(error||!Array.isArray(rows))return;
    const cards=[...container.children].filter(el=>el.classList.contains('card'));
    for(let i=0;i<Math.min(rows.length,cards.length);i++){
      const b=rows[i],card=cards[i];card.dataset.hotelBookingId=b.id;
      const base=Number(b.hotel_base_amount||b.subtotal_amount||0),commission=Number(b.platform_commission_amount||round(base*.15)),total=Number(b.customer_total_amount||base+commission);
      const detail=card.querySelector('div[style*="grid-template-columns"]')||card;
      appendPriceBreakdown(detail,base,commission,total,'Hotel Base Price');
      const amount=card.querySelector('header div:last-child, h3+div');
      if(amount&&amount.textContent.trim().startsWith('₹'))amount.textContent=money(total);
      const bookingStatus=String(b.booking_status||'pending').toLowerCase();
      const manual=String(b.manual_upi_status||'not_submitted').toLowerCase();
      card.querySelectorAll('*').forEach(node=>{
        if(node.children.length===0&&/^(📞 Payment Number:|💳 Payment Instructions:)/.test(node.textContent.trim())&&manual!=='paid')node.remove();
      });
      const paymentButton=card.querySelector('[data-hotel-request-action="payment"]');
      if(paymentButton){
        paymentButton.textContent='PROCEED TO PAYMENT ('+money(commission)+')';
        if(manual==='pending_verification'||manual==='paid')paymentButton.remove();
      }
      let state=card.querySelector('[data-hotel-commission-state]');
      if(!state){state=document.createElement('div');state.dataset.hotelCommissionState='true';state.style.cssText='margin-top:12px;padding:12px;border-radius:10px;font-size:13px;font-weight:850;';card.appendChild(state);}
      if(bookingStatus==='pending'){
        state.textContent='Waiting for hotel approval';state.style.background='#fff4df';state.style.color='#9a5a1c';
      }else if(['denied','cancelled','rejected'].includes(bookingStatus)){
        state.textContent='Hotel request '+bookingStatus.toUpperCase();state.style.background='#fff0ef';state.style.color='#a3322b';
      }else if(manual==='pending_verification'){
        state.textContent='UTR Submitted — Pending admin verification';state.style.background='#fff4df';state.style.color='#9a5a1c';
      }else if(manual==='paid'){
        state.textContent='PAID — TourSetu commission verified · HOTEL CONTACT REVEALED';state.style.background='#e3f5e8';state.style.color='#17653a';
        const reminder=document.createElement('p');reminder.textContent='Jis din aapka check-in hoga, us din aap direct hotel ko bacha hua '+money(base)+' pay kar dein.';
        reminder.style.cssText='margin:10px 0 0;padding:12px;background:#f0fff4;border-radius:9px;color:#166534;font-size:13px;font-weight:750;';
        if(!card.querySelector('[data-hotel-checkin-reminder]')){reminder.dataset.hotelCheckinReminder='true';state.after(reminder);}
      }else if(manual==='rejected'){
        state.textContent='UTR rejected — please submit a new 12-digit UTR.';state.style.background='#fff0ef';state.style.color='#a3322b';
      }else{
        state.textContent='Hotel approved — pay the 15% TourSetu commission to unlock hotel contact details.';state.style.background='#eef7ff';state.style.color='#24557a';
      }
    }
  }

  const originalRender=window.renderCustomerRequests;
  if(typeof originalRender==='function'){
    window.renderCustomerRequests=async function(...args){
      const result=await originalRender.apply(this,args);
      await enhanceHotelRequests();
      return result;
    };
  }
  document.addEventListener('click',event=>{
    const target=event.target instanceof Element?event.target.closest('[data-hotel-request-action="payment"]'):null;
    if(target){const id=target.dataset.bookingId;if(id){event.preventDefault();event.stopImmediatePropagation();void window.confirmHotelPayment(id);}}
  },true);
})();