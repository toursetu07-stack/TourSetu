/* Phase 5 dashboard security migration: active Agency Dashboard shell uses safe DOM APIs. */
/* =========================================
   1. CONFIGURATION & GLOBAL STATE
   ========================================= */
const SUPABASE_URL = window.__TOURSETU_SUPABASE_CONFIG__?.url || '';
const SUPABASE_PUBLISHABLE_KEY = window.__TOURSETU_SUPABASE_CONFIG__?.publishableKey || '';

let _supabase = null;
let isLoginMode = true;

const tourDestinations = window.TOURSETU_UK_TEMPLES || ["Char Dham Yatra (Uttarakhand)"];

const vehicleTypes = [
    { id: 'car4', name: '4 Seater Car', icon: '🚗' },
    { id: 'car6', name: '6 Seater SUV', icon: '🚙' },
    { id: 'car7', name: '7 Seater SUV', icon: '🚐' },
    { id: 'tempo', name: 'Tempo Traveler (26 Seater)', icon: '🚌' },
    { id: 'bus', name: 'Luxury Bus (55 Seaters)', icon: '🚍' }
];

// Only Uttarakhand is supported across TourSetu dashboards.
const locationData = { "Uttarakhand": [] };


let customerOperatorSearchRequestId = 0;

const CITY_NEARBY_GROUPS = {
    Uttarakhand: {
        kichha: ['rudrapur', 'pantnagar', 'gadarpur', 'nagla', 'lalpur', 'sitarganj', 'khatima', 'bazpur', 'kashipur', 'haldwani'],
        rudrapur: ['kichha', 'pantnagar', 'gadarpur', 'nagla', 'lalpur', 'kashipur', 'haldwani', 'sitarganj', 'khatima', 'bazpur'],
        pantnagar: ['rudrapur', 'kichha', 'haldwani', 'gadarpur', 'lalpur', 'nagla', 'kashipur'],
        gadarpur: ['rudrapur', 'kichha', 'nagla', 'lalpur', 'bazpur', 'kashipur', 'khatima', 'sitarganj'],
        haldwani: ['lalkuan', 'pantnagar', 'rudrapur', 'kichha', 'nainital', 'bhimtal', 'ramnagar'],
        lalkuan: ['haldwani', 'pantnagar', 'rudrapur', 'kichha', 'nainital', 'ramnagar'],
        kashipur: ['bazpur', 'gadarpur', 'rudrapur', 'kichha', 'jaspur', 'khatima'],
        khatima: ['sitarganj', 'kichha', 'rudrapur', 'bazpur', 'gadarpur'],
        sitarganj: ['khatima', 'kichha', 'rudrapur', 'gadarpur', 'bazpur'],
        bazpur: ['gadarpur', 'kashipur', 'rudrapur', 'kichha', 'khatima'],
        nainital: ['haldwani', 'bhowali', 'bhimtal', 'ramnagar'],
        ramnagar: ['haldwani', 'nainital', 'kashipur', 'bazpur']
    }
};

function normalizeMatchCity(value) {
    return String(value ?? '')
        .normalize('NFKC')
        .trim()
        .toLowerCase()
        .replace(/[’']/g, '')
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\blal\s+kuan\b/g, 'lalkuan')
        .replace(/\brudrapryag\b/g, 'rudraprayag');
}

function getCityState(city) {
    const normalized = normalizeMatchCity(city);
    if (!normalized) return '';

    for (const [state, cities] of Object.entries(locationData)) {
        if (cities.some(item => normalizeMatchCity(item) === normalized)) return state;
    }

    if (typeof UTTARAKHAND_PICKUP_CITIES !== 'undefined' &&
        UTTARAKHAND_PICKUP_CITIES.some(item => normalizeMatchCity(item) === normalized)) {
        return 'Uttarakhand';
    }

    return '';
}

function renderNearbyFallbackNotice(container, selectedCity) {
    if (!container || !selectedCity) return;
    const notice = document.createElement('div');
    notice.className = 'toursetu-nearby-fallback-notice';
    notice.setAttribute('role', 'status');
    notice.style.cssText = 'grid-column:1/-1;padding:13px 16px;margin:0 0 14px;background:#eef6ff;border:1px solid #cfe2ff;border-radius:12px;color:#24476b;font-size:13px;line-height:1.5;';
    notice.textContent = 'No exact listings in ' + String(selectedCity) + ' yet — showing available options from nearby cities.';
    container.prepend(notice);
}

function getCityProximityScore(state, selectedCity, operatorCity) {
    const selected = normalizeMatchCity(selectedCity);
    const operator = normalizeMatchCity(operatorCity);

    if (!selected || !operator) return Number.POSITIVE_INFINITY;
    if (selected === operator) return 0;

    const groups = CITY_NEARBY_GROUPS[state] || {};
    const selectedGroup = groups[selected] || [];
    const directIndex = selectedGroup.indexOf(operator);
    if (directIndex >= 0) return directIndex + 1;

    const operatorGroup = groups[operator] || [];
    const reverseIndex = operatorGroup.indexOf(selected);
    if (reverseIndex >= 0) return reverseIndex + 1.5;

    const stateCities = Array.isArray(locationData[state]) ? locationData[state] : [];
    const stateIndex = stateCities.findIndex(city => normalizeMatchCity(city) === operator);
    return stateIndex >= 0 ? 100 + stateIndex : 1000;
}

// Match destinations across legacy and newer listing shapes without relying on
// exact spelling, capitalization, punctuation, or whether values are arrays.
function flattenTourSetuSearchValues(value) {
    if (Array.isArray(value)) return value.flatMap(flattenTourSetuSearchValues);
    if (value && typeof value === 'object') {
        return Object.values(value).flatMap(flattenTourSetuSearchValues);
    }
    return value == null ? [] : [String(value)];
}

function tourSetuDestinationMatches(listing, selectedDestination, fields) {
    const target = normalizeMatchCity(selectedDestination);
    if (!target) return true;
    const values = fields.flatMap(field => flattenTourSetuSearchValues(listing?.[field]));
    return values.some(value => {
        const candidate = normalizeMatchCity(value);
        if (!candidate) return false;
        return candidate === target ||
            (target.length >= 4 && candidate.includes(target)) ||
            (candidate.length >= 4 && target.includes(candidate));
    });
}



// Keep city and destination option ordering stable across initial renders and
// async DOM updates. Empty-value placeholders always remain first.
function sortTourSetuLocationSelect(select) {
    if (!(select instanceof HTMLSelectElement)) return;
    const selectedValue = select.value;
    const options = [...select.options];
    const isPlaceholder = option => {
        const value = String(option.value || '').trim();
        const label = String(option.textContent || '').trim();
        return !value || /^(select|all)\s+(city|cities|destination|destinations)\b/i.test(label);
    };
    const placeholders = options.filter(isPlaceholder);
    const values = options.filter(option => !isPlaceholder(option));
    values.sort((a, b) => String(a.textContent || a.value).trim().localeCompare(
        String(b.textContent || b.value).trim(), undefined, { sensitivity: 'base' }
    ));
    const sorted = [...placeholders, ...values];
    if (sorted.some((option, index) => options[index] !== option)) {
        sorted.forEach(option => select.appendChild(option));
    }
    if (selectedValue && [...select.options].some(option => option.value === selectedValue)) {
        select.value = selectedValue;
    }
}

function isTourSetuLocationSelect(select) {
    if (!select) return false;
    if (['search-start', 'search-dest', 'p-city', 'cust-city', 'h-city'].includes(select.id)) return true;
    const label = select.id ? document.querySelector('label[for="' + CSS.escape(select.id) + '"]') : null;
    const labelText = String(label?.textContent || '').trim().toUpperCase();
    if (labelText.includes('CITY') || labelText.includes('DESTINATION')) return true;
    const parentText = String(select.parentElement?.textContent || '').trim().slice(0, 100).toUpperCase();
    return parentText.includes('SELECT CITY') || parentText.includes('TOUR DESTINATION');
}

window.sortTourSetuLocationDropdowns = function(root = document) {
    const selects = [];
    if (root instanceof HTMLSelectElement && isTourSetuLocationSelect(root)) selects.push(root);
    root.querySelectorAll?.('select').forEach(select => {
        if (isTourSetuLocationSelect(select)) selects.push(select);
    });
    selects.forEach(sortTourSetuLocationSelect);
};

function installTourSetuLocationDropdownObserver() {
    if (window.__tourSetuLocationDropdownObserverInstalled || !document.documentElement) return;
    window.__tourSetuLocationDropdownObserverInstalled = true;
    window.sortTourSetuLocationDropdowns(document);
    const observer = new MutationObserver(records => {
        const touched = new Set();
        records.forEach(record => {
            const target = record.target instanceof HTMLSelectElement
                ? record.target
                : record.target.parentElement?.closest?.('select');
            if (target && isTourSetuLocationSelect(target)) touched.add(target);
            record.addedNodes?.forEach(node => {
                if (node instanceof HTMLSelectElement && isTourSetuLocationSelect(node)) touched.add(node);
                node.querySelectorAll?.('select').forEach(select => {
                    if (isTourSetuLocationSelect(select)) touched.add(select);
                });
            });
        });
        touched.forEach(sortTourSetuLocationSelect);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installTourSetuLocationDropdownObserver, { once: true });
} else {
    installTourSetuLocationDropdownObserver();
}

// Agency package city population is defined with the package form below.
/* =========================================
   2. CORE UTILITY FUNCTIONS
   ========================================= */

function getClient() {
    if (!_supabase && window.supabase) {
        _supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    }
    return _supabase;
}

window.sendTourSetuBookingNotification = async function(bookingId, bookingType) {
    const id = String(bookingId || '').trim();
    const type = String(bookingType || '').trim().toLowerCase();
    if (!id || !['agency', 'hotel', 'driver'].includes(type)) {
        console.error('[TourSetu notifications] Booking notification skipped: invalid booking reference.', { bookingId, bookingType });
        return { success: false, reason: 'invalid_booking_reference' };
    }
    try {
        const client = getClient();
        if (!client?.functions?.invoke) {
            console.error('[TourSetu notifications] Supabase client/functions are unavailable; booking notification was not invoked.', {
                supabaseUrlConfigured: Boolean(SUPABASE_URL),
                publishableKeyConfigured: Boolean(SUPABASE_PUBLISHABLE_KEY)
            });
            return { success: false, reason: 'supabase_client_unavailable' };
        }
        console.info('[TourSetu notifications] Invoking send-booking-notification for new booking.', { bookingType: type, bookingId: id });
        const { data, error } = await client.functions.invoke('send-booking-notification', {
            body: { booking_id: id, booking_type: type }
        });
        if (error) {
            console.error('[TourSetu notifications] New-booking function invocation failed.', { bookingType: type, bookingId: id, error });
            return { success: false, error };
        }
        console.info('[TourSetu notifications] New-booking function response.', { bookingType: type, bookingId: id, data });
        return data || { success: true };
    } catch (error) {
        console.error('[TourSetu notifications] New-booking invocation threw an exception.', { bookingType: type, bookingId: id, error });
        return { success: false, error };
    }
};


// Open the correct customer request list immediately after a successful insert.
// Rendering is deliberately fire-and-forget so confirmation never waits on list/network work.
window.openCustomerRequestsAfterBooking = function (bookingType) {
    const type = ['agency', 'hotel', 'taxi'].includes(String(bookingType || '').toLowerCase())
        ? String(bookingType).toLowerCase() : 'agency';
    const radioValue = type === 'taxi' ? 'taxi' : type;
    const radio = document.querySelector('input[name="search-type"][value="' + radioValue + '"]');
    if (radio) radio.checked = true;
    window.activeCustomerSearchType = radioValue;
    window.customerRequestsViewActive = true;
    const detailModal = document.getElementById('detail-modal');
    if (detailModal) detailModal.style.display = 'none';
    document.getElementById('hotel-booking-modal')?.remove();
    document.getElementById('taxi-booking-modal')?.remove();
    const list = document.getElementById('customer-pkg-list');
    if (list) list.dataset.view = type === 'taxi' ? 'taxi-requests' : 'customer-requests';
    if (typeof window.renderCustomerRequests === 'function') {
        void window.renderCustomerRequests().catch(error => console.error('New booking request list refresh failed:', error));
    }
    requestAnimationFrame(() => {
        (list || document.getElementById('result-title'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
};

window.sendTourSetuBookingDecisionNotification = async function(bookingId, bookingType) {
    const id = String(bookingId || '').trim();
    const type = String(bookingType || '').trim().toLowerCase();
    if (!id || !['agency', 'hotel', 'driver'].includes(type)) {
        console.error('[TourSetu notifications] Decision notification skipped: invalid booking reference.', { bookingId, bookingType });
        return { success: false, reason: 'invalid_booking_reference' };
    }
    try {
        const client = getClient();
        if (!client?.functions?.invoke) {
            console.error('[TourSetu notifications] Supabase client/functions are unavailable for booking decision.', { bookingType: type, bookingId: id });
            return { success: false, reason: 'supabase_client_unavailable' };
        }
        console.info('[TourSetu notifications] Invoking send-booking-notification for vendor decision.', { bookingType: type, bookingId: id });
        const { data, error } = await client.functions.invoke('send-booking-notification', {
            body: { action: 'decision', booking_id: id, booking_type: type }
        });
        if (error) {
            console.error('[TourSetu notifications] Decision function invocation failed.', { bookingType: type, bookingId: id, error });
            return { success: false, error };
        }
        console.info('[TourSetu notifications] Decision function response.', { bookingType: type, bookingId: id, data });
        return data || { success: true };
    } catch (error) {
        console.error('[TourSetu notifications] Decision invocation threw an exception.', { bookingType: type, bookingId: id, error });
        return { success: false, error };
    }
};


/* =========================================================================
   🔗 REFERRAL PROGRAM + DASHBOARD UTILITY MENU
   ========================================================================= */
const REFERRAL_STORAGE_KEY = 'toursetu_referral_code';

const CUSTOMER_TERMS_VERSION = '2026-12-04-v3';

const AGENCY_TERMS_VERSION = '2026-12-04-v6';

const CUSTOMER_PRIVACY_VERSION = '2026-10-02-v1';

function agencyPartnerTermsHtml() {
    return '<h2>📄 TourSetu Partner Terms & Conditions</h2>' +
        '<h3>Asset Ownership & Legal Compliance</h3>' +
        '<p>Operator guarantees that all commercial vehicles (Cars, Tempo Travellers, Buses) listed on TourSetu are owned or legitimately leased by the firm, possessing valid Yellow Plate commercial RCs, UTDB Registrations, AITP/State Permits, and active insurance.</p>' +
        '<h3>1. Direct Execution Responsibility</h3>' +
        '<p>Operator agrees to execute all booked tours using their in-house/dedicated fleet and verified drivers. Sub-contracting or passing bookings to unverified third-party brokers is strictly prohibited and will result in immediate account termination.</p>' +
        '<h3>2. Pricing & Route Accuracy</h3>' +
        '<p>Operators are responsible for setting accurate base package costs and per-kilometer rates. Misleading pricing, hidden charges, or demanding extra cash from tourists on-route will lead to blacklisting.</p>' +
        '<h3>3. Vehicle Breakdown & Emergency Backup</h3>' +
        '<p>In the event of a mechanical breakdown, accident, or delay during a tour, the operator is legally obligated to provide a replacement commercial vehicle of equal or higher capacity within a reasonable timeframe.</p>' +
        '<h3>4. Payout Settlement & Commission</h3>' +
        '<p>The operator receives 100% of the approved vendor base price directly from the customer at trip start. The customer pays TourSetu’s 15% platform commission separately online via UPI to confirm the booking.</p>' +
        '<h3>5. Platform Commission & Transaction Fees</h3>' +
        '<p>The customer pays <strong>15% TourSetu platform commission</strong> on top of the approved vendor base price. The vendor receives 100% of the approved base price directly from the customer at trip start. The 15% commission is paid separately online via UPI to confirm the booking. If the booking came through a referral, the referral reward is paid from TourSetu\'s platform commission.</p>' +
        '<h3>6. Customer Respect, Conduct & Service-Failure Penalty</h3>' +
        '<p>The Operator is responsible for the conduct of its drivers, guides, coordinators, staff, and any other personnel assigned to a TourSetu booking. Fighting, abusive language, threats, harassment, intimidation, deliberate disrespect, or other serious misconduct toward a customer is strictly prohibited.</p>' +
        '<p>If a customer complaint regarding such misconduct is reported and, after TourSetu review of the available evidence and circumstances, the complaint is found to be substantiated, the Operator will receive <strong>only 20% of the applicable booking amount as the Operator settlement/commission for that affected booking, and 80% of the booking amount will be refunded to the customer</strong>. This remedy is in addition to any further account action that may be appropriate under TourSetu policies.</p>' +
        '<p>Operators must cooperate with TourSetu investigations and provide relevant trip records, driver/guide details, messages, or other evidence when requested.</p>';
}

async function ensureAgencyTermsAccepted(user) {
    const app = document.getElementById('app');
    const client = getClient();
    if (!app || !client || !user?.id) return false;
    const { data, error } = await client.from('agency_terms_acceptances').select('user_id, terms_version, accepted_at').eq('user_id', user.id).eq('terms_version', AGENCY_TERMS_VERSION).maybeSingle();
    if (error) {
        console.error('Agency terms acceptance check failed:', error);
        app.innerHTML = '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f7f6;padding:20px;box-sizing:border-box;font-family:Inter,sans-serif;"><div style="background:#fff;max-width:560px;width:100%;padding:30px;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center;"><h2 style="margin-top:0;color:#2d3436;">Unable to load Partner Terms & Conditions</h2><p style="color:#636e72;line-height:1.6;">Please try again. Your Agency Dashboard will remain locked until the current Partner Terms & Conditions are successfully recorded.</p><button data-ts-csp-click="location.reload()" style="background:#ff9f43;color:#fff;border:0;padding:12px 24px;border-radius:8px;font-weight:800;cursor:pointer;">TRY AGAIN</button><button data-ts-csp-click="handleLogout()" style="margin-left:8px;background:#2d3436;color:#fff;border:0;padding:12px 24px;border-radius:8px;font-weight:800;cursor:pointer;">LOGOUT</button></div></div>';
        return false;
    }
    if (data) return true;
    const existingMenu = document.getElementById('toursetu-utility-menu-root');
    if (existingMenu) existingMenu.remove();
    app.style.maxWidth = '100%';
    app.innerHTML = '<div style="min-height:100vh;background:#f4f7f6;padding:28px 18px;box-sizing:border-box;font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;"><div style="background:#fff;max-width:780px;width:100%;border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.15);padding:30px;box-sizing:border-box;"><div style="text-align:center;margin-bottom:20px;"><div style="font-size:38px;">📄</div><h2 style="margin:5px 0;color:#2d3436;">TourSetu Partner Terms & Conditions</h2><p style="margin:0;color:#777;font-size:13px;">Please read and accept these Partner Terms & Conditions before entering your Agency Dashboard.</p></div><div style="max-height:55vh;overflow-y:auto;padding:20px;background:#fafafa;border:1px solid #e5e7eb;border-radius:12px;color:#444;line-height:1.65;font-size:14px;">' + agencyPartnerTermsHtml() + '</div><label style="display:flex;gap:12px;align-items:flex-start;margin-top:20px;padding:15px;background:#fff8e1;border:1px solid #ffd166;border-radius:10px;cursor:pointer;"><input type="checkbox" id="agency-partner-terms-checkbox" style="width:20px;height:20px;margin-top:3px;flex:0 0 auto;cursor:pointer;"><span style="font-weight:800;color:#2d3436;line-height:1.5;">I confirm that I am an Asset-Owned Integrated Tour Operator and agree to TourSetu\'s Partner Terms & Conditions.</span></label><button id="agency-partner-terms-approved-btn" disabled style="width:100%;margin-top:14px;background:#27ae60;color:#fff;border:0;padding:14px;border-radius:10px;font-weight:900;font-size:15px;cursor:not-allowed;opacity:.5;">APPROVED</button><p style="margin:12px 0 0;text-align:center;color:#888;font-size:12px;">The Agency Dashboard will remain locked until you tick the checkbox and click APPROVED.</p></div></div>';
    const termsCheckbox = document.getElementById('agency-partner-terms-checkbox');
    const termsButton = document.getElementById('agency-partner-terms-approved-btn');
    termsCheckbox?.addEventListener('change', window.toggleAgencyTermsApprovalButton);
    termsButton?.addEventListener('click', window.acceptAgencyPartnerTerms);
    return false;
}

window.toggleAgencyTermsApprovalButton = function() {
    const checkbox = document.getElementById('agency-partner-terms-checkbox');
    const button = document.getElementById('agency-partner-terms-approved-btn');
    if (!checkbox || !button) return;
    button.disabled = !checkbox.checked;
    button.style.opacity = checkbox.checked ? '1' : '.5';
    button.style.cursor = checkbox.checked ? 'pointer' : 'not-allowed';
};

window.acceptAgencyPartnerTerms = async function() {
    try {
    const checkbox = document.getElementById('agency-partner-terms-checkbox');
    const button = document.getElementById('agency-partner-terms-approved-btn');
    if (!checkbox?.checked) { alert('Please tick the confirmation checkbox before clicking APPROVED.'); return; }
    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user?.id) { alert('Your login session has expired. Please login again.'); return; }
    if (button) { button.disabled = true; button.innerText = 'SAVING...'; button.style.opacity = '.7'; button.style.cursor = 'wait'; }
    const acceptancePayload = {
        user_id: user.id,
        terms_version: AGENCY_TERMS_VERSION,
        accepted_at: new Date().toISOString()
    };

    // Handle both first-time acceptance and acceptance of a new terms version.
    // Updating first avoids the user_id primary-key/upsert conflict when an
    // older terms version is already stored for this agency.
    const { data: existingAcceptance, error: existingAcceptanceError } = await client
        .from('agency_terms_acceptances')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();

    let acceptanceError = existingAcceptanceError || null;

    if (!acceptanceError && existingAcceptance) {
        const { error } = await client
            .from('agency_terms_acceptances')
            .update(acceptancePayload)
            .eq('user_id', user.id);
        acceptanceError = error || null;
    } else if (!acceptanceError) {
        const { error } = await client
            .from('agency_terms_acceptances')
            .insert(acceptancePayload);
        acceptanceError = error || null;
    }

    const error = acceptanceError;
    if (error) {
        console.error('Agency terms acceptance save failed:', error);
        if (button) { button.disabled = false; button.innerText = 'APPROVED'; button.style.opacity = '1'; button.style.cursor = 'pointer'; }
        alert('Partner Terms acceptance save nahi ho saka: ' + error.message);
        return;
    }
    if (button) button.innerText = 'APPROVED ✓';
    const verification = await getAgencyVerification(user.id).catch(() => null);
    window.currentAgencyVerificationStatus = verification?.status || 'pending';
    await renderAgencyDashboard(user);
    } catch (error) {
        console.error("Agency Partner Terms acceptance", error);
        const retryButton = document.getElementById("agency-partner-terms-approved-btn");
        if (retryButton) { retryButton.disabled = false; retryButton.textContent = "APPROVED"; retryButton.style.opacity = '1'; retryButton.style.cursor = 'pointer'; }
        alert("Agency Partner Terms acceptance failed: " + (error?.message || String(error || 'Unknown error')));
    }
};

const originalAcceptAgencyPartnerTerms = window.acceptAgencyPartnerTerms;
window.acceptAgencyPartnerTerms = async function (...args) {
    try { return await originalAcceptAgencyPartnerTerms.apply(this, args); }
    catch (error) {
        console.error('Agency terms acceptance failed:', error);
        const button = document.getElementById('agency-partner-terms-approved-btn');
        if (button) { button.disabled = false; button.textContent = 'APPROVED'; button.style.cursor = 'pointer'; }
        alert('Partner Terms save nahi ho saka. ' + (error?.message || 'Please check your connection and try again.'));
    }
};

function customerPrivacyPolicyHtml() {
    return `
        <h2>🔒 TourSetu Privacy Policy</h2>
<h3>Information We Collect</h3>
<p>We collect your name, phone number, email address, trip/stay dates, pickup/check-in details, guest/passenger count, and payment/UTR verification details needed to process and coordinate bookings.</p>
<h3>1. Location Data Usage</h3>
<p>Location data or selected pickup/destination locations are used to calculate distance-based estimates and coordinate pickup or arrival with your booked provider.</p>
<h3>2. Data Sharing with Providers</h3>
<p>Booking details and contact information are shared with the relevant Tour Operator, Registered Hotel, or Independent Taxi provider to fulfill your booking, with contact visibility unlocked once the 15% platform commission is verified as applicable.</p>
<h3>3. Payment &amp; UTR Verification</h3>
<p>15% platform commission payments are submitted through UPI and verified using transaction reference/UTR details alongside booking records. TourSetu does not store raw UPI PINs or card security credentials.</p>
<h3>4. Data Protection &amp; No-Sale Guarantee</h3>
<p>We use reasonable technical safeguards to protect user data and do not sell, rent, or trade personal data to third-party marketing brokers.</p>
<h3>5. Retention, Deletion &amp; Support</h3>
<p>Booking and transaction records are retained as needed for service fulfillment, accounting, dispute review, and legal compliance. For privacy questions, account deactivation, or data deletion requests, contact <a href="mailto:toursetu07@gmail.com">toursetu07@gmail.com</a>.</p>
    `;
}

async function ensureCustomerPrivacyAccepted(user) {
    const app = document.getElementById('app');
    const client = getClient();
    if (!app || !client || !user?.id) return false;

    const { data, error } = await client
        .from('customer_privacy_acceptances')
        .select('user_id, policy_version, accepted_at')
        .eq('user_id', user.id)
        .eq('policy_version', CUSTOMER_PRIVACY_VERSION)
        .maybeSingle();

    if (error) {
        console.error('Customer privacy policy acceptance check failed:', error);
        app.innerHTML = `
            <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f7f6;padding:20px;box-sizing:border-box;font-family:Inter,sans-serif;">
                <div style="background:#fff;max-width:560px;width:100%;padding:30px;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center;">
                    <h2 style="margin-top:0;color:#2d3436;">Unable to load Privacy Policy</h2>
                    <p style="color:#636e72;line-height:1.6;">Please try again. Your Customer Dashboard will remain locked until the current Privacy Policy acceptance is successfully recorded.</p>
                    <button data-ts-csp-click="location.reload()" style="background:#ff9f43;color:#fff;border:0;padding:12px 24px;border-radius:8px;font-weight:800;cursor:pointer;">TRY AGAIN</button>
                    <button data-ts-csp-click="handleLogout()" style="margin-left:8px;background:#2d3436;color:#fff;border:0;padding:12px 24px;border-radius:8px;font-weight:800;cursor:pointer;">LOGOUT</button>
                </div>
            </div>`;
        return false;
    }

    if (data) return true;

    const existingMenu = document.getElementById('toursetu-utility-menu-root');
    if (existingMenu) existingMenu.remove();

    app.style.maxWidth = '100%';
    app.innerHTML = `
        <div style="min-height:100vh;background:#f4f7f6;padding:28px 18px;box-sizing:border-box;font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;">
            <div style="background:#fff;max-width:780px;width:100%;border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.15);padding:30px;box-sizing:border-box;">
                <div style="text-align:center;margin-bottom:20px;">
                    <div style="font-size:38px;">🔒</div>
                    <h2 style="margin:5px 0;color:#2d3436;">TourSetu Privacy Policy</h2>
                    <p style="margin:0;color:#777;font-size:13px;">Please read and accept this Privacy Policy before entering your Customer Dashboard.</p>
                </div>
                <div style="max-height:55vh;overflow-y:auto;padding:20px;background:#fafafa;border:1px solid #e5e7eb;border-radius:12px;color:#444;line-height:1.65;font-size:14px;">
                    ${customerPrivacyPolicyHtml()}
                </div>
                <label style="display:flex;gap:12px;align-items:flex-start;margin-top:20px;padding:15px;background:#fff8e1;border:1px solid #ffd166;border-radius:10px;cursor:pointer;">
                    <input type="checkbox" id="customer-privacy-policy-checkbox" data-ts-csp-change="toggleCustomerPrivacyApprovalButton()" style="width:20px;height:20px;margin-top:3px;flex:0 0 auto;cursor:pointer;">
                    <span style="font-weight:800;color:#2d3436;line-height:1.5;">I agree to TourSetu's Privacy Policy regarding data collection, live location tracking, and trip processing.</span>
                </label>
                <button id="customer-privacy-policy-approved-btn" data-ts-csp-click="acceptCustomerPrivacyPolicy()" disabled style="width:100%;margin-top:14px;background:#27ae60;color:#fff;border:0;padding:14px;border-radius:10px;font-weight:900;font-size:15px;cursor:not-allowed;opacity:.5;">
                    ACCEPT & CONTINUE
                </button>
                <p style="margin:12px 0 0;text-align:center;color:#888;font-size:12px;">The Customer Dashboard will remain locked until you tick the checkbox and click ACCEPT & CONTINUE.</p>
            </div>
        </div>
    `;
    return false;
}

window.confirmCustomerLogout = function() {
    const existing = document.getElementById('customer-logout-confirmation');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'customer-logout-confirmation';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'customer-logout-title');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:rgba(15,23,42,.68);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;';

    const card = document.createElement('div');
    card.style.cssText = 'width:min(430px,100%);background:#fff;border-radius:22px;padding:30px;box-sizing:border-box;box-shadow:0 25px 80px rgba(0,0,0,.30);text-align:center;font-family:Inter,sans-serif;';

    const icon = document.createElement('div');
    icon.textContent = '🚪';
    icon.style.cssText = 'width:64px;height:64px;border-radius:18px;background:#fff7ed;margin:0 auto 15px;display:flex;align-items:center;justify-content:center;font-size:31px;';

    const title = document.createElement('h2');
    title.id = 'customer-logout-title';
    title.textContent = 'Logout from Customer Dashboard?';
    title.style.cssText = 'margin:0 0 8px;color:#1e293b;font-size:23px;';

    const message = document.createElement('p');
    message.textContent = 'Are you sure you want to logout from your Customer account?';
    message.style.cssText = 'margin:0 0 24px;color:#64748b;font-size:14px;line-height:1.55;';

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:12px;';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'CANCEL';
    cancel.style.cssText = 'flex:1;padding:13px;border:1px solid #cbd5e1;border-radius:11px;background:#f8fafc;color:#334155;font-weight:900;cursor:pointer;';

    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent = 'LOGOUT';
    confirm.style.cssText = 'flex:1;padding:13px;border:0;border-radius:11px;background:#e74c3c;color:#fff;font-weight:900;cursor:pointer;box-shadow:0 8px 18px rgba(231,76,60,.22);';

    cancel.addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', event => {
        if (event.target === overlay) overlay.remove();
    });

    confirm.addEventListener('click', async () => {
        confirm.disabled = true;
        cancel.disabled = true;
        confirm.textContent = 'LOGGING OUT...';
        confirm.style.opacity = '.7';
        cancel.style.opacity = '.7';
        try {
            await handleLogout();
        } catch (error) {
            console.error('Customer logout failed:', error);
            confirm.disabled = false;
            cancel.disabled = false;
            confirm.textContent = 'LOGOUT';
            confirm.style.opacity = '1';
            cancel.style.opacity = '1';
            alert('Logout failed. Please try again.');
        }
    });

    actions.append(cancel, confirm);
    card.append(icon, title, message, actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    confirm.focus();
};

window.toggleCustomerPrivacyApprovalButton = function() {
    const checkbox = document.getElementById('customer-privacy-policy-checkbox');
    const button = document.getElementById('customer-privacy-policy-approved-btn');
    if (!checkbox || !button) return;
    button.disabled = !checkbox.checked;
    button.style.opacity = checkbox.checked ? '1' : '.5';
    button.style.cursor = checkbox.checked ? 'pointer' : 'not-allowed';
};

window.acceptCustomerPrivacyPolicy = async function() {
    const checkbox = document.getElementById('customer-privacy-policy-checkbox');
    const button = document.getElementById('customer-privacy-policy-approved-btn');
    if (!checkbox?.checked) {
        alert("Please tick the privacy policy checkbox before continuing.");
        return;
    }

    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user?.id) {
        alert('Your login session has expired. Please login again.');
        return;
    }

    if (button) {
        button.disabled = true;
        button.innerText = 'SAVING...';
        button.style.opacity = '.7';
        button.style.cursor = 'wait';
    }

    const { error } = await client
        .from('customer_privacy_acceptances')
        .insert({ user_id: user.id, policy_version: CUSTOMER_PRIVACY_VERSION });

    if (error) {
        console.error('Customer privacy policy acceptance save failed:', error);
        if (button) {
            button.disabled = false;
            button.innerText = 'ACCEPT & CONTINUE';
            button.style.opacity = '1';
            button.style.cursor = 'pointer';
        }
        alert('Privacy Policy acceptance save nahi ho saka: ' + error.message);
        return;
    }

    if (button) button.innerText = 'ACCEPTED ✓';
    await renderCustomerHomepage(user, { skipTermsCheck: true, skipPrivacyCheck: true });
};

function customerMarketplaceTermsHtml() {
    return `
        <h2>📄 Marketplace Terms &amp; Conditions</h2>
<h3>Marketplace Intermediary Role</h3>
<p>TourSetu is a technology marketplace connecting travelers with participating Uttarakhand tour operators, Registered Hotels, and Independent Taxi providers. TourSetu acts as an intermediary and does not itself own or operate the listed tours, hotel properties, rooms, or taxi vehicles. Each provider remains responsible for its own service, permits, staff, vehicle/property standards, and on-ground execution.</p>
<h3>1. Booking &amp; Fare Accuracy</h3>
<p>Tour package prices, hotel room rates, and taxi fares are calculated based on applicable base rates, selected dates/guests/rooms, and pickup distances within Uttarakhand. Final estimated fares and applicable charges are shown at booking confirmation.</p>
<h3>2. Cancellation, Refund &amp; Platform Commission</h3>
<p>Cancellation eligibility and any refund of the vendor's base fare or room amount follow the applicable provider policy and the terms shown at booking. The 15% TourSetu Platform Commission is a separate facilitation charge, submitted via UPI with a 12-digit UTR and subject to verification; once a booking is confirmed, the platform commission is non-refundable except where applicable law or a substantiated misconduct remedy requires otherwise.</p>
<h3>3. Safety &amp; On-Ground Execution</h3>
<p>Tour operators are responsible for tour planning, itinerary delivery, guides, and assigned staff; Registered Hotels are responsible for property safety, room readiness, hygiene, and their staff; and Independent Taxi providers are responsible for vehicle roadworthiness, valid permits and insurance, driver conduct, and safe pickup/drop execution. TourSetu facilitates discovery and booking as an intermediary and does not replace each provider's on-ground responsibilities. Travelers must follow reasonable property, vehicle, and local safety instructions.</p>
<h3>4. Misconduct Reports, Review &amp; Customer Protection</h3>
<p>Customers may report serious misconduct by a tour operator, hotel, independent taxi provider, driver, guide, coordinator, staff member, or other assigned representative, including threats, harassment, abuse, intimidation, fighting, or deliberate disrespect. TourSetu will review the complaint and available evidence—such as booking records, messages, photographs, videos, or call details—and may seek a response from the provider.</p>
<p>Where an incident is substantiated after review, the affected booking amount will be settled on an 80% customer refund / 20% provider settlement basis. This remedy depends on review findings, evidence, and applicable law; it does not replace standard cancellation rules or apply automatically to unsubstantiated claims. TourSetu may also take account or listing action against a provider found at fault.</p>
<p>Customers should report serious incidents as soon as reasonably possible and cooperate with TourSetu's review by sharing relevant evidence.</p>
<h3>5. Natural Calamities &amp; Force Majeure</h3>
<p>In cases of landslides, extreme weather, road blockages, or government-mandated Yatra halts (especially on Char Dham routes), TourSetu and the relevant provider reserve the right to modify itineraries, adjust schedules, or reschedule trips.</p>
    `;
}

async function ensureCustomerTermsAccepted(user) {
    const app = document.getElementById('app');
    const client = getClient();
    if (!app || !client || !user?.id) return false;

    // Customer marketplace terms are accepted once per account.
    // Do not re-prompt an existing customer simply because the current
    // display version changed; the stored acceptance remains the account's
    // acknowledgement unless the product explicitly introduces a new
    // mandatory re-consent flow.
    const { data, error } = await client
        .from('customer_terms_acceptances')
        .select('user_id, terms_version, accepted_at')
        .eq('user_id', user.id)
        .maybeSingle();

    if (error) {
        console.error('Customer terms acceptance check failed:', error);
        app.innerHTML = `
            <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f7f6;padding:20px;box-sizing:border-box;font-family:Inter,sans-serif;">
                <div style="background:#fff;max-width:520px;width:100%;padding:30px;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center;">
                    <h2 style="margin-top:0;color:#2d3436;">Unable to load Terms & Conditions</h2>
                    <p style="color:#636e72;line-height:1.6;">Please try again. Your Customer Dashboard will remain locked until the current Terms & Conditions are successfully recorded.</p>
                    <button data-ts-csp-click="location.reload()" style="background:#ff9f43;color:#fff;border:0;padding:12px 24px;border-radius:8px;font-weight:800;cursor:pointer;">TRY AGAIN</button>
                    <button data-ts-csp-click="handleLogout()" style="margin-left:8px;background:#2d3436;color:#fff;border:0;padding:12px 24px;border-radius:8px;font-weight:800;cursor:pointer;">LOGOUT</button>
                </div>
            </div>
        `;
        return false;
    }

    if (data) return true;

    const existingMenu = document.getElementById('toursetu-utility-menu-root');
    if (existingMenu) existingMenu.remove();

    app.style.maxWidth = '100%';
    app.innerHTML = `
        <div style="min-height:100vh;background:#f4f7f6;padding:28px 18px;box-sizing:border-box;font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;">
            <div style="background:#fff;max-width:760px;width:100%;border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.15);padding:30px;box-sizing:border-box;">
                <div style="text-align:center;margin-bottom:20px;">
                    <div style="font-size:38px;">📄</div>
                    <h2 style="margin:5px 0;color:#2d3436;">TourSetu Marketplace Terms & Conditions</h2>
                    <p style="margin:0;color:#777;font-size:13px;">Please read and accept these Terms & Conditions before entering your Customer Dashboard.</p>
                </div>
                <div style="max-height:55vh;overflow-y:auto;padding:20px;background:#fafafa;border:1px solid #e5e7eb;border-radius:12px;color:#444;line-height:1.65;font-size:14px;">
                    ${customerMarketplaceTermsHtml()}
                </div>
                <label style="display:flex;gap:12px;align-items:flex-start;margin-top:20px;padding:15px;background:#fff8e1;border:1px solid #ffd166;border-radius:10px;cursor:pointer;">
                    <input type="checkbox" id="customer-marketplace-terms-checkbox" data-ts-csp-change="toggleCustomerTermsApprovalButton()" style="width:20px;height:20px;margin-top:3px;flex:0 0 auto;cursor:pointer;">
                    <span style="font-weight:800;color:#2d3436;line-height:1.5;">I agree all terms and conditions</span>
                </label>
                <button id="customer-marketplace-terms-approved-btn" data-ts-csp-click="acceptCustomerMarketplaceTerms()" disabled style="width:100%;margin-top:14px;background:#27ae60;color:#fff;border:0;padding:14px;border-radius:10px;font-weight:900;font-size:15px;cursor:not-allowed;opacity:.5;">
                    APPROVED
                </button>
                <p style="margin:12px 0 0;text-align:center;color:#888;font-size:12px;">The Customer Dashboard will remain locked until you tick the checkbox and click APPROVED.</p>
            </div>
        </div>
    `;
    return false;
}

window.toggleCustomerTermsApprovalButton = function() {
    const checkbox = document.getElementById('customer-marketplace-terms-checkbox');
    const button = document.getElementById('customer-marketplace-terms-approved-btn');
    if (!checkbox || !button) return;
    button.disabled = !checkbox.checked;
    button.style.opacity = checkbox.checked ? '1' : '.5';
    button.style.cursor = checkbox.checked ? 'pointer' : 'not-allowed';
};

window.acceptCustomerMarketplaceTerms = async function() {
    const checkbox = document.getElementById('customer-marketplace-terms-checkbox');
    const button = document.getElementById('customer-marketplace-terms-approved-btn');
    if (!checkbox?.checked) {
        alert('Please tick "I agree all terms and conditions" before clicking APPROVED.');
        return;
    }
    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user?.id) {
        alert('Your login session has expired. Please login again.');
        return;
    }
    if (button) {
        button.disabled = true;
        button.innerText = 'SAVING...';
        button.style.opacity = '.7';
        button.style.cursor = 'wait';
    }
    const acceptancePayload = {
        user_id: user.id,
        terms_version: CUSTOMER_TERMS_VERSION,
        accepted_at: new Date().toISOString()
    };

    // customer_terms_acceptances uses user_id as its primary key.
    // If an older terms version is already stored for this customer,
    // update that row instead of inserting a second row and triggering
    // customer_terms_acceptances_pkey duplicate-key errors.
    const { data: existingAcceptance, error: existingAcceptanceError } = await client
        .from('customer_terms_acceptances')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();

    let acceptanceError = existingAcceptanceError || null;

    if (!acceptanceError && existingAcceptance) {
        const { error } = await client
            .from('customer_terms_acceptances')
            .update(acceptancePayload)
            .eq('user_id', user.id);
        acceptanceError = error || null;
    } else if (!acceptanceError) {
        const { error } = await client
            .from('customer_terms_acceptances')
            .insert(acceptancePayload);
        acceptanceError = error || null;
    }

    if (acceptanceError) {
        console.error('Customer terms acceptance save failed:', acceptanceError);
        if (button) {
            button.disabled = false;
            button.innerText = 'APPROVED';
            button.style.opacity = '1';
            button.style.cursor = 'pointer';
        }
        alert('Terms acceptance save nahi ho saka: ' + acceptanceError.message);
        return;
    }
    if (button) button.innerText = 'APPROVED ✓';
    await renderCustomerHomepage(user, { skipTermsCheck: true });
};


function captureReferralCodeFromUrl() {
    try {
        const code = new URLSearchParams(window.location.search).get('ref');
        if (code) {
            localStorage.setItem(REFERRAL_STORAGE_KEY, code.trim());
            const visitorKey = localStorage.getItem('toursetu_referral_visitor') || crypto.randomUUID();
            localStorage.setItem('toursetu_referral_visitor', visitorKey);
            const client = getClient();
            if (client) client.rpc('record_referral_visit', { p_code: code.trim(), p_visitor_key: visitorKey }).catch(() => {});
        }
    } catch (e) { console.warn('Referral capture skipped:', e); }
}

async function recordReferralLogin() {
    try {
        const code = localStorage.getItem(REFERRAL_STORAGE_KEY);
        if (!code) return;
        await getClient().rpc('record_referral_login', { p_code: code });
    } catch (e) { console.warn('Referral attribution skipped:', e); }
}

async function getMyReferralCode() {
    const { data, error } = await getClient().rpc('get_or_create_referral_code');
    if (error) throw error;
    return data;
}

async function openReferralPayoutContactBox() {
    let modal = document.getElementById('toursetu-referral-payout-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'toursetu-referral-payout-modal';
        modal.setAttribute('role','dialog');
        modal.setAttribute('aria-modal','true');
        modal.setAttribute('aria-labelledby','toursetu-referral-payout-title');
        modal.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;background:rgba(15,23,42,.72);backdrop-filter:blur(3px);';
        const card=document.createElement('section');
        card.style.cssText='width:min(100%,460px);max-height:90vh;overflow:auto;background:#fff;border-radius:18px;padding:24px;box-shadow:0 24px 70px rgba(0,0,0,.3);box-sizing:border-box;font-family:Inter,system-ui,sans-serif;color:#263238;';
        const heading=document.createElement('h2'); heading.id='toursetu-referral-payout-title'; heading.textContent='Referral Payout Number'; heading.style.cssText='margin:0 0 8px;font-size:21px;font-weight:800;';
        const message=document.createElement('p'); message.textContent='Enter your 10-digit mobile / UPI number where you would like to receive your referral payouts.'; message.style.cssText='margin:0 0 18px;color:#59665f;font-size:13px;line-height:1.6;';
        const input=document.createElement('input'); input.id='toursetu-referral-payout-phone'; input.type='tel'; input.inputMode='numeric'; input.autocomplete='tel-national'; input.maxLength=10; input.placeholder='10-digit mobile / UPI number'; input.style.cssText='display:block;width:100%;box-sizing:border-box;padding:13px 14px;border:1px solid #cbd5d1;border-radius:10px;font-size:16px;background:#fff;';
        const help=document.createElement('small'); help.textContent='Use an Indian mobile number starting with 6, 7, 8 or 9.'; help.style.cssText='display:block;margin-top:7px;color:#718079;font-size:11px;';
        const status=document.createElement('p'); status.id='toursetu-referral-payout-status'; status.setAttribute('role','status'); status.setAttribute('aria-live','polite'); status.style.cssText='min-height:18px;margin:12px 0 0;font-size:12px;';
        const actions=document.createElement('div'); actions.style.cssText='display:flex;gap:10px;margin-top:18px;justify-content:flex-end;flex-wrap:wrap;';
        const save=document.createElement('button'); save.type='button'; save.textContent='Save & Confirm'; save.style.cssText='flex:1;min-width:140px;padding:12px 16px;border:0;border-radius:10px;background:#17634f;color:#fff;font-weight:800;cursor:pointer;';
        save.addEventListener('click',async()=>{const phone=input.value.replace(/\D/g,'');if(!/^[6-9]\d{9}$/.test(phone)){status.textContent='Please enter a valid 10-digit Indian mobile number.';status.style.color='#b42318';input.focus();return;}save.disabled=true;save.textContent='Saving…';try{const client=getClient();const {data:authData,error:authError}=await client.auth.getUser();if(authError)throw authError;if(!authData?.user)throw new Error('Please sign in again.');const {error}=await client.from('profiles').update({referral_payout_phone:phone}).eq('id',authData.user.id);if(error)throw error;input.value=phone;status.textContent='✓ Referral payout number saved successfully.';status.style.color='#16734f';const badge=document.getElementById('toursetu-referral-payout-badge');if(badge){badge.textContent='Payout number: '+phone;badge.hidden=false;}}catch(error){status.textContent='Could not save payout number: '+(error?.message||'Please try again.');status.style.color='#b42318';}finally{save.disabled=false;save.textContent='Save & Confirm';}});
        const close=document.createElement('button'); close.type='button'; close.textContent='Cancel / Close'; close.style.cssText='padding:12px 16px;border:1px solid #cbd5d1;border-radius:10px;background:#fff;color:#34443e;font-weight:700;cursor:pointer;';
        const closeModal=()=>{modal.remove();document.removeEventListener('keydown',onKeyDown);};
        close.addEventListener('click',closeModal); modal.addEventListener('click',event=>{if(event.target===modal)closeModal();});
        const onKeyDown=event=>{if(event.key==='Escape')closeModal();};
        actions.append(save,close); card.append(heading,message,input,help,status,actions); modal.append(card); document.body.append(modal); document.addEventListener('keydown',onKeyDown);
    }
    const input=modal.querySelector('#toursetu-referral-payout-phone'),status=modal.querySelector('#toursetu-referral-payout-status');
    if(status)status.textContent='Loading saved payout number…';
    try{const client=getClient();const {data:authData,error:authError}=await client.auth.getUser();if(authError)throw authError;if(!authData?.user)throw new Error('Please sign in again.');const {data,error}=await client.from('profiles').select('referral_payout_phone').eq('id',authData.user.id).maybeSingle();if(error)throw error;input.value=data?.referral_payout_phone||'';if(status){status.textContent=data?.referral_payout_phone?'Saved number loaded. You can keep it or edit it.':'No payout number saved yet.';status.style.color='#64746d';}const badge=document.getElementById('toursetu-referral-payout-badge');if(badge){badge.textContent=data?.referral_payout_phone?'Payout number: '+data.referral_payout_phone:'Payout number not set';badge.hidden=false;}}catch(error){if(status){status.textContent='Could not load saved number: '+(error?.message||'Please try again.');status.style.color='#b42318';}}
    input.focus();
}
window.copyMyReferralLink=async function(){const input=document.getElementById('toursetu-referral-link');if(!input)return;try{await navigator.clipboard.writeText(input.value);}catch(e){input.select();document.execCommand('copy');}await openReferralPayoutContactBox();};
window.shareMyReferralLink=async function(){const input=document.getElementById('toursetu-referral-link');if(!input)return;try{if(navigator.share)await navigator.share({title:'Join TourSetu',text:'Join TourSetu using my referral link.',url:input.value});else await navigator.clipboard.writeText(input.value);}catch(e){}await openReferralPayoutContactBox();};

window.toggleDashboardUtilityMenu = async function(forceOpen) {
    const drawer = document.getElementById('toursetu-utility-drawer');
    if (!drawer) return;
    const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : drawer.style.display !== 'flex';
    drawer.style.display = shouldOpen ? 'flex' : 'none';
    if (!shouldOpen) return;
    const linkInput = document.getElementById('toursetu-referral-link');
    const statsEl = document.getElementById('toursetu-referral-stats');
    try {
        const code = await getMyReferralCode();
        if (linkInput) linkInput.value = window.location.origin + '/signin.html?ref=' + encodeURIComponent(code);
        const { data, error: statsError } = await getClient().rpc('get_referral_dashboard_stats');
        if (statsError) throw statsError;
        const row = Array.isArray(data) ? (data[0] || {}) : (data || {});
        if (statsEl) {
            statsEl.innerHTML = '🔗 Link visits: <b>' + Number(row.referral_visits || 0) + '</b><br>🔐 Login events: <b>' + Number(row.login_events || 0) + '</b><br>👥 Referred users: <b>' + Number(row.referred_users || 0) + '</b><br>💰 Referral earnings: <b>₹' + Number(row.referral_earnings || 0).toLocaleString('en-IN') + '</b>';
        }
    } catch (e) {
        if (linkInput) linkInput.value = 'Referral link unavailable until referral database migration is applied.';
        if (statsEl) statsEl.innerText = 'Referral analytics will appear here after the Supabase referral migration is applied.';
    }
};

window.mountDashboardUtilityMenu = function(role) {
    const existing = document.getElementById('toursetu-utility-menu-root');
    if (existing) existing.remove();
    const root = document.createElement('div');
    root.id = 'toursetu-utility-menu-root';
    const accountLabel = role === 'hotel' ? 'Hotel Owner' : role === 'agency' ? 'Agency' : role === 'driver' ? 'Taxi / Driver' : 'Customer';
    root.innerHTML = '<button data-ts-csp-click="toggleDashboardUtilityMenu()" aria-label="Open menu" style="position:fixed;left:14px;top:14px;z-index:1000000;width:42px;height:42px;border-radius:50%;border:2px solid #ff9f43;background:#2d3436;color:white;font-size:15px;font-weight:900;letter-spacing:2px;box-shadow:0 5px 18px rgba(0,0,0,.25);cursor:pointer;">••</button>' +
        '<div id="toursetu-utility-drawer" style="display:none;position:fixed;left:0;top:0;bottom:0;width:min(360px,92vw);z-index:999999;background:#fff;box-shadow:12px 0 35px rgba(0,0,0,.22);padding:26px 20px;box-sizing:border-box;overflow-y:auto;font-family:Inter,sans-serif;">' +
        '<div style="display:flex;justify-content:flex-end;align-items:center;margin-bottom:18px;"><button data-ts-csp-click="toggleDashboardUtilityMenu(false)" aria-label="Close menu" style="width:36px;height:36px;border-radius:50%;background:#f1f2f6;color:#2d3436;font-size:20px;border:0;cursor:pointer;">×</button></div>' +
        '<div style="padding:16px;background:#fff8ef;border:1px solid #ffd39b;border-radius:12px;margin-bottom:16px;"><div style="font-weight:900;color:#e67e22;">Your Referral Link</div><p style="font-size:12px;color:#666;line-height:1.5;margin:8px 0;">Share your unique link with travelers or partners. Earn 10% of the platform commission on every eligible completed booking made through your referral.</p><input id="toursetu-referral-link" readonly value="Generating..." style="width:100%;padding:10px;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;font-size:11px;background:white;"><div style="display:flex;gap:8px;margin-top:9px;"><button data-ts-csp-click="copyMyReferralLink()" style="flex:1;background:#ff9f43;color:white;padding:10px;">COPY LINK</button><button data-ts-csp-click="shareMyReferralLink()" style="flex:1;background:#2d3436;color:white;padding:10px;">SHARE</button></div><div id="toursetu-referral-stats" style="margin-top:12px;padding-top:10px;border-top:1px solid #f0d9b5;font-size:12px;color:#555;">Loading referral analytics...</div><div id="toursetu-referral-payout-badge" hidden style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#edf7f1;color:#17634f;font-size:11px;font-weight:700;"></div></div>' +
        '<div style="display:flex;flex-direction:column;gap:10px;width:100%;">' +
        '<button data-ts-csp-click="openTourSetuLegalPanel(\'referral\')" style="width:100%;text-align:left;padding:14px;background:#fff3e0;border:1px solid #ffd39b;font-weight:800;box-sizing:border-box;cursor:pointer;">🔗 Referral Program & Commission Flow</button>' +
        '<button data-ts-csp-click="openTourSetuLegalPanel(\'terms\')" style="width:100%;text-align:left;padding:14px;background:#f8f9fa;border:1px solid #e5e5e5;font-weight:700;box-sizing:border-box;cursor:pointer;">📄 Terms & Conditions</button>' +
        '<button data-ts-csp-click="openTourSetuLegalPanel(\'privacy\')" style="width:100%;text-align:left;padding:14px;background:#f8f9fa;border:1px solid #e5e5e5;font-weight:700;box-sizing:border-box;cursor:pointer;">🔒 Privacy Policy</button>' +
        '<div id="toursetu-push-preferences" style="display:block;width:100%;margin-top:2px;"></div>' +
        '</div></div>';
    document.body.appendChild(root);
};

window.openTourSetuLegalPanel = function(type) {
    const existing = document.getElementById('toursetu-legal-modal');
    if (existing) existing.remove();
    const content = {
        referral: '<div style="font-family:Arial,sans-serif;">' +
            '<div style="text-align:center;margin-bottom:18px;"><div style="font-size:30px;">🔗</div><h2 style="margin:4px 0;color:#2d3436;">TourSetu Referral Program</h2><p style="margin:0;color:#666;font-size:13px;">User A shares a personal referral link → User B joins and completes an eligible tour booking → User A receives 10% of the platform commission.</p></div>' +
            '<div style="display:flex;flex-direction:column;align-items:center;gap:8px;margin:20px 0;">' +
                '<div style="width:100%;padding:14px;border:2px solid #ff9f43;border-radius:12px;background:#fff8ef;text-align:center;"><b>👤 USER A</b><br><span style="font-size:12px;color:#666;">Gets a unique referral link</span><br><code style="font-size:11px;">toursetu.in/signin?ref=TS-XXXXXXXXXX</code></div>' +
                '<div style="font-size:24px;color:#ff9f43;">↓ SHARE LINK ↓</div>' +
                '<div style="width:100%;padding:14px;border:2px solid #3498db;border-radius:12px;background:#f4faff;text-align:center;"><b>👤 USER B</b><br><span style="font-size:12px;color:#666;">Opens the link, signs in/signs up and makes a booking</span></div>' +
                '<div style="font-size:24px;color:#ff9f43;">↓ PAYMENT SUCCESS ↓</div>' +
                '<div style="width:100%;padding:14px;border:2px solid #2ecc71;border-radius:12px;background:#f3fff7;text-align:center;"><b>💳 ELIGIBLE PAID BOOKING</b><br><span style="font-size:12px;color:#666;">TourSetu records the payment and referral attribution</span></div>' +
                '<div style="display:flex;width:100%;gap:10px;flex-wrap:wrap;justify-content:center;">' +
                    '<div style="flex:1;min-width:210px;padding:14px;border-radius:12px;background:#fafafa;border:1px solid #ddd;text-align:center;"><b>🏢 AGENCY BOOKING</b><br><span style="font-size:12px;">Platform commission = <b>15%</b><br>User A gets <b>10% of that 15%</b><br><strong>Effective referral earning = 1.5% of eligible booking base</strong></span></div>' +
                    '<div style="flex:1;min-width:210px;padding:14px;border-radius:12px;background:#fafafa;border:1px solid #ddd;text-align:center;"><b>🏨 HOTEL BOOKING</b><br><span style="font-size:12px;">Platform commission = <b>15%</b><br>User A gets <b>10% of that 15%</b><br><strong>Effective referral earning = 1.5% of eligible booking base</strong></span></div>' +
                    '<div style="flex:1;min-width:210px;padding:14px;border-radius:12px;background:#fafafa;border:1px solid #ddd;text-align:center;"><b>🚕 TAXI BOOKING</b><br><span style="font-size:12px;">Platform commission = <b>15%</b><br>User A gets <b>10% of that 15%</b><br><strong>Effective referral earning = 1.5% of eligible booking base</strong></span></div>' +
                '</div>' +
                '<div style="width:100%;padding:14px;border:2px solid #9b59b6;border-radius:12px;background:#fbf6ff;text-align:center;"><b>💰 USER A REFERRAL EARNING</b><br><span style="font-size:12px;color:#666;">The earning is recorded once the referred booking is completed and its platform commission is confirmed; payout remains Pending until Admin marks it Paid.</span></div>' +
            '</div>' +
            '<div style="padding:14px;background:#f8f9fa;border-radius:12px;font-size:12px;color:#555;"><b>Example — Agency:</b> ₹10,000 payment → 15% platform commission = ₹1,500 → 10% of ₹1,500 = <b>₹150 referral earning for User A</b>.<br><br><b>Example — Hotel:</b> ₹10,000 eligible booking base → 15% platform commission = ₹1,500 → 10% of ₹1,500 = <b>₹150 referral earning for User A</b>.<br><br><b>Example — Taxi:</b> ₹10,000 eligible booking base → 15% platform commission = ₹1,500 → 10% of ₹1,500 = <b>₹150 referral earning for User A</b>.</div>' +
            '<h3 style="margin-bottom:8px;">Referral Rules</h3><ul style="font-size:12px;color:#555;line-height:1.7;"><li>Referral attribution is linked to the referral code used by User B.</li><li>The reward is created only for an eligible paid booking.</li><li>A booking can create the referral reward only once.</li><li>Referral earnings are recorded in the platform ledger; actual payout/withdrawal is subject to TourSetu payout rules and availability.</li><li>Self-referrals are not eligible.</li></ul>' +
        '</div>',
        terms: customerMarketplaceTermsHtml(),
        privacy: customerPrivacyPolicyHtml()
    };
    const modal=document.createElement('div');
    modal.id='toursetu-legal-modal';
    modal.setAttribute('role','dialog');
    modal.setAttribute('aria-modal','true');
    modal.setAttribute('aria-label',type==='terms'?'Terms and Conditions':type==='privacy'?'Privacy Policy':'Referral Program');
    modal.style.cssText='position:fixed;inset:0;z-index:1000001;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;';
    modal.innerHTML='<div style="background:white;max-width:760px;width:100%;max-height:88vh;overflow:auto;border-radius:18px;padding:clamp(20px,4vw,32px);line-height:1.75;color:#42514a;font-family:Inter,system-ui,sans-serif;box-shadow:0 24px 70px rgba(0,0,0,.28);"><style>#toursetu-legal-modal h2{font-size:22px;line-height:1.3;color:#263238;margin:0 0 16px}#toursetu-legal-modal h3{font-size:15px;line-height:1.4;color:#263238;margin:22px 0 7px}#toursetu-legal-modal p,#toursetu-legal-modal li{font-size:13px;line-height:1.75;color:#52615a}#toursetu-legal-modal ul{padding-left:22px}</style>'+(content[type]||content.privacy)+'<button id="toursetu-legal-close" style="display:block;margin:22px auto 0;background:#263238;color:white;padding:12px 28px;border:0;border-radius:9px;font-weight:800;cursor:pointer;">CLOSE</button></div>';
    modal.addEventListener('click',event=>{if(event.target===modal)modal.remove();});
    modal.querySelector('#toursetu-legal-close')?.addEventListener('click',()=>modal.remove());
    document.body.appendChild(modal);
};

captureReferralCodeFromUrl();

function toggleMode() { 
    isLoginMode = !isLoginMode; 
    renderAuthUI(); 
}

function toggleBusinessFields() {
    const role = document.getElementById('role')?.value || 'customer';
    const businessFields = document.getElementById('business-fields');
    const agencyFields = document.getElementById('agency-basic-fields');
    const hotelFields = document.getElementById('hotel-basic-fields');
    const hotelVerificationFields = document.getElementById('hotel-verification-fields');
    const agencyStep1 = document.getElementById('agency-step-1');
    const agencyStep2 = document.getElementById('agency-step-2');

    const isAgency = role === 'agency';
    const isHotel = role === 'hotel';

    if (businessFields) {
        businessFields.style.display = (isAgency || isHotel) ? 'block' : 'none';
    }
    if (agencyFields) agencyFields.style.display = isAgency ? 'block' : 'none';
    if (hotelFields) hotelFields.style.display = isHotel ? 'block' : 'none';
    if (hotelVerificationFields) hotelVerificationFields.style.display = isHotel ? 'block' : 'none';

    // Agency-only KYC steps must never appear for Hotel Partner.
    if (agencyStep1) agencyStep1.style.display = isAgency ? 'block' : 'none';
    if (agencyStep2 && !isAgency) agencyStep2.style.display = 'none';
}

/* =========================================
   3. AUTH & DASHBOARD LOGIC
   ========================================= */

const TOURSETU_AUTH_REDIRECT_URL = 'https://toursetu.in/signin';
let authStateListenerStarted = false;

function isPasswordRecoveryUrl() {
    // Supabase can return recovery metadata in either the query string
    // (PKCE/OTP) or the URL fragment (implicit flow).
    const queryParams = new URLSearchParams(window.location.search || '');
    const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    return queryParams.get('type') === 'recovery' || hashParams.get('type') === 'recovery' ||
        queryParams.get('flow') === 'recovery' || hashParams.get('flow') === 'recovery';
}

function clearAuthRecoveryUrl() {
    // Remove one-time recovery tokens from the address bar after the flow ends.
    try { window.history.replaceState({}, document.title, window.location.pathname); } catch (e) {}
}

function hasFreshGoogleSignupIntent() {
    try {
        const startedAt = Number(localStorage.getItem('toursetu_google_signup_started_at') || 0);
        return !!startedAt && Date.now() - startedAt <= 30 * 60 * 1000;
    } catch (error) {
        return false;
    }
}

function clearGoogleSignupIntent() {
    try {
        localStorage.removeItem('toursetu_google_signup_role');
        localStorage.removeItem('toursetu_google_signup_started_at');
    } catch (error) {
        console.warn('Unable to clear Google signup intent:', error);
    }
}

function isGoogleOAuthReturn() {
    const params = new URLSearchParams(window.location.search || '');
    const hash = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    return params.has('code') || params.get('auth') === 'complete' ||
        hash.has('access_token') || hash.has('error') || params.has('error');
}

let googleOAuthConfirmationInFlight = false;
let googleOAuthConfirmationUserId = '';

function isGoogleAuthUser(user) {
    const providers = Array.isArray(user?.app_metadata?.providers) ? user.app_metadata.providers : [];
    const identities = Array.isArray(user?.identities) ? user.identities : [];
    return user?.app_metadata?.provider === 'google' ||
        providers.includes('google') ||
        identities.some(identity => identity?.provider === 'google');
}

async function handleGoogleOAuthReturn(user) {
    if (!user?.id || !isGoogleAuthUser(user) || !hasFreshGoogleSignupIntent() ||
        googleOAuthConfirmationUserId === user.id || googleOAuthConfirmationInFlight) return;
    googleOAuthConfirmationInFlight = true;
    try {
        const saved = await applyPendingGoogleSignupRole(user);
        googleOAuthConfirmationUserId = user.id;
        try { window.history.replaceState({}, document.title, window.location.pathname); } catch (error) {}
        isLoginMode = true;
        renderAuthUI();
        const status = document.getElementById('status');
        const email = window.TourSetuDOM.escapeHTML(user.email || 'your Google account');
        const roleNames = { customer: 'Traveler', agency: 'Travel Agency', hotel: 'Hotel Partner', driver: 'Taxi Driver' };
        const approvalText = saved.approvalStatus === 'approved'
            ? 'Your account is active.'
            : (saved.role === 'customer'
                ? 'Your account is active.'
                : 'Your registration is saved and awaiting TourSetu verification.');
        if (status) {
            status.innerHTML = '<div role="status" aria-live="polite" style="background:#eafaf1;padding:15px;border-radius:10px;border:1px solid #b7ebc6;color:#1e7e34;text-align:left;">' +
                '<strong>✅ Google account selected successfully!</strong><br>' +
                'Email: <b>' + email + '</b><br>' +
                'Registered as: <b>' + roleNames[saved.role] + '</b><br>' +
                approvalText + '<br><small>You can now continue from this page. No automatic dashboard redirect was performed.</small></div>';
        }
    } catch (error) {
        console.error('Google signup confirmation failed:', error);
        const status = document.getElementById('status');
        if (status) status.textContent = '❌ ' + getReadableAuthError(error, 'Google account is signed in, but registration could not be saved. Please retry Google signup.');
        clearGoogleSignupIntent();
        try { window.history.replaceState({}, document.title, window.location.pathname); } catch (cleanupError) {}
    } finally {
        googleOAuthConfirmationInFlight = false;
    }
}

function startAuthStateListener() {
    if (authStateListenerStarted) return;
    authStateListenerStarted = true;
    const client = getClient();
    if (!client) return;
    client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
            try { window.history.replaceState(null, '', window.location.pathname + window.location.search); sessionStorage.removeItem('toursetu_dashboard_location'); sessionStorage.removeItem('toursetu_driver_location'); } catch (_) {}
            authRouteCompletedUserId = '';
        }
        if (event === 'PASSWORD_RECOVERY') {
            renderPasswordResetUI();
            return;
        }
        if (!session?.user || !hasFreshGoogleSignupIntent() || !isGoogleOAuthReturn()) return;
        if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
            Promise.resolve().then(() => handleGoogleOAuthReturn(session.user));
        }
    });
}

let authRouteInFlight = null;
let authRouteCompletedUserId = '';
async function routeAuthenticatedUser(user) {
    if (!user?.id || authRouteCompletedUserId === user.id) return;
    if (authRouteInFlight) return authRouteInFlight;
    authRouteInFlight = (async () => {
        try {
            // Email/password and other non-Google sessions must never run the
            // Google signup role-write flow. Resolve the existing profile below.
            await recordReferralLogin();
            await showDashboard(user);
            authRouteCompletedUserId = user.id;
        } catch (error) {
            console.error('Post-authentication dashboard routing failed:', error);
            const status = document.getElementById('status');
            if (status) status.textContent = '❌ Your account is signed in, but dashboard setup failed. Please refresh or contact TourSetu support.';
        } finally {
            authRouteInFlight = null;
        }
    })();
    return authRouteInFlight;
}

function saveDashboardLocation(kind, tab) {
    const safeKind = String(kind || '').toLowerCase();
    const safeTab = String(tab || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!safeKind || !safeTab) return;
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + safeKind + '-' + safeTab); }
    catch (error) { try { window.location.hash = safeKind + '-' + safeTab; } catch (_) {} }
}
function restoreDashboardLocation(role) {
    const raw = String(window.location.hash || '').replace(/^#/, '');
    if (!raw) return;
    const match = raw.match(/^(agency|hotel|customer|driver)-(.*)$/i);
    if (!match || !match[2]) return;
    const kind = match[1].toLowerCase(), tab = match[2].toLowerCase();
    if (kind !== String(role || '').toLowerCase()) return;
    window.setTimeout(() => {
        try {
            if (kind === 'agency' && typeof window.showTab === 'function') window.showTab(tab);
            else if (kind === 'hotel' && typeof window.showHotelTab === 'function') window.showHotelTab(tab);
            else if (kind === 'customer') {
                const target = document.getElementById(tab) || document.querySelector('[data-customer-section="' + CSS.escape(tab) + '"]');
                target?.scrollIntoView({behavior:'instant', block:'start'});
            } else if (kind === 'driver') {
                const target = document.getElementById(tab);
                target?.scrollIntoView({behavior:'instant', block:'start'});
            }
        } catch (error) { console.warn('Dashboard location restore skipped:', error); }
    }, 250);
}
(function installDashboardLocationPersistence() {
    if (window.__toursetuDashboardLocationBound) return;
    window.__toursetuDashboardLocationBound = true;
    document.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target.closest('[data-agency-tab], [data-hotel-tab], .hotel-nav-btn, [data-customer-tab], [data-dashboard-tab], [data-driver-target]') : null;
        if (!target) return;
        const tab = target.dataset.agencyTab || target.dataset.hotelTab || target.dataset.customerTab || target.dataset.dashboardTab || target.dataset.driverTarget || (target.id || '').replace(/^nav-/, '');
        const kind = target.closest('.toursetu-agency-dashboard') ? 'agency' :
            target.closest('.hotel-dashboard-shell') ? 'hotel' :
            target.closest('.driver-app') ? 'driver' :
            target.dataset.customerTab ? 'customer' : '';
        if (kind && tab) saveDashboardLocation(kind, tab);
    }, true);
    document.addEventListener('click', event => {
        const node = event.target instanceof Element ? event.target.closest('[data-ts-csp-click]') : null;
        const source = node?.getAttribute('data-ts-csp-click') || '';
        const match = source.match(/(?:window\\.)?(showTab|showHotelTab)\\(['"]([a-z0-9_-]+)['"]\\)/i);
        if (match) saveDashboardLocation(match[1].toLowerCase() === 'showtab' ? 'agency' : 'hotel', match[2]);
    }, true);
})();
async function initApp() {
    console.log("TourSetu Booting Up...");
    const client = getClient();
    const app = document.getElementById('app');
    if (!client) { renderAuthUI(); return; }
    startAuthStateListener();
    if (app) {
        app.setAttribute('aria-busy', 'true');
        app.innerHTML = '<div role="status" aria-live="polite" style="max-width:430px;margin:60px auto;padding:24px;text-align:center;color:#475569;">Restoring your secure TourSetu session…</div>';
    }
    if (isPasswordRecoveryUrl()) {
        renderPasswordResetUI();
        if (app) app.removeAttribute('aria-busy');
        return;
    }
    const referralCode = new URLSearchParams(window.location.search).get('ref');
    if (referralCode && referralCode.trim()) isLoginMode = false;
    try {
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        const session = data?.session || null;
        if (session?.user) {
            if (isGoogleOAuthReturn() && hasFreshGoogleSignupIntent()) {
                await handleGoogleOAuthReturn(session.user);
            } else {
                clearGoogleSignupIntent();
            }
            // Both OAuth completion and ordinary refresh must finish in the
            // authenticated role dashboard, never leave the boot/loading shell.
            await routeAuthenticatedUser(session.user);
            const role = await resolveTourSetuRole(session.user);
            restoreDashboardLocation(role);
        } else {
            clearGoogleSignupIntent();
            renderAuthUI();
        }
    } catch (error) {
        console.error('TourSetu session restoration failed:', error);
        renderAuthUI();
        const status = document.getElementById('status');
        if (status) status.textContent = 'Unable to restore your session securely. Please sign in again.';
    } finally {
        if (app) app.removeAttribute('aria-busy');
    }
}

async function applyPendingGoogleSignupRole(user) {
    if (!user?.id) return;
    const client = getClient();
    if (!client) return;
    const storageKey = 'toursetu_google_signup_role';
    const startedKey = 'toursetu_google_signup_started_at';
    const allowedRoles = new Set(['customer', 'agency', 'hotel', 'driver']);
    let selectedRole = '';
    try {
        const startedAt = Number(localStorage.getItem(startedKey) || 0);
        if (startedAt && Date.now() - startedAt <= 30 * 60 * 1000) {
            selectedRole = String(localStorage.getItem(storageKey) || '').toLowerCase();
        }
    } catch (error) { console.warn('Unable to read saved Google signup role:', error); }

    const { data: existingProfile, error: lookupError } = await client
        .from('profiles').select('role,is_approved,approval_status').eq('id', user.id).maybeSingle();
    if (lookupError) {
        console.error('OAuth profile role lookup failed:', lookupError);
        throw new Error('TourSetu could not verify your existing account status. Please refresh and try again.');
    }
    const existingRole = String(existingProfile?.role || '').toLowerCase();
    if (!allowedRoles.has(selectedRole)) {
        const metadataRole = String(user.user_metadata?.role || '').toLowerCase();
        selectedRole = allowedRoles.has(existingRole) ? existingRole :
            (allowedRoles.has(metadataRole) ? metadataRole : 'customer');
    }
    if (!allowedRoles.has(selectedRole)) selectedRole = 'customer';

    try {
        localStorage.setItem('toursetu_authenticated_role', selectedRole);
    } catch (error) { console.warn('OAuth role localStorage update failed:', error); }

    if (String(user.user_metadata?.role || '').toLowerCase() !== selectedRole) {
        const { error: metadataError } = await client.auth.updateUser({ data: { role: selectedRole } });
        if (metadataError) console.warn('OAuth auth-metadata role sync skipped:', metadataError);
    }

    const isCustomer = selectedRole === 'customer';
    let profileWrite;
    if (existingProfile) {
        // Update only role/email; preserve partner approval and KYC state.
        profileWrite = await client.from('profiles')
            .update({ email: user.email || null, role: selectedRole, updated_at: new Date().toISOString() })
            .eq('id', user.id).select('id').maybeSingle();
        if (!profileWrite.error && !profileWrite.data) {
            profileWrite = { error: new Error('Profile update returned no row (RLS may have blocked the write).') };
        }
    } else {
        profileWrite = await client.from('profiles')
            .insert({
                id: user.id, email: user.email || null, role: selectedRole,
                is_approved: isCustomer, approval_status: isCustomer ? 'approved' : 'pending'
            }).select('id').single();
    }
    if (profileWrite.error) {
        console.error('OAuth profile role save failed:', {
            code: profileWrite.error.code, message: profileWrite.error.message,
            details: profileWrite.error.details, hint: profileWrite.error.hint
        });
        throw new Error('TourSetu could not save your account type. Please sign in again or contact support if this continues.');
    }
    try {
        localStorage.setItem('toursetu_authenticated_role', selectedRole);
        localStorage.removeItem(storageKey);
        localStorage.removeItem(startedKey);
    } catch (error) { console.warn('OAuth signup intent cleanup failed:', error); }
    user.user_metadata = { ...(user.user_metadata || {}), role: selectedRole };
    const approvalStatus = String(existingProfile?.approval_status ||
        (existingProfile?.is_approved === true || selectedRole === 'customer' ? 'approved' : 'pending')).toLowerCase();
    return { role: selectedRole, approvalStatus };
}

async function resolveTourSetuRole(user) {
    const allowed = new Set(['customer','agency','hotel','driver']);
    const appRole = String(user?.app_metadata?.role || '').toLowerCase();
    // Admin authorization comes only from trusted app_metadata, never editable
    // user_metadata or a client-writable profile role.
    if (appRole === 'admin') return 'admin';

    // The database-backed admin allowlist is the authoritative fallback for
    // admin accounts provisioned without a trusted app_metadata role.
    try {
        const { data: adminEntry, error: adminError } = await getClient()
            .from('toursetu_admin_users')
            .select('user_id')
            .eq('user_id', user.id)
            .maybeSingle();
        if (!adminError && adminEntry?.user_id) return 'admin';
    } catch (error) {
        console.warn('Admin allowlist lookup unavailable:', error);
    }

    if (allowed.has(appRole) && appRole !== 'customer') return appRole;
    let profileRole = '';
    try {
        const { data, error } = await getClient().from('profiles').select('role').eq('id', user.id).maybeSingle();
        if (!error) profileRole = String(data?.role || '').toLowerCase();
    } catch (error) { console.warn('Profile role lookup unavailable:', error); }
    // A persisted driver application wins over a stale generic profile role.
    try {
        const { data, error } = await getClient().from('driver_profiles').select('user_id').eq('user_id', user.id).maybeSingle();
        if (error) throw error;
        if (data?.user_id) return 'driver';
    } catch (error) { console.warn('Driver role lookup unavailable:', error); }
    if (allowed.has(profileRole) && profileRole !== 'customer') return profileRole;
    try {
        const { data, error } = await getClient().from('agency_profiles').select('id').eq('id', user.id).maybeSingle();
        if (!error && data) return 'agency';
    } catch (error) { console.warn('Agency role lookup unavailable:', error); }
    try {
        const { data, error } = await getClient().from('hotel_verification_requests').select('user_id').eq('user_id', user.id).maybeSingle();
        if (!error && data) return 'hotel';
    } catch (error) { console.warn('Hotel role lookup unavailable:', error); }
    if (profileRole === 'customer') return 'customer';
    const metadataRole = String(user?.user_metadata?.role || '').toLowerCase();
    return allowed.has(metadataRole) ? metadataRole : 'customer';
}

async function isVerifiedTourSetuAdmin(user) {
    if (!user?.id) return false;
    const client = getClient();
    if (!client) return false;
    try {
        const { data: authData, error: authError } = await client.auth.getUser();
        if (authError || authData?.user?.id !== user.id) return false;
        // Prefer the database authorization function; its result is computed
        // server-side from auth.uid() and the admin allowlist.
        const { data: rpcResult, error: rpcError } = await client.rpc('is_toursetu_admin');
        if (!rpcError && rpcResult === true) return true;
        // Compatibility fallback for deployments where RPC EXECUTE is not
        // granted to authenticated yet. RLS still controls this query.
        const { data: entry, error: entryError } = await client
            .from('toursetu_admin_users').select('user_id')
            .eq('user_id', user.id).maybeSingle();
        return !entryError && entry?.user_id === user.id;
    } catch (error) {
        console.warn('Server-side admin verification failed:', error);
        return false;
    }
}

function renderVerifiedAdminPortalChoice(user) {
    const app = document.getElementById('app');
    if (!app) return;
    document.getElementById('verified-admin-portal-choice')?.remove();

    const panel = document.createElement('section');
    panel.id = 'verified-admin-portal-choice';
    panel.setAttribute('aria-labelledby', 'verified-admin-portal-title');
    panel.style.cssText = 'max-width:430px;margin:18px auto 0;padding:22px;background:#fff;border:1px solid #fed7aa;border-radius:16px;box-shadow:0 10px 28px rgba(15,23,42,.08);text-align:center;';
    const heading = document.createElement('h2');
    heading.id = 'verified-admin-portal-title';
    heading.textContent = 'Choose your TourSetu portal';
    heading.style.cssText = 'margin:0 0 8px;color:#1f2937;font-size:20px;';
    const note = document.createElement('p');
    note.textContent = 'Admin access verified for ' + (user.email || 'your account') + '.';
    note.style.cssText = 'margin:0 0 18px;color:#64748b;font-size:13px;overflow-wrap:anywhere;';
    const customer = document.createElement('button');
    customer.type = 'button';
    customer.textContent = 'Continue to Customer App';
    customer.style.cssText = 'display:block;width:100%;padding:13px 16px;margin:10px 0;border:0;border-radius:9px;background:#ff9f43;color:#fff;font-weight:700;cursor:pointer;';
    customer.addEventListener('click', async () => {
        const verified = await isVerifiedTourSetuAdmin(user);
        if (!verified) { window.location.replace('/signin.html'); return; }
        await renderCustomerHomepage(user);
    });
    const admin = document.createElement('button');
    admin.type = 'button';
    admin.textContent = 'Open Admin Dashboard';
    admin.style.cssText = 'display:block;width:100%;padding:13px 16px;margin:10px 0;border:0;border-radius:9px;background:#1f2937;color:#fff;font-weight:700;cursor:pointer;';
    admin.addEventListener('click', async () => {
        const verified = await isVerifiedTourSetuAdmin(user);
        if (!verified) { window.location.replace('/signin.html'); return; }
        window.location.replace('/admin');
    });
    panel.append(heading, note, customer, admin);
    app.append(panel);
}

async function showDashboard(user) {
    window.currentTourSetuUser = user;
    const role = await resolveTourSetuRole(user);
    if(role==='admin'){
        const params = new URLSearchParams(window.location.search || '');
        const requestedNext = params.get('next');
        const wantsAdmin = requestedNext === '/admin' || requestedNext === 'https://toursetu.in/admin';
        const verifiedAdmin = await isVerifiedTourSetuAdmin(user);
        if (!verifiedAdmin) {
            window.location.replace('/signin.html');
            return;
        }
        if (wantsAdmin) {
            window.location.replace('/admin');
            return;
        }
        renderAuthUI();
        renderVerifiedAdminPortalChoice(user);
        return;
    }
    if(role==='driver'){
        window.location.replace('/driver/');
        return;
    }
    if(role==='agency'){
        window.startAgencyVerificationRealtime(user);
        const termsAccepted = await ensureAgencyTermsAccepted(user);
        if (!termsAccepted) return;
        const verification=await getAgencyVerification(user.id).catch(()=>null);
        window.currentAgencyVerificationStatus=verification?.status||'pending';
        if(typeof renderAgencyDashboard==="function")renderAgencyDashboard(user);
        else document.getElementById('app').innerHTML='<div style="padding:20px;"><h2>Agency Dashboard</h2><p>Welcome, '+window.TourSetuDOM.escapeHTML(user.email)+'</p><button data-ts-csp-click="handleLogout()">Logout</button></div>';
        return;
    }
    if(role==='hotel'){
        const hotelVerification=await getHotelVerification(user.id).catch(()=>null);
        window.currentHotelVerificationStatus=hotelVerification?.status||'pending';
        if(typeof initHotelDashboard==="function")await initHotelDashboard(user);
        else if(typeof renderHotelDashboard==="function")renderHotelDashboard(user);
        else document.getElementById('app').innerHTML='<div style="padding:20px;"><h2>Hotel Dashboard</h2><p>Welcome, '+window.TourSetuDOM.escapeHTML(user.email)+'</p><button data-ts-csp-click="handleLogout()">Logout</button></div>';
    }else{
        if(typeof renderCustomerHomepage==="function")await renderCustomerHomepage(user);
        else document.getElementById('app').innerHTML='<div style="padding:20px;"><h2>Traveler Home</h2><p>Welcome, '+window.TourSetuDOM.escapeHTML(user.email)+'</p><button data-ts-csp-click="handleLogout()">Logout</button></div>';
    }
}

async function handleLogout() {
    try { window.location.hash = ''; sessionStorage.removeItem('toursetu_dashboard_location'); } catch (_) {}
    await getClient().auth.signOut();
    window.location.replace('/signin.html');
}

window.confirmHotelLogout = async function() {
    const old = document.getElementById('hotel-logout-confirm-modal');
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = 'hotel-logout-confirm-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:rgba(15,23,42,.68);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:20px;';

    overlay.innerHTML = `
        <div style="width:min(430px,100%);background:#fff;border-radius:22px;padding:30px;box-shadow:0 25px 80px rgba(0,0,0,.30);font-family:Inter,sans-serif;text-align:center;">
            <div style="width:64px;height:64px;border-radius:18px;background:#fff7ed;margin:0 auto 15px;display:flex;align-items:center;justify-content:center;font-size:31px;">🚪</div>
            <h2 style="margin:0 0 8px;color:#1e293b;font-size:23px;">Logout from Hotel Dashboard?</h2>
            <p style="margin:0 0 24px;color:#64748b;font-size:14px;line-height:1.55;">Are you sure you want to logout from your Hotel Partner account?</p>
            <div style="display:flex;gap:12px;">
                <button type="button" id="hotel-logout-deny" style="flex:1;padding:13px;border:1px solid #cbd5e1;border-radius:11px;background:#f8fafc;color:#334155;font-weight:900;cursor:pointer;">DENY</button>
                <button type="button" id="hotel-logout-confirm" style="flex:1;padding:13px;border:0;border-radius:11px;background:#e74c3c;color:#fff;font-weight:900;cursor:pointer;box-shadow:0 8px 18px rgba(231,76,60,.22);">CONFIRM</button>
            </div>
        </div>`;

    document.body.appendChild(overlay);

    // The modal buttons are handled by the document-level CSP-safe click
    // delegate below. This also covers dynamically inserted modal markup.
    overlay.querySelector('#hotel-logout-deny').setAttribute('data-hotel-logout-action', 'deny');
    overlay.querySelector('#hotel-logout-confirm').setAttribute('data-hotel-logout-action', 'confirm');
    overlay.addEventListener('click', e => {
        if (e.target === overlay) overlay.remove();
    });
};

/* =========================================
   4. UI RENDERING (Login / Signup)
   ========================================= */

function renderAuthUI() {
    const app=document.getElementById('app'); if(!app)return;
    app.innerHTML=`
      <div class="card" style="width:min(430px,100%);max-width:430px;margin:0 auto;padding:30px;background:white;text-align:center;box-shadow:0 10px 25px rgba(0,0,0,.1);border-radius:15px;font-family:Inter,sans-serif;">
        <h1 style="color:#ff9f43;margin-bottom:8px;">TourSetu</h1>
        <h2 id="form-title" style="margin-bottom:18px;">${isLoginMode?"Welcome Back":"Create Account"}</h2>
        <form id="${isLoginMode?'loginForm':'registerForm'}" method="post" action="/signin" autocomplete="on" data-ts-csp-submit="handleAuth()">
        <input type="email" id="email" name="email" required placeholder="Email Address" autocomplete="username" autocapitalize="none" spellcheck="false" style="width:100%;padding:12px;margin:8px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;">
        <div class="password-wrapper" style="position: relative; width: 100%; display: block;">
          <input type="password" id="${isLoginMode?'loginPassword':'registerPassword'}" name="password" required placeholder="Password" autocomplete="${isLoginMode?'current-password':'new-password'}" autocapitalize="none" spellcheck="false" style="width:100%;padding:12px 42px 12px 12px;box-sizing:border-box;margin:8px 0;border:1px solid #ddd;border-radius:8px;">
          <button type="button" id="${isLoginMode?'toggleLoginPassword':'toggleRegisterPassword'}" class="password-toggle-btn" aria-label="Show password" aria-pressed="false" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);width:auto;height:auto;background:none;border:none;padding:4px;cursor:pointer;z-index:5;display:flex;align-items:center;justify-content:center;color:#667085;"><i class="fa-regular fa-eye" aria-hidden="true"></i></button>
        </div>
        ${isLoginMode?'<div style="text-align:right;margin:-2px 0 8px;"><button type="button" data-ts-csp-click="handleForgotPassword()" style="background:none;border:0;color:#ff9f43;font-size:13px;font-weight:700;cursor:pointer;padding:4px 0;">Forgot Password?</button></div>':''}
        ${isLoginMode?'': '<div id="role-selection" style="display:block;margin:12px 0;"><label style="display:block;text-align:left;margin:8px 0 5px;font-size:12px;color:#666;font-weight:700;">REGISTER AS</label><select id="role" data-ts-csp-change="handleRegisterRoleChange()" style="width:100%;padding:12px;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;"><option value="customer">Traveler</option><option value="agency">Travel Agency</option><option value="hotel">Hotel Partner 🏨</option><option value="driver">Taxi Driver 🚕</option></select></div>'}
        ${isLoginMode?'': '<button type="button" id="selectEmailBtn" class="select-email-btn" style="display:block;width:100%;margin:10px 0 0;padding:11px 14px;border:1px solid #ff9f43;border-radius:8px;background:#fff7ed;color:#b85b00;font-weight:700;cursor:pointer;">Continue with Google</button>'}
        <div id="business-fields" style="display:none;text-align:left;margin-top:12px;border-top:1px solid #eee;padding-top:12px;">
          <div id="agency-basic-fields">
            <label>Email Address</label><input type="email" id="agency-email" readonly placeholder="Email Address" style="width:100%;padding:12px;margin:5px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;background:#f8f9fa;">
            <label>Phone / Contact No.</label><input type="tel" id="biz-phone" placeholder="Phone / Contact No." style="width:100%;padding:12px;margin:5px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;">
            <label>GST Number</label><input type="text" id="gst-no" placeholder="GST Number" style="width:100%;padding:12px;margin:5px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;">
            <label>Business Registration No.</label><input type="text" id="biz-reg" placeholder="Business Registration No." style="width:100%;padding:12px;margin:5px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;">
          </div>
          <div id="hotel-basic-fields" style="display:none;">
            <label>Hotel Front Desk / Owner Phone (Optional)</label>
            <input type="tel" id="hotel-phone" placeholder="Hotel Front Desk / Owner Phone" style="width:100%;padding:12px;margin:5px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;">
          </div>
          <div id="hotel-verification-fields" style="display:none;margin-top:14px;">
            <h3 style="margin:8px 0;color:#2d3436;font-size:16px;">Hotel Verification Documents — Optional</h3>
            <p style="font-size:12px;color:#777;margin:0 0 10px;">Upload clear photos or PDF copies if available. All five documents are optional.</p>
            <div class="agency-doc-grid">
              <label>Uttarakhand Tourism / UTBM Hotel Registration<input type="file" id="hotel-doc-uttarakhand-registration" accept="image/*,.pdf"></label>
              <label>Trade License / Local Authority License<input type="file" id="hotel-doc-trade-license" accept="image/*,.pdf"></label>
              <label>GST Certificate / MSME Udyam<input type="file" id="hotel-doc-gst-udyam" accept="image/*,.pdf"></label>
              <label>Fire Safety NOC<input type="file" id="hotel-doc-fire-noc" accept="image/*,.pdf"></label>
              <label>Police NOC<input type="file" id="hotel-doc-police-noc" accept="image/*,.pdf"></label>
            </div>
            <p style="font-size:11px;color:#888;margin:10px 0 0;">You can continue without these documents. Your hotel remains hidden from customers until admin approval.</p>
          </div>
          <div id="agency-step-1" style="margin-top:14px;">
            <h3 style="margin:8px 0;color:#2d3436;font-size:16px;">Step 1 — Business & KYC Documents</h3>
            <p style="font-size:12px;color:#777;margin:0 0 10px;">Upload clear photos or PDF copies.</p>
            <div class="agency-doc-grid">
              <label>GST Number document/photo<input type="file" id="doc-gst" accept="image/*,.pdf"></label>
              <label>Business Registration document/photo<input type="file" id="doc-business-reg" accept="image/*,.pdf"></label>
              <label>UTDM Registration Certificate<input type="file" id="doc-utdm-certificate" accept="image/*,.pdf"></label>
              <label>PAN Card<input type="file" id="doc-pan" accept="image/*,.pdf"></label>
              <label>Aadhaar Card<input type="file" id="doc-aadhaar" accept="image/*,.pdf"></label>
              <label>Cancelled Cheque / Bank Passbook<input type="file" id="doc-cancelled-cheque" accept="image/*,.pdf"></label>
            </div>
            <button type="button" data-ts-csp-click="goToAgencyDocumentStep2()" style="background:#ff9f43;color:white;width:100%;padding:13px;border:0;border-radius:8px;font-weight:800;cursor:pointer;margin-top:14px;">NEXT</button>
          </div>
          <div id="agency-step-2" style="display:none;margin-top:14px;">
            <h3 style="margin:8px 0;color:#2d3436;font-size:16px;">Step 2 — Commercial Vehicle Documents</h3>
            <div class="agency-doc-grid">
              <label>Commercial RC (Registration Certificate)<input type="file" id="doc-commercial-rc" accept="image/*,.pdf"></label>
              <label>AITP / Commercial Permit copy<input type="file" id="doc-aitp-permit" accept="image/*,.pdf"></label>
              <label>Vehicle Insurance copy<input type="file" id="doc-vehicle-insurance" accept="image/*,.pdf"></label>
              <label>Vehicle Fitness Certificate copy<input type="file" id="doc-fitness" accept="image/*,.pdf"></label>
              <label>Commercial Driving License copy<input type="file" id="doc-commercial-license" accept="image/*,.pdf"></label>
              <label>Police Verification Certificate / ID Proof<input type="file" id="doc-police-id" accept="image/*,.pdf"></label>
            </div>
            <div style="display:flex;gap:10px;margin-top:14px;">
              <button type="button" data-ts-csp-click="backToAgencyDocumentStep1()" style="background:#636e72;color:white;flex:1;padding:13px;border:0;border-radius:8px;font-weight:800;cursor:pointer;">BACK</button>
              <button type="submit" id="agency-register-btn" style="background:#ff9f43;color:white;flex:1;padding:13px;border:0;border-radius:8px;font-weight:800;cursor:pointer;">REGISTER</button>
            </div>
          </div>
        </div>
        <button type="submit" id="auth-btn" style="background:#ff9f43;color:white;width:100%;padding:14px;border-radius:8px;font-weight:bold;cursor:pointer;border:none;margin-top:18px;font-size:16px;">${isLoginMode?"Login":"Register"}</button>
        </form>
        <p style="margin-top:18px;font-size:14px;color:#636e72;">${isLoginMode?"Don't have an account?":"Already have account?"} <span data-ts-csp-click="toggleMode()" style="color:#ff9f43;cursor:pointer;font-weight:bold;">${isLoginMode?"Create Account":"Login"}</span></p>
        <div id="status" style="margin-top:15px;font-size:13px;font-weight:bold;"></div>
      </div>`;
    const emailInput=document.getElementById('email'),agencyEmail=document.getElementById('agency-email');
    bindAuthFormControls();
    if(!isLoginMode && document.getElementById('role')) {
        try { localStorage.setItem('toursetu_google_signup_role',document.getElementById('role').value||'customer'); } catch(error) {}
    }
function bindAuthFormControls() {
    [['toggleLoginPassword','loginPassword'],['toggleRegisterPassword','registerPassword']].forEach(([buttonId,inputId]) => {
        const button=document.getElementById(buttonId), input=document.getElementById(inputId);
        if(!button||!input||button.dataset.authToggleBound==='true')return;
        button.dataset.authToggleBound='true';
        button.addEventListener('click',event=>{
            event.preventDefault();
            event.stopPropagation();
            const reveal=input.type==='password';
            input.type=reveal?'text':'password';
            button.setAttribute('aria-label',reveal?'Hide password':'Show password');
            button.setAttribute('aria-pressed',String(reveal));
            const eye=button.querySelector('i');
            if(eye){eye.classList.toggle('fa-eye',!reveal);eye.classList.toggle('fa-eye-slash',reveal);}
        });
    });
    const selectButton=document.getElementById('selectEmailBtn');
    if(selectButton && !isLoginMode && selectButton.dataset.googleOAuthBound!=='true'){
        selectButton.dataset.googleOAuthBound='true';
        selectButton.addEventListener('click',async event=>{
            event.preventDefault();
            event.stopPropagation();
            if(isLoginMode) return;
            const status=document.getElementById('status');
            const role=String(document.getElementById('role')?.value||'customer').toLowerCase();
            const allowedRoles=new Set(['customer','agency','hotel','driver']);
            if(!allowedRoles.has(role)){if(status)status.textContent='Please select a valid account type.';return;}
            try{
                // Persist role before leaving the page for Google's OAuth flow.
                localStorage.setItem('toursetu_google_signup_role',role);
                localStorage.setItem('toursetu_google_signup_started_at',String(Date.now()));
                selectButton.disabled=true;
                selectButton.textContent='Connecting to Google…';
                if(status)status.textContent='⏳ Redirecting to Google…';
                const client=getClient();
                if(!client)throw new Error('Supabase is not initialized. Please refresh and try again.');
                const {error}=await client.auth.signInWithOAuth({
                    provider:'google',
                    options:{
                        redirectTo:TOURSETU_AUTH_REDIRECT_URL,
                        queryParams:{prompt:'select_account'}
                    }
                });
                if(error)throw error;
                // Supabase normally navigates away. Restore the control if it does not.
                selectButton.disabled=false;
                selectButton.textContent='Continue with Google';
            }catch(error){
                console.error('Google sign-in failed:',error);
                if(status)status.textContent='❌ '+getReadableAuthError(error,'Google sign-in could not be started. Please try again.');
                selectButton.disabled=false;
                selectButton.textContent='Continue with Google';
            }
        });
    }
}
function initializeAuthFormControls(){bindAuthFormControls();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initializeAuthFormControls,{once:true});
else initializeAuthFormControls();


    if(emailInput&&agencyEmail){agencyEmail.value=emailInput.value;emailInput.addEventListener('input',()=>agencyEmail.value=emailInput.value);}
}
window.goToAgencyDocumentStep2=function(){
    const required=[['gst-no','GST Number'],['biz-reg','Business Registration No.'],['biz-phone','Phone / Contact No.'],['doc-gst','GST document/photo'],['doc-business-reg','Business Registration document/photo'],['doc-utdm-certificate','UTDM Registration Certificate'],['doc-pan','PAN Card'],['doc-aadhaar','Aadhaar Card'],['doc-cancelled-cheque','Cancelled Cheque / Bank Passbook']];
    for(const [id,label] of required){const el=document.getElementById(id);if(!el||(el.type==='file'?!el.files?.[0]:!el.value.trim())){document.getElementById('status').innerText='⚠️ Please provide: '+label;el?.focus();return;}}
    document.getElementById('agency-step-1').style.display='none';document.getElementById('agency-step-2').style.display='block';document.getElementById('status').innerText='';
};
window.backToAgencyDocumentStep1=function(){document.getElementById('agency-step-2').style.display='none';document.getElementById('agency-step-1').style.display='block';document.getElementById('status').innerText='';};
window.handleRegisterRoleChange=function(){const role=document.getElementById('role')?.value||'customer';try{localStorage.setItem('toursetu_google_signup_role',role);}catch(error){console.warn('Unable to persist selected signup role:',error);}if(role==='driver'&&!isLoginMode){window.location.replace('/driver/index.html');return;}window.toggleBusinessFields();};
window.toggleBusinessFields=function(){
    const role=document.getElementById('role')?.value;
    const businessFields=document.getElementById('business-fields');
    const agencyBasic=document.getElementById('agency-basic-fields');
    const hotelBasic=document.getElementById('hotel-basic-fields');
    const agencyStep1=document.getElementById('agency-step-1');
    const agencyStep2=document.getElementById('agency-step-2');
    const hotelDocs=document.getElementById('hotel-verification-fields');
    if(!businessFields)return;
    if(role==='agency'){
        businessFields.style.display='block';
        if(agencyBasic)agencyBasic.style.display='block';
        if(hotelBasic)hotelBasic.style.display='none';
        if(agencyStep1)agencyStep1.style.display='block';
        if(agencyStep2)agencyStep2.style.display='none';
        if(hotelDocs)hotelDocs.style.display='none';
        const agencyEmail=document.getElementById('agency-email');
        if(agencyEmail)agencyEmail.value=document.getElementById('email')?.value||'';
        const genericAuth=document.getElementById('auth-btn');
        if(genericAuth)genericAuth.style.display='none';
    }else if(role==='hotel'){
        businessFields.style.display='block';
        if(agencyBasic)agencyBasic.style.display='none';
        if(hotelBasic)hotelBasic.style.display='block';
        if(agencyStep1)agencyStep1.style.display='none';
        if(agencyStep2)agencyStep2.style.display='none';
        if(hotelDocs)hotelDocs.style.display='block';
        const genericAuth=document.getElementById('auth-btn');
        if(genericAuth)genericAuth.style.display='block';
    }else{
        businessFields.style.display='none';
        if(agencyBasic)agencyBasic.style.display='none';
        if(hotelBasic)hotelBasic.style.display='none';
        if(agencyStep1)agencyStep1.style.display='none';
        if(agencyStep2)agencyStep2.style.display='none';
        if(hotelDocs)hotelDocs.style.display='none';
        const genericAuth=document.getElementById('auth-btn');
        if(genericAuth)genericAuth.style.display='block';
    }
};
async function handleForgotPassword() {
    const status = document.getElementById('status');
    const email = document.getElementById('email')?.value.trim();
    if (!email) {
        if (status) status.innerHTML = '<div style="background:#fff4e6;padding:12px;border-radius:10px;border:1px solid #ffd8a8;color:#b45309;text-align:left;">⚠️ Please enter your email address first.</div>';
        document.getElementById('email')?.focus();
        return;
    }
    const client = getClient();
    if (!client) { if (status) status.innerText = '❌ Supabase not initialized'; return; }
    if (status) status.innerText = '⏳ Sending password reset email...';
    try {
        const redirectTo = 'https://toursetu.in/signin';
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        if (status) status.innerHTML = '<div style="background:#eafaf1;padding:14px;border-radius:10px;border:1px solid #b7ebc6;color:#1e7e34;text-align:left;"><strong>📩 Password reset email sent</strong><br>If an account exists for <b>'+window.TourSetuDOM.escapeHTML(email)+'</b>, a password reset link has been sent. Please check your inbox.</div>';
    } catch (err) {
        console.error('Password reset request error:', err);
        if (status) status.textContent = '❌ ' + getReadableAuthError(err, 'Could not send password reset email. Please try again.');
    }
}

function renderPasswordResetUI() {
    const app = document.getElementById('app');
    if (!app) return;
    app.innerHTML = `
      <div class="card" style="max-width:520px;margin:50px auto;padding:32px;background:white;text-align:center;box-shadow:0 10px 25px rgba(0,0,0,.1);border-radius:15px;font-family:Inter,sans-serif;">
        <h1 style="color:#ff9f43;margin-bottom:8px;">TourSetu</h1>
        <h2 style="margin-bottom:8px;">Set Your New Password</h2>
        <p style="color:#636e72;font-size:13px;line-height:1.5;">Choose a new password for your TourSetu account, then sign in normally with it.</p>
        <form id="passwordResetForm" method="post" action="/signin" autocomplete="on" data-ts-csp-submit="handlePasswordUpdate()">
        <input type="password" id="new-password" name="new-password" placeholder="New Password" autocomplete="new-password" minlength="8" required aria-label="New Password" style="width:100%;padding:12px;margin:8px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;">
        <input type="password" id="confirm-new-password" name="confirm-password" placeholder="Confirm New Password" autocomplete="new-password" minlength="8" required aria-label="Confirm New Password" style="width:100%;padding:12px;margin:8px 0;border:1px solid #ddd;border-radius:8px;box-sizing:border-box;">
        <button type="submit" style="background:#ff9f43;color:white;width:100%;padding:14px;border-radius:8px;font-weight:bold;cursor:pointer;border:none;margin-top:12px;font-size:16px;">Set New Password</button>
        </form>
        <button type="button" data-ts-csp-click="clearAuthRecoveryUrl();isLoginMode=true;renderAuthUI();" style="background:#f1f2f6;color:#2d3436;width:100%;padding:12px;border-radius:8px;font-weight:700;cursor:pointer;border:none;margin-top:10px;">Back to Login</button>
        <div id="status" style="margin-top:15px;font-size:13px;font-weight:bold;"></div>
      </div>`;
}

async function handlePasswordUpdate() {
    const status = document.getElementById('status');
    const newPassword = document.getElementById('new-password')?.value || '';
    const confirmPassword = document.getElementById('confirm-new-password')?.value || '';
    if (newPassword.trim().length < 8) { if (status) status.innerText = '⚠️ Password must be at least 8 characters.'; return; }
    if (newPassword !== confirmPassword) { if (status) status.innerText = '⚠️ New password and confirm password do not match.'; return; }

    const client = getClient();
    if (!client) { if (status) status.innerText = '❌ Supabase not initialized'; return; }
    const button = document.querySelector('#passwordResetForm button[type="submit"]');
    if (button) button.disabled = true;
    if (status) status.innerText = '⏳ Updating password...';

    try {
        const { error } = await client.auth.updateUser({ password: newPassword });
        if (error) throw error;
        const recoveryEmail = (await client.auth.getUser()).data?.user?.email || '';
        await client.auth.signOut();
        clearAuthRecoveryUrl();
        isLoginMode = true;
        renderAuthUI();
        const loginEmail = document.getElementById('email');
        if (loginEmail && recoveryEmail) loginEmail.value = recoveryEmail;
        const loginStatus = document.getElementById('status');
        if (loginStatus) loginStatus.innerHTML = '<div style="background:#eafaf1;padding:14px;border-radius:10px;border:1px solid #b7ebc6;color:#1e7e34;text-align:left;"><strong>✅ Password updated successfully.</strong><br>Your account password is now the new password you just set. Please login with it.</div>';
    } catch (err) {
        console.error('Password update error:', err);
        const message = String(err?.message || '');
        if (status) {
            status.innerText = /session|token|expired|invalid/i.test(message)
                ? '❌ This password-reset link is invalid or has expired. Please return to Login and request a new reset email.'
                : '❌ ' + (message || 'Could not update password.');
        }
        if (button) button.disabled = false;
    }
}

async function resendConfirmationEmail(email) {
    const client = getClient();
    if (!client || !email) throw new Error('Please enter your email address.');
    const redirectTo = TOURSETU_AUTH_REDIRECT_URL;
    const { error } = await client.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: redirectTo }
    });
    if (error) throw error;
}

async function resendConfirmationFromLogin() {
    const email = document.getElementById('email')?.value.trim();
    const status = document.getElementById('status');
    try {
        await resendConfirmationEmail(email);
        if (status) status.innerText = '✅ Confirmation email sent again. Please check your inbox.';
    } catch (e) {
        if (status) status.textContent = '❌ ' + getReadableAuthError(e, 'Could not resend the confirmation email. Please try again.');
    }
}

/* =========================================
   5. AUTHENTICATION + AGENCY KYC
   ========================================= */
const AGENCY_KYC_BUCKET='agency-verification-documents';
const AGENCY_KYC_FILES={gst_document_path:'doc-gst',business_reg_document_path:'doc-business-reg',utdb_registration_certificate_path:'doc-utdm-certificate',pan_card_path:'doc-pan',aadhaar_card_path:'doc-aadhaar',cancelled_cheque_or_bank_passbook_path:'doc-cancelled-cheque',commercial_rc_path:'doc-commercial-rc',aitp_commercial_permit_path:'doc-aitp-permit',vehicle_insurance_path:'doc-vehicle-insurance',fitness_certificate_path:'doc-fitness',commercial_driving_license_path:'doc-commercial-license',police_verification_id_proof_path:'doc-police-id'};
function getSelectedAgencyDocuments(){const files={};for(const [dbField,inputId] of Object.entries(AGENCY_KYC_FILES)){const input=document.getElementById(inputId);files[dbField]=input?.files?.[0]||null;}return files;}
const KYC_MAX_FILE_BYTES = 10 * 1024 * 1024;
const IMAGE_MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_DOCUMENT_TYPES = Object.freeze({
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
});
const ALLOWED_IMAGE_TYPES = Object.freeze({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
});

async function readFileSignature(file, byteCount = 12) {
    const buffer = await file.slice(0, byteCount).arrayBuffer();
    return new Uint8Array(buffer);
}

function hasBytes(bytes, expected) {
    if (bytes.length < expected.length) return false;
    return expected.every((value, index) => bytes[index] === value);
}

async function validateUploadedFile(file, label, allowedTypes, maxBytes) {
    if (!file) return label + ' is required.';
    if (!Number.isFinite(file.size) || file.size <= 0) return label + ' is empty or invalid.';
    if (file.size > maxBytes) return label + ' must be ' + Math.round(maxBytes / (1024 * 1024)) + ' MB or smaller.';
    const type = String(file.type || '').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(allowedTypes, type)) {
        return label + ' must be a PDF, JPG/JPEG, PNG, or WEBP file.';
    }

    const bytes = await readFileSignature(file);
    let signatureValid = false;
    if (type === 'image/jpeg') {
        signatureValid = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    } else if (type === 'image/png') {
        signatureValid = hasBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    } else if (type === 'image/webp') {
        const ascii = new TextDecoder().decode(bytes);
        signatureValid = ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
    } else if (type === 'application/pdf') {
        const ascii = new TextDecoder().decode(bytes);
        signatureValid = ascii.startsWith('%PDF-');
    }

    if (!signatureValid) return label + ' content does not match its declared file type.';
    return '';
}

function safeFileExtension(file) {
    return ALLOWED_DOCUMENT_TYPES[String(file?.type || '').toLowerCase()] || null;
}

async function validateAgencyDocuments(files) {
    const labels = {
        gst_document_path: 'GST Number document/photo',
        business_reg_document_path: 'Business Registration document/photo',
        utdb_registration_certificate_path: 'UTDM Registration Certificate',
        pan_card_path: 'PAN Card',
        aadhaar_card_path: 'Aadhaar Card',
        cancelled_cheque_or_bank_passbook_path: 'Cancelled Cheque / Bank Passbook',
        commercial_rc_path: 'Commercial RC',
        aitp_commercial_permit_path: 'AITP / Commercial Permit',
        vehicle_insurance_path: 'Vehicle Insurance',
        fitness_certificate_path: 'Vehicle Fitness Certificate',
        commercial_driving_license_path: 'Commercial Driving License',
        police_verification_id_proof_path: 'Police Verification Certificate / ID Proof'
    };
    for (const [key, label] of Object.entries(labels)) {
        const error = await validateUploadedFile(files[key], label, ALLOWED_DOCUMENT_TYPES, KYC_MAX_FILE_BYTES);
        if (error) return error;
    }
    return '';
}

async function uploadAgencyDocuments(userId, files) {
    const bucket = getClient().storage.from(AGENCY_KYC_BUCKET);
    const uploadedPaths = {};
    for (const [dbField, file] of Object.entries(files)) {
        const extension = safeFileExtension(file);
        if (!extension) throw new Error('Unsupported file type for ' + dbField + '.');
        const path = userId + '/' + dbField.replace(/_path$/, '') + '-' + crypto.randomUUID() + '.' + extension;
        const { data, error } = await bucket.upload(path, file, {
            cacheControl: '3600',
            upsert: false,
            contentType: file.type
        });
        if (error) throw new Error('Upload failed for ' + dbField + '. Please try again.');
        uploadedPaths[dbField] = data.path;
    }
    return uploadedPaths;
}
async function getAgencyVerification(userId) {
    if (!userId) return null;
    const client = getClient();
    const [requestResult, profileResult, agencyProfileResult] = await Promise.all([
        client.from('agency_verification_requests')
            .select('id,user_id,status,denial_reason,email,gst_no,business_reg_no,phone,created_at,updated_at')
            .eq('user_id', userId).maybeSingle(),
        client.from('profiles')
            .select('approval_status,is_approved')
            .eq('id', userId).maybeSingle(),
        client.from('agency_profiles')
            .select('is_verified')
            .eq('id', userId).maybeSingle()
    ]);
    const error = requestResult.error || profileResult.error || agencyProfileResult.error;
    if (error) throw error;

    const requestStatus = String(requestResult.data?.status || '').trim().toLowerCase();
    const profileStatus = String(profileResult.data?.approval_status || '').trim().toLowerCase();
    const denied = ['denied', 'rejected'].includes(requestStatus) ||
        ['denied', 'rejected'].includes(profileStatus);
    const approved = !denied && (
        requestStatus === 'approved' ||
        profileStatus === 'approved' ||
        profileResult.data?.is_approved === true ||
        agencyProfileResult.data?.is_verified === true
    );
    const status = denied ? 'denied' : approved ? 'approved' : 'pending';
    return {
        ...(requestResult.data || {}),
        status,
        is_verified: agencyProfileResult.data?.is_verified === true,
        is_approved: profileResult.data?.is_approved === true,
        approval_status: profileStatus || null
    };
}

function applyAgencyVerificationBadge(status) {
    const badge = document.getElementById('agency-verification-status');
    if (!badge) return;
    const normalized = String(status || 'pending').toLowerCase();
    const config = normalized === 'approved'
        ? { label: '✅ Approved', background: '#e8f8ef', color: '#18794e' }
        : normalized === 'denied' || normalized === 'rejected'
            ? { label: '❌ Denied', background: '#fdecec', color: '#b42318' }
            : { label: '⏳ Pending Approval', background: '#fff4d6', color: '#946200' };
    badge.textContent = config.label;
    badge.style.background = config.background;
    badge.style.color = config.color;
    badge.setAttribute('aria-live', 'polite');
}

window.startAgencyVerificationRealtime = function(user) {
    if (!user?.id) return;
    const client = getClient();
    if (!client) return;
    if (window.__toursetuAgencyVerificationChannel) {
        client.removeChannel(window.__toursetuAgencyVerificationChannel);
    }
    const refresh = async () => {
        try {
            const verification = await getAgencyVerification(user.id);
            window.currentAgencyVerificationStatus = verification?.status || 'pending';
            applyAgencyVerificationBadge(window.currentAgencyVerificationStatus);
        } catch (error) {
            console.warn('Agency verification status refresh failed:', error);
        }
    };
    window.__toursetuAgencyVerificationChannel = client
        .channel('agency-verification-status-' + user.id)
        .on('postgres_changes', {
            event: '*', schema: 'public', table: 'agency_verification_requests',
            filter: 'user_id=eq.' + user.id
        }, refresh)
        .on('postgres_changes', {
            event: '*', schema: 'public', table: 'agency_profiles',
            filter: 'id=eq.' + user.id
        }, refresh)
        .on('postgres_changes', {
            event: '*', schema: 'public', table: 'profiles',
            filter: 'id=eq.' + user.id
        }, refresh)
        .subscribe();
};
async function submitAgencyKYC(user){const files=getSelectedAgencyDocuments(),validationError=await validateAgencyDocuments(files);if(validationError)throw new Error(validationError);const client=getClient();const {data:existing,error:existingError}=await client.from('agency_verification_requests').select('id,status').eq('user_id',user.id).maybeSingle();if(existingError)throw existingError;if(!existing)throw new Error('Agency verification request was not created. Please try registration again.');if(existing.status!=='pending')throw new Error('This agency verification request is already '+existing.status+'.');const paths=await uploadAgencyDocuments(user.id,files);const {error:saveError}=await client.rpc('save_agency_verification_documents',{p_gst_document_path:paths.gst_document_path,p_business_reg_document_path:paths.business_reg_document_path,p_utdb_registration_certificate_path:paths.utdb_registration_certificate_path,p_pan_card_path:paths.pan_card_path,p_aadhaar_card_path:paths.aadhaar_card_path,p_cancelled_cheque_or_bank_passbook_path:paths.cancelled_cheque_or_bank_passbook_path,p_commercial_rc_path:paths.commercial_rc_path,p_aitp_commercial_permit_path:paths.aitp_commercial_permit_path,p_vehicle_insurance_path:paths.vehicle_insurance_path,p_fitness_certificate_path:paths.fitness_certificate_path,p_commercial_driving_license_path:paths.commercial_driving_license_path,p_police_verification_id_proof_path:paths.police_verification_id_proof_path});if(saveError)throw saveError;}
const HOTEL_KYC_BUCKET='hotel-verification-documents';
const HOTEL_KYC_FILES={uttarakhand_tourism_utbm_registration_path:'hotel-doc-uttarakhand-registration',trade_license_local_authority_license_path:'hotel-doc-trade-license',gst_certificate_msme_udyam_path:'hotel-doc-gst-udyam',fire_safety_noc_path:'hotel-doc-fire-noc',police_noc_path:'hotel-doc-police-noc'};
function getSelectedHotelDocuments(){const files={};for(const [dbField,inputId] of Object.entries(HOTEL_KYC_FILES)){const input=document.getElementById(inputId);files[dbField]=input?.files?.[0]||null;}return files;}
async function validateHotelDocuments(files) {
    const labels = {
        uttarakhand_tourism_utbm_registration_path: 'Uttarakhand Tourism / UTBM Hotel Registration',
        trade_license_local_authority_license_path: 'Trade License / Local Authority License',
        gst_certificate_msme_udyam_path: 'GST Certificate / MSME Udyam',
        fire_safety_noc_path: 'Fire Safety NOC',
        police_noc_path: 'Police NOC'
    };
    for (const [key, label] of Object.entries(labels)) {
        if (!files[key]) continue;
        const error = await validateUploadedFile(files[key], label, ALLOWED_DOCUMENT_TYPES, KYC_MAX_FILE_BYTES);
        if (error) return error;
    }
    return '';
}

async function uploadHotelDocuments(userId, files) {
    const bucket = getClient().storage.from(HOTEL_KYC_BUCKET);
    const uploadedPaths = {};
    for (const [dbField, file] of Object.entries(files)) {
        if (!file) continue;
        const extension = safeFileExtension(file);
        if (!extension) throw new Error('Unsupported file type for ' + dbField + '.');
        const path = userId + '/' + dbField.replace(/_path$/, '') + '-' + crypto.randomUUID() + '.' + extension;
        const { data, error } = await bucket.upload(path, file, {
            cacheControl: '3600',
            upsert: false,
            contentType: file.type
        });
        if (error) throw new Error('Upload failed for ' + dbField + '. Please try again.');
        uploadedPaths[dbField] = data.path;
    }
    return uploadedPaths;
}
async function getHotelVerification(userId){const {data,error}=await getClient().from('hotel_verification_requests').select('id,status,denial_reason,email,phone,created_at,updated_at').eq('user_id',userId).maybeSingle();if(error)throw error;return data;}
async function submitHotelKYC(user){const files=getSelectedHotelDocuments(),validationError=await validateHotelDocuments(files);if(validationError)throw new Error(validationError);const client=getClient();const {error:ensureError}=await client.rpc('ensure_my_hotel_verification_request');if(ensureError)throw ensureError;const paths=await uploadHotelDocuments(user.id,files);if(Object.keys(paths).length===0)return;const {error:saveError}=await client.rpc('save_hotel_verification_documents',{p_uttarakhand_tourism_utbm_registration_path:paths.uttarakhand_tourism_utbm_registration_path||null,p_trade_license_local_authority_license_path:paths.trade_license_local_authority_license_path||null,p_gst_certificate_msme_udyam_path:paths.gst_certificate_msme_udyam_path||null,p_fire_safety_noc_path:paths.fire_safety_noc_path||null,p_police_noc_path:paths.police_noc_path||null});if(saveError)throw saveError;}
// Convert Supabase Auth errors and non-Error rejection payloads into a useful message.
function getReadableAuthError(error, fallback = 'Something went wrong. Please try again.') {
    if (typeof error === 'string' && error.trim()) return error.trim();
    if (error instanceof Error && error.message?.trim()) return error.message.trim();
    if (error && typeof error === 'object') {
        const candidates = [error.message, error.error_description, error.msg, error.details, error.hint];
        const message = candidates.find(value => typeof value === 'string' && value.trim());
        if (message) return message.trim();
        const code = typeof error.code === 'string' && error.code.trim() ? error.code.trim() : '';
        const statusCode = Number.isFinite(error.status) ? String(error.status) : '';
        const contextMessage = error.context?.message || error.cause?.message;
        if (typeof contextMessage === 'string' && contextMessage.trim()) return contextMessage.trim();
        if (code || statusCode) return code && statusCode ? code + ' (HTTP ' + statusCode + ')' : (code || 'HTTP ' + statusCode);
        try {
            const serialized = JSON.stringify(error);
            if (serialized && serialized !== '{}' && serialized !== '[]') return serialized;
        } catch (_) { /* Use the safe fallback for circular or unserializable values. */ }
    }
    return fallback;
}

async function handleAuth(){
    const status=document.getElementById('status'),role=document.getElementById('role')?.value||'customer',btn=document.getElementById('agency-register-btn')||document.getElementById('auth-btn'),email=document.getElementById('email')?.value.trim(),password=document.getElementById(isLoginMode?'loginPassword':'registerPassword')?.value||'';
    if(!email||!password){if(status)status.innerText='⚠️ Please enter email and password';return;}
    const client=getClient();if(!client){if(status)status.innerText='❌ Supabase not initialized';return;}
    if(!isLoginMode&&role==='agency'){
        const phone=document.getElementById('biz-phone')?.value.trim(),gst=document.getElementById('gst-no')?.value.trim(),regNo=document.getElementById('biz-reg')?.value.trim(),step2=document.getElementById('agency-step-2');
        if(!phone||!gst||!regNo){if(status)status.innerText='⚠️ Please fill Email, Phone, GST Number and Business Registration No.';return;}
        if(step2&&step2.style.display==='none'){if(status)status.innerText='⚠️ Click NEXT and complete all vehicle documents first.';return;}
    }
    if(btn)btn.disabled=true;if(status)status.innerText='⏳ Processing...';
    try{
        if(isLoginMode){
            const {data,error}=await client.auth.signInWithPassword({email,password});
            if(error){
                const msg=String(error.message||'');
                if(/email not confirmed/i.test(msg)||/email.*confirm/i.test(msg)){
                    if(status)status.innerHTML='<div style="background:#fff4e6;padding:14px;border-radius:10px;border:1px solid #ffd8a8;color:#b45309;text-align:left;"><strong>✉️ Email confirmation required</strong><br>Please confirm <b>'+window.TourSetuDOM.escapeHTML(email)+'</b> using the link sent by TourSetu, then login again.<br><button type="button" data-ts-csp-click="resendConfirmationFromLogin()" style="margin-top:10px;background:#ff9f43;color:white;border:0;border-radius:7px;padding:9px 12px;font-weight:700;cursor:pointer;">Resend Confirmation Email</button></div>';
                    return;
                }
                throw error;
            }
            await routeAuthenticatedUser(data.user);return;
        }
        const pendingReferralCode=(()=>{try{return (localStorage.getItem(REFERRAL_STORAGE_KEY)||'').trim();}catch(_){return '';}})();const metadata={role,is_approved:role==='customer',...(pendingReferralCode?{referral_code:pendingReferralCode}:{})};
        if(role==='agency'){metadata.gst=document.getElementById('gst-no')?.value.trim()||'';metadata.reg_no=document.getElementById('biz-reg')?.value.trim()||'';metadata.phone=document.getElementById('biz-phone')?.value.trim()||'';metadata.license='';}
        else if(role==='hotel'){metadata.phone=document.getElementById('hotel-phone')?.value.trim()||'';metadata.business_name='';metadata.gst='';metadata.reg_no='';metadata.license='';}
        const redirectUrl=TOURSETU_AUTH_REDIRECT_URL;
        const {data,error}=await client.auth.signUp({email,password,options:{data:metadata,emailRedirectTo:redirectUrl}});if(error)throw error;if(!data?.user)throw new Error('Account could not be created.');if(data.session)await recordReferralLogin();
        if(role==='agency'){
            if(!data.session){if(status)status.innerHTML='<div style="background:#fff4e6;padding:15px;border-radius:10px;border:1px solid #ffd8a8;color:#d9480f;text-align:left;"><strong>✉️ Email confirmation required</strong><br>Verification link aapke email par bhej diya gaya hai. Kripya email check karke account verify karein. Please confirm <b>'+window.TourSetuDOM.escapeHTML(email)+'</b>, then login once to complete the KYC upload.<br><br><small>The agency request is already created in Supabase with <b>pending</b> status.</small></div>';return;}
            await submitAgencyKYC(data.user);if(status)status.innerText='✅ Registration submitted. Opening your Agency Dashboard...';await routeAuthenticatedUser(data.user);return;
        }
        if(role==='hotel'){
            if(!data.session){
                if(status)status.innerHTML='<div style="background:#fff4e6;padding:15px;border-radius:10px;border:1px solid #ffd8a8;color:#d9480f;text-align:left;"><strong>✉️ Email confirmation required</strong><br>Verification link aapke email par bhej diya gaya hai. Kripya email check karke account verify karein. The Hotel Dashboard will open after you confirm <b>'+window.TourSetuDOM.escapeHTML(email)+'</b> and login.<br><br><small>Your hotel verification request is already saved as <b>pending</b>. The documents are optional.</small></div>';
                return;
            }
            await submitHotelKYC(data.user);
            if(status)status.innerText='✅ Hotel account created. Opening your Hotel Dashboard...';
            await routeAuthenticatedUser(data.user);
            return;
        }
        if(data?.session)await routeAuthenticatedUser(data.user);else if(status)status.innerHTML='<div style="background:#fff4e6;padding:15px;border-radius:10px;border:1px solid #ffd8a8;color:#d9480f;text-align:left;"><strong>✉️ Email confirmation required</strong><br>Verification link aapke email par bhej diya gaya hai. Kripya email check karke account verify karein.<br><br><small>We sent the link to <b>'+window.TourSetuDOM.escapeHTML(email)+'</b>. After verification, return here and log in.</small></div>';
    }catch(err){console.error('Auth/KYC error:',err);if(status)status.textContent='❌ '+getReadableAuthError(err,'Signup/login failed. Please check your connection and try again.');}
    finally{if(btn)btn.disabled=false;}
}
/* =========================================
   6. CUSTOMER HOMEPAGE & BOOKING SYSTEM
   ========================================= */

async function renderCustomerHomepage(user, options = {}) {
    user = user || window.currentTourSetuUser;
    if (!options.skipTermsCheck) {
        const accepted = await ensureCustomerTermsAccepted(user);
        if (!accepted) return;
    }
    if (!options.skipPrivacyCheck) {
        const privacyAccepted = await ensureCustomerPrivacyAccepted(user);
        if (!privacyAccepted) return;
    }
    const app = document.getElementById('app');
    app.style.maxWidth = "100%";
    window.mountDashboardUtilityMenu('customer');
    
    // Customer search and agency package forms share the complete state/city master.
    const stateOptions = '<option value="Uttarakhand" selected>Uttarakhand</option>';

    const destOptions = [...tourDestinations].map(d => String(d).trim()).filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).map(d => 
        `<option value="${d}">${d}</option>`
    ).join('');

    app.innerHTML = `
        <div style="font-family:'Inter', sans-serif; background:#f4f7f6; min-height:100vh; margin:-20px;">
            <div style="background: linear-gradient(rgba(0,0,0,0.6), rgba(0,0,0,0.6)), url('https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1600&q=80');
                    height:auto; min-height:480px; background-size:cover; background-position:center; display:flex; flex-direction:column; justify-content:center; align-items:center; color:white; padding:30px 20px;">
                <h1 style="font-size:2.8rem; margin-bottom:10px; text-align:center;">Find Your Perfect Match</h1>
                <p style="font-size:1.1rem; margin-bottom:25px; opacity:0.9;">Direct connections with verified local travel agencies & registered hotels</p>
                
                <div class="card" style="background:white; padding:25px; border-radius:20px; width:95%; max-width:1000px; box-shadow: 0 20px 40px rgba(0,0,0,0.3);">
                  
                  <!-- SEARCH TYPE SELECTION BOX (AGENCY vs HOTEL) -->
                  <div style="margin-bottom:20px; background:#f8f9fa; padding:12px 20px; border-radius:12px; border:2px solid #ff9f43; display:flex; align-items:center; gap:15px; justify-content:space-between; flex-wrap:wrap;">
                      <label style="color:#2d3436; font-weight:bold; font-size:14px; display:flex; align-items:center; gap:6px;">
                          🔍 <span>SELECT SEARCH TYPE:</span>
                      </label>
                      <div style="display:flex; gap:20px;">
                          <label style="cursor:pointer; font-weight:bold; color:#2d3436; font-size:15px; display:flex; align-items:center; gap:6px;">
                              <input type="radio" name="search-type" value="agency" checked style="accent-color:#ff9f43; width:18px; height:18px; cursor:pointer;"> 
                              🎒 Agency Packages
                          </label>
                          <label style="cursor:pointer; font-weight:bold; color:#2d3436; font-size:15px; display:flex; align-items:center; gap:6px;">
                              <input type="radio" name="search-type" value="hotel" style="accent-color:#ff9f43; width:18px; height:18px; cursor:pointer;"> 
                              🏨 Registered Hotels
                          </label>
                          <label style="cursor:pointer; font-weight:bold; color:#2d3436; font-size:15px; display:flex; align-items:center; gap:6px;">
                              <input type="radio" name="search-type" value="taxi" style="accent-color:#ff9f43; width:18px; height:18px; cursor:pointer;">
                              🚕 Independent Taxis
                          </label>
                      </div>
                  </div>

                  <!-- AGENCY FILTERS CONTAINER -->
                  <div id="agency-filter-box" style="display:flex; gap:15px; flex-wrap:wrap;">
                      <div style="flex:1; min-width:200px; text-align:left;">
                          <label style="color:#636e72; font-weight:bold; font-size:12px; letter-spacing:1px;">SELECT STATE</label>
                          <select id="search-state" style="border: 2px solid #eee; margin-top:8px; width:100%; height:45px; border-radius:8px; padding:0 10px;">
                             <option value="">Select State</option>
                             ${stateOptions}
                          </select>
                       </div>
                       <div style="flex:1; min-width:200px; text-align:left;">
                          <label style="color:#636e72; font-weight:bold; font-size:12px; letter-spacing:1px;">SELECT CITY</label>
                          <select id="search-start" style="border: 2px solid #eee; margin-top:8px; width:100%; height:45px; border-radius:8px; padding:0 10px;">
                             <option value="">Select City First</option>
                          </select>
                       </div>
                      <div style="flex:1; min-width:250px; text-align:left;">
                          <label style="color:#636e72; font-weight:bold; font-size:12px; letter-spacing:1px;">TOUR DESTINATION</label>
                          <select id="search-dest" style="border: 2px solid #eee; margin-top:8px; width:100%; height:45px; border-radius:8px; padding:0 10px;">
                              <option value="">Select Destination</option>
                              ${destOptions}
                          </select>
                      </div>
                      <button type="button" data-action="search-agencies" style="background:#ff9f43; color:white; border:none; padding:0 35px; border-radius:12px; font-weight:bold; cursor:pointer; height:48px; margin-top:22px; font-size:15px;">FIND AGENCIES</button>
                  </div>

              </div>
            </div>

            <div style="max-width:1200px; margin:auto; padding:40px 20px;">
               <div style="display:flex; justify-content:space-between; align-items:end; margin-bottom:30px; border-bottom:2px solid #eee; padding-bottom:15px; flex-wrap:wrap; gap:15px;">
                  <div>
                      <h2 id="result-title" style="margin:0; color:#2d3436; font-size:2rem;">Popular Packages</h2>
                      <p id="result-subtitle" style="color:#636e72; margin-top:5px;">Explore tours from all over India</p>
                  </div>
                  <div class="customer-dashboard-header-actions" style="display:flex; gap:10px; align-items:center; justify-content:flex-end; flex-wrap:wrap; min-width:0; max-width:100%;">
                    <button type="button" data-action="customer-requests" style="background:#3498db; color:white; padding:10px 20px; border-radius:10px; font-weight:bold; cursor:pointer; border:none;">My Requests</button>
                    <button type="button" data-action="customer-logout" style="background:#f1f2f6; color:#ff7675; width:auto; padding:10px 20px; border-radius:10px; font-weight:bold; cursor:pointer; border:none;">Logout</button>
                    <button type="button" data-action="customer-deactivate" style="background:#ff7675; color:white; width:auto; padding:10px 20px; border-radius:10px; font-weight:bold; cursor:pointer; border:none;">Deactivate Account</button>
                  </div>
              </div>
               <div id="customer-pkg-list" style="display:grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap:25px;"></div>
            </div>
        </div>

        <div id="detail-modal" class="modal-overlay" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:9999; justify-content:center; align-items:flex-start; overflow-y:auto; padding:40px 20px;">
            <div class="modal-content card" style="background:white; width:100%; max-width:750px; padding:30px; border-radius:20px; position:relative; margin-bottom: 50px;">
                <div id="detail-view-body"></div>
           </div>
        </div>
    `;
    // Customer dashboard controls use external-JS listeners only (CSP script-src-attr 'none').
    const searchTypeRadios = app.querySelectorAll('input[name="search-type"]');
    searchTypeRadios.forEach(radio => radio.addEventListener('change', () => {
        window.activeCustomerSearchType = radio.value;
        window.toggleCustomerSearchType();
    }));
    const stateSelect = app.querySelector('#search-state');
    stateSelect?.addEventListener('change', () => window.updateCityDropdown());
    app.querySelector('[data-action="customer-requests"]')?.addEventListener('click', async (event) => {
        event.preventDefault();
        const selected = app.querySelector('input[name="search-type"]:checked')?.value || 'agency';
        window.activeCustomerSearchType = selected;
        window.customerRequestsViewActive = true;
        const button = app.querySelector('[data-action="customer-requests"]');
        if (button) { button.disabled = true; button.textContent = 'LOADING REQUESTS...'; }
        try {
            if (typeof window.renderCustomerRequests !== 'function') throw new Error('Customer requests view is not available. Please refresh and try again.');
            await window.renderCustomerRequests();
        } catch (error) {
            console.error('Customer requests view failed:', error);
            const container = document.getElementById('customer-pkg-list');
            if (container) {
                container.replaceChildren();
                const message = document.createElement('p');
                message.textContent = error?.message || 'Unable to load your requests. Please try again.';
                message.style.cssText = 'grid-column:1/-1;text-align:center;padding:30px;color:#b42318;';
                container.appendChild(message);
            }
        } finally {
            if (button) { button.disabled = false; button.textContent = 'My Requests'; }
        }
    });
    app.querySelector('[data-action="customer-logout"]')?.addEventListener('click', () => window.confirmCustomerLogout());
    app.querySelector('[data-action="customer-deactivate"]')?.addEventListener('click', () => window.triggerDeactivateModalPopup());

    // Populate the city list immediately for the fixed Uttarakhand state.
    if (typeof window.updateCityDropdown === 'function') window.updateCityDropdown();
    window.activeCustomerSearchType = app.querySelector('input[name="search-type"]:checked')?.value || 'agency';
    window.toggleCustomerSearchType();
}

/**
 * Dynamic Switch Logic (Agency vs Hotel)
 */
window.toggleCustomerSearchType = function() {
    window.customerRequestsViewActive = false;
    const customerList = document.getElementById('customer-pkg-list');
    if (customerList) customerList.dataset.view = 'packages';
    const selectedType = window.activeCustomerSearchType || document.querySelector('input[name="search-type"]:checked')?.value || 'agency';
    const filterBox = document.getElementById('agency-filter-box');
    const resultTitle = document.getElementById('result-title');
    const resultSubtitle = document.getElementById('result-subtitle');
    const button = document.querySelector('#agency-filter-box button[data-action="search-agencies"]');
    const city = document.getElementById('search-start')?.value || '';
    const state = document.getElementById('search-state')?.value || '';
    const destination = document.getElementById('search-dest')?.value || '';

    // One persistent search engine serves every marketplace tab.
    if (filterBox) filterBox.style.display = 'flex';

    if (selectedType === 'hotel') {
        if (button) button.textContent = 'FIND HOTELS';
        if (resultTitle) resultTitle.innerText = 'Registered Hotels';
        if (resultSubtitle) resultSubtitle.innerText = 'Search registered hotel rooms by city; nearby cities appear when the selected city has no inventory.';
        void loadCustomerHotelPackages(city, state, destination);
    } else if (selectedType === 'taxi') {
        if (button) button.textContent = 'FIND TAXIS';
        if (resultTitle) resultTitle.innerText = 'Independent Taxi Listings';
        if (resultSubtitle) resultSubtitle.innerText = 'Book directly with independent taxi drivers';
        void loadCustomerTaxiListings(city, destination, state);
    } else {
        if (button) button.textContent = 'FIND AGENCIES';
        if (resultTitle) resultTitle.innerText = 'Popular Packages';
        if (resultSubtitle) resultSubtitle.innerText = 'Explore tours from all over India';
        void loadAllPackages();
    }
};

/**
/* =========================================
   Fetch & Render Registered Hotels Stock (Same Detailed View as Agency Dashboard)
   ========================================= */
window.loadCustomerHotelPackages = async function() {
    const selectedCity = String(arguments[0] || '').trim();
    const selectedState = String(arguments[1] || '').trim();
    const destinationFilter = String(arguments[2] || '').trim();
    const container = document.getElementById('customer-pkg-list');
    if (!container) return;

    const setMessage = (title, message, color) => {
        container.replaceChildren();
        const wrap = document.createElement('div');
        wrap.style.cssText = 'grid-column:1/-1;text-align:center;padding:50px;';
        const heading = document.createElement('h3');
        heading.textContent = title;
        if (color) heading.style.color = color;
        wrap.appendChild(heading);
        if (message) {
            const p = document.createElement('p');
            p.textContent = message;
            p.style.color = '#636e72';
            wrap.appendChild(p);
        }
        container.appendChild(wrap);
    };

    setMessage('Loading Registered Hotels Inventory...', '');

    try {
        const client = getClient();
        const { data, error } = await client
            .from('public_hotel_inventory')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) throw error;

        const inventory = Array.isArray(data) ? data : [];
        const hotelIds = [...new Set(inventory.map(item => item.hotel_id).filter(Boolean))];
        let hotelMetaById = new Map();
        if (hotelIds.length) {
            const { data: hotelMeta, error: hotelMetaError } = await client
                .from('hotels')
                .select('hotel_id,city,nearest_temple')
                .in('hotel_id', hotelIds);
            if (hotelMetaError) throw hotelMetaError;
            hotelMetaById = new Map((hotelMeta || []).map(hotel => [String(hotel.hotel_id), hotel]));
        }
        const enrichedInventory = inventory.map(item => ({
            ...item,
            hotels: hotelMetaById.get(String(item.hotel_id || '')) || item.hotels || {}
        }));
        const normalizedCity = normalizeMatchCity(selectedCity);
        const normalizedDestination = normalizeMatchCity(destinationFilter || '');
        const resolvedState = selectedState || getCityState(selectedCity);
        const destinationMatches = item => {
            if (!normalizedDestination) return true;
            const temple = item.hotels?.nearest_temple || item.nearest_temple || '';
            return normalizeMatchCity(temple) === normalizedDestination;
        };
        let matchingInventory = enrichedInventory.filter(destinationMatches);
        let usedNearbyFallback = false;

        if (normalizedCity) {
            const exactMatches = matchingInventory.filter(item =>
                normalizeMatchCity(item.city || item.hotels?.city || '') === normalizedCity && (!selectedState || getCityState(item.city || item.hotels?.city || '') === selectedState)
            );
            if (exactMatches.length) {
                matchingInventory = exactMatches;
            } else {
                const nearbyMatches = matchingInventory
                    .filter(item => {
                        const hotelCity = String(item.city || item.hotels?.city || '').trim();
                        return hotelCity && resolvedState && getCityState(hotelCity) === resolvedState;
                    })
                    .map(item => {
                        const hotelCity = String(item.city || item.hotels?.city || '').trim();
                        return { item, score: getCityProximityScore(resolvedState, selectedCity, hotelCity) };
                    })
                    .filter(entry => Number.isFinite(entry.score))
                    .sort((a, b) => a.score - b.score);
                matchingInventory = nearbyMatches.map(entry => entry.item);
                usedNearbyFallback = matchingInventory.length > 0;
            }
        } else if (selectedState) {
            matchingInventory = matchingInventory.filter(item =>
                getCityState(item.city || item.hotels?.city || '') === selectedState
            );
        }

        if (!matchingInventory.length) {
            setMessage(
                '🏨 No Registered Hotels Found',
                normalizedCity
                    ? 'No hotel inventory is available in ' + selectedCity + ' or nearby cities in the selected state yet.'
                    : 'Abhi kisi hotel partner dwara live inventory stock publish nahi kiya gaya hai.'
            );
            return;
        }

        window.__tourSetuHotelBookingItems = new Map(
            matchingInventory.map(item => [String(item.id || ''), item])
        );

        container.replaceChildren();
        if (usedNearbyFallback) renderNearbyFallbackNotice(container, selectedCity);

        matchingInventory.forEach(item => {
            const price = Number(item.price_per_night || item.price || 0);
            const availableRooms = Number(item.available_rooms || item.total_rooms || 0);
            const hotelObj = item.hotels || {};
            const hotelName = String(item.hotel_name || item.property_name || 'Registered Hotel Partner 🏨');
            const city = String(hotelObj.city || item.city || 'N/A');
            const address = String(hotelObj.address || item.address || 'N/A');
            const roomType = String(item.category_name || item.room_type || item.title || 'Standard Room');
            const amenities = Array.isArray(item.amenities) ? item.amenities.join(', ') : String(item.amenities || '');

            const card = document.createElement('div');
            card.className = 'card result-card';
            card.style.cssText = 'background:white;overflow:hidden;border:1px solid #eee;border-radius:15px;box-shadow:0 4px 15px rgba(0,0,0,0.05);display:flex;flex-direction:column;justify-content:space-between;';

            const media = document.createElement('div');
            media.className = 'marketplace-card-media marketplace-hotel-media';
            const roomImageUrl = getHotelRoomImageUrl(item.room_image || hotelObj.room_image || '');
            if (roomImageUrl) {
                const image = document.createElement('img');
                image.src = roomImageUrl;
                image.alt = hotelName + ' ' + roomType;
                image.loading = 'lazy';
                image.decoding = 'async';
                image.referrerPolicy = 'no-referrer';
                image.addEventListener('error', () => image.remove(), { once: true });
                media.appendChild(image);
            } else {
                const fallback = document.createElement('span');
                fallback.textContent = '🏨';
                fallback.setAttribute('aria-hidden', 'true');
                media.appendChild(fallback);
            }

            const body = document.createElement('div');
            body.className = 'marketplace-card-content';
            body.style.padding = '22px';

            const top = document.createElement('div');
            top.style.cssText = 'display:flex;justify-content:space-between;align-items:start;';
            const badge = document.createElement('span');
            const itemCity = String(item.city || item.hotels?.city || '').trim();
            const isNearbyResult = usedNearbyFallback &&
                normalizeMatchCity(itemCity) !== normalizedCity;
            badge.textContent = isNearbyResult ? 'NEARBY REGISTERED HOTEL' : 'REGISTERED HOTEL';
            badge.style.cssText = 'background:#e8f5e9;color:#2e7d32;font-size:11px;padding:4px 10px;border-radius:12px;font-weight:bold;';
            const priceEl = document.createElement('span');
            priceEl.textContent = `₹${price}`;
            priceEl.style.cssText = 'font-size:20px;font-weight:bold;color:#2ecc71;';
            const perNight = document.createElement('small');
            perNight.textContent = '/night';
            perNight.style.cssText = 'font-size:12px;color:#666;';
            priceEl.appendChild(perNight);
            top.append(badge, priceEl);

            const roomHeading = document.createElement('h3');
            roomHeading.textContent = roomType;
            roomHeading.style.cssText = 'margin:15px 0 5px 0;color:#2d3436;';
            const hotelEl = document.createElement('p');
            hotelEl.textContent = `🏨 ${hotelName}`;
            hotelEl.style.cssText = 'margin:0;color:#ff9f43;font-weight:bold;font-size:15px;';

            const details = document.createElement('div');
            details.style.cssText = 'font-size:13px;color:#636e72;margin:15px 0;';
            const locationEl = document.createElement('div');
            locationEl.textContent = `📍 Location: ${city}/${address}`;
            const roomsEl = document.createElement('div');
            roomsEl.style.marginTop = '5px';
            roomsEl.textContent = `🛏️ Available Rooms: ${availableRooms} Left`;
            if (amenities) {
                const amenityEl = document.createElement('div');
                amenityEl.style.marginTop = '5px';
                amenityEl.textContent = `✨ Amenities: ${amenities}`;
                details.appendChild(amenityEl);
            }
            details.prepend(roomsEl);
            details.prepend(locationEl);
            body.append(top, roomHeading, hotelEl, details);

            const footer = document.createElement('div');
            footer.style.cssText = 'padding:15px 25px;background:#f9f9f9;border-top:1px solid #eee;';
            const bookBtn = document.createElement('button');
            bookBtn.type = 'button';
            bookBtn.className = 'customer-hotel-book-btn';
            bookBtn.dataset.roomCategoryId = String(item.id || '');
            const canBook = availableRooms > 0 && Number.isFinite(availableRooms);
            bookBtn.textContent = canBook ? 'BOOK ROOM STOCK' : 'SOLD OUT';
            bookBtn.disabled = !canBook;
            bookBtn.setAttribute('aria-label', canBook ? 'Book room stock' : 'Room stock sold out');
            bookBtn.style.cssText = [
                'background:' + (canBook ? '#3498db' : '#b8c1cc'),
                'color:white',
                'width:100%',
                'min-height:46px',
                'padding:12px 16px',
                'border:none',
                'border-radius:10px',
                'font-weight:800',
                'cursor:' + (canBook ? 'pointer' : 'not-allowed'),
                'transition:transform .15s ease,opacity .15s ease'
            ].join(';');
            footer.appendChild(bookBtn);

            card.append(media, body, footer);
            container.appendChild(card);
        });

        if (!container.dataset.hotelBookingDelegation) {
            container.dataset.hotelBookingDelegation = 'true';
            container.addEventListener('click', event => {
                const target = event.target instanceof Element
                    ? event.target.closest('.customer-hotel-book-btn')
                    : null;
                const button = target instanceof HTMLButtonElement ? target : null;
                if (!button || button.disabled || !container.contains(button)) return;
                const item = window.__tourSetuHotelBookingItems?.get(button.dataset.roomCategoryId);
                if (!item || !button.dataset.roomCategoryId) return;
                const hotelObj = item.hotels || {};
                openHotelBookingModal(
                    String(item.hotel_name || item.property_name || 'Registered Hotel Partner 🏨'),
                    String(hotelObj.city || item.city || 'N/A'),
                    String(hotelObj.address || item.address || 'N/A'),
                    String(item.category_name || item.room_type || item.title || 'Standard Room'),
                    Number(item.price_per_night || item.price || 0),
                    Number(item.available_rooms || item.total_rooms || 0),
                    String(hotelObj.room_image || ''),
                    String(item.id || '')
                );
            });
        }
    } catch (err) {
        console.error('Error loading hotel inventory for customer:', err);
        setMessage(
            'Failed to load hotel packages',
            'Hotel inventory is temporarily unavailable. Please refresh and try again.',
            '#ff7675'
        );
    }
};

// Only display the Room Interior Image saved by the hotel partner.
// No generic/stock fallback is used.
function getHotelRoomImageUrl(imagePath) {
    const value = String(imagePath || '').trim();
    if (!value || value === 'undefined' || value === 'null') return '';

    // Only allow the TourSetu hotel-media public bucket. Never render
    // arbitrary remote URLs supplied by database/user content.
    const allowedPrefix = `${SUPABASE_URL}/storage/v1/object/public/hotel-media/`;
    return value.startsWith(allowedPrefix) ? value : '';
}

function formatDateString(dateObj) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

window.openHotelBookingModal = function(hotelName, city, address, roomType, pricePerNight, maxAvailableRooms, imagePath, roomCategoryId) {
    const safePrice = Number.isFinite(Number(pricePerNight)) && Number(pricePerNight) >= 0
        ? Number(pricePerNight)
        : 0;
    const safeMaxRooms = Number.isFinite(Number(maxAvailableRooms)) && Number(maxAvailableRooms) >= 0
        ? Math.floor(Number(maxAvailableRooms))
        : 0;
    const safeRoomCategoryId = /^\d+$/.test(String(roomCategoryId || '').trim())
        ? String(roomCategoryId).trim()
        : '';
    if (!safeRoomCategoryId || safeMaxRooms < 1) {
        console.warn('Hotel booking blocked: invalid room stock reference.');
        return;
    }
    const existingModal = document.getElementById('hotel-booking-modal');
    if (existingModal) existingModal.remove();

    const imageUrl = getHotelRoomImageUrl(imagePath);
    const today = new Date();
    const minDateStr = formatDateString(today);
    const nextDay = new Date(today);
    nextDay.setDate(today.getDate() + 1);
    const nextDayStr = formatDateString(nextDay);

    const overlay = document.createElement('div');
    overlay.id = 'hotel-booking-modal';
    overlay.className = 'custom-modal-overlay';

    const card = document.createElement('div');
    card.className = 'custom-modal-card';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'modal-close-btn';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => overlay.remove());

    let imageWrap = null;
    if (imageUrl) {
        imageWrap = document.createElement('div');
        imageWrap.className = 'modal-image-wrapper';
        const image = document.createElement('img');
        image.className = 'modal-room-img';
        image.alt = String(roomType || 'Hotel room');
        image.src = imageUrl;
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => imageWrap?.remove(), { once: true });
        imageWrap.appendChild(image);
    }

    const body = document.createElement('div');
    body.className = 'modal-content-body';

    const title = document.createElement('h2');
    title.textContent = String(hotelName || '');
    title.style.cssText = 'margin:0 0 5px 0;color:#2d3436;';
    const locationEl = document.createElement('p');
    locationEl.textContent = `📍 ${city || ''}, ${address || ''}`;
    locationEl.style.cssText = 'margin:0 0 15px 0;color:#636e72;font-size:13px;';

    const categoryBox = document.createElement('div');
    categoryBox.style.cssText = 'background:#f8f9fa;padding:10px 15px;border-radius:8px;margin-bottom:15px;border-left:4px solid #3498db;';
    const categoryText = document.createElement('span');
    categoryText.textContent = `🛏️ Category: ${roomType || ''}`;
    categoryText.style.cssText = 'font-weight:bold;color:#2c3e50;';
    categoryBox.appendChild(categoryText);

    const dateGrid = document.createElement('div');
    dateGrid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:15px;';
    const makeDateField = (labelText, id, min, max, value) => {
        const wrap = document.createElement('div');
        const label = document.createElement('label');
        label.textContent = labelText;
        label.style.cssText = 'display:block;font-size:11px;font-weight:bold;color:#636e72;margin-bottom:5px;';
        const input = document.createElement('input');
        input.type = 'date';
        input.id = id;
        input.min = min;
        input.value = value;
        input.style.cssText = 'width:100%;padding:8px 10px;border:2px solid #e2e8f0;border-radius:8px;font-size:13px;font-weight:bold;box-sizing:border-box;';
        input.addEventListener('change', () => window.calculateHotelTotalPrice(safePrice, safeMaxRooms));
        wrap.append(label, input);
        return wrap;
    };
    const checkInField = makeDateField('📅 CHECK-IN DATE', 'modal-checkin-date', minDateStr, '', minDateStr);
    const checkOutField = makeDateField('📅 CHECK-OUT DATE', 'modal-checkout-date', nextDayStr, '', nextDayStr);
    const checkInDateInput = checkInField.querySelector('#modal-checkin-date');
    const checkOutDateInput = checkOutField.querySelector('#modal-checkout-date');
    checkInDateInput.addEventListener('change', () => {
        if (!checkInDateInput.value) return;
        const nextCheckout = new Date(checkInDateInput.value + 'T00:00:00');
        nextCheckout.setDate(nextCheckout.getDate() + 1);
        const nextCheckoutStr = formatDateString(nextCheckout);
        checkOutDateInput.min = nextCheckoutStr;
        if (!checkOutDateInput.value || checkOutDateInput.value <= checkInDateInput.value) {
            checkOutDateInput.value = nextCheckoutStr;
        }
        window.calculateHotelTotalPrice(safePrice, safeMaxRooms);
    });
    dateGrid.append(checkInField, checkOutField);

    const formGrid = document.createElement('div');
    formGrid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:15px;align-items:center;margin-bottom:15px;';
    const priceWrap = document.createElement('div');
    const priceLabel = document.createElement('label');
    priceLabel.textContent = 'PRICE PER NIGHT';
    priceLabel.style.cssText = 'display:block;font-size:11px;font-weight:bold;color:#636e72;margin-bottom:5px;';
    const priceText = document.createElement('div');
    priceText.textContent = `₹${pricePerNight}`;
    priceText.style.cssText = 'font-size:18px;font-weight:bold;color:#2ecc71;';
    priceWrap.append(priceLabel, priceText);

    const qtyWrap = document.createElement('div');
    const qtyLabel = document.createElement('label');
    qtyLabel.textContent = `ROOMS TO BOOK (Max: ${maxAvailableRooms})`;
    qtyLabel.style.cssText = 'display:block;font-size:11px;font-weight:bold;color:#636e72;margin-bottom:5px;';
    const qtyInput = document.createElement('input');
    qtyInput.type = 'number';
    qtyInput.id = 'modal-room-qty';
    qtyInput.min = '0';
    qtyInput.max = String(maxAvailableRooms);
    qtyInput.value = '1';
    qtyInput.style.cssText = 'width:100%;padding:8px 12px;border:2px solid #e2e8f0;border-radius:8px;font-size:15px;font-weight:bold;box-sizing:border-box;';
    qtyInput.addEventListener('input', () => window.calculateHotelTotalPrice(pricePerNight, maxAvailableRooms));
    qtyWrap.append(qtyLabel, qtyInput);
    const guestWrap = document.createElement('div');
    const guestLabel = document.createElement('label');
    guestLabel.textContent = 'GUESTS';
    guestLabel.style.cssText = 'display:block;font-size:11px;font-weight:bold;color:#636e72;margin-bottom:5px;';
    const guestInput = document.createElement('input');
    guestInput.type = 'number'; guestInput.id = 'modal-guest-count'; guestInput.min = '1'; guestInput.max = String(Math.max(1, safeMaxRooms * 4)); guestInput.value = '1'; guestInput.required = true;
    guestInput.style.cssText = 'width:100%;padding:8px 12px;border:2px solid #e2e8f0;border-radius:8px;font-size:15px;font-weight:bold;box-sizing:border-box;';
    guestWrap.append(guestLabel, guestInput);
    formGrid.append(priceWrap, qtyWrap, guestWrap);

    const customerPhoneWrap = document.createElement('div');
    customerPhoneWrap.style.cssText = 'display:grid;gap:6px;margin:0 0 15px;';
    const customerPhoneLabel = document.createElement('label');
    customerPhoneLabel.htmlFor = 'modal-customer-phone';
    customerPhoneLabel.textContent = 'CUSTOMER PHONE NUMBER';
    customerPhoneLabel.style.cssText = 'font-size:11px;font-weight:bold;color:#636e72;';
    const customerPhoneInput = document.createElement('input');
    customerPhoneInput.type = 'tel';
    customerPhoneInput.id = 'modal-customer-phone';
    customerPhoneInput.name = 'customer_phone';
    customerPhoneInput.inputMode = 'numeric';
    customerPhoneInput.autocomplete = 'tel';
    customerPhoneInput.maxLength = 10;
    customerPhoneInput.inputMode = 'numeric';
    customerPhoneInput.placeholder = 'Enter 10-digit mobile number';
    customerPhoneInput.addEventListener('input', () => { customerPhoneInput.value = customerPhoneInput.value.replace(/\D/g, '').slice(0, 10); });
    customerPhoneInput.required = true;
    customerPhoneInput.placeholder = 'Enter 10-digit mobile number';
    customerPhoneInput.style.cssText = 'width:100%;box-sizing:border-box;padding:11px 12px;border:2px solid #e2e8f0;border-radius:8px;font-size:14px;';
    const customerPhonePrivacy = document.createElement('small');
    customerPhonePrivacy.textContent = 'Your mobile number is shared with the hotel only after the 15% commission UTR is verified.';
    customerPhonePrivacy.style.cssText = 'font-size:11px;color:#64748b;line-height:1.45;';
    customerPhoneWrap.append(customerPhoneLabel, customerPhoneInput, customerPhonePrivacy);

    const totalBox = document.createElement('div');
    totalBox.style.cssText = 'margin:15px 0;padding:14px 15px;background:#173b32;color:#fff;border-radius:10px;display:grid;gap:8px;';
    const totalLabel = document.createElement('span');
    totalLabel.textContent = 'LIVE ESTIMATED PRICE BREAKDOWN';
    totalLabel.style.cssText = 'font-size:13px;color:#d8eee4;font-weight:bold;';
    const totalDisplay = document.createElement('div');
    totalDisplay.id = 'modal-total-price-display';
    totalDisplay.style.cssText = 'font-size:13px;font-weight:750;color:#fff;line-height:1.8;white-space:pre-line;';
    totalBox.append(totalLabel, totalDisplay);

    const termsWrap = document.createElement('div');
    termsWrap.style.marginBottom = '15px';
    const termsLabel = document.createElement('label');
    termsLabel.style.cssText = 'display:flex;align-items:flex-start;gap:12px;cursor:pointer;font-size:12px;color:#4a5568;line-height:1.5;';
    const terms = document.createElement('input');
    terms.type = 'checkbox';
    terms.id = 'modal-agree-terms';
    terms.style.cssText = 'width:18px;height:18px;min-width:18px;min-height:18px;flex:0 0 18px;margin:2px 0 0;cursor:pointer;accent-color:#087f5b;';
    const termsText = document.createElement('span');
    termsText.textContent = 'I agree to the Cancellation & Refund Policy. I understand that the 15% TourSetu Platform Commission is non-refundable once the booking is confirmed.';
    termsLabel.append(terms, termsText);
    termsWrap.appendChild(termsLabel);

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.id = 'modal-confirm-btn';
    confirmBtn.textContent = 'CONFIRM & PROCEED TO BOOK';
    confirmBtn.style.cssText = 'width:100%;padding:12px;background:#27ae60;color:white;border:none;border-radius:10px;font-weight:bold;font-size:15px;cursor:pointer;';
    confirmBtn.addEventListener('click', () => {
        window.submitHotelRoomBooking(
            String(hotelName || ''),
            String(roomType || ''),
            `${city || ''}, ${address || ''}`,
            safePrice,
            safeMaxRooms,
            String(roomCategoryId || '')
        );
    });

    body.append(title, locationEl, categoryBox, dateGrid, formGrid, customerPhoneWrap, totalBox, termsWrap, confirmBtn);
    if (imageWrap) card.append(closeBtn, imageWrap, body);
    else card.append(closeBtn, body);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    window.calculateHotelTotalPrice(pricePerNight, maxAvailableRooms);
};

// 3. Calculation Handler (Calculates Rooms × Nights)
window.calculateHotelTotalPrice = function(pricePerNight, maxAvailableRooms) {
    const qtyInput = document.getElementById('modal-room-qty');
    const checkInInput = document.getElementById('modal-checkin-date');
    const checkOutInput = document.getElementById('modal-checkout-date');
    const display = document.getElementById('modal-total-price-display');

    let val = qtyInput.value;
    let qty = parseInt(val) || 0;

    if (qty > maxAvailableRooms) {
        alert(`Available room limit is ${maxAvailableRooms}`);
        qty = maxAvailableRooms;
        qtyInput.value = maxAvailableRooms;
    } else if (qty < 0) {
        qty = 0;
        qtyInput.value = 0;
    }

    // Calculating Nights Between Dates
    let nights = 1;
    if (checkInInput && checkOutInput && checkInInput.value && checkOutInput.value) {
        const d1 = new Date(checkInInput.value);
        const d2 = new Date(checkOutInput.value);
        const diffTime = d2 - d1;
        nights = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (nights <= 0) nights = 1;
    }

    const base = pricePerNight * qty * nights;
    const commission = Math.round(base * 0.15 * 100) / 100;
    const total = base + commission;
    const money = value => '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    display.textContent = 'Hotel Base Price (100%): ' + money(base) + '\nTourSetu Platform Commission (+15%): + ' + money(commission) + '\nEstimated Customer Total: ' + money(total) + '\nHotel base payable directly at check-in; commission payable online via UPI.';
};

/* Customer-facing hotel request confirmation: shown only after the insert is verified. */
function showHotelBookingSuccessModal(bookingId, grandTotal, checkIn, checkOut, qty) {
    document.getElementById('hotel-booking-success-modal')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'hotel-booking-success-modal';
    overlay.className = 'marketplace-confirmation-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'hotel-booking-success-title');

    const panel = document.createElement('section');
    panel.className = 'marketplace-confirmation-card';
    const icon = document.createElement('div');
    icon.className = 'marketplace-confirmation-icon';
    icon.textContent = '✓';
    const title = document.createElement('h2');
    title.id = 'hotel-booking-success-title';
    title.textContent = 'Hotel request sent successfully';
    const message = document.createElement('p');
    message.textContent = 'Your request has been saved. The hotel owner will review it and update the booking status.';
    const details = document.createElement('dl');
    details.className = 'marketplace-confirmation-details';
    [
        ['Booking ID', String(bookingId || '').slice(0, 8).toUpperCase()],
        ['Stay dates', String(checkIn) + ' to ' + String(checkOut)],
        ['Rooms requested', String(qty)],
        ['Estimated total', '₹' + Number(grandTotal || 0).toLocaleString('en-IN')],
        ['Current status', 'Pending hotel approval']
    ].forEach(([label, value]) => {
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.textContent = value;
        row.append(dt, dd);
        details.appendChild(row);
    });
    const actions = document.createElement('div');
    actions.className = 'marketplace-confirmation-actions';
    const view = document.createElement('button');
    view.type = 'button';
    view.textContent = 'View My Requests';
    view.addEventListener('click', () => {
        overlay.remove();
        window.customerRequestsViewActive = true;
        if (typeof window.renderCustomerRequests === 'function') void window.renderCustomerRequests();
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'secondary';
    close.textContent = 'Continue browsing';
    close.addEventListener('click', () => overlay.remove());
    actions.append(view, close);
    panel.append(icon, title, message, details, actions);
    overlay.appendChild(panel);
    overlay.addEventListener('click', event => { if (event.target === overlay) overlay.remove(); });
    overlay.addEventListener('keydown', event => { if (event.key === 'Escape') overlay.remove(); });
    document.body.appendChild(overlay);
    view.focus();
}

// 4. Booking Submission Handler (Saves direct to Supabase SQL Table)
window.submitHotelRoomBooking = async function(hotelName, roomType, location, pricePerNight, maxAvailableRooms, roomCategoryId) {
    const confirmButton = document.getElementById('modal-confirm-btn');
    const unlockSubmit = () => { if (confirmButton) { confirmButton.disabled = false; confirmButton.textContent = 'CONFIRM & PROCEED TO BOOK'; } };
    if (confirmButton?.disabled) return;
    if (confirmButton) { confirmButton.disabled = true; confirmButton.textContent = 'Sending...'; }
    const safeRoomCategoryId = /^\d+$/.test(String(roomCategoryId || '').trim())
        ? String(roomCategoryId).trim()
        : '';
    const safeMaxAvailableRooms = Number.isFinite(Number(maxAvailableRooms))
        ? Math.max(0, Math.floor(Number(maxAvailableRooms)))
        : 0;
    const safePricePerNight = Number.isFinite(Number(pricePerNight))
        ? Math.max(0, Number(pricePerNight))
        : 0;
    if (!safeRoomCategoryId || safeMaxAvailableRooms < 1) {
        unlockSubmit(); alert('This hotel room stock is no longer available.');
        return;
    }
    const checkbox = document.getElementById('modal-agree-terms');
    const qtyInput = document.getElementById('modal-room-qty');
    const checkInInput = document.getElementById('modal-checkin-date');
    const checkOutInput = document.getElementById('modal-checkout-date');
    const customerPhoneInput = document.getElementById('modal-customer-phone');
    const guestInput = document.getElementById('modal-guest-count');
    const guestCount = Math.max(1, Number.parseInt(guestInput?.value, 10) || 1);
    const customerPhone = String(customerPhoneInput?.value || '').trim();
    const customerPhoneDigits = customerPhone.replace(/\D/g, '');

    if (!customerPhoneInput || customerPhoneDigits.length !== 10) {
        unlockSubmit(); alert('Please enter a valid 10-digit mobile number.');
        customerPhoneInput?.focus();
        return;
    }

    const qty = Math.min(parseInt(qtyInput.value, 10) || 0, safeMaxAvailableRooms);
    const checkIn = checkInInput.value;
    const checkOut = checkOutInput.value;

    if (!checkIn || !checkOut) {
        unlockSubmit(); alert("Please select both Check-In and Check-Out dates.");
        return;
    }

    if (qty <= 0) {
        unlockSubmit(); alert("Please select at least 1 room to book.");
        return;
    }

    if (!checkbox.checked) {
        unlockSubmit(); alert("Please accept the Cancellation & Refund Policy terms to proceed.");
        return;
    }

    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    const diffTime = d2 - d1;
    const nights = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (checkIn < formatDateString(new Date()) || checkOut <= checkIn || checkOut < checkOutInput.min) {
        unlockSubmit(); alert("Check-Out date must be at least one day after Check-In date. Please choose valid stay dates.");
        return;
    }

    const subtotal = safePricePerNight * qty * nights;
    const gatewayFee = subtotal * 0.02;
    const serviceFee = subtotal * 0.07;
    const grandTotal = subtotal;

    try {
        const client = getClient();

        const { data: { user } } = await client.auth.getUser();

        if (!user) {
            unlockSubmit(); alert("Please login first.");
            return;
        }

        const bookingPayload = {
            customer_id: user.id,
            customer_email: user.email || null,
            customer_phone: customerPhone,

            room_category_id: parseInt(safeRoomCategoryId, 10),

            hotel_name: hotelName,
            room_type: roomType,
            location: location,

            check_in_date: checkIn,
            check_out_date: checkOut,

            rooms_booked: qty,
            guests_count: guestCount,

            price_per_night: safePricePerNight,
            total_nights: nights,
            subtotal_amount: subtotal,
            gateway_fee: gatewayFee,
            service_fee: serviceFee,
            total_amount: grandTotal,

            cancellation_policy_agreed: true,

            booking_status: 'pending',
            payment_status: 'unpaid',

            payment_contact_number: null,
            payment_instructions: null,
            owner_message: 'Your hotel booking request has been sent to the Registered Hotel owner. Please wait for approval.',
            cancellation_reason: null,
            cancelled_by: null,
            cancelled_at: null,
            approved_at: null,
            denied_at: null
        };

        const { data, error } = await client
            .from('hotel_bookings')
            .insert([bookingPayload])
            .select('id');

        if (error) throw error;

        const createdHotelBookingId = data?.[0]?.id;
        document.getElementById('hotel-booking-modal')?.remove();
        showHotelBookingSuccessModal(createdHotelBookingId, grandTotal + Math.round(grandTotal * 0.15 * 100) / 100, checkIn, checkOut, qty);
        window.openCustomerRequestsAfterBooking('hotel');
        if (createdHotelBookingId) void window.sendTourSetuBookingNotification(createdHotelBookingId, 'hotel').catch(error => console.error('Hotel booking push failed in background:', error));

    } catch (err) {
        unlockSubmit();
        console.error("Database Insert Error:", err);
        alert(`Booking failed: ${window.TourSetuDOM.escapeHTML(err?.message || 'Temporary loading error.')}`);
    }
};
/* ============================================================
   🏨 REGISTERED HOTEL - CUSTOMER CANCELLATION WORKFLOW
   ============================================================ */

window.openHotelCancellationModal = function(bookingId) {

    let modal =
        document.getElementById(
            'hotel-cancel-confirm-modal'
        );

    if (!modal) {

        modal = document.createElement('div');

        modal.id =
            'hotel-cancel-confirm-modal';

        modal.style = `
            position:fixed;
            inset:0;
            background:rgba(0,0,0,0.75);
            display:flex;
            justify-content:center;
            align-items:center;
            z-index:100000;
            padding:20px;
        `;

        modal.innerHTML = `
            <div style="
                background:white;
                width:100%;
                max-width:500px;
                border-radius:18px;
                padding:28px;
                box-shadow:0 20px 50px rgba(0,0,0,0.3);
            ">

                <h2 style="
                    margin-top:0;
                    color:#d63031;
                ">
                    ⚠️ Cancel Hotel Booking?
                </h2>

                <p style="
                    color:#555;
                    line-height:1.6;
                    font-size:14px;
                ">
                    Are you sure you want to cancel this Registered Hotel
                    booking request?
                </p>

                <div style="
                    background:#fff4e6;
                    border:1px solid #ffd8a8;
                    padding:15px;
                    border-radius:10px;
                    margin-top:15px;
                    font-size:13px;
                    color:#444;
                    line-height:1.6;
                ">
                    <b>Cancellation & Refund Policy</b>

                    <div style="margin-top:8px;">
                        I agree to the Cancellation & Refund Policy.
                        I understand that in case of cancellation, a
                        15% TourSetu Platform Commission is non-refundable once the booking is confirmed.
                    </div>
                </div>

                <label style="
                    display:flex;
                    gap:12px;
                    align-items:flex-start;
                    margin-top:18px;
                    cursor:pointer;
                    font-size:13px;
                ">

                    <input
                        type="checkbox"
                        id="hotel-cancel-policy-check"
                        style="width:18px;height:18px;min-width:18px;min-height:18px;flex:0 0 18px;margin:2px 0 0;cursor:pointer;accent-color:#087f5b;"
                    >

                    <span>
                        I agree to the Cancellation & Refund Policy.
                    </span>

                </label>

                <div style="
                    display:flex;
                    gap:10px;
                    margin-top:25px;
                ">

                    <button
                        data-ts-csp-click="confirmHotelCancellation('${bookingId}')"
                        style="
                            flex:1;
                            background:#ff7675;
                            color:white;
                            border:none;
                            padding:12px;
                            border-radius:8px;
                            font-weight:bold;
                            cursor:pointer;
                        "
                    >
                        CONFIRM CANCELLATION
                    </button>

                    <button
                        data-ts-csp-click="document.getElementById('hotel-cancel-confirm-modal').remove()"
                        style="
                            flex:1;
                            background:#eee;
                            color:#444;
                            border:none;
                            padding:12px;
                            border-radius:8px;
                            font-weight:bold;
                            cursor:pointer;
                        "
                    >
                        KEEP BOOKING
                    </button>

                </div>

            </div>
        `;

        document.body.appendChild(modal);
    }

    modal.style.display = 'flex';
};


/* ============================================================
   🏨 CONFIRM CUSTOMER HOTEL CANCELLATION
   ============================================================ */

window.confirmHotelCancellation =
    async function(bookingId) {

        const checkbox =
            document.getElementById(
                'hotel-cancel-policy-check'
            );

        if (
            !checkbox ||
            !checkbox.checked
        ) {

            alert(
                "Please accept the Cancellation & Refund Policy before cancelling."
            );

            return;
        }


        const finalConfirm = confirm(
            "Cancellation confirmation:\n\n" +
            "The 15% TourSetu Platform Commission is non-refundable once the booking is confirmed.\n\n" +
            "Do you want to continue?"
        );


        if (!finalConfirm) return;


        const client = getClient();


        if (!client) {

            alert(
                "Database connection error."
            );

            return;
        }


        try {

            /* ========================================================
               1. CURRENT LOGGED-IN USER
               ======================================================== */

            const {
                data: {
                    user
                },
                error: userError
            } =
                await client.auth.getUser();


            if (userError) {
                throw userError;
            }


            if (!user) {

                alert(
                    "Please login first."
                );

                return;
            }


            /* ========================================================
               2. FETCH BOOKING
               ======================================================== */

            const {
                data: booking,
                error: fetchError
            } =
                await client
                    .from('hotel_bookings')
                    .select('*')
                    .eq(
                        'id',
                        bookingId
                    )
                    .eq(
                        'customer_id',
                        user.id
                    )
                    .single();


            if (fetchError) {
                throw fetchError;
            }


            if (!booking) {

                alert(
                    "Hotel booking request not found."
                );

                return;
            }


            /* ========================================================
               3. CHECK CURRENT STATUS
               ======================================================== */

            const currentStatus =
                String(
                    booking.booking_status ||
                    ''
                ).toLowerCase();


            if (
                [
                    'cancelled',
                    'cancelled_by_customer',
                    'denied',
                    'rejected',
                    'completed'
                ].includes(
                    currentStatus
                )
            ) {

                alert(
                    "This booking can no longer be cancelled."
                );

                return;
            }


            /* ========================================================
               4. CANCELLATION MESSAGE
               ======================================================== */

            const cancellationMessage =
                "Customer cancelled this Registered Hotel booking. " +
                "Cancellation & Refund Policy accepted. " +
                "The 15% TourSetu Platform Commission is non-refundable once the booking is confirmed.";


            /* ========================================================
               5. UPDATE DATABASE

               IMPORTANT:
               booking_status = 'cancelled'
               because 'cancelled_by_customer' is NOT allowed
               by the database CHECK constraint.

               cancelled_by = 'customer'
               stores who cancelled the booking.
               ======================================================== */

            const {
                data: updatedBooking,
                error: updateError
            } =
                await client
                    .from('hotel_bookings')
                    .update({

                        booking_status:
                            'cancelled',

                        cancelled_by:
                            'customer',

                        cancelled_at:
                            new Date().toISOString(),

                        cancellation_reason:
                            cancellationMessage,

                        owner_message:
                            cancellationMessage

                    })
                    .eq(
                        'id',
                        bookingId
                    )
                    .eq(
                        'customer_id',
                        user.id
                    )
                    .select('*')
                    .single();


            if (updateError) {

                console.error(
                    "Hotel cancellation database update error:",
                    updateError
                );

                throw updateError;
            }


            /* ========================================================
               6. VERIFY DATABASE UPDATE
               ======================================================== */

            if (
                !updatedBooking ||
                updatedBooking.cancelled_by !==
                    'customer'
            ) {

                console.error(
                    "Cancellation update verification failed:",
                    updatedBooking
                );

                throw new Error(
                    "Cancellation was processed, but cancelled_by was not saved as 'customer'."
                );
            }


            /* ========================================================
               7. CLOSE MODAL
               ======================================================== */

            const modal =
                document.getElementById(
                    'hotel-cancel-confirm-modal'
                );


            if (modal) {
                modal.remove();
            }


            /* ========================================================
               8. SUCCESS
               ======================================================== */

            alert(
                "✅ Hotel booking request cancelled successfully.\n\n" +
                "The hotel owner has been notified of the cancellation."
            );


            /* ========================================================
               9. REFRESH CUSTOMER REQUESTS
               ======================================================== */

            if (
                typeof window.renderCustomerRequests ===
                'function'
            ) {

                await window.renderCustomerRequests();

            }

        } catch (err) {

            console.error(
                "Hotel Cancellation Error:",
                err
            );

            alert(
                "Cancellation failed: " +
                (
                    err?.message ||
                    "Unknown database error."
                )
            );
        }
    };
 /* ============================================================
   🏨 REGISTERED HOTEL - PAYMENT CONFIRMATION
   ============================================================ */

window.confirmHotelPayment = async function(bookingId) {

    const client = getClient();

    const confirmed = confirm(
        "Have you completed the payment using the payment details " +
        "provided by the hotel owner?\n\n" +
        "Click OK only after completing the payment."
    );

    if (!confirmed) return;

    try {

        const { data: { user } } =
            await client.auth.getUser();

        if (!user) {
            alert("Please login first.");
            return;
        }

        const { data: booking, error: fetchError } =
            await client
                .from('hotel_bookings')
                .select('*')
                .eq('id', bookingId)
                .eq('customer_id', user.id)
                .single();

        if (fetchError) throw fetchError;

        const bookingStatus =
            String(booking.booking_status || '').toLowerCase();

        if (
            bookingStatus !== 'approved' &&
            bookingStatus !== 'confirmed'
        ) {
            alert(
                "Payment cannot be confirmed because the hotel has not approved this request."
            );
            return;
        }

        const { error } = await client
            .from('hotel_bookings')
            .update({
                payment_status: 'paid',
                booking_status: 'confirmed',
                owner_message:
                    'Payment has been marked as completed by the customer. ' +
                    'Your hotel room booking is now confirmed.'
            })
            .eq('id', bookingId)
            .eq('customer_id', user.id);

        if (error) throw error;

        alert(
            "✅ Payment status updated successfully.\n\n" +
            "Your room booking is now confirmed."
        );

        window.renderCustomerRequests();

    } catch (err) {

        console.error("Hotel Payment Confirmation Error:", err);

        alert(
            "Payment confirmation failed: " +
            err.message
        );
    }
};   

// Customer ki hotel requests fetch karke UI par dikhane ka function
async function loadCustomerRequests() {
  const requestsListDiv = document.getElementById('requests-list');
  requestsListDiv.innerHTML = '<p>Loading requests...</p>';

  // 1. Current logged-in user get karein
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    requestsListDiv.innerHTML = '<p>User not logged in.</p>';
    return;
  }

  // 2. hotel_bookings table se customer ki requests fetch karein
  const { data: bookings, error } = await supabase
    .from('hotel_bookings')
    .select('*')
    .eq('customer_id', user.id) // customer_id ki jagah apne user foreign key column ka naam rakhein
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching requests:', error.message);
    requestsListDiv.innerHTML = '<p>Requests load karne me problem aayi.</p>';
    return;
  }

  // 3. Agar koi request nahi hai
  if (!bookings || bookings.length === 0) {
    requestsListDiv.innerHTML = '<p>Aapki koi hotel request nahi hai.</p>';
    return;
  }

  // 4. Data ko UI par render karein
  requestsListDiv.innerHTML = bookings.map(booking => `
    <div class="request-card" style="border: 1px solid #ccc; padding: 10px; margin-bottom: 10px; border-radius: 5px;">
      <h4>Hotel Name: ${window.TourSetuDOM.escapeHTML(booking.hotel_name || 'N/A')}</h4>
      <p><strong>Check-in:</strong> ${window.TourSetuDOM.escapeHTML(booking.check_in_date || 'N/A')}</p>
      <p><strong>Check-out:</strong> ${window.TourSetuDOM.escapeHTML(booking.check_out_date || 'N/A')}</p>
      <p><strong>Status:</strong> <span class="status-${['pending','approved','confirmed','denied','cancelled','rejected'].includes(String(booking.status || '').toLowerCase()) ? String(booking.status).toLowerCase() : 'unknown'}">${window.TourSetuDOM.escapeHTML(booking.status || 'Pending')}</span></p>
      <p><strong>Price:</strong> ₹${window.TourSetuDOM.escapeHTML(booking.price || '0')}</p>
    </div>
  `).join('');
}
// 5. 'My Requests' button par Event Listener attach karein
const myRequestsBtn = document.getElementById('my-requests-btn');
if (myRequestsBtn) {
    myRequestsBtn.addEventListener('click', () => {
        // Baaki sections hide karke My Requests section show karein
        showSection('my-requests-section'); 
        
        // Data fetch karein
        loadCustomerRequests();
    });
}
// Global Deactivation Popup Engine (Problem 3 Confirmation Modal)
window.triggerDeactivateModalPopup = function() {
    let modal = document.getElementById('deactivate-confirmation-modal');
    if(!modal) {
        modal = document.createElement('div');
        modal.id = 'deactivate-confirmation-modal';
        modal.style = "position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.75); display:flex; justify-content:center; align-items:center; z-index:100000;";
        modal.innerHTML = `
            <div style="background:white; padding:30px; border-radius:16px; text-align:center; max-width:420px; width:90%; box-shadow: 0 10px 30px rgba(0,0,0,0.25); font-family:'Inter',sans-serif;">
                <h3 style="margin-top:0; color:#d63031; font-size:20px;">⚠️ Deactivate Account?</h3>
                <p style="color:#636e72; font-size:14px; line-height:1.5; margin:15px 0;">Kya aap sach me apna account deactivate karna chate hai? Isse aapka session sign out ho jayega aur aapko fir se sign in karna padega.</p>
                <div style="margin-top:25px; display:flex; gap:12px; justify-content:center;">
                    <button type="button" data-action="confirm-deactivate" style="background:#d63031; color:white; padding:12px 25px; border:none; border-radius:8px; font-weight:bold; cursor:pointer; font-size:14px;">Confirm</button>
                    <button type="button" data-action="cancel-deactivate" style="background:#dfe6e9; color:#2d3436; padding:12px 25px; border:none; border-radius:8px; font-weight:bold; cursor:pointer; font-size:14px;">Cancel</button>
                </div>
            </div>
        `;
        modal.querySelector('[data-action="confirm-deactivate"]')?.addEventListener('click', () => window.executeGlobalDisconnect());
        modal.querySelector('[data-action="cancel-deactivate"]')?.addEventListener('click', () => { modal.style.display = 'none'; });
        document.body.appendChild(modal);
    }
    modal.style.display = 'flex';
};

window.executeGlobalDisconnect = async function() {
    try {
        const client = getClient();
        await client.auth.signOut();
        localStorage.clear();
        document.getElementById('deactivate-confirmation-modal').style.display = 'none';
        alert("Account session deactivated & disconnected successfully. Saara data admin panels (Supabase) me safe hai.");
        window.location.reload();
    } catch(err) {
        alert("Deactivation Error: " + err.message);
    }
};

/**
 * Logout Confirmation Logic
 */
window.confirmAndExecuteLogout = async function() {
    const confirmLogout = confirm("Are you sure you want to logout from your account?");
    if (confirmLogout) {
        try {
            const client = getClient();
            await client.auth.signOut();
            localStorage.clear();
            alert("Logged out successfully!");
            window.location.reload(); 
        } catch (e) {
            alert("Error logging out: " + e.message);
        }
    }
};

window.updateCityDropdown = () => {
    const stateSelect = document.getElementById('search-state');
    const citySelect = document.getElementById('search-start');
    if (!stateSelect || !citySelect) return;

    const state = stateSelect.value;
    const previousCity = citySelect.value;
    citySelect.replaceChildren();

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '-- Select City --';
    placeholder.selected = true;
    citySelect.appendChild(placeholder);

    if (!state) { window.sortTourSetuLocationDropdowns?.(citySelect); return; }

    // Reuse the complete Uttarakhand pickup-city master list.
    const sourceCities = state === 'Uttarakhand' && Array.isArray(UTTARAKHAND_PICKUP_CITIES)
        ? UTTARAKHAND_PICKUP_CITIES
        : (locationData[state] || []);
    [...new Set(sourceCities.map(city => String(city).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).forEach(city => {
        const option = document.createElement('option');
        option.value = String(city);
        option.textContent = String(city);
        citySelect.appendChild(option);
    });
    window.sortTourSetuLocationDropdowns?.(citySelect);

    // Preserve a deliberate user selection only when it still belongs to this state.
    if (previousCity && [...citySelect.options].some(option => option.value === previousCity)) {
        citySelect.value = previousCity;
    } else {
        citySelect.value = '';
    }
};

window.renderCustomerRequests = async () => {
    const container = document.getElementById('customer-pkg-list');
    if (!window.customerRequestsViewActive) return;
    if (container) container.dataset.view = 'customer-requests';
    const resultTitle = document.getElementById('result-title');
    const resultSubtitle = document.getElementById('result-subtitle');

    // This renderer is also reached by shared booking flows outside the
    // customer dashboard. Treat its dashboard container and headings as
    // optional so a successful hotel insert cannot fail during UI refresh.
    if (!container) {
        console.warn('Customer requests view is not mounted; skipping request-list refresh.');
        return;
    }
    if (resultTitle) resultTitle.textContent = "My Trip Requests";
    if (resultSubtitle) resultSubtitle.textContent = "Track your inquiries and booking status";
    container.innerHTML = `<div style="grid-column:1/-1; text-align:center;"><h3>Loading your requests...</h3></div>`;
    
    const client = getClient();
    const { data: { user } } = await client.auth.getUser();

    if (!user) {
        container.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:40px;">
            <p>Please login first.</p>
        </div>`;
        return;
    }

    /*
    ============================================================
    IMPORTANT:
    Check which search type is currently selected.

    🎒 Agency Packages  -> bookings table
    🏨 Registered Hotels -> hotel_bookings table

    This keeps both booking types completely separate.
    ============================================================
    */
    const selectedType = document.querySelector('input[name="search-type"]:checked')?.value || 'agency';


    /* ============================================================
       🏨 REGISTERED HOTELS - MY REQUESTS
       Source: hotel_bookings table ONLY
       ============================================================ */

if (selectedType === 'hotel') {

    if (resultTitle) resultTitle.textContent = "My Hotel Booking Requests";
    if (resultSubtitle) resultSubtitle.textContent = "Track your Registered Hotel booking status";

    const setHotelRequestMessage = (title, message, color = '#2d3436') => {
        container.replaceChildren();
        const wrap = document.createElement('div');
        wrap.style.cssText = 'grid-column:1/-1;text-align:center;padding:40px;';
        const heading = document.createElement('h3');
        heading.textContent = title;
        heading.style.color = color;
        wrap.appendChild(heading);
        if (message) {
            const p = document.createElement('p');
            p.textContent = message;
            p.style.color = '#636e72';
            wrap.appendChild(p);
        }
        container.appendChild(wrap);
    };

    const appendField = (parent, label, value, valueColor = '#2d3436', prefix = '') => {
        const box = document.createElement('div');
        const labelEl = document.createElement('div');
        labelEl.textContent = label;
        labelEl.style.cssText = 'font-size:11px;color:#888;font-weight:bold;';
        const valueEl = document.createElement('div');
        valueEl.textContent = prefix + String(value ?? 'N/A');
        valueEl.style.cssText = 'margin-top:2px;color:' + valueColor + ';font-weight:bold;white-space:nowrap;';
        box.append(labelEl, valueEl);
        parent.appendChild(box);
    };

    const appendInfoBox = (parent, title, message, options = {}) => {
        const box = document.createElement('div');
        box.style.cssText = options.css || 'margin-top:18px;padding:15px;border-radius:10px;';
        if (options.titleColor) {
            const titleEl = document.createElement('b');
            titleEl.textContent = title;
            titleEl.style.color = options.titleColor;
            box.appendChild(titleEl);
        } else {
            const titleEl = document.createElement('b');
            titleEl.textContent = title;
            box.appendChild(titleEl);
        }
        if (message) {
            const messageEl = document.createElement('div');
            messageEl.textContent = message;
            messageEl.style.marginTop = '6px';
            box.appendChild(messageEl);
        }
        parent.appendChild(box);
        return box;
    };

    const renderHotelBookingCard = (booking, contacts) => {
        const b = booking || {};
        const bookingStatus = String(b.booking_status || 'pending').toLowerCase();
        const paymentStatus = String(b.payment_status || 'unpaid').toLowerCase();
        const totalAmount = Number(b.total_amount || 0);
        const roomsBooked = Number(b.rooms_booked || 0);
        const money = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value||0));
        const approved = ['approved','confirmed','completed'].includes(bookingStatus);
        const denied = ['denied','rejected'].includes(bookingStatus);
        const cancelled = ['cancelled','cancelled_by_customer'].includes(bookingStatus);
        const paid = ['paid','success','completed'].includes(paymentStatus);
        const canCancel = !['cancelled','cancelled_by_customer','denied','rejected','completed'].includes(bookingStatus);
        const showPaymentButton = ['approved','confirmed'].includes(bookingStatus) && ['unpaid','pending'].includes(paymentStatus);
        const commissionState = String(b.manual_upi_status || 'not_submitted').toLowerCase();
        const commissionLabel = contacts?.is_shared ? 'COMMISSION PAID' : commissionState === 'pending_verification' ? 'COMMISSION VERIFYING' : 'COMMISSION UNPAID';
        const card = document.createElement('article');
        card.className = 'card compact-request-card hotel-request-card';
        card.style.cssText = 'background:#fff;padding:12px;border:1px solid #e6eaf0;border-left:3px solid '+(denied||cancelled?'#ef7777':paid?'#2eaa68':approved?'#4c91d8':'#e6a23c')+';border-radius:12px;box-shadow:0 2px 8px rgba(15,23,42,.04);min-width:0;';
        const top = document.createElement('div');
        top.className = 'request-card-topline';
        const identity = document.createElement('div');
        identity.className = 'request-card-identity';
        const name = document.createElement('h3');
        name.textContent = String(b.hotel_name || 'Registered Hotel');
        name.style.cssText = 'margin:0;font-size:15px;line-height:1.3;color:#1f2937;';
        const loc = document.createElement('span');
        loc.textContent = '🏨 '+String(b.location || 'Location unavailable');
        loc.style.cssText = 'font-size:11px;color:#64748b;';
        identity.append(name,loc);
        const id = document.createElement('span');
        id.className = 'request-card-id';
        id.textContent = 'ID '+String(b.id||'').slice(0,8).toUpperCase();
        top.append(identity,id);
        card.appendChild(top);
        const meta = document.createElement('div');
        meta.className = 'request-card-meta';
        const field = (label,value,extra='') => {
            const el=document.createElement('div');el.className='request-card-meta-item';
            const k=document.createElement('small');k.textContent=label;
            const v=document.createElement('strong');v.textContent=String(value??'—');if(extra)v.classList.add(extra);
            el.append(k,v);meta.appendChild(el);
        };
        field('CHECK-IN',b.check_in_date||'—');
        field('CHECK-OUT',b.check_out_date||'—');
        field('ROOMS',roomsBooked);
        field('TOTAL',money(totalAmount),'request-card-money');
        card.appendChild(meta);
        const note=document.createElement('div');
        note.className='request-card-note';
        const bookingLabel=denied?'Request declined':cancelled?'Booking cancelled':approved?'Hotel approved':'Waiting for hotel approval';
        const commissionText=approved?(contacts?.is_shared?'15% commission verified':commissionState==='pending_verification'?'15% commission verification pending':'15% commission not verified'):'';
        note.textContent=[bookingLabel,commissionText,b.owner_message?String(b.owner_message):''].filter(Boolean).join(' · ');
        card.appendChild(note);
        if(contacts?.is_shared){
            const contactsLine=document.createElement('div');
            contactsLine.className='request-card-contact';
            contactsLine.textContent='Customer: '+(contacts.customer_phone||'—')+' · Hotel: '+(contacts.owner_phone||'—');
            card.appendChild(contactsLine);
        }
        if(showPaymentButton){
            const payRow=document.createElement('div');payRow.className='request-card-actions';
            if(b.payment_contact_number||b.payment_instructions){
                const info=document.createElement('span');info.className='request-card-payment-hint';
                info.textContent=[b.payment_contact_number?'Payment contact: '+b.payment_contact_number:'',b.payment_instructions?String(b.payment_instructions):''].filter(Boolean).join(' · ');
                payRow.appendChild(info);
            }
            const pay=document.createElement('button');pay.type='button';pay.dataset.hotelRequestAction='payment';pay.dataset.bookingId=String(b.id||'');pay.textContent='PROCEED TO PAYMENT';pay.className='request-card-primary-action';payRow.appendChild(pay);card.appendChild(payRow);
        }
        if(canCancel){
            const actionRow=card.querySelector('.request-card-actions')||document.createElement('div');
            actionRow.className='request-card-actions';
            const cancel=document.createElement('button');cancel.type='button';cancel.dataset.hotelRequestAction='cancel';cancel.dataset.bookingId=String(b.id||'');cancel.textContent='CANCEL REQUEST';cancel.className='request-card-secondary-action';
            actionRow.appendChild(cancel);if(!actionRow.parentNode)card.appendChild(actionRow);
        }
        return card;
    };

    if (!container.dataset.hotelRequestDelegation) {
        container.dataset.hotelRequestDelegation = 'true';
        container.addEventListener('click', event => {
            const action = event.target.closest('[data-hotel-request-action]');
            if (!action || !container.contains(action)) return;
            const bookingId = action.dataset.bookingId;
            if (!bookingId) return;
            if (action.dataset.hotelRequestAction === 'cancel') {
                openHotelCancellationModal(bookingId);
            } else if (action.dataset.hotelRequestAction === 'payment') {
                confirmHotelPayment(bookingId);
            }
        });
    }

    setHotelRequestMessage('Loading your hotel booking requests...', '');

    try {
        const { data: hotelBookings, error } = await client
            .from('hotel_bookings')
            .select('*')
            .eq('customer_id', user.id)
            .order('created_at', { ascending: false });

        if (error) throw error;

        if (!hotelBookings || hotelBookings.length === 0) {
            container.replaceChildren();
            const empty = document.createElement('div');
            empty.style.cssText = 'grid-column:1/-1;text-align:center;padding:50px;background:white;border-radius:15px;box-shadow:0 4px 15px rgba(0,0,0,0.05);';
            const icon = document.createElement('div');
            icon.textContent = '🏨';
            icon.style.fontSize = '45px';
            const heading = document.createElement('h3');
            heading.textContent = 'No Hotel Booking Requests';
            heading.style.color = '#2d3436';
            const message = document.createElement('p');
            message.textContent = 'Aapki koi Registered Hotel booking request nahi hai.';
            message.style.color = '#636e72';
            const search = document.createElement('button');
            search.type = 'button';
            search.textContent = 'Search Registered Hotels';
            search.style.cssText = 'background:none;border:0;color:#3498db;cursor:pointer;font-weight:bold;padding:0;';
            search.addEventListener('click', () => renderCustomerHomepage());
            empty.append(icon, heading, message, search);
            container.appendChild(empty);
            return;
        }

        const contactResults = await Promise.all(hotelBookings.map(async booking => {
            const { data, error: contactError } = await client.rpc('get_hotel_booking_contacts', { p_booking_id: booking.id });
            if (contactError) throw contactError;
            const contact = Array.isArray(data) ? data[0] : data;
            return [booking.id, contact || { is_shared: false }];
        }));
        const contactsByBooking = Object.fromEntries(contactResults);
        container.replaceChildren(...hotelBookings.map(booking => renderHotelBookingCard(booking, contactsByBooking[booking.id])));
        return;

    } catch (e) {
        console.error("Error loading hotel booking requests:", e);
        setHotelRequestMessage('❌ Error loading hotel requests', e?.message || 'Unable to load hotel requests.', '#ff7675');
        return;
    }
}


    /* ============================================================
       🎒 AGENCY PACKAGES - MY REQUESTS
       XSS-safe DOM renderer
       ============================================================ */
    if (resultTitle) resultTitle.textContent = 'My Trip Requests';
    if (resultSubtitle) resultSubtitle.textContent = 'Your trip is confirmed only after the required payment is completed.';
    container.dataset.view = 'agency-requests';

    const setAgencyRequestMessage=(title,message,action)=>{
        container.replaceChildren();
        const box=document.createElement('div');
        box.style.cssText='grid-column:1/-1;text-align:center;padding:40px;';
        const heading=document.createElement('h3');
        heading.textContent=title;
        box.appendChild(heading);
        if(message){const p=document.createElement('p');p.textContent=message;p.style.color='#636e72';box.appendChild(p);}
        if(action){const button=document.createElement('button');button.type='button';button.textContent=action.label;button.style.cssText='background:#ff9f43;color:#fff;border:0;padding:10px 18px;border-radius:8px;font-weight:800;cursor:pointer;';button.addEventListener('click',action.onClick);box.appendChild(button);}
        container.appendChild(box);
    };

    const appendAgencyText=(parent,tagName,value,css)=>{
        const node=document.createElement(tagName);
        node.textContent=value==null?'':String(value);
        if(css)node.style.cssText=css;
        parent.appendChild(node);
        return node;
    };

    const renderAgencyBookingCard=(booking, ledger=null)=>{
        const b=booking||{};
        const status=String(b.status||'pending').toLowerCase();
        const approved=status==='approved'||status==='confirmed';
        const utrState=String(ledger?.payment_status||'').toLowerCase();
        const paid=status==='paid'||['confirmed','verified','paid'].includes(utrState);
        const hasSubmittedUtr=!!String(ledger?.utr_number||'').trim()||['pending_verification','utr_submitted','confirmed','verified','paid'].includes(utrState)||['paid','utr_submitted','pending_verification'].includes(status);
        const vendorBaseAmount=Number(ledger?.vendor_base_price ?? b.total_price ?? 0);
        const platformCommissionAmount=Number(ledger?.platform_token_amount ?? Math.round(vendorBaseAmount*.15*100)/100);
        const customerTotalAmount=Number(ledger?.customer_total_amount ?? vendorBaseAmount+platformCommissionAmount);
        const vendorBalanceAmount=Number(ledger?.vendor_balance_amount ?? vendorBaseAmount);
        const moneyInr=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(value||0));
        const cancelled=status==='cancelled';
        const denied=status==='denied'||status==='rejected';
        const statusColor=paid?'#2ecc71':hasSubmittedUtr?'#d97706':approved?'#3498db':denied?'#ff7675':cancelled?'#636e72':'#ff9f43';

        const today=new Date();today.setHours(0,0,0,0);
        const travelDate=b.travel_date?new Date(b.travel_date):null;
        if(travelDate)travelDate.setHours(0,0,0,0);
        const canCancel=!!travelDate&&today<=travelDate&&!cancelled&&!denied&&!paid;

        let friendlyStatus=status.toUpperCase();
        if(friendlyStatus==='APPROVED')friendlyStatus='CONFIRMED (PENDING PAYMENT)';
        if(hasSubmittedUtr&&!['confirmed','verified','paid'].includes(utrState)&&!paid)friendlyStatus='UTR SUBMITTED — WAITING FOR ADMIN VERIFICATION';
        else if(hasSubmittedUtr&&!paid)friendlyStatus='15% COMMISSION SUBMITTED — ADMIN VERIFICATION';

        const card=document.createElement('div');
        card.className='card compact-request-card agency-request-card';
        card.style.cssText='background:#fff;padding:14px;border-left:5px solid '+statusColor+';position:relative;box-shadow:0 4px 15px rgba(0,0,0,.05);border-radius:15px;';

        const header=document.createElement('div');
        header.className='request-card-topline';
        header.style.cssText='display:flex;justify-content:space-between;align-items:flex-start;gap:10px;';
        const identity=document.createElement('div');
        appendAgencyText(identity,'h3',b.package_title||'Package','margin:0 0 10px;color:#2d3436;');

        const meta=document.createElement('div');
        meta.className='request-card-meta agency-request-meta';
        meta.style.cssText='font-size:12px;color:#636e72;';
        const travelLabel=b.travel_date?new Date(b.travel_date).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'}):'Not Set';
        appendAgencyText(meta,'div','📅 Travel Date: '+travelLabel,'margin-bottom:6px;color:#e67e22;font-weight:bold;');
        appendAgencyText(meta,'div','🚗 Vehicles: '+(b.selected_vehicles||'Not specified'),'margin-bottom:4px;');
        if(vendorBaseAmount>0){appendAgencyText(meta,'div','Vendor Base Price (100%): '+moneyInr(vendorBaseAmount),'margin-top:7px;font-weight:700;color:#123c35;');appendAgencyText(meta,'div','TourSetu Platform Commission (15%): '+moneyInr(platformCommissionAmount),'margin-top:3px;');appendAgencyText(meta,'div','Customer Total: '+moneyInr(customerTotalAmount),'margin-top:3px;font-weight:800;color:#123c35;');}

        const trek=[];
        if(Number(b.keda_ghoda_qty)>0)trek.push('🐴 Ghoda ('+Number(b.keda_ghoda_qty)+')');
        if(Number(b.keda_dandi_qty)>0)trek.push('🪑 Dandi ('+Number(b.keda_dandi_qty)+')');
        if(Number(b.keda_kandi_qty)>0)trek.push('🧺 Kandi ('+Number(b.keda_kandi_qty)+')');
        if(Number(b.keda_pitthu_qty)>0)trek.push('🎒 Pitthu ('+Number(b.keda_pitthu_qty)+')');
        if(trek.length){
            appendAgencyText(meta,'div','⛰️ Kedarnath Trek Selected: '+trek.join(' '),'margin-top:5px;color:#e67e22;font-size:12px;');
        }else{
            const vaishno=[];
            if(Number(b.vaishno_ghoda_price)>0)vaishno.push('🐴 Ghoda ('+Number(b.vaishno_ghoda_price)+')');
            if(Number(b.vaishno_dandi_price)>0)vaishno.push('🪑 Palki ('+Number(b.vaishno_dandi_price)+')');
            if(Number(b.vaishno_pitthu_price)>0)vaishno.push('🎒 Pithoo ('+Number(b.vaishno_pitthu_price)+')');
            if(vaishno.length)appendAgencyText(meta,'div','⛰️ Vaishno Devi Trek Selected: '+vaishno.join(' '),'margin-top:5px;color:#2980b9;font-size:12px;');
        }
        identity.appendChild(meta);
        appendAgencyText(identity,'small','Booking ID: '+String(b.id||'').slice(0,8).toUpperCase(),'color:#64748b;font-size:10px;font-weight:800;');

        const actions=document.createElement('div');
        actions.className='request-card-header-actions';
        actions.style.cssText='display:flex;flex-direction:row;align-items:center;justify-content:flex-end;gap:6px;flex:0 0 auto;max-width:100%;';
        if(canCancel){
            const cancelButton=document.createElement('button');
            cancelButton.type='button';
            cancelButton.dataset.agencyRequestAction='cancel';
            cancelButton.dataset.bookingId=String(b.id||'');
            cancelButton.textContent='✕ Cancel Booking';
            cancelButton.style.cssText='display:inline-flex;align-items:center;justify-content:center;writing-mode:horizontal-tb;white-space:nowrap;word-break:normal;flex:0 0 auto;width:auto;max-width:100%;background:#fff1f1;color:#b42318;border:1px solid #fecaca;padding:8px 11px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:800;';
            actions.appendChild(cancelButton);
        }
        header.append(identity,actions);
        card.appendChild(header);

        const statusPanel=document.createElement('section');
        statusPanel.className='compact-agency-status request-card-note request-payment-status';
        statusPanel.setAttribute('aria-live','polite');
        statusPanel.style.cssText='margin-top:12px;text-align:left;';
        const statusBadge=document.createElement('span');
        statusBadge.className='request-payment-badge';
        const statusMessage=document.createElement('p');
        statusMessage.className='request-payment-message';
        statusMessage.style.cssText='margin:8px 0 0;font-size:13px;line-height:1.55;color:#475569;';
        if(paid){
            statusBadge.textContent='Payment Verified · Booking Confirmed';
            statusBadge.dataset.state='paid';
            statusMessage.textContent='Your 15% booking advance is verified. Your trip is confirmed. Agency contact: '+String(b.agency_contact||'Contact unavailable');
        }else if(cancelled){
            statusBadge.textContent='Booking Cancelled';
            statusBadge.dataset.state='cancelled';
            statusMessage.textContent='This booking request has been cancelled.';
        }else if(denied){
            statusBadge.textContent='Request Declined';
            statusBadge.dataset.state='declined';
            statusMessage.textContent='The agency could not accept this request. You can explore other available packages.';
        }else if(hasSubmittedUtr){
            statusBadge.textContent='Payment Under Verification';
            statusBadge.dataset.state='verification';
            statusMessage.textContent='UTR submitted. Your booking will be confirmed once verified.';
        }else if(approved){
            statusBadge.textContent='Approved · Payment Pending';
            statusBadge.dataset.state='approved';
            statusMessage.textContent='Booking not confirmed yet — complete your 15% booking advance to confirm your trip and unlock vendor contact details.';
        }else{
            statusBadge.textContent='Awaiting Partner Approval';
            statusBadge.dataset.state='pending';
            statusMessage.textContent="Your request has been sent. You'll be able to pay and confirm once accepted.";
        }
        statusPanel.append(statusBadge,statusMessage);
        if(approved&&!paid&&!hasSubmittedUtr){
            const paymentButton=document.createElement('button');
            paymentButton.type='button';
            paymentButton.dataset.agencyRequestAction='payment';
            paymentButton.dataset.bookingId=String(b.id||'');
            paymentButton.textContent='Pay Advance to Confirm ('+moneyInr(platformCommissionAmount)+')';
            paymentButton.className='request-payment-primary';
            statusPanel.appendChild(paymentButton);
        }else if(approved&&!paid&&hasSubmittedUtr){
            const paymentButton=document.createElement('button');
            paymentButton.type='button';
            paymentButton.dataset.agencyRequestAction='payment';
            paymentButton.dataset.bookingId=String(b.id||'');
            paymentButton.textContent='View Payment Status';
            paymentButton.className='request-payment-secondary';
            statusPanel.appendChild(paymentButton);
        }
        card.appendChild(statusPanel);
        return card;
    };

    container.replaceChildren();
    const loading=document.createElement('div');
    loading.style.cssText='grid-column:1/-1;text-align:center;';
    appendAgencyText(loading,'h3','Loading your requests...');
    container.appendChild(loading);

    const {data,error}=await client.from('bookings').select('*').eq('customer_id',user.id).order('created_at',{ascending:false});
    if(error){
        console.error('Agency booking fetch error:',error);
        setAgencyRequestMessage('Unable to load your requests','Please try again after refreshing the page.');
        return;
    }
    if(!data||data.length===0){
        setAgencyRequestMessage('No requests found.','Search for packages to send a new booking request.',{
            label:'SEARCH FOR PACKAGES',
            onClick:()=>renderCustomerHomepage()
        });
        return;
    }

    container.replaceChildren();
    const bookingIds=data.map(booking=>Number(booking.id)).filter(Number.isFinite);
    let ledgersByBookingId={};
    if(bookingIds.length){
        const {data:paymentLedgers,error:ledgerError}=await client.from('agency_package_bookings')
            .select('id,legacy_booking_id,utr_number,payment_status,vendor_base_price,platform_token_amount,customer_total_amount,vendor_balance_amount,package_total_amount')
            .eq('customer_id',user.id).in('legacy_booking_id',bookingIds);
        if(ledgerError){console.error('Customer UTR ledger lookup failed:',ledgerError);}
        else{ledgersByBookingId=Object.fromEntries((paymentLedgers||[]).map(ledger=>[String(ledger.legacy_booking_id),ledger]));}
    }
    data.forEach(booking=>container.appendChild(renderAgencyBookingCard(booking,ledgersByBookingId[String(booking.id)]||null)));

    if(!container.dataset.agencyRequestDelegation){
        container.dataset.agencyRequestDelegation='1';
        container.addEventListener('click',event=>{
            const actionElement=event.target.closest('[data-agency-request-action]');
            if(!actionElement||!container.contains(actionElement))return;
            const bookingId=actionElement.dataset.bookingId;
            if(!bookingId)return;
            if(actionElement.dataset.agencyRequestAction==='cancel'){
                void window.cancelBookingWithPenalty(bookingId);
            }else if(actionElement.dataset.agencyRequestAction==='payment'){
                void window.openCustomerPassengerManifest(bookingId);
            }
        });
    }
};

/* Refresh My Trip Requests when a customer returns from WhatsApp or restores the tab. */
if (!window.__toursetuCustomerUtrRefreshBound) {
    window.__toursetuCustomerUtrRefreshBound = true;
    let lastCustomerUtrRefreshAt = 0;
    const refreshCustomerUtrRequests = () => {
        if (document.visibilityState === 'hidden') return;
        const title = document.getElementById('result-title');
        const container = document.getElementById('customer-pkg-list');
        if (!container || !title || !/my trip requests/i.test(title.textContent || '')) return;
        const now = Date.now();
        if (now - lastCustomerUtrRefreshAt < 700) return;
        lastCustomerUtrRefreshAt = now;
        if (typeof window.renderCustomerRequests === 'function') {
            window.renderCustomerRequests().catch(error => console.error('Customer UTR state refresh failed:', error));
        }
    };
    window.addEventListener('focus', refreshCustomerUtrRequests);
    window.addEventListener('pageshow', refreshCustomerUtrRequests);
    document.addEventListener('visibilitychange', refreshCustomerUtrRequests);
}


/* Persisted UTR confirmation: never send a submitted customer back to the manifest. */
window.openCustomerUtrConfirmation = function(booking, ledger) {
    const old=document.getElementById('customer-utr-confirmation-modal');if(old)old.remove();
    const utr=String(ledger?.utr_number||'');
    const state=String(ledger?.payment_status||'').toLowerCase();
    const verified=['confirmed','verified','paid'].includes(state)||String(booking?.status||'').toLowerCase()==='paid';
    const base=Number(ledger?.vendor_base_price??booking?.total_price??0);
    const commission=Number(ledger?.platform_token_amount??Math.round(base*.15*100)/100);
    const total=Number(ledger?.customer_total_amount??base+commission);
    const balance=Number(ledger?.vendor_balance_amount??base);
    const money=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v||0));
    const overlay=document.createElement('div');overlay.id='customer-utr-confirmation-modal';
    overlay.style.cssText='position:fixed;inset:0;z-index:100003;background:rgba(15,23,42,.78);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;';
    const dialog=document.createElement('section');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
    dialog.style.cssText='width:min(560px,100%);background:#fff;border-radius:18px;padding:24px;box-shadow:0 24px 70px rgba(0,0,0,.3);';
    const heading=document.createElement('h2');heading.textContent=verified?'✅ UTR Verified':'✅ UTR Submitted';heading.style.cssText='margin:0 0 8px;color:#123c35;';
    const intro=document.createElement('p');intro.textContent=verified?'Your 15% TourSetu commission has been verified. Your passenger manifest is already saved.':'Your 12-digit UTR is submitted and awaiting admin verification. Your passenger manifest is already saved.';intro.style.cssText='color:#475569;line-height:1.55;margin:0 0 16px;';
    const details=document.createElement('div');details.style.cssText='padding:14px;background:#f1f5f9;border-radius:12px;display:grid;gap:9px;margin-bottom:14px;';
    const row=(label,value)=>{const line=document.createElement('div');line.style.cssText='display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;';const l=document.createElement('span');l.textContent=label;l.style.color='#64748b';const v=document.createElement('strong');v.textContent=value;line.append(l,v);details.appendChild(line);};
    row('Booking ID',String(booking?.id||''));row('Submitted 12-digit UTR',utr||'Not available');row('Vendor Base Price (100%)',money(base));row('TourSetu Commission (15%)',money(commission));row('Customer Total',money(total));row('Verification Status',verified?'Verified':'Pending admin verification');
    const balanceBox=document.createElement('div');balanceBox.style.cssText='padding:15px;background:#ecfdf5;border:2px solid #10b981;border-radius:12px;color:#064e3b;line-height:1.55;margin-bottom:16px;';
    const balanceTitle=document.createElement('strong');balanceTitle.textContent='100% Vendor Base Price — '+money(balance);balanceTitle.style.cssText='display:block;font-size:17px;margin-bottom:5px;';
    const balanceText=document.createElement('span');balanceText.textContent='Tour start date par vendor base price ka 100% seedhe agency ko pay karein. TourSetu commission alag se upfront pay hota hai.';balanceText.style.fontWeight='700';balanceBox.append(balanceTitle,balanceText);
    const actions=document.createElement('div');actions.style.cssText='display:grid;gap:10px;';
    const whatsapp=document.createElement('a');whatsapp.href='https://wa.me/919286166994?text='+encodeURIComponent(['TourSetu booking UTR status','Booking ID: '+booking.id,'12-digit UTR: '+(utr||'Not available'),'Status: '+(verified?'Verified':'Pending admin verification')].join('\n'));whatsapp.target='_blank';whatsapp.rel='noopener noreferrer';whatsapp.textContent='Notify Admin on WhatsApp';whatsapp.style.cssText='display:block;text-align:center;padding:13px;background:#128c7e;color:#fff;border-radius:9px;text-decoration:none;font-weight:800;';
    const close=document.createElement('button');close.type='button';close.textContent='Close';close.style.cssText='padding:12px;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:9px;font-weight:700;cursor:pointer;';close.addEventListener('click',()=>overlay.remove());
    actions.append(whatsapp,close);dialog.append(heading,intro,details,balanceBox,actions);overlay.appendChild(dialog);overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});document.body.appendChild(overlay);
};
/* =========================================================================
   CUSTOMER PASSENGER MANIFEST — required before payment
   Aadhaar images are stored in a private bucket; never expose a public URL.
   ========================================================================= */
window.openCustomerPassengerManifest = async function(bookingId) {
    const client = getClient();
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) { alert('Please sign in again before continuing.'); return; }

    const { data: booking, error: bookingError } = await client.from('bookings')
        .select('id,customer_id,status,total_price,package_title,travel_date,package_id,agency_id')
        .eq('id', String(bookingId)).eq('customer_id', user.id).single();
    if (bookingError || !booking) { alert('Booking could not be verified. Please refresh and try again.'); return; }
    // Check the customer's own persisted UTR before any manifest UI or approval gate.
    const {data:existingLedger,error:ledgerError}=await client.from('agency_package_bookings')
        .select('id,utr_number,payment_status,vendor_base_price,platform_token_amount,customer_total_amount,vendor_balance_amount,package_total_amount')
        .eq('legacy_booking_id',Number(booking.id)).eq('customer_id',user.id).maybeSingle();
    if(ledgerError){console.error('Existing customer UTR status lookup failed:',ledgerError);alert('Payment status could not be checked safely. Please refresh and try again.');return;}
    const paymentState=String(existingLedger?.payment_status||'').toLowerCase();
    if(existingLedger && ['pending_verification','utr_submitted','confirmed','verified','paid'].includes(paymentState)){window.openCustomerUtrConfirmation(booking,existingLedger);return;}
    if (!['approved','confirmed'].includes(String(booking.status || '').toLowerCase())) {
        alert('Payment is available only after the agency approves your request.'); return;
    }

    const overlay = document.createElement('div');
    overlay.id = 'customer-passenger-manifest-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:18px;overflow:auto;';
    const panel = document.createElement('div');
    panel.style.cssText = 'background:#fff;width:min(680px,100%);max-height:92vh;overflow:auto;border-radius:18px;padding:26px;box-shadow:0 24px 70px rgba(0,0,0,.25);';
    const title = document.createElement('h2');
    title.textContent = 'Customer Passenger Manifest';
    title.style.cssText = 'margin:0 0 6px;color:#1f2937;';
    const intro = document.createElement('p');
    intro.textContent = 'Please complete all passenger and pickup details before continuing to payment.';
    intro.style.cssText = 'margin:0 0 20px;color:#64748b;font-size:14px;line-height:1.5;';
    const form = document.createElement('form');
    form.noValidate = true;
    form.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:14px;';
    const makeField = (labelText, name, type, placeholder, required=true) => {
        const wrap = document.createElement('label');
        wrap.style.cssText = 'display:flex;flex-direction:column;gap:7px;color:#334155;font-size:13px;font-weight:700;';
        const label = document.createElement('span'); label.textContent = labelText + (required ? ' *' : '');
        const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
        input.name = name;
        if (type !== 'textarea') input.type = type;
        input.placeholder = placeholder || '';
        input.required = required;
        input.autocomplete = name === 'leaderName' ? 'name' : name === 'whatsapp' ? 'tel' : 'off';
        input.style.cssText = 'box-sizing:border-box;width:100%;min-height:44px;padding:11px 12px;border:1px solid #cbd5e1;border-radius:9px;background:#fff;color:#0f172a;font:inherit;';
        if (type === 'textarea') { input.rows = 3; input.style.resize = 'vertical'; }
        wrap.append(label,input);
        return {wrap,input};
    };
    const name = makeField('Leader Traveler Name','leaderName','text','Full name');
    const whatsapp = makeField('WhatsApp Mobile Number','whatsapp','tel','10-digit mobile number');
    whatsapp.input.inputMode = 'numeric'; whatsapp.input.maxLength = 15;
    const pickup = makeField('Exact Pickup Address','pickupAddress','textarea','House / hotel, street, landmark, city, PIN code');
    pickup.wrap.style.gridColumn = '1 / -1';
    const adults = makeField('Adults (12+ years)','adults','number','0');
    adults.input.min = '0'; adults.input.step = '1'; adults.input.value = '1';
    const kids = makeField('Kids (under 12 years)','kids','number','0');
    kids.input.min = '0'; kids.input.step = '1'; kids.input.value = '0';
    const totalWrap = document.createElement('div');
    totalWrap.style.cssText = 'grid-column:1/-1;padding:12px 14px;background:#f1f5f9;border-radius:9px;color:#334155;font-weight:700;';
    const totalLabel = document.createElement('span'); totalLabel.textContent = 'Total Number of Passengers (Adults + Kids): ';
    const totalValue = document.createElement('strong'); totalValue.textContent = '1';
    totalWrap.append(totalLabel,totalValue);
    const updateTotal = () => { totalValue.textContent = String(Math.max(0, Number(adults.input.value)||0) + Math.max(0, Number(kids.input.value)||0)); };
    adults.input.addEventListener('input',updateTotal); kids.input.addEventListener('input',updateTotal);
    const idProof = makeField('Leader Traveler Aadhaar Card Photo','aadhaarPhoto','file','');
    idProof.input.accept = 'image/jpeg,image/png,image/webp';
    idProof.input.setAttribute('aria-describedby','manifest-aadhaar-help');
    const help = document.createElement('small');
    help.id = 'manifest-aadhaar-help';
    help.textContent = 'Upload a clear image (JPG, PNG or WebP), max 5 MB. Aadhaar is sensitive personal data; upload only if required for this trip.';
    help.style.cssText = 'font-weight:400;color:#64748b;line-height:1.45;';
    idProof.wrap.appendChild(help); idProof.wrap.style.gridColumn = '1 / -1';
    const consentWrap = document.createElement('label');
    consentWrap.style.cssText = 'grid-column:1/-1;display:flex;align-items:flex-start;gap:9px;color:#475569;font-size:12px;line-height:1.5;';
    const consent = document.createElement('input'); consent.type='checkbox'; consent.required=true; consent.style.marginTop='3px';
    const consentText = document.createElement('span');
    consentText.textContent = 'I confirm these details are accurate and consent to sharing necessary trip details with the assigned agency for booking operations.';
    consentWrap.append(consent,consentText);
    const errorText = document.createElement('p');
    errorText.style.cssText = 'grid-column:1/-1;color:#b91c1c;font-size:13px;margin:0;';
    errorText.hidden = true;
    const actions = document.createElement('div');
    actions.style.cssText = 'grid-column:1/-1;display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;margin-top:5px;';
    const cancel = document.createElement('button'); cancel.type='button'; cancel.textContent='Cancel';
    cancel.style.cssText='padding:11px 18px;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:9px;font-weight:700;cursor:pointer;';
    cancel.addEventListener('click',()=>overlay.remove());
    const submit = document.createElement('button'); submit.type='submit'; submit.textContent='Save Manifest & Continue to Payment';
    submit.style.cssText='padding:11px 18px;border:0;background:#16a34a;color:#fff;border-radius:9px;font-weight:800;cursor:pointer;';
    actions.append(cancel,submit);
    form.append(name.wrap,whatsapp.wrap,pickup.wrap,adults.wrap,kids.wrap,totalWrap,idProof.wrap,consentWrap,errorText,actions);
    panel.append(title,intro,form); overlay.appendChild(panel);
    overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});
    document.addEventListener('keydown', function esc(e){if(e.key==='Escape'&&document.body.contains(overlay)){overlay.remove();document.removeEventListener('keydown',esc);}});
    document.body.appendChild(overlay);
    name.input.focus();

    form.addEventListener('submit', async event => {
        event.preventDefault();
        errorText.hidden = true;
        const leaderName = name.input.value.trim();
        const mobile = whatsapp.input.value.replace(/[\s()+-]/g,'');
        const address = pickup.input.value.trim();
        const adultCount = Number(adults.input.value);
        const kidCount = Number(kids.input.value);
        const file = idProof.input.files && idProof.input.files[0];
        if (address.length < 5 || address.length > 1000) {
            errorText.textContent = 'Please enter a complete pickup address (5–1000 characters), including a street or landmark and city.';
            errorText.hidden = false;
            pickup.input.focus();
            return;
        }
        if (!leaderName || !/^\d{10,15}$/.test(mobile) || !Number.isInteger(adultCount) || !Number.isInteger(kidCount) || adultCount < 0 || kidCount < 0 || adultCount + kidCount < 1 || !file || !consent.checked) {
            errorText.textContent = 'Please complete every required field, enter a valid WhatsApp number, add at least one passenger, upload the Aadhaar photo, and accept the confirmation.';
            errorText.hidden = false; return;
        }
        if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5*1024*1024) {
            errorText.textContent = 'Aadhaar photo must be JPG, PNG or WebP and no larger than 5 MB.';
            errorText.hidden = false; return;
        }
        submit.disabled = true; cancel.disabled = true; submit.textContent = 'Saving securely…';
        try {
            const extension = ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[file.type];
            const path = user.id + '/' + String(booking.id) + '/' + crypto.randomUUID() + '.' + extension;
            const {error: uploadError} = await client.storage.from('passenger-manifests').upload(path,file,{upsert:false,contentType:file.type,cacheControl:'3600'});
            if (uploadError) throw new Error('Secure ID photo upload failed. Please contact support if this continues.');
            const {error: saveError} = await client.from('customer_passenger_manifests').upsert({
                booking_id: String(booking.id), customer_id: user.id, leader_traveler_name: leaderName,
                whatsapp_mobile_number: mobile, aadhaar_photo_path: path, exact_pickup_address: address,
                adults_count: adultCount, kids_count: kidCount, total_passengers: adultCount + kidCount,
                consented_at: new Date().toISOString()
            },{onConflict:'booking_id'});
            if (saveError) {
                console.error('Passenger manifest database save failed:', {
                    code: saveError.code,
                    message: saveError.message,
                    details: saveError.details,
                    hint: saveError.hint
                });
                await client.storage.from('passenger-manifests').remove([path]);
                if (saveError.code === '23514' && String(saveError.message || '').includes('exact_pickup_address')) {
                    throw new Error('Please enter a complete pickup address (at least 5 characters). No payment was started.');
                }
                throw new Error('Manifest could not be saved. Please retry; no payment was started.');
            }
            // Keep the saved manifest and expose a retry action if the payment destination
            // or existing gateway is temporarily unavailable.
            // without re-uploading Aadhaar or submitting the manifest a second time.
            const openManualUpiModal = () => {
                const baseAmount=Number(booking.total_price);
                if(!Number.isFinite(baseAmount)||baseAmount<=0)throw new Error('This approved booking does not have a valid vendor base price. Please contact TourSetu support.');
                const tokenAmount=Math.round(baseAmount*.15*100)/100;
                const totalAmount=Math.round((baseAmount+tokenAmount)*100)/100;
                const vendorBalance=baseAmount;
                const upiId = 'manish66884@okicici';
                const money = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(value);
                const overlay = document.createElement('div');
                overlay.id = 'customer-manual-upi-modal';
                overlay.setAttribute('role','presentation');
                overlay.style.cssText = 'position:fixed;inset:0;z-index:100002;background:rgba(15,23,42,.78);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;';
                const dialog = document.createElement('section');
                dialog.setAttribute('role','dialog');
                dialog.setAttribute('aria-modal','true');
                dialog.setAttribute('aria-labelledby','customer-manual-upi-title');
                dialog.style.cssText = 'width:min(620px,100%);max-height:94vh;overflow:auto;background:#fff;border-radius:18px;padding:22px;box-shadow:0 24px 70px rgba(0,0,0,.3);';
                const header = document.createElement('div');
                header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;';
                const heading = document.createElement('h2');
                heading.id = 'customer-manual-upi-title';
                heading.textContent = 'Manual UPI Payment';
                heading.style.cssText = 'margin:0;color:#123c35;font-size:22px;';
                const close = document.createElement('button');
                close.type = 'button'; close.textContent = '✕'; close.setAttribute('aria-label','Close payment window');
                close.style.cssText = 'border:0;background:#f1f5f9;border-radius:9px;padding:9px 12px;cursor:pointer;font-size:18px;';
                close.addEventListener('click',()=>overlay.remove());
                header.append(heading,close);
                const introText = document.createElement('p');
                introText.textContent = 'Pay TourSetu’s 15% platform commission upfront via UPI. The agency receives its full 100% vendor base price directly from you on the tour start date.';
                introText.style.cssText = 'color:#475569;line-height:1.5;margin:10px 0 16px;';
                const summary = document.createElement('div');
                summary.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;';
                const amountCard = (label,value,emphasis=false) => {
                    const card=document.createElement('div');
                    card.style.cssText='padding:13px;border-radius:10px;background:'+(emphasis?'#ecfdf5':'#f1f5f9')+';display:flex;flex-direction:column;gap:5px;';
                    const caption=document.createElement('span');caption.textContent=label;caption.style.cssText='font-size:12px;color:#475569;';
                    const amount=document.createElement('strong');amount.textContent=money(value);amount.style.cssText='font-size:18px;color:'+(emphasis?'#047857':'#0f172a')+';';
                    card.append(caption,amount);return card;
                };
                summary.append(
                    amountCard('Vendor Base Price (100%) — payable to agency on tour start',vendorBalance),
                    amountCard('TourSetu Platform Commission (15%) — due now',tokenAmount,true),
                    amountCard('Customer Total (Base + Commission)',totalAmount)
                );
                const qrArea=document.createElement('div');
                qrArea.style.cssText='display:flex;align-items:center;gap:18px;flex-wrap:wrap;padding:14px;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:16px;';
                const qr=document.createElement('img');qr.alt='Booking-specific TourSetu UPI QR code with the exact 15% platform commission amount';qr.style.cssText='width:150px;height:150px;object-fit:contain;border-radius:8px;';
                const payDetails=document.createElement('div');payDetails.style.cssText='display:flex;flex-direction:column;gap:9px;flex:1;min-width:180px;';
                const upiLabel=document.createElement('span');upiLabel.textContent='UPI ID';upiLabel.style.cssText='font-size:12px;color:#64748b;';
                const upiValue=document.createElement('strong');upiValue.textContent=upiId;upiValue.style.cssText='font-size:17px;color:#123c35;overflow-wrap:anywhere;';
                const copy=document.createElement('button');copy.type='button';copy.textContent='Copy UPI ID';copy.style.cssText='padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#123c35;font-weight:700;cursor:pointer;align-self:flex-start;';
                copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(upiId);copy.textContent='Copied';}catch{copy.textContent='Copy unavailable';}});
                const upiParams=new URLSearchParams({pa:upiId,pn:'TourSetu',am:tokenAmount.toFixed(2),cu:'INR',tn:'TourSetu Booking '+booking.id+' UTR'});
                const upiUri='upi://pay?'+upiParams.toString();
                qr.src='https://api.qrserver.com/v1/create-qr-code/?size=240x240&format=png&data='+encodeURIComponent(upiUri);
                qr.addEventListener('error',()=>{qr.alt='QR unavailable. Use Open UPI App or copy the UPI ID.';qr.style.display='none';});
                const upiPay=document.createElement('a');upiPay.href=upiUri;upiPay.textContent='Open UPI App';upiPay.style.cssText='display:inline-block;padding:10px 14px;background:#0f766e;color:#fff;border-radius:8px;text-decoration:none;font-weight:700;align-self:flex-start;';
                payDetails.append(upiLabel,upiValue,copy,upiPay);qrArea.append(qr,payDetails);
                const utrForm=document.createElement('form');
                utrForm.style.cssText='display:grid;gap:10px;';
                const utrLabel=document.createElement('label');utrLabel.textContent='12-digit UTR / UPI transaction reference *';utrLabel.style.cssText='font-weight:700;color:#334155;font-size:13px;';
                const utrInput=document.createElement('input');utrInput.type='text';utrInput.inputMode='numeric';utrInput.autocomplete='off';utrInput.maxLength=12;utrInput.minLength=12;utrInput.pattern='[0-9]{12}';utrInput.required=true;utrInput.placeholder='Enter exactly 12 digits';utrInput.style.cssText='width:100%;box-sizing:border-box;min-height:48px;padding:12px;border:1px solid #cbd5e1;border-radius:9px;font-size:16px;';
                utrLabel.appendChild(utrInput);
                const submitUtr=document.createElement('button');submitUtr.type='submit';submitUtr.textContent='Submit 12-digit UTR';submitUtr.style.cssText='min-height:48px;border:0;border-radius:9px;background:#16a34a;color:#fff;font-weight:800;font-size:15px;cursor:pointer;';
                const status=document.createElement('p');status.setAttribute('role','status');status.style.cssText='margin:0;color:#334155;font-size:13px;line-height:1.5;';
                utrForm.append(utrLabel,submitUtr,status);
                utrForm.addEventListener('submit',async event=>{
                    event.preventDefault();
                    const utr=utrInput.value.trim();
                    if(!/^\d{12}$/.test(utr)){status.textContent='UTR must contain exactly 12 digits.';return;}
                    submitUtr.disabled=true;submitUtr.textContent='Submitting…';
                    let result;
                    try {
                        result=await client.rpc('submit_agency_booking_utr',{p_booking_id:Number(booking.id),p_utr_number:utr});
                    } catch (submitError) {
                        status.textContent=submitError?.message||'Network error while submitting UTR. Please retry.';
                        submitUtr.disabled=false;submitUtr.textContent='Submit 12-digit UTR';return;
                    }
                    if(result.error){status.textContent=result.error.message||'Unable to submit UTR. Please retry.';submitUtr.disabled=false;submitUtr.textContent='Submit 12-digit UTR';return;}
                    status.textContent='UTR submitted successfully. Booking '+booking.id+' is pending admin verification.';
                    utrInput.disabled=true;submitUtr.disabled=true;submitUtr.textContent='UTR submitted';
                    overlay.remove();
                    window.openCustomerUtrConfirmation({...booking,status:'utr_submitted'},{utr_number:utr,payment_status:'pending_verification',vendor_base_price:baseAmount,platform_token_amount:tokenAmount,customer_total_amount:totalAmount,vendor_balance_amount:vendorBalance,package_total_amount:baseAmount});
                    return;
                    const phoneDigits=mobile.replace(/\D/g,'');
                    const customerPhone=phoneDigits.length===12&&phoneDigits.startsWith('91')?phoneDigits.slice(2):phoneDigits.slice(-10);
                    const message=[
                        'TourSetu booking / UTR submitted',
                        'Booking ID: '+booking.id,
                        'Package: '+(booking.package_title||'Agency package'),
                        'Customer: '+leaderName,
                        'Phone: '+customerPhone,
                        '15% Platform Token: '+money(tokenAmount),
                        '12-digit UTR: '+utr
                    ].join('\n');
                    const whatsapp=document.createElement('a');
                    whatsapp.href='https://wa.me/919286166994?text='+encodeURIComponent(message);
                    whatsapp.target='_blank';whatsapp.rel='noopener noreferrer';
                    whatsapp.textContent='Notify Admin on WhatsApp';
                    whatsapp.style.cssText='display:block;text-align:center;padding:13px;margin-top:10px;background:#128c7e;color:#fff;border-radius:9px;text-decoration:none;font-weight:800;';
                    utrForm.appendChild(whatsapp);
                });
                dialog.append(header,introText,summary,qrArea,utrForm);
                overlay.appendChild(dialog);
                overlay.addEventListener('click',event=>{if(event.target===overlay)overlay.remove();});
                document.body.appendChild(overlay);
                utrInput.focus();
            };
            const openPaymentCheckout = async () => {
                // All approved Customer Agency bookings use the manual UPI modal.
                // The approved booking's saved amount is the 100% vendor base; the 15% commission is added on top.
                if (/^\d+$/.test(String(booking.package_id || '')) && booking.agency_id) {
                    openManualUpiModal();
                    return;
                }

                // Non-Agency legacy payment flows retain their existing Razorpay path.
                let gatewayResult;
                try {
                    gatewayResult = await client.functions.invoke('create-razorpay-order',{body:{bookingId:String(booking.id)}});
                } catch (_) {
                    gatewayResult = {error:new Error('Payment gateway setup is unavailable.')};
                }
                if (gatewayResult?.error || !gatewayResult?.data?.orderId || !gatewayResult?.data?.keyId || !window.Razorpay) {
                    paymentButton.disabled = false;
                    paymentButton.textContent = 'Retry Payment';
                    paymentStatus.textContent = 'Manifest saved securely. Payment has not been taken yet. Please retry when checkout is available.';
                    paymentStatus.hidden = false;
                    return;
                }
                const order = gatewayResult.data;
                overlay.remove();
                const checkout = new window.Razorpay({
                    key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency || 'INR',
                    name: 'TourSetu', description: booking.package_title || 'Tour booking',
                    prefill: {name:leaderName, contact:mobile},
                    notes: {booking_id:String(booking.id)},
                    handler: async response => {
                        const verified = await client.functions.invoke('verify-razorpay-payment',{body:{bookingId:String(booking.id),...response}});
                        if (verified.error || !verified.data?.verified) {
                            alert('Payment verification is pending. Do not pay again; please contact TourSetu support.');
                            return;
                        }
                        alert('Payment verified successfully.');
                        await window.renderCustomerRequests();
                    },
                    modal: {ondismiss:()=>window.renderCustomerRequests()}
                });
                checkout.open();
            };
            form.hidden = true;
            intro.textContent = 'Passenger Manifest saved securely. Continue to payment below.';
            const paymentStatus = document.createElement('p');
            paymentStatus.hidden = true;
            paymentStatus.setAttribute('role','status');
            paymentStatus.style.cssText = 'color:#b45309;font-size:14px;line-height:1.5;';
            const paymentButton = document.createElement('button');
            paymentButton.type = 'button';
            paymentButton.textContent = 'Proceed to Payment';
            paymentButton.style.cssText = 'width:100%;min-height:48px;margin-top:12px;border:0;border-radius:10px;background:#0f766e;color:#fff;font-weight:800;font-size:16px;cursor:pointer;';
            paymentButton.addEventListener('click', async () => {
                paymentButton.disabled = true;
                paymentButton.textContent = 'Opening payment…';
                try {
                    await openPaymentCheckout();
                } finally {
                    paymentButton.disabled = false;
                    paymentButton.textContent = 'Proceed to Payment';
                }
            });
            panel.append(paymentStatus,paymentButton);
            await openPaymentCheckout();
        } catch (err) {
            console.error('Passenger manifest save failed:',err);
            errorText.textContent = err?.message || 'Unable to save passenger manifest. Please try again.';
            errorText.hidden = false;
            submit.disabled = false; cancel.disabled = false; submit.textContent = 'Save Manifest & Continue to Payment';
        }
    });
};

/* =========================================================================
   🎒 AGENCY BOOKING PAYMENT CONFIRMATION
   ========================================================================= */
window.simulatePayment = async function(bookingId) {
    const client = getClient();
    const confirmed = confirm("Have you completed the payment using the agency payment details?\n\nClick OK only after payment is actually completed.");
    if (!confirmed) return;
    try {
        const { data: { user } } = await client.auth.getUser();
        if (!user) { alert("Please login first."); return; }

        const { data: booking, error: fetchError } = await client
            .from('bookings')
            .select('*')
            .eq('id', bookingId)
            .eq('customer_id', user.id)
            .single();

        if (fetchError) throw fetchError;
        if (!['approved','confirmed'].includes(String(booking.status || '').toLowerCase())) {
            alert("Payment cannot be confirmed until the agency approves the booking.");
            return;
        }

        const { error } = await client
            .from('bookings')
            .update({ status: 'paid' })
            .eq('id', bookingId)
            .eq('customer_id', user.id);

        if (error) throw error;

        alert("✅ Payment marked as paid. The referral commission ledger has been updated.");
        await renderCustomerRequests();
    } catch (err) {
        console.error("Agency Payment Confirmation Error:", err);
        alert("Payment confirmation failed: " + err.message);
    }
};

window.cancelBookingWithPenalty = async function(id) {
    const disclaimer = "The 15% TourSetu Platform Commission is non-refundable once the booking is confirmed.\n\nDo you agree to proceed with the cancellation?";
    
    if (!confirm(disclaimer)) return;

    const client = getClient();
    try {
        const { error } = await client
            .from('bookings')
            .update({ status: 'cancelled' })
            .eq('id', id);

        if (!error) {
            alert("Booking Cancelled successfully.");
            renderCustomerRequests();
        } else {
            throw error;
        }
    } catch (e) {
        alert("Error during cancellation: " + e.message);
    }
};

window.updateLivePrice = function() {
    let base = 0;
    document.querySelectorAll('.book-v-check:checked').forEach(function(checkbox) {
        const rate = Number.parseFloat(checkbox.dataset.rate) || 0;
        const qtyInput = checkbox.closest('.book-v-row')?.querySelector('.book-v-qty');
        base += rate * Math.max(1, Number.parseInt(qtyInput?.value, 10) || 1);
    });
    document.querySelectorAll('.book-trek-check:checked').forEach(function(checkbox) {
        const rate = Number.parseFloat(checkbox.dataset.rate) || 0;
        const qtyInput = document.getElementById('qty-' + checkbox.dataset.id);
        base += rate * Math.max(1, Number.parseInt(qtyInput?.value, 10) || 1);
    });
    base += Math.max(0, Number(window.currentPickupDistanceCharge) || 0);
    const commission = Math.round(base * 0.15 * 100) / 100, total = base + commission;
    const money = value => '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    const baseEl = document.getElementById('live-base-display');
    const commissionEl = document.getElementById('live-commission-display');
    const totalEl = document.getElementById('live-total-display');
    if (baseEl) baseEl.textContent = money(base);
    if (commissionEl) commissionEl.textContent = '+ ' + money(commission);
    if (totalEl) totalEl.textContent = money(total);
};

window.toggleQtyInput = (id) => {
    const container = document.getElementById(`qty-container-${id}`);
    const checkbox = document.querySelector(`.book-v-check[data-id="${id}"]`);
    if (container) container.style.display = checkbox.checked ? 'block' : 'none';
    updateLivePrice();
};

/* ============================================================
   CUSTOMER PICKUP DISTANCE PRICING
   Uses Nominatim geocoding + OSRM road distance.
   ============================================================ */
const UTTARAKHAND_PICKUP_CITIES = window.TOURSETU_UK_CITIES || ["Almora","Ranikhet","Dwarahat","Chaukhutia","Bhikiyasen","Bageshwar","Kapkot","Garur","Champawat","Banbasa","Tanakpur","Lohaghat","Pati","Gopeshwar","Joshimath","Gauchar","Karnaprayag","Nandprayag","Badrinath","Pokhari","Tharali","Gairsain","Pipalkoti","Nandanagar","Dehradun","Rishikesh","Vikasnagar","Mussoorie","Herbertpur","Selaqui","Doiwala","Haridwar","Roorkee","Adampur-Sultanpur","Dhandera","Imlikhera","Padligurjar","Rampur","Manglaur","Jhabreda","Laksar","Landhaura","Shivalik Nagar","Bhagwanpur","Piran Kaliyer","Haldwani","Ramnagar","Bhowali","Kaladhungi","Lalkuan","Nainital","Bhimtal","Pauri","Srinagar","Swargashram-Jaunk","Satpuli","Dogadda","Kotdwar","Thalisain","Pithoragarh","Dharchula","Didihat","Gangolihat","Berinag","Munsyari","Rudraprayag","Kedarnath","Augustmuni","Tilwara","Ukhimath","Guptkashi","Tehri","Narendranagar","Chamba","Muni-ki-Reti","Kirtinagar","Devprayag","Gaja","Ghansali","Lambgaon","Chamiyala","Tapovan","Gadarpur","Jaspur","Kichha","Sitarganj","Bazpur","Khatima","Mahuakheraganj","Mahuwadawara","Sultanpur","Kelakheda","Dineshpur","Shaktigarh","Nanakmatta","Gularbhoj","Kashipur","Rudrapur","Nagla","Lalpur","Garhinegi","Seroli Kalan","Uttarkashi","Barkot","Chinyalisaur","Gangotri","Purola","Naugaon"];

/* One canonical city dataset shared by customer search and agency packages. */
window.TOURSETU_COMPLETE_CITY_DATA = Object.freeze({
    ...locationData,
    Uttarakhand: UTTARAKHAND_PICKUP_CITIES
});
window.getTourSetuCitiesForState = function(state) {
    const source = window.TOURSETU_COMPLETE_CITY_DATA?.[state];
    return Array.isArray(source) ? [...new Set(source.filter(city => city != null && String(city).trim()).map(city => String(city).trim()))] : [];
};
window.updateCityDropdown = function() {
    const stateSelect = document.getElementById('search-state');
    const citySelect = document.getElementById('search-start');
    if (!stateSelect || !citySelect) return;
    const selectedState = stateSelect.value;
    const previousCity = citySelect.value;
    citySelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = selectedState ? 'Select City' : 'Select State First';
    citySelect.appendChild(placeholder);
    window.getTourSetuCitiesForState(selectedState).sort((a, b) => a.trim().localeCompare(b.trim(), undefined, { sensitivity: 'base' })).forEach(city => {
        const option = document.createElement('option');
        option.value = city;
        option.textContent = city;
        citySelect.appendChild(option);
    });
    window.sortTourSetuLocationDropdowns?.(citySelect);
    if (previousCity && [...citySelect.options].some(option => option.value === previousCity)) citySelect.value = previousCity;
};
window.currentPickupDistanceCharge = 0;
window.currentPickupDistanceKm = 0;
window.pickupDistanceRequestId = 0;

window.updatePickupDistancePreview = async function() {
    const cityEl=document.getElementById('cust-city');
    const distanceEl=document.getElementById('pickup-distance-value');
    const chargeEl=document.getElementById('pickup-distance-charge');
    if(!cityEl||!distanceEl||!chargeEl) return;

    const customerCity=cityEl.value.trim();
    const packageData=window.currentBookingPackage||{};
    const startingCity=String(packageData.starting_location||'').trim();
    const pickupKmRate=Number(packageData.pickup_km_rate)||0;
    const requestId=++window.pickupDistanceRequestId;

    window.currentPickupDistanceCharge=0;
    window.currentPickupDistanceKm=0;
    if(typeof window.updateLivePrice==='function') window.updateLivePrice();

    if(!customerCity){distanceEl.innerText='Select a city';chargeEl.innerText='₹0';return;}
    if(!startingCity){distanceEl.innerText='Agency starting city unavailable';chargeEl.innerText='₹0';return;}
    if(pickupKmRate<=0){distanceEl.innerText='Rate not configured';chargeEl.innerText='₹0';return;}
    if(startingCity.toLowerCase()===customerCity.toLowerCase()){distanceEl.innerText='0 km';chargeEl.innerText='₹0';return;}

    distanceEl.innerText='Calculating...';chargeEl.innerText='...';
    try{
        const result=await calculatePackagePickupDistance(startingCity,customerCity,pickupKmRate);
        if(requestId!==window.pickupDistanceRequestId)return;
        window.currentPickupDistanceKm=result.distanceKm;
        window.currentPickupDistanceCharge=result.charge;
        distanceEl.innerText=`${result.distanceKm.toLocaleString('en-IN')} km`;
        chargeEl.innerText=`₹${result.charge.toLocaleString('en-IN')}`;
        if(typeof window.updateLivePrice==='function')window.updateLivePrice();
    }catch(error){
        if(requestId!==window.pickupDistanceRequestId)return;
        console.error('Pickup distance preview error:',error);
        distanceEl.innerText='Distance unavailable';chargeEl.innerText='₹0';
        if(typeof window.updateLivePrice==='function')window.updateLivePrice();
    }
};

async function calculatePackagePickupDistance(packageStartLocation, customerPickupAddress, pickupKmRate) {
    const rate=Number(pickupKmRate)||0;
    if(rate<=0) return {distanceKm:0,charge:0,origin:packageStartLocation,destination:customerPickupAddress};
    const geocode=async(query)=>{
        const response=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&q=${encodeURIComponent(query)}`,{headers:{'Accept-Language':'en-IN'}});
        if(!response.ok) throw new Error("Unable to find pickup location.");
        const results=await response.json();
        if(!results.length) throw new Error(`Location not found: ${query}`);
        return {lat:Number(results[0].lat),lon:Number(results[0].lon),displayName:results[0].display_name};
    };
    const origin=await geocode(packageStartLocation+", Uttarakhand, India");
    const destination=await geocode(customerPickupAddress+", Uttarakhand, India");
    const routeResponse=await fetch(`https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`);
    if(!routeResponse.ok) throw new Error("Unable to calculate pickup road distance.");
    const routeData=await routeResponse.json();
    const route=routeData.routes?.[0];
    if(!route) throw new Error("No drivable route found between package and pickup locations.");
    const distanceKm=Number((route.distance/1000).toFixed(2));
    return {distanceKm,charge:Number((distanceKm*rate).toFixed(2)),origin:origin.displayName,destination:destination.displayName};
}

window.handleBookingInquiry = async function(packageId,packageTitle,agencyId,agencyEmail,submitButton){
    const unlock = () => { if (submitButton) { submitButton.disabled = false; submitButton.textContent = 'SEND BOOKING REQUEST'; } };
    const client=getClient();
    let user = null;
    try { const authResult = await client.auth.getUser(); user = authResult.data?.user || null; if (authResult.error) throw authResult.error; }
    catch (error) { unlock(); alert('❌ ' + (error?.message || 'Unable to verify your login.')); return; }
    if(!user){unlock();alert("❌ Please login again before sending a booking request.");return;}
    const pickupLocation=document.getElementById('cust-pickup-location')?.value.trim()||'';
    const pickupTime=document.getElementById('cust-pickup-time')?.value||'';
    const phone=document.getElementById('cust-phone')?.value.trim()||'';
    const travelDate=document.getElementById('cust-travel-date')?.value||'';
    const pickupCity=document.getElementById('cust-city')?.value.trim()||'';
    if(!pickupCity){unlock();alert("❌ Please select your pickup city.");document.getElementById('cust-city')?.focus();return;}
    if(!pickupLocation||!pickupTime||!phone||!travelDate){unlock();alert("❌ Enter exact pickup location, preferred pickup time, travel date and 10-digit mobile number.");return;}
    if(!/^[6-9]\d{9}$/.test(phone)){unlock();alert("❌ Please enter a valid 10-digit mobile number.");return;}
    const policy=document.getElementById('policy-consent');
    if(policy&&!policy.checked){unlock();alert("❌ Please accept the Cancellation & Refund Policy.");return;}
    await window.updatePickupDistancePreview();
    const distanceStatus=document.getElementById('pickup-distance-value')?.textContent||'';
    const packageStart=String(window.currentBookingPackage?.starting_location||'').trim();
    const pickupRate=Number(window.currentBookingPackage?.pickup_km_rate)||0;
    if(pickupRate>0 && pickupCity.toLowerCase()!==packageStart.toLowerCase() && (!packageStart || distanceStatus==='Distance unavailable' || distanceStatus==='Agency starting city unavailable')){
        unlock();alert("❌ Pickup distance could not be calculated. Please choose the city again or try later.");return;
    }
    let totalPrice=0;
    const selectedVehicles=Array.from(document.querySelectorAll('.book-v-check:checked')).map(el=>{
        const id=String(el.dataset.id||''), rate=Number.parseFloat(el.dataset.rate)||0;
        const qty=Math.max(1,Number.parseInt(el.closest('.book-v-row')?.querySelector('.book-v-qty')?.value,10)||1);
        const label=String(el.dataset.label||'Vehicle');
        totalPrice+=rate*qty; return `${qty}x ${label}`;
    });
    if(!selectedVehicles.length){unlock();alert("❌ Please select at least one vehicle to book.");return;}
    totalPrice += Math.max(0, Number(window.currentPickupDistanceCharge) || 0);
    const addonValues={keda_ghoda_qty:0,keda_dandi_qty:0,keda_kandi_qty:0,keda_pitthu_qty:0,vaishno_ghoda_qty:0,vaishno_palki_qty:0,vaishno_pitthu_qty:0};
    Object.keys(addonValues).forEach(key=>{const id=key==='keda_ghoda_qty'?'qty-ghoda':key==='keda_dandi_qty'?'qty-dandi':key==='keda_kandi_qty'?'qty-kandi':key==='keda_pitthu_qty'?'qty-pitthu':key==='vaishno_ghoda_qty'?'qty-vaishno_ghoda':key==='vaishno_palki_qty'?'qty-vaishno_palki':'qty-vaishno_pitthu';addonValues[key]=Math.max(0,Number.parseInt(document.getElementById(id)?.value,10)||0);});
    document.querySelectorAll('.book-trek-check:checked').forEach(el=>{const rate=Number.parseFloat(el.dataset.rate)||0,qty=Math.max(1,Number.parseInt(document.getElementById('qty-'+el.dataset.id)?.value,10)||1);totalPrice+=rate*qty;});
    try{
        const {data,error}=await client.from('bookings').insert([{
            package_id:packageId,package_title:packageTitle,customer_id:user.id,customer_email:user.email,
            customer_address:'Pickup city: '+pickupCity+' | '+pickupLocation+' | Preferred pickup time: '+pickupTime,customer_phone:phone,travel_date:travelDate,
            selected_vehicles:selectedVehicles.join(', '),total_price:Number(totalPrice.toFixed(2)),status:'pending',
            pickup_km_rate:Number(window.currentBookingPackage?.pickup_km_rate)||0,
            pickup_distance_km:Number(window.currentPickupDistanceKm)||0,pickup_distance_charge:Number(window.currentPickupDistanceCharge)||0,
            pickup_distance_origin:String(window.currentBookingPackage?.starting_location||''),pickup_distance_destination:pickupCity,
            agency_id:agencyId,agency_email:agencyEmail,...addonValues
        }]).select('id');
        if(error)throw error;
        const createdBookingId=data?.[0]?.id;
        const commission=Math.round(totalPrice*.15*100)/100;
        window.openCustomerRequestsAfterBooking('agency');
        alert(`✅ Booking request sent for ${new Date(travelDate).toLocaleDateString('en-IN')}.
Pickup: ${pickupLocation} at ${pickupTime}
Vendor base: ₹${totalPrice.toLocaleString('en-IN')}
TourSetu commission (+15%): ₹${commission.toLocaleString('en-IN')}
Estimated customer total: ₹${(totalPrice+commission).toLocaleString('en-IN')}`);
        if (createdBookingId) void window.sendTourSetuBookingNotification(createdBookingId, 'agency').catch(error => console.error('Agency booking push failed in background:', error));
    }catch(e){console.error("Booking save error:",e);unlock();alert("❌ "+e.message);}
};

// 7. MATCHING & CARD RENDERING — XSS-safe DOM implementation
// Customer operator search uses delegated safe DOM events so no inline
// execution sink is required in the dashboard markup.
if (!window.__toursetuCustomerAgencySearchDelegated) {
    window.__toursetuCustomerAgencySearchDelegated = true;
    document.addEventListener('click', function(event) {
        const button = event.target.closest('#agency-filter-box button[data-action="search-agencies"]');
        if (!button) return;
        event.preventDefault();
        if (typeof window.searchMatchedAgencies === 'function') {
            void window.searchMatchedAgencies();
        }
    });
}

function clearCustomerPackageList(container) {
    if (!container) return;
    container.replaceChildren();
}

function renderCustomerPackageMessage(container, title, body, buttonText, buttonHandler) {
    if (!container) return;
    clearCustomerPackageList(container);

    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'grid-column:1/-1;text-align:center;padding:55px 20px;background:#fff;border-radius:14px;';

    const heading = document.createElement('h3');
    heading.textContent = title || '';
    heading.style.cssText = 'margin:10px 0 6px;';
    wrapper.appendChild(heading);

    if (body) {
        const message = document.createElement('p');
        message.textContent = body;
        message.style.cssText = 'color:#636e72;margin:0 0 18px;line-height:1.5;';
        wrapper.appendChild(message);
    }

    if (buttonText && typeof buttonHandler === 'function') {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = buttonText;
        button.style.cssText = 'width:auto;padding:10px 18px;background:#ff9f43;color:#fff;border:0;border-radius:8px;font-weight:800;cursor:pointer;';
        button.addEventListener('click', buttonHandler);
        wrapper.appendChild(button);
    }

    container.appendChild(wrapper);
}

function ensureCustomerPackageCardDelegation(container) {
    if (!container || container.dataset.toursetuPackageDelegated === '1') return;
    container.dataset.toursetuPackageDelegated = '1';
    container.addEventListener('click', function(event) {
        const card = event.target.closest('.toursetu-package-card');
        if (!card || !container.contains(card)) return;
        const index = card.dataset.packageIndex;
        const packageData = window.__toursetuPackageCards?.get(String(index));
        if (!packageData || typeof window.showPackageDetails !== 'function') return;
        window.showPackageDetails(encodeURIComponent(JSON.stringify(packageData)));
    });
}

function renderPackageCards(data, isFiltered) {
    const container = document.getElementById('customer-pkg-list');
    if (!container) return;

    // Explicitly identify the agency-package view so its layout cannot inherit taxi/tab styles.
    container.dataset.view = 'agency-packages';
    ensureCustomerPackageCardDelegation(container);

    if (!Array.isArray(data) || data.length === 0) {
        renderCustomerPackageMessage(
            container,
            'No Matches Found',
            'Try another pickup city or destination, or view all available operators.',
            'VIEW ALL OPERATORS',
            function() { loadAllPackages(); }
        );
        return;
    }

    clearCustomerPackageList(container);
    window.__toursetuPackageCards = new Map();

    data.forEach(function(p, index) {
        const packageData = p || {};
        window.__toursetuPackageCards.set(String(index), packageData);

        const vehicles = Array.isArray(packageData.vehicles) ? packageData.vehicles : [];
        const rates = vehicles.length ? vehicles.map(function(v) { return Number(v?.rate) || 0; }) : [0];
        const minPrice = Math.min.apply(Math, rates);
        const destinations = Array.isArray(packageData.destination)
            ? packageData.destination.slice(0, 2).join(', ')
            : (packageData.destination || 'N/A');

        const card = document.createElement('article');
        card.className = 'card result-card toursetu-package-card';
        card.setAttribute('data-package-index', String(index));
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', 'View package details');
        card.style.cssText = 'background:white;overflow:hidden;border:1px solid #eee;cursor:pointer;';

        const media = document.createElement('div');
        media.className = 'marketplace-card-media marketplace-package-media';
        media.setAttribute('aria-hidden', 'true');
        const packageImage = document.createElement('img');
        packageImage.src = 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1200&q=80';
        packageImage.alt = 'Scenic travel destination for ' + String(packageData.title || 'tour package');
        packageImage.loading = 'lazy';
        packageImage.decoding = 'async';
        packageImage.referrerPolicy = 'no-referrer';
        packageImage.addEventListener('error', () => {
            packageImage.remove();
            const fallback = document.createElement('span');
            fallback.textContent = '⛰️';
            fallback.setAttribute('aria-hidden', 'true');
            media.appendChild(fallback);
        }, { once: true });
        media.appendChild(packageImage);
        const mediaCaption = document.createElement('span');
        mediaCaption.textContent = String(destinations !== 'N/A' ? destinations : (packageData.starting_location || 'Uttarakhand journey'));
        media.appendChild(mediaCaption);

        const content = document.createElement('div');
        content.className = 'marketplace-card-content';
        content.style.cssText = 'padding:22px;';

        const title = document.createElement('h3');
        title.textContent = packageData.title || 'Untitled package';
        title.style.cssText = 'margin:0;';
        content.appendChild(title);

        const price = document.createElement('p');
        price.textContent = 'Starts from ₹' + minPrice.toLocaleString('en-IN');
        price.style.cssText = 'color:#ff9f43;font-weight:bold;';
        content.appendChild(price);

        const route = document.createElement('div');
        route.style.cssText = 'font-size:13px;color:#636e72;margin:15px 0;';

        const from = document.createElement('div');
        from.textContent = '🚩 From: ' + (packageData.starting_location || 'N/A');
        route.appendChild(from);

        if (packageData._cityMatchType === 'nearby' || packageData._cityMatchType === 'same-state') {
            const nearby = document.createElement('div');
            nearby.textContent = packageData._cityMatchType === 'nearby'
                ? '📍 NEARBY OPERATOR'
                : '📍 SAME-STATE OPERATOR';
            nearby.style.cssText = 'margin-top:8px;display:inline-block;padding:5px 9px;background:#eef6ff;color:#2563eb;border-radius:999px;font-size:10px;font-weight:800;';
            route.appendChild(nearby);
        }

        const to = document.createElement('div');
        to.textContent = '📍 To: ' + destinations + (destinations !== 'N/A' ? '...' : '');
        to.style.cssText = 'margin-top:5px;';
        route.appendChild(to);
        content.appendChild(route);

        const vehicleList = document.createElement('div');
        vehicleList.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;margin-bottom:15px;';
        vehicles.forEach(function(vehicle) {
            const tag = document.createElement('span');
            tag.textContent = vehicle?.name || 'Vehicle';
            tag.style.cssText = 'font-size:10px;background:#f0f0f0;padding:3px 8px;border-radius:4px;';
            vehicleList.appendChild(tag);
        });
        content.appendChild(vehicleList);

        const action = document.createElement('button');
        action.type = 'button';
        action.textContent = 'VIEW DETAILS';
        action.tabIndex = -1;
        action.style.cssText = 'background:#ff9f43;color:white;width:100%;padding:12px;border:0;border-radius:8px;font-weight:800;';
        content.appendChild(action);

        card.append(media, content);
        container.appendChild(card);
    });
}

window.searchMatchedAgencies = async function() {
    window.customerRequestsViewActive = false;
    const customerList = document.getElementById('customer-pkg-list');
    if (customerList) customerList.dataset.view = 'packages';
    const requestId = ++customerOperatorSearchRequestId;
    const start = document.getElementById('search-start')?.value?.trim() || '';
    const dest = document.getElementById('search-dest')?.value?.trim() || '';
    const state = document.getElementById('search-state')?.value?.trim() || '';
    const container = document.getElementById('customer-pkg-list');
    const searchButton = document.querySelector('#agency-filter-box button[data-action="search-agencies"]');

    if (!container) return;

    const selectedSearchType=window.activeCustomerSearchType || document.querySelector('input[name="search-type"]:checked')?.value || 'agency';
    const cityState = start ? getCityState(start) : '';
    if (start && state && cityState && cityState !== state) {
        renderCustomerPackageMessage(container, 'Please reselect your city', 'The selected city does not belong to the selected state.');
        return;
    }
    if(selectedSearchType==='hotel'){
        await loadCustomerHotelPackages(start, state, dest);
        return;
    }
    if(selectedSearchType==='taxi'){
        await loadCustomerTaxiListings(start, dest, state);
        return;
    }

    const mappedState = start ? getCityState(start) : '';
    if (start && state && mappedState && mappedState !== state) {
        renderCustomerPackageMessage(container, 'Please reselect your city', 'The selected city does not belong to the selected state.');
        return;
    }

    const selectedState = mappedState || state;
    if (!start) {
        if (searchButton) { searchButton.disabled = true; searchButton.textContent = 'SEARCHING...'; }
        try {
            const result = await getClient().from('packages').select('*');
            if (requestId !== customerOperatorSearchRequestId) return;
            if (result.error) throw result.error;
            let packages = Array.isArray(result.data) ? result.data : [];
            if (dest) {
                packages = packages.filter(p => tourSetuDestinationMatches(
                    p, dest, ['destination', 'destinations', 'to', 'tour_destination', 'title']
                ));
            }
            renderPackageCards(packages, false);
        } catch (error) {
            console.error('Default agency listings failed:', error);
            renderCustomerPackageMessage(container, 'Unable to load operators', 'Please try again in a moment.');
        } finally {
            if (searchButton) { searchButton.disabled = false; searchButton.textContent = 'FIND AGENCIES'; }
        }
        return;
    }

    if (searchButton) {
        searchButton.disabled = true;
        searchButton.textContent = 'SEARCHING...';
        searchButton.style.opacity = '.7';
        searchButton.style.cursor = 'wait';
    }

    renderCustomerPackageMessage(
        container,
        'Finding operators near ' + start + '...',
        'Checking ' + start + ' first, then nearby operator cities in ' + selectedState + '.'
    );

    try {
        const result = await getClient().from('packages').select('*');
        if (requestId !== customerOperatorSearchRequestId) return;

        if (result.error) {
            console.error('Agency matching error:', result.error);
            renderCustomerPackageMessage(container, 'Unable to load operators', 'Please try again in a moment.');
            return;
        }

        let packages = Array.isArray(result.data) ? result.data : [];

        if (dest) {
            packages = packages.filter(function(p) {
                return tourSetuDestinationMatches(
                    p, dest, ['destination', 'destinations', 'to', 'tour_destination', 'title']
                );
            });
        }

        const exact = packages.filter(function(p) {
            return normalizeMatchCity(p?.starting_location) === normalizeMatchCity(start);
        });

        if (exact.length) {
            renderPackageCards(exact.map(function(p) {
                return { ...p, _cityMatchType: 'selected', _cityMatchDistance: 0 };
            }), true);
            return;
        }

        const sameState = packages.filter(function(p) {
            const operatorCity = String(p?.starting_location || '').trim();
            return operatorCity && getCityState(operatorCity) === selectedState;
        });

        if (!sameState.length) {
            renderCustomerPackageMessage(
                container,
                'No nearby operators found',
                'We could not find an operator in ' + start + ' or another known city in ' + selectedState + '.',
                'VIEW ALL OPERATORS',
                function() { loadAllPackages(); }
            );
            return;
        }

        const ranked = sameState
            .map(function(p) {
                const operatorCity = String(p?.starting_location || '').trim();
                const score = getCityProximityScore(selectedState, start, operatorCity);
                return {
                    ...p,
                    _cityMatchType: score < 100 ? 'nearby' : 'same-state',
                    _cityMatchDistance: score
                };
            })
            .sort(function(a, b) {
                return a._cityMatchDistance - b._cityMatchDistance;
            });

        renderPackageCards(ranked, true);
        renderNearbyFallbackNotice(container, start);
    } catch (error) {
        console.error('Operator search failed:', error);
        if (requestId === customerOperatorSearchRequestId) {
            renderCustomerPackageMessage(container, 'Unable to find operators', 'Please try again. Your selected city has not been changed.');
        }
    } finally {
        if (searchButton) {
            searchButton.disabled = false;
            searchButton.textContent = 'FIND AGENCIES';
            searchButton.style.opacity = '1';
            searchButton.style.cursor = 'pointer';
        }
    }
};

async function loadAllPackages() {
    try {
        const { data, error } = await getClient().from('packages').select('*').limit(12);
        if (error) throw error;
        renderPackageCards(data || [], false);
    } catch (error) {
        console.error('Load all packages error:', error);
        const container = document.getElementById('customer-pkg-list');
        renderCustomerPackageMessage(container, 'Unable to load operators', 'Please try again.');
    }
}

/* =========================================================================
   PACKAGE DETAIL / CUSTOMER BOOKING MODAL — XSS-safe DOM implementation
   ========================================================================= */

function tourSetuCreateElement(tag, text, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
}

function tourSetuSetStyles(node, cssText) {
    if (node) node.style.cssText = cssText;
    return node;
}

function tourSetuAddField(parent, label, value) {
    const wrap = tourSetuCreateElement('div');
    const title = tourSetuCreateElement('div', label);
    tourSetuSetStyles(title, 'font-size:11px;color:#636e72;font-weight:800;margin-bottom:6px;');
    const valueNode = tourSetuCreateElement('div', value);
    tourSetuSetStyles(valueNode, 'font-size:14px;color:#2d3436;font-weight:700;line-height:1.5;');
    wrap.append(title, valueNode);
    parent.appendChild(wrap);
    return wrap;
}

function tourSetuBuildSection(titleText) {
    const section = tourSetuCreateElement('section');
    tourSetuSetStyles(section, 'margin-top:20px;padding:18px;background:#fff8ef;border:1px solid #ffd8a8;border-radius:14px;');
    const heading = tourSetuCreateElement('h4', titleText);
    tourSetuSetStyles(heading, 'margin:0 0 15px;color:#e67e22;font-size:16px;');
    section.appendChild(heading);
    return section;
}

window.showPackageDetails = function(pEncoded) {
    let p;
    try {
        p = JSON.parse(decodeURIComponent(String(pEncoded || '')));
    } catch (error) {
        console.error('Invalid package payload:', error);
        alert('This package could not be opened. Please try again.');
        return;
    }

    if (!p || typeof p !== 'object') {
        alert('Invalid package details.');
        return;
    }

    window.currentBookingPackage = p;

    const modal = document.getElementById('detail-modal');
    const body = document.getElementById('detail-view-body');
    if (!modal || !body) {
        console.error('Package detail modal elements not found.');
        return;
    }

    const vehicleList = Array.isArray(p.vehicles) ? p.vehicles : [];
    const destinations = Array.isArray(p.destination)
        ? p.destination
        : (Array.isArray(p.destinations) ? p.destinations : [p.destination || '']);
    const routeInfo = [
        p.starting_location || 'N/A',
        ...destinations.filter(Boolean)
    ].join(' ➔ ');

    const readPositiveDurationDays = (...values) => {
        for (const value of values) {
            if (value === null || value === undefined || value === '') continue;
            const match = String(value).trim().match(/\d+(?:\.\d+)?/);
            if (!match) continue;
            const days = Math.ceil(Number(match[0]));
            if (Number.isFinite(days) && days > 0) return days;
        }
        return 1;
    };
    const tourDays = readPositiveDurationDays(p.days, p.duration_days, p.nights, p.tour_days);
    const today = new Date();
    const minStr = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');

    const wrapper = tourSetuCreateElement('div');
    tourSetuSetStyles(wrapper, 'text-align:left;font-family:Inter,sans-serif;');

    const header = tourSetuCreateElement('div');
    tourSetuSetStyles(header, 'display:flex;justify-content:space-between;align-items:flex-start;gap:15px;');
    const headerText = tourSetuCreateElement('div');
    const title = tourSetuCreateElement('h2', p.title || 'Tour Package');
    tourSetuSetStyles(title, 'margin:0;color:#2d3436;font-size:24px;line-height:1.25;');
    const route = tourSetuCreateElement('p', '📍 ' + routeInfo);
    tourSetuSetStyles(route, 'margin:7px 0 0;color:#ff9f43;font-weight:700;font-size:14px;line-height:1.5;');
    headerText.append(title, route);

    const closeBtn = tourSetuCreateElement('button', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close package details');
    tourSetuSetStyles(closeBtn, 'border:none;background:#f1f2f6;width:40px;height:40px;border-radius:50%;font-size:20px;cursor:pointer;color:#555;flex-shrink:0;');
    closeBtn.addEventListener('click', function() {
        modal.style.display = 'none';
    });
    header.append(headerText, closeBtn);
    wrapper.appendChild(header);

    const summary = tourSetuCreateElement('div');
    tourSetuSetStyles(summary, 'margin-top:20px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;');
    const duration = tourSetuCreateElement('div');
    tourSetuSetStyles(duration, 'background:#fff8ef;border:1px solid #ffd8a8;border-radius:12px;padding:15px;');
    tourSetuAddField(duration, 'TOUR DURATION', tourDays + (tourDays === 1 ? ' Day' : ' Days'));
    const timingCard = tourSetuCreateElement('div');
    tourSetuSetStyles(timingCard, 'background:#f0fff7;border:1px solid #b8ebd0;border-radius:12px;padding:15px;');
    const rawTiming = typeof p.start_tour_timing === 'string' ? p.start_tour_timing : '';
    const timingLabel = rawTiming ? (() => {
        const match = rawTiming.match(/^(\d{2}):(\d{2})/);
        if (!match) return rawTiming;
        const hour = Number(match[1]);
        const minute = match[2];
        return `${hour % 12 || 12}:${minute} ${hour >= 12 ? 'PM' : 'AM'}`;
    })() : 'Not specified';
    tourSetuAddField(timingCard, 'START TOUR TIMING', timingLabel);
    const startCard = tourSetuCreateElement('div');
    tourSetuSetStyles(startCard, 'background:#f5f9ff;border:1px solid #cfe2ff;border-radius:12px;padding:15px;');
    tourSetuAddField(startCard, 'STARTING FROM', p.starting_location || 'N/A');
    summary.append(duration, timingCard, startCard);
    wrapper.appendChild(summary);

    const description = tourSetuCreateElement('div');
    tourSetuSetStyles(description, 'margin-top:18px;padding:16px;background:#f8f9fa;border-radius:12px;border:1px solid #eee;');
    const descHeading = tourSetuCreateElement('h4', '📝 Itinerary / Description');
    tourSetuSetStyles(descHeading, 'margin:0 0 8px;color:#2d3436;');
    const desc = tourSetuCreateElement('p', p.description || 'No description provided.');
    tourSetuSetStyles(desc, 'margin:0;white-space:pre-line;font-size:14px;color:#636e72;line-height:1.6;');
    description.append(descHeading, desc);
    wrapper.appendChild(description);

    const schedule = tourSetuBuildSection('📅 Tour Schedule');
    const scheduleGrid = tourSetuCreateElement('div');
    tourSetuSetStyles(scheduleGrid, 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;');

    const startWrap = tourSetuCreateElement('div');
    const startLabel = tourSetuCreateElement('label', 'TOUR START DATE');
    startLabel.setAttribute('for', 'cust-travel-date');
    tourSetuSetStyles(startLabel, 'font-size:11px;color:#666;font-weight:800;display:block;margin-bottom:6px;');
    const dateInput = tourSetuCreateElement('input');
    dateInput.type = 'date';
    dateInput.id = 'cust-travel-date';
    dateInput.min = minStr;
    dateInput.value = minStr;
    tourSetuSetStyles(dateInput, 'width:100%;padding:12px;border:2px solid #ff9f43;border-radius:9px;background:white;color:#2d3436;font-weight:700;box-sizing:border-box;cursor:pointer;min-height:46px;');
    startWrap.append(startLabel, dateInput);

    const endWrap = tourSetuCreateElement('div');
    const endLabel = tourSetuCreateElement('label', 'EXPECTED TOUR END DATE');
    tourSetuSetStyles(endLabel, 'font-size:11px;color:#666;font-weight:800;display:block;margin-bottom:6px;');
    const endDisplay = tourSetuCreateElement('div', 'Select start date');
    endDisplay.id = 'tour-end-date-display';
    tourSetuSetStyles(endDisplay, 'min-height:46px;display:flex;align-items:center;padding:0 12px;border:2px solid #2ecc71;border-radius:9px;background:#f0fff6;color:#219653;font-weight:800;box-sizing:border-box;');
    endWrap.append(endLabel, endDisplay);
    scheduleGrid.append(startWrap, endWrap);
    schedule.appendChild(scheduleGrid);
    const scheduleNote = tourSetuCreateElement('div', 'Tour end date is automatically calculated from the selected start date and package duration.');
    tourSetuSetStyles(scheduleNote, 'margin-top:10px;font-size:11px;color:#777;line-height:1.5;');
    schedule.appendChild(scheduleNote);
    wrapper.appendChild(schedule);

    // Keep this calculation bound to the exact nodes created for this View Details
    // modal. Global ID lookups can hit stale/detached content while the modal is rebuilt.
    const updateExpectedTourEndDate = (days = tourDays) => {
        if (!dateInput.value) dateInput.value = minStr;
        const parts = String(dateInput.value || '').split('-').map(Number);
        if (parts.length !== 3 || parts.some(part => !Number.isInteger(part)) ||
            parts[0] < 1000 || parts[1] < 1 || parts[1] > 12 || parts[2] < 1 || parts[2] > 31) {
            endDisplay.textContent = 'Select a valid start date';
            return;
        }
        // Use UTC calendar arithmetic on date-only values to avoid timezone/DST shifts.
        const base = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
        if (base.getUTCFullYear() !== parts[0] || base.getUTCMonth() !== parts[1] - 1 || base.getUTCDate() !== parts[2]) {
            endDisplay.textContent = 'Select a valid start date';
            return;
        }
        const duration = readPositiveDurationDays(days);
        base.setUTCDate(base.getUTCDate() + duration - 1);
        const endDate = new Date(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate());
        endDisplay.textContent = endDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    };
    window.updateExpectedTourEndDate = updateExpectedTourEndDate;
    window.updateTourEndDate = function(days) {
        updateExpectedTourEndDate(days);
    };

    // Calculate as soon as the modal content is created, and on both native date events.
    updateExpectedTourEndDate(tourDays);
    ['input', 'change'].forEach(eventName => {
        dateInput.addEventListener(eventName, function() {
            updateExpectedTourEndDate(tourDays);
            if (typeof window.updateLivePrice === 'function') window.updateLivePrice();
        });
    });

    const vehiclesSection = tourSetuCreateElement('section');
    tourSetuSetStyles(vehiclesSection, 'margin-top:22px;');
    const vehicleHeader = tourSetuCreateElement('div');
    tourSetuSetStyles(vehicleHeader, 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:12px;');
    const vehicleHeading = tourSetuCreateElement('h4', '🚗 Select Vehicles');
    tourSetuSetStyles(vehicleHeading, 'margin:0;color:#2d3436;font-size:16px;');
    const vehicleHint = tourSetuCreateElement('span', 'Choose at least one');
    tourSetuSetStyles(vehicleHint, 'font-size:11px;color:#888;');
    vehicleHeader.append(vehicleHeading, vehicleHint);
    vehiclesSection.appendChild(vehicleHeader);

    const vehicleListNode = tourSetuCreateElement('div');
    vehicleList.forEach(function(vehicle, index) {
        const row = tourSetuCreateElement('div', null, 'book-v-row');
        tourSetuSetStyles(row, 'padding:16px;border:1px solid #e5e7eb;border-radius:12px;background:#fff;margin-bottom:10px;transition:box-shadow .2s ease;');

        const top = tourSetuCreateElement('div');
        tourSetuSetStyles(top, 'display:flex;justify-content:space-between;align-items:center;gap:12px;');
        const left = tourSetuCreateElement('label');
        tourSetuSetStyles(left, 'display:flex;align-items:center;gap:10px;flex:1;min-width:0;margin:0;cursor:pointer;');

        const check = tourSetuCreateElement('input');
        check.type = 'checkbox';
        check.className = 'book-v-check';
        check.setAttribute('data-id', String(vehicle.id ?? ''));
        check.setAttribute('data-rate', String(Number.parseFloat(vehicle.rate) || 0));
        check.setAttribute('data-label', String(vehicle.name || 'Vehicle'));
        check.setAttribute('aria-label', 'Select ' + String(vehicle.name || 'vehicle'));
        tourSetuSetStyles(check, 'width:18px;height:18px;min-width:18px;min-height:18px;padding:0;margin:0;flex:0 0 18px;cursor:pointer;accent-color:#ff9f43;');

        const vehicleInfo = tourSetuCreateElement('div');
        const vehicleDefinition = vehicleTypes.find(function(definition) {
            return definition.id === String(vehicle.id || '');
        });

        // Prefer the canonical vehicle name from the application definition.
        // This also fixes older packages that were saved before vehicle names
        // were persisted, without trusting arbitrary database text for identity.
        const vehicleName = vehicle.custom_seat_option && Number(vehicle.seat_count) > 0
            ? ((vehicle.custom_type === 'bus' ? 'Bus' : 'Tempo Traveler') + ' (' + Number(vehicle.seat_count) + ' Seater)')
            : (vehicleDefinition ? vehicleDefinition.name : String(vehicle.name || 'Vehicle'));

        const vehicleNameNode = tourSetuCreateElement('div', vehicleName);
        tourSetuSetStyles(vehicleNameNode, 'font-weight:700;color:#2d3436;font-size:15px;');
        const maxVehicles = Math.max(1, Number.parseInt(vehicle.max_cars, 10) || 1);
        const available = tourSetuCreateElement('div', 'Available Units: ' + maxVehicles);
        tourSetuSetStyles(available, 'margin-top:4px;color:#777;font-size:12px;');
        vehicleInfo.append(vehicleNameNode, available);
        left.append(check, vehicleInfo);

        const rate = tourSetuCreateElement('div', '₹' + (Number.parseFloat(vehicle.rate) || 0).toLocaleString('en-IN'));
        tourSetuSetStyles(rate, 'color:#2ecc71;font-size:16px;font-weight:800;white-space:nowrap;');
        top.append(left, rate);
        row.appendChild(top);

        const qtyWrap = tourSetuCreateElement('div');
        qtyWrap.id = 'qty-container-' + index;
        tourSetuSetStyles(qtyWrap, 'display:none;margin-top:14px;padding-top:14px;border-top:1px solid #f0f0f0;');
        const qtyLabel = tourSetuCreateElement('label', 'NUMBER OF VEHICLES');
        tourSetuSetStyles(qtyLabel, 'font-size:12px;color:#636e72;font-weight:700;display:block;margin-bottom:6px;');
        const qty = tourSetuCreateElement('input');
        qty.type = 'number';
        qty.className = 'book-v-qty';
        qty.setAttribute('data-id', String(vehicle.id ?? ''));
        qty.value = '1';
        qty.min = '1';
        qty.max = String(maxVehicles);
        qty.inputMode = 'numeric';
        tourSetuSetStyles(qty, 'width:90px;padding:9px;border:2px solid #ff9f43;border-radius:7px;box-sizing:border-box;min-height:42px;');
        const maxText = tourSetuCreateElement('span', ' Max ' + maxVehicles);
        tourSetuSetStyles(maxText, 'margin-left:8px;color:#888;font-size:12px;');
        qtyWrap.append(qtyLabel, qty, maxText);
        row.appendChild(qtyWrap);
        vehicleListNode.appendChild(row);

        check.addEventListener('change', function() {
            qtyWrap.style.display = check.checked ? 'block' : 'none';
            window.updateLivePrice();
        });
        qty.addEventListener('input', function() {
            const parsed = Math.min(maxVehicles, Math.max(1, Number.parseInt(qty.value, 10) || 1));
            qty.value = String(parsed);
            window.updateLivePrice();
        });
    });
    vehiclesSection.appendChild(vehicleListNode);
    wrapper.appendChild(vehiclesSection);

    const totalBox = tourSetuCreateElement('section');
    tourSetuSetStyles(totalBox, 'margin-top:20px;background:#173b32;color:white;padding:16px 18px;border-radius:12px;display:grid;gap:9px;');
    const priceRow = (label, id, emphasis) => {
        const row = tourSetuCreateElement('div');
        tourSetuSetStyles(row, 'display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:13px;');
        const name = tourSetuCreateElement('span', label);
        const value = tourSetuCreateElement('strong', '₹0');
        value.id = id;
        tourSetuSetStyles(value, emphasis ? 'font-size:21px;color:#ffd08a;font-weight:900;white-space:nowrap;' : id === 'live-base-display' ? 'font-size:1.2rem;color:#fff;font-weight:900;white-space:nowrap;' : 'font-size:.875rem;color:#c8d8d2;font-weight:650;white-space:nowrap;');
        row.append(name, value);
        return row;
    };
    const totalHeading = tourSetuCreateElement('strong', 'ESTIMATED CUSTOMER TOTAL');
    tourSetuSetStyles(totalHeading, 'font-size:12px;letter-spacing:.5px;color:#d8eee4;');
    totalBox.append(priceRow('Vendor Base Price (100%) — payable directly at trip start', 'live-base-display', false),
        priceRow('TourSetu Platform Commission (+15%) — payable online via UPI', 'live-commission-display', false),
        totalHeading, priceRow('Estimated Customer Total', 'live-total-display', true));
    wrapper.appendChild(totalBox);

    const contact = tourSetuCreateElement('section');
    tourSetuSetStyles(contact, 'margin-top:22px;padding-top:20px;border-top:2px solid #eee;');
    const contactHeading = tourSetuCreateElement('h4', '📋 Pickup & Contact Details');
    tourSetuSetStyles(contactHeading, 'margin:0 0 15px;color:#2d3436;font-size:16px;');
    contact.appendChild(contactHeading);

    const pickupWrap = tourSetuCreateElement('div');
    tourSetuSetStyles(pickupWrap, 'display:grid;gap:12px;margin-bottom:14px;');
    const pickupCityLabel = tourSetuCreateElement('label', '🏙️ SELECT CITY');
    pickupCityLabel.setAttribute('for', 'cust-city');
    tourSetuSetStyles(pickupCityLabel, 'display:block;font-size:11px;color:#636e72;font-weight:800;margin-bottom:6px;');
    const pickupCity = tourSetuCreateElement('select');
    pickupCity.id = 'cust-city';
    pickupCity.required = true;
    pickupCity.setAttribute('aria-label', 'Select pickup city');
    const pickupCityPlaceholder = tourSetuCreateElement('option', 'Select pickup city');
    pickupCityPlaceholder.value = '';
    pickupCity.appendChild(pickupCityPlaceholder);
    UTTARAKHAND_PICKUP_CITIES.forEach(function(cityName) {
        const option = tourSetuCreateElement('option', cityName);
        option.value = cityName;
        pickupCity.appendChild(option);
    });
    tourSetuSetStyles(pickupCity, 'width:100%;padding:12px;border:2px solid #ff9f43;border-radius:9px;box-sizing:border-box;min-height:46px;background:#fff;color:#2d3436;font:inherit;font-size:14px;');
    const pickupDistanceSummary = tourSetuCreateElement('div');
    tourSetuSetStyles(pickupDistanceSummary, 'display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 12px;background:#f5f9ff;border:1px solid #d7e5fb;border-radius:9px;font-size:12px;color:#475569;');
    const pickupDistanceValue = tourSetuCreateElement('div');
    const distanceTitle = tourSetuCreateElement('b', 'Road distance');
    const distanceValue = tourSetuCreateElement('div', 'Select a city');
    distanceValue.id = 'pickup-distance-value';
    pickupDistanceValue.append(distanceTitle, distanceValue);
    const pickupDistanceCharge = tourSetuCreateElement('div');
    const chargeTitle = tourSetuCreateElement('b', 'Pickup distance charge');
    const chargeValue = tourSetuCreateElement('div', '₹0');
    chargeValue.id = 'pickup-distance-charge';
    pickupDistanceCharge.append(chargeTitle, chargeValue);
    pickupDistanceSummary.append(pickupDistanceValue, pickupDistanceCharge);
    const pickupLabel = tourSetuCreateElement('label', '📍 EXACT PICKUP LOCATION / LANDMARK');
    pickupLabel.setAttribute('for', 'cust-pickup-location');
    tourSetuSetStyles(pickupLabel, 'display:block;font-size:11px;color:#636e72;font-weight:800;margin-bottom:6px;');
    const pickupLocation = tourSetuCreateElement('input');
    pickupLocation.type = 'text'; pickupLocation.id = 'cust-pickup-location'; pickupLocation.required = true; pickupLocation.maxLength = 240;
    pickupLocation.placeholder = 'Railway Station, ISBT, hotel name or full address';
    pickupLocation.setAttribute('aria-label', 'Exact pickup location or landmark');
    tourSetuSetStyles(pickupLocation, 'width:100%;padding:12px;border:2px solid #ff9f43;border-radius:9px;box-sizing:border-box;min-height:46px;');
    const pickupTimeLabel = tourSetuCreateElement('label', '🕒 PREFERRED PICKUP TIME');
    pickupTimeLabel.setAttribute('for', 'cust-pickup-time');
    tourSetuSetStyles(pickupTimeLabel, 'display:block;font-size:11px;color:#636e72;font-weight:800;margin-bottom:6px;');
    const pickupTime = tourSetuCreateElement('select'); pickupTime.id = 'cust-pickup-time'; pickupTime.required = true;
    [['','Select preferred time'],['Flexible / Call to confirm','Flexible / Call to confirm'],['05:00 AM','05:00 AM'],['06:00 AM','06:00 AM'],['07:00 AM','07:00 AM'],['08:00 AM','08:00 AM'],['09:00 AM','09:00 AM'],['10:00 AM','10:00 AM'],['11:00 AM','11:00 AM'],['12:00 PM','12:00 PM'],['01:00 PM','01:00 PM'],['02:00 PM','02:00 PM'],['03:00 PM','03:00 PM'],['04:00 PM','04:00 PM'],['05:00 PM','05:00 PM'],['06:00 PM','06:00 PM'],['07:00 PM','07:00 PM'],['08:00 PM','08:00 PM'],['09:00 PM','09:00 PM'],['10:00 PM','10:00 PM']].forEach(([value,label]) => { const option = tourSetuCreateElement('option', label); option.value = value; pickupTime.appendChild(option); });
    tourSetuSetStyles(pickupTime, 'width:100%;padding:12px;border:1px solid #dfe6e9;border-radius:9px;box-sizing:border-box;min-height:46px;background:#fff;color:#2d3436;font:inherit;font-size:14px;');
    pickupWrap.append(pickupCityLabel, pickupCity, pickupDistanceSummary, pickupLabel, pickupLocation, pickupTimeLabel, pickupTime);
    contact.appendChild(pickupWrap);

    const phoneWrap = tourSetuCreateElement('div');
    const phoneLabel = tourSetuCreateElement('label', '📞 MOBILE NUMBER');
    phoneLabel.setAttribute('for', 'cust-phone');
    tourSetuSetStyles(phoneLabel, 'display:block;font-size:11px;color:#636e72;font-weight:800;margin-bottom:6px;');
    const phone = tourSetuCreateElement('input');
    phone.type = 'tel';
    phone.id = 'cust-phone';
    phone.maxLength = 10;
    phone.inputMode = 'numeric';
    phone.autocomplete = 'tel';
    phone.placeholder = 'Enter 10-digit mobile number';
    phone.setAttribute('aria-label', '10 digit mobile number');
    tourSetuSetStyles(phone, 'width:100%;padding:12px;border:1px solid #dfe6e9;border-radius:9px;box-sizing:border-box;min-height:46px;');
    phone.addEventListener('input', function() {
        phone.value = phone.value.replace(/\D/g, '').slice(0, 10);
    });
    const phonePrivacyNote = tourSetuCreateElement('small', 'Your mobile number is kept private from the agency until the 15% commission UTR payment is verified.');
    tourSetuSetStyles(phonePrivacyNote, 'display:block;margin-top:6px;color:#777;font-size:11px;line-height:1.45;');
    phoneWrap.append(phoneLabel, phone, phonePrivacyNote);
    contact.appendChild(phoneWrap);
    wrapper.appendChild(contact);

    const policy = tourSetuCreateElement('div');
    tourSetuSetStyles(policy, 'margin-top:18px;padding:14px;background:#fff5f5;border:1px solid #ff7675;border-radius:10px;');
    const policyLabel = tourSetuCreateElement('label');
    tourSetuSetStyles(policyLabel, 'display:flex;gap:10px;align-items:flex-start;cursor:pointer;');
    const policyCheck = tourSetuCreateElement('input');
    policyCheck.type = 'checkbox';
    policyCheck.id = 'policy-consent';
    policyCheck.setAttribute('aria-label', 'Accept cancellation and refund policy');
    tourSetuSetStyles(policyCheck, 'width:18px;height:18px;margin-top:2px;flex-shrink:0;');
    const policyText = tourSetuCreateElement('span', 'I agree to the Cancellation & Refund Policy. I understand that the 15% TourSetu Platform Commission is non-refundable once the booking is confirmed.');
    tourSetuSetStyles(policyText, 'font-size:11px;color:#444;line-height:1.5;');
    policyLabel.append(policyCheck, policyText);
    policy.appendChild(policyLabel);
    wrapper.appendChild(policy);

    const historyList = Array.isArray(p.updates_history) ? p.updates_history : [];
    if (historyList.length) {
        const history = tourSetuCreateElement('details');
        tourSetuSetStyles(history, 'margin-top:20px;border-top:1px dashed #ddd;padding-top:15px;');
        const summaryNode = tourSetuCreateElement('summary', 'View Previous Package Updates (' + historyList.length + ')');
        tourSetuSetStyles(summaryNode, 'cursor:pointer;color:#ff9f43;font-size:13px;font-weight:bold;');
        const historyBody = tourSetuCreateElement('div');
        tourSetuSetStyles(historyBody, 'margin-top:10px;font-size:12px;color:#636e72;background:#f9f9f9;padding:10px;border-radius:8px;');
        historyList.slice().reverse().forEach(function(item, index) {
            const entry = tourSetuCreateElement('div');
            tourSetuSetStyles(entry, 'padding:8px 0;border-bottom:1px solid #eee;margin-bottom:5px;');
            const topLine = tourSetuCreateElement('div');
            tourSetuSetStyles(topLine, 'display:flex;justify-content:space-between;gap:8px;');
            topLine.appendChild(tourSetuCreateElement('b', 'Update #' + (index + 1)));
            let dateText = 'Unknown date';
            const parsedDate = new Date(item?.updated_at);
            if (!Number.isNaN(parsedDate.getTime())) dateText = parsedDate.toLocaleDateString('en-IN');
            topLine.appendChild(tourSetuCreateElement('span', dateText));
            const itemTitle = tourSetuCreateElement('div', 'Title: ' + (item?.title || p.title || 'Tour Package'));
            tourSetuSetStyles(itemTitle, 'margin-top:4px;');
            entry.append(topLine, itemTitle);
            historyBody.appendChild(entry);
        });
        history.append(summaryNode, historyBody);
        wrapper.appendChild(history);
    }

    const actions = tourSetuCreateElement('div');
    tourSetuSetStyles(actions, 'margin-top:25px;display:flex;gap:10px;flex-wrap:wrap;');
    const sendBtn = tourSetuCreateElement('button', 'SEND BOOKING REQUEST');
    sendBtn.type = 'button';
    tourSetuSetStyles(sendBtn, 'flex:2 1 240px;background:#ff9f43;color:white;padding:15px;font-weight:800;cursor:pointer;border-radius:10px;border:none;font-size:15px;min-height:50px;');
    sendBtn.addEventListener('click', function() {
        if (sendBtn.disabled) return;
        sendBtn.disabled = true;
        sendBtn.textContent = 'Sending...';
        sendBtn.style.opacity = '.75';
        void window.handleBookingInquiry(
            String(p.id || ''),
            String(p.title || ''),
            String(p.agency_id || ''),
            String(p.agency_email || ''),
            sendBtn
        );
    });

    const backBtn = tourSetuCreateElement('button', 'BACK');
    backBtn.type = 'button';
    tourSetuSetStyles(backBtn, 'flex:1 1 120px;background:#eee;padding:15px;border-radius:10px;cursor:pointer;border:none;font-weight:700;color:#666;min-height:50px;');
    backBtn.addEventListener('click', function() {
        modal.style.display = 'none';
    });
    let checkoutBtn = null;
    if (Number(p.agency_base_price) > 0) {
        checkoutBtn = tourSetuCreateElement('button', 'PAY 15% TOURSETU TOKEN');
        checkoutBtn.type = 'button';
        tourSetuSetStyles(checkoutBtn, 'flex:2 1 240px;background:#164b3f;color:white;padding:15px;font-weight:800;cursor:pointer;border-radius:10px;border:none;font-size:14px;min-height:50px;');
        checkoutBtn.addEventListener('click', function() {
            const packageId = Number(p.id);
            if (!Number.isSafeInteger(packageId) || packageId <= 0) {
                alert('This package cannot be checked out yet. Please refresh and try again.');
                return;
            }
            window.location.href = '/checkout?package=' + encodeURIComponent(String(packageId));
        });
    }
    if (checkoutBtn) actions.append(sendBtn, checkoutBtn, backBtn);
    else actions.append(sendBtn, backBtn);
    wrapper.appendChild(actions);

    body.replaceChildren(wrapper);
    window.currentPickupDistanceCharge = 0;
    window.currentPickupDistanceKm = 0;
    window.pickupDistanceRequestId = (window.pickupDistanceRequestId || 0) + 1;
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');

    pickupCity.addEventListener('change', function() {
        void window.updatePickupDistancePreview();
    });

    // Re-run after the modal is attached and visible; the helper uses direct
    // references to this modal's date controls, not a global document lookup.
    updateExpectedTourEndDate(tourDays);
    if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => updateExpectedTourEndDate(tourDays));
    }
    window.updateLivePrice();
};

window.toggleQtyInput = function(id) {
    const checkbox = Array.from(document.querySelectorAll('.book-v-check')).find(function(node) {
        return String(node.dataset.id || '') === String(id || '');
    });
    if (!checkbox) return;
    const row = checkbox.closest('.book-v-row');
    const qtyContainer = row?.querySelector('[id^="qty-container-"]');
    if (qtyContainer) qtyContainer.style.display = checkbox.checked ? 'block' : 'none';
    if (typeof window.updateLivePrice === 'function') window.updateLivePrice();
};

window.updateLivePrice = function() {
    let base = 0;
    document.querySelectorAll('.book-v-check:checked').forEach(function(checkbox) {
        const rate = Number.parseFloat(checkbox.dataset.rate) || 0;
        const qtyInput = checkbox.closest('.book-v-row')?.querySelector('.book-v-qty');
        base += rate * Math.max(1, Number.parseInt(qtyInput?.value, 10) || 1);
    });
    document.querySelectorAll('.book-trek-check:checked').forEach(function(checkbox) {
        const rate = Number.parseFloat(checkbox.dataset.rate) || 0;
        const qtyInput = document.getElementById('qty-' + checkbox.dataset.id);
        base += rate * Math.max(1, Number.parseInt(qtyInput?.value, 10) || 1);
    });
    base += Math.max(0, Number(window.currentPickupDistanceCharge) || 0);
    const commission = Math.round(base * 0.15 * 100) / 100, total = base + commission;
    const money = value => '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    const baseEl = document.getElementById('live-base-display');
    const commissionEl = document.getElementById('live-commission-display');
    const totalEl = document.getElementById('live-total-display');
    if (baseEl) baseEl.textContent = money(base);
    if (commissionEl) commissionEl.textContent = '+ ' + money(commission);
    if (totalEl) totalEl.textContent = money(total);
};

/* =========================================
   HOTELS PACKAGES IN AGENCY DASHBOARD
   ========================================= */
/* =========================================
   HOTELS PACKAGES IN AGENCY DASHBOARD
   ========================================= */

// Agency ke Dashboard par Hotel Packages Render Karne Ka Logic
// 9. AGENCY DASHBOARD
function createAgencyDashboardElement(tag, text, style) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (style) el.style.cssText = style;
    return el;
}

/* Security regression guard: dashboard labels are rendered as text, never HTML. */
function renderAgencyDashboard(user) {
    const app = document.getElementById('app');
    if (!app) return;

    app.style.maxWidth = '100%';
    window.mountDashboardUtilityMenu('agency');

    const root = createAgencyDashboardElement(
        'div',
        null,
        "display:flex;min-height:100vh;background:#f8f9fa;margin:-20px;font-family:'Inter',sans-serif;"
    );
    root.className = 'toursetu-agency-dashboard';
    root.setAttribute('data-dashboard', 'agency');

    const sidebar = createAgencyDashboardElement(
        'aside',
        null,
        'width:260px;background:#2d3436;color:white;padding:25px;position:relative;flex-shrink:0;box-sizing:border-box;'
    );
    sidebar.className = 'agency-sidebar';
    sidebar.setAttribute('aria-label', 'Agency navigation');

    const brandRow = createAgencyDashboardElement(
        'div',
        null,
        'display:flex;justify-content:space-between;align-items:center;margin-bottom:40px;'
    );
    brandRow.appendChild(createAgencyDashboardElement('h2', 'TourSetu', 'color:#ff9f43;margin:0;'));

    const notificationButton = createAgencyDashboardElement(
        'button',
        '🔔',
        'position:relative;cursor:pointer;font-size:20px;transition:.3s;background:none;border:0;color:white;padding:4px;'
    );
    notificationButton.type = 'button';
    notificationButton.id = 'notif-bell';
    notificationButton.setAttribute('aria-label', 'Open bookings');
    notificationButton.dataset.agencyTab = 'bookings';

    const badge = createAgencyDashboardElement(
        'span',
        '0',
        'display:none;position:absolute;top:-5px;right:-5px;background:#ff7675;color:white;font-size:10px;padding:2px 6px;border-radius:50%;font-weight:bold;border:2px solid #2d3436;'
    );
    badge.id = 'bell-badge';
    notificationButton.appendChild(badge);
    brandRow.appendChild(notificationButton);
    sidebar.appendChild(brandRow);

    const nav = createAgencyDashboardElement('nav', null, 'display:flex;flex-direction:column;gap:2px;');
    const navItems = [
        ['earnings', '📊 Dashboard'],
        ['bookings', '📅 Bookings'],
        ['packages', '🎒 My Packages'],
        ['hotels', '🏨 Hotels Package'],
        ['profile', '👤 Agency Profile']
    ];

    navItems.forEach(function ([tab, label]) {
        const item = createAgencyDashboardElement(
            'button',
            null,
            'width:100%;text-align:left;padding:12px;cursor:pointer;border-radius:8px;margin-bottom:5px;background:transparent;border:0;color:white;font:inherit;display:flex;justify-content:space-between;align-items:center;'
        );
        item.type = 'button';
        item.className = 'nav-item';
        item.dataset.agencyTab = tab;

        const labelSpan = createAgencyDashboardElement('span', null);
        labelSpan.textContent = label;
        item.appendChild(labelSpan);

        if (tab === 'bookings') {
            const count = createAgencyDashboardElement(
                'span',
                '0',
                'background:#ff9f43;color:white;padding:2px 8px;border-radius:10px;font-size:10px;display:none;'
            );
            count.id = 'side-notif-count';
            item.appendChild(count);
        }

        nav.appendChild(item);
    });

    const logoutNav = createAgencyDashboardElement(
        'button',
        '🚪 Logout',
        'width:100%;text-align:left;padding:15px;cursor:pointer;color:#ff7675;margin-top:50px;font-weight:bold;border:0;border-top:1px solid #444;background:transparent;font:inherit;'
    );
    logoutNav.type = 'button';
    logoutNav.dataset.agencyLogout = 'confirm';
    nav.appendChild(logoutNav);
    sidebar.appendChild(nav);

    const mainContent = createAgencyDashboardElement(
        'main',
        null,
        'flex:1;padding:40px;overflow-y:auto;background:#f8f9fa;'
    );
    mainContent.id = 'main-content';
    mainContent.className = 'agency-main-content';
    mainContent.setAttribute('tabindex', '-1');

    root.appendChild(sidebar);
    root.appendChild(mainContent);

    const logoutModal = createAgencyDashboardElement(
        'div',
        null,
        'display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,.7);z-index:1000;justify-content:center;align-items:center;'
    );
    logoutModal.id = 'logout-modal';
    logoutModal.className = 'agency-overlay-modal';
    logoutModal.setAttribute('role', 'dialog');
    logoutModal.setAttribute('aria-modal', 'true');
    logoutModal.setAttribute('aria-labelledby', 'agency-logout-title');

    const logoutCard = createAgencyDashboardElement(
        'div',
        null,
        'background:white;padding:30px;border-radius:12px;text-align:center;max-width:350px;'
    );
    const logoutTitle = createAgencyDashboardElement('h2', 'Logout?', 'margin:0 0 20px 0;');
    logoutTitle.id = 'agency-logout-title';
    logoutCard.appendChild(logoutTitle);

    const logoutActions = createAgencyDashboardElement('div', null, 'display:flex;gap:10px;');
    const logoutYes = createAgencyDashboardElement(
        'button',
        'Yes',
        'background:#ff7675;color:white;flex:1;padding:12px;border:none;border-radius:5px;cursor:pointer;font-weight:bold;'
    );
    logoutYes.type = 'button';
    logoutYes.dataset.agencyLogout = 'execute';

    const logoutNo = createAgencyDashboardElement(
        'button',
        'No',
        'background:#eee;color:#2d3436;flex:1;padding:12px;border:none;border-radius:5px;cursor:pointer;font-weight:bold;'
    );
    logoutNo.type = 'button';
    logoutNo.dataset.agencyLogout = 'cancel';

    logoutActions.appendChild(logoutYes);
    logoutActions.appendChild(logoutNo);
    logoutCard.appendChild(logoutActions);
    logoutModal.appendChild(logoutCard);

    const actionModal = createAgencyDashboardElement(
        'div',
        null,
        'display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,.8);z-index:2000;justify-content:center;align-items:center;padding:20px;box-sizing:border-box;'
    );
    actionModal.id = 'action-modal';
    actionModal.className = 'agency-overlay-modal';
    actionModal.setAttribute('role', 'dialog');
    actionModal.setAttribute('aria-modal', 'true');
    actionModal.setAttribute('aria-labelledby', 'agency-action-modal-title');

    const actionModalContent = createAgencyDashboardElement(
        'div',
        null,
        'background:white;padding:30px;border-radius:15px;max-width:400px;width:100%;box-shadow:0 10px 30px rgba(0,0,0,.3);box-sizing:border-box;'
    );
    actionModalContent.id = 'action-modal-content';
    actionModalContent.setAttribute('tabindex', '-1');
    actionModal.appendChild(actionModalContent);

    app.replaceChildren(root, logoutModal, actionModal);

    nav.addEventListener('click', function (event) {
        const button = event.target.closest('[data-agency-tab]');
        if (!button || !nav.contains(button)) return;
        const tab = button.dataset.agencyTab;
        if (typeof window.showTab === 'function') window.showTab(tab);
    });

    notificationButton.addEventListener('click', function () {
        if (typeof window.showTab === 'function') window.showTab('bookings');
    });

    logoutNav.addEventListener('click', function () {
        if (typeof window.confirmLogout === 'function') window.confirmLogout();
    });

    logoutYes.addEventListener('click', function () {
        if (typeof window.executeLogout === 'function') window.executeLogout();
    });

    logoutNo.addEventListener('click', function () {
        logoutModal.style.display = 'none';
    });

    logoutModal.addEventListener('click', function (event) {
        if (event.target === logoutModal) logoutModal.style.display = 'none';
    });

    actionModal.addEventListener('click', function (event) {
        if (event.target === actionModal) window.closeActionModal();
    });

    actionModal.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            window.closeActionModal();
        }
    });

    logoutModal.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            logoutModal.style.display = 'none';
        }
    });

    showTab('earnings');
    loadAgencyVerificationBanner(user);
}


window.loadAgencyVerificationBanner=async function(user){
    const container=document.getElementById('main-content');
    if(!container)return;

    const verification=await getAgencyVerification(user.id).catch(()=>null);
    document.getElementById('agency-verification-banner')?.remove();
    if(!verification||verification.status==='approved')return;

    const isDenied=verification.status==='denied';
    const color=isDenied?'#ff7675':'#f39c12';
    const text=isDenied
        ? 'Your verification was denied. Please contact TourSetu support.'
        : 'Your registration is submitted and waiting for admin approval. Your packages remain hidden from customers until approval.';

    const banner=document.createElement('div');
    banner.id='agency-verification-banner';
    banner.style.cssText='margin:0 0 20px;padding:14px 18px;border-radius:10px;border-left:5px solid '+color+';background:white;box-shadow:0 2px 8px rgba(0,0,0,.06);color:#444;';

    const title=document.createElement('strong');
    title.textContent='Agency Verification: '+String(verification.status||'pending').toUpperCase();

    const message=document.createElement('span');
    message.style.cssText='font-size:13px;';
    message.textContent=text;

    banner.appendChild(title);
    banner.appendChild(document.createElement('br'));
    banner.appendChild(message);
    container.prepend(banner);
};

function setAgencyTabMessage(container, message, style) {
    if (!container) return;
    const box = createAgencyDashboardElement(
        'div',
        null,
        style || 'padding:20px;color:#666;'
    );
    box.textContent = message || '';
    container.replaceChildren(box);
}

function createAgencyMetricCard(label, value, accent) {
    const card = createAgencyDashboardElement(
        'div',
        null,
        'border-top:5px solid ' + accent + ';background:white;padding:25px;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,.05);'
    );
    const small = createAgencyDashboardElement(
        'small',
        label,
        'font-weight:700;letter-spacing:.02em;'
    );
    const heading = createAgencyDashboardElement(
        'h2',
        value,
        'margin:8px 0 0;'
    );
    card.appendChild(small);
    card.appendChild(heading);
    return card;
}

function createAgencySectionTitle(title, icon) {
    const heading = createAgencyDashboardElement(
        'h1',
        null,
        'margin:0;'
    );
    heading.textContent = (icon ? icon + ' ' : '') + title;
    return heading;
}

function createAgencyBookingInfo(label, value, options) {
    const wrap = createAgencyDashboardElement('div', null, options?.wrapStyle || '');
    const labelEl = createAgencyDashboardElement(
        'label',
        label,
        'font-size:11px;color:#999;font-weight:bold;display:block;'
    );
    const valueEl = createAgencyDashboardElement(
        options?.tag || 'p',
        value == null || value === '' ? 'Not Provided' : String(value),
        options?.valueStyle || 'margin:5px 0;font-size:14px;color:#2d3436;'
    );
    wrap.appendChild(labelEl);
    wrap.appendChild(valueEl);
    return wrap;
}

function createAgencyTrekkingBox(title, items, accent, background) {
    const box = createAgencyDashboardElement(
        'div',
        null,
        'margin-top:10px;padding:12px 15px;background:' + background + ';border-left:4px solid ' + accent + ';border-radius:6px;font-size:13px;box-shadow:0 1px 3px rgba(0,0,0,.02);'
    );
    const titleEl = createAgencyDashboardElement(
        'span',
        title,
        'color:' + accent + ';font-weight:bold;display:block;margin-bottom:5px;font-size:14px;'
    );
    const list = createAgencyDashboardElement(
        'span',
        null,
        'color:#444;line-height:1.6;'
    );
    list.textContent = items.join(' | ');
    box.appendChild(titleEl);
    box.appendChild(list);
    return box;
}


function createAgencyVendorSettlementPanel(booking, ledger) {
    const panel = createAgencyDashboardElement('section', null,
        'margin-top:18px;padding:16px;background:#fffaf0;border:1px solid #f4d9a6;border-radius:10px;');
    panel.appendChild(createAgencyDashboardElement('h4', 'Payment settlement',
        'margin:0 0 12px;color:#2d3436;font-size:15px;'));

    const tokenStatus = !ledger ? 'Pending' :
        ledger.payment_status === 'confirmed' ? 'Verified' :
        ledger.payment_status === 'pending_verification' ? 'UTR Submitted' :
        ledger.payment_status === 'rejected' ? 'UTR Rejected' : 'Pending';
    const vendorAmount = Number(ledger?.vendor_balance_amount ?? ledger?.vendor_base_price ?? booking?.total_price ?? 0);
    const vendorStatus = ledger?.vendor_balance_status === 'received' ? 'Received by Agency' : 'Pending Tour Start';
    const amountLabel = 'Vendor Base Price (100% — payable on Tour Start)';
    const rowStyle = 'display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid #f0e5d0;';
    const tokenRow = createAgencyDashboardElement('div', null, rowStyle);
    tokenRow.appendChild(createAgencyDashboardElement('strong', 'TourSetu Commission (15% — Paid Upfront)'));
    tokenRow.appendChild(createAgencyDashboardElement('span', tokenStatus, 'font-weight:800;color:' + (tokenStatus === 'Verified' ? '#16834a' : '#9a6500') + ';'));
    panel.appendChild(tokenRow);

    const vendorRow = createAgencyDashboardElement('div', null, rowStyle);
    vendorRow.appendChild(createAgencyDashboardElement('strong', amountLabel));
    vendorRow.appendChild(createAgencyDashboardElement('span', vendorStatus + ' · ₹' + vendorAmount.toLocaleString('en-IN', {minimumFractionDigits:2,maximumFractionDigits:2}),
        'font-weight:800;color:' + (vendorStatus === 'Received by Agency' ? '#16834a' : '#9a6500') + ';'));
    panel.appendChild(vendorRow);

    if (ledger?.vendor_balance_method_note) {
        panel.appendChild(createAgencyDashboardElement('p', 'Method note: ' + ledger.vendor_balance_method_note,
            'margin:8px 0 0;color:#59636e;font-size:12px;'));
    }
    if (ledger?.vendor_balance_received_at) {
        panel.appendChild(createAgencyDashboardElement('p', 'Marked received: ' + new Date(ledger.vendor_balance_received_at).toLocaleString('en-IN'),
            'margin:5px 0 0;color:#59636e;font-size:12px;'));
    }

    if (ledger && ledger.payment_status === 'confirmed' && ledger.vendor_balance_status !== 'received') {
        const note = createAgencyDashboardElement('input');
        note.type = 'text';
        note.maxLength = 120;
        note.placeholder = 'Optional method note (e.g. Cash or Direct UPI)';
        note.setAttribute('aria-label', 'Optional vendor base-price settlement method note');
        note.dataset.vendorMethodNote = ledger.id;
        note.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:11px;border:1px solid #d5dbe2;border-radius:8px;font:inherit;';
        panel.appendChild(note);
        const receive = createAgencyDashboardElement('button', 'Mark 100% Vendor Base Received',
            'margin-top:10px;background:#16834a;color:white;border:0;border-radius:8px;padding:11px 15px;font-weight:800;cursor:pointer;');
        receive.type = 'button';
        receive.dataset.agencyVendorReceived = ledger.id;
        panel.appendChild(receive);
    } else if (ledger?.vendor_balance_status === 'received') {
        const wa = createAgencyDashboardElement('button', 'WhatsApp Tour-Start Payment Confirmation',
            'margin-top:10px;background:#128c7e;color:white;border:0;border-radius:8px;padding:10px 14px;font-weight:800;cursor:pointer;');
        wa.type = 'button';
        wa.dataset.agencyVendorWa = ledger.id;
        wa.dataset.vendorAmount = String(vendorAmount);
        wa.dataset.vendorBookingId = String(booking?.id || ledger.legacy_booking_id || ledger.id);
        panel.appendChild(wa);
    } else if (!ledger && booking && ['approved','confirmed','paid'].includes(String(booking.status || '').toLowerCase())) {
        panel.appendChild(createAgencyDashboardElement('p', 'The 15% TourSetu commission is pending verification. The agency base-price settlement is due directly from the customer on the tour start date.',
            'margin:10px 0 0;color:#7a5a25;font-size:12px;'));
    }
    return panel;
}

function createAgencyDirectPackageBookingCard(ledger) {
    const card = createAgencyDashboardElement('article', null,
        'background:white;padding:22px;margin-bottom:18px;border-left:5px solid #2ecc71;border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,.05);');
    card.appendChild(createAgencyDashboardElement('h3', ledger.package_title || 'Agency package booking',
        'margin:0 0 6px;color:#2d3436;'));
    card.appendChild(createAgencyDashboardElement('p', 'Package booking ID: ' + ledger.id,
        'margin:0;color:#64748b;font-size:12px;overflow-wrap:anywhere;'));
    card.appendChild(createAgencyDashboardElement('p', 'Customer: ' + ledger.customer_name + ' · ' + ledger.customer_phone,
        'margin:8px 0;color:#475569;'));
    card.appendChild(createAgencyDashboardElement('p', 'Travel: ' + ledger.travel_date + ' · Guests: ' + ledger.guest_count + ' · Total: ₹' + Number(ledger.customer_total_amount || 0).toLocaleString('en-IN'),
        'margin:8px 0;color:#475569;'));
    card.appendChild(createAgencyVendorSettlementPanel(null, ledger));
    return card;
}

function createAgencyBookingCard(booking) {
    const isPaid = booking.status === 'paid';
    const isPending = booking.status === 'pending';
    const isCancelled = booking.status === 'cancelled';

    let statusColor = '#ff9f43';
    if (isCancelled || booking.status === 'denied') statusColor = '#ff7675';
    if (booking.status === 'approved' || booking.status === 'paid') statusColor = '#2ecc71';

    const displayPhone = isPaid ? (booking.customer_phone || 'Not Provided') : 'Locked (Visible after Payment)';
    const rawEmail = String(booking.customer_email || '');
    const displayEmail = isPaid
        ? rawEmail
        : rawEmail.replace(/(.{3})(.*)(?=@)/, '$1***');
    const travelDateStr = booking.travel_date
        ? new Date(booking.travel_date).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
        })
        : 'Not Set';

    const card = createAgencyDashboardElement(
        'article',
        null,
        'background:white;padding:25px;margin-bottom:20px;border-left:5px solid ' + statusColor + ';border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.05);'
    );

    const header = createAgencyDashboardElement(
        'div',
        null,
        'display:flex;justify-content:space-between;align-items:flex-start;gap:20px;'
    );

    const titleWrap = createAgencyDashboardElement('div', null, 'min-width:0;');
    const title = createAgencyDashboardElement(
        'h3',
        booking.package_title || 'Untitled Package',
        'margin:0;color:#2d3436;overflow-wrap:anywhere;'
    );
    const meta = createAgencyDashboardElement(
        'div',
        null,
        'margin-top:5px;display:flex;gap:15px;font-size:12px;color:#636e72;flex-wrap:wrap;'
    );
    meta.appendChild(createAgencyDashboardElement(
        'span',
        '📩 Requested: ' + new Date(booking.created_at).toLocaleDateString('en-IN')
    ));
    meta.appendChild(createAgencyDashboardElement(
        'span',
        '📅 TRAVEL DATE: ' + travelDateStr,
        'color:white;background:#ff9f43;padding:2px 8px;border-radius:4px;font-weight:bold;'
    ));
    titleWrap.appendChild(title);
    titleWrap.appendChild(meta);

    const totalWrap = createAgencyDashboardElement('div', null, 'text-align:right;flex-shrink:0;');
    totalWrap.appendChild(createAgencyDashboardElement(
        'div',
        '₹' + (booking.total_price || 0),
        'font-size:22px;font-weight:bold;color:#2ecc71;'
    ));
    totalWrap.appendChild(createAgencyDashboardElement(
        'span',
        String(booking.status || 'pending').toUpperCase(),
        'display:inline-block;padding:4px 10px;border-radius:15px;font-size:11px;font-weight:bold;background:#f0f0f0;color:' + statusColor + ';'
    ));

    header.appendChild(titleWrap);
    header.appendChild(totalWrap);
    card.appendChild(header);

    const infoGrid = createAgencyDashboardElement(
        'div',
        null,
        'margin-top:20px;padding:15px;background:#f4f7f6;border-radius:10px;display:grid;grid-template-columns:1fr 1fr;gap:15px;'
    );
    infoGrid.appendChild(createAgencyBookingInfo(
        '📍 PICKUP ADDRESS',
        booking.customer_address || 'Not Provided'
    ));

    const phoneWrap = createAgencyDashboardElement('div');
    phoneWrap.appendChild(createAgencyDashboardElement(
        'label',
        '📞 CUSTOMER PHONE',
        'font-size:11px;color:#999;font-weight:bold;display:block;'
    ));
    const phoneValue = createAgencyDashboardElement(
        isPaid ? 'a' : 'p',
        displayPhone,
        'margin:5px 0;font-size:15px;font-weight:bold;color:' + (isPaid ? '#ff9f43' : '#999') + ';'
    );
    if (isPaid) {
        const phoneDigits = String(booking.customer_phone || '').replace(/[^0-9+]/g, '');
        if (phoneDigits) {
            phoneValue.href = 'tel:' + phoneDigits;
            phoneValue.rel = 'nofollow';
        }
    }
    phoneWrap.appendChild(phoneValue);
    infoGrid.appendChild(phoneWrap);
    card.appendChild(infoGrid);

    const details = createAgencyDashboardElement(
        'div',
        null,
        'margin-top:15px;border-top:1px dashed #ddd;padding-top:10px;display:flex;justify-content:space-between;align-items:flex-start;gap:15px;'
    );
    const detailsBody = createAgencyDashboardElement('div', null, 'width:100%;min-width:0;');

    const vehicles = createAgencyDashboardElement(
        'p',
        null,
        'font-size:13px;margin:0;color:#636e72;overflow-wrap:anywhere;'
    );
    const vehicleLabel = createAgencyDashboardElement('b', 'Selected Vehicles:');
    vehicles.appendChild(vehicleLabel);
    vehicles.appendChild(document.createTextNode(' ' + (booking.selected_vehicles || 'Not Provided')));
    detailsBody.appendChild(vehicles);

    const kGhodaPrice = parseFloat(booking.kedar_ghoda_Qty) || 0;
    const kDandiPrice = parseFloat(booking.kedar_dandi_Qty) || 0;
    const kPitthuPrice = parseFloat(booking.kedar_pitthu_Qty) || 0;
    const kKandiPrice = parseFloat(booking.kedar_kandi_Qty) || 0;
    const kGhodaMax = parseInt(booking.kedar_ghoda_max_members || booking.ghoda_max) || 0;
    const kDandiMax = parseInt(booking.kedar_dandi_max_members || booking.dandi_max) || 0;
    const kPitthuMax = parseInt(booking.kedar_pitthu_max_members || booking.pitthu_max) || 0;
    const kKandiMax = parseInt(booking.kedar_kandi_max_members || booking.kandi_max) || 0;
    const kedarItems = [];
    if (kGhodaPrice > 0) kedarItems.push('Ghoda: ₹' + kGhodaPrice + ' (' + kGhodaMax + ' Person)');
    if (kDandiPrice > 0) kedarItems.push('Dandi: ₹' + kDandiPrice + ' (' + kDandiMax + ' Person)');
    if (kPitthuPrice > 0) kedarItems.push('Pitthu: ₹' + kPitthuPrice + ' (' + kPitthuMax + ' Person)');
    if (kKandiPrice > 0) kedarItems.push('Kandi: ₹' + kKandiPrice + ' (' + kKandiMax + ' Person)');
    if (kedarItems.length) {
        detailsBody.appendChild(createAgencyTrekkingBox(
            '⛰️ Trekking Service Only For Kedarnath:',
            kedarItems,
            '#27ae60',
            '#f0faf7'
        ));
    }

    const vGhodaPrice = parseFloat(booking.vaishno_ghoda_price) || 0;
    const vDandiPrice = parseFloat(booking.vaishno_dandi_price) || 0;
    const vPitthuPrice = parseFloat(booking.vaishno_pitthu_price) || 0;
    const vGhodaMax = parseInt(booking.vaishno_ghoda_max_members || booking.vaishno_ghoda_max) || 0;
    const vDandiMax = parseInt(booking.vaishno_dandi_max_members || booking.vaishno_dandi_max) || 0;
    const vPitthuMax = parseInt(booking.vaishno_pitthu_max_members || booking.vaishno_pitthu_max) || 0;
    const vaishnoItems = [];
    if (vGhodaPrice > 0) vaishnoItems.push('Ghoda: ₹' + vGhodaPrice + ' (' + vGhodaMax + ' Person)');
    if (vDandiPrice > 0) vaishnoItems.push('Dandi: ₹' + vDandiPrice + ' (' + vDandiMax + ' Person)');
    if (vPitthuPrice > 0) vaishnoItems.push('Pitthu: ₹' + vPitthuPrice + ' (' + vPitthuMax + ' Person)');
    if (vaishnoItems.length) {
        detailsBody.appendChild(createAgencyTrekkingBox(
            '⛰️ Trekking Service Only For Vaishno Devi:',
            vaishnoItems,
            '#d35400',
            '#fffcf0'
        ));
    }

    detailsBody.appendChild(createAgencyDashboardElement(
        'p',
        'Customer Email: ' + (displayEmail || 'Not Provided'),
        'font-size:12px;margin-top:8px;color:#999;overflow-wrap:anywhere;'
    ));

    if (booking.policy_agreed) {
        details.appendChild(detailsBody);
        details.appendChild(createAgencyDashboardElement(
            'div',
            '✅ 15% COMMISSION POLICY AGREED',
            'background:#e3faf3;color:#2ecc71;font-size:10px;padding:4px 10px;border-radius:5px;font-weight:bold;border:1px solid #2ecc71;flex-shrink:0;'
        ));
    } else {
        details.appendChild(detailsBody);
    }
    card.appendChild(details);

    const actions = createAgencyDashboardElement('div', null, 'margin-top:20px;');
    if (isCancelled) {
        actions.appendChild(createAgencyDashboardElement(
            'div',
            '🚫 CUSTOMER CANCELLED',
            'background:#fff5f5;color:#ff7675;padding:12px;border-radius:8px;border:1px solid #ff7675;text-align:center;font-weight:bold;'
        ));
    } else if (isPending) {
        const actionRow = createAgencyDashboardElement(
            'div',
            null,
            'border-top:1px solid #eee;padding-top:15px;display:flex;gap:12px;flex-wrap:wrap;'
        );
        const approve = createAgencyDashboardElement(
            'button',
            'Approve Request',
            'background:#2ecc71;color:white;border:none;padding:10px 20px;border-radius:5px;cursor:pointer;font-weight:bold;'
        );
        approve.type = 'button';
        approve.dataset.agencyBookingAction = 'approved';
        approve.dataset.bookingId = String(booking.id || '');
        approve.dataset.customerId = String(booking.customer_id || '');
        approve.dataset.packageTitle = String(booking.package_title || '');

        const deny = createAgencyDashboardElement(
            'button',
            'Deny Request',
            'background:#ff7675;color:white;border:none;padding:10px 20px;border-radius:5px;cursor:pointer;font-weight:bold;'
        );
        deny.type = 'button';
        deny.dataset.agencyBookingAction = 'denied';
        deny.dataset.bookingId = String(booking.id || '');
        deny.dataset.customerId = String(booking.customer_id || '');
        deny.dataset.packageTitle = String(booking.package_title || '');

        actionRow.appendChild(approve);
        actionRow.appendChild(deny);
        actions.appendChild(actionRow);
    }
    card.appendChild(actions);
    if (booking._agencyPaymentLedger || ['approved','confirmed','paid'].includes(String(booking.status || '').toLowerCase())) {
        card.appendChild(createAgencyVendorSettlementPanel(booking, booking._agencyPaymentLedger || null));
    }

    return card;
}

async function renderAgencyBookingsTab(container, bookingsData, userId, client) {
    container.replaceChildren();
    container.appendChild(createAgencySectionTitle('Customer Bookings', '📅'));

    const listArea = createAgencyDashboardElement('div', null, 'margin-top:20px;');
    listArea.id = 'booking-list-area';
    listArea.appendChild(createAgencyDashboardElement('p', 'Loading...'));
    container.appendChild(listArea);

    const { data: settlementRows, error: settlementError } = await client
        .from('agency_package_bookings')
        .select('*')
        .eq('agency_id', userId)
        .order('created_at', { ascending: false });
    if (settlementError) {
        console.error('Agency vendor settlement fetch failed:', settlementError);
        setAgencyTabMessage(listArea, 'Unable to load payment settlement details: ' + settlementError.message,
            'padding:16px;color:#9b2c2c;background:#fff5f5;border-radius:10px;');
        return;
    }

    const ledgers = settlementRows || [];
    const byLegacyId = new Map(ledgers.filter(row => row.legacy_booking_id != null)
        .map(row => [String(row.legacy_booking_id), row]));
    const agencyBookings = Array.isArray(bookingsData) ? bookingsData : [];
    agencyBookings.forEach(booking => { booking._agencyPaymentLedger = byLegacyId.get(String(booking.id)) || null; });

    if (agencyBookings.length === 0 && ledgers.length === 0) {
        setAgencyTabMessage(listArea, 'No booking requests found.', 'padding:20px;color:#666;background:white;border-radius:10px;');
        return;
    }

    listArea.replaceChildren();
    agencyBookings.forEach(function (booking) {
        listArea.appendChild(createAgencyBookingCard(booking));
    });
    ledgers.filter(row => row.legacy_booking_id == null).forEach(row => {
        listArea.appendChild(createAgencyDirectPackageBookingCard(row));
    });

    listArea.addEventListener('click', async function (event) {
        const receive = event.target.closest('[data-agency-vendor-received]');
        if (receive && listArea.contains(receive)) {
            const ledgerId = receive.dataset.agencyVendorReceived;
            const noteInput = listArea.querySelector('[data-vendor-method-note="' + ledgerId + '"]');
            const methodNote = String(noteInput?.value || '').trim();
            if (!window.confirm('Confirm that you received the vendor meetup balance for this booking?')) return;
            receive.disabled = true;
            const { error } = await client.rpc('mark_agency_vendor_balance_received', {
                p_booking_id: ledgerId,
                p_method_note: methodNote || null
            });
            if (error) {
                alert('Meetup payment confirmation failed: ' + error.message);
                receive.disabled = false;
                return;
            }
            await renderAgencyBookingsTab(container, agencyBookings, userId, client);
            return;
        }

        const wa = event.target.closest('[data-agency-vendor-wa]');
        if (wa && listArea.contains(wa)) {
            const bookingId = wa.dataset.vendorBookingId;
            const amount = Number(wa.dataset.vendorAmount || 0);
            const message = 'TourSetu meetup payment confirmation: Booking ID ' + bookingId +
                '. The operator has confirmed receiving the vendor balance of ₹' +
                amount.toLocaleString('en-IN', {minimumFractionDigits:2,maximumFractionDigits:2}) +
                ' at pickup/meetup.';
            window.open('https://wa.me/919286166994?text=' + encodeURIComponent(message), '_blank', 'noopener,noreferrer');
            return;
        }

        const button = event.target.closest('[data-agency-booking-action]');
        if (!button || !listArea.contains(button)) return;
        const action = button.dataset.agencyBookingAction;
        if (typeof window.openActionModal === 'function') {
            window.openActionModal(
                button.dataset.bookingId,
                action,
                button.dataset.customerId,
                button.dataset.packageTitle
            );
        }
    });
}

async function renderAgencyPackagesTab(container, userId, client) {
    container.replaceChildren();

    const header = createAgencyDashboardElement(
        'div',
        null,
        'display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;gap:15px;flex-wrap:wrap;'
    );
    header.appendChild(createAgencySectionTitle('My Packages', '🎒'));

    const createButton = createAgencyDashboardElement(
        'button',
        '+ CREATE NEW',
        'background:#2ecc71;color:white;border:none;border-radius:8px;cursor:pointer;font-weight:800;'
    );
    createButton.className = 'agency-create-package-btn';
    createButton.type = 'button';
    createButton.setAttribute('aria-label', 'Create a new travel package');
    createButton.addEventListener('click', function () {
        if (typeof window.showPackageForm === 'function') window.showPackageForm();
    });
    header.appendChild(createButton);
    container.appendChild(header);

    const formArea = createAgencyDashboardElement('div');
    formArea.id = 'package-form-area';
    const listArea = createAgencyDashboardElement('div');
    listArea.id = 'pkg-list-container';
    container.appendChild(formArea);
    container.appendChild(listArea);

    setAgencyTabMessage(listArea, 'Loading packages...', 'padding:20px;color:#666;');
    const { data: myPackages, error } = await client
        .from('packages')
        .select('*')
        .eq('agency_id', userId)
        .order('created_at', { ascending: false });

    if (error) {
        setAgencyTabMessage(listArea, 'Unable to load packages right now.', 'padding:20px;color:#b23b3b;background:#fff5f5;border-radius:10px;');
        return;
    }

    if (!myPackages || myPackages.length === 0) {
        setAgencyTabMessage(listArea, 'No packages created yet.', 'padding:20px;color:#666;background:white;border-radius:10px;');
        return;
    }

    listArea.replaceChildren();
    myPackages.forEach(function (pkg) {
        const card = createAgencyDashboardElement(
            'article',
            null,
            'background:white;padding:20px;border-radius:12px;margin-bottom:15px;display:flex;justify-content:space-between;align-items:center;gap:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);border-left:5px solid #ff9f43;'
        );
        const info = createAgencyDashboardElement('div', null, 'flex:1;min-width:0;');
        info.appendChild(createAgencyDashboardElement(
            'h3',
            pkg.title || 'Untitled',
            'margin:0;color:#2d3436;overflow-wrap:anywhere;'
        ));
        const location = createAgencyDashboardElement('p', null, 'margin:5px 0;color:#666;font-size:14px;overflow-wrap:anywhere;');
        location.appendChild(document.createTextNode('📍 From: '));
        location.appendChild(createAgencyDashboardElement('b', pkg.starting_location || 'N/A'));
        info.appendChild(location);

        const timingText = typeof pkg.start_tour_timing === 'string' ? pkg.start_tour_timing : '';
        const timingMatch = timingText.match(/^(\\d{1,2}):(\\d{2})/);
        const timingDisplay = timingMatch
            ? `${Number(timingMatch[1]) % 12 || 12}:${timingMatch[2]} ${Number(timingMatch[1]) >= 12 ? 'PM' : 'AM'}`
            : 'Not specified';
        const timingRow = createAgencyDashboardElement('p', null, 'margin:5px 0;color:#666;font-size:14px;overflow-wrap:anywhere;');
        timingRow.appendChild(document.createTextNode('🕒 Start tour: '));
        timingRow.appendChild(createAgencyDashboardElement('b', timingDisplay));
        info.appendChild(timingRow);

        // Show the latest persisted package details on the agency card so edits
        // are visible immediately after the packages list is reloaded.
        const durationValue = Number(pkg.tour_days);
        const durationRow = createAgencyDashboardElement(
            'p',
            null,
            'margin:5px 0;color:#666;font-size:14px;overflow-wrap:anywhere;'
        );
        durationRow.appendChild(document.createTextNode('📅 Tour duration: '));
        durationRow.appendChild(createAgencyDashboardElement(
            'b',
            Number.isFinite(durationValue) && durationValue > 0
                ? durationValue + (durationValue === 1 ? ' day' : ' days')
                : 'Not specified'
        ));
        info.appendChild(durationRow);

        let savedDestinations = pkg.destination ?? pkg.destinations ?? [];
        if (typeof savedDestinations === 'string') {
            try { savedDestinations = JSON.parse(savedDestinations); } catch (_) {
                savedDestinations = savedDestinations.split(',').map(function (value) { return value.trim(); }).filter(Boolean);
            }
        }
        if (!Array.isArray(savedDestinations)) savedDestinations = savedDestinations ? [savedDestinations] : [];
        const destinationsRow = createAgencyDashboardElement(
            'p',
            null,
            'margin:5px 0;color:#666;font-size:14px;overflow-wrap:anywhere;'
        );
        destinationsRow.appendChild(document.createTextNode('📍 Destinations: '));
        destinationsRow.appendChild(createAgencyDashboardElement(
            'b',
            savedDestinations.length ? savedDestinations.join(', ') : 'Not specified'
        ));
        info.appendChild(destinationsRow);

        let savedVehicles = pkg.vehicles;
        if (typeof savedVehicles === 'string') {
            try { savedVehicles = JSON.parse(savedVehicles); } catch (_) { savedVehicles = []; }
        }
        if (!Array.isArray(savedVehicles)) savedVehicles = [];
        const vehicleSummary = savedVehicles.map(function (vehicle) {
            if (!vehicle || typeof vehicle !== 'object') return '';
            const name = String(vehicle.name || vehicle.id || '').trim();
            const rate = Number(vehicle.rate);
            const maxCars = Number(vehicle.max_cars);
            if (!name) return '';
            return name + (Number.isFinite(rate) ? ' — ₹' + rate.toLocaleString('en-IN') : '') +
                (Number.isFinite(maxCars) && maxCars > 0 ? ' (' + maxCars + ' available)' : '');
        }).filter(Boolean);
        const vehiclesRow = createAgencyDashboardElement(
            'p',
            null,
            'margin:5px 0;color:#666;font-size:14px;overflow-wrap:anywhere;'
        );
        vehiclesRow.appendChild(document.createTextNode('🚐 Vehicles & pricing: '));
        vehiclesRow.appendChild(createAgencyDashboardElement(
            'b',
            vehicleSummary.length ? vehicleSummary.join(' · ') : 'No vehicles selected'
        ));
        info.appendChild(vehiclesRow);

        const pickupRate = Number(pkg.pickup_km_rate);
        const pickupRow = createAgencyDashboardElement(
            'p',
            null,
            'margin:5px 0;color:#666;font-size:14px;overflow-wrap:anywhere;'
        );
        pickupRow.appendChild(document.createTextNode('🛣️ Customer pickup distance charge: '));
        pickupRow.appendChild(createAgencyDashboardElement(
            'b',
            Number.isFinite(pickupRate) && pickupRate >= 0 ? '₹' + pickupRate.toLocaleString('en-IN') + ' / km' : 'Not specified'
        ));
        info.appendChild(pickupRow);

        const description = String(pkg.description || '').trim();
        const descriptionRow = createAgencyDashboardElement(
            'p',
            null,
            'margin:5px 0;color:#666;font-size:14px;overflow-wrap:anywhere;white-space:pre-line;'
        );
        descriptionRow.appendChild(document.createTextNode('📝 Itinerary: '));
        descriptionRow.appendChild(createAgencyDashboardElement(
            'span',
            description || 'Not specified'
        ));
        info.appendChild(descriptionRow);

        const editButton = createAgencyDashboardElement(
            'button',
            '✏️ Edit',
            'background:#ff9f43;color:white;border:none;border-radius:8px;cursor:pointer;font-weight:800;flex-shrink:0;'
        );
        editButton.className = 'agency-package-edit-btn';
        editButton.type = 'button';
        editButton.setAttribute('aria-label', 'Edit package');
        editButton.addEventListener('click', function () {
            if (typeof window.showPackageForm === 'function') {
                window.showPackageForm(encodeURIComponent(JSON.stringify(pkg)));
            }
        });

        card.appendChild(info);
        card.appendChild(editButton);
        listArea.appendChild(card);
    });
}

async function renderAgencyHotelsTab(container) {
    container.replaceChildren();

    const header = createAgencyDashboardElement(
        'div',
        null,
        'display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;gap:15px;flex-wrap:wrap;'
    );
    header.appendChild(createAgencySectionTitle('Hotel Packages (Live Stock)', '🏨'));

    const requestButton = createAgencyDashboardElement(
        'button',
        '📋 My Hotel Requests',
        'background:#3498db;color:white;border:none;padding:10px 18px;border-radius:8px;font-weight:bold;cursor:pointer;font-size:13px;'
    );
    requestButton.type = 'button';
    requestButton.addEventListener('click', function () {
        if (typeof window.renderAgencyHotelBookingRequests === 'function') {
            window.renderAgencyHotelBookingRequests();
        }
    });
    header.appendChild(requestButton);
    container.appendChild(header);

    const list = createAgencyDashboardElement(
        'div',
        null,
        'display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:25px;'
    );
    list.id = 'agency-hotel-pkg-list';
    container.appendChild(list);

    if (typeof window.renderAgencyHotelPackages === 'function') {
        window.renderAgencyHotelPackages();
    }
}

async function renderAgencyProfileTab(container, user) {
    container.replaceChildren();
    container.appendChild(createAgencySectionTitle('Agency Profile', '👤'));

    const meta = user.user_metadata || {};
    const card = createAgencyDashboardElement(
        'section',
        null,
        'background:white;padding:30px;border-radius:8px;border-left:5px solid #ff9f43;margin-top:20px;'
    );
    card.appendChild(createAgencyBookingInfo('Email', user.email || 'Not Provided'));
    card.appendChild(createAgencyBookingInfo('Phone', meta.phone || 'N/A'));

    const statusRow = createAgencyDashboardElement(
        'div', null,
        'display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0;border-top:1px solid #edf0f2;'
    );
    const statusLabel = createAgencyDashboardElement('strong', 'Status', 'color:#344054;');
    const statusBadge = createAgencyDashboardElement(
        'span', '⏳ Pending Approval',
        'display:inline-flex;align-items:center;padding:7px 12px;border-radius:999px;font-size:13px;font-weight:800;background:#fff4d6;color:#946200;'
    );
    statusBadge.id = 'agency-verification-status';
    statusBadge.setAttribute('aria-live', 'polite');
    statusRow.append(statusLabel, statusBadge);
    card.appendChild(statusRow);
    container.appendChild(card);

    try {
        const verification = await getAgencyVerification(user.id);
        window.currentAgencyVerificationStatus = verification?.status || 'pending';
    } catch (error) {
        console.warn('Agency profile verification status could not be loaded:', error);
        window.currentAgencyVerificationStatus = 'pending';
    }
    applyAgencyVerificationBadge(window.currentAgencyVerificationStatus);
}

window.showTab = async function(tabName) {
    const container = document.getElementById('main-content');
    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user || !container) return;

    if (tabName === 'packages' || tabName === 'hotels') {
        const verification = await getAgencyVerification(user.id).catch(function () {
            return null;
        });
        if (!verification || verification.status !== 'approved') {
            const statusText = verification?.status === 'denied'
                ? 'Your verification request was denied. Please contact TourSetu support.'
                : 'Your agency account is pending verification. These sections will unlock after your documents are approved.';

            container.replaceChildren();
            const card = createAgencyDashboardElement(
                'section',
                null,
                'max-width:720px;margin:30px auto;background:white;border-radius:16px;padding:30px;box-shadow:0 4px 16px rgba(0,0,0,.08);text-align:center;'
            );
            card.appendChild(createAgencyDashboardElement('div', '🔒', 'font-size:42px;'));
            card.appendChild(createAgencyDashboardElement('h2', 'Agency Verification Required'));
            card.appendChild(createAgencyDashboardElement('p', statusText, 'color:#666;line-height:1.6;'));
            card.appendChild(createAgencyDashboardElement(
                'div',
                String(verification?.status || 'pending').toUpperCase(),
                'display:inline-block;padding:8px 14px;border-radius:20px;background:#fff3cd;color:#856404;font-weight:800;text-transform:uppercase;'
            ));
            container.appendChild(card);
            return;
        }
    }

    const { data: bookingsData } = await client
        .from('bookings')
        .select('*')
        .eq('agency_id', user.id)
        .order('created_at', { ascending: false });

    const pendingCount = bookingsData
        ? bookingsData.filter(function (booking) {
            return booking.status === 'pending';
        }).length
        : 0;

    const badge = document.getElementById('bell-badge');
    const sideCount = document.getElementById('side-notif-count');
    if (badge && sideCount) {
        badge.textContent = String(pendingCount);
        badge.style.display = pendingCount > 0 ? 'block' : 'none';
        sideCount.textContent = String(pendingCount);
        sideCount.style.display = pendingCount > 0 ? 'block' : 'none';
    }

    if (tabName === 'earnings') {
        const totalRevenue = bookingsData
            ? bookingsData
                .filter(function (booking) {
                    return booking.status === 'paid';
                })
                .reduce(function (sum, booking) {
                    return sum + (parseFloat(booking.total_price) || 0);
                }, 0)
            : 0;

        container.replaceChildren();
        const heading = createAgencySectionTitle('Overview');
        heading.style.marginBottom = '20px';
        container.appendChild(heading);

        const grid = createAgencyDashboardElement(
            'div',
            null,
            'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:20px;'
        );
        grid.appendChild(createAgencyMetricCard('REVENUE (PAID)', '₹' + totalRevenue.toLocaleString('en-IN'), '#2ecc71'));
        grid.appendChild(createAgencyMetricCard('PENDING BOOKINGS', String(pendingCount), '#ff9f43'));
        grid.appendChild(createAgencyMetricCard('ACTIVE PACKAGES', '...', '#3498db'));
        container.appendChild(grid);

        const { count } = await client
            .from('packages')
            .select('*', { count: 'exact', head: true })
            .eq('agency_id', user.id);

        const activePackageCount = document.getElementById('act-pkg-count');
        if (activePackageCount) activePackageCount.textContent = String(count || 0);
    } else if (tabName === 'bookings') {
        await renderAgencyBookingsTab(container, bookingsData, user.id, client);
    } else if (tabName === 'packages') {
        await renderAgencyPackagesTab(container, user.id, client);
    } else if (tabName === 'hotels') {
        await renderAgencyHotelsTab(container);
    } else if (tabName === 'profile') {
        await renderAgencyProfileTab(container, user);
    }
};

window.renderAgencyHotelPackages = async function() {
    const listContainer = document.getElementById('agency-hotel-pkg-list');
    if (!listContainer) return;

    const renderMessage = (message, tone = '#666') => {
        listContainer.replaceChildren();
        const state = document.createElement('div');
        state.style.cssText = 'grid-column:1/-1;text-align:center;padding:40px;color:' + tone + ';';
        state.textContent = message;
        listContainer.appendChild(state);
    };

    renderMessage('Loading live hotel stock…');

    try {
        const client = getClient();

        const [{ data: categories, error: catErr }, { data: hotelsData, error: hotelErr }] =
            await Promise.all([
                client
                    .from('room_categories')
                    .select('*')
                    .order('created_at', { ascending: false }),
                client
                    .from('hotels')
                    .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
                    .eq('status', 'active')
                    .eq('hide_from_search', false)
            ]);

        if (catErr) throw catErr;
        if (hotelErr) console.warn('Hotels Fetch Error:', hotelErr.message);

        if (!categories || categories.length === 0) {
            renderMessage('🏨 No hotel packages available right now.');
            return;
        }

        const hotelMap = new Map();
        (hotelsData || []).forEach(hotel => {
            const id = hotel?.hotel_id || hotel?.id;
            if (id != null) hotelMap.set(String(id), hotel);
        });

        window.__tourSetuAgencyHotelBookingItems = new Map();
        listContainer.replaceChildren();

        categories.forEach(category => {
            const categoryId = String(category?.id || '');
            const hotelInfo = hotelMap.get(String(category?.hotel_id || '')) || {};
            const price = Math.max(0, Number(category?.price_per_night ?? category?.price ?? 0) || 0);
            const totalRooms = Math.max(
                0,
                Number(category?.available_rooms ?? category?.total_rooms ?? 0) || 0
            );
            const hotelName = String(hotelInfo.hotel_name || hotelInfo.name || 'Partner Hotel');
            const cityName = String(hotelInfo.city || hotelInfo.location || 'N/A');
            const address = String(hotelInfo.address || '');
            const categoryName = String(
                category?.room_type || category?.category_name || category?.name || 'Room Package'
            );
            const imagePath = String(hotelInfo.room_image || '');

            window.__tourSetuAgencyHotelBookingItems.set(categoryId, {
                hotelName,
                cityName,
                address,
                categoryName,
                price,
                totalRooms,
                imagePath,
                categoryId
            });

            const card = document.createElement('article');
            card.className = 'card result-card';
            card.style.cssText = [
                'background:white',
                'border-radius:14px',
                'padding:20px',
                'box-shadow:0 6px 18px rgba(0,0,0,.06)',
                'border:1px solid #e7ebef',
                'display:flex',
                'flex-direction:column',
                'gap:14px'
            ].join(';');

            const top = document.createElement('div');
            top.style.cssText = 'display:flex;justify-content:space-between;align-items:flex-start;gap:12px;';

            const badge = document.createElement('span');
            badge.textContent = 'LIVE STOCK';
            badge.style.cssText = 'background:#e8f8f5;color:#218c74;font-size:10px;font-weight:800;padding:5px 9px;border-radius:999px;';

            const priceEl = document.createElement('div');
            priceEl.style.cssText = 'text-align:right;font-weight:800;color:#2ecb71;font-size:18px;';
            priceEl.textContent = '₹' + price.toLocaleString('en-IN');
            const perNight = document.createElement('span');
            perNight.textContent = ' / night';
            perNight.style.cssText = 'font-size:12px;color:#667085;font-weight:600;';
            priceEl.appendChild(perNight);
            top.append(badge, priceEl);

            const title = document.createElement('h3');
            title.textContent = categoryName;
            title.style.cssText = 'margin:0;font-size:18px;color:#2d3436;';

            const hotel = document.createElement('div');
            hotel.style.cssText = 'display:flex;align-items:center;gap:7px;color:#4b5563;font-size:13px;font-weight:700;';
            hotel.textContent = '🏨 ' + hotelName;

            const location = document.createElement('div');
            location.style.cssText = 'font-size:13px;color:#555;display:flex;gap:7px;align-items:flex-start;';
            location.textContent = '📍 ' + cityName + (address ? ' • ' + address : '');

            const availability = document.createElement('div');
            availability.style.cssText = 'font-size:13px;color:#555;display:flex;gap:7px;align-items:center;';
            availability.textContent = '🛏️ Available Rooms: ' + totalRooms + ' Left';

            const actions = document.createElement('div');
            actions.style.cssText = 'margin-top:auto;padding-top:14px;border-top:1px solid #eef1f4;';

            const bookBtn = document.createElement('button');
            bookBtn.type = 'button';
            bookBtn.className = 'agency-hotel-book-btn';
            bookBtn.dataset.roomCategoryId = categoryId;
            bookBtn.disabled = !categoryId || totalRooms <= 0;
            bookBtn.textContent = bookBtn.disabled ? 'SOLD OUT' : 'BOOK MY STOCK';
            bookBtn.setAttribute('aria-label', bookBtn.disabled ? 'Hotel room stock sold out' : 'Book hotel room stock');
            bookBtn.style.cssText = [
                'width:100%',
                'min-height:46px',
                'background:' + (bookBtn.disabled ? '#b8c1cc' : '#3498db'),
                'color:white',
                'border:none',
                'padding:12px 16px',
                'border-radius:9px',
                'font-weight:800',
                'font-size:13px',
                'cursor:' + (bookBtn.disabled ? 'not-allowed' : 'pointer')
            ].join(';');

            actions.appendChild(bookBtn);
            card.append(top, title, hotel, location, availability, actions);
            listContainer.appendChild(card);
        });

        if (!listContainer.dataset.hotelBookingDelegation) {
            listContainer.dataset.hotelBookingDelegation = 'true';
            listContainer.addEventListener('click', event => {
                const target = event.target instanceof Element
                    ? event.target.closest('.agency-hotel-book-btn')
                    : null;
                const button = target instanceof HTMLButtonElement ? target : null;
                if (!button || button.disabled || !listContainer.contains(button)) return;

                const item = window.__tourSetuAgencyHotelBookingItems?.get(button.dataset.roomCategoryId);
                if (!item) return;

                window.openHotelBookingModal(
                    item.hotelName,
                    item.cityName,
                    item.address,
                    item.categoryName,
                    item.price,
                    item.totalRooms,
                    item.imagePath,
                    item.categoryId
                );
            });
        }
    } catch (err) {
        console.error('Dashboard Rendering Error:', err);
        renderMessage('Failed to load hotel packages. Please try again.', '#d64545');
    }
};

window.openActionModal = function(bookingId, type, customerId, packageTitle) {
    const modal = document.getElementById('action-modal');
    const content = document.getElementById('action-modal-content');
    if (!modal || !content) return;
    const safeBookingId = String(bookingId || '').trim();
    const safeCustomerId = String(customerId || '').trim();
    const safePackageTitle = String(packageTitle || 'this package').trim();
    if (!safeBookingId || !safeCustomerId || !['approved', 'denied'].includes(type)) return;
    content.replaceChildren();
    const title = createAgencyDashboardElement('h3', type === 'approved' ? 'Vehicle & Driver Details' : 'Deny Booking Request', 'margin:0;color:' + (type === 'approved' ? '#168a4a' : '#c0392b') + ';');
    title.id = 'agency-action-modal-title';
    const message = createAgencyDashboardElement('p', type === 'approved'
        ? 'Complete all vehicle, driver and permit checks. The booking will be approved only after these details and document photos are saved.'
        : 'This action will notify the customer and decline this request.',
        'font-size:14px;color:#666;line-height:1.5;margin:10px 0 18px;');
    content.append(title, message);

    if (type === 'approved') {
        const form = createAgencyDashboardElement('form', null, 'display:grid;grid-template-columns:1fr 1fr;gap:12px;');
        form.id = 'agency-vehicle-driver-form';
        form.noValidate = true;
        const field = (labelText, id, options = {}) => {
            const wrap = createAgencyDashboardElement('label', null, 'display:flex;flex-direction:column;gap:6px;font-size:12px;font-weight:800;color:#344054;');
            wrap.textContent = labelText;
            let input;
            if (options.kind === 'file') {
                input = createAgencyDashboardElement('input');
                input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp';
                input.required = true;
            } else {
                input = createAgencyDashboardElement('input');
                input.type = options.type || 'text'; input.required = true;
                input.maxLength = options.maxLength || 120;
                input.autocomplete = options.autocomplete || 'off';
                input.placeholder = options.placeholder || '';
            }
            input.id = id;
            input.name = id;
            input.style.cssText = 'box-sizing:border-box;width:100%;padding:11px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;font:inherit;';
            input.setAttribute('aria-label', labelText);
            wrap.appendChild(input);
            return wrap;
        };
        const section = (text) => {
            const el = createAgencyDashboardElement('div', text, 'grid-column:1/-1;font-size:13px;font-weight:900;color:#344054;border-bottom:1px solid #e5e7eb;padding:7px 0 5px;margin-top:4px;');
            return el;
        };
        form.append(
            section('🚐 VEHICLE DETAILS'),
            field('Vehicle Model & Name', 'agency-vehicle-model', {placeholder:'e.g. Toyota Innova Crysta'}),
            field('Vehicle Registration Number', 'agency-vehicle-registration', {placeholder:'e.g. UK 07 AB 1234', maxLength:20}),
            section('🧑‍✈️ DRIVER DETAILS'),
            field('Assigned Driver Name', 'agency-driver-name', {autocomplete:'name'}),
            field('Driver Contact Number', 'agency-driver-phone', {type:'tel', placeholder:'10-digit mobile number', maxLength:16, autocomplete:'tel'}),
            field('Vendor / Payment WhatsApp Number', 'agency-vendor-whatsapp', {type:'tel', placeholder:'10-digit Indian mobile number', maxLength:10, autocomplete:'tel'}),
            field('Driver Commercial Driving License (photo)', 'agency-driver-license-photo', {kind:'file'}),
            section('📄 PERMITS & COMMERCIAL DOCUMENTS CHECK'),
            field('Green Card / Trip Card Status (upload photo)', 'agency-trip-card-photo', {kind:'file'})
        );
        const permitWrap = createAgencyDashboardElement('label', null, 'grid-column:1/-1;display:flex;gap:10px;align-items:flex-start;padding:12px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:9px;font-size:12px;font-weight:700;line-height:1.5;color:#166534;');
        const permit = createAgencyDashboardElement('input');
        permit.type = 'checkbox'; permit.required = true; permit.id = 'agency-tourist-permit-confirmed';
        permit.style.cssText = 'width:18px;height:18px;flex:0 0 auto;margin-top:1px;';
        const permitText = createAgencyDashboardElement('span', 'I confirm the vehicle has a valid All India Tourist Permit or applicable State Tourist Permit for this trip.');
        permitWrap.append(permit, permitText);
        form.appendChild(permitWrap);
        const hint = createAgencyDashboardElement('p', 'Uploads: JPG, PNG or WEBP only, maximum 5 MB each. Documents are stored in a private bucket.', 'grid-column:1/-1;font-size:11px;color:#667085;margin:0;');
        form.appendChild(hint);
        content.appendChild(form);
    }

    const actions = createAgencyDashboardElement('div', null, 'display:flex;gap:10px;margin-top:18px;');
    actions.className = 'agency-modal-actions';
    const confirm = createAgencyDashboardElement('button', type === 'approved' ? 'SAVE DETAILS & APPROVE' : 'DENY BOOKING', 'flex:1;background:' + (type === 'approved' ? '#168a4a' : '#c0392b') + ';color:white;border:none;padding:12px;border-radius:7px;cursor:pointer;font-weight:800;');
    confirm.type = 'button'; confirm.className = 'agency-modal-primary'; confirm.dataset.action = 'confirm';
    const cancel = createAgencyDashboardElement('button', 'CANCEL', 'flex:1;background:#eee;color:#2d3436;border:none;padding:12px;border-radius:7px;cursor:pointer;font-weight:700;');
    cancel.type = 'button'; cancel.className = 'agency-modal-secondary';
    confirm.addEventListener('click', function () { if (!confirm.disabled) window.processStatusUpdate(safeBookingId, type, safeCustomerId, safePackageTitle, confirm); });
    cancel.addEventListener('click', window.closeActionModal);
    actions.append(confirm, cancel); content.appendChild(actions);
    modal.style.display = 'flex';
    window.__tourSetuActiveAgencyAction = { bookingId: safeBookingId, type, customerId: safeCustomerId, packageTitle: safePackageTitle };
    window.setTimeout(function () { (document.getElementById('agency-vehicle-model') || confirm).focus(); }, 0);
};

window.closeActionModal = function () {
    const modal = document.getElementById('action-modal');
    const content = document.getElementById('action-modal-content');
    if (modal) modal.style.display = 'none';
    if (content) content.replaceChildren();
    window.__tourSetuActiveAgencyAction = null;
};

window.processStatusUpdate = async function(bookingId, newStatus, customerId, packageTitle, triggerButton) {
    const client = getClient();
    if (!client || !bookingId || !customerId || !['approved', 'denied'].includes(newStatus)) return;
    const button = triggerButton instanceof HTMLButtonElement ? triggerButton : document.querySelector('#action-modal [data-action="confirm"]');
    const active = window.__tourSetuActiveAgencyAction;
    if (!active || active.bookingId !== String(bookingId) || active.type !== newStatus) {
        alert('This booking action has expired. Please open the booking request again.');
        return;
    }
    const updateData = { status: newStatus };
    let assignment = null;
    let uploadedPaths = [];
    try {
        const { data: { user }, error: authError } = await client.auth.getUser();
        if (authError || !user?.id) throw new Error('Your session has expired. Please sign in again.');

        if (newStatus === 'approved') {
            const value = id => String(document.getElementById(id)?.value || '').trim();
            const vehicleModel = value('agency-vehicle-model');
            const registration = value('agency-vehicle-registration').toUpperCase();
            const driverName = value('agency-driver-name');
            const phone = value('agency-driver-phone');
            const phoneDigits = phone.replace(/\D/g, '');
            const vendorWhatsapp = value('agency-vendor-whatsapp').replace(/\D/g, '');
            const licenseFile = document.getElementById('agency-driver-license-photo')?.files?.[0];
            const tripCardFile = document.getElementById('agency-trip-card-photo')?.files?.[0];
            const permitConfirmed = document.getElementById('agency-tourist-permit-confirmed')?.checked === true;
            if (vehicleModel.length < 2 || registration.length < 5 || driverName.length < 2) throw new Error('Please complete the vehicle model, registration number and driver name.');
            if (phoneDigits.length < 10 || phoneDigits.length > 15) throw new Error('Please enter a valid driver contact number.');
            if (!/^[6-9]\d{9}$/.test(vendorWhatsapp)) throw new Error('Please enter a valid 10-digit Indian Vendor / Payment WhatsApp Number.');
            if (!permitConfirmed) throw new Error('Please confirm the applicable All India / State Tourist Permit.');
            for (const [file, label] of [[licenseFile, 'Driver Commercial Driving License photo'], [tripCardFile, 'Green Card / Trip Card photo']]) {
                const issue = await validateUploadedFile(file, label, ALLOWED_IMAGE_TYPES, IMAGE_MAX_FILE_BYTES);
                if (issue) throw new Error(issue);
            }
            if (button) { button.disabled = true; button.textContent = 'VALIDATING & SAVING…'; button.setAttribute('aria-busy', 'true'); }
            const bucket = client.storage.from('agency-booking-vehicle-documents');
            const uploadOne = async (file, kind) => {
                const extension = safeFileExtension(file);
                if (!extension || !['jpg','png','webp'].includes(extension)) throw new Error('Unsupported image format.');
                const path = user.id + '/' + String(bookingId) + '/' + kind + '-' + crypto.randomUUID() + '.' + extension;
                const { data, error } = await bucket.upload(path, file, { cacheControl:'3600', upsert:false, contentType:file.type });
                if (error) throw new Error('Could not upload ' + kind.replace(/-/g, ' ') + '. Please try again.');
                uploadedPaths.push(data.path);
                return data.path;
            };
            const licensePath = await uploadOne(licenseFile, 'driver-commercial-license');
            const tripCardPath = await uploadOne(tripCardFile, 'green-card-trip-card');
            assignment = {
                booking_id: String(bookingId),
                agency_id: user.id,
                vehicle_model_name: vehicleModel,
                vehicle_registration_number: registration,
                assigned_driver_name: driverName,
                driver_contact_number: phone,
                vendor_whatsapp_number: vendorWhatsapp,
                driver_commercial_license_path: licensePath,
                green_card_trip_card_path: tripCardPath,
                tourist_permit_type: 'confirmed',
                tourist_permit_confirmed: true,
                updated_at: new Date().toISOString()
            };
            const { error: saveError } = await client.from('agency_booking_vehicle_assignments').upsert(assignment, { onConflict:'booking_id' });
            if (saveError) throw saveError;
            updateData.agency_contact = phone;
        }

        if (button) { button.disabled = true; button.textContent = 'APPROVING…'; button.setAttribute('aria-busy', 'true'); }
        const result = await client.from('bookings').update(updateData)
            .eq('id', String(bookingId))
            .eq('agency_id', user.id)
            .not('status', 'in', '(approved,confirmed,paid,cancelled)')
            .select('id,status');
        if (result.error) throw result.error;
        if (!Array.isArray(result.data) || result.data.length !== 1 || result.data[0].status !== newStatus) {
            throw new Error('Booking was not updated. It may no longer be awaiting approval.');
        }
        await window.sendTourSetuBookingDecisionNotification(bookingId, 'agency');
        if (newStatus === 'approved') sendPushNotification(customerId, 'Booking Approved! ✅', 'Your trip for ' + String(packageTitle || 'your package') + ' has been approved after vehicle, driver and permit details were submitted.');
        else sendPushNotification(customerId, 'Booking Update', 'Your booking request for ' + String(packageTitle || 'your package') + ' was not accepted.');
        window.closeActionModal();
        showTab('bookings');
    } catch (error) {
        console.error('Agency booking status update failed:', error);
        alert(error?.message || 'Unable to update this booking right now. Please try again.');
        if (button) { button.disabled = false; button.textContent = newStatus === 'approved' ? 'SAVE DETAILS & APPROVE' : 'DENY BOOKING'; button.removeAttribute('aria-busy'); }
    }
};

window.confirmLogout = () => document.getElementById('logout-modal').style.display = 'flex';
window.executeLogout = async () => { 
    await getClient().auth.signOut(); 
    location.reload(); 
};
/* =========================================
   HOTELS PACKAGES IN AGENCY DASHBOARD
   ========================================= */

// Agency ke Dashboard par Hotel Packages Render Karne Ka Logic
/* =========================================================
   HOTEL PARTNER MODULE - PROPERTY & INVENTORY MANAGEMENT
   ========================================================= */

// Agar pehle se declared hai toh re-declare mat karein, direct value update/reassign karein (ya ise hata hi dein):
// Hotel Property Profile uses the exact same city options as Customer Dashboard.
if (typeof FIXED_HOTEL_DESTINATIONS === 'undefined') {
    var FIXED_HOTEL_DESTINATIONS = UTTARAKHAND_PICKUP_CITIES;
}

/**
 * Realtime Subscription Engine for Dynamic Hotel & Room Inventory Control
 */
function initHotelRealtimeSubscriptions() {
    const client = getClient();
    if (!client) return;

    // Listen to live inventory changes on rooms table
    client
        .channel('public:rooms')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, async (payload) => {
            console.log("⚡ Realtime Room Stock Update Triggered:", payload);
            
            // Auto calculate inventory status for parent hotel
            const hotelId = payload.new ? payload.new.hotel_id : payload.old.hotel_id;
            if (hotelId) {
                await evaluateHotelVisibility(hotelId);
            }
            
            // Refresh Active Views dynamically if currently on active dashboards
            if (document.getElementById('hotel-rooms-list')) {
                loadHotelRooms();
            }
            if (document.getElementById('customer-pkg-list')) {
                loadHotelListings();
            }
        })
        .subscribe();
}

/**
 * Visibility Engine: Hides hotel if total available rooms across all categories is 0
 */
async function evaluateHotelVisibility(hotelId) {
    const client = getClient();
    const { data: roomList, error } = await client
        .from('rooms')
        .select('available_rooms')
        .eq('hotel_id', hotelId);

    if (error || !roomList) return;

    // Sum available inventory across room types
    const totalAvailable = roomList.reduce((acc, curr) => acc + (parseInt(curr.available_rooms) || 0), 0);
    const shouldHide = totalAvailable <= 0;

    // Update visibility state in Database
    await client
        .from('hotels')
        .update({ hide_from_search: shouldHide })
        .eq('hotel_id', hotelId);
}
/* =========================================================
   HOTEL PARTNER MODULE - PROPERTY & INVENTORY MANAGEMENT
   ========================================================= */

// Destination list check & definition
// Hotel Property Profile uses the exact same city options as Customer Dashboard.
if (typeof FIXED_HOTEL_DESTINATIONS === 'undefined') {
    var FIXED_HOTEL_DESTINATIONS = UTTARAKHAND_PICKUP_CITIES;
}

// 1. Safe Fetch Function for Hotel Profile
async function fetchHotelProfile(userId) {
    try {
        const client = getClient();
        if (!client) return null;

        const { data: hotel, error } = await client
            .from('hotels')
            .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
            .eq('owner_id', userId)
            .maybeSingle();

        if (error) throw error;
        return hotel;
    } catch (err) {
        console.error("Hotel profile fetch error:", err.message);
        return null;
    }
}

// Helper: Upload Image to Supabase Storage Bucket
async function uploadHotelImage(file, bucketPath) {
    if (!file) return null;
    const validationError = await validateUploadedFile(file, 'Hotel image', ALLOWED_IMAGE_TYPES, IMAGE_MAX_FILE_BYTES);
    if (validationError) throw new Error(validationError);

    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) throw new Error('User session not found.');

    const extension = ALLOWED_IMAGE_TYPES[String(file.type || '').toLowerCase()];
    const safeFolder = ['front_views', 'parking_views', 'room_views'].includes(bucketPath) ? bucketPath : 'room_views';
    const filePath = user.id + '/' + safeFolder + '/' + crypto.randomUUID() + '.' + extension;

    const { error } = await client.storage
        .from('hotel-media')
        .upload(filePath, file, {
            cacheControl: '3600',
            upsert: false,
            contentType: file.type
        });

    if (error) {
        console.error('Image Upload Error:', error.message);
        return null;
    }

    const { data: publicUrlData } = client.storage
        .from('hotel-media')
        .getPublicUrl(filePath);

    return publicUrlData.publicUrl;
}

// Render Property & Inventory Tab Content
async function renderPropertyAndInventoryTab(container, hotel) {
    const destOptions = FIXED_HOTEL_DESTINATIONS.map(loc => 
        `<option value="${window.TourSetuDOM.escapeAttribute(loc)}" ${hotel && hotel.city === loc ? 'selected' : ''}>${window.TourSetuDOM.escapeHTML(loc)}</option>`
    ).join('');

    container.innerHTML = `
        <div style="max-width: 900px; margin: 0 auto; background: #ffffff; padding: 30px; border-radius: 12px; box-shadow: 0 4px 15px rgba(0,0,0,0.05); color: #1e293b;">
            <div style="border-bottom: 2px solid #e2e8f0; padding-bottom: 15px; margin-bottom: 25px;">
                <h2 style="margin: 0; color: #0f172a; font-size: 22px;">🏨 Hotel Profile & Inventory Setup</h2>
                <p style="margin: 5px 0 0 0; color: #64748b; font-size: 14px;">Setup property photos, room counts, and pricing to make it visible for Agencies and Customers.</p>
            </div>

            <form id="hotel-profile-form" data-hotel-profile-form="true" data-hotel-id="${window.TourSetuDOM.escapeAttribute(hotel?.hotel_id || '')}">
                <!-- SECTION 1: BASIC & LOCATION INFO -->
                <h3 style="font-size: 16px; color: #0284c7; margin-bottom: 15px;">1. Basic Info & Nearest Location</h3>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px;">
                    <div>
                        <label style="font-weight: 600; font-size: 13px; display: block; margin-bottom: 5px;">Hotel Name *</label>
                        <input type="text" id="h-name" required placeholder="e.g. Hotel Devbhoomi Inn" value="${window.TourSetuDOM.escapeAttribute(hotel?.hotel_name || '')}" style="width: 100%; padding: 10px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box;">
                    </div>
                    <div>
                        <label style="font-weight: 600; font-size: 13px; display: block; margin-bottom: 5px;">Nearest Permitted Location *</label>
                        <select id="h-city" required style="width: 100%; padding: 10px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box;">
                            <option value="">-- Pick Nearest Location --</option>
                            ${destOptions}
                        </select>
                    </div>
                </div>

                <div style="margin-bottom: 20px;">
                    <label style="font-weight: 600; font-size: 13px; display: block; margin-bottom: 5px;">Complete Street Address *</label>
                    <input type="text" id="h-address" required placeholder="Street, Landmark, City" value="${window.TourSetuDOM.escapeAttribute(hotel?.address || '')}" style="width: 100%; padding: 10px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box;">
                </div>

                <!-- SECTION 2: ROOM & PRICING DETAILS -->
                <h3 style="font-size: 16px; color: #0284c7; margin-bottom: 15px;">2. Room Inventory & Rates</h3>
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-bottom: 20px;">
                    <div>
                        <label style="font-weight: 600; font-size: 13px; display: block; margin-bottom: 5px;">Rate per Night (₹) *</label>
                        <input type="number" id="h-rate" required min="0" step="1" placeholder="Numeric only (e.g. 2500)" value="${hotel?.price_per_night || ''}" style="width: 100%; padding: 10px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box;">
                    </div>
                    <div>
                        <label style="font-weight: 600; font-size: 13px; display: block; margin-bottom: 5px;">Total Rooms Count *</label>
                        <input type="number" id="h-total-rooms" required min="1" step="1" placeholder="e.g. 20" value="${hotel?.total_rooms || ''}" style="width: 100%; padding: 10px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box;">
                    </div>
                    <div>
                        <label style="font-weight: 600; font-size: 13px; display: block; margin-bottom: 5px;">Available Rooms *</label>
                        <input type="number" id="h-avail-rooms" required min="0" step="1" placeholder="e.g. 15" value="${hotel?.available_rooms || ''}" style="width: 100%; padding: 10px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box;">
                    </div>
                </div>

                <!-- SECTION 3: MEDIA / IMAGES UPLOAD -->
                <h3 style="font-size: 16px; color: #0284c7; margin-bottom: 15px;">3. Hotel Photos</h3>
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-bottom: 25px;">
                    <div>
                        <label style="font-weight: 600; font-size: 12px; display: block; margin-bottom: 5px;">Hotel Front Image *</label>
                        <input type="file" id="h-front-img" accept="image/*" style="width: 100%; font-size: 12px;">
                        ${hotel?.front_image ? `<small style="color:#16a34a;">✓ Image Uploaded</small>` : ''}
                    </div>
                    <div>
                        <label style="font-weight: 600; font-size: 12px; display: block; margin-bottom: 5px;">Parking Area Image</label>
                        <input type="file" id="h-parking-img" accept="image/*" style="width: 100%; font-size: 12px;">
                        ${hotel?.parking_image ? `<small style="color:#16a34a;">✓ Image Uploaded</small>` : ''}
                    </div>
                    <div>
                        <label style="font-weight: 600; font-size: 12px; display: block; margin-bottom: 5px;">Room Interior Image *</label>
                        <input type="file" id="h-room-img" accept="image/*" style="width: 100%; font-size: 12px;">
                        ${hotel?.room_image ? `<small style="color:#16a34a;">✓ Image Uploaded</small>` : ''}
                    </div>
                </div>

                <!-- ACTION BUTTONS -->
                <div style="display: flex; gap: 15px; justify-content: flex-end; border-top: 1px solid #e2e8f0; padding-top: 20px;">
                    <button type="button" data-ts-csp-click="showHotelTab('overview')" style="padding: 10px 24px; background: #e2e8f0; color: #334155; border: none; border-radius: 6px; font-weight: 600; cursor: pointer;">Cancel</button>
                    <button type="submit" id="btn-save-hotel" style="padding: 10px 24px; background: #2563eb; color: #ffffff; border: none; border-radius: 6px; font-weight: 600; cursor: pointer;">Upload & Save Profile</button>
                </div>
            </form>
        </div>
    `;

    const profileForm = container.querySelector('[data-hotel-profile-form="true"]');
    if (profileForm) {
        profileForm.addEventListener('submit', event => {
            event.preventDefault();
            handleSaveHotelProfile(profileForm.dataset.hotelId || '');
        });
    }
}

// Form Submit Handler (Database Upload Logic)
async function handleSaveHotelProfile(existingHotelId) {
    const btn = document.getElementById('btn-save-hotel');
    btn.disabled = true;
    btn.innerText = "Uploading assets & saving...";

    try {
        const client = getClient();
        const { data: { user } } = await client.auth.getUser();

        if (!user) throw new Error("User session not found.");

        const hotelName = document.getElementById('h-name').value;
        const city = document.getElementById('h-city').value;
        const address = document.getElementById('h-address').value;
        const pricePerNight = parseFloat(document.getElementById('h-rate').value);
        const totalRooms = parseInt(document.getElementById('h-total-rooms').value);
        const availableRooms = parseInt(document.getElementById('h-avail-rooms').value);

        if (availableRooms > totalRooms) {
            alert("Available rooms cannot be greater than Total rooms!");
            btn.disabled = false;
            btn.innerText = "Upload & Save Profile";
            return;
        }

        const frontFile = document.getElementById('h-front-img').files[0];
        const parkingFile = document.getElementById('h-parking-img').files[0];
        const roomFile = document.getElementById('h-room-img').files[0];

        let frontUrl = null;
        let parkingUrl = null;
        let roomUrl = null;

        if (frontFile) frontUrl = await uploadHotelImage(frontFile, 'front_views');
        if (parkingFile) parkingUrl = await uploadHotelImage(parkingFile, 'parking_views');
        if (roomFile) roomUrl = await uploadHotelImage(roomFile, 'room_views');

        // Match the live hotels schema exactly. Room images are stored as the
        // hotel room image URL and are then reused by Agency + Customer views.
        const payload = {
            owner_id: user.id,
            hotel_name: hotelName,
            city: city,
            address: address,
            room_price_per_night: pricePerNight,
            total_rooms: totalRooms,
            available_rooms: availableRooms,
            hide_from_search: false
        };

        if (frontUrl) payload.front_pictures_urls = [frontUrl];
        if (parkingUrl) payload.parking_photos = [parkingUrl];
        if (roomUrl) payload.room_image = roomUrl;

        let dbError = null;

        if (existingHotelId) {
            const { error } = await client
                .from('hotels')
                .update(payload)
                .eq('hotel_id', existingHotelId);
            dbError = error;
        } else {
            const { error } = await client
                .from('hotels')
                .insert([payload]);
            dbError = error;
        }

        if (dbError) throw dbError;

        alert("🎉 Hotel Profile & Inventory updated successfully! It is now live for Agencies & Customers.");
        showHotelTab('overview');

    } catch (err) {
        console.error("Save Error:", err.message);
        alert("Failed to save profile: " + err.message);
    } finally {
        btn.disabled = false;
        btn.innerText = "Upload & Save Profile";
    }
}

// UI Layout Render Function
async function renderHotelDashboard(user, hotelData = null) {
    const app = document.getElementById('app');
    if (!app) return;
    
    app.style.maxWidth = "100%";

    app.innerHTML = `
        <div style="display:flex; min-height:100vh; background:#f8f9fa; margin:-20px; font-family:'Inter', sans-serif;">
            <!-- SIDEBAR -->
            <div style="width:260px; background:#1e272e; color:white; padding:25px; flex-shrink:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:40px;">
                    <h2 style="color:#ff9f43; margin:0;">TourSetu <small style="font-size:12px; color:#aaa; display:block;">Hotel Partner</small></h2>
                </div>
                <nav>
                    <div data-ts-csp-click="showHotelTab('overview')" class="nav-item" style="padding:12px; cursor:pointer; border-radius:8px; margin-bottom:5px;">📊 Dashboard</div>
                    <div data-ts-csp-click="showHotelTab('property')" class="nav-item" style="padding:12px; cursor:pointer; border-radius:8px; margin-bottom:5px;">🏨 Property & Rooms</div>
                    <div data-ts-csp-click="showHotelTab('requests')" class="nav-item" style="padding:12px; cursor:pointer; border-radius:8px; margin-bottom:5px;">📥 Booking Inbox</div>
                    <div data-ts-csp-click="confirmAndExecuteLogout()" style="padding:15px; cursor:pointer; color:#ff7675; margin-top:50px; font-weight:bold; border-top:1px solid #444;">🚪 Logout</div>
                </nav>
            </div>
            
            <!-- MAIN DISPLAY AREA -->
            <div id="hotel-main-content" style="flex:1; padding:40px; overflow-y:auto; background:#f8f9fa;"></div>
        </div>

        <!-- Action Modal -->
        <div id="hotel-action-modal" class="modal-overlay" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:9999; justify-content:center; align-items:center; padding:20px;">
            <div class="card" style="background:white; max-width:450px; width:100%; padding:30px; border-radius:15px; text-align:left;">
                <div id="hotel-action-modal-body"></div>
            </div>
        </div>
    `;

    if (typeof initHotelRealtimeSubscriptions === "function") {
        initHotelRealtimeSubscriptions();
    }
    
    showHotelTab('overview');
}

// 4. Tab Switching Global Function
window.showHotelTab = async function(tabName) {
    const container = document.getElementById('hotel-main-content');
    if (!container) return;

    const client = getClient();
    if (!client) return;

    const { data: { user } } = await client.auth.getUser();
    if (!user) return;

    const hotel = await fetchHotelProfile(user.id);

    // TAB 1: OVERVIEW
    if (tabName === 'overview') {
        if (!hotel) {
            container.innerHTML = `
                <div class="card" style="background:white; padding:40px; border-radius:15px; text-align:center;">
                    <h2>Welcome Partner! 🏨</h2>
                    <p style="color:#666;">Please setup your property details to begin taking room requests.</p>
                    <button data-ts-csp-click="showHotelTab('property')" style="background:#ff9f43; color:white; border:none; padding:12px 25px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:10px;">Setup Property Now</button>
                </div>`;
            return;
        }

        const { data: requests } = await client.from('hotel_requests').select('*').eq('hotel_id', hotel.hotel_id);
        const pendingCount = requests ? requests.filter(r => r.status === 'pending').length : 0;
        const approvedCount = requests ? requests.filter(r => r.status === 'approved').length : 0;

        container.innerHTML = `
            <h1>Hotel Overview</h1>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:20px; margin-top:20px;">
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #ff9f43;">
                    <small style="color:#888;">PROPERTY STATUS</small>
                    <h3 style="margin:5px 0;">${hotel.hide_from_search ? '🔴 Hidden (No Inventory)' : '🟢 Active & Listed'}</h3>
                </div>
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #3498db;">
                    <small style="color:#888;">PENDING REQUESTS</small>
                    <h2 style="margin:5px 0;">${Number(pendingCount)||0}</h2>
                </div>
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #2ecc71;">
                    <small style="color:#888;">CONFIRMED BOOKINGS</small>
                    <h2 style="margin:5px 0;">${Number(approvedCount)||0}</h2>
                </div>
            </div>`;
    } 
    // TAB 2: PROPERTY / ROOM INVENTORY
    else if (tabName === 'property' || tabName === 'room-inventory' || tabName === 'inventory') {
        const destSelectOptions = (typeof FIXED_HOTEL_DESTINATIONS !== 'undefined' ? FIXED_HOTEL_DESTINATIONS : []).map(loc => 
            `<option value="${window.TourSetuDOM.escapeAttribute(loc)}" ${hotel && hotel.city === loc ? 'selected' : ''}>${window.TourSetuDOM.escapeHTML(loc)}</option>`
        ).join('');

        container.innerHTML = `
            <h1>Property & Inventory Management</h1>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:30px; margin-top:20px;">
                <div class="card" style="background:white; padding:25px; border-radius:15px;">
                    <h3>🏨 Property Profile</h3>
                    <input type="text" id="h-name" placeholder="Hotel Name" value="${window.TourSetuDOM.escapeAttribute(hotel?.hotel_name || '')}" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                    
                    <label style="font-size:12px; color:#666; font-weight:bold; display:block; margin-top:10px;">DESTINATION</label>
                    <select id="h-city" style="width:100%; padding:10px; margin:5px 0; border:1px solid #ddd; border-radius:8px;">
                        <option value="">Select Permitted Destination</option>
                        ${destSelectOptions}
                    </select>

                    <input type="text" id="h-address" placeholder="Complete Street Address" value="${window.TourSetuDOM.escapeAttribute(hotel?.address || '')}" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                    <input type="file" id="h-front-pic" accept="image/*" style="margin:8px 0;">

                    <button data-ts-csp-click="handleSaveHotelProfile('${String(hotel?.hotel_id || '').replace(/[^0-9a-f-]/gi, '')}')" style="width:100%; background:#ff9f43; color:white; border:none; padding:12px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:15px;">Save Property Profile</button>
                </div>

                <div class="card" style="background:white; padding:25px; border-radius:15px;">
                    <h3>🛏️ Add Room Category</h3>
                    ${!hotel ? '<p style="color:#e74c3c;">Save hotel property details first before adding rooms.</p>' : `
                        <input type="text" id="r-type" placeholder="Room Category (e.g. Deluxe AC)" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-price" placeholder="Price per Night (₹)" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-total" placeholder="Total Rooms Inventory" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-available" placeholder="Current Available Rooms" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="file" id="r-photos" multiple accept="image/*" style="margin:8px 0;">

                        <button id="btn-save-room" data-ts-csp-click="saveRoomCategory('${String(hotel.hotel_id || '').replace(/[^0-9a-f-]/gi, '')}')" style="width:100%; background:#2ecc71; color:white; border:none; padding:12px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:15px;">+ Add Room Type</button>
                    `}
                </div>
            </div>

            <div style="margin-top:30px;">
                <h3>Live Inventory Stock</h3>
                <div id="hotel-rooms-list">Loading inventory...</div>
            </div>`;

        if (hotel && typeof loadHotelRooms === "function") loadHotelRooms(hotel.hotel_id);
    } 
    // TAB 3: REQUESTS (Correctly connected with main IF block)
    else if (tabName === 'requests') {
        container.innerHTML = `
            <h1>Booking & Quote Requests</h1>
            <div style="margin-top:20px;" id="hotel-inbox-container">Loading requests...</div>`;
        if (hotel && typeof loadHotelRequests === "function") {
            loadHotelRequests(hotel.hotel_id);
        }
    }
};

// --- SUPPORTING FUNCTIONS FOR AUTO-LOAD & EDIT FEATURE ---

let currentEditingRoomId = null;

// Live Inventory Stock Auto-Loader
async function loadHotelRooms(hotelId) {
    const listDiv = document.getElementById('hotel-rooms-list');
    if (!listDiv) return;

    const client = getClient();
    if (!client) return;

    const { data: rooms, error } = await client
        .from('room_categories')
        .select('id,hotel_id,room_type,category_name,price_per_night,price,total_rooms,available_rooms')
        .eq('hotel_id', hotelId);

    listDiv.replaceChildren();

    if (error) {
        const errorEl = document.createElement('p');
        errorEl.className = 'hotel-inline-error';
        errorEl.textContent = 'Unable to load room inventory right now.';
        listDiv.appendChild(errorEl);
        return;
    }

    if (!rooms || rooms.length === 0) {
        const emptyEl = document.createElement('p');
        emptyEl.className = 'hotel-empty-state';
        emptyEl.textContent = 'No room categories added yet.';
        listDiv.appendChild(emptyEl);
        return;
    }

    const fragment = document.createDocumentFragment();

    rooms.forEach((room) => {
        const card = document.createElement('article');
        card.className = 'hotel-room-card';

        const info = document.createElement('div');
        info.className = 'hotel-room-card-info';

        const title = document.createElement('h4');
        title.textContent = String(room.category_name || room.room_type || 'Room Category').slice(0, 100);
        info.appendChild(title);

        const price = Number(room.price_per_night ?? room.price ?? 0);
        const priceEl = document.createElement('p');
        priceEl.textContent = `Price: ₹${Number.isFinite(price) ? price.toLocaleString('en-IN') : '0'} / night`;
        info.appendChild(priceEl);

        const controls = document.createElement('div');
        controls.className = 'hotel-room-card-controls';

        const stock = document.createElement('div');
        stock.className = 'hotel-room-stock';
        const stockLabel = document.createElement('small');
        stockLabel.textContent = 'AVAILABLE / TOTAL';
        const stockValue = document.createElement('strong');
        stockValue.textContent = `${Number(room.available_rooms ?? 0)} / ${Number(room.total_rooms ?? 0)}`;
        stock.append(stockLabel, stockValue);

        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'hotel-room-edit-btn';
        edit.textContent = '✏️ Edit';
        edit.setAttribute('aria-label', `Edit ${String(room.category_name || room.room_type || 'room category').slice(0, 100)}`);
        edit.dataset.roomId = String(room.id || '');
        edit.dataset.roomType = String(room.category_name || room.room_type || '').slice(0, 100);
        edit.dataset.price = String(price);
        edit.dataset.total = String(Number(room.total_rooms ?? 0));
        edit.dataset.available = String(Number(room.available_rooms ?? 0));

        controls.append(stock, edit);
        card.append(info, controls);
        fragment.appendChild(card);
    });

    listDiv.appendChild(fragment);

    listDiv.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const edit = target.closest('.hotel-room-edit-btn');
        if (!edit) return;
        editRoomCategory(
            edit.dataset.roomId || '',
            edit.dataset.roomType || '',
            edit.dataset.price || '0',
            edit.dataset.total || '0',
            edit.dataset.available || '0'
        );
    });
}

// Edit Button Click Action
function editRoomCategory(id, category, price, total, available) {
    currentEditingRoomId = id;

    if (document.getElementById('r-type')) document.getElementById('r-type').value = category;
    if (document.getElementById('r-price')) document.getElementById('r-price').value = price;
    if (document.getElementById('r-total')) document.getElementById('r-total').value = total;
    if (document.getElementById('r-available')) document.getElementById('r-available').value = available;

    const btn = document.getElementById('btn-save-room');
    if (btn) {
        btn.innerText = "🔄 Update Room Type";
        btn.style.backgroundColor = "#ff9800";
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Save or Update Room Category Logic
async function saveRoomCategory(hotelId) {
    const category = document.getElementById('r-type')?.value;
    const price = document.getElementById('r-price')?.value;
    const total = document.getElementById('r-total')?.value || 0;
    const available = document.getElementById('r-available')?.value || 0;

    if (!category || !price) {
        alert("Please enter room category and price!");
        return;
    }

    const client = getClient();
    if (!client) {
        alert("Database client unavailable!");
        return;
    }

    const payload = {
        hotel_id: hotelId,
        room_type: category,
        price_per_night: price,
        total_rooms: total,
        available_rooms: available
    };

    let error;

    if (currentEditingRoomId) {
        const res = await client
            .from('room_categories')
            .update(payload)
            .eq('id', currentEditingRoomId);
        error = res.error;
    } else {
        const res = await client
            .from('room_categories')
            .insert([payload]);
        error = res.error;
    }

    if (error) {
        alert("Error saving room: " + error.message);
    } else {
        alert(currentEditingRoomId ? "Room updated successfully!" : "Room added successfully!");
        
        currentEditingRoomId = null;
        if (document.getElementById('r-type')) document.getElementById('r-type').value = '';
        if (document.getElementById('r-price')) document.getElementById('r-price').value = '';
        if (document.getElementById('r-total')) document.getElementById('r-total').value = '';
        if (document.getElementById('r-available')) document.getElementById('r-available').value = '';

        const btn = document.getElementById('btn-save-room');
        if (btn) {
            btn.innerText = "+ Add Room Type";
            btn.style.backgroundColor = "#2ecc71";
        }

        loadHotelRooms(hotelId);
    }
}
  // 1. Safe Fetch Function for Hotel Profile
async function fetchHotelProfile(userId) {
    try {
        const client = getClient();
        if (!client) return null;

        const { data: hotel, error } = await client
            .from('hotels')
            .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
            
            .eq('owner_id', userId)
            .maybeSingle();

        if (error) throw error;
        return hotel;
    } catch (err) {
        console.error("Hotel profile fetch error:", err.message);
        return null;
    }
}

// 2. Global Tab Switcher Function
window.showHotelTab = async function(tabName) {
    const container = document.getElementById('hotel-main-content');
    if (!container) return;

    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) return;

    const hotel = await fetchHotelProfile(user.id);

    // TAB: OVERVIEW
    if (tabName === 'overview') {
        if (!hotel) {
            container.innerHTML = `
                <div class="card" style="background:white; padding:40px; border-radius:15px; text-align:center;">
                    <h2>Welcome Partner! 🏨</h2>
                    <p style="color:#666;">Please setup your property details to begin taking room requests.</p>
                    <button data-ts-csp-click="showHotelTab('property')" style="background:#ff9f43; color:white; border:none; padding:12px 25px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:10px;">Setup Property Now</button>
                </div>`;
            return;
        }

        const { data: requests } = await client.from('hotel_requests').select('*').eq('hotel_id', hotel.hotel_id);
        const pendingCount = requests ? requests.filter(r => r.status === 'pending').length : 0;
        const approvedCount = requests ? requests.filter(r => r.status === 'approved').length : 0;

        container.innerHTML = `
            <h1>Hotel Overview</h1>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:20px; margin-top:20px;">
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #ff9f43;">
                    <small style="color:#888;">PROPERTY STATUS</small>
                    <h3 style="margin:5px 0;">${hotel.hide_from_search ? '🔴 Hidden (No Inventory)' : '🟢 Active & Listed'}</h3>
                </div>
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #3498db;">
                    <small style="color:#888;">PENDING REQUESTS</small>
                    <h2 style="margin:5px 0;">${Number(pendingCount)||0}</h2>
                </div>
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #2ecc71;">
                    <small style="color:#888;">CONFIRMED BOOKINGS</small>
                    <h2 style="margin:5px 0;">${Number(approvedCount)||0}</h2>
                </div>
            </div>`;
    } 
    // TAB: PROPERTY / ROOM INVENTORY (Teeno Names Support Karega)
    else if (tabName === 'property' || tabName === 'room-inventory' || tabName === 'inventory') {
        const destSelectOptions = (typeof FIXED_HOTEL_DESTINATIONS !== 'undefined' ? FIXED_HOTEL_DESTINATIONS : []).map(loc => 
            `<option value="${window.TourSetuDOM.escapeAttribute(loc)}" ${hotel && hotel.city === loc ? 'selected' : ''}>${window.TourSetuDOM.escapeHTML(loc)}</option>`
        ).join('');

        container.innerHTML = `
            <h1>Property & Inventory Management</h1>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:30px; margin-top:20px;">
                <div class="card" style="background:white; padding:25px; border-radius:15px;">
                    <h3>🏨 Property Profile</h3>
                    <input type="text" id="h-name" placeholder="Hotel Name" value="${window.TourSetuDOM.escapeAttribute(hotel?.hotel_name || '')}" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                    
                    <label style="font-size:12px; color:#666; font-weight:bold; display:block; margin-top:10px;">DESTINATION</label>
                    <select id="h-city" style="width:100%; padding:10px; margin:5px 0; border:1px solid #ddd; border-radius:8px;">
                        <option value="">Select Permitted Destination</option>
                        ${destSelectOptions}
                    </select>

                    <input type="text" id="h-address" placeholder="Complete Street Address" value="${window.TourSetuDOM.escapeAttribute(hotel?.address || '')}" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                    <input type="file" id="h-front-pic" accept="image/*" style="margin:8px 0;">

                    <button data-ts-csp-click="saveHotelProfile('${String(hotel?.hotel_id || '').replace(/[^0-9a-f-]/gi, '')}')" style="width:100%; background:#ff9f43; color:white; border:none; padding:12px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:15px;">Save Property Profile</button>
                </div>

                <div class="card" style="background:white; padding:25px; border-radius:15px;">
                    <h3>🛏️ Add Room Category</h3>
                    ${!hotel ? '<p style="color:#e74c3c;">Save hotel property details first before adding rooms.</p>' : `
                        <input type="text" id="r-type" placeholder="Room Category (e.g. Deluxe AC)" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-price" placeholder="Price per Night (₹)" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-total" placeholder="Total Rooms Inventory" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-available" placeholder="Current Available Rooms" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="file" id="r-photos" multiple accept="image/*" style="margin:8px 0;">

                        <button data-ts-csp-click="saveRoomCategory('${String(hotel.hotel_id || '').replace(/[^0-9a-f-]/gi, '')}')" style="width:100%; background:#2ecc71; color:white; border:none; padding:12px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:15px;">+ Add Room Type</button>
                    `}
                </div>
            </div>

            <div style="margin-top:30px;">
                <h3>Live Inventory Stock</h3>
                <div id="hotel-rooms-list">Loading inventory...</div>
            </div>`;

        if (hotel && typeof loadHotelRooms === "function") loadHotelRooms(hotel.hotel_id);
    } 
    // TAB: REQUESTS
    else if (tabName === 'requests') {
        container.innerHTML = `
            <h1>Booking & Quote Requests</h1>
            <div style="margin-top:20px;" id="hotel-inbox-container">Loading requests...</div>`;
        if (hotel && typeof loadHotelRequests === "function") loadHotelRequests(hotel.hotel_id);
    }
};
/* =========================================
   12. HOTEL DATA MUTATION HELPERS
   ========================================= */

window.saveHotelProfile = async function(existingHotelId) {
    const client = getClient();
    const { data: { user } } = await client.auth.getUser();

    const name = document.getElementById('h-name').value.trim();
    const city = document.getElementById('h-city').value;
    const address = document.getElementById('h-address').value.trim();
    const fileInput = document.getElementById('h-front-pic');

    if (!name || !city || !address) {
        alert("Please fill out all required fields!");
        return;
    }

    let imageUrl = null;
    if (fileInput.files.length > 0) {
        const file = fileInput.files[0];
        const validationError = await validateUploadedFile(file, 'Hotel front image', ALLOWED_IMAGE_TYPES, IMAGE_MAX_FILE_BYTES);
        if (validationError) { alert(validationError); return; }
        const extension = ALLOWED_IMAGE_TYPES[String(file.type || '').toLowerCase()];
        const filePath = user.id + '/hotels/' + crypto.randomUUID() + '.' + extension;
        const { error: uploadErr } = await client.storage.from('hotel-media').upload(filePath, file, {
            cacheControl: '3600',
            upsert: false,
            contentType: file.type
        });
        if (uploadErr) { alert("Image Upload Failed: " + uploadErr.message); return; }
        const { data: urlData } = client.storage.from('hotel-media').getPublicUrl(filePath);
        imageUrl = urlData.publicUrl;
    }

    const payload = {
        owner_id: user.id,
        hotel_name: name,
        city: city,
        address: address,
        status: 'pending',
        hide_from_search: true
    };
    if (imageUrl) payload.front_pictures_urls = [imageUrl];

    let err = null;
    if (existingHotelId) {
        const { error } = await client.from('hotels').update(payload).eq('hotel_id', existingHotelId);
        err = error;
    } else {
        const { error } = await client.from('hotels').insert([payload]);
        err = error;
    }

    if (!err) {
        alert("Hotel Details Saved!");
        showHotelTab('property');
    } else {
        alert("Save Error: " + err.message);
    }
};

window.saveRoomCategory = async function(hotelId) {
    const client = getClient();
    const type = document.getElementById('r-type').value.trim();
    const price = parseFloat(document.getElementById('r-price').value);
    const total = parseInt(document.getElementById('r-total').value);
    const available = parseInt(document.getElementById('r-available').value);
    const fileInput = document.getElementById('r-photos');

    if (!type || isNaN(price) || isNaN(total) || isNaN(available)) {
        alert("Please fill all valid numerical room details.");
        return;
    }

    let uploadedUrls = [];
    if (fileInput.files.length > 0) {
        for (let file of fileInput.files) {
            const validationError = await validateUploadedFile(file, 'Room image', ALLOWED_IMAGE_TYPES, IMAGE_MAX_FILE_BYTES);
            if (validationError) { alert(validationError); continue; }
            const extension = ALLOWED_IMAGE_TYPES[String(file.type || '').toLowerCase()];
            const filePath = user.id + '/rooms/' + crypto.randomUUID() + '.' + extension;
            const { error: uploadErr } = await client.storage.from('hotel-media').upload(filePath, file, {
                cacheControl: '3600',
                upsert: false,
                contentType: file.type
            });
            if (!uploadErr) {
                const { data: urlData } = client.storage.from('hotel-media').getPublicUrl(filePath);
                uploadedUrls.push(urlData.publicUrl);
            }
        }
    }

    const { error } = await client.from('rooms').insert([{
        hotel_id: hotelId,
        room_type: type,
        specific_price: price,
        total_rooms: total,
        available_rooms: available,
        room_photos_urls: uploadedUrls
    }]);

    if (!error) {
        alert("Room Category Added!");
        await evaluateHotelVisibility(hotelId);
        loadHotelRooms(hotelId);
    } else {
        alert("Error creating room: " + error.message);
    }
};

async function loadHotelRooms(hotelId) {
    const container = document.getElementById('hotel-rooms-list');
    if (!container) return;

    const client = getClient();
    const { data: rooms } = await client.from('rooms').select('*').eq('hotel_id', hotelId);

    if (!rooms || rooms.length === 0) {
        container.innerHTML = `<p style="color:#777;">No room categories configured yet.</p>`;
        return;
    }

    container.innerHTML = rooms.map(r => `
        <div class="card" style="background:white; padding:15px; border-radius:10px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
            <div>
                <h4 style="margin:0;">${window.TourSetuDOM.escapeHTML(r.room_type)}</h4>
                <small style="color:#666;">Price: ₹${Number(r.specific_price)||0} / night</small>
            </div>
            <div style="display:flex; align-items:center; gap:15px;">
                <div>
                    <small style="display:block; font-size:10px; color:#888;">AVAILABLE / TOTAL</small>
                    <input type="number" value="${Number(r.available_rooms)||0}" min="0" max="${Number(r.total_rooms)||0}" data-room-stock data-room-id="${window.TourSetuDOM.escapeAttribute(r.room_id)}" data-hotel-id="${window.TourSetuDOM.escapeAttribute(r.hotel_id)}" style="width:60px; padding:5px; border:1px solid #ccc; border-radius:5px; font-weight:bold;"> / ${r.total_rooms}
                </div>
            </div>
        </div>
    `).join('');
    container.querySelectorAll('[data-room-stock]').forEach(input => input.addEventListener('change', () => updateRoomStock(input.dataset.roomId, input.dataset.hotelId, input.value)));
}

window.updateRoomStock = async function(roomId, hotelId, newAvailable) {
    const client = getClient();
    const { error } = await client
        .from('rooms')
        .update({ available_rooms: parseInt(newAvailable) })
        .eq('room_id', roomId);

    if (!error) {
        await evaluateHotelVisibility(hotelId);
    } else {
        alert("Failed to update stock: " + error.message);
    }
};

async function loadHotelRequests(hotelId) {
    const container = document.getElementById('hotel-inbox-container');
    const client = getClient();
    const { data: requests } = await client
        .from('hotel_requests')
        .select('*, rooms(*)')
        .eq('hotel_id', hotelId)
        .order('created_at', { ascending: false });

    if (!requests || requests.length === 0) {
        container.innerHTML = `<p style="color:#777;">No incoming requests.</p>`;
        return;
    }

    container.innerHTML = requests.map(req => {
        let statusBadge = `#ff9f43`;
        if (req.status === 'approved') statusBadge = `#2ecc71`;
        if (req.status === 'denied') statusBadge = `#e74c3c`;

        return `
        <div class="card" style="background:white; padding:20px; border-radius:12px; margin-bottom:15px; border-left:5px solid ${statusBadge};">
            <div style="display:flex; justify-content:space-between; align-items:start;">
                <div>
                    <h3 style="margin:0;">${window.TourSetuDOM.escapeHTML(req.rooms?.room_type || 'Room Request')}</h3>
                    <small style="color:#888;">Requester: <b>${window.TourSetuDOM.escapeHTML(String(req.requester_type || 'requester').toUpperCase())}</b> (${window.TourSetuDOM.escapeHTML(req.agency_contact || 'Direct Customer')})</small>
                    <p style="margin:5px 0; font-size:13px;">Dates: ${window.TourSetuDOM.escapeHTML(req.requested_dates || 'Not Specified')}</p>
                </div>
                <div style="text-align:right;">
                    <span style="background:${statusBadge}; color:white; font-size:10px; padding:3px 8px; border-radius:4px; font-weight:bold;">${window.TourSetuDOM.escapeHTML(String(req.status || '').toUpperCase())}</span>
                </div>
            </div>

            ${req.status === 'pending' ? `
                <div style="margin-top:15px; display:flex; gap:10px;">
                    <button data-ts-csp-click="promptHotelAction('${req.request_id}', 'approve')" style="background:#2ecc71; color:white; border:none; padding:8px 15px; border-radius:5px; cursor:pointer; font-weight:bold;">Accept</button>
                    <button data-ts-csp-click="promptHotelAction('${req.request_id}', 'deny')" style="background:#e74c3c; color:white; border:none; padding:8px 15px; border-radius:5px; cursor:pointer; font-weight:bold;">Deny</button>
                </div>
            ` : ''}
        </div>`;
    }).join('');
}

window.promptHotelAction = function(requestId, action) {
    const modal = document.getElementById('hotel-action-modal');
    const body = document.getElementById('hotel-action-modal-body');

    if (action === 'approve') {
        body.innerHTML = `
            <h3 style="margin-top:0;">Accept Booking & Set Payment Info</h3>
            <p style="font-size:12px; color:#666;">Enter payment collection instructions (GPay / UPI / Bank Details) for the buyer:</p>
            <textarea id="h-pay-details" placeholder="e.g. GPay UPI ID: 9876543210@upi or Bank transfer details..." style="width:100%; height:80px; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:8px; box-sizing:border-box;"></textarea>
            <button type="button" data-request-action="approved" data-request-id="${window.TourSetuDOM.escapeAttribute(requestId)}" style="width:100%; background:#2ecc71; color:white; border:none; padding:12px; border-radius:8px; font-weight:bold; cursor:pointer;">Confirm Acceptance</button>
        `;
    } else {
        body.innerHTML = `
            <h3 style="margin-top:0; color:#e74c3c;">Deny Booking Request</h3>
            <p style="font-size:12px; color:#666;">State cancellation reason for client:</p>
            <textarea id="h-deny-reason" placeholder="Reason for declining inquiry..." style="width:100%; height:80px; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:8px; box-sizing:border-box;"></textarea>
            <button type="button" data-request-action="denied" data-request-id="${window.TourSetuDOM.escapeAttribute(requestId)}" style="width:100%; background:#e74c3c; color:white; border:none; padding:12px; border-radius:8px; font-weight:bold; cursor:pointer;">Confirm Decline</button>
        `;
    }
    body.querySelectorAll('[data-request-action]').forEach(button => button.addEventListener('click', () => executeHotelRequestAction(button.dataset.requestId, button.dataset.requestAction)));
    modal.style.display = 'flex';
};

window.executeHotelRequestAction = async function(requestId, newStatus) {
    const client = getClient();
    const payInfo = document.getElementById('h-pay-details')?.value || null;

    const { error } = await client
        .from('hotel_requests')
        .update({ status: newStatus, agency_contact: payInfo })
        .eq('request_id', requestId);

    if (!error) {
        document.getElementById('hotel-action-modal').style.display = 'none';
        showHotelTab('requests');
    } else {
        alert("Action Error: " + error.message);
    }
};

/* =========================================
   13. CUSTOMER & AGENCY DISCOVERY MODULE
   ========================================= */

window.loadHotelListings = async function() {
    const client = getClient();
    // Only query non-hidden hotel properties (Hide visibility rule enforcement)
    const { data: hotels } = await client
        .from('hotels')
        .select('*, rooms(*)')
        .eq('hide_from_search', false);

    return hotels || [];
};
/* ==========================================================================
   TOURSETU - HOTEL PARTNER ECOSYSTEM MODULE
   Engineered for: Realtime Inventory, Multi-Role Workflows, Dynamic Visibility
   ========================================================================== */

// 1. STRICT LOCATION MATRIX CONSTRAINT (11 Permitted Locations)
const PERMITTED_HOTEL_LOCATIONS = [
    "Haridwar", "Barkot", "Uttarkashi", "Yamunotri", "Gangotri", 
    "Kedarnath", "Badrinath", "Rishikesh", "Dehradun", "Devprayag", "Srinagar (Garhwal)"
];

let hotelRealtimeChannel = null;

/* ==========================================================================
   AUTH REGISTRATION EXTENSION
   ========================================================================== */
/**
 * Extends auth signup to register Hotel Partners with metadata
 */
async function registerHotelUser(email, password, phone, businessName) {
    const client = getClient();
    try {
        const { data, error } = await client.auth.signUp({
            email,
            password,
            options: {
                data: {
                    role: 'hotel',
                    phone: phone,
                    business_name: businessName
                },
                emailRedirectTo: TOURSETU_AUTH_REDIRECT_URL
            }
        });

        if (error) throw error;

        // Upsert into profiles table
        if (data.user) {
            await client.from('profiles').upsert({
                id: data.user.id,
                email: email,
                role: 'hotel',
                phone: phone,
                business_details: { company_name: businessName }
            });
        }

        alert('Hotel Partner Registration successful! Please log in.');
    } catch (err) {
        console.error('Registration Error:', err.message);
        alert('Registration failed: ' + err.message);
    }
}

/* ==========================================================================
   HOTEL PARTNER DASHBOARD RENDERER
   ========================================================================== */
/**
 * Main dashboard view generator for role === 'hotel'
 */
async function renderHotelDashboard(user) {
    window.currentHotelDashboardUser = user;
    const app = document.getElementById('app');
    if (!app) return;
    app.style.maxWidth = "100%";

    app.innerHTML = `
        <div style="display:flex; min-height:100vh; background:#f4f7f6; margin:-20px; font-family:'Inter', sans-serif;">
            <!-- Hotel Sidebar Navigation -->
            <div style="width:260px; background:#1e272e; color:white; padding:25px; flex-shrink:0;">
               <h2 style="color:#ff9f43; margin-bottom:5px;">TourSetu</h2>
               <small style="font-size:12px; color:#aaa; display:block; margin-bottom:30px;">Hotel Partner Panel</small>
               
               <nav style="display:flex; flex-direction:column; gap:8px;">
                    <button data-ts-csp-click="switchHotelTab('overview')" class="hotel-nav-btn" style="text-align:left; padding:13px 14px; background:#2c3e50; border:1px solid rgba(255,255,255,.06); color:white; font-weight:800; cursor:pointer; border-radius:10px;">📊 Overview</button>
                    <button data-ts-csp-click="switchHotelTab('property')" class="hotel-nav-btn" style="text-align:left; padding:13px 14px; background:transparent; border:1px solid transparent; color:#dfe6e9; font-weight:700; cursor:pointer; border-radius:10px;">🏨 Property & Rooms</button>
                    <button data-ts-csp-click="switchHotelTab('inbox')" class="hotel-nav-btn" style="text-align:left; padding:13px 14px; background:transparent; border:1px solid transparent; color:#dfe6e9; font-weight:700; cursor:pointer; border-radius:10px;">📥 Booking Inbox</button>
                    <button data-ts-csp-click="switchHotelTab('arrivals-payouts')" class="hotel-nav-btn" style="text-align:left; padding:13px 14px; background:transparent; border:1px solid transparent; color:#dfe6e9; font-weight:700; cursor:pointer; border-radius:10px;">📋 Arrivals & Payouts</button>
                    <button data-ts-csp-click="confirmAndExecuteLogout()" style="text-align:left; padding:13px 14px; background:rgba(231,76,60,.08); border:1px solid rgba(231,76,60,.18); color:#ff7675; font-weight:800; cursor:pointer; margin-top:32px; border-radius:10px;">🚪 Logout</button>
               </nav>
            </div>

            <!-- Main Content Display -->
            <div id="hotel-main-content" style="flex:1; padding:40px; overflow-y:auto;">
                <div style="text-align:center; padding:50px;">
                    <div class="skeleton-loader" style="height:40px; width:300px; margin:0 auto 20px; background:#e0e0e0; border-radius:8px;"></div>
                    <p style="color:#666;">Loading property matrix...</p>
                </div>
            </div>
        </div>

        <!-- Global Action Modal -->
        <div id="hotel-action-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.7); z-index:99999; justify-content:center; align-items:center;">
            <div id="hotel-modal-box" style="background:white; padding:30px; border-radius:15px; width:90%; max-width:480px; box-shadow:0 10px 25px rgba(0,0,0,0.2);"></div>
        </div>
    `;

    // Initialize Real-time Database Listeners
    initHotelRealtimeSubscriptions(user.id);
    // Render initial overview tab
    await switchHotelTab('overview');
    const hotelVerification = await getHotelVerification(user.id).catch(()=>null);
    window.currentHotelVerificationStatus = hotelVerification?.status || 'pending';
    const hotelMain = document.getElementById('hotel-main-content');
    if (hotelMain) {
        const banner = document.createElement('div');
        banner.id = 'hotel-verification-banner';
        banner.style.cssText = 'margin-bottom:20px;padding:14px 16px;border-radius:10px;font-size:13px;font-weight:700;';
        if (window.currentHotelVerificationStatus === 'approved') {
            banner.style.background = '#eafaf1';
            banner.style.border = '1px solid #b7e4c7';
            banner.style.color = '#1e8449';
            banner.innerHTML = '✅ Hotel verification approved. Your property can be shown to customers when inventory is available.';
        } else if (window.currentHotelVerificationStatus === 'denied') {
            banner.style.background = '#fff0f0';
            banner.style.border = '1px solid #f5b7b1';
            banner.style.color = '#c0392b';
            banner.innerHTML = '❌ Hotel verification denied.' + (hotelVerification?.denial_reason ? ' Reason: ' + window.TourSetuDOM.escapeHTML(hotelVerification.denial_reason) : '');
        } else {
            banner.style.background = '#fff8e8';
            banner.style.border = '1px solid #ffd59a';
            banner.style.color = '#9a6700';
            banner.innerHTML = '⏳ Hotel verification pending. Your hotel profile is hidden from customers until admin approval.';
        }
        hotelMain.prepend(banner);
    }
}


/* ==========================================================================
   HOTEL LOGOUT CONFIRMATION
   ========================================================================== */
window.confirmAndExecuteLogout = function() {
    const existing = document.getElementById('hotel-logout-confirmation');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'hotel-logout-confirmation';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:rgba(15,23,42,.68);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;';

    overlay.innerHTML = `
        <div style="width:min(430px,100%);background:#fff;border-radius:20px;padding:28px;box-sizing:border-box;box-shadow:0 24px 70px rgba(0,0,0,.28);text-align:center;font-family:Inter,sans-serif;">
            <div style="width:62px;height:62px;margin:0 auto 14px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#fff4e8;font-size:30px;">🚪</div>
            <h2 style="margin:0 0 8px;color:#1e293b;font-size:22px;">Logout from Hotel Dashboard?</h2>
            <p style="margin:0 0 24px;color:#64748b;line-height:1.55;font-size:14px;">Are you sure you want to logout? Your current dashboard session will be ended.</p>
            <div style="display:flex;gap:12px;">
                <button type="button" data-hotel-logout-action="deny" style="flex:1;padding:13px 16px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-weight:800;cursor:pointer;">DENY</button>
                <button type="button" data-hotel-logout-action="confirm" style="flex:1;padding:13px 16px;border-radius:10px;border:0;background:#e74c3c;color:#fff;font-weight:800;cursor:pointer;box-shadow:0 6px 16px rgba(231,76,60,.25);">CONFIRM</button>
            </div>
        </div>
    `;

    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) overlay.remove();
    });
    document.body.appendChild(overlay);
};

window.executeHotelLogout = async function() {
    const button = document.querySelector('#hotel-logout-confirmation button[data-ts-csp-click="executeHotelLogout()"]');
    if (button) {
        button.disabled = true;
        button.innerText = 'LOGGING OUT...';
        button.style.opacity = '.7';
        button.style.cursor = 'wait';
    }

    try {
        const client = getClient();
        if (client) await client.auth.signOut();
    } finally {
        window.location.reload();
    }
};

/* ==========================================================================
   TAB NAVIGATION & DATA RENDERER LOGIC
   ========================================================================== */
async function switchHotelTab(tabName) {
    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    const content = document.getElementById('hotel-main-content');

   // ✅ SAFE FETCHING LOGIC
const { data: hotelsList, error } = await client
    .from('hotels')
    .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
    .eq('owner_id', user.id);

if (error) {
    console.error("Hotel fetch error:", error);
}

// Check agar hotel profile exist karta hai ya nahi
const hotel = (hotelsList && hotelsList.length > 0) ? hotelsList[0] : null;

if (!hotel) {
    // Agar hotel record nahi mila, toh crash mat hone do - 'Create Profile' form dikhao!
    const content = document.getElementById('hotel-main-content');
    content.innerHTML = `
        <div style="background:white; padding:30px; border-radius:12px; text-align:center;">
            <h3>🏨 Welcome to TourSetu Hotel Dashboard</h3>
            <p style="color:#666;">Aapki hotel property abhi registered nahi hai. Pehle property details bharein.</p>
            <button data-ts-csp-click="switchHotelTab('property')" style="background:#ff9f43; color:white; border:none; padding:10px 20px; border-radius:6px; cursor:pointer;">Create Property Profile</button>
        </div>
    `;
    return;
}

    if (!hotel && tabName !== 'property') {
        content.innerHTML = `
            <div style="background:white; padding:40px; border-radius:12px; text-align:center; box-shadow:0 4px 12px rgba(0,0,0,0.05);">
                <h3 style="color:#e67e22; margin-bottom:10px;">⚠️ Complete Property Registration Required</h3>
                <p style="color:#666; margin-bottom:20px;">You must setup your hotel profile and location details before managing inventory.</p>
                <button data-ts-csp-click="switchHotelTab('property')" style="background:#ff9f43; color:white; border:none; padding:12px 24px; border-radius:8px; cursor:pointer; font-weight:bold;">Create Property Profile</button>
            </div>`;
        return;
    }

    // TAB 1: OVERVIEW & QUICK METRICS
    if (tabName === 'overview') {
        const { data: rooms } = await client.from('rooms').select('*').eq('hotel_id', hotel.hotel_id);
        const { data: reqs } = await client.from('hotel_requests').select('*').eq('hotel_id', hotel.hotel_id);

        const totalRooms = rooms ? rooms.reduce((acc, r) => acc + r.total_rooms, 0) : 0;
        const availRooms = rooms ? rooms.reduce((acc, r) => acc + r.available_rooms, 0) : 0;
        const totalEarnings = reqs ? reqs.filter(r => r.status === 'approved').reduce((acc, r) => acc + parseFloat(r.total_amount), 0) : 0;
        const pendingCount = reqs ? reqs.filter(r => r.status === 'pending').length : 0;

        content.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:20px;flex-wrap:wrap;margin-bottom:24px;">
                <div>
                    <div style="font-size:12px;font-weight:900;letter-spacing:.08em;color:#ff9f43;text-transform:uppercase;">HOTEL PARTNER PANEL</div>
                    <h2 style="margin:5px 0 4px;color:#1e293b;font-size:28px;">Welcome back, ${window.TourSetuDOM.escapeHTML(hotel.hotel_name || 'Hotel Partner')} 👋</h2>
                    <p style="margin:0;color:#64748b;font-size:14px;">Manage your rooms, booking requests, arrivals and customer payments from one place.</p>
                </div>
                <button data-ts-csp-click="switchHotelTab('arrivals-payouts')" style="border:0;background:#ff9f43;color:#fff;padding:12px 17px;border-radius:11px;font-weight:900;cursor:pointer;box-shadow:0 7px 18px rgba(255,159,67,.22);">📋 View Arrivals & Payouts</button>
            </div>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:16px;">
                <div style="background:linear-gradient(135deg,#ffffff,#f0fff7); padding:22px; border-radius:16px; border:1px solid #d7f3e4; box-shadow:0 8px 24px rgba(15,23,42,.06);">
                    <small style="color:#64748b; font-weight:900;">ROOM AVAILABILITY</small>
                    <h3 style="margin:9px 0 5px;color:#1e293b;font-size:23px;">${availRooms} / ${totalRooms}</h3>
                    <span style="font-size:12px; color:${availRooms > 0 ? '#16a34a' : '#dc2626'}; font-weight:800;">
                        ${availRooms > 0 ? '🟢 Visible on Customer / Agency Search' : '🔴 Hidden from Search (Zero Stock)'}
                    </span>
                </div>
                <div style="background:linear-gradient(135deg,#ffffff,#fff7ed); padding:22px; border-radius:16px; border:1px solid #fed7aa; box-shadow:0 8px 24px rgba(15,23,42,.06);">
                    <small style="color:#64748b; font-weight:900;">PENDING REQUESTS</small>
                    <h3 style="margin:9px 0 5px;color:#1e293b;font-size:23px;">${pendingCount}</h3>
                    <small style="color:#2563eb;cursor:pointer;font-weight:800;" data-ts-csp-click="switchHotelTab('inbox')">Open Booking Inbox →</small>
                </div>
                <div style="background:linear-gradient(135deg,#ffffff,#eff6ff); padding:22px; border-radius:16px; border:1px solid #dbeafe; box-shadow:0 8px 24px rgba(15,23,42,.06);">
                    <small style="color:#64748b; font-weight:900;">CONFIRMED BOOKINGS</small>
                    <h3 style="margin:9px 0 5px;color:#1e293b;font-size:23px;">${reqs ? reqs.filter(r => r.status === 'approved').length : 0}</h3>
                    <small style="color:#16a34a;font-weight:800;">Approved requests</small>
                </div>
                <div style="background:linear-gradient(135deg,#ffffff,#faf5ff); padding:22px; border-radius:16px; border:1px solid #e9d5ff; box-shadow:0 8px 24px rgba(15,23,42,.06);">
                    <small style="color:#64748b; font-weight:900;">APPROVED REQUEST VALUE</small>
                    <h3 style="margin:9px 0 5px;color:#1e293b;font-size:23px;">₹${totalEarnings.toLocaleString('en-IN')}</h3>
                    <small style="color:#7c3aed;font-weight:800;">Based on approved hotel requests</small>
                </div>
            </div>`;

    } 

    // TAB 2: PROPERTY & ROOM MANAGEMENT
    else if (tabName === 'property') {
        const { data: rooms } = hotel ? await client.from('rooms').select('*').eq('hotel_id', hotel.hotel_id) : { data: [] };

        const optionsHtml = PERMITTED_HOTEL_LOCATIONS.map(loc => 
            `<option value="${window.TourSetuDOM.escapeAttribute(loc)}" ${hotel && hotel.city === loc ? 'selected' : ''}>${window.TourSetuDOM.escapeHTML(loc)}</option>`
        ).join('');

        content.innerHTML = `
            <h2>Property & Room Inventory Setup</h2>
            <div style="background:white; padding:25px; border-radius:15px; margin-top:20px; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                <h3>Hotel Details</h3>
                <form id="hotel-profile-form" data-ts-csp-submit="saveHotelProfile(event, '${String(hotel ? hotel.hotel_id : '').replace(/[^0-9a-f-]/gi, '')}')" style="display:grid; gap:15px; margin-top:15px;">
                    <div>
                        <label style="font-size:13px; font-weight:bold;">Hotel Name</label>
                        <input type="text" id="h-name" value="${window.TourSetuDOM.escapeAttribute(hotel ? hotel.hotel_name : '')}" required style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; margin-top:5px;">
                    </div>
                    <div>
                        <label style="font-size:13px; font-weight:bold;">Location City (Restricted to Permitted 11 Cities)</label>
                        <select id="h-city" required style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; margin-top:5px;">
                            ${optionsHtml}
                        </select>
                    </div>
                    <div>
                        <label style="font-size:13px; font-weight:bold;">Property Street Address</label>
                        <input type="text" id="h-address" value="${window.TourSetuDOM.escapeAttribute(hotel ? hotel.address : '')}" required style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; margin-top:5px;">
                    </div>
                    <div>
                        <label style="font-size:13px; font-weight:bold;">Upload Front Cover Pictures (Supabase Storage: hotel-media)</label>
                        <input type="file" id="h-images" multiple accept="image/*" style="width:100%; margin-top:5px;">
                    </div>
                    <button type="submit" style="background:#2ecc71; color:white; border:none; padding:12px; border-radius:8px; font-weight:bold; cursor:pointer; width:200px;">Save Property Information</button>
                </form>
            </div>

            ${hotel ? `
            <div style="background:white; padding:25px; border-radius:15px; margin-top:30px; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <h3 style="margin:0;">Room Categories & Inventory Counter</h3>
                        <p style="font-size:12px; color:#666; margin-top:40px;">Real-time stock edits reflect instantly across all customer devices.</p>
                    </div>
                    <button data-ts-csp-click="showRoomForm('${String(hotel.hotel_id || '').replace(/[^0-9a-f-]/gi, '')}')" style="background:#ff9f43; color:white; border:none; padding:10px 20px; border-radius:8px; font-weight:bold; cursor:pointer;">+ Add Room Category</button>
                </div>
                <div id="room-list" style="display:grid; gap:15px; margin-top:20px;">
                    ${rooms.map(r => `
                        <div style="border:1px solid #eee; padding:15px; border-radius:10px; display:flex; justify-content:space-between; align-items:center; background:#fafafa;">
                            <div>
                                <h4 style="margin:0; font-size:16px;">${r.room_type}</h4>
                                <small style="color:#666;">Price: ₹${r.specific_price} / night</small>
                            </div>
                            <div style="display:flex; align-items:center; gap:15px;">
                                <div style="text-align:right;">
                                    <small style="display:block; font-weight:bold; color:#555;">Available Stock</small>
                                    <input type="number" value="${r.available_rooms}" min="0" max="${r.total_rooms}" 
                                           data-ts-csp-change="updateRoomStockOptimistic('${r.room_id}', this.value)" 
                                           style="width:70px; padding:6px; border:2px solid #3498db; border-radius:6px; font-weight:bold; text-align:center;">
                                    <span style="font-size:12px; color:#888;">/ ${r.total_rooms}</span>
                                </div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>` : ''}`;
    } 

    // TAB 3: DUAL REQUEST INBOX
    else if (tabName === 'inbox') {
        const { data: reqs } = await client.from('hotel_requests').select('*, rooms(room_type)').eq('hotel_id', hotel.hotel_id).order('created_at', { ascending: false });

        content.innerHTML = `
            <h2>Dual Request Booking Inbox</h2>
            <div id="requests-container" style="display:grid; gap:20px; margin-top:20px;">
                ${(reqs || []).length === 0 ? '<p style="color:#666;">No booking quotes received yet.</p>' : ''}
                ${(reqs || []).map(req => {
                    const isAgency = req.requester_type === 'agency';
                    const e = window.TourSetuDOM.escapeHTML;
                    const a = window.TourSetuDOM.escapeAttribute;
                    return `
                        <div style="background:white; padding:20px; border-radius:12px; border-left:6px solid ${isAgency ? '#3498db' : '#2ecc71'}; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                                <div>
                                    <span style="background:${isAgency ? '#ebf5fb' : '#e8f8f5'}; color:${isAgency ? '#2980b9' : '#27ae60'}; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:bold; letter-spacing:0.5px;">
                                        ${window.TourSetuDOM.escapeHTML(String(req.requester_type || 'request').toUpperCase())} REQUEST
                                    </span>
                                    <h3 style="margin:10px 0 0 0; color:#2c3e50;">${window.TourSetuDOM.escapeHTML(req.rooms?.room_type || 'Room Package Request')}</h3>
                                </div>
                                <div style="text-align:right;">
                                    <h3 style="margin:0; color:#2ecc71;">₹${window.TourSetuDOM.escapeHTML(req.total_amount)}</h3>
                                    <span style="display:inline-block; margin-top:4px; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; background:#eee; color:#555;">
                                        ${window.TourSetuDOM.escapeHTML(String(req.status || '').toUpperCase())}
                                    </span>
                                </div>
                            </div>
                            <div style="margin:15px 0; font-size:13px; color:#555; display:flex; gap:20px;">
                                <span>📅 Check-in: <b>${window.TourSetuDOM.escapeHTML(req.check_in)}</b> to <b>${window.TourSetuDOM.escapeHTML(req.check_out)}</b></span>
                                <span>🚪 Quantity: <b>${window.TourSetuDOM.escapeHTML(req.quantity)} Room(s)</b></span>
                            </div>
                            ${req.status === 'pending' ? `
                                <div style="display:flex; gap:10px; margin-top:15px;">
                                    <button data-ts-csp-click="handleHotelRequestAction('${a(req.request_id)}', 'approve')" style="background:#2ecc71; color:white; border:none; padding:10px 20px; border-radius:6px; cursor:pointer; font-weight:bold;">Accept Request</button>
                                    <button data-ts-csp-click="handleHotelRequestAction('${a(req.request_id)}', 'deny')" style="background:#e74c3c; color:white; border:none; padding:10px 20px; border-radius:6px; cursor:pointer; font-weight:bold;">Deny Request</button>
                                </div>
                            ` : ''}
                            ${req.status === 'approved' ? `
                                <div style="background:#f0fff4; padding:10px; border-radius:6px; font-size:12px; color:#27ae60; margin-top:10px;">
                                    <strong>Shared Payment Instructions:</strong> ${window.TourSetuDOM.escapeHTML(req.payment_details || 'N/A')}
                                </div>
                            ` : ''}
                        </div>`;
                }).join('')}
            </div>`;
    }

    // TAB 4: ARRIVALS & PAYOUTS — paid customer hotel bookings only
    else if (tabName === 'arrivals-payouts') {
        const { data: paidBookings, error: paidError } = await client
            .from('hotel_bookings')
            .select('id, created_at, hotel_name, room_type, location, check_in_date, check_out_date, rooms_booked, price_per_night, subtotal_amount, gateway_fee, service_fee, total_amount, total_nights, booking_status, payment_status, customer_email, customer_phone, approved_at, room_category_id, room_categories!inner(hotel_id)')
            .eq('room_categories.hotel_id', hotel.hotel_id)
            .eq('payment_status', 'paid')
            .order('check_in_date', { ascending: true })
            .order('created_at', { ascending: false });

        if (paidError) {
            content.innerHTML = `
                <div style="background:#fff1f2;border:1px solid #fecdd3;padding:22px;border-radius:15px;color:#9f1239;">
                    <h3 style="margin-top:0;">Unable to load Arrivals & Payouts</h3>
                    <p style="margin-bottom:0;">${window.TourSetuDOM.escapeHTML(paidError.message)}</p>
                </div>`;
            return;
        }

        const rows = paidBookings || [];
        const totalCollected = rows.reduce((sum, booking) => sum + (Number(booking.total_amount) || 0), 0);
        const totalServiceFee = rows.reduce((sum, booking) => sum + (Number(booking.service_fee) || 0), 0);
        const totalGatewayFee = rows.reduce((sum, booking) => sum + (Number(booking.gateway_fee) || 0), 0);
        const totalRoomNights = rows.reduce((sum, booking) => {
            const roomsBooked = Number(booking.rooms_booked) || 0;
            const nights = Number(booking.total_nights) || Math.max(1, Math.round((new Date(booking.check_out_date) - new Date(booking.check_in_date)) / 86400000));
            return sum + (roomsBooked * nights);
        }, 0);

        content.innerHTML = `
            <div id="hotel-arrivals-payouts-view"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:18px;flex-wrap:wrap;margin-bottom:22px;">
                <div>
                    <div style="font-size:12px;font-weight:900;letter-spacing:.08em;color:#ff9f43;">OPERATIONS & FINANCE</div>
                    <h2 style="margin:5px 0;color:#1e293b;font-size:28px;">📋 Arrivals & Payouts</h2>
                    <p style="margin:0;color:#64748b;font-size:14px;">Customer se successfully received <b>paid</b> hotel bookings yahan show honge.</p>
                </div>
                <button data-ts-csp-click="switchHotelTab('arrivals-payouts')" style="border:1px solid #e2e8f0;background:#fff;color:#334155;padding:10px 15px;border-radius:10px;font-weight:800;cursor:pointer;">↻ Refresh</button>
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin-bottom:22px;">
                <div style="background:#fff;padding:20px;border-radius:15px;border:1px solid #dcfce7;box-shadow:0 7px 22px rgba(15,23,42,.05);">
                    <small style="color:#64748b;font-weight:900;">CUSTOMER PAYMENTS RECEIVED</small>
                    <div style="font-size:27px;font-weight:900;color:#15803d;margin-top:8px;">₹${totalCollected.toLocaleString('en-IN')}</div>
                    <div style="font-size:12px;color:#64748b;margin-top:4px;">${rows.length} paid booking(s)</div>
                </div>
                <div style="background:#fff;padding:20px;border-radius:15px;border:1px solid #dbeafe;box-shadow:0 7px 22px rgba(15,23,42,.05);">
                    <small style="color:#64748b;font-weight:900;">UPCOMING PAID ARRIVALS</small>
                    <div style="font-size:27px;font-weight:900;color:#1d4ed8;margin-top:8px;">${rows.filter(b => b.check_in_date && new Date(b.check_in_date + 'T00:00:00') >= new Date(new Date().toDateString())).length}</div>
                    <div style="font-size:12px;color:#64748b;margin-top:4px;">Based on paid bookings</div>
                </div>
                <div style="background:#fff;padding:20px;border-radius:15px;border:1px solid #ffedd5;box-shadow:0 7px 22px rgba(15,23,42,.05);">
                    <small style="color:#64748b;font-weight:900;">ROOM NIGHTS SOLD</small>
                    <div style="font-size:27px;font-weight:900;color:#c2410c;margin-top:8px;">${totalRoomNights}</div>
                    <div style="font-size:12px;color:#64748b;margin-top:4px;">From paid bookings</div>
                </div>
                <div style="background:#fff;padding:20px;border-radius:15px;border:1px solid #e9d5ff;box-shadow:0 7px 22px rgba(15,23,42,.05);">
                    <small style="color:#64748b;font-weight:900;">FEES INCLUDED IN PAYMENT</small>
                    <div style="font-size:19px;font-weight:900;color:#6d28d9;margin-top:10px;">₹${(totalServiceFee + totalGatewayFee).toLocaleString('en-IN')}</div>
                    <div style="font-size:12px;color:#64748b;margin-top:4px;">Service + gateway fee</div>
                </div>
            </div>

            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;overflow:auto;box-shadow:0 8px 24px rgba(15,23,42,.05);">
                <div style="padding:18px 20px;border-bottom:1px solid #eef2f7;display:flex;justify-content:space-between;align-items:center;">
                    <div><h3 style="margin:0;color:#1e293b;">Paid Customer Bookings</h3><small style="color:#64748b;">Only records with payment_status = paid are shown.</small></div>
                    <span style="background:#dcfce7;color:#166534;padding:6px 10px;border-radius:999px;font-size:11px;font-weight:900;">PAID</span>
                </div>
                ${rows.length ? `
                <table style="width:100%;border-collapse:collapse;min-width:900px;">
                    <thead>
                        <tr style="background:#f8fafc;color:#64748b;font-size:11px;text-transform:uppercase;">
                            <th style="padding:13px;text-align:left;">Guest</th>
                            <th style="padding:13px;text-align:left;">Room</th>
                            <th style="padding:13px;text-align:left;">Arrival</th>
                            <th style="padding:13px;text-align:left;">Departure</th>
                            <th style="padding:13px;text-align:left;">Rooms</th>
                            <th style="padding:13px;text-align:right;">Customer Paid</th>
                            <th style="padding:13px;text-align:center;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map(booking => { const e = window.TourSetuDOM.escapeHTML; return `
                            <tr style="border-top:1px solid #f1f5f9;">
                                <td style="padding:14px;">
                                    <div style="font-weight:800;color:#1e293b;">${window.TourSetuDOM.escapeHTML(booking.customer_email || 'Customer')}</div>
                                    <div style="font-size:11px;color:#64748b;">${window.TourSetuDOM.escapeHTML(booking.customer_phone || '')}</div>
                                </td>
                                <td style="padding:14px;color:#334155;">
                                    <div style="font-weight:800;">${window.TourSetuDOM.escapeHTML(booking.room_type || 'Room')}</div>
                                    <div style="font-size:11px;color:#64748b;">${window.TourSetuDOM.escapeHTML(booking.hotel_name || hotel.hotel_name)}</div>
                                </td>
                                <td style="padding:14px;color:#1d4ed8;font-weight:800;">${window.TourSetuDOM.escapeHTML(booking.check_in_date || '—')}</td>
                                <td style="padding:14px;color:#475569;">${window.TourSetuDOM.escapeHTML(booking.check_out_date || '—')}</td>
                                <td style="padding:14px;text-align:center;font-weight:800;">${window.TourSetuDOM.escapeHTML(booking.rooms_booked || 0)}</td>
                                <td style="padding:14px;text-align:right;font-weight:900;color:#15803d;">₹${Number(booking.total_amount || 0).toLocaleString('en-IN')}</td>
                                <td style="padding:14px;text-align:center;"><span style="background:#dcfce7;color:#166534;padding:5px 9px;border-radius:999px;font-size:10px;font-weight:900;">PAID</span></td>
                            </tr>
                        `; }).join('')}
                    </tbody>
                </table>` : `
                    <div style="padding:48px 20px;text-align:center;color:#64748b;">
                        <div style="font-size:42px;margin-bottom:10px;">💳</div>
                        <h3 style="margin:0 0 7px;color:#334155;">No paid customer bookings yet</h3>
                        <p style="margin:0;font-size:13px;">Jab customer ka hotel payment successfully <b>paid</b> mark hoga, woh yahan automatically show hoga.</p>
                    </div>`}
            </div>

            <div style="margin-top:14px;padding:13px 15px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;color:#92400e;font-size:12px;line-height:1.5;">
                <b>Note:</b> “Customer Payments Received” yahan <b>payment_status = paid</b> bookings ka gross <code>total_amount</code> hai. Actual bank payout/settlement status alag payment gateway/payout workflow par depend karega.
            </div>
        `;
    }
}

/* ==========================================================================
   REALTIME INVENTORY & SUBSCRIPTIONS
   ========================================================================== */
function initHotelRealtimeSubscriptions(userId) {
    const client = getClient();
    if (!client) return;

    // Window object use karein - No redeclaration error!
    if (window.hotelRealtimeChannel) {
        client.removeChannel(window.hotelRealtimeChannel);
    }

    window.hotelRealtimeChannel = client.channel('hotel-inventory-sync')
               .on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'hotel_bookings'
            },
            payload => {

                console.log(
                    '⚡ Hotel Booking Workflow Update:',
                    payload
                );

                if (
                    document.getElementById('hotel-main-content')
                ) {

                    const activeTab =
                        document.querySelector('.hotel-nav-btn[style*="background"]');

                    /*
                     * Only refresh the Arrivals & Payout area
                     * when the hotel owner is viewing bookings.
                     */
                    const container = document.getElementById('hotel-main-content');

                    // Refresh the Arrivals & Payouts view only when it is open.
                    if (container && document.getElementById('hotel-arrivals-payouts-view')) {
                        switchHotelTab('arrivals-payouts');
                    }
                }
            }
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'hotel_requests' }, payload => {
            console.log('⚡ Incoming Booking Request Triggered:', payload);
            if (document.getElementById('hotel-main-content')) {
                switchHotelTab('inbox');
            }
        })
        .subscribe();
}

/**
 * Optimistic UI Updates for Instant Stock Manipulation
 */
window.updateRoomStockOptimistic = async function(roomId, newCount) {
    const client = getClient();
    try {
        const countInt = parseInt(newCount);
        if (isNaN(countInt) || countInt < 0) return;

        // Optimistic mutation call
        const { error } = await client.from('rooms').update({ available_rooms: countInt }).eq('room_id', roomId);
        if (error) throw error;

        console.log(`Inventory successfully synced for room: ${roomId}`);
    } catch (err) {
        alert("Stock update failed: " + err.message);
        switchHotelTab('property'); // Revert UI on failure
    }
};

/* ==========================================================================
   ACTION HANDLERS & MODAL WORKFLOWS
   ========================================================================== */
window.handleHotelRequestAction = function(requestId, action) {
    const modal = document.getElementById('hotel-action-modal');
    const box = document.getElementById('hotel-modal-box');

    if (action === 'approve') {
        box.innerHTML = `
            <h3 style="margin-top:0; color:#2c3e50;">Set Payment Instructions</h3>
            <p style="font-size:13px; color:#666;">Provide UPI details (PhonePe/GPay) or Bank Transfer details for the requester to complete the payment.</p>
            <textarea id="h-pay-details" placeholder="e.g., GPay / PhonePe UPI ID: hotelpay@upi or Bank Account details..." style="width:100%; height:90px; padding:10px; border:1px solid #ccc; border-radius:8px; margin:15px 0; box-sizing:border-box;"></textarea>
            <div style="display:flex; gap:10px;">
                <button type="button" data-request-status="approved" data-request-id="${window.TourSetuDOM.escapeAttribute(requestId)}" style="background:#2ecc71; color:white; border:none; padding:10px; border-radius:8px; flex:1; font-weight:bold; cursor:pointer;">Confirm Approval</button>
                <button data-ts-csp-click="document.getElementById('hotel-action-modal').style.display='none'" style="background:#eee; border:none; padding:10px; border-radius:8px; flex:1; font-weight:bold; cursor:pointer;">Cancel</button>
            </div>
        `;
    } else {
        box.innerHTML = `
            <h3 style="margin-top:0; color:#e74c3c;">Decline Request</h3>
            <p style="font-size:13px; color:#666;">Provide a reason for declining this room booking request.</p>
            <textarea id="h-cancel-reason" placeholder="Reason for decline (e.g. Sold out, Under maintenance)..." style="width:100%; height:90px; padding:10px; border:1px solid #ccc; border-radius:8px; margin:15px 0; box-sizing:border-box;"></textarea>
            <div style="display:flex; gap:10px;">
                <button type="button" data-request-status="denied" data-request-id="${window.TourSetuDOM.escapeAttribute(requestId)}" style="background:#e74c3c; color:white; border:none; padding:10px; border-radius:8px; flex:1; font-weight:bold; cursor:pointer;">Confirm Decline</button>
                <button data-ts-csp-click="document.getElementById('hotel-action-modal').style.display='none'" style="background:#eee; border:none; padding:10px; border-radius:8px; flex:1; font-weight:bold; cursor:pointer;">Cancel</button>
            </div>
        `;
    }
    box.querySelectorAll('[data-request-status]').forEach(button => button.addEventListener('click', () => executeRequestStatusUpdate(button.dataset.requestId, button.dataset.requestStatus)));
    modal.style.display = 'flex';
};

window.executeRequestStatusUpdate = async function(requestId, newStatus) {
    const client = getClient();
    const payload = { status: newStatus };

    if (newStatus === 'approved') {
        payload.payment_details = document.getElementById('h-pay-details').value;
    } else {
        payload.cancellation_reason = document.getElementById('h-cancel-reason').value;
    }

    const { error } = await client.from('hotel_requests').update(payload).eq('request_id', requestId);
    
    if (!error) {
        document.getElementById('hotel-action-modal').style.display = 'none';
        switchHotelTab('inbox');
        
    } else {
        alert("Action Error: " + error.message);
    }
};

/* =========================================
   10. SECURE NOTIFICATION SYSTEM (Cloudflare Bridge)
   ========================================= */

async function sendPushNotification(targetUserId, messageTitle, messageBody) {
    try {
        // This calls the private function folder you created in GitHub
        const response = await fetch("/send-notif", {
            method: "POST",
            headers: { 
                "Content-Type": "application/json" 
            },
            body: JSON.stringify({
                targetUserId,
                messageTitle,
                messageBody
            })
        });
        
        const result = await response.json();
        
        // Report the notification bridge response for diagnostics.
        console.log("Secure Notification Status:", result);
        
        return result;
    } catch (error) {
        // This will trigger if the Cloudflare function is missing or the network fails
        console.error("Error sending secure notification:", error);
    }
}

/* =========================================
   10. PACKAGE FORM & HELPER LOGIC
   ========================================= */

// Keep agency Starting City options in lockstep with the customer
// Dashboard's #search-start selector and the shared master city dataset.
window.populateAgencyCities = function() {
    const customerStateSelect = document.getElementById('search-state');
    const customerCitySelect = document.getElementById('search-start');
    const agencyStateSelect = document.getElementById('p-state');
    const agencyCitySelect = document.getElementById('p-city');
    if (!agencyStateSelect || !agencyCitySelect) return;

    const state = agencyStateSelect.value;
    const previousCity = agencyCitySelect.value;
    const customerState = customerStateSelect?.value;
    const customerCities = customerCitySelect && customerState === state
        ? [...customerCitySelect.options].map(option => option.value).filter(Boolean)
        : [];
    const masterCities = typeof window.getTourSetuCitiesForState === 'function'
        ? window.getTourSetuCitiesForState(state)
        : (state === 'Uttarakhand' && Array.isArray(window.TOURSETU_UK_CITIES)
            ? [...window.TOURSETU_UK_CITIES]
            : (Array.isArray(locationData[state]) ? [...locationData[state]] : []));
    // Prefer the live customer selector's exact options when it is already
    // displaying the same state; otherwise use its shared source function.
    const cities = [...new Set((customerCities.length ? customerCities : masterCities)
        .map(city => String(city).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

    agencyCitySelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = state ? 'Select City' : 'Select State First';
    agencyCitySelect.appendChild(placeholder);
    cities.forEach(city => {
        const option = document.createElement('option');
        option.value = city;
        option.textContent = city;
        agencyCitySelect.appendChild(option);
    });

    const preserved = cities.find(city => normalizeMatchCity(city) === normalizeMatchCity(previousCity));
    agencyCitySelect.value = preserved || '';
    window.sortTourSetuLocationDropdowns?.(agencyCitySelect);
};

// Backward-compatible handler for the existing Pickup State change binding.
window.updateCities = window.populateAgencyCities;


// =========================================
// RENDER FORM: Shows the Create/Edit UI
// =========================================
window.showPackageForm = function(pEncoded = null) {
    let pkg = null;

    try {
        pkg = pEncoded ? JSON.parse(decodeURIComponent(pEncoded)) : null;
    } catch (e) {
        console.error("Decoding error:", e);
    }

    const isEdit = (pkg && pkg.id);
    const area = document.getElementById('main-content');

    if (!area) return;

    const pkgDestinations = isEdit
        ? (pkg.destinations || pkg.destination || [])
        : [];

    const pkgVehicles = isEdit
        ? (pkg.vehicles || [])
        : [];


    // --- ROBUST PARSING FOR DESTINATIONS ARRAY ---
    let activeDests = [];

    if (typeof pkgDestinations === 'string') {
        try {
            activeDests = JSON.parse(pkgDestinations);
        } catch(e) {
            activeDests = pkgDestinations
                .split(',')
                .map(d => d.trim());
        }
    } else if (Array.isArray(pkgDestinations)) {
        activeDests = pkgDestinations;
    } else {
        activeDests = [pkgDestinations];
    }


    // =========================================
    // PICKUP STATE OPTIONS
    // Default to Uttarakhand, while keeping the complete shared state dataset
    // available so changing state can immediately load its locationData cities.
    // =========================================
    // Older package rows may not have pickup_state populated. Derive it from
    // the saved starting_location so Edit opens the same state/city dataset
    // used by customer search and Create Package.
    const savedStartingCity = isEdit ? String(pkg.starting_location || '').trim() : '';
    const derivedStartingState = savedStartingCity ? getCityState(savedStartingCity) : '';
    const selectedState = isEdit && pkg.pickup_state && locationData[pkg.pickup_state]
        ? pkg.pickup_state
        : (derivedStartingState && locationData[derivedStartingState]
            ? derivedStartingState
            : 'Uttarakhand');
    const stateOptions = '<option value="Uttarakhand" selected>Uttarakhand</option>';


    // =========================================
    // DESTINATION CHECKBOXES
    // =========================================
    const destHtml = tourDestinations.map(d => `
        <label style="
            display:flex;
            align-items:center;
            gap:5px;
            padding:5px 10px;
            background:white;
            border-radius:5px;
            border:1px solid #ddd;
            font-size:13px;
            cursor:pointer;
        ">
            <input
                type="checkbox"
                class="d-check agency-dashboard-checkbox agency-destination-checkbox"
                value="${d}"
                aria-label="Select destination ${d}"
                ${activeDests.includes(d) ? 'checked' : ''}
            >
            ${d}
        </label>
    `).join('');


    // =========================================
    // VEHICLE PRICING
    // =========================================
    const vehicleHtml = vehicleTypes.map(v => {

        const existing = pkgVehicles.find(ev => ev.id === v.id);

        return `
        <div class="agency-vehicle-row" style="
            display:flex;
            align-items:center;
            gap:12px;
            background:#fffaf5;
            padding:10px 12px;
            border-radius:10px;
            border:1px solid #ffe2bf;
            margin-bottom:8px;
        ">

            <input
                type="checkbox"
                class="v-enable agency-dashboard-checkbox agency-vehicle-checkbox"
                data-id="${v.id}"
                aria-label="Enable ${v.name}"
                ${existing ? 'checked' : ''}
            >

            <span style="font-size:20px;">
                ${v.icon || '🚗'}
            </span>

            <b style="flex:1;">
                ${v.name}
            </b>

            <input
                type="number"
                class="v-rate"
                data-id="${v.id}"
                placeholder="Rate"
                style="width:80px; padding:5px;"
                value="${existing ? existing.rate : ''}"
            >

            <input
                type="number"
                class="v-max"
                data-id="${v.id}"
                placeholder="Max"
                style="width:60px; padding:5px;"
                value="${existing ? existing.max_cars : '1'}"
            >

        </div>`;
    }).join('');

    const customSeatVehicles = pkgVehicles.filter(vehicle => vehicle && vehicle.custom_seat_option === true);
    const customSeatHtml = customSeatVehicles.map(vehicle => `
        <div class="agency-custom-seat-row" data-custom-seat-row style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:center;padding:10px;background:#f4f8ff;border:1px solid #d7e5fb;border-radius:9px;margin:8px 0;">
            <select class="v-custom-type" aria-label="Vehicle type" style="grid-column:1/-1;min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;">
                <option value="tempo" ${vehicle.custom_type === 'tempo' ? 'selected' : ''}>Tempo Traveler</option>
                <option value="bus" ${vehicle.custom_type === 'bus' ? 'selected' : ''}>Bus</option>
            </select>
            <input class="v-custom-seats" type="number" min="1" max="100" step="1" placeholder="Seats" aria-label="Custom seat count" value="${Number(vehicle.seat_count) || ''}" style="width:100%;min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;box-sizing:border-box;">
            <input class="v-custom-rate" type="number" min="0" step="0.01" placeholder="Rate ₹" aria-label="Vehicle rate" value="${Number(vehicle.rate) || ''}" style="width:100%;min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;box-sizing:border-box;">
            <input class="v-custom-max" type="number" min="1" max="99" step="1" placeholder="Max" aria-label="Maximum units" value="${Math.max(1, Number(vehicle.max_cars) || 1)}" style="width:100%;min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;box-sizing:border-box;">
            <button type="button" data-remove-custom-seat style="grid-column:1/-1;border:0;background:#fee2e2;color:#991b1b;border-radius:6px;padding:8px;cursor:pointer;">Remove</button>
        </div>`).join('');

    // =========================================
    // TOUR DURATION VALUE
    // =========================================
    const existingTourDays = isEdit
        ? (pkg.tour_days || '')
        : '';


    // Keep the existing database format (24-hour HH:mm) while showing
    // clear 12-hour hour/minute/AM-PM controls in the form.
    const existingTimingMatch = isEdit && typeof pkg.start_tour_timing === 'string'
        ? pkg.start_tour_timing.match(/^(\\d{1,2}):(\\d{2})/)
        : null;
    const existingTimingHour24 = existingTimingMatch ? Number(existingTimingMatch[1]) : null;
    const existingStartHour = existingTimingHour24 === null
        ? null
        : (existingTimingHour24 % 12 || 12);
    const existingStartMinute = existingTimingMatch ? Number(existingTimingMatch[2]) : null;
    const existingStartPeriod = existingTimingHour24 === null
        ? ''
        : (existingTimingHour24 >= 12 ? 'PM' : 'AM');

    // =========================================
    // BUILD COMPLETE PACKAGE FORM
    // =========================================
    area.innerHTML = `
        <div
            class="card"
            style="
                background:white;
                padding:30px;
                border:1px solid #ff9f43;
                border-radius:12px;
                width:min(100%, 800px);
                max-width:800px;
                margin:auto;
                box-shadow:0 10px 25px rgba(0,0,0,0.1);
            "
        >

            <h3 style="
                color:#ff9f43;
                margin-top:0;
                margin-bottom:25px;
            ">
                ${isEdit ? '✏️ Edit Package' : '🚀 Create New Package'}
            </h3>


            <!-- PACKAGE BASIC INFORMATION -->
            <div style="
                display:grid;
                grid-template-columns:1fr 1fr;
                gap:15px;
                margin-bottom:15px;
            ">

                <!-- PACKAGE TITLE -->
                <div>
                    <label style="
                        font-size:11px;
                        font-weight:bold;
                        color:#666;
                        display:block;
                        margin-bottom:5px;
                    ">
                        PACKAGE TITLE
                    </label>

                    <input
                        type="text"
                        id="p-title"
                        placeholder="e.g. 5 Days Kedarnath Trip"
                        value="${isEdit ? (pkg.title || '') : ''}"
                        style="
                            width:100%;
                            padding:10px;
                            border:1px solid #ccc;
                            border-radius:6px;
                            box-sizing:border-box;
                        "
                    >
                </div>


                <!-- PICKUP STATE -->
                <div>
                    <label style="
                        font-size:11px;
                        font-weight:bold;
                        color:#666;
                        display:block;
                        margin-bottom:5px;
                    ">
                        PICKUP STATE
                    </label>

                    <select
                        id="p-state"
                        data-ts-csp-change="window.updateCities()"
                        style="
                            width:100%;
                            padding:10px;
                            border:1px solid #ccc;
                            border-radius:6px;
                            box-sizing:border-box;
                            background:white;
                        "
                    >
                        ${stateOptions}
                    </select>
                </div>

            </div>


            <!-- TOUR DURATION -->
            <div style="
                margin-bottom:15px;
                max-width:50%;
            ">

                <label style="
                    font-size:11px;
                    font-weight:bold;
                    color:#666;
                    display:block;
                    margin-bottom:5px;
                ">
                    TOUR DURATION
                </label>

                <div style="
                    position:relative;
                    display:flex;
                    align-items:center;
                ">

                    <input
                        type="number"
                        id="p-tour-days"
                        min="1"
                        max="365"
                        step="1"
                        inputmode="numeric"
                        placeholder="e.g. 5"
                        value="${existingTourDays}"
                        style="
                            width:100%;
                            padding:10px 70px 10px 10px;
                            border:1px solid #ccc;
                            border-radius:6px;
                            box-sizing:border-box;
                            font-size:14px;
                        "
                    >

                    <span style="
                        position:absolute;
                        right:12px;
                        color:#777;
                        font-size:13px;
                        pointer-events:none;
                    ">
                        Days
                    </span>

                </div>

                <small style="
                    display:block;
                    margin-top:5px;
                    color:#888;
                    font-size:11px;
                ">
                    Enter the total number of days for this tour package.
                </small>

            </div>


            <!-- START TOUR TIMING: explicit 12-hour controls on every device -->
            <div style="margin-bottom:15px;width:100%;max-width:520px;">
                <label for="p-start-tour-hour" style="font-size:11px;font-weight:bold;color:#666;display:block;margin-bottom:5px;">
                    START TOUR TIMING
                </label>
                <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
                    <div>
                        <label for="p-start-tour-hour" style="display:block;font-size:11px;color:#777;margin-bottom:4px;">Hours (1–12)</label>
                        <select id="p-start-tour-hour" aria-label="Start tour hour" style="width:100%;min-height:42px;padding:9px;border:1px solid #ccc;border-radius:6px;background:#fff;box-sizing:border-box;font-size:14px;">
                            <option value="">Hour</option>
                            ${Array.from({length:12}, (_, i) => i + 1).map(h => `<option value="${h}" ${existingStartHour === h ? 'selected' : ''}>${h}</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label for="p-start-tour-minute" style="display:block;font-size:11px;color:#777;margin-bottom:4px;">Minutes</label>
                        <select id="p-start-tour-minute" aria-label="Start tour minutes" style="width:100%;min-height:42px;padding:9px;border:1px solid #ccc;border-radius:6px;background:#fff;box-sizing:border-box;font-size:14px;">
                            <option value="">Minute</option>
                            ${Array.from({length:60}, (_, i) => i).map(m => `<option value="${String(m).padStart(2,'0')}" ${existingStartMinute === m ? 'selected' : ''}>${String(m).padStart(2,'0')}</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label for="p-start-tour-period" style="display:block;font-size:11px;color:#777;margin-bottom:4px;">AM / PM</label>
                        <select id="p-start-tour-period" aria-label="Start tour AM or PM" style="width:100%;min-height:42px;padding:9px;border:1px solid #ccc;border-radius:6px;background:#fff;box-sizing:border-box;font-size:14px;">
                            <option value="">AM/PM</option>
                            <option value="AM" ${existingStartPeriod === 'AM' ? 'selected' : ''}>AM</option>
                            <option value="PM" ${existingStartPeriod === 'PM' ? 'selected' : ''}>PM</option>
                        </select>
                    </div>
                </div>
                <small style="display:block;margin-top:5px;color:#888;font-size:11px;">Choose hours from 1 to 12, minutes, and AM or PM.</small>
            </div>


            <!-- STARTING CITY -->
            <label style="
                font-size:11px;
                font-weight:bold;
                color:#666;
                display:block;
                margin-bottom:5px;
            ">
                STARTING CITY
            </label>

            <select
                id="p-city"
                style="
                    width:100%;
                    padding:10px;
                    border:1px solid #ccc;
                    border-radius:6px;
                    margin-bottom:20px;
                    background:white;
                    box-sizing:border-box;
                "
            >
                <option value="">Select City</option>
            </select>


            <!-- DESTINATIONS -->
            <p style="
                margin-bottom:8px;
            ">
                <b>Destinations:</b>
            </p>

            <div style="
                background:#f9f9f9;
                padding:15px;
                border-radius:10px;
                max-height:150px;
                overflow-y:auto;
                display:flex;
                flex-wrap:wrap;
                gap:8px;
                border:1px solid #eee;
                margin-bottom:20px;
            ">
                ${destHtml}
            </div>


            <!-- VEHICLE PRICING -->
            <p style="
                margin-bottom:8px;
            ">
                <b>Vehicle Pricing:</b>
            </p>

            <div style="margin-bottom:20px;">
                ${vehicleHtml}
                <div style="margin-top:14px;padding:14px;background:#f4f8ff;border:1px solid #d7e5fb;border-radius:10px;">
                    <b style="display:block;margin-bottom:6px;color:#24476b;">Custom Tempo Traveler / Bus seat options</b>
                    <small style="display:block;color:#52657a;margin-bottom:10px;">Add multiple variants with their own seat count, rate and available units.</small>
                    <div id="agency-custom-seat-options">${customSeatHtml}</div>
                    <button type="button" id="add-custom-seat-option" style="margin-top:8px;padding:9px 13px;background:#245b9b;color:#fff;border:0;border-radius:7px;font-weight:700;cursor:pointer;">+ Add Custom Seat Option</button>
                </div>
            </div>



            <!-- CUSTOMER PICKUP DISTANCE PRICING -->
            <div style="margin:0 0 20px; padding:15px; background:#fff8f0; border:1px solid #ffeaa7; border-radius:10px;">
                <label style="font-size:11px; font-weight:bold; color:#666; display:block; margin-bottom:6px;">
                    CUSTOMER PICKUP DISTANCE CHARGE
                </label>
                <div style="position:relative; max-width:320px;">
                    <input type="number" id="p-pickup-km-rate" min="0" step="0.01" inputmode="decimal"
                        placeholder="e.g. 20"
                        value="${isEdit ? (Number(pkg.pickup_km_rate) || 0) : ''}"
                        style="width:100%; padding:10px 65px 10px 10px; border:1px solid #ccc; border-radius:6px; box-sizing:border-box; font-size:14px;">
                    <span style="position:absolute; right:12px; top:50%; transform:translateY(-50%); color:#777; font-size:13px; pointer-events:none;">₹ / km</span>
                </div>
                <small style="display:block; margin-top:7px; color:#777; font-size:11px; line-height:1.5;">
                    Enter only the amount you charge per kilometer.
                    <br>
                    <b>Note:</b> We will calculate the distance from your package starting location to the customer's pickup location and automatically add the distance charge to the package booking price.
                </small>
            </div>


            <!-- AGENCY PACKAGE VENDOR BASE PRICE FOR MANUAL UPI CHECKOUT -->
            <div style="margin:0 0 20px;padding:15px;background:#f0f8f3;border:1px solid #c8e3d0;border-radius:10px;">
                <label for="p-agency-base-price" style="font-size:11px;font-weight:bold;color:#245b42;display:block;margin-bottom:6px;">AGENCY PACKAGE BASE PRICE (₹)</label>
                <input type="number" id="p-agency-base-price" min="1" step="0.01" inputmode="decimal"
                    placeholder="Enter total vendor price, e.g. 25000"
                    value="${isEdit ? (Number(pkg.agency_base_price) || '') : ''}"
                    style="width:100%;max-width:360px;padding:11px;border:1px solid #b8d4c0;border-radius:7px;box-sizing:border-box;">
                <div id="p-agency-token-preview" style="margin-top:9px;font-size:13px;color:#245b42;font-weight:700;">TourSetu token (15%): — · Customer total: —</div>
                <small style="display:block;margin-top:5px;color:#64736e;font-size:11px;">The 15% TourSetu token is calculated and enforced by the database. Customer pays the remaining base price directly to your agency.</small>
            </div>

            <!-- ITINERARY DETAILS -->
            <label style="
                font-size:11px;
                font-weight:bold;
                color:#666;
                display:block;
                margin-bottom:5px;
            ">
                ITINERARY DETAILS
            </label>

            <textarea
                id="p-desc"
                style="
                    height:120px;
                    width:100%;
                    padding:10px;
                    border:1px solid #ccc;
                    border-radius:6px;
                    box-sizing:border-box;
                    resize:vertical;
                "
                placeholder="Describe the trip day-by-day..."
            >${isEdit ? (pkg.description || '') : ''}</textarea>


            <!-- ACTION BUTTONS -->
            <div style="
                display:flex;
                gap:10px;
                margin-top:25px;
            ">

                <button
                    id="save-btn"
                    data-ts-csp-click="window.processSave('${isEdit ? pkg.id : ''}')"
                    style="
                        background:#2ecc71;
                        color:white;
                        flex:2;
                        height:50px;
                        font-weight:bold;
                        border:none;
                        border-radius:8px;
                        cursor:pointer;
                    "
                >
                    ${isEdit ? 'SAVE CHANGES' : 'PUBLISH PACKAGE'}
                </button>


                ${
                    isEdit
                    ? `
                    <button
                        data-ts-csp-click="if(confirm('Are you sure you want to delete this package?')) window.deletePackage('${pkg.id}')"
                        style="
                            background:#e74c3c;
                            color:white;
                            flex:1;
                            border:none;
                            border-radius:8px;
                            cursor:pointer;
                            font-weight:bold;
                        "
                    >
                        🗑️ Delete
                    </button>
                    `
                    : ''
                }


                <button
                    data-ts-csp-click="window.showTab('packages')"
                    style="
                        background:#eee;
                        flex:1;
                        border:none;
                        border-radius:8px;
                        cursor:pointer;
                    "
                >
                    Cancel
                </button>

            </div>

        </div>
    `;

    // Live pricing helper for Agency package creation and editing.
    const agencyBasePriceInput = document.getElementById('p-agency-base-price');
    const agencyTokenPreview = document.getElementById('p-agency-token-preview');
    if (agencyBasePriceInput && agencyTokenPreview) {
        const updateAgencyTokenPreview = () => {
            const base = Number(agencyBasePriceInput.value);
            const token = Number.isFinite(base) && base > 0 ? Math.round(base * 0.15 * 100) / 100 : 0;
            const total = base > 0 ? base + token : 0;
            const format = value => '₹' + Number(value).toLocaleString('en-IN', {maximumFractionDigits:2});
            agencyTokenPreview.textContent = base > 0
                ? 'TourSetu token (15%): ' + format(token) + ' · Customer total: ' + format(total)
                : 'TourSetu token (15%): — · Customer total: —';
        };
        agencyBasePriceInput.addEventListener('input', updateAgencyTokenPreview);
        updateAgencyTokenPreview();
    }

    // Bind an external-JS change listener (CSP-safe) and populate immediately
    // after rendering. This runs for both Create and Edit modal openings.
    const pickupStateSelect = document.getElementById('p-state');
    if (pickupStateSelect) {
        if (window.__toursetuAgencyPackageStateChangeHandler) {
            pickupStateSelect.removeEventListener('change', window.__toursetuAgencyPackageStateChangeHandler);
        }
        window.__toursetuAgencyPackageStateChangeHandler = () => window.updateCities();
        pickupStateSelect.addEventListener('change', window.__toursetuAgencyPackageStateChangeHandler);
    }

    const customSeatContainer = document.getElementById('agency-custom-seat-options');
    const addCustomSeatButton = document.getElementById('add-custom-seat-option');
    if (customSeatContainer && addCustomSeatButton) {
        const addCustomSeatRow = (type = 'tempo', seats = '', rate = '', max = 1) => {
            const row = document.createElement('div'); row.className='agency-custom-seat-row'; row.dataset.customSeatRow='1';
            row.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:center;padding:10px;background:#f4f8ff;border:1px solid #d7e5fb;border-radius:9px;margin:8px 0;';
            const select=document.createElement('select');select.className='v-custom-type';select.setAttribute('aria-label','Vehicle type');
            [['tempo','Tempo Traveler'],['bus','Bus']].forEach(([value,label])=>{const option=document.createElement('option');option.value=value;option.textContent=label;select.appendChild(option);});select.value=type;
            const makeInput=(cls,placeholder,label,value,min,maxValue)=>{const input=document.createElement('input');input.type='number';input.className=cls;input.placeholder=placeholder;input.setAttribute('aria-label',label);input.min=String(min);input.max=String(maxValue);input.step=cls==='v-custom-rate'?'0.01':'1';input.value=value===''?'':String(value);input.style.cssText='width:100%;min-width:0;padding:8px;border:1px solid #cbd5e1;border-radius:6px;box-sizing:border-box;';return input;};
            const seatsInput=makeInput('v-custom-seats','Seats','Custom seat count',seats,1,100),rateInput=makeInput('v-custom-rate','Rate ₹','Vehicle rate',rate,0,100000000),maxInput=makeInput('v-custom-max','Max','Maximum units',max,1,99);
            const remove=document.createElement('button');remove.type='button';remove.dataset.removeCustomSeat='1';remove.textContent='Remove';remove.style.cssText='grid-column:1/-1;border:0;background:#fee2e2;color:#991b1b;border-radius:6px;padding:8px;cursor:pointer;';
            row.append(select,seatsInput,rateInput,maxInput,remove);customSeatContainer.appendChild(row);
        };
        addCustomSeatButton.addEventListener('click',()=>addCustomSeatRow());
        customSeatContainer.addEventListener('click',event=>{if(event.target.closest('[data-remove-custom-seat]'))event.target.closest('[data-custom-seat-row]')?.remove();});
        if (!customSeatContainer.children.length) addCustomSeatRow();
    }

    window.populateAgencyCities();
    // Reconcile after the modal's injected DOM has completed the current render frame.
    requestAnimationFrame(() => {
        if (document.getElementById('p-state') && document.getElementById('p-city')) {
            window.populateAgencyCities();
        }
    });
    const startingCitySelect = document.getElementById('p-city');
    if (startingCitySelect && savedStartingCity) {
        const savedCityOption = [...startingCitySelect.options].find(option =>
            normalizeMatchCity(option.value) === normalizeMatchCity(savedStartingCity)
        );
        if (savedCityOption) startingCitySelect.value = savedCityOption.value;
    }
};


// =========================================
// PROCESS SAVE
// Collects form data and updates/inserts
// into Supabase 'packages' table
// =========================================
window.processSave = async function(packageId = '') {
    const saveBtn = document.getElementById('save-btn');

    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerText = "Saving...";
    }

    try {
        const title = document.getElementById('p-title').value.trim();
        const city = document.getElementById('p-city').value;
        const desc = document.getElementById('p-desc').value.trim();
        const tourDaysInput = document.getElementById('p-tour-days');
        const tourDays = tourDaysInput ? parseInt(tourDaysInput.value, 10) : NaN;

        if (!title || !city) {
            alert("Please fill Package Title and Starting City.");
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerText = packageId ? 'SAVE CHANGES' : 'PUBLISH PACKAGE';
            }
            return;
        }

        if (!Number.isInteger(tourDays) || tourDays < 1 || tourDays > 365) {
            alert("Please enter a valid Tour Duration between 1 and 365 days.");
            if (tourDaysInput) tourDaysInput.focus();
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerText = packageId ? 'SAVE CHANGES' : 'PUBLISH PACKAGE';
            }
            return;
        }

        const agencyBasePriceInput = document.getElementById('p-agency-base-price');
        const agencyBasePrice = agencyBasePriceInput && agencyBasePriceInput.value !== ''
            ? Number(agencyBasePriceInput.value)
            : 0;
        if (!Number.isFinite(agencyBasePrice) || agencyBasePrice < 0 || (!packageId && agencyBasePrice <= 0)) {
            alert("Please enter a valid Agency package base price (₹) for new packages.");
            if (agencyBasePriceInput) agencyBasePriceInput.focus();
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerText = packageId ? 'SAVE CHANGES' : 'PUBLISH PACKAGE';
            }
            return;
        }

        const pickupRateInput = document.getElementById('p-pickup-km-rate');
        const pickupKmRate = pickupRateInput && pickupRateInput.value !== ''
            ? parseFloat(pickupRateInput.value)
            : 0;

        if (!Number.isFinite(pickupKmRate) || pickupKmRate < 0) {
            alert("Please enter a valid pickup distance rate (₹/km).");
            if (pickupRateInput) pickupRateInput.focus();
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerText = packageId ? 'SAVE CHANGES' : 'PUBLISH PACKAGE';
            }
            return;
        }

        const selectedDests = [];
        document.querySelectorAll('.d-check:checked').forEach(cb => {
            selectedDests.push(cb.value);
        });

        if (selectedDests.length === 0) {
            alert("Please select at least one destination.");
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerText = packageId ? 'SAVE CHANGES' : 'PUBLISH PACKAGE';
            }
            return;
        }

        const vehicles = [];
        document.querySelectorAll('.v-enable:checked').forEach(cb => {
            const vid = cb.getAttribute('data-id');
            const rateInput = document.querySelector(`.v-rate[data-id="${vid}"]`);
            const maxInput = document.querySelector(`.v-max[data-id="${vid}"]`);

            const vehicleDefinition = vehicleTypes.find(function(vehicle) {
                return vehicle.id === vid;
            });

            if (!vehicleDefinition) return;

            const rate = Math.max(0, Number.parseFloat(rateInput?.value) || 0);
            const maxCars = Math.max(1, Number.parseInt(maxInput?.value, 10) || 1);

            vehicles.push({
                id: vehicleDefinition.id,
                name: vehicleDefinition.name,
                rate: rate,
                max_cars: maxCars
            });
        });

        document.querySelectorAll('[data-custom-seat-row]').forEach((row, index) => {
            const type = row.querySelector('.v-custom-type')?.value === 'bus' ? 'bus' : 'tempo';
            const seatValue = row.querySelector('.v-custom-seats')?.value;
            const rateValue = row.querySelector('.v-custom-rate')?.value;
            const maxValue = row.querySelector('.v-custom-max')?.value;
            const hasAnyValue = String(seatValue || '').trim() !== '' || String(rateValue || '').trim() !== '';
            if (!hasAnyValue) return;
            const seats = Number.parseInt(seatValue, 10), rate = Number(rateValue), maxCars = Number.parseInt(maxValue, 10);
            if (!Number.isInteger(seats) || seats < 1 || seats > 100 || rateValue === '' || !Number.isFinite(rate) || rate < 0 || !Number.isInteger(maxCars) || maxCars < 1 || maxCars > 99) {
                throw new Error('Each custom option needs a seat count (1–100), a valid rate, and available units (1–99).');
            }
            const name = (type === 'bus' ? 'Bus' : 'Tempo Traveler') + ' (' + seats + ' Seater)';
            vehicles.push({ id: 'custom_' + type + '_' + seats + '_' + index, name, rate: Number(rate.toFixed(2)), max_cars: maxCars, custom_seat_option: true, custom_type: type, seat_count: seats });
        });

        // Use the same Supabase Auth session used by the rest of TourSetu.
        const client = getClient();

        if (!client) {
            throw new Error("Supabase client is not available. Please refresh and login again.");
        }

        const { data: { user }, error: authError } =
            await client.auth.getUser();

        if (authError) {
            console.error("Auth error while saving package:", authError);
            throw new Error("Your login session could not be verified. Please login again.");
        }

        if (!user) {
            throw new Error("Your login session has expired. Please login again.");
        }

        const role = await resolveTourSetuRole(user);
        if (role !== 'agency') {
            throw new Error("Only an agency account can create or edit packages.");
        }

        const startHour = document.getElementById('p-start-tour-hour')?.value || '';
        const startMinute = document.getElementById('p-start-tour-minute')?.value || '';
        const startPeriod = document.getElementById('p-start-tour-period')?.value || '';
        let startTourTiming = null;

        if (startHour || startMinute || startPeriod) {
            if (!startHour || startMinute === '' || !startPeriod) {
                alert("Please select the start tour hour, minutes, and AM/PM.");
                document.getElementById(!startHour ? 'p-start-tour-hour' : startMinute === '' ? 'p-start-tour-minute' : 'p-start-tour-period')?.focus();
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.innerText = packageId ? 'SAVE CHANGES' : 'PUBLISH PACKAGE';
                }
                return;
            }

            let hour24 = Number(startHour) % 12;
            if (startPeriod === 'PM') hour24 += 12;
            startTourTiming = `${String(hour24).padStart(2, '0')}:${startMinute}`;
        }

        const payload = {
            title,
            tour_days: tourDays,
            start_tour_timing: startTourTiming,
            starting_location: city,

            // Use the existing packages.destination column.
            // The database does not have a "destinations" column.
            destination: selectedDests,

            vehicles,
            description: desc,
            agency_id: user.id,

            // CUSTOMER PICKUP DISTANCE PRICING
            pickup_km_rate: Number(pickupKmRate.toFixed(2)),
            agency_base_price: agencyBasePrice > 0 ? Number(agencyBasePrice.toFixed(2)) : null
        };

        let resultError = null;

        if (packageId) {
            const { error } = await _supabase
                .from('packages')
                .update(payload)
                .eq('id', packageId)
                .eq('agency_id', user.id);

            resultError = error;
        } else {
            const { error } = await _supabase
                .from('packages')
                .insert([payload]);

            resultError = error;
        }

        if (resultError) {
            throw resultError;
        }

        alert(
            packageId
                ? "Package updated successfully!"
                : "Package published successfully!"
        );

        window.showTab('packages');

    } catch (err) {
        console.error("Save Error:", err);
        alert("Error saving package: " + err.message);
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerText = packageId
                ? 'SAVE CHANGES'
                : 'PUBLISH PACKAGE';
        }
    }
};

/* =========================================
   12. BOOKING RENDER LOGIC
   =========================================
 RENDER LOGIC (ENHANCED WITH DATE)
   ========================================= */
window.renderAgencyBookings = function(bookings) {
    const container = document.getElementById('main-content');
    if (!container) return;

    if (!bookings || bookings.length === 0) {
        container.innerHTML = `
            <h3>Booking Requests</h3>
            <div style="text-align:center; padding:50px; color:#666; background:white; border-radius:12px; border:1px solid #ddd;">
                <p>No New or Old Booking Requests Found.</p>
                <p style="font-size:11px; color:#999;">Database column: <b>agency_id</b></p>
            </div>`;
        return;
    }

    const html = bookings.map(b => {
        const e = window.TourSetuDOM.escapeHTML;
        const a = window.TourSetuDOM.escapeAttribute;
        const isCancelled = b.status === 'cancelled';
        const isApprovedOrConfirmed = b.status === 'confirmed' || b.status === 'approved';
        const statusColor = isCancelled ? '#e74c3c' : (isApprovedOrConfirmed ? '#2ecc71' : '#f39c12');
        
        // Formatting the date to be more readable (e.g., "15 April 2026")
        const travelDate = b.travel_date ? new Date(b.travel_date).toLocaleDateString('en-GB', {
            day: 'numeric', month: 'long', year: 'numeric'
        }) : 'Not Selected';

        const policyTag = b.constant_9_percent_policy ? 
            `<div style="background:#d1f2eb; color:#16a085; padding:5px 12px; border-radius:20px; font-size:11px; font-weight:bold;">🛡️ 15% Commission Policy Verified</div>` : 
            `<div style="background:#eee; color:#777; padding:5px 12px; border-radius:20px; font-size:11px;">Standard Policy</div>`;

        // Problem 1 Fix: Dynamically track quantities using precise database columns
        let trekkingDetailsHtml = '';
        
        // 1. Kedarnath Details Rendering
        if (b.keda_ghoda_qty > 0 || b.keda_dandi_qty > 0 || b.keda_kandi_qty > 0 || b.keda_pitthu_qty > 0) {
            trekkingDetailsHtml += `
                <div style="grid-column: span 2; background: #fffcf0; padding: 8px 12px; border-radius: 8px; border: 1px dashed #f39c12; margin-top: 5px;">
                    <span style="font-weight:bold; color:#e67e22;">🏔️ Trekking with Kedarnath:</span>
                    <span style="font-size:12px; color:#555; margin-left:5px;">
                        ${b.keda_ghoda_qty ? `🐴 Ghoda: ${b.keda_ghoda_qty}x ` : ''}
                        ${b.keda_dandi_qty ? `🪑 Dandi: ${b.keda_dandi_qty}x ` : ''}
                        ${b.keda_kandi_qty ? `🎒 Kandi: ${b.keda_kandi_qty}x ` : ''}
                        ${b.keda_pitthu_qty ? `👤 Pitthu: ${b.keda_pitthu_qty}x ` : ''}
                    </span>
                </div>`;
        }

        // 2. Vaishno Devi Details Rendering (Using exact vaishno_*_price columns)
        if (b.vaishno_ghoda_price > 0 || b.vaishno_dandi_price > 0 || b.vaishno_pitthu_price > 0) {
            trekkingDetailsHtml += `
                <div style="grid-column: span 2; background: #f0faff; padding: 8px 12px; border-radius: 8px; border: 1px dashed #2980b9; margin-top: 5px;">
                    <span style="font-weight:bold; color:#2980b9;">🏔️ Trekking with Vaishno Devi:</span>
                    <span style="font-size:12px; color:#555; margin-left:5px;">
                        ${b.vaishno_ghoda_price ? `🐴 Ghoda: ${b.vaishno_ghoda_price}x ` : ''}
                        ${b.vaishno_dandi_price ? `🪑 Dandi/Palki: ${b.vaishno_dandi_price}x ` : ''}
                        ${b.vaishno_pitthu_price ? `👤 Pitthu: ${b.vaishno_pitthu_price}x ` : ''}
                    </span>
                </div>`;
        }

        return `
        <div class="card" style="border-left: 6px solid ${statusColor}; margin-bottom:15px; background:white; padding:20px; border-radius:12px; box-shadow:0 4px 10px rgba(0,0,0,0.05); opacity: ${isCancelled ? '0.75' : '1'}">
            <div style="display:flex; justify-content:space-between; align-items:start;">
                <div>
                    <h4 style="margin:0 0 5px 0; color:#333;">${window.TourSetuDOM.escapeHTML(b.package_title || 'Package Booking')}</h4>
                    <p style="font-size:11px; color:#888; margin:0;">Request ID: ${window.TourSetuDOM.escapeHTML(b.id)}</p>
                </div>
                ${policyTag}
            </div>
            
            <hr style="border:0; border-top:1px solid #eee; margin:15px 0;">
            
            <div style="background: #f0f7ff; padding: 10px; border-radius: 8px; margin-bottom: 15px; border: 1px solid #d0e1f9; display: flex; align-items: center; gap: 10px;">
                <span style="font-size: 20px;">📅</span>
                <div>
                    <small style="color: #576574; font-weight: bold; display: block; font-size: 10px; text-transform: uppercase;">Tour Starting Date</small>
                    <span style="font-size: 16px; color: #2c3e50; font-weight: 800;">${travelDate}</span>
                </div>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:13px; color:#444;">
                <div>👤 <b>Customer:</b> ${window.TourSetuDOM.escapeHTML(b.customer_email)}</div>
                <div>📞 <b>Contact:</b> ${window.TourSetuDOM.escapeHTML(b.customer_phone)}</div>
                <div>🚗 <b>Vehicle:</b> ${window.TourSetuDOM.escapeHTML(b.selected_vehicle || b.selected_vehicles || 'None')}</div>
                <div>💰 <b>Total:</b> ₹${window.TourSetuDOM.escapeHTML(b.total_price)}</div>
                <div style="grid-column: span 2;">📍 <b>Pickup Address:</b> ${window.TourSetuDOM.escapeHTML(b.customer_address || 'N/A')}</div>
                ${trekkingDetailsHtml}
            </div>

            ${isCancelled ? `
                <div style="margin-top:15px; padding:12px; background:#fdedec; color:#c0392b; border-radius:8px; text-align:center; font-weight:bold; border: 1px solid #fadbd8;">
                    ⚠️ CANCELLATION: Customer has cancelled this request.
                </div>
            ` : (isApprovedOrConfirmed ? `
                <div style="margin-top:15px; padding:12px; background:#e8f8f5; color:#2ecc71; border-radius:8px; text-align:center; font-weight:bold; border: 1px solid #d1f2eb;">
                    ✅ APPROVED: This request is accepted and sent for customer payment.
                </div>
            ` : `
                <div style="margin-top:15px; display:flex; gap:10px;">
                    <button data-ts-csp-click="window.updateBookingStatus('${a(b.id)}', 'approved')" style="background:#2ecc71; color:white; border:none; padding:10px; border-radius:8px; font-weight:bold; cursor:pointer; flex:1;">Accept Request</button>
                    <button data-ts-csp-click="window.updateBookingStatus('${a(b.id)}', 'rejected')" style="background:#f4f4f4; color:#666; border:none; padding:10px; border-radius:8px; font-weight:bold; cursor:pointer; flex:1;">Decline</button>
                </div>
            `)}
        </div>`;
    }).join('');

    container.innerHTML = `<h3 style="color:#ff9f43; margin-bottom:20px;">Booking Requests</h3>` + html;
};

/* =========================================
   13. DATA FETCHING (MATCHING agency_id)
   ========================================= */
window.loadAgencyDashboard = async function() {
    const container = document.getElementById('main-content');
    if (container) container.innerHTML = `<p style="text-align:center; padding:20px;">🔄 Syncing bookings...</p>`;

    try {
        const client = getClient();
        const { data: { user } } = await client.auth.getUser();
        
        if (user) {
            const { data: bookings, error } = await client
                .from('bookings')
                .select('*')
                .eq('agency_id', user.id) // Corrected column name
                .order('created_at', { ascending: false });

            if (error) throw error;
            window.renderAgencyBookings(bookings || []);
        }
    } catch (err) {
        console.error("Fetch Error:", err);
        if (container) container.innerHTML = `<div style="color:red; padding:20px;">Load Error: ${window.TourSetuDOM.escapeHTML(err?.message || 'Temporary loading error.')}</div>`;
    }
};
/* =========================================================================
   HOTEL PARTNER DASHBOARD & GROUND OPERATIONS SYSTEM
   ========================================================================= */

// Global State & Timers for Hotel Module
let activeQrScanner = null;
let realtimeSubscription = null;
let ackTimer = null;

/**
 * Main Entry Point for Hotel Partner Interface
 */
async function renderHotelDashboard(user) {
    const app = document.getElementById('app');
    app.style.maxWidth = "100%";
    window.mountDashboardUtilityMenu('hotel');

    app.innerHTML = `
        <div class="hotel-dashboard-shell" style="display:flex; min-height:100vh; background:#f4f6f9; font-family:'Inter', sans-serif; margin:-20px;">
            <!-- Hotel Sidebar Navigation -->
            <div style="width:280px; background:linear-gradient(180deg,#17212b 0%,#1e272e 55%,#202b35 100%); color:white; padding:25px 20px; flex-shrink:0; display:flex; flex-direction:column; justify-content:space-between; box-shadow:8px 0 30px rgba(15,23,42,.10);">
                <div>
                    <div style="display:flex; align-items:center; gap:10px; margin-bottom:30px;">
                        <span style="font-size:28px;">🏔️</span>
                        <div>
                            <h3 style="margin:0; color:#ff9f43; font-size:18px;">TourSetu Hotel</h3>
                            <small style="color:#a4b0be; font-size:11px;">Char Dham Ground Ops Desk</small>
                        </div>
                    </div>
                    
                    <nav style="display:flex; flex-direction:column; gap:8px;">
                        <div data-ts-csp-click="window.showHotelTab('overview')" class="hotel-nav-btn" id="nav-overview" style="padding:14px; cursor:pointer; border-radius:10px; background:#2c3e50; font-weight:600; display:flex; align-items:center; gap:10px;">
                            <span>📊</span> Dashboard
                        </div>
                        <div data-ts-csp-click="showHotelTab('inventory')" class="hotel-nav-btn" id="nav-inventory" style="padding:14px; cursor:pointer; border-radius:10px; font-weight:600; display:flex; align-items:center; gap:10px;">
                            <span>🏨</span> Room Inventory & Lock
                        </div>
                       <div
    data-ts-csp-click="openHotelBookingRequestSection()"
    class="hotel-nav-btn"
    id="nav-booking-request"
    style="
        padding:14px;
        cursor:pointer;
        border-radius:10px;
        font-weight:600;
        display:flex;
        align-items:center;
        gap:10px;
    "
>
    <span>📋</span> Booking Request
</div>
                        <div data-ts-csp-click="window.showHotelTab('bookings')" class="hotel-nav-btn" id="nav-bookings" style="padding:14px; cursor:pointer; border-radius:10px; font-weight:600; display:flex; align-items:center; gap:10px;">
                            <span>📋</span> Arrivals & Payouts
                        </div>
                        <div data-ts-csp-click="showHotelTab('landslide')" class="hotel-nav-btn" id="nav-landslide" style="padding:14px; cursor:pointer; border-radius:10px; font-weight:600; display:flex; align-items:center; color:#ff7675; gap:10px;">
                            <span>⚠️</span> Landslide / Weather Policy
                        </div>
                    </nav>
                </div>

                <div style="border-top:1px solid #485460; padding-top:20px;">
                    <div style="font-size:12px; color:#a4b0be; margin-bottom:10px;">Property Status:</div>
                    <button id="stop-sell-btn" data-ts-csp-click="toggleStopSell('${user.id}')" style="width:100%; padding:10px; border-radius:8px; border:none; font-weight:bold; cursor:pointer; background:#2ecc71; color:white; margin-bottom:15px;">
                        🟢 Normal Selling Mode
                    </button>
                    <button data-ts-csp-click="window.confirmAndExecuteLogout()" style="width:100%; padding:11px; border-radius:10px; border:1px solid rgba(255,118,117,.55); background:rgba(255,118,117,.08); color:#ff7675; font-weight:900; cursor:pointer;">
                        🚪 Logout Desk
                    </button>
                </div>
            </div>

            <!-- Main Content Display Area -->
            <div id="hotel-main-content" style="flex:1; padding:40px; overflow-y:auto; background:linear-gradient(180deg,#f8fafc 0%,#f1f5f9 100%);">
                <div style="text-align:center; padding:50px;">
                    <h3>Initializing Hotel Dashboard & Network Listener...</h3>
                </div>
            </div>
        </div>

        <!-- Check-in Verification Result Modal -->
        <div id="hotel-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.85); z-index:9999; justify-content:center; align-items:center; padding:20px;">
            <div id="hotel-modal-body" style="background:white; border-radius:16px; max-width:500px; width:100%; padding:30px; box-shadow:0 20px 40px rgba(0,0,0,0.4);"></div>
        </div>
    `;

    // Start non-blocking background services. A realtime/SMS helper failure
    // must never prevent the hotel dashboard itself from opening.
    try {
        if (typeof setupRealtimeBookingsSubscription === 'function') {
            setupRealtimeBookingsSubscription(user.id);
        }
    } catch (error) {
        console.warn('Hotel realtime listener could not start:', error);
    }

    try {
        if (typeof runInventoryHoldSweeper === 'function') {
            void runInventoryHoldSweeper().catch(error => {
                console.warn('Hotel inventory sweeper could not start:', error);
            });
        }
    } catch (error) {
        console.warn('Hotel inventory sweeper could not start:', error);
    }

    // Open the dashboard overview immediately after login. Do not leave the
    // initialization shell on screen if a background listener is unavailable.
    try {
        const openOverview = typeof window.showHotelTab === 'function'
            ? window.showHotelTab('overview')
            : (typeof showHotelTab === 'function' ? showHotelTab('overview') : Promise.resolve());

        await Promise.race([
            Promise.resolve(openOverview),
            new Promise((_, reject) => setTimeout(
                () => reject(new Error('Hotel dashboard overview loading timed out.')),
                10000
            ))
        ]);
    } catch (error) {
        console.error('Hotel dashboard overview could not open:', error);
        const container = document.getElementById('hotel-main-content');
        if (container) {
            container.innerHTML = `
                <div style="max-width:760px;margin:40px auto;background:#fff;border:1px solid #fed7aa;border-radius:16px;padding:28px;box-shadow:0 8px 24px rgba(15,23,42,.06);">
                    <div style="font-size:30px;margin-bottom:8px;">🏨</div>
                    <h2 style="margin:0 0 8px;color:#1f2937;">Hotel Dashboard is ready</h2>
                    <p style="margin:0 0 18px;color:#64748b;line-height:1.6;">Your login is successful, but the overview could not be loaded immediately. Your hotel data was not changed.</p>
                    <button type="button" data-ts-csp-click="window.showHotelTab('overview')" style="border:0;border-radius:9px;padding:10px 16px;background:#ff9f43;color:#fff;font-weight:800;cursor:pointer;">↻ Open Dashboard</button>
                </div>`;
        }
    }
}

/**
 * Dynamic Tab Switcher for Hotel Dashboard
 */
async function showHotelTab(tabName) {
    const client = getClient();
    let user = window.currentHotelDashboardUser || null;
    if (!user?.id) {
        const { data: authData } = await client.auth.getUser();
        user = authData?.user || null;
    }
    const container = document.getElementById('hotel-main-content');

    if (!container) return;
    if (!user?.id) {
        container.innerHTML = '<div style="padding:30px;background:#fff1f2;border:1px solid #fecdd3;border-radius:14px;color:#9f1239;"><b>Session expired.</b> Please login again.</div>';
        return;
    }

    // Stop camera active stream if navigating away from scan tab
    if (typeof activeQrScanner !== 'undefined' && activeQrScanner) {
        try { await activeQrScanner.stop(); } catch(e){}
        activeQrScanner = null;
    }

    // Update Sidebar Navigation UI Styles
    document.querySelectorAll('.hotel-nav-btn').forEach(btn => btn.style.background = 'transparent');
    const activeBtn = document.getElementById(`nav-${tabName}`);
    if (activeBtn) activeBtn.style.background = '#2c3e50';

    // Overview is the default landing tab. Replace the initialization shell
    // immediately so hotel partners never get stuck on a blank dashboard.
    if (tabName === 'overview') {
        try {
            const [{ data: hotel }, { data: rooms }, { data: requests }] = await Promise.all([
                client.from('hotels').select('hotel_name,hide_from_search').eq('owner_id', user.id).maybeSingle(),
                client.from('rooms').select('total_rooms,available_rooms').eq('hotel_id', user.id),
                client.from('hotel_requests').select('status').eq('hotel_id', user.id)
            ]);

            const safeRooms = Array.isArray(rooms) ? rooms : [];
            const safeRequests = Array.isArray(requests) ? requests : [];
            const totalRooms = safeRooms.reduce((sum, room) => sum + Math.max(0, Number(room?.total_rooms) || 0), 0);
            const availableRooms = safeRooms.reduce((sum, room) => sum + Math.max(0, Number(room?.available_rooms) || 0), 0);
            const pendingRequests = safeRequests.filter(request => request?.status === 'pending').length;
            const approvedRequests = safeRequests.filter(request => request?.status === 'approved').length;

            container.replaceChildren();

            const heading = document.createElement('div');
            heading.style.cssText = 'margin-bottom:24px;';
            const eyebrow = document.createElement('div');
            eyebrow.textContent = 'HOTEL PARTNER DASHBOARD';
            eyebrow.style.cssText = 'font-size:12px;font-weight:900;letter-spacing:.08em;color:#ff9f43;text-transform:uppercase;';
            const title = document.createElement('h2');
            title.textContent = hotel?.hotel_name ? `Welcome back, ${hotel.hotel_name} 👋` : 'Welcome to your Hotel Dashboard 👋';
            title.style.cssText = 'margin:5px 0;color:#1e293b;font-size:28px;';
            const subtitle = document.createElement('p');
            subtitle.textContent = hotel
                ? 'Manage rooms, booking requests, arrivals and property status from one place.'
                : 'Complete your hotel property setup to start receiving room requests.';
            subtitle.style.cssText = 'margin:0;color:#64748b;font-size:14px;';
            heading.append(eyebrow, title, subtitle);
            container.appendChild(heading);

            const grid = document.createElement('div');
            grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;';

            const cards = [
                ['ROOM AVAILABILITY', `${availableRooms} / ${totalRooms}`, availableRooms > 0 ? '🟢 Rooms available' : '🔴 No rooms available'],
                ['PENDING REQUESTS', String(pendingRequests), 'Requests awaiting action'],
                ['APPROVED REQUESTS', String(approvedRequests), 'Approved booking requests'],
                ['PROPERTY STATUS', hotel ? (hotel.hide_from_search ? 'Hidden' : 'Active') : 'Setup required', hotel?.hide_from_search ? 'Not visible in search' : hotel ? 'Visible to customers and agencies' : 'Add property details first']
            ];

            cards.forEach(([label, value, detail]) => {
                const card = document.createElement('div');
                card.style.cssText = 'background:#fff;padding:20px;border-radius:14px;border:1px solid #e2e8f0;box-shadow:0 8px 24px rgba(15,23,42,.06);';
                const labelEl = document.createElement('small');
                labelEl.textContent = label;
                labelEl.style.cssText = 'color:#64748b;font-weight:900;';
                const valueEl = document.createElement('h3');
                valueEl.textContent = value;
                valueEl.style.cssText = 'margin:9px 0 5px;color:#1e293b;font-size:22px;';
                const detailEl = document.createElement('span');
                detailEl.textContent = detail;
                detailEl.style.cssText = 'font-size:12px;color:#64748b;font-weight:700;';
                card.append(labelEl, valueEl, detailEl);
                grid.appendChild(card);
            });

            container.appendChild(grid);
        } catch (error) {
            console.error('Hotel dashboard overview error:', error);
            container.replaceChildren();
            const errorBox = document.createElement('div');
            errorBox.style.cssText = 'padding:24px;background:#fff7ed;border:1px solid #fed7aa;border-radius:14px;color:#9a3412;';
            errorBox.textContent = 'We could not load the hotel overview right now. Please refresh and try again.';
            container.appendChild(errorBox);
        }
    } else if (tabName === 'checkin') {
        renderCheckinDesk(container, user);
    } else if (tabName === 'inventory') {
        renderInventoryManager(container, user);
    } else if (tabName === 'bookings') {
        renderArrivalsAndPayouts(container, user);
    } else if (tabName === 'landslide') {
        renderLandslideDisputeDesk(container, user);
    }
}
window.showHotelTab = showHotelTab;
window.renderArrivalsAndPayouts = renderArrivalsAndPayouts;

/* ============================================================
   🏨 CUSTOMER HOTEL BOOKING - OWNER APPROVAL
   ============================================================ */

window.approveCustomerHotelBooking = async function(bookingId) {

    const paymentNumber = prompt(
        "Optional: Enter a payment collection / UPI number. Leave blank if not applicable."
    );
    if (paymentNumber === null) return;

    const paymentInstructions = prompt(
        "Optional: Enter manual payment instructions. Leave blank if not applicable."
    );
    if (paymentInstructions === null) return;

    const client = getClient();

    try {

        const { data: { user } } =
            await client.auth.getUser();

        if (!user) {
            alert("Hotel owner session expired.");
            return;
        }

        const { data: ownerProfile, error: profileError } = await client
            .from('profiles').select('phone').eq('id', user.id).maybeSingle();
        if (profileError) throw profileError;
        const ownerPhone = window.prompt(
            'Enter your hotel contact number. This will be shared with the customer only after approval:',
            ownerProfile?.phone || ''
        );
        if (ownerPhone === null) return;
        const ownerPhoneDigits = String(ownerPhone).replace(/\D/g, '');
        if (ownerPhoneDigits.length < 8 || ownerPhoneDigits.length > 15) {
            alert('Please enter a valid hotel contact number (8–15 digits).');
            return;
        }

        const { error } = await client.rpc('approve_hotel_booking_with_contact', {
            p_booking_id: bookingId,
            p_owner_phone: String(ownerPhone).trim(),
            p_payment_contact_number: paymentNumber.trim(),
            p_payment_instructions: paymentInstructions.trim()
        });

        if (error) throw error;
        await window.sendTourSetuBookingDecisionNotification(bookingId, 'hotel');

        alert(
            "✅ Request approved successfully.\n\n" +
            "Payment instructions have been sent to the customer."
        );

        await renderArrivalsAndPayouts(
            document.getElementById('hotel-main-content'),
            user
        );

    } catch (err) {

        console.error(
            "Customer Hotel Approval Error:",
            err
        );

        alert(
            "Approval failed: " +
            err.message
        );
    }
};


/* ============================================================
   🏨 CUSTOMER HOTEL BOOKING - OWNER DENIAL
   ============================================================ */

window.denyCustomerHotelBooking = async function(bookingId) {

    const reason = prompt(
        "Enter the reason for denying this hotel request:"
    );

    if (!reason || !reason.trim()) {
        alert("Please provide a denial reason.");
        return;
    }

    const client = getClient();

    try {

        const { data: { user } } =
            await client.auth.getUser();

        if (!user) {
            alert("Hotel owner session expired.");
            return;
        }

        const denialMessage =
            "The hotel owner has declined this booking request.\n\n" +
            "Reason: " +
            reason.trim();

        const { error } = await client
            .from('hotel_bookings')
            .update({
                booking_status: 'denied',
                payment_status: 'unpaid',

                owner_message:
                    denialMessage,

                cancellation_reason:
                    reason.trim(),

                denied_at:
                    new Date().toISOString(),

                payment_contact_number: null,
                payment_instructions: null
            })
            .eq('id', bookingId);

        if (error) throw error;
        void window.sendTourSetuBookingDecisionNotification(bookingId, 'hotel');

        alert(
            "❌ Request denied.\n\n" +
            "The customer has been notified."
        );

        await renderArrivalsAndPayouts(
            document.getElementById('hotel-main-content'),
            user
        );

    } catch (err) {

        console.error(
            "Customer Hotel Denial Error:",
            err
        );

        alert(
            "Denial failed: " +
            err.message
        );
    }
};
/* ============================================================
   🏨 AGENCY HOTEL REQUEST - OWNER APPROVAL / DENIAL
   ============================================================ */

window.processAgencyHotelRequestFromArrivals = async function(
    requestId,
    action
) {

    const client = getClient();

    try {

        if (action === 'approve') {

            const paymentDetails = prompt(
                "Enter payment collection number / UPI details:\n\n" +
                "Example: 9876543210 / hotelpay@upi"
            );

            if (!paymentDetails || !paymentDetails.trim()) {
                alert("Payment details are required.");
                return;
            }

            const { error } = await client
                .from('hotel_requests')
                .update({
                    status: 'approved',
                    payment_details:
                        paymentDetails.trim()
                })
                .eq('request_id', requestId);

            if (error) throw error;

            alert(
                "✅ Agency hotel request approved.\n\n" +
                "Payment information has been shared with the requester."
            );

        } else {

            const reason = prompt(
                "Enter the reason for denying this agency hotel request:"
            );

            if (!reason || !reason.trim()) {
                alert("Please provide a denial reason.");
                return;
            }

            const { error } = await client
                .from('hotel_requests')
                .update({
                    status: 'denied',
                    cancellation_reason:
                        reason.trim()
                })
                .eq('request_id', requestId);

            if (error) throw error;

            alert(
                "❌ Agency hotel request denied.\n\n" +
                "The requester has been notified."
            );
        }

        const { data: { user } } =
            await client.auth.getUser();

        if (user) {

            await renderArrivalsAndPayouts(
                document.getElementById('hotel-main-content'),
                user
            );

        }

    } catch (err) {

        console.error(
            "Agency Hotel Request Action Error:",
            err
        );

        alert(
            "Request action failed: " +
            err.message
        );
    }
};
/* =========================================================================
   FEATURE 1: SCAN & VERIFY GUEST CHECK-IN DESK (QR + 4-DIGIT OTP)
   ========================================================================= */

function renderCheckinDesk(container, user) {
    container.innerHTML = `
        <div style="max-width:900px; margin:auto;">
            <div style="margin-bottom:25px;">
                <h1 style="margin:0; color:#1e272e; font-size:26px;">📲 Reception Check-in Desk</h1>
                <p style="color:#7f8c8d; margin-top:5px;">Verify Char Dham Yatra Booking Pass via dynamic QR scanner or 4-digit OTP code.</p>
            </div>

            <div style="display:grid; grid-template-columns: 1fr 1fr; gap:25px;">
                <!-- Mode A: Camera QR Code Scanner -->
                <div style="background:white; padding:25px; border-radius:16px; border:1px solid #e1e8ed; box-shadow:0 4px 12px rgba(0,0,0,0.03);">
                    <h3 style="margin-top:0; color:#2c3e50; display:flex; align-items:center; gap:8px;">
                        <span>📷</span> Scan Dynamic QR Pass
                    </h3>
                    <div id="qr-reader-box" style="width:100%; height:260px; background:#000; border-radius:12px; overflow:hidden; position:relative; display:flex; align-items:center; justify-content:center; color:white;">
                        <button id="start-cam-btn" data-ts-csp-click="startCameraScanner()" style="background:#ff9f43; color:white; border:none; padding:12px 24px; border-radius:8px; font-weight:bold; cursor:pointer;">
                            Activate Camera
                        </button>
                    </div>
                    <small style="color:#95a5a6; display:block; margin-top:10px; text-align:center;">Point camera at guest's Booking Pass QR Code</small>
                </div>

                <!-- Mode B: 4-Digit OTP Manual Entry -->
                <div style="background:white; padding:25px; border-radius:16px; border:1px solid #e1e8ed; box-shadow:0 4px 12px rgba(0,0,0,0.03); display:flex; flex-direction:column; justify-content:space-between;">
                    <div>
                        <h3 style="margin-top:0; color:#2c3e50; display:flex; align-items:center; gap:8px;">
                            <span>🔢</span> Manual 4-Digit OTP Check-in
                        </h3>
                        <p style="font-size:13px; color:#7f8c8d;">If guest's mobile screen is damaged or offline, enter the 4-digit check-in OTP generated on their Booking Pass.</p>
                        
                        <div style="margin:25px 0; text-align:center;">
                            <input type="text" id="manual-otp-input" maxlength="4" placeholder="0 0 0 0" 
                                   style="width:80%; letter-spacing:15px; font-size:32px; font-weight:bold; text-align:center; padding:15px; border:2px solid #3498db; border-radius:12px; outline:none; background:#f8fbfe;">
                        </div>
                    </div>

                    <button data-ts-csp-click="verifyCheckinByOtp()" style="background:#2ecc71; color:white; border:none; width:100%; padding:16px; border-radius:10px; font-size:16px; font-weight:bold; cursor:pointer; transition:0.3s;">
                        VERIFY & CHECK-IN GUEST
                    </button>
                </div>
            </div>

            <!-- Realtime Quick Verification Status Banner -->
            <div id="verification-status-banner" style="margin-top:25px;"></div>
        </div>
    `;
}

/**
 * Camera Scanner Engine using Html5Qrcode
 */
async function startCameraScanner() {
    const box = document.getElementById('qr-reader-box');
    box.innerHTML = `<div id="reader" style="width:100%; height:100%;"></div>`;

    if (typeof Html5Qrcode === "undefined") {
        alert("Loading Camera Engine... Please check internet connection or retry.");
        return;
    }

    activeQrScanner = new Html5Qrcode("reader");
    try {
        await activeQrScanner.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: { width: 200, height: 200 } },
            (decodedText) => {
                // QR Decoded Payload structure: {"booking_id": "UUID", "checkin_otp": "1234"}
                try {
                    const parsed = JSON.parse(decodedText);
                    if (parsed.booking_id && parsed.checkin_otp) {
                        executeCheckInVerification(parsed.booking_id, parsed.checkin_otp);
                    } else {
                        executeCheckInVerification(decodedText.trim(), null);
                    }
                } catch(e) {
                    executeCheckInVerification(decodedText.trim(), null);
                }
            },
            (errorMessage) => { /* scanning ... */ }
        );
    } catch(err) {
        box.innerHTML = `<div style="padding:20px; text-align:center; color:#e74c3c;">Camera Access Denied or Unavailable: ${window.TourSetuDOM.escapeHTML(err?.message || 'Camera unavailable.')}</div>`;
    }
}

/**
 * Manual OTP Verification Trigger
 */
function verifyCheckinByOtp() {
    const otp = document.getElementById('manual-otp-input').value.trim();
    if (otp.length !== 4 || isNaN(otp)) {
        alert("⚠️ Please enter a valid 4-digit numerical check-in OTP.");
        return;
    }
    executeCheckInVerification(null, otp);
}

/**
 * Core Verification Logic: Matches OTP/QR with Supabase DB & Releases Payout
 */
async function executeCheckInVerification(bookingId, checkinOtp) {
    const client = getClient();
    const { data: { user } } = await client.auth.getUser();
    const modal = document.getElementById('hotel-modal');
    const modalBody = document.getElementById('hotel-modal-body');

    modal.style.display = 'flex';
    modalBody.innerHTML = `<div style="text-align:center; padding:30px;"><h2>⏳ Verifying Booking Pass...</h2></div>`;

    try {
        let query = client.from('bookings').select('*').eq('hotel_id', user.id);

        if (bookingId && checkinOtp) {
            query = query.eq('booking_id', bookingId).eq('checkin_otp', checkinOtp);
        } else if (bookingId) {
            query = query.eq('booking_id', bookingId);
        } else if (checkinOtp) {
            query = query.eq('checkin_otp', checkinOtp);
        }

        const { data, error } = await query;

        if (error || !data || data.length === 0) {
            modalBody.innerHTML = `
                <div style="text-align:center;">
                    <div style="font-size:50px; color:#e74c3c;">❌</div>
                    <h2 style="color:#e74c3c; margin-top:10px;">Verification Failed</h2>
                    <p style="color:#636e72;">No active booking found matching this QR code or 4-digit OTP for your hotel property.</p>
                    <button data-ts-csp-click="document.getElementById('hotel-modal').style.display='none'" style="background:#dfe6e9; color:#2d3436; padding:12px 25px; border:none; border-radius:8px; font-weight:bold; cursor:pointer; margin-top:15px;">Close & Retry</button>
                </div>
            `;
            return;
        }

        const booking = data[0];

        // Validation Checks
        if (booking.status === 'checked_in') {
            modalBody.innerHTML = `
                <div style="text-align:center;">
                    <div style="font-size:50px; color:#f39c12;">⚠️</div>
                    <h2 style="color:#f39c12; margin-top:10px;">Already Checked-In</h2>
                    <p style="color:#636e72;">Guest <b>${window.TourSetuDOM.escapeHTML(booking.customer_email || 'Traveler')}</b> checked in on ${new Date(booking.updated_at).toLocaleString()}.</p>
                    <button data-ts-csp-click="document.getElementById('hotel-modal').style.display='none'" style="background:#dfe6e9; color:#2d3436; padding:12px 25px; border:none; border-radius:8px; font-weight:bold; cursor:pointer; margin-top:15px;">Close</button>
                </div>
            `;
            return;
        }

        if (booking.status !== 'paid') {
            modalBody.innerHTML = `
                <div style="text-align:center;">
                    <div style="font-size:50px; color:#e74c3c;">⛔</div>
                    <h2 style="color:#e74c3c; margin-top:10px;">Unpaid / Held Booking</h2>
                    <p style="color:#636e72;">Booking Status is <b>${window.TourSetuDOM.escapeHTML(String(booking.status || '').toUpperCase())}</b>. Check-in cannot be verified until booking status is PAID.</p>
                    <button data-ts-csp-click="document.getElementById('hotel-modal').style.display='none'" style="background:#dfe6e9; color:#2d3436; padding:12px 25px; border:none; border-radius:8px; font-weight:bold; cursor:pointer; margin-top:15px;">Close</button>
                </div>
            `;
            return;
        }

        // UPDATE BOOKING TO CHECKED_IN & RELEASE PAYOUT
        const payoutAmount = (parseFloat(booking.total_price) || 0) * 0.90; // 90% payout after 10% platform fee

        const { error: updateErr } = await client
            .from('bookings')
            .update({ 
                status: 'checked_in', 
                payout_released: true, 
                payout_amount: payoutAmount,
                checked_in_at: new Date().toISOString()
            })
            .eq('booking_id', booking.booking_id);

        if (updateErr) throw updateErr;

        modalBody.innerHTML = `
            <div style="text-align:center;">
                <div style="font-size:60px; color:#2ecc71;">✅</div>
                <h2 style="color:#2ecc71; margin:10px 0 5px 0;">Check-in Successful!</h2>
                <p style="color:#2d3436; font-size:16px; margin-bottom:15px;">Welcome Guest: <b>${window.TourSetuDOM.escapeHTML(booking.customer_email)}</b></p>

                <div style="background:#f8f9fa; padding:15px; border-radius:10px; text-align:left; font-size:13px; line-height:1.6; margin-bottom:20px;">
                    <div>🆔 <b>Booking ID:</b> ${window.TourSetuDOM.escapeHTML(booking.booking_id)}</div>
                    <div>🛌 <b>Room Type:</b> ${window.TourSetuDOM.escapeHTML(booking.room_type || 'Standard Deluxe')}</div>
                    <div>⏳ <b>Duration:</b> ${booking.duration_days || 1} Night(s)</div>
                    <div>💰 <b>Commission Payout:</b> <span style="color:#2ecc71; font-weight:bold;">₹${payoutAmount.toLocaleString('en-IN')} (Released)</span></div>
                </div>

                <button data-ts-csp-click="document.getElementById('hotel-modal').style.display='none'; showHotelTab('checkin');" style="background:#2ecc71; color:white; padding:12px 30px; border:none; border-radius:8px; font-weight:bold; cursor:pointer; font-size:15px;">
                    DONE & CONTINUE
                </button>
            </div>
        `;

    } catch(err) {
        modalBody.innerHTML = `<div style="color:red; text-align:center;">Error verifying check-in: ${window.TourSetuDOM.escapeHTML(err?.message || 'Verification failed.')}</div>`;
    }
}

/* =========================================================================
   FEATURE 1 & 5: DYNAMIC INVENTORY HOLD SWEEPER & ROOM MANAGER
   ========================================================================= */

function renderInventoryManager(container, user) {
    container.innerHTML = `
        <div style="max-width:900px; margin:auto;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:25px;">
                <div>
                    <h1 style="margin:0; color:#1e272e;">🏨 Dynamic Room Inventory & Holds</h1>
                    <p style="color:#7f8c8d; margin-top:5px;">Manage total available rooms and view active 15-minute temporary inventory holds.</p>
                </div>
                <button data-ts-csp-click="showHotelTab('inventory')" style="background:#3498db; color:white; border:none; padding:10px 18px; border-radius:8px; font-weight:bold; cursor:pointer;">
                    🔄 Refresh Inventory
                </button>
            </div>

            <div id="inventory-card-area">Loading Inventory Details...</div>
        </div>
    `;
    fetchAndRenderHotelInventory(user.id);
}

async function fetchAndRenderHotelInventory(hotelId) {
    const area = document.getElementById('inventory-card-area');
    const client = getClient();

    // Fetch Hotel details & Active Holds
    const { data: hotel } = await client.from('hotels').select('hotel_id,hotel_name,total_rooms,available_rooms,city,address,room_image,status,hide_from_search').eq('hotel_id', hotelId).single();
    const { data: activeHolds } = await client
        .from('bookings')
        .select('*')
        .eq('hotel_id', hotelId)
        .eq('status', 'held')
        .gt('hold_expires_at', new Date().toISOString());

    const totalRooms = hotel?.total_rooms || 10;
    const availableRooms = hotel?.available_rooms || 10;
    const holdCount = activeHolds ? activeHolds.length : 0;

    area.innerHTML = `
        <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:20px; margin-bottom:30px;">
            <div style="background:white; padding:20px; border-radius:12px; border-left:5px solid #2ecc71; box-shadow:0 4px 10px rgba(0,0,0,0.03);">
                <small style="color:#7f8c8d; font-weight:bold;">AVAILABLE ROOMS</small>
                <h2 style="margin:10px 0 0 0; font-size:32px; color:#2ecc71;">${Number(availableRooms)||0}</h2>
            </div>
            <div style="background:white; padding:20px; border-radius:12px; border-left:5px solid #e67e22; box-shadow:0 4px 10px rgba(0,0,0,0.03);">
                <small style="color:#7f8c8d; font-weight:bold;">TEMPORARY HOLDS (15-MIN)</small>
                <h2 style="margin:10px 0 0 0; font-size:32px; color:#e67e22;">${Number(holdCount)||0}</h2>
            </div>
            <div style="background:white; padding:20px; border-radius:12px; border-left:5px solid #3498db; box-shadow:0 4px 10px rgba(0,0,0,0.03);">
                <small style="color:#7f8c8d; font-weight:bold;">TOTAL PROPERTY CAPACITY</small>
                <h2 style="margin:10px 0 0 0; font-size:32px; color:#3498db;">${Number(totalRooms)||0}</h2>
            </div>
        </div>

        <div style="background:white; padding:25px; border-radius:16px; border:1px solid #e1e8ed;">
            <h3 style="margin-top:0; color:#2c3e50;">⏱️ Active Agency Inventory Holds</h3>
            ${holdCount === 0 ? `
                <p style="color:#95a5a6;">No temporary inventory holds active at the moment.</p>
            ` : `
                <table style="width:100%; border-collapse:collapse; text-align:left; font-size:14px;">
                    <thead>
                        <tr style="border-bottom:2px solid #eee; color:#7f8c8d;">
                            <th style="padding:10px;">Booking ID</th>
                            <th style="padding:10px;">Agency</th>
                            <th style="padding:10px;">Hold Expires In</th>
                            <th style="padding:10px;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${activeHolds.map(h => {
                            const expiresAt = new Date(h.hold_expires_at).getTime();
                            const now = new Date().getTime();
                            const diffMins = Math.max(0, Math.ceil((expiresAt - now) / 60000));
                            return `
                                <tr style="border-bottom:1px solid #f0f0f0;">
                                    <td style="padding:12px; font-weight:bold;">${window.TourSetuDOM.escapeHTML(h.booking_id)}</td>
                                    <td style="padding:12px;">${window.TourSetuDOM.escapeHTML(h.agency_id || 'Travel Agency')}</td>
                                    <td style="padding:12px; color:#e67e22; font-weight:bold;">⏳ ${diffMins} Minutes</td>
                                    <td style="padding:12px;"><span style="background:#fff4e6; color:#d35400; padding:4px 10px; border-radius:12px; font-weight:bold; font-size:11px;">HELD</span></td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            `}
        </div>
    `;
}

/**
 * Sweeper logic: Automatically releases rooms when hold_expires_at is passed
 */
async function runInventoryHoldSweeper() {
    const client = getClient();
    try {
        const nowIso = new Date().toISOString();
        
        // Find expired holds
        const { data: expiredBookings } = await client
            .from('bookings')
            .select('*')
            .eq('status', 'held')
            .lt('hold_expires_at', nowIso);

        if (expiredBookings && expiredBookings.length > 0) {
            for (let b of expiredBookings) {
                // Update booking status to cancelled/expired
                await client.from('bookings').update({ status: 'cancelled' }).eq('booking_id', b.booking_id);
                
                // Increment available_rooms in hotels table
                if (b.hotel_id) {
                    const { data: hotel } = await client.from('hotels').select('available_rooms').eq('id', b.hotel_id).single();
                    if (hotel) {
                        await client.from('hotels').update({ available_rooms: hotel.available_rooms + 1 }).eq('id', b.hotel_id);
                    }
                }
            }
        }
    } catch(e) {
        console.error("Sweeper Error:", e.message);
    }
}

/* =========================================================================
   FEATURE 2: CONTACT MASKING & ANTI-BYPASS SECURE RENDERER
   ========================================================================= */

/**
 * Helper function used by Agency Dashboard to mask hotel info before payment
 */
function renderHotelCardForAgency(hotel, bookingStatus) {
    const isPaid = bookingStatus === 'paid' || bookingStatus === 'checked_in';

    return `
        <div class="hotel-card" style="background:white; padding:20px; border-radius:12px; border:1px solid #e1e8ed; margin-bottom:15px;">
            <div style="display:flex; justify-content:space-between; align-items:start;">
                <div>
                    <h3 style="margin:0 0 5px 0; color:#2c3e50;">${hotel.name || 'Char Dham Partner Hotel'}</h3>
                    <p style="margin:0; font-size:13px; color:#e67e22; font-weight:bold;">
                        📍 Proximity: Near ${hotel.nearest_temple || 'Yamunotri Temple'} (${hotel.proximity_km || '1.5'} km away)
                    </p>
                </div>
                <span style="background:${isPaid ? '#2ecc71' : '#e67e22'}; color:white; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:bold;">
                    ${isPaid ? 'UNLOCKED' : 'PROTECTED'}
                </span>
            </div>

            <div style="margin-top:15px; padding:12px; border-radius:8px; background:${isPaid ? '#f0fff4' : '#f8f9fa'}; border:1px dashed ${isPaid ? '#2ecc71' : '#bdc3c7'};">
                ${isPaid ? `
                    <div style="font-size:13px; color:#27ae60; line-height:1.6;">
                        <div>📞 <b>Direct Phone:</b> ${hotel.phone || '+91 9876543210'}</div>
                        <div>✉️ <b>Email Desk:</b> ${hotel.email || 'reception@hotel.com'}</div>
                        <div>🏠 <b>Exact Address:</b> ${hotel.full_address || 'Main Temple Road, Barkot, Uttarakhand'}</div>
                    </div>
                ` : `
                    <div style="font-size:13px; color:#7f8c8d; text-align:center;">
                        <span>🔒 <b>Hotel Phone, Email & Street Address Masked</b></span><br>
                        <small>Anti-Bypass Protection: Direct contact details unlock automatically after Agency payment completion.</small>
                    </div>
                `}
            </div>
        </div>
    `;
}

/* =========================================================================
   FEATURE 3: NETWORK FALLBACK & MOUNTAIN OFFLINE SMS/WHATSAPP ALERTS
   ========================================================================= */

function setupRealtimeBookingsSubscription(hotelId) {
    const client = getClient();

    // Subscribe to new completed payments for this hotel
    realtimeSubscription = client
        .channel('hotel-payment-channel')
        .on(
            'postgres_changes',
            {
                event: 'UPDATE',
                schema: 'public',
                table: 'bookings',
                filter: `hotel_id=eq.${hotelId}`
            },
            (payload) => {
                if (payload.new && payload.new.status === 'paid') {
                    handleNewPaidBookingNotification(payload.new);
                }
            }
        )
        .subscribe();
}

/**
 * Handle WebPush Notification + 2-Minute Offline Alert Fallback
 */
function handleNewPaidBookingNotification(booking) {
    let acknowledged = false;

    // 1. Display Real-time Web Notification Banner on Hotel Screen
    const statusBanner = document.getElementById('verification-status-banner');
    if (statusBanner) {
        statusBanner.innerHTML = `
            <div style="background:#e8f8f5; border:2px solid #2ecc71; padding:20px; border-radius:12px; color:#27ae60;">
                <h3 style="margin:0 0 10px 0;">🔔 NEW PAID BOOKING RECEIVED!</h3>
                <p style="margin:0;">Booking ID: <b>${window.TourSetuDOM.escapeHTML(booking.booking_id)}</b> | Guest OTP: <b>${window.TourSetuDOM.escapeHTML(booking.checkin_otp)}</b></p>
                <button data-ts-csp-click="acknowledgeBookingAlert('${window.TourSetuDOM.escapeHTML(booking.booking_id)}')" style="background:#2ecc71; color:white; border:none; padding:10px 20px; border-radius:6px; font-weight:bold; cursor:pointer; margin-top:12px;">
                    ACKNOWLEDGE RECEIPT (Stop Fallback SMS)
                </button>
            </div>
        `;
    }

    // 2. Start 2-Minute Fallback Countdown Timer for Poor Mountain Connectivity
    if (ackTimer) clearTimeout(ackTimer);
    
    ackTimer = setTimeout(() => {
        if (!acknowledged) {
            triggerOfflineSmsWhatsAppAlert(booking);
        }
    }, 120000); // 2 minutes (120,000 ms)

    window.acknowledgeBookingAlert = function(bId) {
        acknowledged = true;
        if (ackTimer) clearTimeout(ackTimer);
        alert("✅ Booking Acknowledged. Offline SMS alert cancelled.");
        if (statusBanner) statusBanner.innerHTML = '';
    };
}

/**
 * Trigger Supabase Edge Function to dispatch SMS/WhatsApp when offline
 */
async function triggerOfflineSmsWhatsAppAlert(booking) {
    const client = getClient();
    try {
        console.warn("Hotel offline / unacknowledged for 2 mins. Dispatching SMS/WhatsApp fallback alert...");
        await client.functions.invoke('send-offline-hotel-sms', {
            body: { 
                booking_id: booking.booking_id,
                hotel_id: booking.hotel_id,
                checkin_otp: booking.checkin_otp,
                message: `[TourSetu Urgent Alert] New Paid Booking #${window.TourSetuDOM.escapeHTML(booking.booking_id)}. Guest OTP is ${window.TourSetuDOM.escapeHTML(booking.checkin_otp)}. Please prepare room.` 
            }
        });
    } catch(err) {
        console.error("Offline Fallback Alert Trigger Error:", err.message);
    }
}

/* =========================================================================
   FEATURE 4: CHAR DHAM LANDSLIDE / WEATHER CANCELLATION DISPUTE DESK
   ========================================================================= */

function renderLandslideDisputeDesk(container, user) {
    container.innerHTML = `
        <div style="max-width:900px; margin:auto;">
            <div style="margin-bottom:25px;">
                <h1 style="margin:0; color:#d63031;">⚠️ Char Dham Landslide & Weather Cancellation Desk</h1>
                <p style="color:#7f8c8d; margin-top:5px;">Process Force Majeure road closures, mountain blockages, or issue 1-tap Free Date Reschedule.</p>
            </div>

            <div style="background:white; padding:25px; border-radius:16px; border:1px solid #ff7675; box-shadow:0 4px 15px rgba(214,48,49,0.05);">
                <h3 style="margin-top:0; color:#d63031;">Initiate Force Majeure Route Blocked Dispute</h3>
                <p style="font-size:13px; color:#636e72;">Under Char Dham Operational Risk Rules: In the event of a severe landslide or government-ordered Yatra halt, financial risk is split 50/50 between parties or settled via season reschedule.</p>
                
                <div style="margin:20px 0;">
                    <label style="font-size:12px; font-weight:bold; color:#2d3436; display:block; margin-bottom:5px;">SELECT AFFECTED BOOKING ID</label>
                    <select id="dispute-booking-select" style="width:100%; padding:12px; border:1px solid #ccc; border-radius:8px;">
                        <option value="">Select Booking...</option>
                    </select>
                </div>

                <div style="margin:20px 0;">
                    <label style="font-size:12px; font-weight:bold; color:#2d3436; display:block; margin-bottom:5px;">FORCE MAJEURE REASON</label>
                    <textarea id="dispute-reason" placeholder="e.g. Landslide at Sonprayag / Helipad suspended due to heavy rain..." style="width:100%; height:70px; padding:12px; border:1px solid #ccc; border-radius:8px; box-sizing:border-box;"></textarea>
                </div>

                <div style="display:grid; grid-template-columns:1fr 1fr; gap:15px; margin-top:25px;">
                    <button data-ts-csp-click="executeLandslideResolution('split_50_50')" style="background:#e67e22; color:white; border:none; padding:15px; border-radius:8px; font-weight:bold; cursor:pointer;">
                        🤝 Execute 50/50 Risk Split (50% Refund / 50% Hotel Payout)
                    </button>
                    <button data-ts-csp-click="executeLandslideResolution('reschedule')" style="background:#0984e3; color:white; border:none; padding:15px; border-radius:8px; font-weight:bold; cursor:pointer;">
                        📅 1-Tap Free Season Date Reschedule
                    </button>
                </div>
            </div>
        </div>
    `;
    populatePaidBookingsDropdown(user.id);
}

async function populatePaidBookingsDropdown(hotelId) {
    const client = getClient();
    const select = document.getElementById('dispute-booking-select');
    if (!select) return;

    const { data } = await client.from('bookings').select('*').eq('hotel_id', hotelId).eq('status', 'paid');
    if (data && data.length > 0) {
        select.innerHTML = `<option value="">Select Booking...</option>` + data.map(b => `
            <option value="${b.booking_id}">Booking ID: ${b.booking_id} - ₹${window.TourSetuDOM.escapeHTML(b.total_price)} (${window.TourSetuDOM.escapeHTML(b.customer_email)})</option>
        `).join('');
    } else {
        select.innerHTML = `<option value="">No Active Paid Bookings Eligible for Dispute</option>`;
    }
}

/**
 * Execute Landslide Dispute Resolution Workflow
 */
async function executeLandslideResolution(actionType) {
    const bookingId = document.getElementById('dispute-booking-select').value;
    const reason = document.getElementById('dispute-reason').value;

    if (!bookingId || !reason.trim()) {
        alert("⚠️ Please select a booking and state the landslide/weather reason.");
        return;
    }

    const client = getClient();

    try {
        if (actionType === 'split_50_50') {
            if (!confirm("Are you sure you want to execute a 50/50 financial split? 50% will be refunded to customer/agency and 50% partial payout will be released to hotel to cover blocked inventory.")) return;

            const { data: booking } = await client.from('bookings').select('total_price').eq('booking_id', bookingId).single();
            const total = parseFloat(booking.total_price) || 0;
            const partialRefund = total * 0.50;
            const partialPayout = total * 0.50;

            await client.from('bookings').update({
                status: 'cancelled_landslide',
                refund_amount: partialRefund,
                payout_amount: partialPayout,
                dispute_reason: reason,
                payout_released: true
            }).eq('booking_id', bookingId);

            alert(`✅ Landslide 50/50 Resolution Applied successfully! Refund: ₹${partialRefund}, Hotel Payout: ₹${partialPayout}`);

        } else if (actionType === 'reschedule') {
            const newDate = prompt("Enter new Yatra Check-in Date for guest (YYYY-MM-DD):");
            if (!newDate) return;

            await client.from('bookings').update({
                travel_date: newDate,
                dispute_reason: reason + ` [Rescheduled to ${newDate}]`
            }).eq('booking_id', bookingId);

            alert(`✅ Free Season Date Reschedule applied for ${newDate}.`);
        }

        showHotelTab('landslide');

    } catch(err) {
        alert("Dispute Error: " + err.message);
    }
}

/* =========================================================================
   MISC HOTEL HELPER FUNCTIONS
   ========================================================================= */

async function renderArrivalsAndPayouts(container, user) {

    const client = getClient();

    container.innerHTML = `
        <div style="max-width:1100px;margin:auto;">
            <h1 style="margin:0;color:#1e272e;">
                📋 Arrivals & Payout
            </h1>

            <p style="
                color:#7f8c8d;
                margin-top:6px;
                margin-bottom:25px;
            ">
                Manage customer and agency hotel booking requests,
                cancellations and payment confirmations.
            </p>

            <div id="hotel-arrivals-payout-list">
                Loading requests...
            </div>
        </div>
    `;

    const list =
        document.getElementById('hotel-arrivals-payout-list');

    try {

        /* ============================================================
           1. CURRENT HOTEL PROFILE
           ============================================================ */

        const { data: hotel, error: hotelError } =
            await client
                .from('hotels')
                .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
                .eq('owner_id', user.id)
                .maybeSingle();

        if (hotelError) throw hotelError;

        if (!hotel) {
            list.innerHTML = `
                <div style="
                    background:white;
                    padding:30px;
                    border-radius:12px;
                    color:#e74c3c;
                ">
                    Hotel profile not found.
                </div>
            `;
            return;
        }

        const hotelId = hotel.hotel_id || hotel.id;


        /* ============================================================
           2. CUSTOMER DIRECT HOTEL BOOKINGS
              hotel_bookings -> room_categories -> hotel_id
           ============================================================ */

        const { data: hotelBookings, error: hotelBookingError } =
            await client
                .from('hotel_bookings')
                .select('*')
                .order('created_at', { ascending:false });

        if (hotelBookingError) throw hotelBookingError;


        const categoryIds =
            (hotelBookings || [])
                .map(b => b.room_category_id)
                .filter(Boolean);


        let categories = [];

        if (categoryIds.length > 0) {

            const { data: categoryData, error: categoryError } =
                await client
                    .from('room_categories')
                    .select('id,hotel_id,room_type')
                    .in('id', categoryIds);

            if (categoryError) throw categoryError;

            categories = categoryData || [];
        }


        const categoryMap = {};

        categories.forEach(c => {
            categoryMap[c.id] = c;
        });


        const customerHotelBookings =
            (hotelBookings || []).filter(b => {

                const category =
                    categoryMap[b.room_category_id];

                return category &&
                    String(category.hotel_id) === String(hotelId);
            });

        const hotelContactResults = await Promise.all(customerHotelBookings.map(async booking => {
            const { data, error: contactError } = await client.rpc('get_hotel_booking_contacts', { p_booking_id: booking.id });
            if (contactError) throw contactError;
            const contact = Array.isArray(data) ? data[0] : data;
            return [booking.id, contact || { is_shared: false }];
        }));
        const hotelContactsByBooking = Object.fromEntries(hotelContactResults);

        /* ============================================================
           3. AGENCY / EXISTING HOTEL REQUESTS
           ============================================================ */

        const { data: agencyHotelRequests, error: agencyError } =
            await client
                .from('hotel_requests')
                .select('*, rooms(*)')
                .eq('hotel_id', hotelId)
                .order('created_at', { ascending:false });

        if (agencyError) {
            console.warn(
                "hotel_requests fetch warning:",
                agencyError.message
            );
        }


        /* ============================================================
           4. CUSTOMER HOTEL BOOKING CARDS
           ============================================================ */

        let html = '';


        customerHotelBookings.forEach(b => {

            const contacts = hotelContactsByBooking[b.id] || { is_shared: false };
            const status =
                String(b.booking_status || 'pending')
                    .toLowerCase();

            const payment =
                String(b.payment_status || 'unpaid')
                    .toLowerCase();

            const amount =
                Number(b.total_amount || 0);

            const canAct =
                status === 'pending';

            const isCancelled =
                status === 'cancelled' ||
                status === 'cancelled_by_customer';

            const isDenied =
                status === 'denied' ||
                status === 'rejected';

            const isApproved =
                status === 'approved' ||
                status === 'confirmed';

            html += `
                <div style="
                    background:white;
                    padding:22px;
                    border-radius:15px;
                    border-left:6px solid ${
                        isCancelled
                            ? '#ff7675'
                            : isDenied
                                ? '#e74c3c'
                                : isApproved
                                    ? '#3498db'
                                    : '#ff9f43'
                    };
                    margin-bottom:18px;
                    box-shadow:0 3px 12px rgba(0,0,0,0.05);
                ">

                    <div style="
                        display:flex;
                        justify-content:space-between;
                        align-items:flex-start;
                        gap:15px;
                    ">

                        <div>

                            <span style="
                                display:inline-block;
                                background:#e8f5e9;
                                color:#2e7d32;
                                padding:4px 10px;
                                border-radius:12px;
                                font-size:10px;
                                font-weight:bold;
                            ">
                                🏨 CUSTOMER HOTEL REQUEST
                            </span>

                            <h3 style="
                                margin:10px 0 5px;
                                color:#2d3436;
                            ">
                                ${b.hotel_name || 'Registered Hotel'}
                            </h3>

                            <div style="
                                font-size:13px;
                                color:#636e72;
                            ">
                                📍 ${b.location || 'N/A'}
                            </div>

                        </div>

                        <div style="text-align:right;">

                            <div style="
                                font-size:21px;
                                font-weight:bold;
                                color:#2ecc71;
                            ">
                                ₹${amount.toLocaleString('en-IN')}
                            </div>

                            <span style="
                                display:inline-block;
                                margin-top:5px;
                                background:#f1f2f6;
                                padding:5px 9px;
                                border-radius:8px;
                                font-size:10px;
                                font-weight:bold;
                            ">
                                ${status.toUpperCase()}
                            </span>

                        </div>

                    </div>


                    <div style="
                        margin-top:18px;
                        background:#f8f9fa;
                        padding:15px;
                        border-radius:10px;
                        display:grid;
                        grid-template-columns:repeat(auto-fit,minmax(180px,1fr));
                        gap:12px;
                        font-size:13px;
                    ">

                        <div>
                            📅 <b>Check-in</b><br>
                            ${b.check_in_date || 'N/A'}
                        </div>

                        <div>
                            📅 <b>Check-out</b><br>
                            ${b.check_out_date || 'N/A'}
                        </div>

                        <div>
                            🛏️ <b>Rooms</b><br>
                            ${b.rooms_booked || 0}
                        </div>

                        <div>
                            💳 <b>Payment</b><br>
                            ${payment.toUpperCase()}
                        </div>

                    </div>


                    <div style="margin-top:12px;padding:13px;background:#f8fafc;border:1px solid #dbe5ee;border-radius:10px;font-size:13px;line-height:1.7;">
                        <b>🔒 Contact exchange</b><br>
                        Customer: ${contacts.is_shared ? window.TourSetuDOM.escapeHTML(contacts.customer_phone || '') : 'Not shared'}<br>
                        Hotel: ${contacts.is_shared ? window.TourSetuDOM.escapeHTML(contacts.owner_phone || '') : 'Not shared'}
                    </div>

                    ${
                        b.customer_email
                        ? `
                        <div style="
                            margin-top:12px;
                            font-size:13px;
                            color:#555;
                        ">
                            👤 <b>Customer:</b>
                            ${window.TourSetuDOM.escapeHTML(b.customer_email)}
                        </div>
                        `
                        : ''
                    }


                    ${
                        isCancelled
                        ? `
                        <div style="
                            margin-top:15px;
                            background:#fff5f5;
                            color:#c0392b;
                            padding:14px;
                            border-radius:9px;
                            border:1px solid #ff7675;
                            font-size:13px;
                            font-weight:bold;
                        ">
                            🚫 CUSTOMER CANCELLATION

                            <div style="
                                margin-top:6px;
                                font-weight:normal;
                            ">
                                ${
                                    b.cancellation_reason ||
                                    'Customer cancelled this booking request.'
                                }
                            </div>
                        </div>
                        `
                        : ''
                    }


                    ${
                        isDenied
                        ? `
                        <div style="
                            margin-top:15px;
                            background:#fff5f5;
                            color:#c0392b;
                            padding:14px;
                            border-radius:9px;
                            border:1px solid #ff7675;
                            font-size:13px;
                        ">
                            ❌ REQUEST DENIED

                            <div style="margin-top:5px;">
                                ${b.owner_message || 'Request was denied by hotel owner.'}
                            </div>
                        </div>
                        `
                        : ''
                    }


                    ${
                        isApproved
                        ? `
                        <div style="
                            margin-top:15px;
                            background:#f0fff4;
                            color:#27ae60;
                            padding:14px;
                            border-radius:9px;
                            border:1px solid #2ecc71;
                            font-size:13px;
                        ">
                            ✅ REQUEST ACCEPTED

                            <div style="
                                margin-top:6px;
                                color:#444;
                            ">
                                ${
                                    b.owner_message ||
                                    'Request accepted. Customer can now proceed with payment.'
                                }
                            </div>

                            ${
                                b.payment_contact_number
                                ? `
                                <div style="margin-top:7px;">
                                    📞 Payment Number:
                                    <b>${b.payment_contact_number}</b>
                                </div>
                                `
                                : ''
                            }

                            ${
                                b.payment_instructions
                                ? `
                                <div style="margin-top:7px;">
                                    💳 Payment Instructions:
                                    ${b.payment_instructions}
                                </div>
                                `
                                : ''
                            }
                        </div>
                        `
                        : ''
                    }


                    ${
                        canAct
                        ? `
                        <div style="
                            display:flex;
                            gap:10px;
                            margin-top:18px;
                        ">

                            <button
                                data-ts-csp-click="approveCustomerHotelBooking('${b.id}')"
                                style="
                                    flex:1;
                                    background:#2ecc71;
                                    color:white;
                                    border:none;
                                    padding:12px;
                                    border-radius:8px;
                                    font-weight:bold;
                                    cursor:pointer;
                                "
                            >
                                ✅ APPROVE
                            </button>

                            <button
                                data-ts-csp-click="denyCustomerHotelBooking('${b.id}')"
                                style="
                                    flex:1;
                                    background:#e74c3c;
                                    color:white;
                                    border:none;
                                    padding:12px;
                                    border-radius:8px;
                                    font-weight:bold;
                                    cursor:pointer;
                                "
                            >
                                ❌ DENY
                            </button>

                        </div>
                        `
                        : ''
                    }


                    <div style="
                        margin-top:15px;
                        padding-top:10px;
                        border-top:1px solid #eee;
                        font-size:11px;
                        color:#999;
                    ">
                        Booking ID:
                        ${b.id ? String(b.id).slice(0,8) : 'N/A'}
                    </div>

                </div>
            `;
        });


        /* ============================================================
           5. AGENCY HOTEL REQUEST CARDS
           ============================================================ */

        (agencyHotelRequests || []).forEach(req => {

            const status =
                String(req.status || 'pending')
                    .toLowerCase();

            const isPending = status === 'pending';

            const isCancelled =
                status === 'cancelled' ||
                status === 'denied' ||
                status === 'rejected';

            html += `
                <div style="
                    background:white;
                    padding:22px;
                    border-radius:15px;
                    border-left:6px solid ${
                        isCancelled
                            ? '#e74c3c'
                            : status === 'approved'
                                ? '#3498db'
                                : '#ff9f43'
                    };
                    margin-bottom:18px;
                    box-shadow:0 3px 12px rgba(0,0,0,0.05);
                ">

                    <div style="
                        display:flex;
                        justify-content:space-between;
                        align-items:flex-start;
                    ">

                        <div>

                            <span style="
                                background:#ebf5fb;
                                color:#2980b9;
                                padding:4px 10px;
                                border-radius:8px;
                                font-size:10px;
                                font-weight:bold;
                            ">
                                ${
                                    String(req.requester_type || 'agency')
                                        .toUpperCase()
                                }
                                HOTEL REQUEST
                            </span>

                            <h3 style="
                                margin:10px 0 5px;
                                color:#2d3436;
                            ">
                                ${window.TourSetuDOM.escapeHTML(req.rooms?.room_type || 'Room Request')}
                            </h3>

                            <div style="
                                font-size:13px;
                                color:#636e72;
                            ">
                                Requester:
                                <b>
                                    ${
                                        req.agency_contact ||
                                        req.requester_type ||
                                        'Agency'
                                    }
                                </b>
                            </div>

                        </div>

                        <div style="
                            font-weight:bold;
                            color:#2ecc71;
                        ">
                            ₹${Number(req.total_amount || 0).toLocaleString('en-IN')}
                        </div>

                    </div>


                    <div style="
                        margin-top:15px;
                        background:#f8f9fa;
                        padding:14px;
                        border-radius:9px;
                        font-size:13px;
                    ">

                        📅
                        <b>Check-in:</b>
                        ${req.check_in || 'N/A'}

                        &nbsp;&nbsp;

                        📅
                        <b>Check-out:</b>
                        ${req.check_out || 'N/A'}

                        <br><br>

                        🚪
                        <b>Rooms:</b>
                        ${req.quantity || 0}

                    </div>


                    ${
                        status === 'approved'
                        ? `
                        <div style="
                            margin-top:15px;
                            background:#f0fff4;
                            color:#27ae60;
                            padding:13px;
                            border-radius:8px;
                        ">
                            ✅ REQUEST ACCEPTED

                            <div style="margin-top:5px;">
                                Payment instructions:
                                <b>${window.TourSetuDOM.escapeHTML(req.payment_details || 'N/A')}</b>
                            </div>
                        </div>
                        `
                        : ''
                    }


                    ${
                        isCancelled
                        ? `
                        <div style="
                            margin-top:15px;
                            background:#fff5f5;
                            color:#c0392b;
                            padding:13px;
                            border-radius:8px;
                        ">
                            🚫 REQUEST CANCELLED / DENIED

                            <div style="margin-top:5px;">
                                ${
                                    req.cancellation_reason ||
                                    'This hotel request was cancelled or denied.'
                                }
                            </div>
                        </div>
                        `
                        : ''
                    }


                    ${
                        isPending
                        ? `
                        <div style="
                            display:flex;
                            gap:10px;
                            margin-top:18px;
                        ">

                            <button
                                data-ts-csp-click="processAgencyHotelRequestFromArrivals('${req.request_id}','approve')"
                                style="
                                    flex:1;
                                    background:#2ecc71;
                                    color:white;
                                    border:none;
                                    padding:12px;
                                    border-radius:8px;
                                    font-weight:bold;
                                    cursor:pointer;
                                "
                            >
                                ✅ APPROVE
                            </button>

                            <button
                                data-ts-csp-click="processAgencyHotelRequestFromArrivals('${req.request_id}','deny')"
                                style="
                                    flex:1;
                                    background:#e74c3c;
                                    color:white;
                                    border:none;
                                    padding:12px;
                                    border-radius:8px;
                                    font-weight:bold;
                                    cursor:pointer;
                                "
                            >
                                ❌ DENY
                            </button>

                        </div>
                        `
                        : ''
                    }

                </div>
            `;
        });


        if (!html) {

            list.innerHTML = `
                <div style="
                    background:white;
                    padding:40px;
                    border-radius:15px;
                    text-align:center;
                    color:#777;
                ">
                    <h3>No hotel booking requests yet.</h3>
                    <p>
                        Customer and agency hotel requests will appear here.
                    </p>
                </div>
            `;

        } else {

            list.innerHTML = html;

        }

    } catch (err) {

        console.error(
            "Arrivals & Payout Error:",
            err
        );

        list.innerHTML = `
            <div style="
                background:#fff5f5;
                color:#c0392b;
                padding:20px;
                border-radius:10px;
            ">
                ❌ Failed to load Arrivals & Payout:
                ${window.TourSetuDOM.escapeHTML(err?.message || 'Temporary loading error.')}
            </div>
        `;
    }
}

async function toggleStopSell(hotelId) {
    const client = getClient();
    const btn = document.getElementById('stop-sell-btn');
    
    const { data: hotel } = await client.from('hotels').select('is_stop_sell').eq('id', hotelId).single();
    const newStatus = !hotel?.is_stop_sell;

    await client.from('hotels').update({ is_stop_sell: newStatus }).eq('id', hotelId);

    if (newStatus) {
        btn.style.background = '#e74c3c';
        btn.innerText = '🔴 STOP SELL ACTIVE (Property Closed)';
    } else {
        btn.style.background = '#2ecc71';
        btn.innerText = '🟢 Normal Selling Mode';
    }
}
currentEditingRoomId = typeof currentEditingRoomId !== 'undefined' ? currentEditingRoomId : null;
// 1. Safe Fetch Function for Hotel Profile
async function fetchHotelProfile(userId) {
    try {
        const client = getClient();
        if (!client) return null;

        const { data: hotel, error } = await client
            .from('hotels')
            .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
            
            .eq('owner_id', userId)
            .maybeSingle();

        if (error) throw error;
        return hotel;
    } catch (err) {
        console.error("Hotel profile fetch error:", err.message);
        return null;
    }
}

// 2. Global Tab Switcher Function
window.showHotelTab = async function(tabName) {
    const container = document.getElementById('hotel-main-content');
    if (!container) return;

    container.innerHTML = `
        <div style="max-width:900px;margin:0 auto;">
            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 8px 24px rgba(15,23,42,.06);">
                <div style="height:14px;width:190px;background:#e2e8f0;border-radius:999px;margin-bottom:16px;"></div>
                <div style="height:34px;width:55%;background:#f1f5f9;border-radius:10px;margin-bottom:12px;"></div>
                <div style="height:14px;width:80%;background:#f1f5f9;border-radius:999px;"></div>
            </div>
        </div>`;

    try {
        const client = getClient();
        if (!client) throw new Error('Secure connection is not ready. Please refresh and try again.');

        // Bound auth/profile reads so a stalled request cannot leave the
        // hotel dashboard permanently stuck on its initialization shell.
        const withHotelDashboardTimeout = (promise, label, timeoutMs = 8000) => Promise.race([
            promise,
            new Promise((_, reject) =>
                setTimeout(() => reject(new Error(label + ' timed out. Please retry.')), timeoutMs)
            )
        ]);

        const { data: { user }, error: authError } = await withHotelDashboardTimeout(
            client.auth.getUser(),
            'Hotel session check'
        );
        if (authError) throw authError;
        if (!user?.id) throw new Error('Your hotel session has expired. Please log in again.');

        window.currentHotelDashboardUser = user;

        const hotel = await withHotelDashboardTimeout(
            fetchHotelProfile(user.id),
            'Hotel profile loading'
        );

    // TAB: OVERVIEW
    if (tabName === 'overview') {
        if (!hotel) {
            container.innerHTML = `
                <div class="card" style="background:white; padding:40px; border-radius:15px; text-align:center;">
                    <h2>Welcome Partner! 🏨</h2>
                    <p style="color:#666;">Please setup your property details to begin taking room requests.</p>
                    <button data-ts-csp-click="showHotelTab('property')" style="background:#ff9f43; color:white; border:none; padding:12px 25px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:10px;">Setup Property Now</button>
                </div>`;
            return;
        }

        const { data: requests, error: requestsError } = await client
            .from('hotel_requests')
            .select('*')
            .eq('hotel_id', hotel.hotel_id);

        if (requestsError) {
            console.warn('Hotel requests overview load warning:', requestsError.message);
        }

        const pendingCount = requests ? requests.filter(r => r.status === 'pending').length : 0;
        const approvedCount = requests ? requests.filter(r => r.status === 'approved').length : 0;

        container.innerHTML = `
            <h1>Hotel Overview</h1>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:20px; margin-top:20px;">
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #ff9f43;">
                    <small style="color:#888;">PROPERTY STATUS</small>
                    <h3 style="margin:5px 0;">${hotel.hide_from_search ? '🔴 Hidden (No Inventory)' : '🟢 Active & Listed'}</h3>
                </div>
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #3498db;">
                    <small style="color:#888;">PENDING REQUESTS</small>
                    <h2 style="margin:5px 0;">${Number(pendingCount)||0}</h2>
                </div>
                <div class="card" style="background:white; padding:25px; border-radius:12px; border-left:5px solid #2ecc71;">
                    <small style="color:#888;">CONFIRMED BOOKINGS</small>
                    <h2 style="margin:5px 0;">${Number(approvedCount)||0}</h2>
                </div>
            </div>`;
    } 
    // TAB: PROPERTY / ROOM INVENTORY
    else if (tabName === 'property' || tabName === 'room-inventory' || tabName === 'inventory') {
        const destSelectOptions = (typeof FIXED_HOTEL_DESTINATIONS !== 'undefined' ? FIXED_HOTEL_DESTINATIONS : []).map(loc => 
            `<option value="${window.TourSetuDOM.escapeAttribute(loc)}" ${hotel && hotel.city === loc ? 'selected' : ''}>${window.TourSetuDOM.escapeHTML(loc)}</option>`
        ).join('');

        container.innerHTML = `
            <h1>Property & Inventory Management</h1>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:30px; margin-top:20px;">
                <div class="card" style="background:white; padding:25px; border-radius:15px;">
                    <h3>🏨 Property Profile</h3>
                    <input type="text" id="h-name" placeholder="Hotel Name" value="${window.TourSetuDOM.escapeAttribute(hotel?.hotel_name || '')}" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                    
                    <label style="font-size:12px; color:#666; font-weight:bold; display:block; margin-top:10px;">DESTINATION</label>
                    <select id="h-city" style="width:100%; padding:10px; margin:5px 0; border:1px solid #ddd; border-radius:8px;">
                        <option value="">Select Permitted Destination</option>
                        ${destSelectOptions}
                    </select>

                    <input type="text" id="h-address" placeholder="Complete Street Address" value="${window.TourSetuDOM.escapeAttribute(hotel?.address || '')}" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                    <input type="file" id="h-front-pic" accept="image/*" style="margin:8px 0;">

                    <button data-ts-csp-click="saveHotelProfile('${String(hotel?.hotel_id || '').replace(/[^0-9a-f-]/gi, '')}')" style="width:100%; background:#ff9f43; color:white; border:none; padding:12px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:15px;">Save Property Profile</button>
                </div>

                <div class="card" style="background:white; padding:25px; border-radius:15px;">
                    <h3>🛏️ Add Room Category</h3>
                    ${!hotel ? '<p style="color:#e74c3c;">Save hotel property details first before adding rooms.</p>' : `
                        <input type="text" id="r-type" placeholder="Room Category (e.g. Deluxe AC)" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-price" placeholder="Price per Night (₹)" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-total" placeholder="Total Rooms Inventory" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="number" id="r-available" placeholder="Current Available Rooms" style="width:100%; padding:10px; margin:8px 0; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;">
                        <input type="file" id="r-photos" multiple accept="image/*" style="margin:8px 0;">

                        <button id="btn-save-room" data-ts-csp-click="saveOrUpdateRoomCategory('${hotel.hotel_id}')" style="width:100%; background:#2ecc71; color:white; border:none; padding:12px; border-radius:8px; cursor:pointer; font-weight:bold; margin-top:15px;">+ Add Room Type</button>
                    `}
                </div>
            </div>

            <div style="margin-top:30px;">
                <h3>Live Inventory Stock</h3>
                <div id="hotel-rooms-list">Loading inventory...</div>
            </div>`;

        if (hotel && typeof loadHotelRooms === "function") loadHotelRooms(hotel.hotel_id);
    } 
    // TAB: REQUESTS
    else if (tabName === 'requests') {
        container.innerHTML = `
            <h1>Booking & Quote Requests</h1>
            <div style="margin-top:20px;" id="hotel-inbox-container">Loading requests...</div>`;
        if (hotel && typeof loadHotelRequests === "function") loadHotelRequests(hotel.hotel_id);
    }
    } catch (err) {
        console.error('Hotel dashboard initialization error:', err);
        container.innerHTML = `
            <div style="max-width:760px;margin:40px auto;background:#fff;border:1px solid #fecaca;border-radius:16px;padding:28px;box-shadow:0 8px 24px rgba(15,23,42,.06);">
                <div style="font-size:30px;margin-bottom:8px;">🏨</div>
                <h2 style="margin:0 0 8px;color:#1f2937;">Hotel Dashboard couldn't load</h2>
                <p style="margin:0 0 8px;color:#64748b;line-height:1.6;">We couldn't securely load your hotel workspace. Your data has not been changed.</p>
                <p style="margin:0 0 18px;color:#94a3b8;font-size:12px;">${window.TourSetuDOM.escapeHTML(String(err?.message || 'Temporary loading error.'))}</p>
                <button type="button" data-ts-csp-click="window.location.reload()" style="border:0;border-radius:9px;padding:10px 16px;background:#ff9f43;color:#fff;font-weight:800;cursor:pointer;">↻ Reload Dashboard</button>
            </div>`;
    }
};

// 3. Edit Button Click Function
function editRoomCategory(id, category, price, total, available) {
  currentEditingRoomId = id;

  if(document.getElementById('r-type')) document.getElementById('r-type').value = category;
  if(document.getElementById('r-price')) document.getElementById('r-price').value = price;
  if(document.getElementById('r-total')) document.getElementById('r-total').value = total;
  if(document.getElementById('r-available')) document.getElementById('r-available').value = available;

  const addBtn = document.getElementById('btn-save-room') || document.getElementById('addRoomBtn');
  if(addBtn) {
    addBtn.innerText = "🔄 Update Room Type";
    addBtn.style.backgroundColor = "#ff9800";
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 4. Add / Update Room Save Logic (Fixed client instance)
async function saveOrUpdateRoomCategory(hotelId) {
  const client = getClient();
  if (!client) {
    alert("Database connection error!");
    return;
  }

  try {
    const { data: { user } } = await client.auth.getUser();
    if (!user?.id) {
      alert("Your hotel session has expired. Please login again.");
      return;
    }

    const category = String(document.getElementById('r-type')?.value || '').trim();
    const price = Number(document.getElementById('r-price')?.value);
    const total = Number(document.getElementById('r-total')?.value || 0);
    const available = Number(document.getElementById('r-available')?.value || 0);

    if (!category || category.length > 100) {
      alert("Please enter a valid room category (1–100 characters).");
      return;
    }
    if (!Number.isFinite(price) || price <= 0 || price > 100000000) {
      alert("Please enter a valid room price.");
      return;
    }
    if (!Number.isInteger(total) || total < 1 || total > 100000) {
      alert("Total rooms must be a whole number between 1 and 100,000.");
      return;
    }
    if (!Number.isInteger(available) || available < 0 || available > total) {
      alert("Available rooms must be between 0 and total rooms.");
      return;
    }

    const { data: ownedHotel, error: hotelError } = await client
      .from('hotels')
      .select('hotel_id,owner_id')
      .eq('owner_id', user.id)
      .maybeSingle();

    if (hotelError) throw hotelError;

    const ownedHotelId = ownedHotel?.hotel_id || ownedHotel?.id;
    if (!ownedHotelId || String(ownedHotelId) !== String(hotelId)) {
      alert("Security check failed: this property does not belong to your hotel account.");
      return;
    }

    const payload = {
      room_type: category,
      price_per_night: price,
      total_rooms: total,
      available_rooms: available
    };

    const saveButton = document.getElementById('btn-save-room') || document.getElementById('addRoomBtn');
    if (saveButton) {
      saveButton.disabled = true;
      saveButton.setAttribute('aria-busy', 'true');
    }

    if (currentEditingRoomId) {
      const { error } = await client
        .from('room_categories')
        .update(payload)
        .eq('id', currentEditingRoomId)
        .eq('hotel_id', ownedHotelId);
      if (error) throw error;
      alert("Room details updated successfully!");
    } else {
      const { error } = await client
        .from('room_categories')
        .insert([{ hotel_id: ownedHotelId, ...payload }]);
      if (error) throw error;
      alert("Room added successfully!");
    }

    resetRoomForm();
    if (typeof loadHotelRooms === "function") loadHotelRooms(ownedHotelId);
    else if (typeof loadInventory === "function") loadInventory();
  } catch (error) {
    console.error("Hotel room save error:", error);
    alert("Unable to save room details. Please check the values and try again.");
  } finally {
    const saveButton = document.getElementById('btn-save-room') || document.getElementById('addRoomBtn');
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.removeAttribute('aria-busy');
    }
  }
}

// Alias for backwards compatibility
window.saveRoomCategory = saveOrUpdateRoomCategory;

// 5. Form Reset Function
function resetRoomForm() {
  currentEditingRoomId = null;
  
  if(document.getElementById('r-type')) document.getElementById('r-type').value = '';
  if(document.getElementById('r-price')) document.getElementById('r-price').value = '';
  if(document.getElementById('r-total')) document.getElementById('r-total').value = '';
  if(document.getElementById('r-available')) document.getElementById('r-available').value = '';

  const addBtn = document.getElementById('btn-save-room') || document.getElementById('addRoomBtn');
  if(addBtn) {
    addBtn.innerText = "+ Add Room Type";
    addBtn.style.backgroundColor = "#2ecc71";
  }
}

// 6. Auto Load Rooms Function
async function loadHotelRooms(hotelId) {
    const listDiv = document.getElementById('hotel-rooms-list');
    if (!listDiv) return;

    const client = getClient();
    if (!client) return;

    const { data: rooms, error } = await client
        .from('room_categories')
        .select('*')
        .eq('hotel_id', hotelId);

    if (error) {
        listDiv.innerHTML = `<p style="color:red;">Error loading rooms: ${window.TourSetuDOM.escapeHTML(error?.message || 'Unable to load rooms.')}</p>`;
        return;
    }

    if (!rooms || rooms.length === 0) {
        listDiv.innerHTML = `<p style="color:#666;">No room categories added yet.</p>`;
        return;
    }

    listDiv.innerHTML = rooms.map(room => `
        <div class="card" style="display:flex; justify-content:space-between; align-items:center; padding:15px; margin-top:10px; background:#fff; border-radius:8px; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
            <div>
                <h4 style="margin:0;">${window.TourSetuDOM.escapeHTML(room.room_type || room.category_name || '')}</h4>
                <p style="margin:5px 0 0; color:#666;">Price: ₹${room.price_per_night || room.price || 0} / night</p>
            </div>
            
            <div style="display:flex; align-items:center; gap:15px;">
                <div style="text-align:right;">
                    <small style="color:#888; font-size:10px; display:block;">AVAILABLE / TOTAL</small>
                    <div><strong>${room.available_rooms ?? 0}</strong> / ${room.total_rooms ?? 0}</div>
                </div>
                
                <button data-ts-csp-click="editRoomCategory('${room.id}', '${window.TourSetuDOM.escapeHTML(room.room_type || room.category_name || '')}', '${room.price_per_night || room.price || 0}', '${room.total_rooms || 0}', '${room.available_rooms || 0}')" 
                        style="background:#2196F3; color:white; border:none; padding:8px 12px; border-radius:5px; cursor:pointer; font-weight:bold;">
                    ✏️ Edit
                </button>
            </div>
        </div>
    `).join('');
}
/* =========================================================================
   🏨 HOTEL DASHBOARD — ARRIVALS & PAYOUTS
   CUSTOMER + AGENCY HOTEL REQUESTS
   ========================================================================= */

async function renderArrivalsAndPayouts(container, user) {

    const client = getClient();

    container.innerHTML = `
        <div style="max-width:1100px;margin:auto;">

            <h1 style="margin:0;color:#1e272e;">
                📋 Arrivals & Payouts
            </h1>

            <p style="
                color:#7f8c8d;
                margin-top:6px;
                margin-bottom:25px;
            ">
                Track customer arrivals, paid bookings, payment receipts and agency hotel requests from one place.
            </p>

            <div id="hotel-arrivals-payout-list">
                Loading requests...
            </div>

        </div>
    `;

    const list =
        document.getElementById(
            'hotel-arrivals-payout-list'
        );

    try {

        /* ============================================================
           1. CURRENT HOTEL PROFILE
           ============================================================ */

        const {
            data: hotel,
            error: hotelError
        } = await client
            .from('hotels')
            .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
            
            .eq('owner_id', user.id)
            .maybeSingle();

        if (hotelError) throw hotelError;

        if (!hotel) {

            list.innerHTML = `
                <div style="
                    background:white;
                    padding:30px;
                    border-radius:12px;
                    color:#e74c3c;
                ">
                    Hotel profile not found.
                </div>
            `;

            return;
        }

        const hotelId =
            hotel.hotel_id || hotel.id;


        /* ============================================================
           2. CUSTOMER DIRECT HOTEL BOOKINGS
           hotel_bookings → room_categories → hotels
           ============================================================ */

        const {
            data: hotelBookings,
            error: hotelBookingError
        } = await client
            .from('hotel_bookings')
            .select('*')
            .order(
                'created_at',
                {
                    ascending: false
                }
            );

        if (hotelBookingError) {
            throw hotelBookingError;
        }


        const categoryIds =
            (hotelBookings || [])
                .map(
                    b =>
                        b.room_category_id
                )
                .filter(Boolean);


        let categories = [];


        if (categoryIds.length > 0) {

            const {
                data: categoryData,
                error: categoryError
            } = await client
                .from('room_categories')
                .select(
                    'id,hotel_id,room_type'
                )
                .in(
                    'id',
                    categoryIds
                );

            if (categoryError) {
                throw categoryError;
            }

            categories =
                categoryData || [];
        }


        const categoryMap = {};


        categories.forEach(
            c => {

                categoryMap[c.id] =
                    c;

            }
        );


        const customerHotelBookings =
            (hotelBookings || [])
                .filter(
                    b => {

                        const category =
                            categoryMap[
                                b.room_category_id
                            ];

                        return (
                            category &&
                            String(
                                category.hotel_id
                            ) ===
                            String(hotelId)
                        );

                    }
                );

        const hotelContactResults = await Promise.all(customerHotelBookings.map(async booking => {
            const { data, error: contactError } = await client.rpc('get_hotel_booking_contacts', { p_booking_id: booking.id });
            if (contactError) throw contactError;
            const contact = Array.isArray(data) ? data[0] : data;
            return [booking.id, contact || { is_shared: false }];
        }));
        const hotelContactsByBooking = Object.fromEntries(hotelContactResults);


        /* ============================================================
           3. AGENCY HOTEL REQUESTS
           ============================================================ */

        const {
            data: agencyHotelRequests,
            error: agencyError
        } = await client
            .from('hotel_requests')
            .select(
                '*, rooms(*)'
            )
            .eq(
                'hotel_id',
                hotelId
            )
            .order(
                'created_at',
                {
                    ascending: false
                }
            );


        if (agencyError) {

            console.warn(
                "hotel_requests fetch warning:",
                agencyError.message
            );

        }


        /* ============================================================
           4. CUSTOMER PAYMENTS RECEIVED
           ============================================================ */

        const paidCustomerBookings =
            customerHotelBookings.filter(b => {
                const status = String(b.payment_status || 'unpaid').toLowerCase();
                return status === 'paid' || status === 'success' || status === 'completed';
            });

        const paidCustomerTotal =
            paidCustomerBookings.reduce(
                (sum, b) => sum + Number(b.total_amount || 0),
                0
            );

        const paidSection = `
            <section style="margin-bottom:28px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:15px;flex-wrap:wrap;margin-bottom:15px;">
                    <div>
                        <div style="font-size:11px;font-weight:900;letter-spacing:.1em;color:#16a34a;text-transform:uppercase;">PAYMENTS RECEIVED</div>
                        <h2 style="margin:4px 0;color:#0f172a;font-size:25px;">💳 Customer Payments Received</h2>
                        <p style="margin:0;color:#64748b;font-size:13px;">Yahan sirf customer ki successfully received/paid hotel payments show hongi.</p>
                    </div>
                    <span style="background:#dcfce7;color:#166534;padding:7px 12px;border-radius:999px;font-size:11px;font-weight:900;">${paidCustomerBookings.length} PAID</span>
                </div>

                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin-bottom:16px;">
                    <div style="background:linear-gradient(135deg,#ffffff,#f0fdf4);border:1px solid #bbf7d0;border-radius:16px;padding:20px;box-shadow:0 8px 24px rgba(15,23,42,.05);">
                        <div style="font-size:11px;color:#64748b;font-weight:900;">TOTAL PAYMENT RECEIVED</div>
                        <div style="font-size:28px;font-weight:900;color:#15803d;margin-top:7px;">₹${paidCustomerTotal.toLocaleString('en-IN')}</div>
                    </div>
                    <div style="background:#fff;border:1px solid #dbeafe;border-radius:16px;padding:20px;box-shadow:0 8px 24px rgba(15,23,42,.05);">
                        <div style="font-size:11px;color:#64748b;font-weight:900;">PAID CUSTOMER BOOKINGS</div>
                        <div style="font-size:28px;font-weight:900;color:#1d4ed8;margin-top:7px;">${paidCustomerBookings.length}</div>
                    </div>
                    <div style="background:#fff;border:1px solid #ffedd5;border-radius:16px;padding:20px;box-shadow:0 8px 24px rgba(15,23,42,.05);">
                        <div style="font-size:11px;color:#64748b;font-weight:900;">PAYMENT STATUS</div>
                        <div style="font-size:20px;font-weight:900;color:#15803d;margin-top:10px;">✓ RECEIVED</div>
                    </div>
                </div>

                <div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;overflow:auto;box-shadow:0 8px 24px rgba(15,23,42,.05);">
                    ${paidCustomerBookings.length ? `
                    <table style="width:100%;border-collapse:collapse;min-width:900px;">
                        <thead>
                            <tr style="background:#f8fafc;color:#64748b;font-size:10px;text-transform:uppercase;">
                                <th style="padding:13px 15px;text-align:left;">Customer</th>
                                <th style="padding:13px 15px;text-align:left;">Room</th>
                                <th style="padding:13px 15px;text-align:left;">Arrival</th>
                                <th style="padding:13px 15px;text-align:left;">Departure</th>
                                <th style="padding:13px 15px;text-align:center;">Rooms</th>
                                <th style="padding:13px 15px;text-align:right;">Amount Received</th>
                                <th style="padding:13px 15px;text-align:center;">Payment</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${paidCustomerBookings.map(b => `
                                <tr style="border-top:1px solid #f1f5f9;">
                                    <td style="padding:14px 15px;">
                                        <div style="font-weight:800;color:#1e293b;">${b.customer_email || 'Customer'}</div>
                                        <div style="font-size:11px;color:#64748b;">${b.customer_phone || ''}</div>
                                    </td>
                                    <td style="padding:14px 15px;color:#334155;font-weight:700;">${b.room_type || 'Room'}</td>
                                    <td style="padding:14px 15px;color:#1d4ed8;font-weight:800;">${b.check_in_date || '—'}</td>
                                    <td style="padding:14px 15px;color:#475569;">${b.check_out_date || '—'}</td>
                                    <td style="padding:14px 15px;text-align:center;font-weight:800;">${b.rooms_booked || 0}</td>
                                    <td style="padding:14px 15px;text-align:right;font-weight:900;color:#15803d;">₹${Number(b.total_amount || 0).toLocaleString('en-IN')}</td>
                                    <td style="padding:14px 15px;text-align:center;"><span style="background:#dcfce7;color:#166534;padding:5px 9px;border-radius:999px;font-size:10px;font-weight:900;">PAID</span></td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    ` : `
                    <div style="padding:38px 20px;text-align:center;color:#64748b;">
                        <div style="font-size:38px;margin-bottom:8px;">💳</div>
                        <h3 style="margin:0 0 6px;color:#334155;">No customer payment received yet</h3>
                        <p style="margin:0;font-size:13px;">Jab customer payment successfully <b>PAID</b> hoga, booking yahan automatically show hogi.</p>
                    </div>
                    `}
                </div>
            </section>
        `;

        /* ============================================================
           5. BUILD ALL BOOKING CARDS
           ============================================================ */

        let html = paidSection;


        /* ============================================================
           4A. CUSTOMER HOTEL BOOKINGS
           ============================================================ */

        customerHotelBookings.forEach(
            b => {

                const contacts = hotelContactsByBooking[b.id] || { is_shared: false };
                const status =
                    String(
                        b.booking_status ||
                        'pending'
                    ).toLowerCase();


                const payment =
                    String(
                        b.payment_status ||
                        'unpaid'
                    ).toLowerCase();


                const amount =
                    Number(
                        b.total_amount ||
                        0
                    );


                const canAct =
                    status === 'pending';


                const isCancelled =
                    status === 'cancelled' ||
                    status === 'cancelled_by_customer';


                const isDenied =
                    status === 'denied' ||
                    status === 'rejected';


                const isApproved =
                    status === 'approved' ||
                    status === 'confirmed';


                const isPaid =
                    payment === 'paid' ||
                    payment === 'success' ||
                    payment === 'completed';


                html += `

                    <div style="
                        background:white;
                        padding:22px;
                        border-radius:15px;
                        border-left:6px solid ${
                            isCancelled
                                ? '#ff7675'
                                : isDenied
                                    ? '#e74c3c'
                                    : isApproved
                                        ? '#3498db'
                                        : '#ff9f43'
                        };
                        margin-bottom:18px;
                        box-shadow:
                            0 3px 12px
                            rgba(0,0,0,0.05);
                    ">

                        <div style="
                            display:flex;
                            justify-content:space-between;
                            align-items:flex-start;
                            gap:15px;
                        ">

                            <div>

                                <span style="
                                    display:inline-block;
                                    background:#e8f5e9;
                                    color:#2e7d32;
                                    padding:4px 10px;
                                    border-radius:12px;
                                    font-size:10px;
                                    font-weight:bold;
                                ">
                                    🏨 CUSTOMER HOTEL REQUEST
                                </span>


                                <h3 style="
                                    margin:10px 0 5px;
                                    color:#2d3436;
                                ">
                                    ${
                                        b.hotel_name ||
                                        'Registered Hotel'
                                    }
                                </h3>


                                <div style="
                                    font-size:13px;
                                    color:#636e72;
                                ">
                                    📍 ${
                                        b.location ||
                                        'N/A'
                                    }
                                </div>

                            </div>


                            <div style="
                                text-align:right;
                            ">

                                <div style="
                                    font-size:21px;
                                    font-weight:bold;
                                    color:#2ecc71;
                                ">
                                    ₹${amount.toLocaleString('en-IN')}
                                </div>


                                <span style="
                                    display:inline-block;
                                    margin-top:5px;
                                    background:#f1f2f6;
                                    padding:5px 9px;
                                    border-radius:8px;
                                    font-size:10px;
                                    font-weight:bold;
                                ">
                                    ${status.toUpperCase()}
                                </span>

                            </div>

                        </div>


                        <!-- BOOKING DETAILS -->

                        <div style="
                            margin-top:18px;
                            background:#f8f9fa;
                            padding:15px;
                            border-radius:10px;
                            display:grid;
                            grid-template-columns:
                                repeat(
                                    auto-fit,
                                    minmax(180px,1fr)
                                );
                            gap:12px;
                            font-size:13px;
                        ">

                            <div>
                                📅 <b>Check-in</b><br>
                                ${
                                    b.check_in_date ||
                                    'N/A'
                                }
                            </div>


                            <div>
                                📅 <b>Check-out</b><br>
                                ${
                                    b.check_out_date ||
                                    'N/A'
                                }
                            </div>


                            <div>
                                🛏️ <b>Rooms</b><br>
                                ${
                                    b.rooms_booked ||
                                    0
                                }
                            </div>


                            <div>
                                💳 <b>Payment</b><br>

                                <span style="
                                    color:${
                                        isPaid
                                            ? '#27ae60'
                                            : payment === 'failed' ||
                                              payment === 'cancelled'
                                                ? '#e74c3c'
                                                : '#ff9f43'
                                    };
                                    font-weight:bold;
                                ">
                                    ${payment.toUpperCase()}
                                </span>
                            </div>

                        </div>

                        <div style="margin-top:12px;padding:13px;background:#f8fafc;border:1px solid #dbe5ee;border-radius:10px;font-size:13px;line-height:1.7;">
                            <b>🔒 Contact exchange</b><br>
                            Customer: ${contacts.is_shared ? window.TourSetuDOM.escapeHTML(contacts.customer_phone || '') : 'Not shared'}<br>
                            Hotel: ${contacts.is_shared ? window.TourSetuDOM.escapeHTML(contacts.owner_phone || '') : 'Not shared'}
                        </div>


                        ${
                            b.customer_email
                            ? `

                            <div style="
                                margin-top:12px;
                                font-size:13px;
                                color:#555;
                            ">
                                👤 <b>Customer:</b>
                                ${window.TourSetuDOM.escapeHTML(b.customer_email)}
                            </div>

                            `
                            : ''
                        }


                        ${
                            b.customer_id
                            ? `

                            <div style="
                                margin-top:6px;
                                font-size:11px;
                                color:#999;
                            ">
                                Customer ID:
                                ${String(b.customer_id).slice(0,8)}
                            </div>

                            `
                            : ''
                        }


                        <!-- CUSTOMER CANCELLATION -->

                        ${
                            isCancelled
                            ? `

                            <div style="
                                margin-top:15px;
                                background:#fff5f5;
                                color:#c0392b;
                                padding:14px;
                                border-radius:9px;
                                border:
                                    1px solid #ff7675;
                                font-size:13px;
                                font-weight:bold;
                            ">

                                🚫 CUSTOMER CANCELLATION

                                <div style="
                                    margin-top:6px;
                                    font-weight:normal;
                                    line-height:1.6;
                                ">
                                    ${
                                        b.cancellation_reason ||
                                        b.owner_message ||
                                        'Customer cancelled this booking request.'
                                    }
                                </div>

                                ${
                                    b.cancelled_by
                                    ? `
                                    <div style="
                                        margin-top:7px;
                                        font-size:11px;
                                        color:#777;
                                    ">
                                        Cancelled by:
                                        <b>
                                            ${b.cancelled_by}
                                        </b>
                                    </div>
                                    `
                                    : ''
                                }

                                ${
                                    b.cancelled_at
                                    ? `
                                    <div style="
                                        margin-top:4px;
                                        font-size:11px;
                                        color:#777;
                                    ">
                                        Cancelled at:
                                        ${
                                            new Date(
                                                b.cancelled_at
                                            ).toLocaleString(
                                                'en-IN'
                                            )
                                        }
                                    </div>
                                    `
                                    : ''
                                }

                            </div>

                            `
                            : ''
                        }


                        <!-- DENIED -->

                        ${
                            isDenied
                            ? `

                            <div style="
                                margin-top:15px;
                                background:#fff5f5;
                                color:#c0392b;
                                padding:14px;
                                border-radius:9px;
                                border:
                                    1px solid #ff7675;
                                font-size:13px;
                            ">

                                ❌ REQUEST DENIED

                                <div style="
                                    margin-top:5px;
                                    line-height:1.6;
                                ">
                                    ${
                                        b.owner_message ||
                                        'Request was denied by hotel owner.'
                                    }
                                </div>

                            </div>

                            `
                            : ''
                        }


                        <!-- APPROVED -->

                        ${
                            isApproved &&
                            !isCancelled
                            ? `

                            <div style="
                                margin-top:15px;
                                background:#f0fff4;
                                color:#27ae60;
                                padding:14px;
                                border-radius:9px;
                                border:
                                    1px solid #2ecc71;
                                font-size:13px;
                            ">

                                ${
                                    isPaid
                                    ? '✅ PAYMENT CONFIRMED'
                                    : '✅ REQUEST ACCEPTED'
                                }

                                <div style="
                                    margin-top:6px;
                                    color:#444;
                                ">
                                    ${
                                        b.owner_message ||
                                        (
                                            isPaid
                                            ? 'Customer payment has been confirmed. Hotel booking is confirmed.'
                                            : 'Request accepted. Customer can now proceed with payment.'
                                        )
                                    }
                                </div>


                                ${
                                    b.payment_contact_number
                                    ? `

                                    <div style="
                                        margin-top:7px;
                                    ">
                                        📞 Payment Number:
                                        <b>
                                            ${
                                                b.payment_contact_number
                                            }
                                        </b>
                                    </div>

                                    `
                                    : ''
                                }


                                ${
                                    b.payment_instructions
                                    ? `

                                    <div style="
                                        margin-top:7px;
                                    ">
                                        💳 Payment Instructions:
                                        ${
                                            b.payment_instructions
                                        }
                                    </div>

                                    `
                                    : ''
                                }

                            </div>

                            `
                            : ''
                        }


                        <!-- APPROVE / DENY -->

                        ${
                            canAct
                            ? `

                            <div style="
                                display:flex;
                                gap:10px;
                                margin-top:18px;
                            ">

                                <button
                                    data-ts-csp-click="
                                        approveCustomerHotelBooking(
                                            '${b.id}'
                                        )
                                    "
                                    style="
                                        flex:1;
                                        background:#2ecc71;
                                        color:white;
                                        border:none;
                                        padding:12px;
                                        border-radius:8px;
                                        font-weight:bold;
                                        cursor:pointer;
                                    "
                                >
                                    ✅ APPROVE
                                </button>


                                <button
                                    data-ts-csp-click="
                                        denyCustomerHotelBooking(
                                            '${b.id}'
                                        )
                                    "
                                    style="
                                        flex:1;
                                        background:#e74c3c;
                                        color:white;
                                        border:none;
                                        padding:12px;
                                        border-radius:8px;
                                        font-weight:bold;
                                        cursor:pointer;
                                    "
                                >
                                    ❌ DENY
                                </button>

                            </div>

                            `
                            : ''
                        }


                        <div style="
                            margin-top:15px;
                            padding-top:10px;
                            border-top:1px solid #eee;
                            font-size:11px;
                            color:#999;
                        ">

                            Booking ID:
                            ${
                                b.id
                                    ? String(
                                        b.id
                                    ).slice(0,8)
                                    : 'N/A'
                            }

                        </div>

                    </div>

                `;

            }
        );


        /* ============================================================
           4B. AGENCY HOTEL REQUEST CARDS
           ============================================================ */

        (agencyHotelRequests || [])
            .forEach(
                req => {

                    const status =
                        String(
                            req.status ||
                            'pending'
                        ).toLowerCase();


                    const paymentStatus =
                        String(
                            req.payment_status ||
                            'unpaid'
                        ).toLowerCase();


                    const isPending =
                        status === 'pending';


                    const isApproved =
                        status === 'approved' ||
                        status === 'confirmed';


                    const isCancelled =
                        status === 'cancelled' ||
                        status === 'cancelled_by_customer';


                    const isDenied =
                        status === 'denied' ||
                        status === 'rejected';


                    const isPaid =
                        paymentStatus === 'paid' ||
                        paymentStatus === 'success' ||
                        paymentStatus === 'completed';


                    html += `

                        <div style="
                            background:white;
                            padding:22px;
                            border-radius:15px;
                            border-left:6px solid ${
                                isCancelled || isDenied
                                    ? '#e74c3c'
                                    : isApproved
                                        ? '#3498db'
                                        : '#ff9f43'
                            };
                            margin-bottom:18px;
                            box-shadow:
                                0 3px 12px
                                rgba(0,0,0,0.05);
                        ">

                            <div style="
                                display:flex;
                                justify-content:
                                    space-between;
                                align-items:
                                    flex-start;
                                gap:15px;
                            ">

                                <div>

                                    <span style="
                                        display:inline-block;
                                        background:#ebf5fb;
                                        color:#2980b9;
                                        padding:4px 10px;
                                        border-radius:8px;
                                        font-size:10px;
                                        font-weight:bold;
                                    ">
                                        ${
                                            String(
                                                req.requester_type ||
                                                'agency'
                                            ).toUpperCase()
                                        }
                                        HOTEL REQUEST
                                    </span>


                                    <h3 style="
                                        margin:10px 0 5px;
                                        color:#2d3436;
                                    ">
                                        ${
                                            req.rooms?.room_type ||
                                            'Room Request'
                                        }
                                    </h3>


                                    <div style="
                                        font-size:13px;
                                        color:#636e72;
                                    ">
                                        Requester:
                                        <b>
                                            ${
                                                req.agency_contact ||
                                                req.requester_type ||
                                                'Agency'
                                            }
                                        </b>
                                    </div>

                                </div>


                                <div style="
                                    text-align:right;
                                ">

                                    <div style="
                                        font-weight:bold;
                                        color:#2ecc71;
                                        font-size:19px;
                                    ">
                                        ₹${
                                            Number(
                                                req.total_amount ||
                                                0
                                            ).toLocaleString(
                                                'en-IN'
                                            )
                                        }
                                    </div>

                                    <div style="
                                        margin-top:5px;
                                        font-size:10px;
                                        font-weight:bold;
                                        color:${
                                            isCancelled || isDenied
                                                ? '#e74c3c'
                                                : isApproved
                                                    ? '#3498db'
                                                    : '#ff9f43'
                                        };
                                    ">
                                        ${status.toUpperCase()}
                                    </div>

                                </div>

                            </div>


                            <div style="
                                margin-top:15px;
                                background:#f8f9fa;
                                padding:14px;
                                border-radius:9px;
                                font-size:13px;
                            ">

                                📅
                                <b>Check-in:</b>
                                ${
                                    req.check_in ||
                                    'N/A'
                                }

                                &nbsp;&nbsp;

                                📅
                                <b>Check-out:</b>
                                ${
                                    req.check_out ||
                                    'N/A'
                                }

                                <br><br>

                                🚪
                                <b>Rooms:</b>
                                ${
                                    req.quantity ||
                                    0
                                }

                                <br><br>

                                💳
                                <b>Payment:</b>
                                ${
                                    paymentStatus.toUpperCase()
                                }

                            </div>


                            ${
                                req.agency_contact
                                ? `

                                <div style="
                                    margin-top:12px;
                                    font-size:13px;
                                    color:#555;
                                ">
                                    👤 <b>Agency:</b>
                                    ${req.agency_contact}
                                </div>

                                `
                                : ''
                            }


                            <!-- AGENCY APPROVED -->

                            ${
                                isApproved &&
                                !isCancelled
                                ? `

                                <div style="
                                    margin-top:15px;
                                    background:#f0fff4;
                                    color:#27ae60;
                                    padding:13px;
                                    border-radius:8px;
                                ">

                                    ${
                                        isPaid
                                        ? '✅ PAYMENT CONFIRMED'
                                        : '✅ REQUEST ACCEPTED'
                                    }

                                    <div style="
                                        margin-top:5px;
                                    ">

                                        ${
                                            req.payment_details
                                            ? `
                                                Payment instructions:
                                                <b>
                                                    ${
                                                        req.payment_details
                                                    }
                                                </b>
                                            `
                                            : (
                                                isPaid
                                                ? 'Agency payment has been confirmed.'
                                                : 'Request accepted.'
                                            )
                                        }

                                    </div>

                                </div>

                                `
                                : ''
                            }


                            <!-- AGENCY CANCELLATION / DENIAL -->

                            ${
                                isCancelled || isDenied
                                ? `

                                <div style="
                                    margin-top:15px;
                                    background:#fff5f5;
                                    color:#c0392b;
                                    padding:13px;
                                    border-radius:8px;
                                    border:1px solid #ff7675;
                                ">

                                    ${
                                        isCancelled
                                        ? '🚫 REQUEST CANCELLED'
                                        : '❌ REQUEST DENIED'
                                    }

                                    <div style="
                                        margin-top:5px;
                                        line-height:1.6;
                                    ">
                                        ${
                                            req.cancellation_reason ||
                                            req.owner_message ||
                                            (
                                                isCancelled
                                                ? 'This hotel request was cancelled.'
                                                : 'This hotel request was denied.'
                                            )
                                        }
                                    </div>

                                    ${
                                        req.cancelled_at
                                        ? `
                                        <div style="
                                            margin-top:7px;
                                            font-size:11px;
                                            color:#777;
                                        ">
                                            Cancelled at:
                                            ${
                                                new Date(
                                                    req.cancelled_at
                                                ).toLocaleString(
                                                    'en-IN'
                                                )
                                            }
                                        </div>
                                        `
                                        : ''
                                    }

                                </div>

                                `
                                : ''
                            }


                            <!-- APPROVE / DENY -->

                            ${
                                isPending
                                ? `

                                <div style="
                                    display:flex;
                                    gap:10px;
                                    margin-top:18px;
                                ">

                                    <button
                                        data-ts-csp-click="
                                            processAgencyHotelRequestFromArrivals(
                                                '${req.request_id}',
                                                'approve'
                                            )
                                        "
                                        style="
                                            flex:1;
                                            background:#2ecc71;
                                            color:white;
                                            border:none;
                                            padding:12px;
                                            border-radius:8px;
                                            font-weight:bold;
                                            cursor:pointer;
                                        "
                                    >
                                        ✅ APPROVE
                                    </button>


                                    <button
                                        data-ts-csp-click="
                                            processAgencyHotelRequestFromArrivals(
                                                '${req.request_id}',
                                                'deny'
                                            )
                                        "
                                        style="
                                            flex:1;
                                            background:#e74c3c;
                                            color:white;
                                            border:none;
                                            padding:12px;
                                            border-radius:8px;
                                            font-weight:bold;
                                            cursor:pointer;
                                        "
                                    >
                                        ❌ DENY
                                    </button>

                                </div>

                                `
                                : ''
                            }


                            <div style="
                                margin-top:15px;
                                padding-top:10px;
                                border-top:1px solid #eee;
                                font-size:11px;
                                color:#999;
                            ">

                                Request ID:
                                ${
                                    req.request_id
                                        ? String(
                                            req.request_id
                                        ).slice(0,8)
                                        : 'N/A'
                                }

                            </div>

                        </div>

                    `;

                }
            );


        /* ============================================================
           5. EMPTY STATE
           ============================================================ */

        if (!html) {

            list.innerHTML = `
                <div style="
                    background:white;
                    padding:40px;
                    border-radius:15px;
                    text-align:center;
                    color:#777;
                ">

                    <h3>
                        No hotel booking requests yet.
                    </h3>

                    <p>
                        Customer and agency hotel requests
                        will appear here.
                    </p>

                </div>
            `;

        } else {

            list.innerHTML =
                html;

        }

    } catch (err) {

        console.error(
            "Arrivals & Payout Error:",
            err
        );

        list.innerHTML = `
            <div style="
                background:#fff5f5;
                color:#c0392b;
                padding:20px;
                border-radius:10px;
            ">

                ❌ Failed to load Arrivals & Payout:

                ${window.TourSetuDOM.escapeHTML(err?.message || 'Temporary loading error.')}

            </div>
        `;

    }
}
// 12. STYLES
const styleTag = document.createElement('style');
styleTag.innerHTML = `
    body { margin:0; font-family: 'Inter', sans-serif; }
    .nav-item { padding:15px; cursor:pointer; border-radius:8px; margin-bottom:5px; transition: 0.3s; font-size:14px; }
    .nav-item:hover { background: #4b5563; color: #ff9f43; }
    input, select, textarea { width: 100%; padding: 12px; margin: 8px 0; border: 1px solid #dfe6e9; border-radius: 12px; box-sizing:border-box; outline:none; font-size:14px; }
    .card { border-radius: 15px; box-shadow: 0 4px 12px rgba(0,0,0,0.05); }
    button { cursor: pointer; border: none; border-radius: 10px; font-weight: bold; transition: 0.2s; }
    button:hover { opacity: 0.8; transform: translateY(-1px); }
    .modal-overlay { position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:1000; display:flex; justify-content:center; align-items:center; padding:20px; }
    .modal-content { background:white; padding:30px; max-width:600px; width:100%; max-height:90vh; overflow-y:auto; }
`;
document.head.appendChild(styleTag); 
initApp();

/* =========================================================================
   🏨 AGENCY — REGISTERED HOTEL REQUEST CANCELLATION
   Customer-side cancellation for hotel_bookings created by an agency.
   The database remains the source of truth; the update is scoped by
   authenticated customer_id and records cancelled_by='customer'.
   ========================================================================= */

window.openAgencyHotelCancellationModal = function (bookingId) {
    const safeBookingId = String(bookingId || '').trim();
    if (!safeBookingId) return;

    let modal = document.getElementById('agency-hotel-cancel-confirm-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'agency-hotel-cancel-confirm-modal';
        modal.style.cssText = [
            'position:fixed','inset:0','background:rgba(15,23,42,.72)',
            'display:flex','align-items:center','justify-content:center',
            'z-index:100001','padding:20px','box-sizing:border-box'
        ].join(';');

        const card = document.createElement('div');
        card.style.cssText = [
            'width:100%','max-width:480px','background:#fff',
            'border-radius:18px','padding:26px','box-sizing:border-box',
            'box-shadow:0 24px 70px rgba(0,0,0,.28)'
        ].join(';');

        const title = document.createElement('h2');
        title.textContent = 'Cancel Hotel Booking Request?';
        title.style.cssText = 'margin:0;color:#c0392b;font-size:21px;';

        const message = document.createElement('p');
        message.textContent = 'Are you sure you want to cancel this hotel booking request? The hotel owner will see that the customer/agency cancelled the request.';
        message.style.cssText = 'margin:12px 0 0;color:#475569;line-height:1.6;font-size:14px;';

        const note = document.createElement('div');
        note.textContent = 'After confirmation, this request will be marked as CUSTOMER CANCELLED and cannot be accepted by the hotel.';
        note.style.cssText = 'margin-top:15px;padding:12px 14px;background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;color:#9a3412;font-size:12px;line-height:1.5;font-weight:700;';

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:10px;margin-top:22px;';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.id = 'agency-hotel-cancel-confirm-btn';
        confirmBtn.textContent = 'CONFIRM';
        confirmBtn.style.cssText = 'flex:1;background:#c0392b;color:#fff;border:none;padding:12px;border-radius:10px;font-weight:900;cursor:pointer;min-height:44px;';

        const denyBtn = document.createElement('button');
        denyBtn.type = 'button';
        denyBtn.textContent = 'DENY / KEEP REQUEST';
        denyBtn.style.cssText = 'flex:1;background:#eef2f7;color:#334155;border:none;padding:12px;border-radius:10px;font-weight:800;cursor:pointer;min-height:44px;';

        denyBtn.addEventListener('click', () => modal.remove());
        confirmBtn.addEventListener('click', () => window.confirmAgencyHotelCancellation(safeBookingId, confirmBtn));

        actions.append(confirmBtn, denyBtn);
        card.append(title, message, note, actions);
        modal.appendChild(card);
        document.body.appendChild(modal);
    }

    modal.dataset.bookingId = safeBookingId;
    modal.style.display = 'flex';
    window.setTimeout(() => document.getElementById('agency-hotel-cancel-confirm-btn')?.focus(), 0);
};

window.confirmAgencyHotelCancellation = async function (bookingId, triggerButton) {
    const client = getClient();
    const safeBookingId = String(bookingId || '').trim();
    if (!client || !safeBookingId) return;

    const button = triggerButton instanceof HTMLButtonElement
        ? triggerButton
        : document.getElementById('agency-hotel-cancel-confirm-btn');

    if (button?.disabled) return;
    if (button) {
        button.disabled = true;
        button.textContent = 'CANCELLING…';
        button.setAttribute('aria-busy', 'true');
    }

    try {
        const { data: { user }, error: authError } = await client.auth.getUser();
        if (authError) throw authError;
        if (!user?.id) throw new Error('Your login session has expired. Please login again.');

        const { data: booking, error: fetchError } = await client
            .from('hotel_bookings')
            .select('id,customer_id,booking_status,cancelled_by')
            .eq('id', safeBookingId)
            .eq('customer_id', user.id)
            .maybeSingle();

        if (fetchError) throw fetchError;
        if (!booking) throw new Error('Hotel booking request not found or access is not permitted.');

        const currentStatus = String(booking.booking_status || '').toLowerCase();
        if (!['pending','approved','confirmed'].includes(currentStatus)) {
            throw new Error('This booking request can no longer be cancelled.');
        }

        const cancellationMessage =
            'Customer cancelled this Registered Hotel booking request.';

        const { data: updatedBooking, error: updateError } = await client
            .from('hotel_bookings')
            .update({
                booking_status: 'cancelled',
                cancelled_by: 'customer',
                cancelled_at: new Date().toISOString(),
                cancellation_reason: cancellationMessage,
                owner_message: cancellationMessage
            })
            .eq('id', safeBookingId)
            .eq('customer_id', user.id)
            .in('booking_status', ['pending','approved','confirmed'])
            .select('id,booking_status,cancelled_by,cancelled_at')
            .maybeSingle();

        if (updateError) throw updateError;
        if (!updatedBooking || updatedBooking.cancelled_by !== 'customer') {
            throw new Error('Cancellation could not be verified. Please refresh and try again.');
        }

        document.getElementById('agency-hotel-cancel-confirm-modal')?.remove();
        alert('✅ Hotel booking request cancelled. The hotel dashboard will show CUSTOMER CANCELLED.');
        await window.renderAgencyHotelBookingRequests();

    } catch (error) {
        console.error('Agency hotel booking cancellation failed:', error);
        alert('Unable to cancel this hotel booking request: ' + String(error?.message || 'Temporary error.'));
        if (button) {
            button.disabled = false;
            button.textContent = 'CONFIRM';
            button.removeAttribute('aria-busy');
        }
    }
};

/* =========================================================================
   🏨 HOTEL DASHBOARD — BOOKING REQUEST ITEM
   CUSTOMER + AGENCY REQUESTS
   ========================================================================= */

window.openHotelBookingRequestSection = async function () {

    const client = getClient();

    if (!client) {
        console.error("Supabase client not available.");
        return;
    }

    const userResult =
        await client.auth.getUser();

    const user =
        userResult?.data?.user;

    if (!user) {
        alert("Please login first.");
        return;
    }

    /*
     * IMPORTANT:
     * Existing Hotel Dashboard ka actual main content container:
     *
     *     #hotel-main-content
     *
     * Isi container mein baaki hotel tabs bhi render hote hain.
     */

    const container =
        document.getElementById(
            'hotel-main-content'
        );

    if (!container) {

        console.error(
            "Hotel dashboard content container not found: #hotel-main-content"
        );

        alert(
            "Hotel dashboard content container not found."
        );

        return;
    }

    /*
     * Existing hotel dashboard ke content area
     * ko Booking Request screen mein render karega.
     */

    await window.renderHotelBookingRequests(
        container,
        user
    );
};


/* =========================================================================
   🏨 HOTEL DASHBOARD — BOOKING REQUEST ITEM
   ========================================================================= */

window.hotelBookingRequestItemHTML = `

    <div
        data-ts-csp-click="openHotelBookingRequestSection()"
        style="
            cursor:pointer;
            background:white;
            padding:22px;
            border-radius:15px;
            box-shadow:0 4px 15px rgba(0,0,0,0.08);
            border-left:5px solid #3498db;
            transition:0.2s;
            margin-bottom:15px;
        "
    >

        <div style="
            font-size:32px;
            margin-bottom:10px;
        ">
            🏨
        </div>

        <h3 style="
            margin:0;
            color:#2d3436;
        ">
            Booking Request
        </h3>

        <p style="
            margin:7px 0 0;
            color:#7f8c8d;
            font-size:13px;
        ">
            View and manage customer and agency booking requests
        </p>

    </div>

`;


/* =========================================================================
   🏨 HOTEL DASHBOARD — BOOKING REQUEST
   CUSTOMER + AGENCY REQUESTS
   Source: hotel_bookings table
   ========================================================================= */


/* =========================================================================
   1. BOOKING REQUEST TAB
   ========================================================================= */

window.openHotelBookingRequestSection = async function () {

    const client =
        getClient();

    if (!client) {

        console.error(
            "Supabase client not available."
        );

        return;
    }


    const {
        data: {
            user
        }
    } =
        await client.auth.getUser();


    if (!user) {

        alert(
            "Please login first."
        );

        return;
    }


    /*
       IMPORTANT FIX

       Existing Hotel Dashboard mein
       actual content container:

       #hotel-main-content
    */

    const container =
        document.getElementById(
            'hotel-main-content'
        );


    if (!container) {

        console.error(
            "Hotel dashboard content container not found: #hotel-main-content"
        );

        alert(
            "Hotel dashboard content container not found."
        );

        return;
    }


    /*
       Existing dashboard ke andar hi
       Booking Request render hoga.
    */

    container.style.display =
        'block';


    await window.renderHotelBookingRequests(
        container,
        user
    );

};


/* =========================================================================
   2. RENDER BOOKING REQUESTS
   ========================================================================= */

window.renderHotelBookingRequests =
    async function (
        container,
        user
    ) {

        const client =
            getClient();


        if (!container) {

            console.error(
                "Booking Request container not found."
            );

            return;
        }


        container.innerHTML = `

            <div style="
                max-width:1100px;
                margin:auto;
            ">

                <h1 style="
                    margin:0;
                    color:#1e272e;
                ">
                    🏨 Booking Requests
                </h1>


                <p style="
                    color:#7f8c8d;
                    margin-top:6px;
                    margin-bottom:25px;
                ">
                    Manage customer and agency hotel booking requests.
                </p>


                <div id="hotel-booking-request-list">

                    Loading booking requests...

                </div>

            </div>

        `;


        const list =
            document.getElementById(
                'hotel-booking-request-list'
            );


        if (!list) {
            return;
        }


        try {

            /* =============================================================
               1. HOTEL PROFILE
               ============================================================= */

            const {
                data: hotel,
                error: hotelError
            } =
                await client
                    .from('hotels')
                    .select('hotel_id,owner_id,hotel_name,address,nearest_temple,total_rooms,available_rooms,room_price_per_night,hotel_photos,parking_photos,phone_masked,is_stop_sell,created_at,current_season,proximity_distance,hide_from_search,city,front_pictures_urls,status,room_image')
                    .eq(
                        'owner_id',
                        user.id
                    )
                    .maybeSingle();


            if (hotelError) {
                throw hotelError;
            }


            if (!hotel) {

                list.innerHTML = `

                    <div style="
                        background:white;
                        padding:30px;
                        border-radius:15px;
                        color:#e74c3c;
                    ">

                        Hotel profile not found.

                    </div>

                `;

                return;
            }


            const hotelId =
                hotel.hotel_id ||
                hotel.id;


            /* =============================================================
               2. FETCH HOTEL BOOKINGS
               ============================================================= */

            const {
                data: bookings,
                error: bookingError
            } =
                await client
                    .from('hotel_bookings')
                    .select('*')
                    .order(
                        'created_at',
                        {
                            ascending:false
                        }
                    );


            if (bookingError) {
                throw bookingError;
            }


            /* =============================================================
               3. ROOM CATEGORY MAPPING
               ============================================================= */

            const categoryIds =
                (bookings || [])
                    .map(
                        booking =>
                            booking.room_category_id
                    )
                    .filter(Boolean);


            let categories = [];


            if (
                categoryIds.length > 0
            ) {

                const {
                    data: categoryData,
                    error: categoryError
                } =
                    await client
                        .from('room_categories')
                        .select(
                            'id,hotel_id,room_type'
                        )
                        .in(
                            'id',
                            categoryIds
                        );


                if (categoryError) {
                    throw categoryError;
                }


                categories =
                    categoryData || [];

            }


            const categoryMap = {};


            categories.forEach(
                category => {

                    categoryMap[
                        category.id
                    ] =
                        category;

                }
            );


            /* =============================================================
               4. ONLY THIS HOTEL'S BOOKINGS
               ============================================================= */

            const hotelBookings =
                (bookings || [])
                    .filter(
                        booking => {

                            const category =
                                categoryMap[
                                    booking.room_category_id
                                ];


                            const directHotelMatch =
                                booking.hotel_id &&
                                String(
                                    booking.hotel_id
                                ) ===
                                String(
                                    hotelId
                                );


                            const categoryHotelMatch =
                                category &&
                                String(
                                    category.hotel_id
                                ) ===
                                String(
                                    hotelId
                                );


                            return (
                                directHotelMatch ||
                                categoryHotelMatch
                            );

                        }
                    );


            /* =============================================================
               5. EMPTY STATE
               ============================================================= */

            if (
                hotelBookings.length === 0
            ) {

                list.innerHTML = `

                    <div style="
                        background:white;
                        padding:45px;
                        border-radius:15px;
                        text-align:center;
                        box-shadow:
                            0 4px 15px
                            rgba(0,0,0,0.05);
                    ">

                        <div style="
                            font-size:50px;
                        ">
                            🏨
                        </div>


                        <h3 style="
                            color:#2d3436;
                            margin-bottom:8px;
                        ">
                            No Booking Requests
                        </h3>


                        <p style="
                            color:#777;
                        ">
                            Customer and agency booking requests
                            will appear here.
                        </p>

                    </div>

                `;

                return;
            }


            /* =============================================================
               6. BUILD REQUEST CARDS
               ============================================================= */

            list.innerHTML =
                hotelBookings
                    .map(
                        booking => {

                            const status =
                                String(
                                    booking.booking_status ||
                                    'pending'
                                ).toLowerCase();


                            const requesterType =
                                String(
                                    booking.requester_type ||
                                    (
                                        booking.agency_id
                                            ? 'agency'
                                            : 'customer'
                                    )
                                ).toLowerCase();


                            const isPending =
                                status === 'pending';


                            const isApproved =
                                status === 'approved' ||
                                status === 'confirmed';


                            const isDenied =
                                status === 'denied' ||
                                status === 'rejected';


                            const isCancelled =
                                status === 'cancelled' ||
                                status ===
                                'cancelled_by_customer';


                            const amount =
                                Number(
                                    booking.total_amount ||
                                    0
                                );


                            const rooms =
                                Number(
                                    booking.rooms_booked ||
                                    booking.room_booked ||
                                    0
                                );


                            const totalNights =
                                Number(
                                    booking.total_nights ||
                                    0
                                );


                            let borderColor =
                                '#ff9f43';


                            if (isApproved) {

                                borderColor =
                                    '#3498db';

                            }


                            if (isDenied) {

                                borderColor =
                                    '#e74c3c';

                            }


                            if (isCancelled) {

                                borderColor =
                                    '#636e72';

                            }


                            const roomType =
                                booking.room_type ||
                                categoryMap[
                                    booking.room_category_id
                                ]?.room_type ||
                                'Room Booking';


                            return `

                                <div style="
                                    background:white;
                                    padding:24px;
                                    border-radius:15px;
                                    border-left:
                                        6px solid
                                        ${borderColor};
                                    margin-bottom:18px;
                                    box-shadow:
                                        0 4px 15px
                                        rgba(0,0,0,0.05);
                                ">


                                    <!-- REQUESTER TYPE -->

                                    <span style="
                                        display:inline-block;
                                        background:
                                            ${
                                                requesterType ===
                                                'agency'
                                                    ? '#ebf5fb'
                                                    : '#e8f5e9'
                                            };
                                        color:
                                            ${
                                                requesterType ===
                                                'agency'
                                                    ? '#2980b9'
                                                    : '#2e7d32'
                                            };
                                        padding:6px 12px;
                                        border-radius:12px;
                                        font-size:10px;
                                        font-weight:bold;
                                    ">

                                        ${
                                            requesterType ===
                                            'agency'
                                                ? '🏢 AGENCY REQUEST'
                                                : '👤 CUSTOMER REQUEST'
                                        }

                                    </span>


                                    <!-- HEADER -->

                                    <div style="
                                        display:flex;
                                        justify-content:space-between;
                                        align-items:flex-start;
                                        gap:20px;
                                        flex-wrap:wrap;
                                        margin-top:12px;
                                    ">

                                        <div>

                                            <h3 style="
                                                margin:
                                                    0 0 7px;
                                                color:#2d3436;
                                            ">

                                                ${
                                                    booking.hotel_name ||
                                                    'Registered Hotel Booking'
                                                }

                                            </h3>


                                            <div style="
                                                color:#636e72;
                                                font-size:13px;
                                            ">

                                                ${window.TourSetuDOM.escapeHTML(roomType)}

                                            </div>

                                        </div>


                                        <div style="
                                            text-align:right;
                                        ">

                                            <div style="
                                                font-size:22px;
                                                font-weight:bold;
                                                color:#27ae60;
                                            ">

                                                ₹${amount.toLocaleString(
                                                    'en-IN'
                                                )}

                                            </div>


                                            <div style="
                                                margin-top:6px;
                                                display:inline-block;
                                                background:#f1f2f6;
                                                padding:6px 10px;
                                                border-radius:8px;
                                                font-size:10px;
                                                font-weight:bold;
                                                color:${borderColor};
                                            ">

                                                ${status.toUpperCase()}

                                            </div>

                                        </div>

                                    </div>


                                    <!-- BOOKING DETAILS -->

                                    <div style="
                                        margin-top:20px;
                                        padding:18px;
                                        background:#f8f9fa;
                                        border-radius:10px;
                                        display:grid;
                                        grid-template-columns:
                                            repeat(
                                                auto-fit,
                                                minmax(180px,1fr)
                                            );
                                        gap:15px;
                                    ">


                                        <div>

                                            <div style="
                                                font-size:10px;
                                                color:#888;
                                                font-weight:bold;
                                            ">
                                                CHECK-IN DATE
                                            </div>


                                            <div style="
                                                margin-top:5px;
                                                color:#2d3436;
                                                font-weight:bold;
                                            ">

                                                📅
                                                ${
                                                    booking.check_in_date ||
                                                    'N/A'
                                                }

                                            </div>

                                        </div>


                                        <div>

                                            <div style="
                                                font-size:10px;
                                                color:#888;
                                                font-weight:bold;
                                            ">
                                                CHECK-OUT DATE
                                            </div>


                                            <div style="
                                                margin-top:5px;
                                                color:#2d3436;
                                                font-weight:bold;
                                            ">

                                                📅
                                                ${
                                                    booking.check_out_date ||
                                                    'N/A'
                                                }

                                            </div>

                                        </div>


                                        <div>

                                            <div style="
                                                font-size:10px;
                                                color:#888;
                                                font-weight:bold;
                                            ">
                                                ROOMS BOOKED
                                            </div>


                                            <div style="
                                                margin-top:5px;
                                                color:#2d3436;
                                                font-weight:bold;
                                            ">

                                                🛏️ ${rooms}

                                            </div>

                                        </div>


                                        <div>

                                            <div style="
                                                font-size:10px;
                                                color:#888;
                                                font-weight:bold;
                                            ">
                                                TOTAL NIGHTS
                                            </div>


                                            <div style="
                                                margin-top:5px;
                                                color:#2d3436;
                                                font-weight:bold;
                                            ">

                                                🌙 ${totalNights}

                                            </div>

                                        </div>


                                        <div>

                                            <div style="
                                                font-size:10px;
                                                color:#888;
                                                font-weight:bold;
                                            ">
                                                TOTAL AMOUNT
                                            </div>


                                            <div style="
                                                margin-top:5px;
                                                color:#27ae60;
                                                font-weight:bold;
                                            ">

                                                ₹${amount.toLocaleString(
                                                    'en-IN'
                                                )}

                                            </div>

                                        </div>

                                    </div>


                                    <!-- CUSTOMER / AGENCY -->

                                    ${
                                        booking.customer_email ||
                                        booking.agency_contact ||
                                        booking.customer_id ||
                                        booking.agency_id

                                        ? `

                                        <div style="
                                            margin-top:15px;
                                            padding:12px 15px;
                                            background:#fafafa;
                                            border-radius:9px;
                                            font-size:13px;
                                            color:#555;
                                        ">

                                            <b>

                                                ${
                                                    requesterType ===
                                                    'agency'
                                                        ? '🏢 Agency'
                                                        : '👤 Customer'
                                                }

                                            </b>


                                            ${
                                                booking.customer_email
                                                    ? `

                                                    <span style="
                                                        margin-left:8px;
                                                    ">

                                                        ${window.TourSetuDOM.escapeHTML(booking.customer_email)}

                                                    </span>

                                                    `
                                                    : ''
                                            }


                                            ${
                                                booking.agency_contact
                                                    ? `

                                                    <span style="
                                                        margin-left:8px;
                                                    ">

                                                        ${booking.agency_contact}

                                                    </span>

                                                    `
                                                    : ''
                                            }

                                        </div>

                                        `
                                        : ''
                                    }


                                    <!-- APPROVED -->

                                    ${
                                        isApproved

                                            ? `

                                            <div style="
                                                margin-top:18px;
                                                background:#f0fff4;
                                                border:
                                                    1px solid #2ecc71;
                                                padding:15px;
                                                border-radius:10px;
                                                color:#27ae60;
                                            ">

                                                <b>
                                                    ✅ BOOKING APPROVED
                                                </b>


                                                ${
                                                    booking.payment_contact_number

                                                        ? `

                                                        <div style="
                                                            margin-top:7px;
                                                            color:#444;
                                                        ">

                                                            📞 Payment Contact:

                                                            <b>

                                                                ${
                                                                    booking.payment_contact_number
                                                                }

                                                            </b>

                                                        </div>

                                                        `
                                                        : ''
                                                }

                                            </div>

                                            `
                                            : ''
                                    }


                                    <!-- DENIED -->

                                    ${
                                        isDenied

                                            ? `

                                            <div style="
                                                margin-top:18px;
                                                background:#fff5f5;
                                                border:
                                                    1px solid #ff7675;
                                                padding:15px;
                                                border-radius:10px;
                                                color:#c0392b;
                                            ">

                                                <b>
                                                    ❌ BOOKING DENIED
                                                </b>

                                            </div>

                                            `
                                            : ''
                                    }


                                    <!-- CANCELLED -->

                                    ${
                                        isCancelled

                                            ? `

                                            <div style="
                                                margin-top:18px;
                                                background:${String(booking.cancelled_by || '').toLowerCase() === 'customer' ? '#fff1f2' : '#f5f5f5'};
                                                border:1px solid ${String(booking.cancelled_by || '').toLowerCase() === 'customer' ? '#fb7185' : '#b2bec3'};
                                                padding:15px;
                                                border-radius:10px;
                                                color:${String(booking.cancelled_by || '').toLowerCase() === 'customer' ? '#be123c' : '#636e72'};
                                            ">

                                                <b>
                                                    ${
                                                        String(booking.cancelled_by || '').toLowerCase() === 'customer'
                                                            ? '🚫 CUSTOMER CANCELLED'
                                                            : '🚫 BOOKING CANCELLED'
                                                    }
                                                </b>

                                                ${
                                                    String(booking.cancelled_by || '').toLowerCase() === 'customer'
                                                        ? `<div style="margin-top:6px;font-size:12px;line-height:1.5;">The customer/agency cancelled this hotel booking request.</div>`
                                                        : ''
                                                }

                                            </div>

                                            `
                                            : ''
                                    }


                                    <!-- ACCEPT / DENY -->

                                    ${
                                        isPending

                                            ? `

                                            <div style="
                                                display:flex;
                                                gap:10px;
                                                margin-top:20px;
                                            ">


                                                <button
                                                    type="button"
                                                    data-hotel-booking-action="accept"
                                                    data-booking-id="${window.TourSetuDOM.escapeHTML(String(booking.id))}"
                                                    style="
                                                        flex:1;
                                                        background:#2ecc71;
                                                        color:white;
                                                        border:none;
                                                        padding:13px;
                                                        border-radius:8px;
                                                        font-weight:bold;
                                                        cursor:pointer;
                                                    "
                                                >

                                                    ✅ ACCEPT

                                                </button>


                                                <button
                                                    type="button"
                                                    data-hotel-booking-action="deny"
                                                    data-booking-id="${window.TourSetuDOM.escapeHTML(String(booking.id))}"
                                                    style="
                                                        flex:1;
                                                        background:#e74c3c;
                                                        color:white;
                                                        border:none;
                                                        padding:13px;
                                                        border-radius:8px;
                                                        font-weight:bold;
                                                        cursor:pointer;
                                                    "
                                                >

                                                    ❌ DENY

                                                </button>

                                            </div>

                                            `
                                            : ''
                                    }


                                    <div style="
                                        margin-top:15px;
                                        padding-top:12px;
                                        border-top:1px solid #eee;
                                        font-size:11px;
                                        color:#999;
                                    ">

                                        Booking ID:

                                        ${
                                            booking.id
                                                ? String(
                                                    booking.id
                                                ).slice(0,8)
                                                : 'N/A'
                                        }

                                    </div>


                                </div>

                            `;

                        }
                    )
                    .join('');


        } catch (err) {

            console.error(
                "Hotel Booking Request Error:",
                err
            );


            list.innerHTML = `

                <div style="
                    background:#fff5f5;
                    color:#c0392b;
                    padding:20px;
                    border-radius:10px;
                ">

                    ❌ Failed to load booking requests.

                    <div style="
                        margin-top:7px;
                    ">

                        ${window.TourSetuDOM.escapeHTML(err?.message || 'Temporary loading error.')}

                    </div>

                </div>

            `;

        }

    };


/* =========================================================================
   3. ACCEPT BOOKING
   ========================================================================= */

window.openHotelBookingApproval =
    async function (
        bookingId
    ) {

        const client =
            getClient();


        const paymentNumber =
            window.prompt(
                "Enter customer/agency contact number for payment:"
            );


        if (
            paymentNumber === null
        ) {
            return;
        }


        const cleanNumber =
            String(
                paymentNumber
            ).trim();


        if (!cleanNumber) {

            alert(
                "Please enter a valid contact number."
            );

            return;
        }


        const confirmApproval =
            window.confirm(
                "Confirm this booking as APPROVED?"
            );


        if (!confirmApproval) {
            return;
        }


        try {

            const {
                error
            } =
                await client
                    .from('hotel_bookings')
                    .update({

                        booking_status:
                            'approved',

                        payment_contact_number:
                            cleanNumber

                    })
                    .eq(
                        'id',
                        bookingId
                    );


            if (error) {
                throw error;
            }

            await window.sendTourSetuBookingDecisionNotification(bookingId, 'hotel');

            alert(
                "Booking approved successfully."
            );


            await openHotelBookingRequestSection();


        } catch (error) {

            console.error(
                "Booking approval failed:",
                error
            );


            alert(
                "Booking approval failed: " +
                error.message
            );

        }

    };


/* =========================================================================
   4. DENY BOOKING
   ========================================================================= */

window.denyHotelBookingRequest =
    async function (
        bookingId
    ) {

        const confirmDeny =
            window.confirm(
                "Are you sure you want to DENY this booking request?"
            );


        if (!confirmDeny) {
            return;
        }


        const client =
            getClient();


        try {

            const {
                error
            } =
                await client
                    .from('hotel_bookings')
                    .update({

                        booking_status:
                            'denied'

                    })
                    .eq(
                        'id',
                        bookingId
                    );


            if (error) {
                throw error;
            }

            await window.sendTourSetuBookingDecisionNotification(bookingId, 'hotel');

            alert(
                "Booking request denied."
            );


            await openHotelBookingRequestSection();


        } catch (error) {

            console.error(
                "Booking deny failed:",
                error
            );


            alert(
                "Booking deny failed: " +
                error.message
            );

        }

    };

/* =========================================================================
   🏨 ACCEPT HOTEL BOOKING — PAYMENT CONTACT NUMBER
   ========================================================================= */

window.openHotelBookingApproval =
    async function (
        bookingId
    ) {

        let modal =
            document.getElementById(
                'hotel-booking-approval-modal'
            );


        if (modal) {
            modal.remove();
        }


        modal =
            document.createElement(
                'div'
            );


        modal.id =
            'hotel-booking-approval-modal';


        modal.style = `
            position:fixed;
            inset:0;
            background:rgba(0,0,0,0.75);
            display:flex;
            align-items:center;
            justify-content:center;
            z-index:100000;
            padding:20px;
        `;


        modal.innerHTML = `

            <div style="
                width:100%;
                max-width:480px;
                background:white;
                border-radius:18px;
                padding:28px;
                box-shadow:
                    0 20px 50px
                    rgba(0,0,0,0.3);
            ">

                <h2 style="
                    margin-top:0;
                    color:#27ae60;
                ">
                    ✅ Accept Booking Request
                </h2>


                <p style="
                    color:#666;
                    line-height:1.5;
                    font-size:14px;
                ">
                    Enter the contact number that the customer/agency
                    should use for payment.
                </p>


                <label style="
                    display:block;
                    margin-top:18px;
                    font-size:12px;
                    font-weight:bold;
                    color:#555;
                ">
                    PAYMENT CONTACT NUMBER
                </label>


                <input
                    id="hotel-booking-payment-contact"
                    type="tel"
                    placeholder="Enter payment contact number (optional)"
                    style="
                        width:100%;
                        box-sizing:border-box;
                        margin-top:7px;
                        padding:12px;
                        border:1px solid #ddd;
                        border-radius:8px;
                        font-size:14px;
                        outline:none;
                    "
                >

                <label style="display:block;margin-top:16px;font-size:12px;font-weight:bold;color:#555;">
                    HOTEL CONTACT NUMBER (SHARED AFTER APPROVAL)
                    <input id="hotel-booking-owner-contact" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="Enter your hotel contact number" style="width:100%;box-sizing:border-box;margin-top:7px;padding:12px;border:1px solid #ddd;border-radius:8px;font-size:14px;">
                </label>

                <div style="
                    display:flex;
                    gap:10px;
                    margin-top:22px;
                ">

                    <button
                        data-ts-csp-click="
                            confirmHotelBookingApproval(
                                '${bookingId}'
                            )
                        "
                        style="
                            flex:1;
                            background:#2ecc71;
                            color:white;
                            border:none;
                            padding:12px;
                            border-radius:8px;
                            font-weight:bold;
                            cursor:pointer;
                        "
                    >
                        CONFIRM APPROVAL
                    </button>


                    <button
                        data-ts-csp-click="
                            document
                                .getElementById(
                                    'hotel-booking-approval-modal'
                                )
                                .remove()
                        "
                        style="
                            flex:1;
                            background:#eee;
                            color:#444;
                            border:none;
                            padding:12px;
                            border-radius:8px;
                            font-weight:bold;
                            cursor:pointer;
                        "
                    >
                        CANCEL
                    </button>

                </div>

            </div>

        `;


        document.body.appendChild(
            modal
        );


        setTimeout(
            function() {

                const input =
                    document.getElementById(
                        'hotel-booking-payment-contact'
                    );


                if (input) {
                    input.focus();
                }

            },
            100
        );

    };


/* =========================================================================
   🏨 CONFIRM HOTEL BOOKING APPROVAL
   ========================================================================= */

window.confirmHotelBookingApproval =
    async function (
        bookingId
    ) {

        const input =
            document.getElementById(
                'hotel-booking-payment-contact'
            );


        if (!input) {

            alert(
                "Payment contact field not found."
            );

            return;
        }


        const paymentContact = input.value.trim();
        const ownerContactInput = document.getElementById("hotel-booking-owner-contact");
        const ownerContact = String(ownerContactInput?.value || "").trim();
        const ownerContactDigits = ownerContact.replace(/\D/g, "");
        if (ownerContactDigits.length < 8 || ownerContactDigits.length > 15) {
            alert("Please enter a valid hotel contact number (8–15 digits).");
            ownerContactInput?.focus();
            return;
        }


        const finalConfirm =
            confirm(
                "Approve this hotel booking request?\n\n" +
                "Hotel Contact Number:\n" +
                ownerContact +
                "\n\n" +
                "Payment Contact Number (optional):\n" +
                (paymentContact || "Not provided") +
                "\n\n" +
                "Click OK to approve."
            );


        if (!finalConfirm) {
            return;
        }


        const client =
            getClient();


        try {

            const {
                data: {
                    user
                }
            } =
                await client.auth.getUser();


            if (!user) {

                alert(
                    "Please login first."
                );

                return;
            }


            const { error } = await client.rpc('approve_hotel_booking_with_contact', {
                p_booking_id: bookingId,
                p_owner_phone: ownerContact,
                p_payment_contact_number: paymentContact || null,
                p_payment_instructions: null
            });


            if (error) {
                throw error;
            }

            await window.sendTourSetuBookingDecisionNotification(bookingId, 'hotel');

            const modal =
                document.getElementById(
                    'hotel-booking-approval-modal'
                );


            if (modal) {
                modal.remove();
            }


            alert(
                "Booking approved successfully."
            );


            await openHotelBookingRequestSection();


        } catch (error) {

            console.error(
                "Hotel booking approval error:",
                error
            );


            alert(
                "Booking approval failed: " +
                error.message
            );

        }

    };

          
/* =========================================================================
   🏨 DENY HOTEL BOOKING REQUEST
   ========================================================================= */

window.denyHotelBookingRequest =
    async function(bookingId) {

        const confirmed =
            confirm(
                "Are you sure you want to deny this booking request?"
            );


        if (!confirmed) {
            return;
        }


        const client =
            getClient();


        try {

            const {
                data: {
                    user
                }
            } =
                await client.auth.getUser();


            if (!user) {

                alert(
                    "Please login first."
                );

                return;
            }


            const {
                data: booking,
                error: fetchError
            } =
                await client
                    .from('hotel_bookings')
                    .select('*')
                    .eq(
                        'id',
                        bookingId
                    )
                    .single();


            if (fetchError) {
                throw fetchError;
            }


            if (!booking) {

                alert(
                    "Booking request not found."
                );

                return;
            }


            const currentStatus =
                String(
                    booking.booking_status ||
                    'pending'
                ).toLowerCase();


            if (currentStatus !== 'pending') {

                alert(
                    "This booking request has already been processed."
                );

                return;
            }


            const {
                error: updateError
            } =
                await client
                    .from('hotel_bookings')
                    .update({

                        booking_status:
                            'denied',

                        owner_message:
                            'This hotel booking request has been ' +
                            'denied by the hotel owner.'

                    })
                    .eq(
                        'id',
                        bookingId
                    );


            if (updateError) {
                throw updateError;
            }

            await window.sendTourSetuBookingDecisionNotification(bookingId, 'hotel');

            alert(
                "❌ Booking request denied successfully."
            );


            const container =
                document.querySelector(
                    '#hotel-booking-request-list'
                )?.parentElement;


            if (container) {

                window.renderHotelBookingRequests(
                    container,
                    user
                );

            }


        } catch (err) {

            console.error(
                "Hotel Booking Denial Error:",
                err
            );


            alert(
                "Booking denial failed: " +
                err.message
            );

        }

    };
/* =========================================================================
   🏨 OPEN BOOKING REQUEST SECTION
   ========================================================================= */

window.openHotelBookingRequestSection = async function() {

    const client = getClient();

    if (!client) {
        alert("Database connection error.");
        return;
    }

    const {
        data: {
            user
        }
    } = await client.auth.getUser();

    if (!user) {
        alert("Please login first.");
        return;
    }


    const container =
        document.getElementById(
            'hotel-main-content'
        );


    if (!container) {

        console.error(
            "hotel-main-content not found."
        );

        alert(
            "Hotel dashboard content container not found."
        );

        return;
    }


    await window.renderHotelBookingRequests(
        container,
        user
    );

};
/* =========================================================================
   🏨 AGENCY HOTEL BOOKING REQUESTS
   Shows Agency's own Registered Hotel booking requests
   Source: hotel_bookings table ONLY
   ========================================================================= */

window.renderAgencyHotelBookingRequests = async function () {

    try {

        const client = getClient();

        if (!client) {
            alert("Database connection error.");
            return;
        }

        const {
            data: {
                user
            },
            error: authError
        } = await client.auth.getUser();

        if (authError || !user) {
            alert("Please login again.");
            return;
        }

        const container =
            document.getElementById('main-content');

        if (!container) {
            console.error(
                "Agency main content container not found."
            );

            alert(
                "Agency dashboard content container not found."
            );

            return;
        }

        /* ============================================================
           FETCH AGENCY'S HOTEL BOOKING REQUESTS
           hotel_bookings table ONLY
           ============================================================ */

        const {
            data: bookings,
            error
        } = await client
            .from('hotel_bookings')
            .select('*')
            .eq('customer_id', user.id)
            .order('created_at', {
                ascending: false
            });

        if (error) {
            console.error(
                "Agency hotel booking request error:",
                error
            );

            throw error;
        }

        /* ============================================================
           HEADER
           ============================================================ */

        container.innerHTML = `
            <div style="
                display:flex;
                justify-content:space-between;
                align-items:center;
                margin-bottom:20px;
                gap:15px;
                flex-wrap:wrap;
            ">

                <div>
                    <h1 style="
                        margin:0;
                        color:#e67e22;
                    ">
                        📋 My Hotel Booking Requests
                    </h1>

                    <p style="
                        margin:6px 0 0;
                        color:#777;
                        font-size:14px;
                    ">
                        Track all your Registered Hotel booking requests
                    </p>
                </div>

                <button
                    data-ts-csp-click="showTab('hotels')"
                    style="
                        background:#f1f2f6;
                        color:#2d3436;
                        border:none;
                        padding:10px 18px;
                        border-radius:8px;
                        font-weight:bold;
                        cursor:pointer;
                    "
                >
                    ← Back to Hotels
                </button>

            </div>

            <div id="agency-hotel-request-list"></div>
        `;

        const list =
            document.getElementById(
                'agency-hotel-request-list'
            );

        /* ============================================================
           NO REQUESTS
           ============================================================ */

        if (!bookings || bookings.length === 0) {

            list.innerHTML = `
                <div style="
                    background:white;
                    padding:40px;
                    border-radius:12px;
                    text-align:center;
                    color:#777;
                    box-shadow:0 2px 8px rgba(0,0,0,0.05);
                ">
                    <div style="
                        font-size:45px;
                        margin-bottom:10px;
                    ">
                        📋
                    </div>

                    <h3 style="
                        margin:0 0 8px;
                        color:#444;
                    ">
                        No Hotel Booking Requests
                    </h3>

                    <p style="margin:0;">
                        Your hotel booking requests will appear here.
                    </p>
                </div>
            `;

            return;
        }

        /* ============================================================
           RENDER ALL REQUESTS
           ============================================================ */

        list.innerHTML = bookings.map(booking => {

            const bookingStatus =
                String(
                    booking.booking_status || 'pending'
                ).toLowerCase();

            const paymentStatus =
                String(
                    booking.payment_status || 'unpaid'
                ).toLowerCase();

            let statusColor = '#f39c12';

            if (
                bookingStatus === 'approved' ||
                bookingStatus === 'confirmed'
            ) {
                statusColor = '#27ae60';
            }

            if (
                bookingStatus === 'denied' ||
                bookingStatus === 'cancelled'
            ) {
                statusColor = '#e74c3c';
            }

            let paymentColor = '#f39c12';

            if (paymentStatus === 'paid') {
                paymentColor = '#27ae60';
            }

            return `
                <div style="
                    background:white;
                    border-radius:14px;
                    padding:20px;
                    margin-bottom:18px;
                    border-left:5px solid ${statusColor};
                    box-shadow:0 3px 10px rgba(0,0,0,0.07);
                ">

                    <div style="
                        display:flex;
                        justify-content:space-between;
                        align-items:flex-start;
                        gap:15px;
                        flex-wrap:wrap;
                    ">

                        <div>

                            <h3 style="
                                margin:0 0 6px;
                                color:#2d3436;
                            ">
                                🏨 ${window.TourSetuDOM.escapeHTML(booking.hotel_name || 'Registered Hotel')}
                            </h3>

                            <div style="
                                color:#777;
                                font-size:13px;
                            ">
                                Booking ID:
                                ${window.TourSetuDOM.escapeHTML(booking.id || '-')}
                            </div>

                        </div>

                        <div style="
                            text-align:right;
                        ">

                            <div style="
                                display:inline-block;
                                background:${statusColor};
                                color:white;
                                padding:6px 12px;
                                border-radius:20px;
                                font-size:11px;
                                font-weight:bold;
                                text-transform:uppercase;
                            ">
                                ${window.TourSetuDOM.escapeHTML(bookingStatus)}
                            </div>

                        </div>

                    </div>


                    ${
                        ['pending','approved','confirmed'].includes(bookingStatus)
                            ? `
                                <div style="
                                    margin:0 0 12px;
                                    display:flex;
                                    justify-content:flex-end;
                                ">
                                    <button
                                        type="button"
                                        class="agency-hotel-cancel-request-btn"
                                        data-booking-id="${window.TourSetuDOM.escapeHTML(String(booking.id || ''))}"
                                        style="
                                            background:#fff0f0;
                                            color:#c0392b;
                                            border:1px solid #ff7675;
                                            padding:9px 14px;
                                            border-radius:9px;
                                            font-weight:800;
                                            font-size:12px;
                                            cursor:pointer;
                                            min-height:40px;
                                        "
                                        aria-label="Cancel this hotel booking request"
                                    >
                                        ✕ CANCEL REQUEST
                                    </button>
                                </div>
                            `
                            : ''
                    }

                    <div style="
                        display:grid;
                        grid-template-columns:
                            repeat(auto-fit, minmax(150px, 1fr));
                        gap:12px;
                        margin-top:18px;
                        background:#f8f9fa;
                        padding:15px;
                        border-radius:10px;
                    ">

                        <div>
                            <small style="color:#888;">
                                CHECK-IN
                            </small>

                            <div style="
                                font-weight:bold;
                                margin-top:4px;
                            ">
                                📅 ${booking.check_in_date || '-'}
                            </div>
                        </div>


                        <div>
                            <small style="color:#888;">
                                CHECK-OUT
                            </small>

                            <div style="
                                font-weight:bold;
                                margin-top:4px;
                            ">
                                📅 ${booking.check_out_date || '-'}
                            </div>
                        </div>


                        <div>
                            <small style="color:#888;">
                                ROOMS
                            </small>

                            <div style="
                                font-weight:bold;
                                margin-top:4px;
                            ">
                                🛏️ ${window.TourSetuDOM.escapeHTML(booking.rooms_booked || 0)}
                            </div>
                        </div>


                        <div>
                            <small style="color:#888;">
                                NIGHTS
                            </small>

                            <div style="
                                font-weight:bold;
                                margin-top:4px;
                            ">
                                🌙 ${booking.total_nights || 0}
                            </div>
                        </div>


                        <div>
                            <small style="color:#888;">
                                TOTAL AMOUNT
                            </small>

                            <div style="
                                font-weight:bold;
                                color:#27ae60;
                                margin-top:4px;
                            ">
                                ₹${Number(
                                    booking.total_amount || 0
                                ).toLocaleString('en-IN')}
                            </div>
                        </div>

                    </div>


                    <div style="
                        margin-top:15px;
                        display:flex;
                        justify-content:space-between;
                        align-items:center;
                        gap:10px;
                        flex-wrap:wrap;
                    ">

                        <div>
                            <strong>
                                Payment:
                            </strong>

                            <span style="
                                color:${paymentColor};
                                font-weight:bold;
                                text-transform:uppercase;
                            ">
                                ${paymentStatus}
                            </span>
                        </div>

                        ${
                            booking.payment_contact_number
                            ? `
                                <div style="
                                    font-size:13px;
                                    color:#555;
                                ">
                                    📞 Payment Contact:
                                    <strong>
                                        ${booking.payment_contact_number}
                                    </strong>
                                </div>
                            `
                            : ''
                        }

                    </div>


                    ${
                        booking.owner_message
                        ? `
                            <div style="
                                margin-top:15px;
                                padding:12px;
                                background:#fff8e1;
                                border-radius:8px;
                                font-size:13px;
                                color:#555;
                            ">
                                <strong>
                                    🏨 Hotel Message:
                                </strong>

                                <div style="
                                    margin-top:5px;
                                ">
                                    ${window.TourSetuDOM.escapeHTML(booking.owner_message)}
                                </div>
                            </div>
                        `
                        : ''
                    }


                    ${
                        bookingStatus === 'denied'
                        ? `
                            <div style="
                                margin-top:15px;
                                padding:12px;
                                background:#fff0f0;
                                border-radius:8px;
                                color:#c0392b;
                                font-weight:bold;
                            ">
                                ❌ Your hotel booking request was denied.
                            </div>
                        `
                        : ''
                    }


                    ${
                        bookingStatus === 'approved'
                        ? `
                            <div style="
                                margin-top:15px;
                                padding:12px;
                                background:#effaf3;
                                border-radius:8px;
                                color:#27ae60;
                                font-weight:bold;
                            ">
                                ✅ Your hotel booking request has been approved.
                            </div>
                        `
                        : ''
                    }


                    ${
                        bookingStatus === 'cancelled'
                        ? `
                            <div style="
                                margin-top:15px;
                                padding:12px;
                                background:#fff0f0;
                                border-radius:8px;
                                color:#c0392b;
                                font-weight:bold;
                            ">
                                ❌ This hotel booking has been cancelled.
                            </div>
                        `
                        : ''
                    }

                </div>
            `;

        }).join('');

        if (!list.dataset.agencyHotelCancelDelegation) {
            list.dataset.agencyHotelCancelDelegation = 'true';
            list.addEventListener('click', event => {
                const target = event.target instanceof Element
                    ? event.target.closest('.agency-hotel-cancel-request-btn')
                    : null;
                if (!(target instanceof HTMLButtonElement)) return;
                const bookingId = String(target.dataset.bookingId || '').trim();
                if (!bookingId) return;
                window.openAgencyHotelCancellationModal(bookingId);
            });
        }

    } catch (err) {

        console.error(
            "Render Agency Hotel Booking Requests Error:",
            err
        );

        alert(
            "Failed to load hotel booking requests: " +
            err.message
        );
    }
};

      

function isAllowedTaxiVehiclePhotoReference(value) {
    let reference = String(value || '').trim();
    if (!reference) return false;
    try { reference = decodeURIComponent(reference); } catch (_) { return false; }
    if (/(49dbfc86-5791-467a-a2d3-b321f4da9381|seminar|classroom|training|conference|lecture|workshop|non[-_ ]?vehicle|auditorium|presentation|identity[-_ ]?proof|id[-_ ]?proof|pan[-_ ]?card|insurance[-_ ]?document|permit[-_ ]?document|fitness[-_ ]?document|puc[-_ ]?document|registration[-_ ]?document|rc[-_ ]?document)/i.test(reference)) return false;
    return /\.(jpe?g|png|webp)(?:$|[?#])/i.test(reference);
}

/* =========================================================================
   INDEPENDENT TAXI MARKETPLACE — public safe view + driver/customer sync
   ========================================================================= */
window.loadCustomerTaxiListings = async function(cityFilter='', destinationFilter='', stateFilter='') {
    const container=document.getElementById('customer-pkg-list');
    if(!container)return;
    container.dataset.view='taxi-listings';
    renderCustomerPackageMessage(container,'Loading independent taxis…','Fetching currently published driver vehicles.');
    try{
        let query=getClient().from('active_driver_vehicles')
            .select('id,driver_id,vehicle_type,make_model,registration_number,seating_capacity,price_per_km,fixed_package_price,vehicle_photo_path,driver_name,created_at,status,starting_location,tour_destination')
            .order('created_at',{ascending:false});
        const {data,error}=await query;
        if(error)throw error;
        let rows=Array.isArray(data)?data:[];
        const city=String(cityFilter||'').trim();
        const state=String(stateFilter||'').trim() || getCityState(city);
        const destination=String(destinationFilter||'').trim();
        if(destination)rows=rows.filter(v=>tourSetuDestinationMatches(
            v, destination, ['routes', 'destinations', 'covered_temples', 'tour_destination', 'destination', 'to']
        ));
        let usedNearbyFallback=false;
        if(city){
            const exact=rows.filter(v=>normalizeMatchCity(v.starting_location||'')===normalizeMatchCity(city) && (!state || getCityState(v.starting_location||'')===state));
            if(exact.length){
                rows=exact;
            } else {
                rows=rows.filter(v=>state && getCityState(v.starting_location||'')===state)
                    .map(v=>({...v,_nearbyScore:getCityProximityScore(state,city,v.starting_location||'')}))
                    .filter(v=>Number.isFinite(v._nearbyScore))
                    .sort((a,b)=>a._nearbyScore-b._nearbyScore);
                usedNearbyFallback=rows.length>0;
            }
        } else if(state) {
            rows=rows.filter(v=>getCityState(v.starting_location||'')===state);
        }
        container.replaceChildren();
        if(!rows.length){
            renderCustomerPackageMessage(container,'No independent taxis found',city?'No taxi is listed from '+city+(destination?' for '+destination:'')+' or nearby cities.':'No saved independent taxi vehicles are available right now.');
            return;
        }
        if(usedNearbyFallback)renderNearbyFallbackNotice(container,city);
        rows.forEach(v=>{
            const card=document.createElement('article');
            card.className='card result-card toursetu-package-card taxi-marketplace-card';
            card.style.cssText='background:white;overflow:hidden;border:1px solid #eee;border-radius:15px;box-shadow:0 4px 15px rgba(0,0,0,.05);display:flex;flex-direction:column;min-width:0;';
            const media=document.createElement('div');
            media.className='marketplace-card-media marketplace-package-media taxi-marketplace-media';
            media.setAttribute('aria-label',(v.vehicle_type||'Taxi')+' vehicle photo');
            const vehiclePhotoPath=String(v.vehicle_photo_path||'').trim();
            const validVehiclePhoto=isAllowedTaxiVehiclePhotoReference(vehiclePhotoPath);
            if(validVehiclePhoto){
                const {data:photo}=getClient().storage.from('driver-vehicle-photos').getPublicUrl(v.vehicle_photo_path);
                if(photo?.publicUrl){
                    const img=document.createElement('img');
                    img.src=photo.publicUrl;img.alt=(v.make_model||v.vehicle_type||'Taxi')+' vehicle';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
                    img.style.cssText='width:100%;height:100%;object-fit:cover;object-position:center;';
                    img.addEventListener('error',()=>{img.remove();const fallback=document.createElement('span');fallback.textContent='🚕';fallback.setAttribute('aria-hidden','true');media.appendChild(fallback);},{once:true});
                    media.appendChild(img);
                }
            }
            if(!media.childElementCount){media.classList.add('taxi-no-photo');const fallback=document.createElement('span');fallback.textContent='🚕';fallback.setAttribute('aria-hidden','true');media.appendChild(fallback);}
            const content=document.createElement('div');
            content.className='marketplace-card-content taxi-marketplace-content';
            content.style.cssText='padding:22px;display:flex;flex-direction:column;flex:1;';
            const badgeRow=document.createElement('div');badgeRow.className='taxi-marketplace-badges';
            const badge=document.createElement('span');
            const vehicleType=String(v.vehicle_type||'TAXI').trim().toUpperCase();
            badge.textContent='TAXI · '+vehicleType;
            badge.style.cssText='display:inline-flex;align-items:center;background:#fff0df;color:#9a5a1c;border:1px solid #ffd8a8;border-radius:20px;padding:5px 10px;font-size:10px;font-weight:900;letter-spacing:.6px;';
            badgeRow.appendChild(badge);
            if(['approved','verified','active'].includes(String(v.status||'').toLowerCase())){
                const verified=document.createElement('span');verified.textContent='✓ VERIFIED DRIVER';
                verified.style.cssText='display:inline-flex;align-items:center;background:#e8f7ee;color:#187443;border:1px solid #b7e4c7;border-radius:20px;padding:5px 10px;font-size:10px;font-weight:900;letter-spacing:.35px;';
                badgeRow.appendChild(verified);
            }
            const title=document.createElement('h3');
            title.textContent=(v.vehicle_type||'Taxi')+' · '+(v.make_model||'Vehicle');
            title.style.cssText='margin:12px 0 7px;color:#2d3436;font-size:18px;line-height:1.35;font-weight:800;';
            const price=document.createElement('div');price.className='taxi-marketplace-price';
            price.style.cssText='display:flex;flex-wrap:wrap;align-items:baseline;gap:5px 14px;color:#ff9f43;font-weight:800;margin:0 0 13px;';
            const perKm=document.createElement('span');perKm.textContent='₹'+Number(v.price_per_km||0).toLocaleString('en-IN')+' / km';perKm.style.fontSize='19px';price.appendChild(perKm);
            if(Number(v.fixed_package_price||0)>0){const fixed=document.createElement('span');fixed.textContent='Package: ₹'+Number(v.fixed_package_price).toLocaleString('en-IN');fixed.style.cssText='font-size:14px;';price.appendChild(fixed);}
            const route=document.createElement('div');route.className='taxi-marketplace-route';
            route.style.cssText='display:grid;gap:7px;margin:2px 0 15px;color:#636e72;font-size:13px;line-height:1.5;';
            const from=document.createElement('div');from.textContent='🚩 From: '+(v.starting_location||'Not specified');
            const savedDestinations=Array.isArray(v.tour_destination)?v.tour_destination:[v.tour_destination].filter(Boolean);
            const to=document.createElement('div');to.textContent='📍 To / Route: '+(savedDestinations.length?savedDestinations.join(', '):'Not specified');
            route.append(from,to);
            const chips=document.createElement('div');chips.className='taxi-marketplace-specs';
            chips.style.cssText='display:flex;flex-wrap:wrap;gap:7px;margin:0 0 18px;';
            const addChip=(value)=>{const chip=document.createElement('span');chip.textContent=value;chip.style.cssText='display:inline-flex;align-items:center;background:#f1f3f5;color:#475467;padding:6px 10px;border-radius:999px;font-size:11px;font-weight:700;line-height:1.3;';chips.appendChild(chip);};
            addChip((Number(v.seating_capacity)||'—')+' Seater');
            addChip('Reg: '+(v.registration_number||'Not provided'));
            addChip('Driver: '+(v.driver_name||'Independent driver'));
            const action=document.createElement('button');action.type='button';action.textContent='BOOK TAXI';action.className='taxi-marketplace-cta';
            action.style.cssText='margin-top:auto;width:100%;background:#ff9f43;color:white;border:0;border-radius:8px;padding:12px 16px;font-weight:800;cursor:pointer;';
            action.addEventListener('click',()=>openTaxiBookingForm(v));
            content.append(badgeRow,title,price,route,chips,action);
            card.append(media,content);container.appendChild(card);
        });
    }catch(e){
        console.error('Taxi listings failed:',e);
        renderCustomerPackageMessage(container,'Unable to load taxi listings','Please refresh and try again.');
    }
};

function openTaxiBookingForm(vehicle){
    const client=getClient();
    const old=document.getElementById('taxi-booking-modal');if(old)old.remove();
    const overlay=document.createElement('div');overlay.id='taxi-booking-modal';
    overlay.style.cssText='position:fixed;inset:0;z-index:100001;background:rgba(15,23,42,.68);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;';
    const panel=document.createElement('form');panel.setAttribute('aria-label','Taxi booking request');
    panel.style.cssText='background:#fff;width:min(620px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:clamp(18px,4vw,30px);border:1px solid #e8edf2;border-radius:22px;display:grid;gap:16px;box-shadow:0 24px 80px rgba(15,23,42,.28);';
    const heading=document.createElement('h2');heading.textContent='Request this taxi';heading.style.cssText='margin:0;color:#142b3b;font-size:23px;font-weight:850;letter-spacing:-.4px;';
    const summary=document.createElement('section');summary.style.cssText='padding:16px;border:1px solid #e6edf2;border-radius:15px;background:linear-gradient(135deg,#f7fbfa,#f4f7ff);display:grid;gap:7px;';
    const vehicleTitle=document.createElement('strong');vehicleTitle.textContent=(vehicle.vehicle_type||'Taxi')+' · '+(vehicle.make_model||'Vehicle');vehicleTitle.style.cssText='font-size:16px;color:#183548;';
    const vehicleMeta=document.createElement('div');vehicleMeta.textContent=(vehicle.driver_name||'Independent driver')+' · Starting from '+(vehicle.starting_location||'Location not specified')+' · '+Number(vehicle.seating_capacity||0)+' seats';vehicleMeta.style.cssText='font-size:13px;color:#526575;';
    const fixedPackagePrice=Number(vehicle.fixed_package_price||0),perKmRate=Number(vehicle.price_per_km||0);
    const rate=document.createElement('div');rate.style.cssText='font-size:14px;font-weight:800;color:#126b50;';
    const listedTripPrice=fixedPackagePrice>0?fixedPackagePrice:perKmRate;
    rate.textContent=listedTripPrice>0?'Listed taxi trip price: ₹'+listedTripPrice.toLocaleString('en-IN'):'Pricing unavailable — choose another taxi';
    summary.append(vehicleTitle,vehicleMeta,rate);
    const divider=()=>{const el=document.createElement('div');el.style.cssText='height:1px;background:#e9eef2;margin:1px 0;';return el;};
    const sectionTitle=document.createElement('div');sectionTitle.textContent='Journey details';sectionTitle.style.cssText='font-size:14px;font-weight:850;color:#263b4a;';
    const field=(label,type,placeholder)=>{const wrap=document.createElement('label');wrap.textContent=label;wrap.style.cssText='display:grid;gap:7px;font-size:12px;font-weight:750;color:#34495a;';const input=document.createElement('input');input.type=type;input.placeholder=placeholder||'';input.required=true;input.style.cssText='width:100%;box-sizing:border-box;min-height:46px;padding:11px 13px;border:1px solid #d8e1e8;border-radius:11px;background:#fff;color:#172b3a;font:inherit;font-size:14px;outline-color:#0f8b68;';wrap.appendChild(input);return {wrap,input};};
    const pickupField=field('Exact Pickup Location / Landmark','text','Railway Station, ISBT, hotel name or full address'),dropField=field('Drop address','text','Enter destination'),dateField=field('Pickup date','date',''),contactField=field('10-Digit Mobile Number (private until UTR verification)','tel','Enter 10-digit mobile number');
    contactField.input.inputMode='numeric';contactField.input.maxLength=10;contactField.input.autocomplete='tel';contactField.input.addEventListener('input',()=>{contactField.input.value=contactField.input.value.replace(/\D/g,'').slice(0,10);});
    dateField.input.min=new Date().toISOString().slice(0,10);
    const timeWrap=document.createElement('label');timeWrap.textContent='Preferred Pickup Time';timeWrap.style.cssText='display:grid;gap:7px;font-size:12px;font-weight:750;color:#34495a;';
    const pickupTimeInput=document.createElement('select');pickupTimeInput.required=true;pickupTimeInput.setAttribute('aria-label','Preferred pickup time');pickupTimeInput.style.cssText='width:100%;box-sizing:border-box;min-height:46px;padding:11px 13px;border:1px solid #d8e1e8;border-radius:11px;background:#fff;color:#172b3a;font:inherit;font-size:14px;';
    [['','Select preferred time'],['Flexible / Call to confirm','Flexible / Call to confirm'],['05:00 AM','05:00 AM'],['06:00 AM','06:00 AM'],['07:00 AM','07:00 AM'],['08:00 AM','08:00 AM'],['09:00 AM','09:00 AM'],['10:00 AM','10:00 AM'],['11:00 AM','11:00 AM'],['12:00 PM','12:00 PM'],['01:00 PM','01:00 PM'],['02:00 PM','02:00 PM'],['03:00 PM','03:00 PM'],['04:00 PM','04:00 PM'],['05:00 PM','05:00 PM'],['06:00 PM','06:00 PM'],['07:00 PM','07:00 PM'],['08:00 PM','08:00 PM'],['09:00 PM','09:00 PM'],['10:00 PM','10:00 PM']].forEach(([value,label])=>{const option=document.createElement('option');option.value=value;option.textContent=label;pickupTimeInput.appendChild(option);});
    timeWrap.appendChild(pickupTimeInput);
    const policyLabel=document.createElement('label');policyLabel.style.cssText='display:flex;align-items:flex-start;gap:10px;padding:12px;background:#fff8ef;border:1px solid #f3d3a6;border-radius:10px;color:#34495a;font-size:12px;line-height:1.5;cursor:pointer;';
    const policyCheck=document.createElement('input');policyCheck.type='checkbox';policyCheck.required=true;policyCheck.style.cssText='width:18px;height:18px;flex:0 0 18px;margin-top:1px;';
    const policyText=document.createElement('span');policyText.textContent='I agree to the Cancellation & Refund Policy. I understand that the 15% TourSetu Platform Commission is non-refundable once the booking is confirmed.';
    policyLabel.append(policyCheck,policyText);
    const fare=document.createElement('section');fare.style.cssText='padding:16px 18px;border:1px solid #cce9dc;border-radius:15px;background:#f0fbf5;display:grid;gap:5px;';
    const listedCommission=Math.round(listedTripPrice*.15*100)/100,listedTotal=listedTripPrice+listedCommission;
    const fareLabel=document.createElement('span');fareLabel.textContent='LIVE ESTIMATED PRICE BREAKDOWN';fareLabel.style.cssText='font-size:12px;font-weight:800;color:#39745b;text-transform:uppercase;letter-spacing:.5px;';
    const fareAmount=document.createElement('div');fareAmount.style.cssText='display:grid;gap:8px;';
    const fareRow=(label,value,style)=>{const row=document.createElement('div');row.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:12px;'+style;const name=document.createElement('span');name.textContent=label;const amount=document.createElement('strong');amount.textContent=value;row.append(name,amount);return row;};
    if(listedTripPrice>0){fareAmount.append(fareRow('Driver Base Price (100%)','₹'+listedTripPrice.toLocaleString('en-IN'),'font-size:1.2rem;color:#126b50;font-weight:900;'),fareRow('TourSetu Platform Commission (+15%)','+ ₹'+listedCommission.toLocaleString('en-IN'),'font-size:.875rem;color:#638477;font-weight:650;'),fareRow('Estimated Customer Total','₹'+listedTotal.toLocaleString('en-IN'),'padding-top:8px;border-top:1px solid #cce9dc;font-size:1.05rem;color:#126b50;font-weight:900;'));}else{const unavailable=document.createElement('strong');unavailable.textContent='Listed trip price unavailable';fareAmount.appendChild(unavailable);}
    const fareNote=document.createElement('span');fareNote.textContent='Driver receives 100% of the listed base price directly at pickup / trip start. TourSetu’s 15% commission is paid upfront by UPI after the driver approves the request. Customer contact remains private until the 15% commission UTR is verified.';fareNote.style.cssText='font-size:12px;line-height:1.5;color:#527565;';
    fare.append(fareLabel,fareAmount,fareNote);
    const buttons=document.createElement('div');buttons.style.cssText='display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;padding-top:2px;';
    const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.style.cssText='min-height:46px;padding:11px 18px;border:1px solid #dce4ea;border-radius:11px;background:#f7f9fb;color:#34495a;font-weight:750;cursor:pointer;';cancel.addEventListener('click',()=>overlay.remove());
    const submit=document.createElement('button');submit.type='submit';submit.textContent='Send Taxi Request';submit.style.cssText='min-height:46px;padding:11px 22px;border:0;border-radius:11px;background:linear-gradient(135deg,#087f5b,#0b9a70);color:#fff;font-weight:850;box-shadow:0 7px 18px rgba(8,127,91,.22);cursor:pointer;';
    buttons.append(cancel,submit);
    panel.append(heading,summary,divider(),sectionTitle,pickupField.wrap,dropField.wrap,dateField.wrap,contactField.wrap,timeWrap,policyLabel,fare,buttons);
    overlay.appendChild(panel);document.body.appendChild(overlay);
    overlay.addEventListener('click',event=>{if(event.target===overlay)overlay.remove();});
    panel.addEventListener('submit',async event=>{
        event.preventDefault();if(!policyCheck.checked){alert('Please accept the Cancellation & Refund Policy.');return;}submit.disabled=true;submit.textContent='Sending...';
        try{
            const {data:{user},error:authError}=await client.auth.getUser();if(authError||!user)throw new Error('Please log in again.');
            const {data:profile}=await client.from('profiles').select('phone').eq('id',user.id).maybeSingle();
            if(!contactField.input.value.trim())contactField.input.value=String(profile?.phone||user.user_metadata?.phone||'').replace(/\D/g,'').slice(0,10);
            const pickupTime=pickupTimeInput.value;
            if(!pickupField.input.value.trim()||!dropField.input.value.trim()||!dateField.input.value||!pickupTime)throw new Error('Enter pickup location, drop, pickup date and preferred pickup time.');
            const pickupTime24=pickupTime==='Flexible / Call to confirm'?'':(()=>{const match=pickupTime.match(/^(\d{2}):(\d{2}) (AM|PM)$/);if(!match)return '';let hour=Number(match[1])%12;if(match[3]==='PM')hour+=12;return String(hour).padStart(2,'0')+':'+match[2];})();
            if(!/^[6-9]\d{9}$/.test(contactField.input.value.trim()))throw new Error('Enter a valid 10-digit mobile number.');
            if(fixedPackagePrice<=0&&perKmRate<=0)throw new Error('This driver has not configured a valid fare yet. Please choose another taxi.');
            const tripDetails={pickup:pickupField.input.value.trim(),drop:dropField.input.value.trim(),travel_date:dateField.input.value,pickup_time:pickupTime,pickup_time_24h:pickupTime24,pickup_datetime_local:pickupTime24?dateField.input.value+'T'+pickupTime24:null,pricing_model:fixedPackagePrice>0?'fixed_package':'per_km',price_per_km:perKmRate>0?perKmRate:null,fixed_package_price:fixedPackagePrice>0?fixedPackagePrice:null,fare_estimate:listedTripPrice>0?listedTripPrice:null,tour_destination:Array.isArray(vehicle.tour_destination)?vehicle.tour_destination[0]:(vehicle.tour_destination||''),customer_name:user.user_metadata?.full_name||user.email||'Customer',customer_phone:contactField.input.value.trim(),vehicle_type:vehicle.vehicle_type,vehicle_model:vehicle.make_model,driver_name:vehicle.driver_name,starting_location:vehicle.starting_location};
            const {data:createdTaxiRequest,error}=await client.from('driver_service_requests').insert({customer_id:user.id,driver_id:vehicle.driver_id,vehicle_id:vehicle.id,status:'pending',trip_details:tripDetails}).select('id').single();
            if(error)throw error;
            overlay.remove();window.openCustomerRequestsAfterBooking('taxi');alert('Taxi request sent. Pickup: '+dateField.input.value+' at '+pickupTime+'. Waiting for taxi approval.');
            if(createdTaxiRequest?.id)void window.sendTourSetuBookingNotification(createdTaxiRequest.id,'driver').catch(error=>console.error('Taxi booking push failed in background:',error));
        }catch(e){alert(e.message||'Unable to send taxi request.');submit.disabled=false;submit.textContent='Send Taxi Request';}
    });
}

let taxiCustomerRealtimeChannel=null;
function subscribeTaxiCustomerRequests(customerId){
    if(taxiCustomerRealtimeChannel)getClient().removeChannel(taxiCustomerRealtimeChannel);
    taxiCustomerRealtimeChannel=getClient().channel('customer-taxi-requests-'+customerId)
      .on('postgres_changes',{event:'*',schema:'public',table:'driver_service_requests',filter:'customer_id=eq.'+customerId},()=>{
        const selected=document.querySelector('input[name="search-type"]:checked')?.value;
        if(selected==='taxi'&&document.getElementById('customer-pkg-list')?.dataset.view==='taxi-requests')void window.renderCustomerRequests();
      }).subscribe();
}

async function renderTaxiCustomerRequests(){
    if (!window.customerRequestsViewActive) return;
    const container=document.getElementById('customer-pkg-list');
    if (container) container.dataset.view='taxi-requests';
    const title=document.getElementById('result-title'),subtitle=document.getElementById('result-subtitle');
    if(title)title.textContent='My Taxi Requests';
    if(subtitle)subtitle.textContent='Live status updates from your independent taxi drivers';
    if(!container)return;
    container.dataset.view='taxi-requests';
    renderCustomerPackageMessage(container,'Loading taxi requests…','');
    const client=getClient();
    const {data:{user},error:authError}=await client.auth.getUser();
    if(authError||!user){renderCustomerPackageMessage(container,'Please login first','');return;}
    subscribeTaxiCustomerRequests(user.id);
    const {data,error}=await client.from('driver_service_requests')
      .select('id,vehicle_id,driver_id,trip_details,status,created_at')
      .eq('customer_id',user.id).order('created_at',{ascending:false});
    if(error){console.error('Taxi requests load failed',error);renderCustomerPackageMessage(container,'Unable to load taxi requests','Please refresh and try again.');return;}
    if(!data?.length){renderCustomerPackageMessage(container,'No taxi requests yet','Choose Independent Taxis and book a vehicle to get started.');return;}
    const contactResults=await Promise.all(data.map(async r=>{const {data:contactData,error:contactError}=await client.rpc('get_driver_service_request_contacts',{p_request_id:r.id});if(contactError){console.warn('Taxi contact status unavailable:',contactError);return [r.id,{is_shared:false}];}return [r.id,Array.isArray(contactData)?contactData[0]:(contactData||{is_shared:false})];}));
    const contactByRequest=new Map(contactResults);
    container.replaceChildren();
    data.forEach(r=>{
        const t=r.trip_details||{},status=String(r.status||'pending').toLowerCase(),contacts=contactByRequest.get(r.id)||{};
        const card=document.createElement('article');card.className='card';card.className='card compact-request-card taxi-request-card';card.style.cssText='background:#fff;padding:13px;border-radius:12px;border:1px solid #eee;box-shadow:0 3px 10px rgba(0,0,0,.04);';
        const h=document.createElement('h3');h.textContent=(t.vehicle_type||'Taxi')+' · '+(t.vehicle_model||'Vehicle');h.style.margin='0 0 8px;';
        const badge=document.createElement('span');badge.textContent=status==='pending'?'Waiting for taxi approval':status==='approved'?'Taxi Approved':status==='denied'?'Denied':status==='cancelled'?'Cancelled':status.toUpperCase();
        badge.style.cssText='display:inline-block;padding:6px 11px;border-radius:20px;background:'+(status==='approved'?'#e8f7ee':status==='denied'?'#ffe9e9':status==='cancelled'?'#eef1f3':'#fff4df')+';color:'+(status==='approved'?'#187443':status==='denied'?'#b42318':status==='cancelled'?'#475467':'#9a5a1c')+';font-size:11px;font-weight:900;';
        const top=document.createElement('div');top.className='request-card-topline';
        const identity=document.createElement('div');identity.className='request-card-identity';identity.append(h,badge);
        const id=document.createElement('span');id.className='request-card-id';id.textContent='ID '+String(r.id||'').slice(0,8).toUpperCase();top.append(identity,id);
        const details=document.createElement('div');details.className='request-card-meta taxi-request-meta';
        const addMeta=(label,value,money=false)=>{const item=document.createElement('div');item.className='request-card-meta-item';const k=document.createElement('small');k.textContent=label;const v=document.createElement('strong');v.textContent=String(value??'—');if(money)v.className='request-card-money';item.append(k,v);details.appendChild(item);};
        addMeta('PICKUP',t.pickup||'—');addMeta('DROP',t.drop||'—');addMeta('DATE',t.travel_date||'—');addMeta('DRIVER',t.driver_name||'Driver');addMeta('START',t.starting_location||'—');addMeta('FARE',new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(t.fare_estimate||0)),true);
        const contactLine=document.createElement('p');contactLine.className='request-card-contact';contactLine.textContent=contacts.is_shared&&contacts.driver_phone?'🔓 Driver: '+contacts.driver_phone+' · 15% commission verified':'🔒 Driver contact unlocks after 15% commission verification';
        card.append(top,details,contactLine);
        const actions=document.createElement('div');actions.className='request-card-actions';actions.style.cssText='display:flex;gap:7px;flex-wrap:wrap;';
        if(status==='pending'||status==='approved'){
            const cancel=document.createElement('button');cancel.type='button';cancel.textContent='CANCEL REQUEST';cancel.className='request-card-secondary-action';cancel.style.cssText='border:0;border-radius:7px;padding:7px 11px;background:#ef4444;color:#fff;font-size:12px;font-weight:800;cursor:pointer;';
            cancel.addEventListener('click',async()=>{
                if(!confirm('Are you sure you want to cancel this taxi request?'))return;
                const {error:cancelError}=await client.from('driver_service_requests').update({status:'cancelled'}).eq('id',r.id).eq('customer_id',user.id);
                if(cancelError){alert(cancelError.message);return;}await renderTaxiCustomerRequests();
            });actions.appendChild(cancel);
        }
        if(status==='approved'){
            const pay=document.createElement('button');pay.type='button';pay.textContent='PROCEED TO PAYMENT';pay.className='request-card-primary-action';pay.style.cssText='border:0;border-radius:7px;padding:7px 11px;background:#16a34a;color:#fff;font-size:12px;font-weight:800;cursor:pointer;';
            pay.addEventListener('click',()=>alert('Taxi request is approved. Secure taxi checkout is not configured yet; no payment has been taken.'));
            actions.appendChild(pay);
        }
        card.appendChild(actions);container.appendChild(card);
    });
}

const originalRenderCustomerRequests=window.renderCustomerRequests;
window.renderCustomerRequests=async function(){
    if (!window.customerRequestsViewActive) return;
    const selected=document.querySelector('input[name="search-type"]:checked')?.value||'agency';
    if(selected==='taxi')return renderTaxiCustomerRequests();
    if(typeof originalRenderCustomerRequests==='function')return originalRenderCustomerRequests();
};


/* Hotel dashboard CSP compatibility layer.
 * Inline handlers are never executed. Legacy handler attributes are removed
 * from the live hotel UI and translated to a strict allow-listed dispatcher.
 */
(function installHotelDashboardCspBindings() {
    const hotelRoots = 'body';
    const allowedCalls = new Set([
        'handleLogout', 'toggleAgencyTermsApprovalButton', 'acceptAgencyPartnerTerms', 'toggleCustomerPrivacyApprovalButton', 'acceptCustomerPrivacyPolicy', 'toggleCustomerTermsApprovalButton', 'acceptCustomerMarketplaceTerms', 'toggleDashboardUtilityMenu', 'copyMyReferralLink', 'shareMyReferralLink', 'openTourSetuLegalPanel', 'handleForgotPassword', 'handleRegisterRoleChange', 'goToAgencyDocumentStep2', 'backToAgencyDocumentStep1', 'handleAuth', 'toggleMode', 'handlePasswordUpdate', 'clearAuthRecoveryUrl', 'renderAuthUI', 'resendConfirmationFromLogin', 'confirmHotelCancellation', 'updateCities', 'processSave', 'deletePackage', 'showTab',
        'showHotelTab', 'switchHotelTab', 'openHotelBookingRequestSection', 'toggleStopSell',
        'confirmAndExecuteLogout', 'executeHotelLogout', 'saveHotelProfile', 'handleSaveHotelProfile', 'saveOrUpdateRoomCategory', 'saveRoomCategory', 'showRoomForm', 'updateRoomStockOptimistic', 'handleHotelRequestAction', 'promptHotelAction',
        'approveCustomerHotelBooking', 'denyCustomerHotelBooking',
        'processAgencyHotelRequestFromArrivals', 'editRoomCategory',
        'openHotelBookingApproval', 'confirmHotelBookingApproval',
        'denyHotelBookingRequest', 'acknowledgeBookingAlert',
        'executeLandslideResolution', 'startCameraScanner', 'verifyCheckinByOtp',
        'acceptAgencyPartnerTerms', 'toggleAgencyTermsApprovalButton', 'updateBookingStatus', 'confirmHotelCancellation', 'showTab'
    , 'toggleHotelPartnerTermsButton', 'acceptHotelPartnerTerms', 'toggleHotelPrivacyApprovalButton', 'acceptHotelPartnerPrivacy', 'toggleAgencyPrivacyApprovalButton', 'acceptAgencyPartnerPrivacy']);

    function parseLiteralArgs(source, event, element) {
        const parts = [];
        let current = '', quote = '', escaped = false, depth = 0;
        for (const ch of source) {
            if (escaped) { current += ch; escaped = false; continue; }
            if (ch === '\\' && quote) { current += ch; escaped = true; continue; }
            if (quote) {
                current += ch;
                if (ch === quote) quote = '';
                continue;
            }
            if (ch === "'" || ch === '"') { quote = ch; current += ch; continue; }
            if (ch === '(' || ch === '[' || ch === '{') depth++;
            if (ch === ')' || ch === ']' || ch === '}') depth--;
            if (ch === ',' && depth === 0) { parts.push(current.trim()); current = ''; }
            else current += ch;
        }
        if (current.trim()) parts.push(current.trim());
        return parts.map(value => {
            if (/^(['"]).*\1$/s.test(value)) {
                const q = value[0];
                return value.slice(1, -1).replace(/\\(['"\\])/g, '$1');
            }
            if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
            if (value === 'true') return true;
            if (value === 'false') return false;
            if (value === 'null') return null;
            if (value === 'event') return event;
            if (value === 'this.value') return element?.value;
            return undefined;
        });
    }

    function captureInlineHandlers(root) {
        if (!(root instanceof Element) && root !== document) return;
        const nodes = [];
        if (root instanceof Element && root.matches('[data-ts-csp-click],[data-ts-csp-change],[data-ts-csp-submit]')) nodes.push(root);
        root.querySelectorAll?.('[data-ts-csp-click],[data-ts-csp-change],[data-ts-csp-submit]').forEach(node => nodes.push(node));
        nodes.forEach(node => {
            
            ['click', 'change', 'submit'].forEach(eventName => {
                const attr = 'data-ts-csp-' + eventName;
                const source = node.getAttribute(attr);
                if (!source) return;
                node.removeAttribute(attr);
                node.dataset.tsCspEvent = eventName;
                node.dataset.tsCspSource = source;
                if (eventName === 'click' && node.tagName === 'BUTTON' && !node.hasAttribute('type')) node.setAttribute('type', 'button');
            });
        });
    }

    function invokeSource(source, event, element) {
        const rawSource = String(source || '').trim();
        const deleteMatch = rawSource.match(/^if\s*\(\s*confirm\((['"])([\s\S]*?)\1\)\s*\)\s*(?:window\.)?deletePackage\((['"])([\s\S]*?)\3\)\s*;?$/);
        if (deleteMatch) { if (window.confirm(deleteMatch[2]) && typeof window.deletePackage === 'function') window.deletePackage(deleteMatch[4]); return; }
        if (rawSource === 'clearAuthRecoveryUrl();isLoginMode=true;renderAuthUI();') {
            if (typeof window.clearAuthRecoveryUrl === 'function') window.clearAuthRecoveryUrl();
            isLoginMode = true;
            if (typeof window.renderAuthUI === 'function') window.renderAuthUI();
            return;
        }
        const statements = rawSource.split(';').map(x => x.trim()).filter(Boolean);
        for (const statement of statements) {
            const removeMatch = statement.match(/document\s*\.\s*getElementById\(\s*(['"])([^'"]+)\1\s*\)\s*\??\.\s*remove\(\)/);
            if (removeMatch) { document.getElementById(removeMatch[2])?.remove(); continue; }
            const hideMatch = statement.match(/document\s*\.\s*getElementById\(\s*(['"])([^'"]+)\1\s*\)\s*\.\s*style\.display\s*=\s*(['"])([^'"]+)\3/);
            if (hideMatch) { const modal = document.getElementById(hideMatch[2]); if (modal) modal.style.display = hideMatch[4]; continue; }
            if (/^(?:return\s+)?(?:window\.)?location\.reload\(\)$/.test(statement)) {
                window.location.reload();
                return;
            }
            const match = statement.match(/^(?:return\s+)?(?:window\.)?([A-Za-z_$][\w$]*)\s*\(([\s\S]*)\)\s*$/);
            if (!match || !allowedCalls.has(match[1])) continue;
            const args = parseLiteralArgs(match[2], event, element);
            if (args.some(value => value === undefined)) continue;
            const fn = window[match[1]];
            if (typeof fn === 'function') {
                const result = fn.apply(window, args);
                if (result && typeof result.catch === 'function') {
                    result.catch(error => console.error('Hotel dashboard action failed:', error));
                }
            }
        }
    }

    document.addEventListener('click', async event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        // Explicit CSP-safe handling for the Hotel Logout confirmation modal.
        // Buttons are created dynamically, so delegate from document rather than
        // relying on inline attributes or listeners attached during template parse.
        const hotelLogoutAction = target.closest('[data-hotel-logout-action]');
        if (hotelLogoutAction) {
            event.preventDefault();
            const overlay = hotelLogoutAction.closest('#hotel-logout-confirmation, #hotel-logout-confirm-modal');
            if (hotelLogoutAction.dataset.hotelLogoutAction === 'deny') {
                overlay?.remove();
                return;
            }
            if (hotelLogoutAction.dataset.hotelLogoutAction === 'confirm') {
                if (hotelLogoutAction.disabled) return;
                hotelLogoutAction.disabled = true;
                hotelLogoutAction.textContent = 'LOGGING OUT...';
                hotelLogoutAction.style.opacity = '.7';
                try {
                    if (typeof window.executeHotelLogout === 'function') {
                        await window.executeHotelLogout();
                    } else {
                        const client = getClient();
                        if (!client) throw new Error('Authentication service is unavailable.');
                        const { error } = await client.auth.signOut();
                        if (error) throw error;
                        window.location.reload();
                    }
                } catch (error) {
                    console.error('Hotel dashboard logout failed:', error);
                    hotelLogoutAction.disabled = false;
                    hotelLogoutAction.textContent = 'CONFIRM';
                    hotelLogoutAction.style.opacity = '1';
                    alert('Logout failed. Please try again.');
                }
                return;
            }
        }

        // Hotel booking request cards are rendered asynchronously. Use a
        // semantic data-action + booking-id contract rather than the generic
        // legacy attribute parser, so strict CSP cannot swallow these actions.
        const hotelBookingAction = target.closest('[data-hotel-booking-action][data-booking-id]');
        if (hotelBookingAction) {
            event.preventDefault();
            if (hotelBookingAction.disabled) return;
            const bookingId = hotelBookingAction.dataset.bookingId;
            const action = hotelBookingAction.dataset.hotelBookingAction;
            const handler = action === 'accept'
                ? window.openHotelBookingApproval
                : action === 'deny'
                    ? window.denyHotelBookingRequest
                    : null;
            if (!bookingId || typeof handler !== 'function') {
                console.error('Hotel booking action is unavailable:', action);
                return;
            }
            hotelBookingAction.disabled = true;
            try {
                await handler(bookingId);
            } catch (error) {
                console.error('Hotel booking action failed:', error);
                alert('Booking action failed. Please try again.');
            } finally {
                if (hotelBookingAction.isConnected) hotelBookingAction.disabled = false;
            }
            return;
        }

        const tabButton = target.closest('[data-hotel-tab], .hotel-nav-btn');
        if (tabButton && tabButton.closest('.hotel-dashboard-shell')) {
            event.preventDefault();
            const tab = tabButton.dataset.hotelTab || (tabButton.id || '').replace(/^nav-/, '');
            if (tab === 'booking-request' && typeof window.openHotelBookingRequestSection === 'function') {
                window.openHotelBookingRequestSection().catch(error => console.error('Hotel booking requests failed:', error));
            } else if (tab && typeof window.showHotelTab === 'function') {
                window.showHotelTab(tab).catch(error => console.error('Hotel tab switch failed:', error));
            }
            return;
        }
        const actionButton = target.closest('[data-hotel-action]');
        if (actionButton && actionButton.closest('.hotel-dashboard-shell')) {
            event.preventDefault();
            const action = actionButton.dataset.hotelAction;
            const userId = actionButton.dataset.hotelUser || window.currentHotelDashboardUser?.id;
            const hotelId = actionButton.dataset.hotelId || userId;
            const actions = {
                'toggle-stop-sell': () => window.toggleStopSell?.(userId),
                'logout': () => window.confirmAndExecuteLogout?.(),
                'open-booking-requests': () => window.openHotelBookingRequestSection?.(),
                'save-profile': () => window.saveHotelProfile?.(hotelId),
                'save-room': () => window.saveOrUpdateRoomCategory?.(hotelId),
                'reload': () => window.location.reload()
            };
            try {
                const result = actions[action]?.();
                if (result && typeof result.catch === 'function') result.catch(error => console.error(error));
            } catch (error) { console.error('Hotel dashboard action failed:', error); }
            return;
        }
        const legacy = target.closest('[data-ts-csp-event="click"]');
        if (legacy) {
            event.preventDefault();
            invokeSource(legacy.dataset.tsCspSource, event, legacy);
        }
    });

    document.addEventListener('change', event => {
        const node = event.target instanceof Element ? event.target.closest('[data-ts-csp-event="change"]') : null;
        if (node) invokeSource(node.dataset.tsCspSource, event, node);
    });

    document.addEventListener('submit', event => {
        const node = event.target instanceof Element ? event.target.closest('[data-ts-csp-event="submit"]') : null;
        if (node) {
            event.preventDefault();
            invokeSource(node.dataset.tsCspSource, event, node);
        }
    });

    const observer = new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(node => {
            if (node.nodeType === Node.ELEMENT_NODE) captureInlineHandlers(node);
        }));
    });
    const start = () => {
        captureInlineHandlers(document);
        observer.observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();

/* CSP-safe Agency Terms gate bindings: delegated because the gate is rendered dynamically. */
document.addEventListener('change', function (event) {
    if (event.target?.id === 'agency-partner-terms-checkbox') window.toggleAgencyTermsApprovalButton?.();
});
document.addEventListener('click', function (event) {
    if (event.target?.closest?.('#agency-partner-terms-approved-btn')) {
        event.preventDefault();
        window.acceptAgencyPartnerTerms?.();
    }
});

})();
