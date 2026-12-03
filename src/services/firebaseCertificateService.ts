import { callFirebaseCallable } from './firebaseFunctionClient';

export interface CertificateIssueResult {
  created: number;
  updated: number;
  duplicateRegistrations: number;
  skipped: number;
}

export const FirebaseCertificateService = {
  issueAll(): Promise<CertificateIssueResult> {
    return callFirebaseCallable('issueFestivalCertificates', { action: 'issue_all' });
  },

  async isAvailableForName(participantName: string): Promise<boolean> {
    const result = await callFirebaseCallable<{ available?: boolean }>('lookupCertificateByName', { participantName });
    return result.available === true;
  },
};
