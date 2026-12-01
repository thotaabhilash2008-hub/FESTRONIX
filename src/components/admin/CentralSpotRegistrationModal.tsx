import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { FestEvent, Registration, Teammate } from '../../types/festronix';
import { StorageService } from '../../services/storageService';
import { LocalQrCode } from '../LocalQrCode';

interface CentralSpotRegistrationModalProps {
  events: FestEvent[];
  staffName: string;
  onClose: () => void;
  onCreated: () => void | Promise<void>;
}

const emptyTeammate = (college: string): Teammate => ({
  name: '', email: '', phone: '', college, rollNumber: ''
});

/**
 * Central-admin spot desk. The callable validates both staff scope and current
 * event rules again on the server, so the UI is never the authorization layer.
 */
export const CentralSpotRegistrationModal: React.FC<CentralSpotRegistrationModalProps> = ({
  events,
  staffName,
  onClose,
  onCreated,
}) => {
  // This modal is central-admin only. It can reconcile paid desk entries for
  // approved events even after the public gate closes; the backend repeats the
  // central-role and event-state checks before creating any pass.
  const availableEvents = useMemo(
    () => events.filter(event => event.approvalStatus === 'approved'),
    [events]
  );
  const [eventId, setEventId] = useState('');
  const [leaderName, setLeaderName] = useState('');
  const [leaderRoll, setLeaderRoll] = useState('');
  const [leaderEmail, setLeaderEmail] = useState('');
  const [leaderPhone, setLeaderPhone] = useState('');
  const [leaderCollege, setLeaderCollege] = useState('Vardhaman College of Engineering');
  const [teamName, setTeamName] = useState('');
  const [teammates, setTeammates] = useState<Teammate[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi'>('cash');
  const [transactionId, setTransactionId] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<Registration | null>(null);

  const selectedEvent = availableEvents.find(event => event.id === eventId) || availableEvents[0];
  const isTeam = selectedEvent?.format === 'team' || selectedEvent?.format === 'duo';

  useEffect(() => {
    if (!availableEvents.length) return;
    if (!availableEvents.some(event => event.id === eventId)) setEventId(availableEvents[0].id);
  }, [availableEvents, eventId]);

  const selectEvent = (nextId: string) => {
    const event = availableEvents.find(candidate => candidate.id === nextId);
    setEventId(nextId);
    setError('');
    setCreated(null);
    setTeamName('');
    const initialMembers = event && (event.format === 'team' || event.format === 'duo')
      ? Math.max(0, Number(event.minTeamSize || 1) - 1)
      : 0;
    setTeammates(Array.from({ length: initialMembers }, () => emptyTeammate(leaderCollege)));
  };

  const updateTeammate = (index: number, field: keyof Teammate, value: string) => {
    setTeammates(previous => previous.map((member, memberIndex) =>
      memberIndex === index ? { ...member, [field]: value } : member
    ));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!selectedEvent) {
      setError('No open event is available for spot registration.');
      return;
    }
    if (!leaderName.trim() || !leaderRoll.trim()) {
      setError('Participant name and roll number are required.');
      return;
    }
    if (isTeam) {
      const count = 1 + teammates.length;
      if (!teamName.trim()) {
        setError('A team name is required for this event.');
        return;
      }
      if (count < selectedEvent.minTeamSize || count > selectedEvent.maxTeamSize) {
        setError(`Team size must be between ${selectedEvent.minTeamSize} and ${selectedEvent.maxTeamSize} members.`);
        return;
      }
      if (teammates.some(member => !member.name.trim() || !member.rollNumber.trim())) {
        setError('Enter each teammate name and roll number.');
        return;
      }
      const rolls = [leaderRoll.trim().toUpperCase(), ...teammates.map(member => member.rollNumber.trim().toUpperCase())];
      if (new Set(rolls).size !== rolls.length) {
        setError('Every team member must have a different roll number.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const reference = selectedEvent.fee === 0
        ? undefined
        : transactionId.trim() || `${paymentMethod.toUpperCase()}-SPOT-${Date.now().toString().slice(-6)}`;
      const registration = await StorageService.addRegistration({
        userId: `staff_spot_${Date.now()}`,
        eventId: selectedEvent.id,
        eventTitle: selectedEvent.title,
        teamName: isTeam ? teamName.trim() : undefined,
        leaderName: leaderName.trim(),
        leaderEmail: leaderEmail.trim(),
        leaderPhone: leaderPhone.trim(),
        leaderCollege: leaderCollege.trim() || 'Vardhaman College of Engineering',
        leaderRoll: leaderRoll.trim().toUpperCase(),
        teammates: isTeam ? teammates.map(member => ({ ...member, college: member.college || leaderCollege.trim() })) : [],
        format: selectedEvent.format,
        fee: Number(selectedEvent.fee) || 0,
        source: 'spot',
        registrationDate: new Date().toISOString(),
        paymentStatus: selectedEvent.fee === 0 ? 'not_applicable' : 'verified',
        paymentMethod: selectedEvent.fee === 0 ? 'none' : paymentMethod,
        transactionId: reference,
        spotRegisteredBy: staffName,
        departmentCode: selectedEvent.departmentCode,
      });
      setCreated(registration);
      await onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create the spot registration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Spot registration desk"
      onClick={() => !submitting && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '18px', background: 'rgba(2, 6, 23, 0.82)', backdropFilter: 'blur(8px)' }}
    >
      <div onClick={event => event.stopPropagation()} style={{ width: 'min(760px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: '#101A35', border: '1px solid rgba(16, 185, 129, 0.5)', borderRadius: '18px', padding: '22px', boxShadow: '0 24px 80px rgba(0, 0, 0, 0.55)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px', marginBottom: '18px' }}>
          <div>
            <div style={{ color: '#6EE7B7', fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Central administration</div>
            <h2 style={{ color: '#FFFFFF', margin: '5px 0 3px', fontSize: '1.3rem' }}>Spot Registration Desk</h2>
            <p style={{ color: '#A8B3C2', margin: 0, fontSize: '0.8rem' }}>Create verified on-venue passes, including approved events whose public gate has closed.</p>
          </div>
          <button type="button" aria-label="Close spot registration" onClick={onClose} disabled={submitting} style={{ border: 'none', background: 'transparent', color: '#A8B3C2', cursor: 'pointer', padding: '4px' }}><X size={22} /></button>
        </div>

        {!availableEvents.length ? (
          <div role="status" style={{ padding: '18px', borderRadius: '10px', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.45)', color: '#FCD34D' }}>No approved events are available for spot registration.</div>
        ) : created ? (
          <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
            <CheckCircle2 size={38} color="#34D399" />
            <h3 style={{ color: '#FFFFFF', margin: '10px 0 5px' }}>Spot pass issued</h3>
            <p style={{ color: '#A8B3C2', margin: '0 0 14px', fontSize: '0.82rem' }}>{created.leaderName} is registered for {created.eventTitle}.</p>
            <div style={{ display: 'inline-block', padding: '12px', background: '#FFFFFF', borderRadius: '12px' }}><LocalQrCode value={created.qrToken} size={150} alt="Spot registration QR pass" /></div>
            <div style={{ marginTop: '10px', color: '#6EE7B7', fontFamily: 'monospace', fontWeight: 800 }}>{created.id}</div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginTop: '18px' }}>
              <button type="button" onClick={() => { setCreated(null); setLeaderName(''); setLeaderRoll(''); setLeaderEmail(''); setLeaderPhone(''); setTeamName(''); setTeammates([]); }} style={{ border: 'none', borderRadius: '8px', background: '#10B981', color: '#FFFFFF', padding: '9px 14px', fontWeight: 800, cursor: 'pointer' }}>New spot entry</button>
              <button type="button" onClick={onClose} style={{ border: '1px solid rgba(220,227,229,0.25)', borderRadius: '8px', background: 'transparent', color: '#DCE3E5', padding: '9px 14px', fontWeight: 700, cursor: 'pointer' }}>Close</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'grid', gap: '14px' }}>
            {error && <div role="alert" style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.45)', color: '#FCA5A5', fontSize: '0.82rem' }}>{error}</div>}
            <label style={{ display: 'grid', gap: '5px', color: '#DCE3E5', fontSize: '0.78rem' }}>Event *
              <select value={selectedEvent?.id || ''} onChange={event => selectEvent(event.target.value)} style={{ padding: '9px 10px', borderRadius: '8px', background: '#0B1224', border: '1px solid rgba(220,227,229,0.25)', color: '#FFFFFF' }}>
                {availableEvents.map(event => <option key={event.id} value={event.id}>[{event.departmentCode}] {event.title} · {event.format.toUpperCase()} · {event.fee === 0 ? 'FREE' : `₹${event.fee}`} · {event.status.toUpperCase()}</option>)}
              </select>
            </label>
            {isTeam && <label style={{ display: 'grid', gap: '5px', color: '#DCE3E5', fontSize: '0.78rem' }}>Team name *<input required value={teamName} onChange={event => setTeamName(event.target.value)} style={inputStyle} /></label>}
            <div style={twoColumnStyle}>
              <label style={labelStyle}>Participant name *<input required value={leaderName} onChange={event => setLeaderName(event.target.value)} style={inputStyle} /></label>
              <label style={labelStyle}>Roll number *<input required value={leaderRoll} onChange={event => setLeaderRoll(event.target.value)} style={inputStyle} /></label>
              <label style={labelStyle}>Email<input type="email" value={leaderEmail} onChange={event => setLeaderEmail(event.target.value)} style={inputStyle} /></label>
              <label style={labelStyle}>Phone<input value={leaderPhone} onChange={event => setLeaderPhone(event.target.value)} style={inputStyle} /></label>
            </div>
            <label style={labelStyle}>College<input value={leaderCollege} onChange={event => setLeaderCollege(event.target.value)} style={inputStyle} /></label>
            {isTeam && <div style={{ display: 'grid', gap: '8px', padding: '12px', borderRadius: '10px', background: 'rgba(16,26,53,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}><strong style={{ color: '#6EE7B7', fontSize: '0.8rem' }}>Teammates ({1 + teammates.length}/{selectedEvent?.maxTeamSize})</strong><button type="button" disabled={teammates.length >= Math.max(0, (selectedEvent?.maxTeamSize || 1) - 1)} onClick={() => setTeammates(previous => [...previous, emptyTeammate(leaderCollege)])} style={{ border: '1px solid rgba(16,185,129,0.5)', borderRadius: '6px', background: 'rgba(16,185,129,0.12)', color: '#6EE7B7', padding: '4px 8px', cursor: 'pointer', display: 'inline-flex', gap: '4px', alignItems: 'center' }}><Plus size={14} />Add member</button></div>
              {teammates.map((member, index) => <div key={index} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '8px' }}><input required placeholder={`Member ${index + 2} name`} value={member.name} onChange={event => updateTeammate(index, 'name', event.target.value)} style={inputStyle} /><input required placeholder="Roll number" value={member.rollNumber} onChange={event => updateTeammate(index, 'rollNumber', event.target.value)} style={inputStyle} /><button type="button" aria-label={`Remove teammate ${index + 2}`} onClick={() => setTeammates(previous => previous.filter((_, memberIndex) => memberIndex !== index))} style={{ border: 'none', borderRadius: '6px', background: 'rgba(239,68,68,0.14)', color: '#FCA5A5', cursor: 'pointer' }}><Trash2 size={15} /></button></div>)}
            </div>}
            {selectedEvent && selectedEvent.fee > 0 && <div style={twoColumnStyle}><label style={labelStyle}>Collection method<select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value as 'cash' | 'upi')} style={inputStyle}><option value="cash">Cash</option><option value="upi">UPI</option></select></label><label style={labelStyle}>Payment reference / UTR<input value={transactionId} onChange={event => setTransactionId(event.target.value)} style={inputStyle} /></label></div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '2px' }}><button type="button" onClick={onClose} disabled={submitting} style={{ border: '1px solid rgba(220,227,229,0.25)', borderRadius: '8px', background: 'transparent', color: '#DCE3E5', padding: '9px 14px', cursor: 'pointer' }}>Cancel</button><button type="submit" disabled={submitting} style={{ border: 'none', borderRadius: '8px', background: '#10B981', color: '#FFFFFF', padding: '9px 14px', fontWeight: 800, cursor: submitting ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' }}><UserPlus size={16} />{submitting ? 'Issuing pass…' : 'Issue spot pass'}</button></div>
          </form>
        )}
      </div>
    </div>
  );
};

const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: '8px', background: '#0B1224', border: '1px solid rgba(220,227,229,0.25)', color: '#FFFFFF' };
const labelStyle: React.CSSProperties = { display: 'grid', gap: '5px', color: '#DCE3E5', fontSize: '0.78rem' };
const twoColumnStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' };
