import React, { useEffect, useState } from 'react';
import { Zip, ZipPassThrough } from 'fflate';
import { Award, CheckCircle2, Download, LoaderCircle, Send } from 'lucide-react';
import { createCertificatePdfBlob, createParticipationCertificate } from '../../lib/createParticipationCertificate';
import { CertificateIssueResult, FirebaseCertificateService } from '../../services/firebaseCertificateService';

export const CertificateManager: React.FC = () => {
  const [previewUrl, setPreviewUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [busy, setBusy] = useState(false);
  const [archiveProgress, setArchiveProgress] = useState<{ done: number; total: number } | null>(null);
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
        text: `${result.created} new certificate${result.created === 1 ? '' : 's'} issued${result.updated ? ` · ${result.updated} existing certificates refreshed` : ''}. ${result.duplicateRegistrations} repeat event registration${result.duplicateRegistrations === 1 ? '' : 's'} deduplicated by roll number${result.skipped ? ` · ${result.skipped} records skipped (${result.unconfirmedPaymentCount} payment not confirmed or refunded, ${result.invalidParticipantDetailsCount} invalid participant details)` : ''}. Participants can download with their name or roll number at festronix.com/certificate.`,
      });
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Certificate issuance failed. No success response was received.' });
    } finally {
      setBusy(false);
    }
  };

  const sendTestEmail = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await FirebaseCertificateService.sendTestEmail();
      setMessage({ type: 'success', text: `Certificate email preview sent to ${result.recipient}. It includes the official PDF template and sponsor section.` });
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'The certificate email preview could not be sent.' });
    } finally {
      setBusy(false);
    }
  };

  const downloadAllCertificates = async () => {
    type ArchiveWritable = { write(data: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> };
    type SavePickerWindow = Window & { showSaveFilePicker?: (options: { suggestedName: string; types: Array<{ description: string; accept: Record<string, string[]> }> }) => Promise<{ createWritable(): Promise<ArchiveWritable> }> };
    let writable: ArchiveWritable | null = null;
    let fileHandle: Awaited<ReturnType<NonNullable<SavePickerWindow['showSaveFilePicker']>>> | null = null;
    const picker = (window as SavePickerWindow).showSaveFilePicker;
    try {
      if (picker) {
        fileHandle = await picker.call(window, {
          suggestedName: 'FESTRONIX-2026-Participation-Certificates.zip',
          types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
        });
        writable = await fileHandle.createWritable();
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage({ type: 'error', text: 'The ZIP save location could not be opened. Please try again.' });
      return;
    }

    setBusy(true);
    setMessage(null);
    setArchiveProgress(null);
    const archiveChunks: Uint8Array[] = [];
    let writeQueue = Promise.resolve();
    let rejectArchive: (reason: Error) => void = () => undefined;
    let resolveArchive: () => void = () => undefined;
    const archiveDone = new Promise<void>((resolve, reject) => { resolveArchive = resolve; rejectArchive = reject; });
    const zip = new Zip((error, chunk, final) => {
      if (error) { rejectArchive(error); return; }
      if (writable) {
        writeQueue = writeQueue.then(() => writable!.write(chunk)).catch(error => { rejectArchive(error instanceof Error ? error : new Error('ZIP write failed.')); });
      } else archiveChunks.push(chunk);
      if (final) resolveArchive();
    });

    try {
      const roster = await FirebaseCertificateService.getArchiveRoster();
      if (roster.unmatchedCount > 0 || roster.matchedCount !== roster.issuedCount) {
        const names = roster.unmatchedParticipants?.length ? ` Unmatched: ${roster.unmatchedParticipants.join(', ')}.` : '';
        throw new Error(`No ZIP was created: ${roster.unmatchedCount} of ${roster.issuedCount} issued certificates could not be matched to a roll number. Correct those registration records so every filename is accurate.${names}`);
      }
      const unique = new Map<string, string>();
      for (const certificate of roster.certificates) {
        const roll = certificate.roll.trim().toUpperCase();
        if (!roll) continue;
        const previousName = unique.get(roll);
        if (previousName && previousName.trim().replace(/\s+/g, ' ').normalize('NFKC').toLocaleLowerCase('en-IN') !==
          certificate.participantName.trim().replace(/\s+/g, ' ').normalize('NFKC').toLocaleLowerCase('en-IN')) {
          throw new Error(`No ZIP was created: roll number ${roll} is assigned to different certificate names. Resolve that participant record first.`);
        }
        if (!previousName) unique.set(roll, certificate.participantName);
      }
      if (!unique.size) throw new Error('No ZIP was created: no certificate records have a usable roll number.');

      const templateResponse = await fetch('/certificates/Participation.pdf', { cache: 'force-cache' });
      if (!templateResponse.ok) throw new Error('The official certificate PDF could not be loaded.');
      const templateBytes = new Uint8Array(await templateResponse.arrayBuffer());
      const entries = [...unique.entries()].sort(([left], [right]) => left.localeCompare(right));
      setArchiveProgress({ done: 0, total: entries.length });
      for (let index = 0; index < entries.length; index += 1) {
        const [roll, participantName] = entries[index];
        let pdfBytes: Uint8Array;
        try {
          pdfBytes = await createParticipationCertificate(participantName, templateBytes);
        } catch (error) {
          const detail = error instanceof Error ? error.message : 'Unknown certificate rendering error.';
          throw new Error(`Certificate for roll number ${roll} (${participantName}) could not be rendered: ${detail}`);
        }
        const file = new ZipPassThrough(`${roll}.pdf`);
        zip.add(file);
        file.push(pdfBytes, true);
        if (writable) await writeQueue;
        setArchiveProgress({ done: index + 1, total: entries.length });
      }
      zip.end();
      await archiveDone;
      if (writable) {
        await writeQueue;
        await writable.close();
      } else {
        const blobParts: BlobPart[] = archiveChunks.map(chunk => {
          const copy = new Uint8Array(chunk.byteLength);
          copy.set(chunk);
          return copy.buffer;
        });
        const blob = new Blob(blobParts, { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'FESTRONIX-2026-Participation-Certificates.zip';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      const duplicateCount = roster.issuedCount - entries.length;
      setMessage({ type: 'success', text: `Downloaded ${entries.length} unique participant certificates${duplicateCount > 0 ? `; combined ${duplicateCount} duplicate certificate record${duplicateCount === 1 ? '' : 's'} with the same roll and name` : ''}. Each PDF is named with its participant roll number.` });
    } catch (error) {
      try { await writable?.abort(); } catch { /* Ignore cleanup errors after a failed archive. */ }
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'The certificate ZIP could not be created.' });
    } finally {
      setBusy(false);
      setArchiveProgress(null);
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
          <div style={{ display: 'grid', gap: 9 }}>
            <button type="button" onClick={downloadAllCertificates} disabled={busy || loadingPreview} className="btn-cyber-secondary" style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, minHeight: 42 }}>
              {busy && archiveProgress ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}{archiveProgress ? `Building ZIP · ${archiveProgress.done}/${archiveProgress.total}` : 'Download all certificates (.zip)'}
            </button>
            <button type="button" onClick={sendTestEmail} disabled={busy || loadingPreview} className="btn-cyber-secondary" style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, minHeight: 42 }}>
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}{busy ? 'Sending preview…' : 'Send preview to Dhanush'}
            </button>
            <button type="button" onClick={issueAll} disabled={busy || loadingPreview} className="btn-cyber-primary" style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, minHeight: 44 }}>
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}{busy ? 'Working…' : 'Issue certificates for all events'}
            </button>
          </div>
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
