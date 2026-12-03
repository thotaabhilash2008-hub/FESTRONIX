import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, LoaderCircle, Send } from 'lucide-react';
import { createCertificatePdfBlob, createParticipationCertificate } from '../../lib/createParticipationCertificate';
import { CertificateIssueResult, FirebaseCertificateService } from '../../services/firebaseCertificateService';

export const CertificateManager: React.FC = () => {
  const [previewUrl, setPreviewUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    createParticipationCertificate('Sample Participant')
      .then(bytes => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(createCertificatePdfBlob(bytes));
        setPreviewUrl(objectUrl);
      })
      .catch(error => {
        if (!cancelled) setMessage({ type: 'error', text: error instanceof Error ? error.message : 'The official certificate preview could not be loaded.' });
      })
      .finally(() => { if (!cancelled) setLoadingPreview(false); });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, []);

  const issueAll = async () => {
    if (!window.confirm('Issue certificates for all confirmed participants across every event? Participants with the same normalized roll number will receive only one certificate.')) return;
    setBusy(true);
    setMessage(null);
    try {
      const result: CertificateIssueResult = await FirebaseCertificateService.issueAll();
      setMessage({
        type: 'success',
        text: `${result.created} new certificate${result.created === 1 ? '' : 's'} issued${result.updated ? ` · ${result.updated} existing certificates refreshed` : ''}. ${result.duplicateRegistrations} repeat event registration${result.duplicateRegistrations === 1 ? '' : 's'} deduplicated by roll number${result.skipped ? ` · ${result.skipped} records skipped (${result.unconfirmedPaymentCount} payment not confirmed, ${result.missingTicketCount} ticket missing, ${result.invalidParticipantDetailsCount} invalid participant details)` : ''}. Participants can download with their name or roll number at festronix.com/certificate.`,
      });
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Certificate issuance failed. No success response was received.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ display: 'grid', gap: 18 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div style={{ color: '#38BDF8', fontSize: '.7rem', fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase' }}>Participant Recognition</div>
          <h2 style={{ color: '#FFFFFF', margin: '5px 0', fontSize: '1.35rem' }}>Festronix participation certificates</h2>
          <p style={{ color: '#94A3B8', margin: 0, fontSize: '.82rem', lineHeight: 1.5 }}>Uses the official Participation PDF unchanged. One certificate is issued per unique roll number across all events.</p>
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 12px', borderRadius: 10, background: 'rgba(56,189,248,.08)', border: '1px solid rgba(56,189,248,.2)', color: '#7DD3FC', fontSize: '.78rem', fontWeight: 700 }}>
          <Award size={16} /> All events · unique participants
        </div>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(250px, .45fr)', gap: 16, alignItems: 'start' }}>
        <div style={{ minWidth: 0, padding: 12, border: '1px solid rgba(148,163,184,.18)', borderRadius: 14, background: '#0A1222' }}>
          {loadingPreview ? (
            <div style={{ minHeight: 220, display: 'grid', placeItems: 'center', color: '#94A3B8' }}><LoaderCircle size={20} className="animate-spin" /> Loading the official template…</div>
          ) : previewUrl ? (
            <iframe title="Official Festronix participation certificate preview" src={previewUrl} style={{ display: 'block', width: '100%', aspectRatio: '1.414 / 1', border: 0, borderRadius: 8, background: '#FFFFFF' }} />
          ) : null}
        </div>

        <aside style={{ display: 'grid', gap: 14, padding: 18, border: '1px solid rgba(148,163,184,.18)', borderRadius: 14, background: '#101A30' }}>
          <div>
            <div style={{ color: '#FFFFFF', fontSize: '.92rem', fontWeight: 800 }}>Issue for the full fest</div>
            <div style={{ color: '#94A3B8', fontSize: '.76rem', marginTop: 5, lineHeight: 1.55 }}>The participant name is the only text added to the source PDF. Roll numbers are used privately to remove repeat registrations; event names and roll numbers are never printed.</div>
          </div>
          <button type="button" onClick={issueAll} disabled={busy || loadingPreview} className="btn-cyber-primary" style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, minHeight: 44 }}>
            {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}{busy ? 'Issuing…' : 'Issue certificates for all events'}
          </button>
          {message && (
            <div role="status" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '11px 13px', borderRadius: 9, color: message.type === 'success' ? '#6EE7B7' : '#FCA5A5', background: message.type === 'success' ? 'rgba(16,185,129,.1)' : 'rgba(239,68,68,.1)', border: `1px solid ${message.type === 'success' ? 'rgba(16,185,129,.27)' : 'rgba(239,68,68,.27)'}`, fontSize: '.76rem', lineHeight: 1.5 }}>
              {message.type === 'success' && <CheckCircle2 size={16} style={{ flexShrink: 0 }} />}{message.text}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};
