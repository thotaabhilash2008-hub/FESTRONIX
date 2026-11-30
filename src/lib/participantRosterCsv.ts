import type { Registration, Teammate } from '../types/festronix';
import { sumRegistrationRevenueForRows } from './revenue';

type RosterMember = {
  name: string;
  roll: string;
  email: string;
  phone: string;
  college: string;
  passId: string;
  qrToken: string;
  checkedIn: boolean | null;
  checkedInAt: string;
};

type RosterGroup = {
  eventId: string;
  eventTitle: string;
  departmentCode: string;
  format: string;
  teamName: string;
  teamCode: string;
  registrations: Registration[];
  members: RosterMember[];
  leaderName: string;
  leaderRoll: string;
  paymentStatus: string;
  paymentMethod: string;
  transactionId: string;
  paidAmount: number;
};

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

function memberKey(name: string, roll: string): string {
  return roll.trim().toUpperCase() || name.trim().toLowerCase();
}

function groupKey(registration: Registration): string {
  const teamCode = String(registration.teamCode || '').trim().toUpperCase();
  if (teamCode) return `${registration.eventId}\u0000code:${teamCode}`;
  const teamName = String(registration.teamName || '').trim().toLowerCase();
  if (teamName && (registration.format === 'team' || registration.format === 'duo' || registration.teammates.length > 0)) {
    return `${registration.eventId}\u0000team:${teamName}`;
  }
  return `${registration.eventId}\u0000pass:${registration.id}`;
}

function asMember(registration: Registration): RosterMember {
  return {
    name: registration.leaderName,
    roll: registration.leaderRoll || registration.buyerRoll || '',
    email: registration.leaderEmail,
    phone: registration.leaderPhone,
    college: registration.leaderCollege,
    passId: registration.id,
    qrToken: registration.qrToken,
    checkedIn: registration.checkedIn,
    checkedInAt: registration.checkedInAt || '',
  };
}

function fallbackMember(member: Teammate): RosterMember {
  return {
    name: member.name,
    roll: member.rollNumber,
    email: member.email,
    phone: member.phone,
    college: member.college,
    passId: '',
    qrToken: '',
    checkedIn: null,
    checkedInAt: '',
  };
}

function rosterGroups(registrations: Registration[]): RosterGroup[] {
  const grouped = new Map<string, Registration[]>();
  registrations.forEach(registration => {
    const key = groupKey(registration);
    grouped.set(key, [...(grouped.get(key) || []), registration]);
  });

  return [...grouped.values()].map(rows => {
    const leader = rows.find(row => Number(row.fee) > 0) || rows[0];
    const members = new Map<string, RosterMember>();
    rows.forEach(row => {
      const member = asMember(row);
      const key = memberKey(member.name, member.roll);
      if (key) members.set(key, member);
    });
    rows.forEach(row => row.teammates.forEach(teammate => {
      const member = fallbackMember(teammate);
      const key = memberKey(member.name, member.roll);
      if (key && !members.has(key)) members.set(key, member);
    }));

    const statuses = [...new Set(rows.map(row => row.paymentStatus).filter(Boolean))];
    const methods = [...new Set(rows.map(row => row.paymentMethod).filter(Boolean))];
    return {
      eventId: leader.eventId,
      eventTitle: leader.eventTitle || 'Unknown event',
      departmentCode: leader.departmentCode || '',
      format: leader.format,
      teamName: leader.teamName || '',
      teamCode: leader.teamCode || '',
      registrations: rows,
      members: [...members.values()].sort((left, right) => {
        const leftLeader = memberKey(left.name, left.roll) === memberKey(leader.leaderName, leader.leaderRoll || leader.buyerRoll || '');
        const rightLeader = memberKey(right.name, right.roll) === memberKey(leader.leaderName, leader.leaderRoll || leader.buyerRoll || '');
        if (leftLeader !== rightLeader) return leftLeader ? -1 : 1;
        return left.name.localeCompare(right.name, 'en');
      }),
      leaderName: leader.leaderName,
      leaderRoll: leader.leaderRoll || leader.buyerRoll || '',
      paymentStatus: statuses.length === 1 ? statuses[0] || '' : 'mixed',
      paymentMethod: methods.length === 1 ? methods[0] || '' : methods.join(' / '),
      transactionId: rows.find(row => row.transactionId)?.transactionId || rows.find(row => row.razorpayPaymentId)?.razorpayPaymentId || '',
      paidAmount: sumRegistrationRevenueForRows(rows),
    };
  }).sort((left, right) =>
    left.eventTitle.localeCompare(right.eventTitle, 'en') ||
    (left.teamName || left.members[0]?.name || '').localeCompare(right.teamName || right.members[0]?.name || '', 'en'));
}

/** Downloads a role-scoped, one-row-per-student CSV. Caller controls which
 * registrations are supplied, so Firebase staff access remains the boundary. */
export function downloadParticipantRosterCsv(registrations: Registration[], filename: string): void {
  const headers = [
    'Event ID', 'Event Title', 'Department', 'Format', 'Team Name', 'Team Code', 'Team Size',
    'Member Role', 'Student Name', 'Roll Number', 'Email', 'Phone', 'College', 'Pass ID', 'QR Token',
    'Payment Status', 'Payment Method', 'Transaction ID', 'Team Payment Amount (INR, once)',
    'Gate Check-In', 'Check-In Time',
  ];
  const rows = rosterGroups(registrations).flatMap(group => group.members.map((member, index) => {
    const isLeader = memberKey(member.name, member.roll) === memberKey(
      group.leaderName,
      group.leaderRoll,
    );
    return [
      group.eventId, group.eventTitle, group.departmentCode, group.format,
      group.teamName || 'Individual', group.teamCode, group.members.length,
      isLeader ? 'Team leader' : group.teamName || group.teamCode ? 'Team member' : 'Individual',
      member.name, member.roll, member.email, member.phone, member.college, member.passId, member.qrToken,
      group.paymentStatus, group.paymentMethod, group.transactionId,
      index === 0 ? group.paidAmount : '',
      member.checkedIn === null ? '' : member.checkedIn ? 'YES' : 'NO', member.checkedInAt,
    ].map(csvCell).join(',');
  }));
  const blob = new Blob([`\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
