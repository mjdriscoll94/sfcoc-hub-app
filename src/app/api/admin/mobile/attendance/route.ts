import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';
import { weekdayForKey } from '@/lib/calendar/mobileCalendar';
import { chicagoInstant, validCalendarDay } from '@/lib/calendar/churchTime';
import { getAdminDb } from '@/lib/firebase/admin';
import { blankAttendance, type AttendanceChange, type AttendanceEntry, type AttendanceHousehold } from '@/lib/staff/contracts';
import { documentId, readText, requireStaff, StaffError, staffBody, staffFailure, staffResponse } from '@/lib/staff/server';
import { getActiveHouseholdMembers } from '@/lib/utils/householdMembers';

function sundayKey(value: unknown): string {
  if (typeof value !== 'string' || !validCalendarDay(value) || weekdayForKey(value) !== 0) {
    throw new StaffError('Choose a Sunday.');
  }
  return value;
}

function available(data: DocumentData, day: string) {
  const members = Array.isArray(data.members) ? data.members : [];
  const active = getActiveHouseholdMembers(members);
  const availableFrom = data.availableFrom ?? data.createdAt;
  return data.active !== false && (!members.length || active.length > 0)
    && (!(availableFrom instanceof Timestamp) || availableFrom.toMillis() <= chicagoInstant(day, '12:00').getTime());
}

function entry(record: DocumentData, id: string, household: DocumentData): AttendanceEntry {
  const visitor = record.visitorDetails?.[id];
  return {
    count: typeof record.counts?.[id] === 'number' ? record.counts[id] : null,
    exemption: household.longTermExempt === true ? 'Long-term exemption' : readText(record.exemptions?.[id], 500),
    notes: readText(visitor?.notes, 3000),
    wantedMoreInformation: visitor?.wantedMoreInformation === true,
    hasBeenContacted: visitor?.hasBeenContacted === true,
    contactedBy: readText(visitor?.contactedBy, 200),
  };
}

function readEntry(value: unknown): AttendanceEntry {
  if (!value || typeof value !== 'object') throw new StaffError('Enter valid household attendance.');
  const item = value as Partial<AttendanceEntry>;
  if (item.count !== null && (typeof item.count !== 'number' || !Number.isInteger(item.count) || item.count < 0 || item.count > 1000)) {
    throw new StaffError('Enter a whole attendance count of 0 to 1,000, or leave it unmarked.');
  }
  return {
    count: item.count, exemption: readText(item.exemption, 500), notes: readText(item.notes, 3000),
    wantedMoreInformation: item.wantedMoreInformation === true, hasBeenContacted: item.hasBeenContacted === true,
    contactedBy: readText(item.contactedBy, 200),
  };
}

function same(first: AttendanceEntry, second: AttendanceEntry) {
  return Object.keys(blankAttendance).every(key => first[key as keyof AttendanceEntry] === second[key as keyof AttendanceEntry]);
}

export async function GET(request: Request) {
  try {
    await requireStaff(request, 'canManageAttendance');
    const day = sundayKey(new URL(request.url).searchParams.get('day'));
    const db = getAdminDb();
    const [rows, recordDoc] = await Promise.all([
      db.collection('attendanceHouseholds').orderBy('householdName').get(),
      db.collection('attendanceRecords').doc(day).get(),
    ]);
    const record = recordDoc.data() ?? {};
    const households: AttendanceHousehold[] = rows.docs.flatMap(row => {
      const data = row.data();
      if (!available(data, day)) return [];
      return [{
        id: row.id, name: String(data.householdName || 'Unnamed household'),
        members: getActiveHouseholdMembers(Array.isArray(data.members) ? data.members : [])
          .map(member => [member.firstName, member.lastName].filter(Boolean).join(' ')),
        visitor: data.isVisitor === true, longTermExempt: data.longTermExempt === true,
        entry: entry(record, row.id, data),
      }];
    });
    return staffResponse({ households, noService: record.noService === true });
  } catch (error) {
    return staffFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireStaff(request, 'canManageAttendance');
    const body = await staffBody(request);
    const day = sundayKey(body.day);
    if (!Array.isArray(body.changes) || !body.changes.length || body.changes.length > 500) {
      throw new StaffError('Choose at least one household to save.');
    }
    const changes: AttendanceChange[] = body.changes.map(change => {
      if (!documentId(change?.id)) throw new StaffError('Choose a valid household.');
      return { id: change.id, before: readEntry(change.before), after: readEntry(change.after) };
    });
    if (new Set(changes.map(change => change.id)).size !== changes.length) throw new StaffError('Each household must be listed once.');

    const db = getAdminDb();
    const ref = db.collection('attendanceRecords').doc(day);
    const result = await db.runTransaction(async transaction => {
      const [recordDoc, ...households] = await transaction.getAll(ref, ...changes.map(change => db.collection('attendanceHouseholds').doc(change.id)));
      const current = recordDoc.data() ?? {};
      if (current.noService === true) throw new StaffError('This Sunday is marked as no service on the Hub.', 409);
      const conflicts: { id: string; entry: AttendanceEntry | null }[] = [];
      const counts = { ...current.counts };
      const exemptions = { ...current.exemptions };
      const visitorDetails = { ...current.visitorDetails };
      changes.forEach((change, index) => {
        const household = households[index].data();
        if (!household || !available(household, day)) {
          conflicts.push({ id: change.id, entry: null });
          return;
        }
        const previous = entry(current, change.id, household);
        const next = { ...change.after, exemption: household.longTermExempt === true ? 'Long-term exemption' : change.after.exemption };
        if (same(previous, next)) return;
        if (!same(previous, change.before)) {
          conflicts.push({ id: change.id, entry: previous });
          return;
        }
        if (next.count === null) delete counts[change.id];
        else counts[change.id] = next.count;
        if (next.exemption) exemptions[change.id] = next.exemption;
        else delete exemptions[change.id];
        if (household.isVisitor === true) {
          const details = {
            ...(next.notes && { notes: next.notes }),
            ...(next.wantedMoreInformation && { wantedMoreInformation: true }),
            ...(next.hasBeenContacted && { hasBeenContacted: true, contactedBy: next.contactedBy }),
          };
          if (Object.keys(details).length) visitorDetails[change.id] = details;
          else delete visitorDetails[change.id];
        }
      });
      if (conflicts.length) return { conflicts };
      const fields = { counts, exemptions, visitorDetails, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid };
      if (recordDoc.exists) transaction.update(ref, fields);
      else transaction.create(ref, { ...fields, noService: false, serviceDate: Timestamp.fromMillis(chicagoInstant(day, '12:00').getTime()) });
      return { conflicts: [] };
    });
    return staffResponse(result);
  } catch (error) {
    return staffFailure(error);
  }
}
