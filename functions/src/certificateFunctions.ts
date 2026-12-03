import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { renderCertificateEmailHtml } from './certificateEmailTemplate';

const GLOBAL_ADMIN_ROLES = new Set(['super_admin', 'dean_sac', 'connect_club', 'vencorpia']);
const MAX_FEST_REGISTRATIONS = 20_000;
const MAX_BATCH_WRITES = 400;
const FESTIVAL_ISSUE_SCOPE = 'festival_unique_roll';
const CERTIFICATE_TEST_RECIPIENT = 'dhanushmathe@gmail.com';
const BREVO_API_KEY = defineSecret('BREVO_API_KEY');
const REGISTRATION_MAIL_FROM = defineString('REGISTRATION_MAIL_FROM', { default: '' });
const PUBLIC_SITE_URL = defineString('PUBLIC_SITE_URL', { default: 'https://festronix.com' });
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

function hasUsableRoll(value: unknown): boolean {
  const roll = normalizeRoll(value);
  return roll.length >= 8 && /^\d/.test(roll);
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

export const sendTestCertificateEmail = onCall({
  enforceAppCheck: false,
  region: 'asia-south1',
  timeoutSeconds: 60,
  memory: '512MiB',
  secrets: [BREVO_API_KEY],
}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in with a central administrator account.');
  await requireCentralAdmin(uid);

  // This preview is fixed to the administrator's explicitly requested address.
  const recipient = CERTIFICATE_TEST_RECIPIENT;
  if (recipient.toLowerCase() === 'info@vardhaman.org') {
    throw new HttpsError('failed-precondition', 'This mailbox is blocked from all FESTRONIX certificate email.');
  }
  const senderValue = clean(REGISTRATION_MAIL_FROM.value(), 240);
  const senderMatch = senderValue.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/);
  const senderEmail = senderMatch?.[2] || senderValue;
  const sender = { name: senderMatch?.[1]?.trim() || 'FESTRONIX 2026', email: senderEmail };
  if (!BREVO_API_KEY.value() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
    throw new HttpsError('failed-precondition', 'The FESTRONIX email provider or verified sender is not configured.');
  }

  const participantName = 'Dhanush Mathe';
  const site = PUBLIC_SITE_URL.value().replace(/\/$/, '');
  const downloadUrl = `${site}/certificate`;
  const templateResponse = await fetch(`${site}/certificates/Participation.pdf`, { signal: AbortSignal.timeout(15_000) });
  if (!templateResponse.ok) throw new HttpsError('unavailable', 'The official participation certificate template is not available.');
  const template = await PDFDocument.load(await templateResponse.arrayBuffer());
  const page = template.getPage(0);
  const font = await template.embedFont(StandardFonts.HelveticaBold);
  const nameWidth = 416.1;
  const fontSize = Math.min(25, nameWidth / font.widthOfTextAtSize(participantName, 1));
  if (fontSize < 11) throw new HttpsError('failed-precondition', 'The preview name cannot fit on the certificate.');
  const textWidth = font.widthOfTextAtSize(participantName, fontSize);
  page.drawText(participantName, {
    x: (page.getWidth() - textWidth) / 2,
    y: page.getHeight() - 283.9 + 9,
    size: fontSize,
    font,
    color: rgb(0.08, 0.08, 0.08),
    maxWidth: nameWidth,
  });
  const certificateBytes = await template.save({ useObjectStreams: false });
  const htmlContent = renderCertificateEmailHtml({ participantName, downloadUrl });
  const textContent = [
    `Hello ${participantName},`, '',
    'Your FESTRONIX 2026 participation certificate is ready.',
    `View and download your certificate: ${downloadUrl}`,
    '', 'Thank you for being part of FESTRONIX 2026.',
  ].join('\n');

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { accept: 'application/json', 'api-key': BREVO_API_KEY.value(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender,
      to: [{ email: recipient, name: participantName }],
      subject: 'Your FESTRONIX 2026 participation certificate',
      textContent,
      htmlContent,
      attachment: [{ name: 'FESTRONIX-Participation-Certificate-Preview.pdf', content: Buffer.from(certificateBytes).toString('base64') }],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new HttpsError('unavailable', 'The certificate preview email was rejected by the email provider.');
  return { sent: true, recipient };
});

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

  const invalidParticipantDetailsCount = confirmed.filter(({ row }) =>
    !NAME_PATTERN.test(normalizeName(row.leader_name)) || !hasUsableRoll(row.leader_roll),
  ).length;
  const unconfirmedPaymentCount = registrations.length - confirmed.length;
  const eligible = confirmed.filter(({ row }) =>
    NAME_PATTERN.test(normalizeName(row.leader_name)) &&
    hasUsableRoll(row.leader_roll),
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
        participant_roll: person.roll,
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
    invalidParticipantDetailsCount,
  };
});

export const getFestivalCertificateArchiveRoster = onCall({
  enforceAppCheck: false,
  timeoutSeconds: 120,
  memory: '512MiB',
}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in with a central administrator account.');
  const { db } = await requireCentralAdmin(uid);
  const [registrationSnapshot, certificateSnapshot] = await Promise.all([
    db.collection('registrations').limit(MAX_FEST_REGISTRATIONS + 1).get(),
    db.collection('certificates').where('issue_scope', '==', FESTIVAL_ISSUE_SCOPE).where('status', '==', 'issued').get(),
  ]);
  if (registrationSnapshot.size > MAX_FEST_REGISTRATIONS) {
    throw new HttpsError('resource-exhausted', 'The registration count is above the archive limit.');
  }

  // Historical certificate documents did not store their roll. Rebuild the
  // mapping from all registrations (including past statuses) using the same
  // hashed roll document ID, then fall back to an exact unique participant
  // name match among confirmed registrations. Use persisted rolls in future.
  const rollByCertificateId = new Map<string, string>();
  const rollsByParticipantName = new Map<string, Set<string>>();
  for (const registration of registrationSnapshot.docs) {
    const roll = normalizeRoll(registration.get('leader_roll'));
    if (hasUsableRoll(roll)) {
      rollByCertificateId.set(hash(`participant:${roll}`), roll);
      const name = normalizeName(registration.get('leader_name'));
      const rolls = rollsByParticipantName.get(name) || new Set<string>();
      rolls.add(roll);
      rollsByParticipantName.set(name, rolls);
    }
  }

  const certificates: Array<{ roll: string; participantName: string }> = [];
  const unresolved: Array<{ certificateId: string; roll: string; participantName: string }> = [];
  for (const certificate of certificateSnapshot.docs) {
    const participantName = clean(certificate.get('participant_name'), 120);
    const roll = normalizeRoll(certificate.get('participant_roll')) ||
      rollByCertificateId.get(certificate.id) ||
      (() => {
        const matches = rollsByParticipantName.get(normalizeName(participantName));
        return matches?.size === 1 ? Array.from(matches)[0] : '';
      })();
    if (!participantName || !NAME_PATTERN.test(normalizeName(participantName))) {
      unresolved.push({ certificateId: certificate.id, roll: '', participantName: participantName || 'Unnamed participant' });
      continue;
    }
    if (!hasUsableRoll(roll)) {
      unresolved.push({ certificateId: certificate.id, roll, participantName });
      continue;
    }
    certificates.push({ roll, participantName });
  }

  // Some older team registrations kept a member's roll only in the roster
  // collection. Use that exact stored value only for a unique exact-name match.
  // This also preserves malformed historical values as entered, without
  // guessing missing characters or borrowing the team leader's roll.
  const resolvedCertificateIds = new Set<string>();
  if (unresolved.length) {
    const memberSnapshot = await db.collection('registrationMembers').get();
    const memberRollsByName = new Map<string, Set<string>>();
    memberSnapshot.docs.forEach(member => {
      const name = normalizeName(member.get('name'));
      const roll = clean(member.get('roll_number'), 80).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
      if (!name || !roll || !/^[\p{L}\p{N}]+$/u.test(roll)) return;
      const rolls = memberRollsByName.get(name) || new Set<string>();
      rolls.add(roll);
      memberRollsByName.set(name, rolls);
    });
    unresolved.forEach(certificate => {
      const memberRolls = memberRollsByName.get(normalizeName(certificate.participantName));
      const roll = certificate.roll || (memberRolls?.size === 1 ? Array.from(memberRolls)[0] : '');
      if (roll) {
        certificates.push({ roll, participantName: certificate.participantName });
        resolvedCertificateIds.add(certificate.certificateId);
      }
    });
  }

  const unmatchedParticipants = unresolved
    .filter(certificate => !resolvedCertificateIds.has(certificate.certificateId))
    .map(certificate => certificate.participantName);
  certificates.sort((left, right) => left.roll.localeCompare(right.roll));
  return {
    issuedCount: certificateSnapshot.size,
    matchedCount: certificates.length,
    unmatchedCount: unmatchedParticipants.length,
    unmatchedParticipants,
    certificates,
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
  if (hasUsableRoll(value) && /^\d{5,}[A-Z0-9]*$/.test(roll)) {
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
