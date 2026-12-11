import { after } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { chicagoInstant, validCalendarDay } from '@/lib/calendar/churchTime';
import { shiftCalendarDay, weekdayForKey } from '@/lib/calendar/mobileCalendar';
import { sendServiceAssignmentNotice, type AssignmentNotice } from '@/lib/email/serviceAssignmentEmail';
import { getAdminDb } from '@/lib/firebase/admin';
import { documentId, requireStaff, StaffError, staffBody, staffFailure, staffResponse } from '@/lib/staff/server';
import { SERVICE_ROLES } from '@/types/serviceRoles';

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const actor = await requireStaff(request, 'canAssignServiceRoles');
    const { day, previous, assignments } = await staffBody(request);
    if (typeof day !== 'string' || !validCalendarDay(day) || weekdayForKey(day) !== 0 || !Array.isArray(previous)
      || !previous.every(documentId) || !assignments || typeof assignments !== 'object') {
      throw new StaffError('Choose a valid Sunday and assignments.');
    }
    const desired = assignments as Record<string, unknown>;
    if (SERVICE_ROLES.some(role => desired[role] !== null && !documentId(desired[role]))) {
      throw new StaffError('Choose a valid participant for each assigned role.');
    }
    const db = getAdminDb();
    const possible = db.collection('serviceAssignments');
    const start = chicagoInstant(day, '00:00');
    const end = chicagoInstant(shiftCalendarDay(day, 1), '00:00');
    const outcome = await db.runTransaction(async transaction => {
      const current = await transaction.get(possible.where('date', '>=', Timestamp.fromDate(start)).where('date', '<', Timestamp.fromDate(end)));
      const same = current.docs.length === previous.length && current.docs.every(doc => previous.includes(doc.id));
      if (!same) throw new StaffError('These assignments changed. Reload the page before saving.', 409);
      const participants = Array.from(new Set(SERVICE_ROLES.map(role => desired[role]).filter(documentId)));
      const participantDocs = await Promise.all(participants.map(id => transaction.get(db.collection('serviceRoleParticipants').doc(id))));
      if (participantDocs.some(doc => !doc.exists)) throw new StaffError('One of the selected participants is no longer available.');

      const notices: AssignmentNotice[] = [];
      const saved = [];
      for (const role of SERVICE_ROLES) {
        const existing = current.docs.filter(doc => doc.get('role') === role);
        const matching = existing.find(doc => doc.get('userId') === desired[role]);
        for (const doc of existing) {
          if (doc.id === matching?.id) continue;
          transaction.delete(doc.ref);
          if (documentId(doc.get('userId')) && doc.get('userId') !== desired[role]) {
            notices.push({ id: doc.id, userId: doc.get('userId'), role, day, kind: 'canceled' });
          }
        }
        if (matching) {
          const data = matching.data();
          saved.push({ id: matching.id, role, userId: data.userId, status: data.status ?? 'pending',
            assignedBy: data.assignedBy, assignedAt: data.assignedAt?.toMillis(), respondedAt: data.respondedAt?.toMillis() });
        } else if (documentId(desired[role])) {
          const userId = desired[role] as string;
          const ref = possible.doc();
          const assignedAt = Timestamp.now();
          const assignment = { role, userId, status: 'awaiting_confirmation', assignedBy: actor.uid, assignedAt };
          transaction.create(ref, { ...assignment, date: Timestamp.fromDate(start) });
          saved.push({ ...assignment, id: ref.id, assignedAt: assignedAt.toMillis() });
          notices.push({ id: ref.id, userId, role, day, kind: 'assigned' });
        }
      }
      return { saved, notices };
    });
    if (outcome.notices.length) after(async () => {
      for (const notice of outcome.notices) {
        await sendServiceAssignmentNotice(db, notice).catch(() => console.error('Service assignment email failed.'));
      }
    });
    return staffResponse({ assignments: outcome.saved });
  } catch (error) {
    return staffFailure(error);
  }
}
