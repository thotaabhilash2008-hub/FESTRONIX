import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, LoaderCircle, Save, Send } from 'lucide-react';
import { FestEvent, Registration } from '../../types/festronix';
import { CertificateArtwork } from '../CertificateArtwork';
import { CertificateLayout, DEFAULT_CERTIFICATE_LAYOUT, FirebaseCertificateService } from '../../services/firebaseCertificateService';

interface CertificateManagerProps {
  events: FestEvent[];
  registrations: Registration[];
}

export const CertificateManager: React.FC<CertificateManagerProps> = ({ events, registrations }) => {
  const [eventId, setEventId] = useState('');
  const [layout, setLayout] = useState<CertificateLayout>(DEFAULT_CERTIFICATE_LAYOUT);
  const [loadingLayout, setLoadingLayout] = useState(false);
  const [busy, setBusy] = useState<'save' | 'issue' | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!eventId && events.length) setEventId(events[0].id);
    if (eventId && !events.some(event => event.id === eventId)) setEventId(events[0]?.id || '');
  }, [events, eventId]);

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    setLoadingLayout(true);
    setMessage(null);
    FirebaseCertificateService.getLayout(eventId)
      .then(next => { if (!cancelled) setLayout(next); })
      .catch(error => {
        if (!cancelled) setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Could not load the saved certificate layout.' });
      })
      .finally(() => { if (!cancelled) setLoadingLayout(false); });
    return () => { cancelled = true; };
  }, [eventId]);

  const selectedEvent = events.find(event => event.id === eventId);
  const eligibleCount = useMemo(() => registrations.filter(registration =>
    registration.eventId === eventId && ['verified', 'not_applicable'].includes(registration.paymentStatus),
  ).length, [registrations, eventId]);

  const saveLayout = async () => {
    if (!eventId) return;
    setBusy('save');
    setMessage(null);
    try {
      await FirebaseCertificateService.saveLayout(eventId, layout);
      setMessage({ type: 'success', text: 'Certificate design saved for this event.' });
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Could not save the certificate design.' });
    } finally {
      setBusy(null);
    }
  };

  const issueCertificates = async () => {
    if (!eventId || eligibleCount === 0) return;
    const confirmed = window.confirm(
      `Issue certificates for ${eligibleCount} confirmed participant record${eligibleCount === 1 ? '' : 's'} in “${selectedEvent?.title || 'this event'}”? Team members receive their own certificate. Existing certificates will be updated to this design.`,
    );
    if (!confirmed) return;
    setBusy('issue');
    setMessage(null);
    try {
      const result = await FirebaseCertificateService.issueEvent(eventId);
      setMessage({
        type: 'success',
        text: `${result.created} issued${result.updated ? ` · ${result.updated} updated` : ''}${result.skipped ? ` · ${result.skipped} skipped (no confirmed ticket or usable participant details)` : ''}. Participants can now find them at festronix.com/certificate.`,
      });
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Certificate issuance failed. No results were returned.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section style={{ display: 'grid', gap: 18 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div style={{ color: '#38BDF8', fontSize: '.7rem', fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase' }}>Participant Recognition</div>
          <h2 style={{ color: '#FFFFFF', margin: '5px 0', fontSize: '1.35rem' }}>Certificate editor & issuance</h2>
          <p style={{ color: '#94A3B8', margin: 0, fontSize: '.82rem', lineHeight: 1.5 }}>Design each event’s certificate, drag the recipient name into place, then issue one certificate per confirmed participant.</p>
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 12px', borderRadius: 10, background: 'rgba(56,189,248,.08)', border: '1px solid rgba(56,189,248,.2)', color: '#7DD3FC', fontSize: '.78rem', fontWeight: 700 }}>
          <Award size={16} /> {eligibleCount} confirmed participant{eligibleCount === 1 ? '' : 's'}
        </div>
      </header>

      {events.length === 0 ? (
        <div style={{ padding: 24, border: '1px solid rgba(148,163,184,.2)', borderRadius: 12, color: '#94A3B8' }}>No events are available to manage.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) auto', gap: 12, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 7, color: '#CBD5E1', fontSize: '.78rem', fontWeight: 700 }}>
              Event
              <select value={eventId} onChange={event => setEventId(event.target.value)} className="admin-input" style={{ width: '100%' }}>
                {events.map(event => <option key={event.id} value={event.id}>{event.title}</option>)}
              </select>
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={saveLayout} disabled={busy !== null || loadingLayout} className="admin-btn admin-btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                {busy === 'save' ? <LoaderCircle size={15} className="animate-spin" /> : <Save size={15} />}{busy === 'save' ? 'Saving…' : 'Save design'}
              </button>
              <button type="button" onClick={issueCertificates} disabled={busy !== null || loadingLayout || eligibleCount === 0} className="btn-cyber-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                {busy === 'issue' ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />}{busy === 'issue' ? 'Issuing…' : 'Issue certificates'}
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.7fr) minmax(230px, .65fr)', gap: 16, alignItems: 'start' }}>
            <div style={{ minWidth: 0, padding: 12, border: '1px solid rgba(148,163,184,.18)', borderRadius: 14, background: '#0A1222' }}>
              {loadingLayout && <div style={{ marginBottom: 9, color: '#94A3B8', fontSize: '.75rem' }}>Loading saved design…</div>}
              <CertificateArtwork
                name="Sample Participant"
                eventTitle={selectedEvent?.title || 'Event Name'}
                rollNumber="STUDENT ROLL NUMBER"
                serialNumber="PREVIEW"
                layout={layout}
                editable
                onLayoutChange={setLayout}
              />
            </div>

            <aside style={{ display: 'grid', gap: 14, padding: 16, border: '1px solid rgba(148,163,184,.18)', borderRadius: 14, background: '#101A30' }}>
              <div>
                <div style={{ color: '#FFFFFF', fontSize: '.9rem', fontWeight: 800 }}>Design controls</div>
                <div style={{ color: '#94A3B8', fontSize: '.73rem', marginTop: 4, lineHeight: 1.45 }}>Drag the sample name on the certificate. Its position is saved for every recipient in this event.</div>
              </div>
              <label style={{ display: 'grid', gridTemplateColumns: '1fr 42px', gap: 9, alignItems: 'center', color: '#CBD5E1', fontSize: '.77rem', fontWeight: 700 }}>
                Accent color
                <input aria-label="Certificate accent color" type="color" value={layout.accentColor} onChange={event => setLayout(previous => ({ ...previous, accentColor: event.target.value }))} style={{ width: 42, height: 34, padding: 2, borderRadius: 7, border: '1px solid rgba(148,163,184,.3)', background: '#0B1325' }} />
              </label>
              <label style={{ display: 'grid', gap: 7, color: '#CBD5E1', fontSize: '.77rem', fontWeight: 700 }}>
                Recipient name size · {layout.nameFontSize}px
                <input type="range" min="24" max="60" step="1" value={layout.nameFontSize} onChange={event => setLayout(previous => ({ ...previous, nameFontSize: Number(event.target.value) }))} />
              </label>
              <div style={{ padding: '10px 11px', borderRadius: 9, background: 'rgba(16,185,129,.08)', border: '1px solid rgba(16,185,129,.2)', color: '#A7F3D0', fontSize: '.72rem', lineHeight: 1.5 }}>
                Certificates are issued only for confirmed passes with a participant email and roll number. Every teammate’s registration receives a separate certificate.
              </div>
            </aside>
          </div>
          {message && (
            <div role="status" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '11px 13px', borderRadius: 9, color: message.type === 'success' ? '#6EE7B7' : '#FCA5A5', background: message.type === 'success' ? 'rgba(16,185,129,.1)' : 'rgba(239,68,68,.1)', border: `1px solid ${message.type === 'success' ? 'rgba(16,185,129,.27)' : 'rgba(239,68,68,.27)'}`, fontSize: '.78rem', lineHeight: 1.45 }}>
              {message.type === 'success' && <CheckCircle2 size={16} style={{ flexShrink: 0 }} />}{message.text}
            </div>
          )}
        </>
      )}
    </section>
  );
};
