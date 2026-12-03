import { createHash } from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const GLOBAL_ADMIN_ROLES = new Set(['super_admin', 'dean_sac', 'connect_club', 'vencorpia']);
const MAX_EVENT_REGISTRATIONS = 6000;
const MAX_PUBLIC_CERTIFICATES = 50;
const DEFAULT_LAYOUT = { accentColor: '#36C5F0', nameX: 50, nameY: 49, nameFontSize: 44 };
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(value: unknown, max = 180): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizedRoll(value: unknown): string {
  return clean(value, 80).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function safeLayout(value: unknown) {
  const input = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const accentColor = clean(input.accentColor, 7);
  if (!/^#[0-9A-Fa-f]{6}$/.test(accentColor)) throw new HttpsError('invalid-argument', 'Choose a valid certificate accent color.');
  const nameX = Number(input.nameX);
  const nameY = Number(input.nameY);
  const nameFontSize = Number(input.nameFontSize);
  if (!Number.isFinite(nameX) || nameX < 8 || nameX > 92 || !Number.isFinite(nameY) || nameY < 30 || nameY > 70) {
    throw new HttpsError('invalid-argument', 'The participant name position is outside the certificate area.');
  }
  if (!Number.isInteger(nameFontSize) || nameFontSize < 24 || nameFontSize > 60) {
    throw new HttpsError('invalid-argument', 'Participant name size must be between 24 and 60.');
  }
  return { accentColor, nameX, nameY, nameFontSize };
}

async function requireCentralAdmin(uid: string) {
  const db = getFirestore();
  const roles = await db.collection('adminRoles').where('user_id', '==', uid).get();
  const activeRoles = roles.docs.filter(document => document.get('active') === true);
  if (activeRoles.length !== 1 || !GLOBAL_ADMIN_ROLES.has(clean(activeRoles[0]?.get('role')).toLowerCase())) {
    throw new HttpsError('permission-denied', 'Only active central administrators can manage event certificates.');
  }
  return { db, role: clean(activeRoles[0].get('role')).toLowerCase() };
}

export const manageEventCertificates = onCall({
  enforceAppCheck: false,
  timeoutSeconds: 300,
  memory: '1GiB',
}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in with a central administrator account.');
  const { db, role } = await requireCentralAdmin(uid);
  const action = clean(request.data?.action, 30).toLowerCase();
  const eventId = clean(request.data?.eventId, 120);
  if (!eventId) throw new HttpsError('invalid-argument', 'Select an event first.');

  const eventRef = db.collection('events').doc(eventId);
  const eventSnapshot = await eventRef.get();
  if (!eventSnapshot.exists || eventSnapshot.get('is_deleted') === true || eventSnapshot.get('deleted_at')) {
    throw new HttpsError('not-found', 'This event is unavailable for certificate management.');
  }
  const eventTitle = clean(eventSnapshot.get('title'), 140) || 'FESTRONIX Event';
  const templateRef = db.collection('certificateTemplates').doc(eventId);

  if (action === 'get_layout') {
    const template = await templateRef.get();
    const rawLayout = template.get('layout');
    return { layout: safeLayout(rawLayout || DEFAULT_LAYOUT) };
  }

  if (action === 'save_layout') {
    const layout = safeLayout(request.data?.layout);
    const now = new Date().toISOString();
    await templateRef.set({ event_id: eventId, event_title: eventTitle, layout, updated_at: now, updated_by: uid }, { merge: true });
    await db.collection('auditLogs').add({ action: 'certificate_template_saved', actor_user_id: uid, actor_role: role, event_id: eventId, created_at: now });
    return { saved: true, layout };
  }

  if (action !== 'issue') throw new HttpsError('invalid-argument', 'Choose a supported certificate operation.');

  const templateSnapshot = await templateRef.get();
  const templateLayout = safeLayout(templateSnapshot.get('layout') || DEFAULT_LAYOUT);
  const registrationsSnapshot = await db.collection('registrations')
    .where('event_id', '==', eventId)
    .limit(MAX_EVENT_REGISTRATIONS + 1)
    .get();
  if (registrationsSnapshot.size > MAX_EVENT_REGISTRATIONS) {
    throw new HttpsError('resource-exhausted', 'This event has too many participant records for one issue operation. Contact support to issue certificates in batches.');
  }

  const records = registrationsSnapshot.docs.map(document => ({
    document,
    row: document.data(),
  }));
  const confirmed = records.filter(({ row }) =>
    ['verified', 'not_applicable'].includes(clean(row.payment_status).toLowerCase()) &&
    clean(row.refund_status).toLowerCase() !== 'succeeded' &&
    row.refunded !== true,
  );
  const ticketSnapshots: FirebaseFirestore.DocumentSnapshot[] = [];
  for (let index = 0; index < confirmed.length; index += 300) {
    const refs = confirmed.slice(index, index + 300).map(({ document }) => db.collection('tickets').doc(document.id));
    if (refs.length) ticketSnapshots.push(...await db.getAll(...refs));
  }
  const validTickets = new Set(ticketSnapshots.filter(ticket => ticket.exists).map(ticket => ticket.id));
  const eligible = confirmed.filter(({ document, row }) =>
    validTickets.has(document.id) &&
    Boolean(clean(row.leader_name, 120)) &&
    EMAIL_PATTERN.test(clean(row.leader_email, 180).toLowerCase()) &&
    Boolean(normalizedRoll(row.leader_roll)),
  );
  const skipped = records.length - eligible.length;
  const now = new Date().toISOString();
  const certificateRefs = eligible.map(({ document }) => db.collection('certificates').doc(hash(`${eventId}:${document.id}`)));
  const existing = new Set<string>();
  for (let index = 0; index < certificateRefs.length; index += 300) {
    const snapshots = await db.getAll(...certificateRefs.slice(index, index + 300));
    snapshots.forEach((snapshot, offset) => {
      if (snapshot.exists) existing.add(certificateRefs[index + offset].id);
    });
  }

  for (let index = 0; index < eligible.length; index += 400) {
    const batch = db.batch();
    eligible.slice(index, index + 400).forEach(({ document, row }, offset) => {
      const certificateRef = certificateRefs[index + offset];
      const serialNumber = `FEST-CERT-${hash(`${eventId}:${document.id}`).slice(0, 12).toUpperCase()}`;
      batch.set(certificateRef, {
        event_id: eventId,
        event_title: eventTitle,
        registration_id: document.id,
        participant_name: clean(row.leader_name, 120),
        participant_email_lookup: clean(row.leader_email, 180).toLowerCase(),
        participant_roll: clean(row.leader_roll, 80),
        participant_roll_lookup: normalizedRoll(row.leader_roll),
        issued_at: now,
        serial_number: serialNumber,
        layout: templateLayout,
        status: 'issued',
      }, { merge: true });
    });
    await batch.commit();
  }

  await db.collection('auditLogs').add({
    action: 'event_certificates_issued', actor_user_id: uid, actor_role: role,
    event_id: eventId, issued_count: eligible.length, skipped_count: skipped, created_at: now,
  });
  return { created: eligible.length - existing.size, updated: existing.size, skipped };
});

export const lookupPublicCertificates = onCall({ enforceAppCheck: false }, async request => {
  const email = clean(request.data?.email, 180).toLowerCase();
  const roll = normalizedRoll(request.data?.rollNumber);
  if (!EMAIL_PATTERN.test(email) || roll.length < 4) {
    throw new HttpsError('invalid-argument', 'Enter the participant email and at least four characters of their roll number.');
  }
  const ipHeader = request.rawRequest.headers['x-forwarded-for'];
  const ip = clean(request.rawRequest.ip || (Array.isArray(ipHeader) ? ipHeader[0] : ipHeader)?.split(',')[0], 80) || 'unknown';
  const db = getFirestore();
  const limitRef = db.collection('certificateLookupRateLimits').doc(hash(`${ip}:${email}`));
  const now = Date.now();
  const allowed = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(limitRef);
    const windowStart = Number(snapshot.get('window_start_ms')) || 0;
    const count = now - windowStart < 60_000 ? Number(snapshot.get('count')) || 0 : 0;
    if (count >= 15) return false;
    transaction.set(limitRef, { window_start_ms: count === 0 ? now : windowStart, count: count + 1, updated_at: new Date(now).toISOString() }, { merge: true });
    return true;
  });
  if (!allowed) throw new HttpsError('resource-exhausted', 'Too many certificate searches. Wait a minute and try again.');

  const snapshot = await db.collection('certificates')
    .where('participant_email_lookup', '==', email)
    .limit(MAX_PUBLIC_CERTIFICATES)
    .get();
  const certificates = snapshot.docs
    .filter(document => document.get('status') === 'issued' && normalizedRoll(document.get('participant_roll_lookup')) === roll)
    .map(document => {
      const row = document.data();
      return {
        id: document.id,
        eventId: clean(row.event_id, 120),
        eventTitle: clean(row.event_title, 140),
        participantName: clean(row.participant_name, 120),
        participantRoll: clean(row.participant_roll, 80),
        issuedAt: clean(row.issued_at, 40),
        serialNumber: clean(row.serial_number, 40),
        layout: safeLayout(row.layout || DEFAULT_LAYOUT),
      };
    });
  return { certificates };
});
