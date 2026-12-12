(() => {
  'use strict';
  const cfg=window.__TOURSETU_SUPABASE_CONFIG__||{};
  const db=window.supabase?.createClient?.(cfg.url,cfg.publishableKey);
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
  const pretty=v=>v==='pending'?'Pending Payout':String(v||'').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
  let rows=[];
  function status(text,error=false){const el=$('referral-payout-status');if(el){el.textContent=text;el.classList.toggle('error',error);}}
  function render(){
    const filter=$('referral-payout-filter')?.value||'';
    const query=($('referral-payout-search')?.value||'').trim().toLowerCase();
    const body=$('referral-payouts-body');
    if(!body)return;
    const filtered=rows.filter(r=>(!filter||r.status===filter)&&(!query||[
      r.referrer_name,r.referrer_payout_phone,r.referrer_phone,r.referrer_role,r.referrer_email,r.referred_name,r.referred_email,
      r.booking_id || r.source_booking_id,r.source_type,r.payout_reference
    ].some(v=>String(v||'').toLowerCase().includes(query))));
    body.replaceChildren();
    if(!filtered.length){body.innerHTML='<tr><td colspan="7">No referral payouts match this filter.</td></tr>';return;}
    filtered.forEach(r=>{
      const tr=document.createElement('tr');
      const referrer='<strong>'+esc(r.referrer_name)+'</strong><br><small>'+esc(r.referrer_role||'Role not recorded')+'</small><br><small>Payout: '+esc(r.referrer_payout_phone||'Not provided')+'</small><br><small>'+esc(r.referrer_email||'Email not recorded')+'</small>';
      const referred='<strong>'+esc(r.referred_name)+'</strong><br><small>'+esc(r.referred_email||r.referred_user_id)+'</small><br><small>'+esc(pretty(r.source_type))+' · #'+esc(r.booking_id || r.source_booking_id)+'</small>';
      const booking='<strong>'+money(r.booking_amount ?? r.payment_amount)+'</strong>';
      const commission='<strong>'+money(r.platform_commission_amount)+'</strong><br><small>15% of booking base</small>';
      const reward='<strong>'+money(r.referrer_commission_amount ?? r.referral_reward_amount)+'</strong><br><small>10% of platform commission · 1.5% of booking base</small>';
      const state='<span class="badge '+esc(r.status)+'">'+esc(pretty(r.status))+'</span>'+(r.payout_reference?'<br><small>Ref: '+esc(r.payout_reference)+'</small>':'')+(r.payout_note?'<br><small>'+esc(r.payout_note)+'</small>':'');
      const action=r.status==='pending'?'<button class="primary" type="button" data-referral-paid="'+esc(r.id)+'">Mark Paid</button>':r.status==='paid'?'<small>Paid '+esc(r.paid_at?new Date(r.paid_at).toLocaleString('en-IN'):'')+'</small>':'—';
      tr.innerHTML='<td>'+referrer+'</td><td>'+referred+'</td><td>'+booking+'</td><td>'+commission+'</td><td>'+reward+'</td><td>'+state+'</td><td>'+action+'</td>';
      body.append(tr);
    });
  }
  async function load(){
    if(!db){status('Supabase is unavailable; referral payout view is locked.',true);return;}
    const body=$('referral-payouts-body');
    if(body)body.innerHTML='<tr><td colspan="7">Loading referral payouts…</td></tr>';
    const {data,error}=await db.rpc('get_admin_referral_payouts');
    if(error){rows=[];render();status('Referral payouts could not be loaded: '+error.message,true);return;}
    rows=Array.isArray(data)?data:[];
    const pending=rows.filter(r=>r.status==='pending');
    const paid=rows.filter(r=>r.status==='paid');
    $('referral-payout-pending-count').textContent=String(pending.length);
    $('referral-payout-pending-total').textContent=money(pending.reduce((s,r)=>s+Number(r.referrer_commission_amount ?? r.referral_reward_amount ?? 0),0));
    $('referral-payout-paid-count').textContent=String(paid.length);
    render();
    status('Loaded '+rows.length+' referral commission record(s).');
  }
  document.addEventListener('click',async e=>{
    const button=e.target instanceof Element?e.target.closest('[data-referral-paid]'):null;
    if(!button||button.disabled)return;
    const row=rows.find(r=>r.id===button.dataset.referralPaid);
    if(!row||row.status!=='pending')return;
    const reference=window.prompt('Optional payment reference / UTR (leave blank if not available):','');
    if(reference===null)return;
    const note=window.prompt('Optional payout note:','');
    if(note===null)return;
    if(!window.confirm('Mark '+money((row.referrer_commission_amount ?? row.referral_reward_amount))+' as PAID to '+(row.referrer_name||'this referrer')+'?'))return;
    button.disabled=true;
    const {error}=await db.rpc('mark_referral_payout_paid',{
      p_reward_id:row.id,
      p_payment_reference:reference,
      p_note:note
    });
    if(error){status('Could not mark referral payout paid: '+error.message,true);button.disabled=false;return;}
    status('Referral payout marked paid.');
    await load();
  });
  $('referral-payout-filter')?.addEventListener('change',render);
  $('referral-payout-search')?.addEventListener('input',render);
  $('referral-payout-refresh')?.addEventListener('click',()=>void load());
  window.loadAdminReferralPayouts=load;
})();