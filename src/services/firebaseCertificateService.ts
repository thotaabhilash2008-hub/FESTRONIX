import { callFirebaseCallable } from './firebaseFunctionClient';

export interface CertificateLayout {
  accentColor: string;
  nameX: number;
  nameY: number;
  nameFontSize: number;
}

export interface IssuedCertificate {
  id: string;
  eventId: string;
  eventTitle: string;
  participantName: string;
  participantRoll: string;
  issuedAt: string;
  serialNumber: string;
  layout: CertificateLayout;
}

export const DEFAULT_CERTIFICATE_LAYOUT: CertificateLayout = {
  accentColor: '#36C5F0',
  nameX: 50,
  nameY: 49,
  nameFontSize: 44,
};

export const FirebaseCertificateService = {
  async getLayout(eventId: string): Promise<CertificateLayout> {
    const result = await callFirebaseCallable<{ layout?: CertificateLayout }>('manageEventCertificates', {
      action: 'get_layout', eventId,
    });
    return { ...DEFAULT_CERTIFICATE_LAYOUT, ...(result.layout || {}) };
  },

  async saveLayout(eventId: string, layout: CertificateLayout): Promise<void> {
    await callFirebaseCallable('manageEventCertificates', { action: 'save_layout', eventId, layout });
  },

  async issueEvent(eventId: string): Promise<{ created: number; updated: number; skipped: number }> {
    return callFirebaseCallable('manageEventCertificates', { action: 'issue', eventId });
  },

  async lookup(email: string, rollNumber: string): Promise<IssuedCertificate[]> {
    const result = await callFirebaseCallable<{ certificates?: IssuedCertificate[] }>('lookupPublicCertificates', {
      email, rollNumber,
    });
    return Array.isArray(result.certificates) ? result.certificates : [];
  },
};
