"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.razorpayWebhook = exports.lookupPublicPasses = exports.resendRegistrationPassEmail = exports.sendRegistrationPassEmail = exports.verifyRazorpayPayment = exports.createFreeRegistrations = exports.createRazorpayOrder = void 0;
const node_crypto_1 = require("node:crypto");
const qrcode_1 = require("qrcode");
const firestore_1 = require("firebase-admin/firestore");
const params_1 = require("firebase-functions/params");
const https_1 = require("firebase-functions/v2/https");
const registrationClaims_1 = require("./registrationClaims");
const RAZORPAY_KEY_ID = (0, params_1.defineSecret)('RAZORPAY_KEY_ID');
const RAZORPAY_KEY_SECRET = (0, params_1.defineSecret)('RAZORPAY_KEY_SECRET');
const RAZORPAY_WEBHOOK_SECRET = (0, params_1.defineSecret)('RAZORPAY_WEBHOOK_SECRET');
const REGISTRATION_ROLL_CLAIM_SECRET = (0, params_1.defineSecret)('REGISTRATION_ROLL_CLAIM_SECRET');
const BREVO_API_KEY = (0, params_1.defineSecret)('BREVO_API_KEY');
const RAZORPAY_MODE = (0, params_1.defineString)('RAZORPAY_MODE', { default: 'live' });
const PUBLIC_SITE_URL = (0, params_1.defineString)('PUBLIC_SITE_URL', { default: 'https://festronix.com' });
const REGISTRATION_MAIL_FROM = (0, params_1.defineString)('REGISTRATION_MAIL_FROM', { default: '' });
const PAYMENT_ORDER_COLLECTION = 'paymentOrders';
const MAX_ORDER_ITEMS = 10;
const ALLOWED_EVENT_STATUSES = new Set(['open', 'upcoming']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BLOCKED_PASS_RECIPIENTS = new Set(['info@vardhaman.org']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function clean(value, max = 1000) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function normalizePhone(value) {
    return clean(value, 40).replace(/\D/g, '');
}
function normalizeEmail(value) {
    return clean(value, 180).toLowerCase();
}
function isBlockedPassRecipient(value) {
    return BLOCKED_PASS_RECIPIENTS.has(normalizeEmail(value));
}
function eventDeadlineMillis(value) {
    if (!value)
        return null;
    if (value instanceof firestore_1.Timestamp)
        return value.toMillis();
    if (value instanceof Date)
        return value.getTime();
    const millis = Date.parse(String(value));
    return Number.isFinite(millis) ? millis : null;
}
function getMode(keyId) {
    const actual = keyId.startsWith('rzp_live_') ? 'live' : keyId.startsWith('rzp_test_') ? 'test' : null;
    return actual && actual === RAZORPAY_MODE.value().trim().toLowerCase() ? actual : null;
}
function basicAuth(keyId, keySecret) {
    return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
}
function isQuotaError(error) {
    return error instanceof Error && /RESOURCE_EXHAUSTED|Quota exceeded/i.test(error.message);
}
function setStatus(response, status) {
    // Express provides status(); the Vercel Node runtime may only expose
    // statusCode. Support both so payment endpoints never hang before replying.
    if (typeof response.status === 'function')
        response.status(status);
    else
        response.statusCode = status;
}
function sendJson(response, status, body) {
    setStatus(response, status);
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(JSON.stringify(body));
}
function sendEmpty(response, status) {
    setStatus(response, status);
    response.end();
}
function publicSiteUrl() {
    return (PUBLIC_SITE_URL.value().trim() || 'https://festronix.com').replace(/\/+$/, '');
}
function configureCors(request, response) {
    const origin = clean(request.get('origin'), 300);
    const configured = publicSiteUrl();
    const allowed = new Set([configured, configured.replace('://www.', '://'), 'https://www.festronix.com', 'https://festronix-fawn.vercel.app']);
    if (process.env.FUNCTIONS_EMULATOR === 'true') {
        allowed.add('http://localhost:3000');
        allowed.add('http://127.0.0.1:3000');
    }
    if (origin && !allowed.has(origin)) {
        sendJson(response, 403, { error: 'This website is not allowed to start a payment.' });
        return false;
    }
    if (origin) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
    }
    response.setHeader('Access-Control-Allow-Headers', 'content-type, x-razorpay-signature, x-checkout-request-id');
    response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    response.setHeader('Access-Control-Max-Age', '600');
    return true;
}
function requestObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
async function resolveEvent(db, eventRef) {
    if (UUID_PATTERN.test(eventRef)) {
        const snapshot = await db.collection('events').doc(eventRef).get();
        if (snapshot.exists)
            return { id: snapshot.id, data: snapshot.data() };
    }
    const matches = await db.collection('events').where('slug', '==', eventRef).limit(2).get();
    if (matches.size > 1)
        throw new Error('An event URL is duplicated in the database. Contact the fest desk.');
    const snapshot = matches.docs[0];
    return snapshot ? { id: snapshot.id, data: snapshot.data() } : null;
}
function assertEventAcceptsRegistration(id, event) {
    if (event.is_deleted === true || event.deleted_at)
        throw new Error('One of the selected events is no longer available.');
    if (!ALLOWED_EVENT_STATUSES.has(String(event.status)) || event.approval_status !== 'approved') {
        throw new Error(`${clean(event.title, 140) || 'This event'} is not accepting registrations.`);
    }
    if (!['individual', 'duo', 'team'].includes(String(event.format)))
        throw new Error('This event has an unsupported registration format.');
    if (!Number.isSafeInteger(Number(event.fee)) || Number(event.fee) < 0 || Number(event.fee) > 1_000_000) {
        throw new Error(`${clean(event.title, 140) || 'This event'} has an invalid fee.`);
    }
    const deadline = eventDeadlineMillis(event.deadline);
    if (deadline !== null && deadline < Date.now())
        throw new Error(`The registration deadline for ${clean(event.title, 140)} has passed.`);
    if (!id)
        throw new Error('The selected event could not be validated.');
}
function cleanMember(value) {
    const member = requestObject(value);
    return {
        name: clean(member.name, 120),
        email: normalizeEmail(member.email),
        phone: clean(member.phone, 40),
        college: clean(member.college, 180),
        rollNumber: (0, registrationClaims_1.normalizeRegistrationRoll)(member.rollNumber ?? member.roll_number).slice(0, 50),
        deptSection: clean(member.deptSection ?? member.dept_section, 80).toUpperCase(),
    };
}
function validateParticipant(item, event) {
    const title = clean(event.title, 140) || 'the selected event';
    if (!item.leaderName || !EMAIL_PATTERN.test(item.leaderEmail) || !normalizePhone(item.leaderPhone) || !item.leaderCollege || !item.leaderRoll) {
        throw new Error(`Complete the leader name, valid email, phone, college/institution, and roll number for ${title} before payment.`);
    }
    if (isBlockedPassRecipient(item.leaderEmail)) {
        throw new Error('Use the participant\'s own email address for pass delivery; this shared mailbox cannot receive FESTRONIX passes.');
    }
    if (!['individual', 'duo', 'team'].includes(item.format) || item.format !== event.format) {
        throw new Error(`${title} no longer supports the selected registration format.`);
    }
    if (item.format === 'individual' && item.teammates.length)
        throw new Error('Individual event passes must be submitted as separate participants.');
    for (const member of item.teammates) {
        if (!member.name || !EMAIL_PATTERN.test(member.email) || !normalizePhone(member.phone) || !member.college || !member.rollNumber) {
            throw new Error(`Every teammate for ${title} must have a name, valid email, phone, college/institution, and roll number.`);
        }
        if (isBlockedPassRecipient(member.email)) {
            throw new Error('Use each teammate\'s own email address for pass delivery; this shared mailbox cannot receive FESTRONIX passes.');
        }
    }
    const rolls = [item.leaderRoll, ...item.teammates.map(member => member.rollNumber)];
    if (new Set(rolls.map(registrationClaims_1.normalizeRegistrationRoll)).size !== rolls.length) {
        throw new Error(`The team roster for ${title} contains duplicate participant roll numbers.`);
    }
    if (item.format !== 'individual') {
        if (!item.teamCode || !item.teamName || !item.teamDocumentId)
            throw new Error('Enter a team name and all required teammate details before checkout.');
        const size = 1 + item.teammates.length;
        if (size < Number(event.min_team_size || 1))
            throw new Error(`This event requires at least ${event.min_team_size} team members.`);
        if (size > Number(event.max_team_size || 1))
            throw new Error(`This event permits a maximum of ${event.max_team_size} team members.`);
        if (size > 20)
            throw new Error('A team can contain at most 20 participants.');
    }
}
function createDisplayId() {
    // A short four-digit suffix has only 9,000 values and collides quickly at
    // festival scale. The opaque random suffix keeps IDs readable and unique.
    return `FEST-2026-${(0, node_crypto_1.randomBytes)(5).toString('hex').toUpperCase()}`;
}
function createQrToken(displayId) {
    return `FEST26-${(0, node_crypto_1.randomBytes)(5).toString('hex').slice(0, 7).toUpperCase()}-${displayId.slice(-4)}`;
}
function emailToken() {
    return (0, node_crypto_1.randomBytes)(32).toString('hex');
}
function firestoreTimestampText(value) {
    if (value instanceof firestore_1.Timestamp)
        return value.toDate().toISOString();
    if (value instanceof Date && Number.isFinite(value.getTime()))
        return value.toISOString();
    if (typeof value === 'string')
        return value;
    return undefined;
}
function mapRegistration(registration, event, fee, paymentId, orderId, eventFee = fee, deliveryToken = '') {
    return {
        id: registration.display_id,
        uuid: registration.id,
        eventId: registration.event_id,
        eventTitle: registration.event_title,
        leaderName: registration.leader_name,
        leaderEmail: registration.leader_email,
        leaderPhone: registration.leader_phone,
        leaderCollege: registration.leader_college,
        leaderRoll: registration.leader_roll,
        teamName: registration.team_name || undefined,
        teamCode: registration.team_code || undefined,
        format: registration.format,
        fee,
        source: 'online',
        paymentStatus: eventFee === 0 ? 'not_applicable' : 'verified',
        paymentMethod: eventFee === 0 ? 'none' : 'razorpay',
        transactionId: eventFee === 0 ? undefined : paymentId,
        razorpayOrderId: eventFee === 0 ? undefined : orderId,
        razorpayPaymentId: eventFee === 0 ? undefined : paymentId,
        emailDeliveryToken: EMAIL_PATTERN.test(normalizeEmail(registration.leader_email))
            ? deliveryToken || undefined
            : undefined,
        qrToken: registration.qr_token,
        checkedIn: false,
        registrationDate: registration.created_at,
        departmentCode: event.department_code,
        teammates: registration.teammates || [],
    };
}
async function buildCheckoutPayload(db, requestBody, allowFree = false) {
    const requestedEvent = clean(requestBody.eventId ?? requestBody.event_id, 160);
    const rawItems = Array.isArray(requestBody.items) ? requestBody.items : [];
    if (!requestedEvent || rawItems.length < 1 || rawItems.length > MAX_ORDER_ITEMS) {
        throw new Error('A valid event and between 1 and 10 registration items are required.');
    }
    const eventRefs = [...new Set(rawItems.map(item => clean(requestObject(item).eventId ?? requestObject(item).event_id ?? requestedEvent, 160)))];
    if (!eventRefs.includes(requestedEvent))
        eventRefs.unshift(requestedEvent);
    const eventsByReference = new Map();
    const eventIds = new Set();
    for (const eventRef of eventRefs) {
        const resolved = await resolveEvent(db, eventRef);
        if (!resolved)
            throw new Error('One of the selected events could not be found.');
        assertEventAcceptsRegistration(resolved.id, resolved.data);
        eventsByReference.set(eventRef, resolved);
        eventsByReference.set(resolved.id, resolved);
        if (typeof resolved.data.slug === 'string')
            eventsByReference.set(resolved.data.slug, resolved);
        eventIds.add(resolved.id);
    }
    const items = [];
    for (const raw of rawItems) {
        const value = requestObject(raw);
        const requested = clean(value.eventId ?? value.event_id ?? requestedEvent, 160);
        const event = eventsByReference.get(requested);
        if (!event)
            throw new Error('One of the selected events could not be validated.');
        let roster = Array.isArray(value.teammates) ? value.teammates.map(cleanMember) : [];
        let teamName = clean(value.teamName ?? value.team_name, 120);
        let teamCode = clean(value.teamCode ?? value.team_code, 40);
        let teamDocumentId = '';
        let leaderName = clean(value.leaderName ?? value.leader_name, 120);
        let leaderEmail = normalizeEmail(value.leaderEmail ?? value.leader_email);
        let leaderPhone = clean(value.leaderPhone ?? value.leader_phone, 40);
        let leaderCollege = clean(value.leaderCollege ?? value.leader_college, 180);
        let leaderRoll = (0, registrationClaims_1.normalizeRegistrationRoll)(value.leaderRoll ?? value.leader_roll).slice(0, 50);
        if (event.data.format !== 'individual') {
            const normalizedTeamCode = (0, registrationClaims_1.normalizeRegistrationTeamCode)(teamCode);
            if (!/^[A-Z0-9][A-Z0-9-]{3,39}$/i.test(teamCode) || normalizedTeamCode.length < 6 || !teamName) {
                throw new Error('Enter a valid team name and retry checkout.');
            }
            // The team document is not reserved while the form is being edited or
            // while payment is pending. Its stable ID lets the payment finalizer
            // create the team and all passes atomically after verified payment.
            teamDocumentId = `team_${(0, node_crypto_1.createHash)('sha256').update(`${event.id}:${normalizedTeamCode}`).digest('hex').slice(0, 48)}`;
            const teamRef = db.collection('teams').doc(teamDocumentId);
            const [existingTeam, normalizedCodeMatches, legacyCodeMatches] = await Promise.all([
                teamRef.get(),
                db.collection('teams').where('lookup_team_code', '==', normalizedTeamCode).limit(2).get(),
                db.collection('teams').where('team_code', '==', teamCode.toUpperCase()).limit(2).get(),
            ]);
            const codeMatches = new Map([...normalizedCodeMatches.docs, ...legacyCodeMatches.docs].map(document => [document.id, document]));
            if (codeMatches.size > 0 || existingTeam.exists) {
                throw new Error('This team checkout reference has already been used. Refresh the registration form and retry.');
            }
            teamCode = teamCode.toUpperCase();
        }
        const item = {
            eventId: event.id,
            eventTitle: clean(event.data.title, 140),
            departmentCode: clean(event.data.department_code, 30),
            buyerRoll: (0, registrationClaims_1.normalizeRegistrationRoll)(value.buyerRoll ?? value.buyer_roll).slice(0, 50),
            leaderName,
            leaderEmail,
            leaderPhone,
            leaderCollege,
            leaderRoll,
            format: String(event.data.format),
            fee: Number(event.data.fee),
            teammates: roster,
            teamName,
            teamCode,
            ...(teamDocumentId ? { teamDocumentId } : {}),
        };
        validateParticipant(item, event.data);
        items.push(item);
    }
    if (items.some(item => item.format !== 'individual') && items.length > 1) {
        throw new Error('Team event checkout must be completed separately from individual passes.');
    }
    const requestedRolls = new Set();
    const participantCounts = new Map();
    for (const item of items) {
        const rolls = [item.leaderRoll, ...item.teammates.map(member => member.rollNumber)];
        for (const roll of rolls) {
            const key = `${item.eventId}:${(0, registrationClaims_1.normalizeRegistrationRoll)(roll)}`;
            if (requestedRolls.has(key))
                throw new Error(`The order contains duplicate participant roll number ${roll}.`);
            requestedRolls.add(key);
        }
        participantCounts.set(item.eventId, (participantCounts.get(item.eventId) || 0) + rolls.length);
    }
    const amountPaise = items.reduce((sum, item) => sum + Math.round(item.fee * 100), 0);
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 0 || (!allowFree && amountPaise === 0))
        throw new Error('The payment amount is invalid.');
    return { requestedEvent, items, amountPaise, eventIds: [...eventIds], participantCounts, requestedRolls };
}
function requestFingerprint(items) {
    return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(items)).digest('hex');
}
async function callRazorpay(path, keyId, keySecret, init) {
    const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
        ...init,
        headers: { Authorization: basicAuth(keyId, keySecret), ...(init?.headers || {}) },
        signal: AbortSignal.timeout(12_000),
    });
    const body = await response.json().catch(() => ({}));
    return { response, body };
}
const memoryRateLimits = new Map();
function consumeMemoryRateLimit(key, limit) {
    const now = Date.now();
    for (const [entryKey, entry] of memoryRateLimits) {
        if (entry.expiresAt <= now)
            memoryRateLimits.delete(entryKey);
    }
    const count = (memoryRateLimits.get(key)?.count || 0) + 1;
    if (count > limit)
        return false;
    memoryRateLimits.set(key, { count, expiresAt: now + 10 * 60_000 });
    return true;
}
function withTimeout(promise, milliseconds, fallback) {
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve(fallback), milliseconds);
        promise.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(fallback); });
    });
}
async function rateLimit(request, route, subject = '') {
    // Fall back to the socket address so local dev (no proxy headers) is not
    // treated as an attacker; Vercel and Cloud Functions set request.ip.
    const ip = clean(request.ip || request.get('x-forwarded-for')?.split(',')[0] || request.socket?.remoteAddress, 100);
    if (!ip)
        return false;
    const secret = REGISTRATION_ROLL_CLAIM_SECRET.value();
    const minuteBucket = Math.floor(Date.now() / 60_000);
    const actor = subject ? `subject:${subject}` : `ip:${ip}`;
    const key = (0, node_crypto_1.createHmac)('sha256', secret).update(`${route}\0${actor}\0${minuteBucket}`).digest('hex');
    const limit = route === 'create-order' ? 20
        : route === 'resend-pass-email' ? 3
            : route === 'resend-pass-email-recipient' ? 2
                : route === 'pass-lookup' ? 20 : 40;
    // Firestore quota exhaustions must not turn a valid Razorpay checkout into a
    // 60-second timeout. The in-memory limiter protects each instance while the
    // authoritative Firestore counter is unavailable.
    if (!consumeMemoryRateLimit(key, limit))
        return false;
    const db = (0, firestore_1.getFirestore)();
    const ref = db.collection('publicRateLimits').doc(key);
    return withTimeout(db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        const next = Number(snapshot.get('count') || 0) + 1;
        if (next > limit)
            return false;
        transaction.set(ref, { count: next, expires_at: firestore_1.Timestamp.fromMillis((minuteBucket + 10) * 60_000) });
        return true;
    }), 4000, true);
}
exports.createRazorpayOrder = (0, https_1.onRequest)({
    region: 'asia-south1',
    timeoutSeconds: 60,
    memory: '512MiB',
    maxInstances: 20,
    secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, REGISTRATION_ROLL_CLAIM_SECRET],
}, async (request, response) => {
    if (!configureCors(request, response))
        return;
    if (request.method === 'OPTIONS') {
        sendEmpty(response, 204);
        return;
    }
    if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }
    const keyId = RAZORPAY_KEY_ID.value().trim();
    const keySecret = RAZORPAY_KEY_SECRET.value();
    const mode = getMode(keyId);
    if (!mode || !keySecret) {
        sendJson(response, 503, { error: 'Live Razorpay credentials are not configured correctly in Firebase.' });
        return;
    }
    try {
        if (!await rateLimit(request, 'create-order')) {
            sendJson(response, 429, { error: 'Too many payment attempts. Wait a minute and try again.' });
            return;
        }
        const body = requestObject(request.body);
        const requestId = clean(body.requestId ?? request.get('x-checkout-request-id'), 80);
        if (!UUID_PATTERN.test(requestId)) {
            sendJson(response, 400, { error: 'A valid checkout request ID is required. Refresh the checkout and try again.' });
            return;
        }
        const db = (0, firestore_1.getFirestore)();
        const checkout = await buildCheckoutPayload(db, body);
        const fingerprint = requestFingerprint(checkout.items);
        const receipt = `FEST26-${requestId.replaceAll('-', '').slice(0, 30)}`;
        const paymentOrderId = requestId;
        const orderRef = db.collection(PAYMENT_ORDER_COLLECTION).doc(paymentOrderId);
        const requestRef = db.collection('paymentCheckoutRequests').doc(requestId);
        const isNew = await db.runTransaction(async (transaction) => {
            const existingRequest = await transaction.get(requestRef);
            if (existingRequest.exists) {
                if (existingRequest.get('fingerprint') !== fingerprint)
                    throw new Error('This checkout request ID was already used for different participant details. Refresh and retry.');
                const existingOrder = await transaction.get(orderRef);
                if (existingOrder.exists && existingOrder.get('status') === 'created' && existingOrder.get('razorpay_order_id'))
                    return false;
                throw new Error('This checkout is already being processed. Wait a moment, then retry verification or refresh checkout.');
            }
            const eventRefs = checkout.eventIds.map(id => db.collection('events').doc(id));
            const eventSnapshots = await Promise.all(eventRefs.map(ref => transaction.get(ref)));
            for (let index = 0; index < eventSnapshots.length; index += 1) {
                const snapshot = eventSnapshots[index];
                if (!snapshot.exists)
                    throw new Error('One of the selected events is no longer available.');
                const event = snapshot.data();
                assertEventAcceptsRegistration(snapshot.id, event);
                const participantCount = checkout.participantCounts.get(snapshot.id) || 0;
            }
            const now = new Date().toISOString();
            transaction.create(orderRef, {
                id: paymentOrderId,
                receipt,
                event_id: checkout.items[0].eventId,
                amount_paise: checkout.amountPaise,
                currency: 'INR',
                status: 'creating',
                payload: { eventIds: checkout.eventIds, items: checkout.items },
                created_at: now,
                updated_at: now,
                refund_status: 'not_requested',
            });
            transaction.create(requestRef, { fingerprint, order_id: paymentOrderId, state: 'creating', created_at: now });
            return true;
        });
        if (!isNew) {
            const existing = await orderRef.get();
            sendJson(response, 200, {
                success: true, keyId, orderId: existing.get('razorpay_order_id'), amount: existing.get('amount_paise'),
                currency: existing.get('currency'), mode, receipt: existing.get('receipt'),
                eventTitle: checkout.eventIds.length === 1 ? checkout.items[0].eventTitle : `${checkout.items.length} FESTRONIX passes`,
            });
            return;
        }
        const { response: gatewayResponse, body: gatewayOrder } = await callRazorpay('orders', keyId, keySecret, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount: checkout.amountPaise, currency: 'INR', receipt,
                notes: { fest: 'FESTRONIX 2026', event_id: checkout.items[0].eventId, event_count: String(checkout.eventIds.length) } }),
        });
        if (!gatewayResponse.ok || typeof gatewayOrder.id !== 'string') {
            await orderRef.update({ status: 'failed', last_error: 'Razorpay order creation failed.', updated_at: new Date().toISOString() });
            await requestRef.update({ state: 'failed', updated_at: new Date().toISOString() });
            sendJson(response, 502, { error: 'Razorpay could not create the payment order. Please retry checkout.' });
            return;
        }
        const now = new Date().toISOString();
        await db.runTransaction(async (transaction) => {
            const claimRef = db.collection('razorpayOrderClaims').doc(String(gatewayOrder.id));
            const claim = await transaction.get(claimRef);
            if (claim.exists)
                throw new Error('Razorpay returned an order ID that is already linked. Contact the fest desk.');
            transaction.create(claimRef, { payment_order_id: paymentOrderId, created_at: now });
            transaction.update(orderRef, { razorpay_order_id: gatewayOrder.id, status: 'created', updated_at: now });
            transaction.update(requestRef, { state: 'created', updated_at: now });
        });
        sendJson(response, 200, {
            success: true, keyId, orderId: gatewayOrder.id, amount: checkout.amountPaise, currency: 'INR', mode,
            eventTitle: checkout.eventIds.length === 1 ? checkout.items[0].eventTitle : `${checkout.items.length} FESTRONIX passes`, receipt,
        });
    }
    catch (error) {
        if (isQuotaError(error)) {
            sendJson(response, 503, { error: 'Firebase is temporarily over its Firestore quota. Payment checkout is paused; please retry shortly.' });
            return;
        }
        const message = error instanceof Error ? error.message : 'Unable to start the payment checkout.';
        sendJson(response, 409, { error: message });
    }
});
function signaturesMatch(expected, supplied) {
    const left = Buffer.from(expected, 'hex');
    const right = Buffer.from(supplied, 'hex');
    return left.length === 32 && right.length === left.length && (0, node_crypto_1.timingSafeEqual)(left, right);
}
async function getOrderByRazorpayId(db, razorpayOrderId) {
    const claim = await db.collection('razorpayOrderClaims').doc(razorpayOrderId).get();
    if (!claim.exists)
        return null;
    const orderId = clean(claim.get('payment_order_id'), 80);
    if (!orderId)
        return null;
    const order = await db.collection(PAYMENT_ORDER_COLLECTION).doc(orderId).get();
    return order.exists ? { ref: order.ref, data: order.data() } : null;
}
async function refundCapturedPayment(paymentId, orderId, amount, alreadyRefunded, keyId, keySecret) {
    const remaining = Math.max(0, amount - alreadyRefunded);
    if (!Number.isSafeInteger(amount) || amount <= 0)
        return { success: false, error: 'The captured payment amount is invalid for a refund.' };
    if (remaining === 0)
        return { success: true, alreadyRefunded: true };
    try {
        const { response, body } = await callRazorpay(`payments/${encodeURIComponent(paymentId)}/refunds`, keyId, keySecret, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount: remaining, receipt: `FEST-${orderId}`.slice(0, 40), notes: { reason: 'registration_finalization_failed', razorpay_order_id: orderId } }),
        });
        if (response.ok && typeof body.id === 'string')
            return { success: true, refundId: body.id };
        const recheck = await callRazorpay(`payments/${encodeURIComponent(paymentId)}`, keyId, keySecret);
        if (recheck.response.ok && Number(recheck.body.amount_refunded || 0) >= amount)
            return { success: true, alreadyRefunded: true };
        return { success: false, error: clean(requestObject(body.error).description ?? requestObject(body.error).reason, 400) || 'Razorpay refund could not be created.' };
    }
    catch {
        return { success: false, error: 'Razorpay refund request could not reach the payment gateway.' };
    }
}
async function persistRefundOutcome(orderRef, current, paymentId, reason, refund) {
    const now = new Date().toISOString();
    await orderRef.update({
        status: current.status === 'paid' ? 'paid' : refund.success ? 'failed' : 'attempted',
        razorpay_payment_id: current.status === 'paid' ? current.razorpay_payment_id : paymentId,
        refund_status: refund.success ? 'succeeded' : 'failed',
        refund_id: refund.refundId || current.refund_id || null,
        refund_payment_id: paymentId,
        refund_error: refund.success ? null : clean(refund.error, 500) || 'Refund failed.',
        last_error: refund.success ? reason : `${reason} Refund requires manual review.`,
        updated_at: now,
    });
}
function prepareRegistration(db, eventId, event, item, paymentId, orderId, participant, registrationId, displayId, token, deliveryToken, now) {
    const fee = participant.isLeader ? item.fee : 0;
    const data = {
        id: registrationId,
        display_id: displayId,
        user_id: null,
        buyer_roll: participant.isLeader ? item.buyerRoll || null : participant.roll,
        event_id: eventId,
        event_title: clean(event.title, 140),
        leader_name: participant.name,
        leader_email: participant.email,
        lookup_email: normalizeEmail(participant.email),
        leader_phone: participant.phone,
        leader_college: participant.college,
        leader_roll: participant.roll,
        lookup_roll: (0, registrationClaims_1.normalizeRegistrationRoll)(participant.roll),
        format: item.format,
        fee,
        source: 'online',
        payment_status: item.fee === 0 ? 'not_applicable' : 'verified',
        payment_method: item.fee === 0 ? 'none' : 'razorpay',
        transaction_id: item.fee === 0 ? null : paymentId,
        payment_screenshot_url: null,
        rejection_reason: null,
        verified_by: null,
        verified_at: now,
        spot_registered_by: null,
        team_name: item.teamName || null,
        team_code: item.teamCode || null,
        department_code: clean(event.department_code, 30),
        checked_in: false,
        razorpay_order_id: item.fee === 0 ? null : orderId,
        razorpay_payment_id: item.fee === 0 ? null : paymentId,
        created_at: now,
        updated_at: now,
        qr_token: token,
    };
    const deliveryData = {
        id: (0, node_crypto_1.randomUUID)(),
        registration_id: registrationId,
        recipient_email: participant.email,
        delivery_token: deliveryToken,
        status: 'queued',
        attempts: 0,
        last_error: null,
        sent_at: null,
        created_at: now,
        updated_at: now,
    };
    return { data, deliveryData, fee, client: mapRegistration({ ...data, teammates: participant.isLeader ? item.teammates : [] }, event, fee, paymentId, orderId, item.fee, deliveryToken) };
}
async function finalizeCapturedOrder(db, orderRef, paymentId, razorpayOrderId, claimSecret, freeRegistration = false) {
    return db.runTransaction(async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);
        if (!orderSnapshot.exists)
            throw new Error('The payment order could not be found.');
        const order = orderSnapshot.data();
        if (freeRegistration) {
            if (order.kind !== 'free_registration' || Number(order.amount_paise) !== 0 || order.status === 'failed') {
                throw new Error('This free registration request is not available for finalization.');
            }
            if (order.status === 'completed' && order.result_payload)
                return order.result_payload;
        }
        else {
            if (order.status === 'paid' && order.razorpay_payment_id === paymentId && order.result_payload)
                return order.result_payload;
            if (!['created', 'attempted'].includes(String(order.status)))
                throw new Error('This payment order is not available for registration finalization.');
        }
        const payload = requestObject(order.payload);
        const items = Array.isArray(payload.items) ? payload.items.map(value => requestObject(value)) : [];
        if (items.length < 1 || items.length > MAX_ORDER_ITEMS)
            throw new Error('The payment order has an invalid registration roster.');
        if (freeRegistration && items.some(item => item.fee !== 0))
            throw new Error('A free registration request cannot contain a paid event.');
        if (items.some(item => item.format !== 'individual') && items.length > 1)
            throw new Error('Team event checkout cannot be combined with other event passes.');
        const eventIds = [...new Set(items.map(item => item.eventId))];
        const eventRefs = eventIds.map(id => db.collection('events').doc(id));
        const eventSnapshots = await Promise.all(eventRefs.map(ref => transaction.get(ref)));
        const teamDocumentIds = [...new Set(items.map(item => clean(item.teamDocumentId, 80)).filter(Boolean))];
        const teamRefs = teamDocumentIds.map(id => db.collection('teams').doc(id));
        const teamSnapshots = await Promise.all(teamRefs.map(ref => transaction.get(ref)));
        const claimKeys = new Map();
        for (const item of items) {
            for (const roll of [item.leaderRoll, ...item.teammates.map(member => member.rollNumber)]) {
                const claimId = (0, registrationClaims_1.registrationRollClaimId)(item.eventId, roll, claimSecret);
                claimKeys.set(claimId, { eventId: item.eventId, roll, teamCode: (0, registrationClaims_1.normalizeRegistrationTeamCode)(item.teamCode) });
            }
        }
        const claimRefs = [...claimKeys.keys()].map(id => db.collection('registrationRollClaims').doc(id));
        const claimSnapshots = await Promise.all(claimRefs.map(ref => transaction.get(ref)));
        const requestedPassCount = items.reduce((count, item) => count + 1 + item.teammates.length, 0);
        const displayIds = [];
        const uniqueDisplayIds = new Set();
        while (displayIds.length < requestedPassCount) {
            const displayId = createDisplayId();
            if (uniqueDisplayIds.has(displayId))
                continue;
            uniqueDisplayIds.add(displayId);
            displayIds.push(displayId);
        }
        const ticketTokens = displayIds.map(displayId => createQrToken(displayId));
        const deliveryTokens = items.flatMap(item => item.teammates.length
            ? [emailToken(), ...item.teammates.map(member => member.email ? emailToken() : '')]
            : [emailToken()]);
        const displayRefs = displayIds.map(value => db.collection('registrationDisplayClaims').doc(value));
        const tokenRefs = ticketTokens.map(value => db.collection('ticketTokenClaims').doc((0, node_crypto_1.createHash)('sha256').update(value).digest('hex')));
        const displaySnapshots = await Promise.all(displayRefs.map(ref => transaction.get(ref)));
        const tokenSnapshots = await Promise.all(tokenRefs.map(ref => transaction.get(ref)));
        if (displaySnapshots.some(snapshot => snapshot.exists) || tokenSnapshots.some(snapshot => snapshot.exists)) {
            throw new Error('Could not allocate unique pass identifiers. Retry the payment verification.');
        }
        for (let index = 0; index < claimSnapshots.length; index += 1) {
            const snapshot = claimSnapshots[index];
            if (!snapshot.exists)
                continue;
            const current = snapshot.data();
            const requestedTeamCode = claimKeys.get(snapshot.id)?.teamCode || '';
            const storedCodes = Array.isArray(current.team_codes) ? current.team_codes.map(registrationClaims_1.normalizeRegistrationTeamCode).filter(Boolean) : [];
            if (current.conflict === true || !requestedTeamCode || storedCodes.length !== 1 || storedCodes[0] !== requestedTeamCode) {
                throw new Error(`A participant is already registered for ${items.find(item => item.eventId === claimKeys.get(snapshot.id)?.eventId)?.eventTitle || 'this event'}. Use the existing pass instead of paying again.`);
            }
        }
        for (let index = 0; index < teamSnapshots.length; index += 1) {
            const teamSnapshot = teamSnapshots[index];
            const item = items.find(candidate => candidate.teamDocumentId === teamSnapshot.id);
            if (!teamSnapshot.exists)
                continue;
            const currentTeam = teamSnapshot.data();
            if (!item || (0, registrationClaims_1.normalizeRegistrationTeamCode)(currentTeam.team_code) !== (0, registrationClaims_1.normalizeRegistrationTeamCode)(item.teamCode) ||
                (0, registrationClaims_1.normalizeRegistrationRoll)(currentTeam.leader_roll) !== item.leaderRoll ||
                clean(currentTeam.event_id, 160) !== item.eventId) {
                throw new Error('The team record no longer matches this payment order. Contact the fest desk.');
            }
        }
        const registrations = [];
        const registrationIdsForPassClaims = [];
        const now = new Date().toISOString();
        let registrationCursor = 0;
        const eventSnapshotsById = new Map(eventSnapshots.map(snapshot => [snapshot.id, snapshot]));
        const participantCounts = new Map();
        for (const item of items) {
            participantCounts.set(item.eventId, (participantCounts.get(item.eventId) || 0) + 1 + item.teammates.length);
        }
        for (const eventSnapshot of eventSnapshots) {
            if (!eventSnapshot.exists)
                throw new Error('The registration event no longer exists.');
            const event = eventSnapshot.data();
            assertEventAcceptsRegistration(eventSnapshot.id, event);
            const participantCount = participantCounts.get(eventSnapshot.id) || 0;
        }
        // Preserve the checkout item order exactly. Multi-pass carts may interleave
        // events, so grouping registrations by event here would mismatch their
        // display IDs, QR tokens, and email delivery tokens.
        for (const item of items) {
            const eventSnapshot = eventSnapshotsById.get(item.eventId);
            if (!eventSnapshot?.exists)
                throw new Error('The registration event no longer exists.');
            const event = eventSnapshot.data();
            const leaderId = (0, node_crypto_1.randomUUID)();
            const leaderDisplayId = displayIds[registrationCursor];
            const leaderQr = ticketTokens[registrationCursor];
            const leaderEmailToken = deliveryTokens[registrationCursor];
            registrationCursor += 1;
            const leader = prepareRegistration(db, eventSnapshot.id, event, item, paymentId, razorpayOrderId, { name: item.leaderName, email: item.leaderEmail, phone: item.leaderPhone, college: item.leaderCollege, roll: item.leaderRoll, isLeader: true }, leaderId, leaderDisplayId, leaderQr, leaderEmailToken, now);
            const leaderRef = db.collection('registrations').doc(leaderId);
            const ticketRef = db.collection('tickets').doc(leaderId);
            const deliveryRef = db.collection('emailDeliveries').doc(leaderEmailToken);
            transaction.create(leaderRef, leader.data);
            transaction.create(ticketRef, { id: leaderId, registration_id: leaderId, qr_token: leaderQr, checked_in: false, checked_in_at: null, checked_in_by: null, created_at: now });
            transaction.create(deliveryRef, leader.deliveryData);
            if (item.teamCode) {
                const teamDocumentId = clean(item.teamDocumentId, 80);
                if (teamDocumentId) {
                    const teamRef = db.collection('teams').doc(teamDocumentId);
                    const existingTeam = teamSnapshots.find(snapshot => snapshot.id === teamDocumentId);
                    const teamData = {
                        id: teamDocumentId,
                        team_code: item.teamCode,
                        lookup_team_code: (0, registrationClaims_1.normalizeRegistrationTeamCode)(item.teamCode),
                        team_name: item.teamName,
                        event_id: eventSnapshot.id,
                        event_title: clean(event.title, 140),
                        registration_id: leaderDisplayId,
                        leader_id: null,
                        leader_name: item.leaderName,
                        leader_roll: item.leaderRoll,
                        leader_email: item.leaderEmail,
                        leader_phone: item.leaderPhone,
                        leader_college: item.leaderCollege,
                        members: item.teammates,
                        member_count: item.teammates.length,
                        max_team_size: Number(event.max_team_size),
                        min_team_size: Number(event.min_team_size),
                        created_at: existingTeam?.get('created_at') || now,
                        updated_at: now,
                    };
                    if (existingTeam?.exists)
                        transaction.set(teamRef, teamData, { merge: true });
                    else
                        transaction.create(teamRef, teamData);
                }
            }
            registrations.push(leader.client);
            registrationIdsForPassClaims.push(leaderId);
            const participantRegistrationIds = [leaderId];
            for (const member of item.teammates) {
                const memberId = (0, node_crypto_1.randomUUID)();
                const memberDisplay = displayIds[registrationCursor];
                const memberQr = ticketTokens[registrationCursor];
                const memberEmailToken = deliveryTokens[registrationCursor];
                registrationCursor += 1;
                const memberRegistration = prepareRegistration(db, eventSnapshot.id, event, item, paymentId, razorpayOrderId, { name: member.name, email: member.email, phone: member.phone, college: member.college, roll: member.rollNumber, isLeader: false }, memberId, memberDisplay, memberQr, memberEmailToken, now);
                const memberRef = db.collection('registrations').doc(memberId);
                transaction.create(memberRef, memberRegistration.data);
                transaction.create(db.collection('tickets').doc(memberId), { id: memberId, registration_id: memberId, qr_token: memberQr, checked_in: false, checked_in_at: null, checked_in_by: null, created_at: now });
                if (member.email)
                    transaction.create(db.collection('emailDeliveries').doc(memberEmailToken), memberRegistration.deliveryData);
                const memberRecordId = (0, node_crypto_1.randomUUID)();
                transaction.create(db.collection('registrationMembers').doc(memberRecordId), {
                    id: memberRecordId,
                    registration_id: leaderId,
                    name: member.name,
                    email: member.email,
                    lookup_email: normalizeEmail(member.email),
                    phone: member.phone,
                    college: member.college,
                    roll_number: member.rollNumber,
                    lookup_roll: (0, registrationClaims_1.normalizeRegistrationRoll)(member.rollNumber),
                    created_at: now,
                });
                participantRegistrationIds.push(memberId);
                registrationIdsForPassClaims.push(memberId);
            }
            // The old PostgreSQL trigger represented every teammate both in the
            // leader's member rows and as an individually scannable pass.
            for (const person of [{ roll: item.leaderRoll, registrationIds: [leaderId] }, ...item.teammates.map((member, index) => ({ roll: member.rollNumber, registrationIds: [leaderId, participantRegistrationIds[index + 1]] }))]) {
                const claimId = (0, registrationClaims_1.registrationRollClaimId)(eventSnapshot.id, person.roll, claimSecret);
                const claimRef = db.collection('registrationRollClaims').doc(claimId);
                const oldClaim = claimSnapshots.find(snapshot => snapshot.id === claimId)?.data();
                const existingIds = Array.isArray(oldClaim?.registration_ids) ? oldClaim.registration_ids.map(String) : [];
                transaction.set(claimRef, {
                    event_id: eventSnapshot.id,
                    roll_hash: claimId.slice(eventSnapshot.id.length + 2),
                    registration_ids: [...new Set([...existingIds, ...person.registrationIds])].sort(),
                    team_codes: item.teamCode ? [(0, registrationClaims_1.normalizeRegistrationTeamCode)(item.teamCode)] : [],
                    conflict: false,
                });
            }
        }
        for (const eventSnapshot of eventSnapshots) {
            const event = eventSnapshot.data();
            const registeredCount = Number(event.registered_count || 0) + (participantCounts.get(eventSnapshot.id) || 0);
            transaction.update(eventSnapshot.ref, { registered_count: registeredCount, updated_at: now });
            const publicEventRef = db.collection('publicEvents').doc(eventSnapshot.id);
            if (event.status === 'open' && event.approval_status === 'approved') {
                transaction.set(publicEventRef, { registeredCount }, { merge: true });
            }
        }
        for (let index = 0; index < displayRefs.length; index += 1) {
            transaction.create(displayRefs[index], { registration_id: registrationIdsForPassClaims[index], created_at: now });
            transaction.create(tokenRefs[index], { registration_id: registrationIdsForPassClaims[index], created_at: now });
        }
        const result = {
            success: true,
            alreadyFinalized: false,
            razorpayOrderId: freeRegistration ? undefined : razorpayOrderId,
            razorpayPaymentId: freeRegistration ? undefined : paymentId,
            registrations,
        };
        transaction.update(orderRef, {
            status: freeRegistration ? 'completed' : 'paid', razorpay_payment_id: freeRegistration ? null : paymentId, result_payload: result,
            last_error: null, paid_at: now, updated_at: now,
        });
        return result;
    });
}
/**
 * Atomically issue guest passes for an all-free order. It shares the same
 * capacity, roll-claim, ticket, QR, and event-count finalizer as captured
 * Razorpay payments, but never creates a Razorpay payment/order identifier.
 */
exports.createFreeRegistrations = (0, https_1.onCall)({
    region: 'asia-south1', timeoutSeconds: 120, secrets: [REGISTRATION_ROLL_CLAIM_SECRET, BREVO_API_KEY],
}, async (request) => {
    if (!await rateLimit(request.rawRequest, 'free-registration')) {
        throw new https_1.HttpsError('resource-exhausted', 'Too many registration attempts. Wait a minute and try again.');
    }
    const body = requestObject(request.data);
    const requestId = clean(body.requestId, 80).toLowerCase();
    if (!UUID_PATTERN.test(requestId))
        throw new https_1.HttpsError('invalid-argument', 'The registration request ID is invalid. Refresh and retry.');
    const db = (0, firestore_1.getFirestore)();
    let checkout;
    try {
        checkout = await buildCheckoutPayload(db, body, true);
    }
    catch (error) {
        throw new https_1.HttpsError('failed-precondition', error instanceof Error ? error.message : 'The free registration could not be validated.');
    }
    if (checkout.amountPaise !== 0 || checkout.items.some(item => item.fee !== 0)) {
        throw new https_1.HttpsError('failed-precondition', 'This request includes a paid event and must use Razorpay checkout.');
    }
    const fingerprint = requestFingerprint(checkout.items);
    const orderRef = db.collection(PAYMENT_ORDER_COLLECTION).doc(`free_${requestId}`);
    const now = new Date().toISOString();
    try {
        await db.runTransaction(async (transaction) => {
            const existing = await transaction.get(orderRef);
            if (existing.exists) {
                if (existing.get('kind') !== 'free_registration' || existing.get('request_fingerprint') !== fingerprint) {
                    throw new https_1.HttpsError('already-exists', 'This request ID was already used for different registration details. Refresh and retry.');
                }
                return;
            }
            transaction.create(orderRef, {
                id: orderRef.id,
                kind: 'free_registration',
                request_fingerprint: fingerprint,
                requested_event_id: checkout.requestedEvent,
                event_ids: checkout.eventIds,
                amount_paise: 0,
                currency: 'INR',
                status: 'created',
                payload: { eventIds: checkout.eventIds, items: checkout.items },
                created_at: now,
                updated_at: now,
            });
        });
        const result = await finalizeCapturedOrder(db, orderRef, '', '', REGISTRATION_ROLL_CLAIM_SECRET.value(), true);
        const registrationIds = Array.isArray(result.registrations)
            ? result.registrations.map((registration) => clean(registration.uuid, 80)).filter(Boolean)
            : [];
        await dispatchRegistrationEmails(db, registrationIds);
        return result;
    }
    catch (error) {
        if (error instanceof https_1.HttpsError)
            throw error;
        throw new https_1.HttpsError('failed-precondition', error instanceof Error ? error.message : 'The free registration could not be completed. Check My Passes before retrying.');
    }
});
async function processCapturedPayment(razorpayOrderId, paymentId, db) {
    const keyId = RAZORPAY_KEY_ID.value().trim();
    const keySecret = RAZORPAY_KEY_SECRET.value();
    const mode = getMode(keyId);
    if (!mode || !keySecret)
        throw new Error('Razorpay credentials are not configured correctly.');
    const found = await getOrderByRazorpayId(db, razorpayOrderId);
    if (!found)
        return { ignored: true };
    const order = found.data;
    const { response: paymentResponse, body: payment } = await callRazorpay(`payments/${encodeURIComponent(paymentId)}`, keyId, keySecret);
    const captured = paymentResponse.ok && payment.order_id === razorpayOrderId && payment.status === 'captured' &&
        Number.isSafeInteger(Number(payment.amount)) && Number(payment.amount) > 0;
    if (!captured)
        throw new Error('Razorpay has not confirmed a captured payment for this order.');
    if (Number(payment.amount) !== Number(order.amount_paise) || payment.currency !== order.currency) {
        const refund = await refundCapturedPayment(paymentId, razorpayOrderId, Number(payment.amount), Number(payment.amount_refunded || 0), keyId, keySecret);
        await persistRefundOutcome(found.ref, order, paymentId, 'Captured payment amount or currency did not match the stored Razorpay order.', refund);
        throw new Error(refund.success ? 'The payment did not match the stored order and has been refunded.' : 'The payment did not match the order; the refund needs manual review.');
    }
    if (order.status === 'paid' && order.result_payload) {
        const savedResult = order.result_payload;
        const hasPasses = Array.isArray(savedResult.registrations) && savedResult.registrations.length > 0;
        if (order.razorpay_payment_id === paymentId && hasPasses) {
            await dispatchOrderEmails(db, razorpayOrderId);
            return savedResult;
        }
        if (order.razorpay_payment_id === paymentId && !hasPasses) {
            const payload = requestObject(order.payload);
            const items = Array.isArray(payload.items) ? payload.items.map(value => requestObject(value)) : [];
            const hasParticipantData = items.some(item => clean(item.leaderName ?? item.leader_name, 120) &&
                EMAIL_PATTERN.test(normalizeEmail(item.leaderEmail ?? item.leader_email)) &&
                clean(item.leaderRoll ?? item.leader_roll, 50));
            if (!hasParticipantData) {
                throw new Error('This captured payment was recovered without participant details, so no pass can be issued from it. Re-enter your registration details with the same payment ID or contact the fest desk; do not pay again.');
            }
            const recovered = await finalizeCapturedOrder(db, found.ref, paymentId, razorpayOrderId, REGISTRATION_ROLL_CLAIM_SECRET.value());
            await dispatchOrderEmails(db, razorpayOrderId);
            return recovered;
        }
        const refund = await refundCapturedPayment(paymentId, razorpayOrderId, Number(payment.amount), Number(payment.amount_refunded || 0), keyId, keySecret);
        await persistRefundOutcome(found.ref, order, paymentId, 'An additional captured payment was made for an already paid order.', refund);
        throw new Error(refund.success ? 'This order was already paid. The additional payment has been refunded.' : 'This order was already paid. The additional payment needs manual refund review.');
    }
    if (order.status === 'failed' && order.refund_status === 'succeeded')
        throw new Error('This payment was refunded because registration could not be completed.');
    try {
        const result = await finalizeCapturedOrder(db, found.ref, paymentId, razorpayOrderId, REGISTRATION_ROLL_CLAIM_SECRET.value());
        await dispatchOrderEmails(db, razorpayOrderId);
        return result;
    }
    catch (finalizationError) {
        const reason = `Payment was captured but registration finalization failed: ${finalizationError instanceof Error ? finalizationError.message.slice(0, 500) : 'unknown error'}`;
        const currentSnapshot = await found.ref.get();
        const current = currentSnapshot.data();
        if (current.status === 'paid' && current.razorpay_payment_id === paymentId && current.result_payload) {
            await dispatchOrderEmails(db, razorpayOrderId);
            return current.result_payload;
        }
        await found.ref.update({ status: 'attempted', razorpay_payment_id: paymentId, refund_status: 'pending', refund_error: null, last_error: reason, updated_at: new Date().toISOString() });
        const refund = await refundCapturedPayment(paymentId, razorpayOrderId, Number(payment.amount), Number(payment.amount_refunded || 0), keyId, keySecret);
        await persistRefundOutcome(found.ref, current, paymentId, reason, refund);
        if (refund.success)
            throw new Error(`Payment was captured, but registration could not be completed. The payment was refunded. Refund ID: ${refund.refundId || 'confirmed'}.`);
        throw new Error(`Payment was captured but registration failed. The refund needs manual review for payment ${paymentId}.`);
    }
}
exports.verifyRazorpayPayment = (0, https_1.onRequest)({
    region: 'asia-south1', timeoutSeconds: 120, memory: '512MiB', maxInstances: 20,
    secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, REGISTRATION_ROLL_CLAIM_SECRET, BREVO_API_KEY],
}, async (request, response) => {
    if (!configureCors(request, response))
        return;
    if (request.method === 'OPTIONS') {
        sendEmpty(response, 204);
        return;
    }
    if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }
    try {
        if (!await rateLimit(request, 'verify-payment')) {
            sendJson(response, 429, { error: 'Too many verification attempts. Wait a minute and retry.' });
            return;
        }
        const body = requestObject(request.body);
        const orderId = clean(body.razorpay_order_id, 100);
        const paymentId = clean(body.razorpay_payment_id, 100);
        const signature = clean(body.razorpay_signature, 128).toLowerCase();
        if (!orderId || !paymentId || !/^[a-f0-9]{64}$/.test(signature)) {
            sendJson(response, 400, { error: 'Razorpay checkout verification data is incomplete.' });
            return;
        }
        const keySecret = RAZORPAY_KEY_SECRET.value();
        const expected = (0, node_crypto_1.createHmac)('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
        if (!signaturesMatch(expected, signature)) {
            sendJson(response, 400, { error: 'Razorpay signature verification failed.' });
            return;
        }
        const result = await processCapturedPayment(orderId, paymentId, (0, firestore_1.getFirestore)());
        if (result.ignored) {
            sendJson(response, 404, { error: 'The payment order could not be found.' });
            return;
        }
        sendJson(response, 200, result);
    }
    catch (error) {
        if (isQuotaError(error)) {
            sendJson(response, 503, { error: 'Firebase is temporarily over its Firestore quota. Payment verification is paused; your payment will be reconciled when quota recovers.' });
            return;
        }
        sendJson(response, 409, { error: error instanceof Error ? error.message : 'Unable to verify the Razorpay payment.' });
    }
});
function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character] || character));
}
function parseSender(value) {
    const input = value.trim();
    const match = input.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/);
    const name = match ? match[1].trim() : 'FESTRONIX 2026';
    const email = match ? match[2].trim() : input;
    if (!EMAIL_PATTERN.test(email))
        return null;
    return { name: name || 'FESTRONIX 2026', email };
}
function displayValue(value, fallback) {
    const text = String(value ?? '').trim();
    return text || fallback;
}
function humanize(value) {
    return String(value ?? '').replace(/[_-]+/gu, ' ').replace(/\b\w/gu, character => character.toUpperCase()).trim();
}
function formatAmount(value) {
    const amount = Number(value ?? 0);
    return Number.isFinite(amount) ? `₹${amount.toLocaleString('en-IN')}` : '₹0';
}
async function fetchEmailAsset(url, name) {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
        if (!response.ok)
            return null;
        const bytes = Buffer.from(await response.arrayBuffer());
        return bytes.length ? { name, content: bytes.toString('base64') } : null;
    }
    catch {
        return null;
    }
}
/**
 * New registrations store the ticket at tickets/{registrationId}, but migrated
 * records kept their own ticket document ID and only reference the registration
 * in a field. Resolve both shapes so pass emails and public passes always carry
 * the same QR token as the registration.
 */
async function resolveQrToken(db, registrationId, registration, directSnapshot) {
    const direct = directSnapshot ?? await db.collection('tickets').doc(registrationId).get();
    const directToken = clean(direct.get('qr_token'), 200);
    if (directToken)
        return directToken;
    const linked = await db.collection('tickets').where('registration_id', '==', registrationId).limit(1).get();
    for (const ticket of linked.docs) {
        const token = clean(ticket.get('qr_token'), 200);
        if (token)
            return token;
    }
    return clean(registration.qr_token, 200);
}
async function sendPassEmail(db, deliveryToken) {
    const deliveryRef = db.collection('emailDeliveries').doc(deliveryToken);
    const deliverySnapshot = await deliveryRef.get();
    if (!deliverySnapshot.exists)
        return false;
    const delivery = deliverySnapshot.data();
    if (delivery.status === 'sent')
        return true;
    const claimed = await db.runTransaction(async (transaction) => {
        const currentSnapshot = await transaction.get(deliveryRef);
        if (!currentSnapshot.exists)
            return false;
        const current = currentSnapshot.data();
        if (current.status === 'sent')
            return false;
        const latestUpdate = Date.parse(String(current.updated_at || ''));
        const stale = current.status === 'sending' && Number.isFinite(latestUpdate) && Date.now() - latestUpdate > 15 * 60_000;
        if (current.status === 'sending' && !stale)
            return false;
        if (!['queued', 'failed', 'sending'].includes(String(current.status)))
            return false;
        transaction.update(deliveryRef, { status: 'sending', attempts: Number(current.attempts || 0) + 1, updated_at: new Date().toISOString() });
        return true;
    });
    if (!claimed)
        return delivery.status === 'sent';
    const registrationId = clean(delivery.registration_id, 80);
    const registrationSnapshot = await db.collection('registrations').doc(registrationId).get();
    if (!registrationSnapshot.exists) {
        await deliveryRef.update({ status: 'failed', last_error: 'The registration record was not found.', updated_at: new Date().toISOString() });
        return false;
    }
    const registration = registrationSnapshot.data();
    // A Razorpay pass email is only valid after the captured payment has been
    // verified and persisted. Free passes use payment_status 'not_applicable'.
    const paymentMethod = clean(registration.payment_method, 40);
    const paymentStatus = clean(registration.payment_status, 40);
    if (paymentMethod === 'razorpay' && (paymentStatus !== 'verified' || !clean(registration.razorpay_payment_id, 100))) {
        await deliveryRef.update({ status: 'failed', last_error: 'The payment has not been verified yet.', updated_at: new Date().toISOString() });
        return false;
    }
    const qrToken = await resolveQrToken(db, registrationId, registration);
    const eventSnapshot = await db.collection('events').doc(clean(registration.event_id, 80)).get();
    const event = eventSnapshot.exists ? eventSnapshot.data() : {};
    const displayId = clean(registration.display_id, 80);
    const site = publicSiteUrl();
    const passUrl = `${site}/passes?registration=${encodeURIComponent(displayId)}`;
    const sender = parseSender(REGISTRATION_MAIL_FROM.value());
    const recipient = clean(delivery.recipient_email, 180) || clean(registration.leader_email, 180);
    if (isBlockedPassRecipient(recipient)) {
        await deliveryRef.update({
            status: 'failed',
            last_error: 'This shared mailbox is blocked for FESTRONIX pass delivery. Use the participant\'s own email address.',
            updated_at: new Date().toISOString(),
        });
        return false;
    }
    if (!BREVO_API_KEY.value() || !sender || !EMAIL_PATTERN.test(recipient)) {
        await deliveryRef.update({ status: 'failed', last_error: 'Pass email provider or verified sender is not configured.', updated_at: new Date().toISOString() });
        return false;
    }
    const eventTitle = clean(registration.event_title, 140) || 'FESTRONIX event';
    const participant = clean(registration.leader_name, 120) || 'FESTRONIX participant';
    let fee = Number(registration.fee || 0);
    const statusLabel = paymentStatus === 'verified' ? 'PAID · CONFIRMED' : paymentStatus === 'not_applicable' ? 'CONFIRMED' : paymentStatus.toUpperCase();
    const safe = (value) => escapeHtml(value);
    // Render the QR from a PNG endpoint so email clients cannot recolor the
    // white quiet zone in dark mode. The same PNG is attached as a fallback.
    let qrBlock = qrToken ? `<p><strong>Entry QR token:</strong> ${safe(qrToken)}</p>` : '';
    if (qrToken) {
        const qrImageUrl = `${site}/api/qr/${encodeURIComponent(qrToken)}.png`;
        qrBlock = `<div style="margin:22px auto;text-align:center;color-scheme:light only"><table role="presentation" align="center" bgcolor="#FFFFFF" style="border-collapse:separate;border-spacing:0;background-color:#FFFFFF!important;border-radius:12px"><tr><td align="center" bgcolor="#FFFFFF" style="padding:12px;background-color:#FFFFFF!important;border-radius:12px"><img src="${safe(qrImageUrl)}" width="230" height="230" alt="FESTRONIX entry QR code with a white background" style="display:block;width:230px;height:230px;max-width:100%;border:0;background-color:#FFFFFF;color-scheme:light only"></td></tr></table><div style="margin-top:10px;color:#94a3b8;font-size:12px;word-break:break-all">Token: ${safe(qrToken)}</div></div>`;
    }
    // Attach the QR as a real PNG: Gmail can hide remote images, so the
    // attachment guarantees the pass is usable from the email itself.
    let qrAttachment = null;
    if (qrToken) {
        try {
            const png = await (0, qrcode_1.toBuffer)(qrToken, {
                width: 420,
                margin: 2,
                errorCorrectionLevel: 'M',
                color: { dark: '#07111F', light: '#FFFFFF' },
            });
            qrAttachment = { name: `festronix-qr-${qrToken}.png`, content: png.toString('base64') };
        }
        catch {
            // The hosted image and token text below remain available.
        }
    }
    const firstName = participant.split(/\s+/u)[0] || participant;
    const eventDate = displayValue(event.date_display, 'Date to be announced');
    const eventTime = displayValue(event.time_display, 'Time to be announced');
    const venue = displayValue(event.venue, 'Venue to be announced');
    const whatsappGroupLink = clean(event.whatsapp_group_link || event.whatsappGroupLink, 1000);
    const department = displayValue(registration.department_code || event.department_code, 'FESTRONIX');
    const formatLabel = humanize(registration.format || event.format || 'individual').toUpperCase();
    const teamName = clean(registration.team_name, 120);
    const teamCode = clean(registration.team_code, 80);
    const isTeam = Boolean(teamName || teamCode || ['team', 'duo'].includes(String(registration.format || event.format).toLowerCase()));
    if (isTeam && fee <= 0 && teamCode) {
        const teamPasses = await db.collection('registrations')
            .where('team_code', '==', teamCode)
            .get();
        const leaderPayment = teamPasses.docs
            .map(document => document.data())
            .find(row => clean(row.event_id, 80) === clean(registration.event_id, 80)
            && clean(row.buyer_roll, 50) === clean(row.leader_roll, 50)
            && Number(row.fee || 0) > 0);
        if (leaderPayment)
            fee = Number(leaderPayment.fee);
    }
    const ticketType = `${department} · ${formatLabel}`;
    const quantity = isTeam ? '1' : '1';
    const orderId = clean(registration.razorpay_order_id, 100) || clean(registration.transaction_id, 100) || displayId;
    const transactionId = clean(registration.transaction_id, 100) || clean(registration.razorpay_payment_id, 100) || 'Not required';
    const teamLine = isTeam
        ? `Team: ${teamName || 'Team registration'}${teamCode ? ` (${teamCode})` : ''}`
        : 'Individual registration';
    const rules = Array.isArray(event.rules)
        ? event.rules.map(rule => clean(rule, 220)).filter(Boolean).slice(0, 4)
        : [];
    const ruleRows = (rules.length ? rules : [
        'Have your QR ready at the gate and keep your phone brightness high.',
        'A valid college photo ID must match the pass holder name.',
        'Each unique QR code is valid for one entry only.',
    ]).map(rule => `<tr><td style="padding:0 0 10px 0;color:#DCE3E8;font-size:14px;line-height:21px;">&#9679;&nbsp; ${safe(rule)}</td></tr>`).join('');
    const calendarUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`FESTRONIX 2026 · ${eventTitle}`)}&details=${encodeURIComponent(`${teamLine}\nPass: ${displayId}\n${passUrl}`)}&location=${encodeURIComponent(venue)}`;
    const whatsappButton = whatsappGroupLink
        ? `<div style="max-width:440px;margin:12px auto 0"><a href="${safe(whatsappGroupLink)}" style="display:block;background:#128C7E;color:#fff;text-align:center;padding:14px 12px;border-radius:50px;font-size:12px;font-weight:800;letter-spacing:1px">&#128172; JOIN EVENT WHATSAPP GROUP</a></div>`
        : '';
    const passStatus = safe(statusLabel.replace(' · ', ' &bull; '));
    const assetUrl = (path) => `${site}/${path.split('/').map(encodeURIComponent).join('/')}`;
    const imageAssets = await Promise.all([
        fetchEmailAsset(assetUrl('festronix_3d_logo_transparent.png'), 'festronix-inline-logo.png'),
        fetchEmailAsset(assetUrl('sanvi_homes_logo.png'), 'festronix-inline-sanvi.png'),
        fetchEmailAsset(assetUrl('vencorpia_logo.png'), 'festronix-inline-vencorpia.png'),
        fetchEmailAsset(assetUrl('sac-vmeg logo.jpeg'), 'festronix-inline-sac.jpeg'),
    ]);
    const inlineAttachments = imageAssets.filter((asset) => Boolean(asset));
    const inlineSrc = (name, fallbackPath) => inlineAttachments.some(asset => asset.name === name)
        ? `cid:${name}`
        : assetUrl(fallbackPath);
    const brandLogoHtml = `<a href="${safe(site)}" style="display:block"><img src="${safe(inlineSrc('festronix-inline-logo.png', 'festronix_3d_logo_transparent.png'))}" alt="FESTRONIX 2026" width="190" style="display:block;width:190px;max-width:100%;height:auto;object-fit:contain;margin:auto"></a>`;
    const partnerLogosHtml = `<tr><td class="px" style="padding:30px 24px 0"><table role="presentation" width="100%" style="border-top:1px solid #263553"><tr><td align="center" style="padding-top:20px"><div style="font-size:10px;font-weight:800;letter-spacing:2px;color:#94A3B8;text-transform:uppercase">PROUDLY POWERED BY OUR PARTNERS</div><table role="presentation" width="100%" style="margin-top:16px"><tr><td align="center" width="33%" style="padding:0 6px"><div style="background:#fff;padding:9px 8px;border-radius:8px"><img src="${safe(inlineSrc('festronix-inline-sanvi.png', 'sanvi_homes_logo.png'))}" alt="Sanvi Homes" width="104" style="display:block;width:104px;height:34px;object-fit:contain"></div><div style="font-size:9px;letter-spacing:1.4px;color:#94A3B8;text-transform:uppercase;padding-top:7px">Sanvi Homes</div></td><td align="center" width="33%" style="padding:0 6px"><div style="background:#fff;padding:9px 8px;border-radius:8px"><img src="${safe(inlineSrc('festronix-inline-vencorpia.png', 'vencorpia_logo.png'))}" alt="Vencorpia" width="104" style="display:block;width:104px;height:34px;object-fit:contain"></div><div style="font-size:9px;letter-spacing:1.4px;color:#94A3B8;text-transform:uppercase;padding-top:7px">Vencorpia</div></td><td align="center" width="33%" style="padding:0 6px"><div style="background:#fff;padding:9px 8px;border-radius:8px"><img src="${safe(inlineSrc('festronix-inline-sac.jpeg', 'sac-vmeg logo.jpeg'))}" alt="SAC VMEG" width="104" style="display:block;width:104px;height:34px;object-fit:contain"></div><div style="font-size:9px;letter-spacing:1.4px;color:#94A3B8;text-transform:uppercase;padding-top:7px">SAC VMEG</div></td></tr></table></td></tr></table></td></tr>`;
    const textContent = [
        'FESTRONIX 2026 DIGITAL PASS', '', `YOU\'RE IN, ${firstName}.`,
        `Event: ${eventTitle}`, `Registration ID: ${displayId}`, `Participant: ${participant}`,
        `Roll number: ${clean(registration.leader_roll, 50) || 'Not provided'}`, teamLine,
        `Status: ${statusLabel}`, `Date: ${eventDate}`, `Time: ${eventTime}`, `Venue: ${venue}`,
        ...(whatsappGroupLink ? [`Event WhatsApp group: ${whatsappGroupLink}`] : []),
        `${isTeam ? 'Team payment' : 'Fee'}: ₹${fee}`, `Transaction ID: ${transactionId}`,
        ...(qrToken ? [`Entry QR token: ${qrToken}`, 'Your entry QR is attached as a PNG and included in this email.'] : []),
        `Open your live pass: ${passUrl}`,
    ].join('\n');
    const htmlContent = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>Your Festronix Pass</title><style>html,body{margin:0!important;padding:0!important;background:#080C16;color:#fff;font-family:Arial,Helvetica,sans-serif}table{border-collapse:collapse}a{text-decoration:none}.wrap{width:600px;max-width:600px}.ticket{width:360px;max-width:360px}.display{font-family:Impact,'Arial Narrow',Arial,sans-serif}@media screen and (max-width:620px){.wrap{width:100%!important;max-width:100%!important}.px{padding-left:18px!important;padding-right:18px!important}.ticket{width:100%!important;max-width:360px!important}.stack{display:block!important;width:100%!important;padding-left:0!important;padding-right:0!important;padding-bottom:12px!important}}</style></head><body><div style="display:none;max-height:0;overflow:hidden;font-size:1px;color:#080C16">You\'re in, ${safe(firstName)}. Your Festronix pass is confirmed.</div><table role="presentation" width="100%" bgcolor="#080C16"><tr><td align="center" style="padding:0 0 44px"><table role="presentation" class="wrap" width="600"><tr><td class="px" style="padding:30px 24px 10px"><table role="presentation" width="100%"><tr><td><span class="display" style="font-size:24px;letter-spacing:2px;color:#88B2AE">&#9889; FESTRONIX</span></td><td align="right"><span style="font-size:11px;font-weight:700;letter-spacing:1.5px;color:#94A3B8">ORDER #${safe(orderId)}</span></td></tr></table></td></tr><tr><td class="px" align="center" style="padding:22px 24px 20px"><div class="display" style="font-size:42px;line-height:1.04;text-transform:uppercase;letter-spacing:1px">YOU\'RE IN, <span style="color:#88B2AE">${safe(firstName)}</span>.</div><p style="margin:14px 0 0;font-size:15px;line-height:24px;color:#CBD5E1">Your official pass for <strong style="color:#fff">Festronix</strong> is confirmed.<br>Keep this email handy and present the QR code at the gate.</p><div style="display:inline-block;margin-top:14px;padding:7px 12px;border:1px solid ${safe(statusLabel === 'PAID · CONFIRMED' ? '#34D399' : '#38BDF8')};border-radius:20px;color:${safe(statusLabel === 'PAID · CONFIRMED' ? '#34D399' : '#38BDF8')};font-size:10px;font-weight:800;letter-spacing:1.5px">${passStatus}</div></td></tr><tr><td align="center" style="padding:10px 16px 20px"><table role="presentation" class="ticket" width="360"><tr><td bgcolor="#243C74" style="padding:28px 26px 24px"><div class="display" style="font-size:48px;line-height:.92;letter-spacing:1px">FESTRONIX</div><div class="display" style="font-size:15px;color:#BACEBB;letter-spacing:.8px;padding-top:5px">THE POWER OF THE MOMENT</div><div style="font-size:12px;font-weight:700;letter-spacing:1px;color:#BACEBB;text-transform:uppercase;padding-top:12px">${safe(eventTitle)}</div><div style="border-top:1px dashed rgba(220,227,232,.4);margin:18px 0 16px"></div><table role="presentation" width="100%"><tr><td width="55%" valign="top" style="padding-right:8px"><div style="font-size:10px;font-weight:700;letter-spacing:1.5px;color:#B7CFF0">VENUE</div><div style="font-size:13px;font-weight:700;color:#fff;line-height:18px;padding-top:3px">${safe(venue)}<br><span style="color:#DCE3E8">Vardhaman College of Engineering</span></div></td><td width="45%" valign="top"><div style="font-size:10px;font-weight:700;letter-spacing:1.5px;color:#B7CFF0">DATE &amp; DOORS</div><div style="font-size:13px;font-weight:700;color:#fff;line-height:18px;padding-top:3px">${safe(eventDate)}<br><span style="color:#DCE3E8">DOORS: ${safe(eventTime)}</span></div></td></tr></table><div style="border-top:1px dashed rgba(220,227,232,.4);margin-top:18px;padding-top:14px"><div style="font-size:10px;font-weight:800;letter-spacing:2px;color:#B7CFF0">PASS HOLDER</div><div style="font-size:25px;line-height:1.05;color:#fff;letter-spacing:1px;text-transform:uppercase;padding-top:3px">${safe(participant)}</div><div style="font-size:12px;color:#DCE3E8;padding-top:7px">Roll: ${safe(clean(registration.leader_roll, 50) || 'Not provided')}</div>${teamName ? `<div style="font-size:12px;color:#BACEBB;padding-top:5px">TEAM: ${safe(teamName)}${teamCode ? ` · ${safe(teamCode)}` : ''}</div>` : ''}</div></td></tr><tr><td bgcolor="#6F9693" style="height:0;border-top:3px dotted #080C16;padding:0">&nbsp;</td></tr><tr><td align="center" bgcolor="#2E4E8C" style="padding:22px 26px 26px"><div style="font-size:14px;letter-spacing:2px;color:#E2E8F0;margin-bottom:14px">GATE ENTRY &bull; SCAN AT TURNSTILE</div>${qrBlock}<div style="font-family:'Courier New',monospace;font-size:12px;font-weight:700;color:#fff;letter-spacing:2px;padding-top:4px">${safe(displayId)}</div><div style="font-size:10px;line-height:15px;color:#E2E8F0;letter-spacing:1px;padding-top:6px">SCAN AT THE GATE &bull; ONE ENTRY PER CODE &bull; VALID PHOTO ID REQUIRED</div></td></tr></table></td></tr><tr><td class="px" align="center" style="padding:22px 24px 10px"><table role="presentation" width="100%" style="max-width:440px"><tr><td class="stack" width="50%" style="padding-right:8px"><a href="${safe(passUrl)}" style="display:block;background:#2E4E8C;color:#fff;text-align:center;padding:15px 12px;border-radius:50px;font-size:12px;font-weight:800;letter-spacing:1px">&#128241; OPEN LIVE PASS</a></td><td class="stack" width="50%" style="padding-left:8px"><a href="${safe(calendarUrl)}" style="display:block;border:2px solid #88B2AE;color:#88B2AE;text-align:center;padding:13px 12px;border-radius:50px;font-size:12px;font-weight:800;letter-spacing:1px">&#128197; ADD TO CALENDAR</a></td></tr></table>${whatsappButton}</td></tr><tr><td class="px" style="padding:28px 24px 0"><table role="presentation" width="100%" style="border-top:1px solid #263553"><tr><td class="stack" width="33%" valign="top" style="padding:20px 10px 0 0"><div style="font-size:10px;letter-spacing:1.5px;color:#94A3B8">&#9200; DOORS OPEN</div><div style="font-size:20px;color:#fff;padding-top:4px">${safe(eventTime)}</div></td><td class="stack" width="33%" valign="top" style="padding:20px 10px 0 0"><div style="font-size:10px;letter-spacing:1.5px;color:#94A3B8">&#128197; DATE</div><div style="font-size:20px;color:#fff;padding-top:4px">${safe(eventDate)}</div></td><td class="stack" width="34%" valign="top" style="padding:20px 0 0"><div style="font-size:10px;letter-spacing:1.5px;color:#94A3B8">&#128205; VENUE</div><div style="font-size:20px;color:#fff;padding-top:4px">${safe(venue)}</div></td></tr></table></td></tr><tr><td class="px" style="padding:32px 24px 0"><div class="display" style="font-size:20px;letter-spacing:1.5px;color:#88B2AE;padding-bottom:14px">GOOD TO KNOW</div><table role="presentation" width="100%">${ruleRows}</table></td></tr><tr><td class="px" style="padding:32px 24px 0"><table role="presentation" width="100%" style="border:1px solid #263553;border-radius:14px"><tr><td style="padding:20px 24px"><table role="presentation" width="100%"><tr><td style="font-size:13px;color:#A8B3C2;padding-bottom:10px">${safe(ticketType)} &times; ${quantity}</td><td align="right" style="font-size:13px;font-weight:600;color:#fff;padding-bottom:10px">${formatAmount(fee)}</td></tr><tr><td style="font-size:13px;font-weight:700;color:#88B2AE;border-top:1px solid #263553;padding-top:14px;text-transform:uppercase;letter-spacing:1.5px">${isTeam ? 'Total team payment' : 'Total paid'}</td><td align="right" style="font-size:24px;color:#88B2AE;border-top:1px solid #263553;padding-top:12px">${formatAmount(fee)}</td></tr></table></td></tr></table></td></tr><tr><td class="px" align="center" style="padding:40px 24px 44px"><div class="display" style="font-size:25px;letter-spacing:2px;color:#DCE3E8">THE POWER OF THE MOMENT</div><p style="margin:16px 0 0;font-size:12px;line-height:22px;color:#7E8D9F">Need help? <a href="mailto:deansac@vardhaman.org" style="color:#88B2AE">deansac@vardhaman.org</a><br><a href="${safe(passUrl)}" style="color:#A8B3C2;text-decoration:underline">Open Live Pass</a> &nbsp;&bull;&nbsp; <a href="${safe(`${site}/terms`)}" style="color:#A8B3AE;text-decoration:underline">Terms</a></p><p style="margin:12px 0 0;font-size:11px;color:#64748B">&copy; 2026 Festronix. All rights reserved.</p></td></tr></table></td></tr></table></body></html>`;
    const htmlWithBranding = htmlContent.replace('<span class="display" style="font-size:24px;letter-spacing:2px;color:#88B2AE">&#9889; FESTRONIX</span>', brandLogoHtml);
    const htmlWithPartners = htmlWithBranding.replace('<tr><td class="px" align="center" style="padding:40px 24px 44px"', `${partnerLogosHtml}<tr><td class="px" align="center" style="padding:40px 24px 44px"`);
    try {
        const providerResponse = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: { accept: 'application/json', 'api-key': BREVO_API_KEY.value(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sender,
                to: [{ email: recipient, name: participant }],
                subject: `Your FESTRONIX pass — ${eventTitle} — ${displayId}`,
                textContent,
                htmlContent: htmlWithPartners,
                ...(qrAttachment || inlineAttachments.length ? { attachment: [...inlineAttachments, ...(qrAttachment ? [qrAttachment] : [])] } : {}),
            }),
            signal: AbortSignal.timeout(15_000),
        });
        if (!providerResponse.ok) {
            await deliveryRef.update({ status: 'failed', last_error: 'The email provider rejected the pass email.', updated_at: new Date().toISOString() });
            return false;
        }
        await deliveryRef.update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() });
        return true;
    }
    catch {
        await deliveryRef.update({ status: 'failed', last_error: 'The email provider could not be reached.', updated_at: new Date().toISOString() });
        return false;
    }
}
async function deliverPassEmailWithRetry(db, deliveryId) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        if (await sendPassEmail(db, deliveryId))
            return true;
        const latest = await db.collection('emailDeliveries').doc(deliveryId).get();
        if (latest.get('status') === 'sent')
            return true;
        if (attempt < 2)
            await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
    }
    return false;
}
async function dispatchRegistrationEmails(db, registrationIds) {
    try {
        const ids = [...new Set(registrationIds.map(id => clean(id, 80)).filter(Boolean))].slice(0, 30);
        if (!ids.length)
            return;
        const deliveries = await db.collection('emailDeliveries').where('registration_id', 'in', ids).limit(30).get();
        await Promise.all(deliveries.docs.map(delivery => deliverPassEmailWithRetry(db, delivery.id).catch(() => false)));
    }
    catch (error) {
        console.error('Pass email dispatch is queued for retry:', error instanceof Error ? error.message : 'unknown error');
    }
}
async function dispatchOrderEmails(db, razorpayOrderId) {
    try {
        const registrations = await db.collection('registrations').where('razorpay_order_id', '==', razorpayOrderId).limit(30).get();
        await dispatchRegistrationEmails(db, registrations.docs.map(document => document.id));
    }
    catch (error) {
        console.error('Pass email dispatch is queued for retry:', error instanceof Error ? error.message : 'unknown error');
    }
}
exports.sendRegistrationPassEmail = (0, https_1.onRequest)({
    region: 'asia-south1', timeoutSeconds: 45, memory: '256MiB', maxInstances: 10,
    secrets: [BREVO_API_KEY],
}, async (request, response) => {
    if (!configureCors(request, response))
        return;
    if (request.method === 'OPTIONS') {
        sendEmpty(response, 204);
        return;
    }
    if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }
    const token = clean(requestObject(request.body).deliveryToken, 80);
    if (!/^[a-f0-9]{64}$/i.test(token)) {
        sendJson(response, 400, { sent: false, error: 'Invalid email delivery token.' });
        return;
    }
    try {
        const sent = await sendPassEmail((0, firestore_1.getFirestore)(), token);
        sendJson(response, sent ? 200 : 503, { sent, message: sent ? 'The registration pass was emailed successfully.' : 'The pass email could not be sent yet. Please retry or contact the fest desk.' });
    }
    catch {
        sendJson(response, 500, { sent: false, error: 'Unable to deliver the registration pass email right now.' });
    }
});
/**
 * Resend a pass email without exposing the durable delivery token to the
 * browser. The attendee must provide the exact pass ID and the email stored
 * on that individual pass; only confirmed registrations are eligible.
 */
exports.resendRegistrationPassEmail = (0, https_1.onRequest)({
    region: 'asia-south1', timeoutSeconds: 45, memory: '256MiB', maxInstances: 10,
    secrets: [BREVO_API_KEY, REGISTRATION_ROLL_CLAIM_SECRET],
}, async (request, response) => {
    if (!configureCors(request, response))
        return;
    if (request.method === 'OPTIONS') {
        sendEmpty(response, 204);
        return;
    }
    if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }
    try {
        if (!await rateLimit(request, 'resend-pass-email')) {
            sendJson(response, 429, { success: false, sent: false, error: 'Too many email requests. Wait a minute and try again.' });
            return;
        }
        const body = requestObject(request.body);
        const displayId = clean(body.registrationId, 80).toUpperCase();
        const email = normalizeEmail(body.email);
        if (!displayId || !EMAIL_PATTERN.test(email)) {
            sendJson(response, 400, { success: false, sent: false, error: 'Enter the pass ID and attendee email used during registration.' });
            return;
        }
        if (isBlockedPassRecipient(email)) {
            sendJson(response, 400, { success: false, sent: false, error: 'Use the participant\'s own email address for pass delivery; this shared mailbox cannot receive FESTRONIX passes.' });
            return;
        }
        const db = (0, firestore_1.getFirestore)();
        const matches = await db.collection('registrations').where('display_id', '==', displayId).limit(1).get();
        const registration = matches.docs[0];
        if (!registration || normalizeEmail(registration.get('leader_email')) !== email ||
            !['verified', 'not_applicable'].includes(clean(registration.get('payment_status'), 40))) {
            sendJson(response, 404, { success: false, sent: false, error: 'No confirmed pass matched that ID and email.' });
            return;
        }
        if (!await rateLimit(request, 'resend-pass-email-recipient', `${displayId}\0${email}`)) {
            sendJson(response, 429, { success: false, sent: false, error: 'A pass email was requested recently. Wait a minute and try again.' });
            return;
        }
        const token = emailToken();
        const now = new Date().toISOString();
        await db.collection('emailDeliveries').doc(token).create({
            id: (0, node_crypto_1.randomUUID)(),
            registration_id: registration.id,
            recipient_email: email,
            delivery_token: token,
            status: 'queued',
            attempts: 0,
            trigger: 'participant_resend',
            last_error: null,
            sent_at: null,
            created_at: now,
            updated_at: now,
        });
        const sent = await sendPassEmail(db, token);
        sendJson(response, sent ? 200 : 503, {
            success: sent,
            sent,
            message: sent
                ? 'The pass email was sent successfully.'
                : 'The email could not be delivered right now. Please try again later.',
        });
    }
    catch {
        sendJson(response, 503, { success: false, sent: false, error: 'The pass email could not be delivered right now. Please try again later.' });
    }
});
/**
 * Guest-safe exact-match pass lookup. Private registration collections remain
 * closed to browser clients; this endpoint returns only records matching an
 * exact display ID, email, roll number, or team code and is rate limited.
 */
exports.lookupPublicPasses = (0, https_1.onRequest)({
    region: 'asia-south1', timeoutSeconds: 60, memory: '512MiB', maxInstances: 10,
    secrets: [REGISTRATION_ROLL_CLAIM_SECRET],
}, async (request, response) => {
    if (!configureCors(request, response))
        return;
    if (request.method === 'OPTIONS') {
        sendEmpty(response, 204);
        return;
    }
    if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }
    try {
        if (!await rateLimit(request, 'pass-lookup')) {
            sendJson(response, 429, { error: 'Too many pass lookups. Wait a minute and try again.' });
            return;
        }
        const rawQuery = clean(requestObject(request.body).query, 180);
        if (rawQuery.length < 3) {
            sendJson(response, 400, { error: 'Enter at least 3 characters from your registration ID, roll number, email, or team code.' });
            return;
        }
        const email = rawQuery.toLowerCase();
        const roll = rawQuery.toUpperCase();
        const teamCode = (0, registrationClaims_1.normalizeRegistrationTeamCode)(rawQuery);
        const db = (0, firestore_1.getFirestore)();
        const queries = await Promise.all([
            db.collection('registrations').where('display_id', '==', roll).limit(50).get(),
            db.collection('registrations').where('lookup_email', '==', email).limit(50).get(),
            db.collection('registrations').where('leader_email', '==', email).limit(50).get(),
            db.collection('registrations').where('lookup_roll', '==', roll).limit(50).get(),
            db.collection('registrations').where('leader_roll', '==', roll).limit(50).get(),
            db.collection('registrations').where('lookup_team_code', '==', teamCode).limit(50).get(),
            db.collection('registrations').where('team_code', '==', rawQuery.toUpperCase()).limit(50).get(),
            db.collection('registrationMembers').where('lookup_email', '==', email).limit(50).get(),
            db.collection('registrationMembers').where('email', '==', email).limit(50).get(),
            db.collection('registrationMembers').where('lookup_roll', '==', roll).limit(50).get(),
            db.collection('registrationMembers').where('roll_number', '==', roll).limit(50).get(),
        ]);
        const registrationDocs = new Map();
        for (const querySnapshot of queries.slice(0, 7)) {
            for (const document of querySnapshot.docs)
                registrationDocs.set(document.id, document);
        }
        const parentIds = new Set();
        for (const querySnapshot of queries.slice(7)) {
            for (const member of querySnapshot.docs) {
                const parentId = clean(member.get('registration_id'), 80);
                if (parentId)
                    parentIds.add(parentId);
            }
        }
        const parentRefs = [...parentIds].map(id => db.collection('registrations').doc(id));
        for (let index = 0; index < parentRefs.length; index += 100) {
            for (const document of await db.getAll(...parentRefs.slice(index, index + 100))) {
                if (document.exists)
                    registrationDocs.set(document.id, document);
            }
        }
        const ordered = [...registrationDocs.values()]
            .sort((left, right) => Date.parse(String(right.get('created_at') || '')) - Date.parse(String(left.get('created_at') || '')))
            .slice(0, 50);
        const result = await Promise.all(ordered.map(async (document) => {
            const row = document.data();
            const eventId = clean(row.event_id, 80);
            const [eventSnapshot, ticketSnapshot, memberSnapshot] = await Promise.all([
                db.collection('events').doc(eventId).get(),
                db.collection('tickets').doc(document.id).get(),
                db.collection('registrationMembers').where('registration_id', '==', document.id).limit(20).get(),
            ]);
            const event = eventSnapshot.data();
            const ticket = ticketSnapshot.data();
            const team = clean(row.team_code, 40);
            const teamMembers = memberSnapshot.docs.map(member => member.data());
            const teammatePasses = team && teamMembers.length
                ? await db.collection('registrations').where('event_id', '==', eventId)
                    .where('team_code', '==', team).limit(21).get()
                : null;
            const memberPassesByRoll = new Map((teammatePasses?.docs || []).map(memberPass => [
                (0, registrationClaims_1.normalizeRegistrationRoll)(memberPass.get('leader_roll')),
                memberPass.data(),
            ]));
            const teammates = teamMembers.map(member => {
                const memberPass = memberPassesByRoll.get((0, registrationClaims_1.normalizeRegistrationRoll)(member.roll_number));
                const memberStatus = clean(memberPass?.payment_status, 40) || 'membership_pending';
                return {
                    name: clean(member.name, 120), email: clean(member.email, 180), phone: clean(member.phone, 40),
                    college: clean(member.college, 180), rollNumber: clean(member.roll_number, 50),
                    registrationStatus: memberStatus,
                    qrGenerated: Boolean(memberPass && ['verified', 'not_applicable'].includes(memberStatus)),
                    registeredAt: memberPass?.created_at,
                };
            });
            const paymentStatus = clean(row.payment_status, 40) || 'payment_required';
            const unlocked = ['verified', 'not_applicable'].includes(paymentStatus);
            return {
                id: clean(row.display_id, 80),
                userId: clean(row.user_id, 80) || undefined,
                buyerRoll: clean(row.buyer_roll, 50) || undefined,
                eventId,
                eventTitle: clean(row.event_title, 140) || clean(event?.title, 140),
                departmentCode: clean(row.department_code, 30) || clean(event?.department_code, 30),
                teamName: clean(row.team_name, 120) || undefined,
                teamCode: team || undefined,
                leaderName: clean(row.leader_name, 120),
                leaderEmail: clean(row.leader_email, 180),
                leaderPhone: clean(row.leader_phone, 40),
                leaderCollege: clean(row.leader_college, 180),
                leaderRoll: clean(row.leader_roll, 50),
                teammates,
                format: clean(row.format, 30),
                fee: Number(row.fee) || 0,
                source: clean(row.source, 30) || 'online',
                registrationDate: firestoreTimestampText(row.created_at) || new Date().toISOString(),
                paymentStatus,
                paymentMethod: clean(row.payment_method, 40) || undefined,
                razorpayOrderId: clean(row.razorpay_order_id, 100) || undefined,
                razorpayPaymentId: clean(row.razorpay_payment_id, 100) || undefined,
                transactionId: clean(row.transaction_id, 100) || undefined,
                rejectionReason: clean(row.rejection_reason, 500) || undefined,
                verifiedBy: clean(row.verified_by, 120) || undefined,
                verifiedAt: firestoreTimestampText(row.verified_at),
                qrToken: unlocked ? await resolveQrToken(db, document.id, row, ticketSnapshot) : '',
                checkedIn: ticket?.checked_in === true,
                checkedInAt: firestoreTimestampText(ticket?.checked_in_at),
                checkedInBy: clean(ticket?.checked_in_by, 120) || undefined,
            };
        }));
        sendJson(response, 200, { success: true, registrations: result });
    }
    catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to look up passes right now.';
        sendJson(response, 503, { success: false, error: message });
    }
});
exports.razorpayWebhook = (0, https_1.onRequest)({
    region: 'asia-south1', timeoutSeconds: 120, memory: '512MiB', maxInstances: 20,
    secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, REGISTRATION_ROLL_CLAIM_SECRET, BREVO_API_KEY],
}, async (request, response) => {
    if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }
    const signature = clean(request.get('x-razorpay-signature'), 128).toLowerCase();
    const rawBody = request.rawBody;
    if (!signature || !Buffer.isBuffer(rawBody)) {
        sendJson(response, 400, { error: 'Webhook signature or body is missing.' });
        return;
    }
    const expected = (0, node_crypto_1.createHmac)('sha256', RAZORPAY_WEBHOOK_SECRET.value()).update(rawBody).digest('hex');
    if (!signaturesMatch(expected, signature)) {
        sendJson(response, 400, { error: 'Invalid Razorpay webhook signature.' });
        return;
    }
    let event;
    try {
        event = JSON.parse(rawBody.toString('utf8'));
    }
    catch {
        sendJson(response, 400, { error: 'Invalid webhook JSON.' });
        return;
    }
    if (event.event !== 'payment.captured') {
        sendJson(response, 200, { received: true, ignored: true });
        return;
    }
    const payment = requestObject(requestObject(requestObject(event.payload).payment).entity);
    const paymentId = clean(payment.id, 100);
    const orderId = clean(payment.order_id, 100);
    if (!paymentId || !orderId) {
        sendJson(response, 400, { error: 'Captured payment webhook is missing its payment or order ID.' });
        return;
    }
    try {
        const result = await processCapturedPayment(orderId, paymentId, (0, firestore_1.getFirestore)());
        sendJson(response, 200, { received: true, processed: !result.ignored, ignored: Boolean(result.ignored) });
    }
    catch (error) {
        // A non-2xx response asks Razorpay to retry. Finalization is idempotent.
        sendJson(response, 500, { error: error instanceof Error ? error.message : 'Webhook processing failed; retry is safe.' });
    }
});
