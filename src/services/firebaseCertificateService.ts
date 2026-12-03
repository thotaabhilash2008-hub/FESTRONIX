import { callFirebaseCallable } from './firebaseFunctionClient';

export interface CertificateIssueResult {
  created: number;
  updated: number;
  duplicateRegistrations: number;
  skipped: number;
  unconfirmedPaymentCount: number;
  invalidParticipantDetailsCount: number;
}

export interface CertificateLookupResult {
  available: boolean;
  participantName?: string;
}

export interface CertificateArchiveRoster {
  issuedCount: number;
  matchedCount: number;
  unmatchedCount: number;
  unmatchedParticipants: string[];
  certificates: Array<{ roll: string; participantName: string }>;
}

export const FirebaseCertificateService = {
  issueAll(): Promise<CertificateIssueResult> {
    return callFirebaseCallable('issueFestivalCertificates', { action: 'issue_all' });
  },

  sendTestEmail(): Promise<{ sent: boolean; recipient: string }> {
    return callFirebaseCallable('sendTestCertificateEmail', {});
  },

  getArchiveRoster(): Promise<CertificateArchiveRoster> {
    return callFirebaseCallable<CertificateArchiveRoster>('getFestivalCertificateArchiveRoster', {});
  },

  findCertificate(lookupValue: string): Promise<CertificateLookupResult> {
    return callFirebaseCallable<CertificateLookupResult>('lookupFestivalCertificate', { lookupValue });
  },
};
