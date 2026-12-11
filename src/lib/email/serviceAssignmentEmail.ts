import 'server-only';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { chicagoInstant } from '@/lib/calendar/churchTime';
import { churchDateKey, shiftCalendarDay } from '@/lib/calendar/mobileCalendar';
import { getEmailFromServiceRoles, transporter } from './config';
import { wrapMemberEmailFormattedHtml } from './memberEmailTemplate';
import { deliverScheduledEmail, memberEmailOrigin } from './scheduledDelivery';

export type AssignmentNotice = { id: string; userId: string; role: string; day: string; kind: 'assigned' | 'canceled' | 'reminder' };
const dateFormatter = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'America/Chicago' });
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export async function sendServiceAssignmentNotice(db: Firestore, notice: AssignmentNotice) {
  const participant = await db.collection('serviceRoleParticipants').doc(notice.userId).get();
  const to = participant.get('email');
  if (typeof to !== 'string' || !to.trim()) return false;
  if (notice.kind !== 'canceled') {
    const assignment = await db.collection('serviceAssignments').doc(notice.id).get();
    if (!assignment.exists || assignment.get('userId') !== notice.userId
      || (notice.kind === 'reminder' && assignment.get('status') !== 'awaiting_confirmation')) return false;
  }
  const day = dateFormatter.format(chicagoInstant(notice.day, '12:00'));
  const origin = memberEmailOrigin();
  const response = origin + '/service-roles/respond?id=' + encodeURIComponent(notice.id);
  const active = notice.kind !== 'canceled';
  const subject = notice.kind === 'assigned' ? 'Your Sunday service assignment'
    : notice.kind === 'reminder' ? 'Please confirm your Sunday service assignment' : 'Your Sunday service assignment was canceled';
  const html = '<h1>' + subject + '</h1><p>' + escape(notice.role) + ' · ' + escape(day)
    + ' · 9:45 a.m. Sioux Falls time</p>' + (active
      ? '<p><a href="' + escape(response + '&action=accept') + '">Accept assignment</a> · <a href="'
        + escape(response + '&action=decline') + '">Decline assignment</a></p>'
      : '<p>You no longer need to serve in this role for this service.</p>');
  return deliverScheduledEmail(db, 'service-' + notice.kind + '-' + notice.id, to, () =>
    transporter.sendMail({ from: getEmailFromServiceRoles(), to, subject, html: wrapMemberEmailFormattedHtml(html) }));
}

export async function sendServiceAssignmentReminders(db: Firestore, now: Date) {
  const day = shiftCalendarDay(churchDateKey(now.getTime()), 2);
  const start = chicagoInstant(day, '00:00');
  const end = chicagoInstant(shiftCalendarDay(day, 1), '00:00');
  const assignments = await db.collection('serviceAssignments').where('date', '>=', Timestamp.fromDate(start))
    .where('date', '<', Timestamp.fromDate(end)).get();
  let sent = 0;
  let failed = 0;
  for (const doc of assignments.docs) {
    if (doc.get('status') !== 'awaiting_confirmation' || typeof doc.get('userId') !== 'string') continue;
    try {
      if (await sendServiceAssignmentNotice(db, {
        id: doc.id, userId: doc.get('userId'), role: String(doc.get('role') ?? 'Service role'), day, kind: 'reminder',
      })) sent += 1;
    } catch { failed += 1; }
  }
  return { sent, failed };
}
