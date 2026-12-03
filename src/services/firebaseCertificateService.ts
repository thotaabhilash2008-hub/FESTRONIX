import { callFirebaseCallable } from './firebaseFunctionClient';

export interface CertificateIssueResult {
  created: number;
  updated: number;
  duplicateRegistrations: number;
  skipped: number;
  unconfirmedPaymentCount: number;
  missingTicketCount: number;
  invalidParticipantDetailsCount: number;
}

export interface CertificateLookupResult {
  available: boolean;
  participantName?: string;
}

export const FirebaseCertificateService = {
  issueAll(): Promise<CertificateIssueResult> {
    return callFirebaseCallable('issueFestivalCertificates', { action: 'issue_all' });
  },

  findCertificate(lookupValue: string): Promise<CertificateLookupResult> {
    return callFirebaseCallable<CertificateLookupResult>('lookupFestivalCertificate', { lookupValue });
  },
};
