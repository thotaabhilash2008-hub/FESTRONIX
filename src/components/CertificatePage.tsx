import React, { useState } from 'react';
import { ArrowLeft, Award, Download, LoaderCircle, Search } from 'lucide-react';
import { CertificateArtwork } from './CertificateArtwork';
import { FirebaseCertificateService, IssuedCertificate } from '../services/firebaseCertificateService';

interface CertificatePageProps {
  onBack: () => void;
}

export const CertificatePage: React.FC<CertificatePageProps> = ({ onBack }) => {
  const [email, setEmail] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [certificates, setCertificates] = useState<IssuedCertificate[]>([]);
  const [selected, setSelected] = useState<IssuedCertificate | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  const search = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setCertificates([]);
    setSelected(null);
    setSearched(true);
    try {
      const found = await FirebaseCertificateService.lookup(email, rollNumber);
      setCertificates(found);
      if (!found.length) setError('No issued certificate matched that email and roll number. Check your details or ask the event organizers whether certificates have been issued.');
      else setSelected(found[0]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Certificate lookup is temporarily unavailable. Try again shortly.');
    } finally {
      setLoading(false);
    }
  };

  const download = () => {
    if (!selected) return;
    window.print();
  };

  return (
    <main className="certificate-page" style={{ minHeight: '100vh', padding: 'clamp(18px, 4vw, 48px)', boxSizing: 'border-box', color: '#F8FAFC', background: 'radial-gradient(ellipse at 50% -15%, rgba(37,99,235,.2), transparent 55%), #070D18' }}>
      <style>{`@page{size:A4 landscape;margin:0} @media print{html,body{background:#fff!important;margin:0!important}.certificate-page{padding:0!important;background:#fff!important;min-height:0!important}.certificate-screen-only{display:none!important}.certificate-print-area{display:block!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;padding:0!important;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important}.certificate-artwork{width:100vw!important;height:100vh!important;aspect-ratio:auto!important;border-radius:0!important;print-color-adjust:exact!important;-webkit-print-color-adjust:exact!important}}`}</style>
      <div className="certificate-screen-only" style={{ maxWidth: 1120, margin: '0 auto' }}>
        <button type="button" onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 11px', color: '#CBD5E1', background: 'rgba(148,163,184,.08)', border: '1px solid rgba(148,163,184,.2)', borderRadius: 8, cursor: 'pointer' }}><ArrowLeft size={15} /> Back to Festronix</button>
        <div style={{ margin: '30px auto 24px', maxWidth: 560, textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#7DD3FC', fontSize: '.72rem', fontWeight: 800, letterSpacing: '.15em' }}><Award size={17} /> FESTRONIX 2026</div>
          <h1 style={{ margin: '9px 0 8px', color: '#FFFFFF', fontSize: 'clamp(1.8rem, 4vw, 2.6rem)' }}>Find your certificate</h1>
          <p style={{ margin: 0, color: '#94A3B8', lineHeight: 1.6 }}>Enter the email address and roll number used for your event registration.</p>
        </div>

        <form onSubmit={search} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, maxWidth: 840, margin: '0 auto 28px', padding: 14, border: '1px solid rgba(148,163,184,.2)', borderRadius: 14, background: '#101A30' }}>
          <label style={{ display: 'grid', gap: 6, color: '#CBD5E1', fontSize: '.75rem', fontWeight: 700 }}>Registration email
            <input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" style={{ minWidth: 0, padding: '11px 12px', color: '#FFFFFF', background: '#0A1222', border: '1px solid rgba(148,163,184,.25)', borderRadius: 8, font: 'inherit' }} />
          </label>
          <label style={{ display: 'grid', gap: 6, color: '#CBD5E1', fontSize: '.75rem', fontWeight: 700 }}>Student roll number
            <input required minLength={4} autoComplete="off" value={rollNumber} onChange={event => setRollNumber(event.target.value)} placeholder="Enter your roll number" style={{ minWidth: 0, padding: '11px 12px', color: '#FFFFFF', background: '#0A1222', border: '1px solid rgba(148,163,184,.25)', borderRadius: 8, font: 'inherit' }} />
          </label>
          <button type="submit" disabled={loading} style={{ alignSelf: 'end', display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 7, padding: '11px 15px', color: '#FFFFFF', background: '#2563EB', border: 0, borderRadius: 8, fontWeight: 800, cursor: loading ? 'wait' : 'pointer' }}>
            {loading ? <LoaderCircle className="animate-spin" size={15} /> : <Search size={15} />}{loading ? 'Searching…' : 'Find certificate'}
          </button>
        </form>

        {error && <div role="alert" style={{ maxWidth: 840, margin: '-12px auto 20px', padding: 12, borderRadius: 9, color: '#FCA5A5', background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.24)', fontSize: '.8rem' }}>{error}</div>}
        {searched && certificates.length > 1 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginBottom: 18 }}>
            {certificates.map(certificate => <button key={certificate.id} type="button" onClick={() => setSelected(certificate)} style={{ padding: '8px 11px', borderRadius: 8, border: `1px solid ${selected?.id === certificate.id ? '#38BDF8' : 'rgba(148,163,184,.25)'}`, background: selected?.id === certificate.id ? 'rgba(56,189,248,.12)' : '#101A30', color: selected?.id === certificate.id ? '#BAE6FD' : '#CBD5E1', cursor: 'pointer', fontSize: '.76rem' }}>{certificate.eventTitle}</button>)}
          </div>
        )}
      </div>

      {selected && (
        <div className="certificate-print-area" style={{ maxWidth: 1120, margin: '0 auto', padding: 10, borderRadius: 16, background: '#101A30', border: '1px solid rgba(56,189,248,.2)' }}>
          <CertificateArtwork
            name={selected.participantName}
            eventTitle={selected.eventTitle}
            rollNumber={selected.participantRoll}
            issuedAt={selected.issuedAt}
            serialNumber={selected.serialNumber}
            layout={selected.layout}
          />
          <div className="certificate-screen-only" style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
            <button type="button" onClick={download} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '11px 16px', color: '#FFFFFF', background: '#0F766E', border: 0, borderRadius: 9, fontWeight: 800, cursor: 'pointer' }}><Download size={16} /> Download certificate PDF</button>
          </div>
        </div>
      )}
      {selected && <p className="certificate-screen-only" style={{ textAlign: 'center', color: '#64748B', fontSize: '.72rem', marginTop: 10 }}>Your browser’s print window will open. Choose “Save as PDF” to download.</p>}
    </main>
  );
};
