import React, { useEffect, useState } from 'react';
import { ArrowLeft, Award, Download, LoaderCircle, Search } from 'lucide-react';

interface CertificatePageProps {
  onBack: () => void;
}

export const CertificatePage: React.FC<CertificatePageProps> = ({ onBack }) => {
  const [lookupValue, setLookupValue] = useState('');
  const [certificateRoll, setCertificateRoll] = useState('');
  const [certificateUrl, setCertificateUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const normalizeRoll = (value: string) => value.trim().replace(/[\s-]+/g, '').toUpperCase();

  const findCertificateForRoll = async (value: string) => {
    const roll = normalizeRoll(value);
    if (!/^[A-Z0-9]{8,80}$/.test(roll)) {
      setError('Enter a valid student roll number.');
      return;
    }

    setCertificateUrl('');
    setCertificateRoll('');
    setLoading(true);
    setError('');
    try {
      // Certificates are static files. This HEAD request checks availability
      // without reading Firestore or downloading the PDF twice.
      const url = `/Participation-Certificates/${encodeURIComponent(roll)}.pdf`;
      const response = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      if (!response.ok) {
        setError('No certificate was found for this roll number. Check the roll number and try again.');
        return;
      }
      window.history.replaceState({}, '', `/certificate?roll=${encodeURIComponent(roll)}`);
      setCertificateUrl(url);
      setCertificateRoll(roll);
    } catch {
      setError('The certificate could not be loaded. Try again shortly.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const roll = new URLSearchParams(window.location.search).get('roll');
    if (roll) {
      setLookupValue(roll);
      void findCertificateForRoll(roll);
    }
  }, []);

  const findCertificate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await findCertificateForRoll(lookupValue);
  };

  return (
    <main className="certificate-page" style={{ minHeight: '100vh', padding: 'clamp(18px, 4vw, 48px)', boxSizing: 'border-box', color: '#F8FAFC', background: 'radial-gradient(ellipse at 50% -15%, rgba(37,99,235,.2), transparent 55%), #070D18' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <button type="button" onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 11px', color: '#CBD5E1', background: 'rgba(148,163,184,.08)', border: '1px solid rgba(148,163,184,.2)', borderRadius: 8, cursor: 'pointer' }}><ArrowLeft size={15} /> Back to Festronix</button>
        <div style={{ margin: '30px auto 24px', maxWidth: 600, textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#7DD3FC', fontSize: '.72rem', fontWeight: 800, letterSpacing: '.15em' }}><Award size={17} /> FESTRONIX 2026</div>
          <h1 style={{ margin: '9px 0 8px', color: '#FFFFFF', fontSize: 'clamp(1.8rem, 4vw, 2.6rem)' }}>Find your certificate</h1>
          <p style={{ margin: 0, color: '#94A3B8', lineHeight: 1.6 }}>Enter your student roll number to view your certificate.</p>
        </div>

        <form onSubmit={findCertificate} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 10, maxWidth: 700, margin: '0 auto 24px', padding: 14, border: '1px solid rgba(148,163,184,.2)', borderRadius: 14, background: '#101A30' }}>
          <label style={{ display: 'grid', gap: 6, color: '#CBD5E1', fontSize: '.78rem', fontWeight: 700 }}>Student roll number
            <input required maxLength={80} autoComplete="off" value={lookupValue} onChange={event => setLookupValue(event.target.value)} placeholder="Enter your roll number" style={{ minWidth: 0, padding: '11px 12px', color: '#FFFFFF', background: '#0A1222', border: '1px solid rgba(148,163,184,.25)', borderRadius: 8, font: 'inherit' }} />
          </label>
          <button type="submit" disabled={loading} style={{ alignSelf: 'end', display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 7, minHeight: 42, padding: '10px 15px', color: '#FFFFFF', background: '#2563EB', border: 0, borderRadius: 8, fontWeight: 800, cursor: loading ? 'wait' : 'pointer' }}>
            {loading ? <LoaderCircle className="animate-spin" size={15} /> : <Search size={15} />}{loading ? 'Searching…' : 'Find certificate'}
          </button>
        </form>

        {error && <div role="alert" style={{ maxWidth: 700, margin: '0 auto 20px', padding: 12, borderRadius: 9, color: '#FCA5A5', background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.24)', fontSize: '.8rem' }}>{error}</div>}

        {certificateUrl && (
          <section style={{ maxWidth: 1060, margin: '0 auto', padding: 12, borderRadius: 14, background: '#FFFFFF', border: '1px solid rgba(56,189,248,.3)' }}>
            <iframe title={`Festronix participation certificate for ${certificateRoll}`} src={certificateUrl} style={{ display: 'block', width: '100%', aspectRatio: '1.414 / 1', border: 0, borderRadius: 8, background: '#FFFFFF' }} />
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
              <a href={certificateUrl} download={`Festronix-${certificateRoll}.pdf`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '11px 16px', color: '#FFFFFF', background: '#0F766E', borderRadius: 9, fontWeight: 800, textDecoration: 'none' }}><Download size={16} /> Download certificate PDF</a>
            </div>
          </section>
        )}
      </div>
    </main>
  );
};
