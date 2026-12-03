import React, { useRef, useState } from 'react';
import { CertificateLayout } from '../services/firebaseCertificateService';

interface CertificateArtworkProps {
  name: string;
  eventTitle: string;
  rollNumber: string;
  issuedAt?: string;
  serialNumber?: string;
  layout: CertificateLayout;
  editable?: boolean;
  onLayoutChange?: (layout: CertificateLayout) => void;
}

export const CertificateArtwork: React.FC<CertificateArtworkProps> = ({
  name, eventTitle, rollNumber, issuedAt, serialNumber, layout, editable = false, onLayoutChange,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const accent = /^#[0-9A-F]{6}$/i.test(layout.accentColor) ? layout.accentColor : '#36C5F0';

  const moveName = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !stageRef.current || !onLayoutChange) return;
    const bounds = stageRef.current.getBoundingClientRect();
    const nameX = Math.max(8, Math.min(92, ((event.clientX - bounds.left) / bounds.width) * 100));
    const nameY = Math.max(30, Math.min(70, ((event.clientY - bounds.top) / bounds.height) * 100));
    onLayoutChange({ ...layout, nameX, nameY });
  };

  const formattedDate = issuedAt
    ? new Date(issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
    : new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div
      ref={stageRef}
      className="certificate-artwork"
      onPointerMove={moveName}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      style={{
        position: 'relative', width: '100%', aspectRatio: '1.414 / 1', overflow: 'hidden',
        color: '#F8FAFC', background: 'radial-gradient(ellipse at 50% 5%, #1E3A5F 0%, #101A30 55%, #09111F 100%)',
        border: `2px solid ${accent}`, borderRadius: 12, boxSizing: 'border-box',
        boxShadow: '0 18px 50px rgba(0,0,0,.35)', isolation: 'isolate',
      }}
    >
      <div aria-hidden="true" style={{ position: 'absolute', inset: 12, border: `1px solid ${accent}88`, borderRadius: 7, pointerEvents: 'none' }} />
      <div aria-hidden="true" style={{ position: 'absolute', width: '48%', aspectRatio: '1', borderRadius: '50%', border: `1px solid ${accent}30`, right: '-15%', top: '-33%', pointerEvents: 'none' }} />
      <div aria-hidden="true" style={{ position: 'absolute', width: '42%', aspectRatio: '1', borderRadius: '50%', border: `1px solid ${accent}24`, left: '-14%', bottom: '-28%', pointerEvents: 'none' }} />

      <div style={{ position: 'absolute', inset: '7% 8%', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ color: accent, fontSize: 'clamp(9px, 1.25vw, 16px)', fontWeight: 900, letterSpacing: '.24em' }}>FESTRONIX 2026</div>
        <div style={{ marginTop: '3.3%', color: '#F8FAFC', fontFamily: 'Georgia, serif', fontSize: 'clamp(23px, 4.1vw, 52px)', letterSpacing: '.035em' }}>Certificate</div>
        <div style={{ marginTop: '.5%', color: '#CBD5E1', fontSize: 'clamp(9px, 1.25vw, 16px)', letterSpacing: '.2em', textTransform: 'uppercase' }}>of Participation</div>
        <div style={{ marginTop: '5.6%', color: '#94A3B8', fontSize: 'clamp(9px, 1.1vw, 14px)', letterSpacing: '.08em' }}>This certificate is proudly presented to</div>

        <div
          onPointerDown={event => {
            if (!editable) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
          }}
          onPointerUp={() => setDragging(false)}
          role={editable ? 'slider' : undefined}
          aria-label={editable ? 'Drag to position the participant name' : undefined}
          title={editable ? 'Drag to position the participant name' : undefined}
          style={{
            position: 'absolute', left: `${layout.nameX}%`, top: `${layout.nameY}%`, transform: 'translate(-50%, -50%)',
            width: '84%', color: '#FFFFFF', fontFamily: 'Georgia, serif', fontWeight: 700,
            fontSize: `clamp(18px, ${Math.max(24, Math.min(60, layout.nameFontSize)) / 10}vw, ${Math.max(24, Math.min(60, layout.nameFontSize))}px)`,
            lineHeight: 1.12, overflowWrap: 'anywhere', textShadow: '0 2px 16px rgba(0,0,0,.35)',
            cursor: editable ? (dragging ? 'grabbing' : 'grab') : 'default', touchAction: editable ? 'none' : 'auto',
            userSelect: 'none', borderBottom: editable ? `1px dashed ${accent}` : 'none', padding: '3px 8px',
          }}
        >{name || 'Participant Name'}</div>

        <div style={{ marginTop: 'auto', marginBottom: '5.8%', maxWidth: '86%', color: '#CBD5E1', fontSize: 'clamp(9px, 1.12vw, 14px)', lineHeight: 1.55 }}>
          for participating in <strong style={{ color: '#FFFFFF' }}>{eventTitle || 'Event Name'}</strong><br />
          at Vardhaman College of Engineering, Festronix 2026.
        </div>
        <div style={{ position: 'absolute', bottom: 0, left: '4%', right: '4%', display: 'flex', justifyContent: 'space-between', alignItems: 'end', color: '#94A3B8', fontSize: 'clamp(7px, .85vw, 11px)' }}>
          <span>ROLL NO. <strong style={{ color: '#E2E8F0' }}>{rollNumber || '—'}</strong></span>
          <span style={{ width: '22%', borderTop: `1px solid ${accent}99`, paddingTop: 6, color: '#CBD5E1' }}>FESTRONIX • {formattedDate}</span>
          <span>{serialNumber || 'OFFICIAL CERTIFICATE'}</span>
        </div>
      </div>
      {editable && <div style={{ position: 'absolute', top: 20, right: 22, color: accent, fontSize: 10, letterSpacing: '.12em', pointerEvents: 'none' }}>DRAG NAME TO POSITION</div>}
    </div>
  );
};
