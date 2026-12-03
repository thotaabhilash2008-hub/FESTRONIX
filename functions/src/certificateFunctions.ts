import { createHash } from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const GLOBAL_ADMIN_ROLES = new Set(['super_admin', 'dean_sac', 'connect_club', 'vencorpia']);
const MAX_FEST_REGISTRATIONS = 20_000;
const MAX_BATCH_WRITES = 400;
const FESTIVAL_ISSUE_SCOPE = 'festival_unique_roll';
const NAME_PATTERN = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,'’&()-]*$/u;

function clean(value: unknown, max = 180): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

function normalizeName(value: unknown): string {
  return clean(value, 120).normalize('NFKC').toLocaleLowerCase('en-IN');
}

function normalizeRoll(value: unknown): string {
  return clean(value, 80).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function timestampMillis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

async function requireCentralAdmin(uid: string) {
  const db = getFirestore();
  const roles = await db.collection('adminRoles').where('user_id', '==', uid).get();
  const activeRoles = roles.docs.filter(document => document.get('active') === true);
  const centralRole = activeRoles.find(document => GLOBAL_ADMIN_ROLES.has(clean(document.get('role')).toLowerCase()));
  if (!centralRole) throw new HttpsError('permission-denied', 'Only active central administrators can issue participation certificates.');
  return { db, role: clean(centralRole.get('role')).toLowerCase() };
}

export const issueFestivalCertificates = onCall({
  enforceAppCheck: false,
  timeoutSeconds: 300,
  memory: '1GiB',
}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in with a central administrator account.');
  if (clean(request.data?.action, 30) !== 'issue_all') throw new HttpsError('invalid-argument', 'Choose the all-events certificate issuance action.');

  const { db, role } = await requireCentralAdmin(uid);
  const registrationsSnapshot = await db.collection('registrations').limit(MAX_FEST_REGISTRATIONS + 1).get();
  if (registrationsSnapshot.size > MAX_FEST_REGISTRATIONS) {
    throw new HttpsError('resource-exhausted', 'The registration count is above the single-pass limit. Ask the system administrator to run the issuance in batches.');
  }

  const registrations = registrationsSnapshot.docs
    .map(document => ({ document, row: document.data() }))
    .sort((left, right) => {
      const delta = timestampMillis(left.row.created_at) - timestampMillis(right.row.created_at);
      return delta || left.document.id.localeCompare(right.document.id);
    });
  const confirmed = registrations.filter(({ row }) =>
    ['verified', 'not_applicable'].includes(clean(row.payment_status).toLowerCase()) &&
    clean(row.refund_status).toLowerCase() !== 'succeeded' && row.refunded !== true,
  );

  const ticketSnapshots: FirebaseFirestore.DocumentSnapshot[] = [];
  for (let index = 0; index < confirmed.length; index += 300) {
    const refs = confirmed.slice(index, index + 300).map(({ document }) => db.collection('tickets').doc(document.id));
    if (refs.length) ticketSnapshots.push(...await db.getAll(...refs));
  }
  const ticketIds = new Set(ticketSnapshots.filter(ticket => ticket.exists).map(ticket => ticket.id));
  const missingTicketCount = confirmed.filter(({ document }) => !ticketIds.has(document.id)).length;
  const invalidParticipantDetailsCount = confirmed.filter(({ document, row }) =>
    ticketIds.has(document.id) &&
    (!NAME_PATTERN.test(normalizeName(row.leader_name)) || !normalizeRoll(row.leader_roll)),
  ).length;
  const unconfirmedPaymentCount = registrations.length - confirmed.length;
  const eligible = confirmed.filter(({ document, row }) =>
    ticketIds.has(document.id) &&
    NAME_PATTERN.test(normalizeName(row.leader_name)) &&
    Boolean(normalizeRoll(row.leader_roll)),
  );

  // One persistent certificate per normalized roll number, regardless of how
  // many events or team registrations contain that participant.
  const participantByRoll = new Map<string, { names: Map<string, { name: string; count: number }> }>();
  for (const { row } of eligible) {
    const roll = normalizeRoll(row.leader_roll);
    const name = clean(row.leader_name, 120);
    const nameKey = normalizeName(name);
    if (!NAME_PATTERN.test(nameKey)) continue;
    let participant = participantByRoll.get(roll);
    if (!participant) {
      participant = { names: new Map() };
      participantByRoll.set(roll, participant);
    }
    const variant = participant.names.get(nameKey);
    participant.names.set(nameKey, { name: variant?.name || name, count: (variant?.count || 0) + 1 });
  }

  const participants = Array.from(participantByRoll.entries()).map(([roll, participant]) => {
    const canonicalName = Array.from(participant.names.values()).sort((left, right) => right.count - left.count)[0].name;
    return { roll, name: canonicalName, nameLookup: normalizeName(canonicalName) };
  });
  const now = new Date().toISOString();
  const certificateRefs = participants.map(person => db.collection('certificates').doc(hash(`participant:${person.roll}`)));
  const existingIds = new Set<string>();
  for (let index = 0; index < certificateRefs.length; index += 300) {
    const snapshots = await db.getAll(...certificateRefs.slice(index, index + 300));
    snapshots.forEach((snapshot, offset) => {
      if (snapshot.exists && snapshot.get('issue_scope') === FESTIVAL_ISSUE_SCOPE) {
        existingIds.add(certificateRefs[index + offset].id);
      }
    });
  }

  for (let index = 0; index < participants.length; index += MAX_BATCH_WRITES) {
    const batch = db.batch();
    participants.slice(index, index + MAX_BATCH_WRITES).forEach((person, offset) => {
      batch.set(certificateRefs[index + offset], {
        participant_name: person.name,
        participant_name_lookup: person.nameLookup,
        issue_scope: FESTIVAL_ISSUE_SCOPE,
        status: 'issued',
        issued_at: now,
      }, { merge: true });
    });
    await batch.commit();
  }

  // Retire records from the previous event-by-event feature so they cannot
  // create additional downloadable certificates.
  const allCertificates = await db.collection('certificates').get();
  for (let index = 0; index < allCertificates.docs.length; index += MAX_BATCH_WRITES) {
    const legacy = allCertificates.docs.slice(index, index + MAX_BATCH_WRITES).filter(document =>
      document.get('status') === 'issued' && document.get('issue_scope') !== FESTIVAL_ISSUE_SCOPE,
    );
    if (!legacy.length) continue;
    const batch = db.batch();
    legacy.forEach(document => batch.update(document.ref, { status: 'superseded', superseded_at: now }));
    await batch.commit();
  }

  const issuedSnapshots = await db.collection('certificates')
    .where('issue_scope', '==', FESTIVAL_ISSUE_SCOPE)
    .get();
  const activeNames = new Map<string, number>();
  issuedSnapshots.docs.filter(document => document.get('status') === 'issued').forEach(document => {
    const nameLookup = clean(document.get('participant_name_lookup'), 120);
    if (nameLookup) activeNames.set(nameLookup, (activeNames.get(nameLookup) || 0) + 1);
  });

  const nameLookups = db.collection('certificateNameLookups');
  const previousLookups = await nameLookups.get();
  for (let index = 0; index < previousLookups.docs.length; index += MAX_BATCH_WRITES) {
    const batch = db.batch();
    previousLookups.docs.slice(index, index + MAX_BATCH_WRITES).forEach(document => {
      const isStillAvailable = activeNames.has(clean(document.get('name_lookup'), 120));
      batch.set(document.ref, {
        status: isStillAvailable ? 'available' : 'unavailable',
        matching_certificates: activeNames.get(clean(document.get('name_lookup'), 120)) || 0,
        updated_at: now,
      }, { merge: true });
    });
    await batch.commit();
  }
  const activeNameEntries = Array.from(activeNames.entries());
  for (let index = 0; index < activeNameEntries.length; index += MAX_BATCH_WRITES) {
    const batch = db.batch();
    activeNameEntries.slice(index, index + MAX_BATCH_WRITES).forEach(([nameLookup, count]) => batch.set(nameLookups.doc(hash(`name:${nameLookup}`)), {
      name_lookup: nameLookup, status: 'available', matching_certificates: count, updated_at: now,
    }, { merge: true }));
    await batch.commit();
  }

  await db.collection('auditLogs').add({
    action: 'festival_certificates_issued', actor_user_id: uid, actor_role: role,
    unique_participant_count: participants.length,
    duplicate_registration_count: Math.max(0, eligible.length - participants.length),
    skipped_registration_count: registrations.length - eligible.length,
    created_at: now,
  });

  return {
    created: participants.length - existingIds.size,
    updated: existingIds.size,
    duplicateRegistrations: Math.max(0, eligible.length - participants.length),
    skipped: registrations.length - eligible.length,
    unconfirmedPaymentCount,
    missingTicketCount,
    invalidParticipantDetailsCount,
  };
});

export const lookupFestivalCertificate = onCall({ enforceAppCheck: false }, async request => {
  const value = clean(request.data?.lookupValue, 120);
  if (!value) throw new HttpsError('invalid-argument', 'Enter a participant name or roll number.');
  const forwarded = request.rawRequest.headers['x-forwarded-for'];
  const ip = clean(request.rawRequest.ip || (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0], 80) || 'unknown';
  const db = getFirestore();
  const rateRef = db.collection('certificateLookupRateLimits').doc(hash(`ip:${ip}`));
  const now = Date.now();
  const allowed = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(rateRef);
    const previousStart = Number(snapshot.get('window_start_ms')) || 0;
    const inWindow = now - previousStart < 60_000;
    const count = inWindow ? Number(snapshot.get('count')) || 0 : 0;
    if (count >= 30) return false;
    transaction.set(rateRef, {
      window_start_ms: inWindow ? previousStart : now,
      count: count + 1,
      updated_at: new Date(now).toISOString(),
    }, { merge: true });
    return true;
  });
  if (!allowed) throw new HttpsError('resource-exhausted', 'Too many searches. Wait a minute and try again.');

  const roll = normalizeRoll(value);
  if (/^\d{5,}[A-Z0-9]*$/.test(roll)) {
    const certificate = await db.collection('certificates').doc(hash(`participant:${roll}`)).get();
    const participantName = clean(certificate.get('participant_name'), 120);
    const available = certificate.exists && certificate.get('status') === 'issued' &&
      certificate.get('issue_scope') === FESTIVAL_ISSUE_SCOPE && Boolean(participantName);
    return { available, ...(available ? { participantName } : {}) };
  }

  const nameLookup = normalizeName(value);
  if (!NAME_PATTERN.test(nameLookup)) throw new HttpsError('invalid-argument', 'Enter a valid participant name or roll number.');
  const lookup = await db.collection('certificateNameLookups').doc(hash(`name:${nameLookup}`)).get();
  if (!lookup.exists || lookup.get('status') !== 'available') return { available: false };

  const matches = await db.collection('certificates')
    .where('participant_name_lookup', '==', nameLookup)
    .limit(5)
    .get();
  const certificate = matches.docs.find(document =>
    document.get('status') === 'issued' && document.get('issue_scope') === FESTIVAL_ISSUE_SCOPE,
  );
  const participantName = clean(certificate?.get('participant_name'), 120);
  return { available: Boolean(participantName), ...(participantName ? { participantName } : {}) };
});
