import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { chicagoInstant, validCalendarDay } from '@/lib/calendar/churchTime';
import { churchDateKey, dateForKey, shiftCalendarDay } from '@/lib/calendar/mobileCalendar';
import { calendarEventFromFirestore } from '@/lib/calendar/recurrence';
import { getAdminDb } from '@/lib/firebase/admin';
import { calendarFields, parseCalendarFields, staffOccurrences } from '@/lib/staff/calendar';
import type { StaffEvent } from '@/lib/staff/contracts';
import { documentId, requireStaff, StaffError, staffBody, staffFailure, staffResponse } from '@/lib/staff/server';

export async function GET(request: Request) {
  try {
    await requireStaff(request, 'calendar');
    const from = new URL(request.url).searchParams.get('from') ?? churchDateKey(Date.now());
    if (!validCalendarDay(from)) throw new StaffError('Choose a valid date.');
    const to = shiftCalendarDay(from, 62);
    const db = getAdminDb();
    const events = db.collection('calendarEvents');
    const [upcoming, series, categories] = await Promise.all([
      events.where('startDate', '>=', Timestamp.fromDate(dateForKey(shiftCalendarDay(from, -1))))
        .where('startDate', '<=', Timestamp.fromDate(dateForKey(shiftCalendarDay(to, 1)))).get(),
      events.where('hasRecurrence', '==', true).get(),
      db.collection('calendarCategories').orderBy('name').get(),
    ]);
    const documents = new Map([...upcoming.docs, ...series.docs].map(doc => [doc.id, doc]));
    const items: StaffEvent[] = [];
    for (const doc of Array.from(documents.values())) {
      const base = calendarEventFromFirestore(doc.id, doc.data());
      if (!Number.isFinite(base.startDate.getTime())) continue;
      for (const occurrence of staffOccurrences(base, from, to)) {
        const fields = calendarFields(occurrence);
        items.push({ id: doc.id, day: fields.startDay, version: doc.updateTime.toMillis(), fields,
          series: base.hasRecurrence ? calendarFields(base) : null });
      }
    }
    items.sort((a, b) => (a.day + a.fields.startTime).localeCompare(b.day + b.fields.startTime));
    return staffResponse({ items, categories: categories.docs.map(doc => ({ id: doc.id, name: String(doc.get('name')) })) });
  } catch (error) {
    return staffFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireStaff(request, 'calendar');
    const { id, operation, fields, date, version, scope, cancel } = await staffBody(request);
    if (typeof operation !== 'string' || !/^[A-Za-z0-9]{20}$/.test(operation)
      || (id !== undefined && !documentId(id)) || !['event', 'future', 'series'].includes(String(scope))
      || (cancel === true && id === undefined)) throw new StaffError('Choose a valid calendar action.');
    const db = getAdminDb();
    const events = db.collection('calendarEvents');
    const parsed = cancel === true ? null : parseCalendarFields(
      id !== undefined && scope === 'event' && fields && typeof fields === 'object' && date !== undefined
        ? { ...fields, repeat: 'none', until: '' } : fields
    );
    const eventRef = events.doc(typeof id === 'string' ? id : operation);
    const actionRef = db.collection('mobileCalendarActions').doc(operation);
    await db.runTransaction(async transaction => {
      const [action, current, category] = await Promise.all([
        transaction.get(actionRef), transaction.get(eventRef),
        parsed?.categoryId ? transaction.get(db.collection('calendarCategories').doc(parsed.categoryId)) : null,
      ]);
      if (action.exists) {
        if (action.get('uid') !== actor.uid || action.get('eventId') !== eventRef.id) throw new StaffError('Start a new calendar action.', 409);
        return;
      }
      if (category && !category.exists) throw new StaffError('That event category no longer exists.', 409);
      const updated = parsed ? { ...parsed, categoryName: category?.get('name') ?? null,
        categoryColor: category?.get('color') ?? null } : null;
      if (id === undefined && updated) {
        transaction.create(eventRef, { ...updated, createdBy: actor.uid, createdAt: FieldValue.serverTimestamp() });
      } else {
        if (!current.exists || current.updateTime?.toMillis() !== version) throw new StaffError('The event changed. Reload it before saving.', 409);
        const base = calendarEventFromFirestore(eventRef.id, current.data() ?? {});
        if (base.hasRecurrence && scope !== 'series') {
          if (typeof date !== 'string' || !validCalendarDay(date)
            || staffOccurrences(base, date, shiftCalendarDay(date, 1)).length === 0) {
            throw new StaffError('That occurrence is no longer on the calendar.', 409);
          }
          if (scope === 'event') {
            transaction.update(eventRef, { recurrenceExceptions: FieldValue.arrayUnion(date) });
            if (updated) transaction.create(events.doc(operation), { ...updated, createdBy: actor.uid, createdAt: FieldValue.serverTimestamp() });
          } else if (date <= calendarFields(base).startDay) {
            if (updated) transaction.update(eventRef, updated);
            else transaction.delete(eventRef);
          } else {
            if (updated && calendarFields(calendarEventFromFirestore(operation, updated)).startDay < date) {
              throw new StaffError('The new series must start on or after the selected occurrence.');
            }
            transaction.update(eventRef, { recurrenceUntil: Timestamp.fromDate(chicagoInstant(shiftCalendarDay(date, -1), '12:00')) });
            if (updated) transaction.create(events.doc(operation), { ...updated, createdBy: actor.uid,
              createdAt: FieldValue.serverTimestamp(), recurrenceExceptions: (base.recurrenceExceptions ?? []).filter(day => day >= date) });
          }
        } else if (updated) transaction.update(eventRef, updated);
        else transaction.delete(eventRef);
      }
      transaction.create(actionRef, { uid: actor.uid, eventId: eventRef.id, createdAt: FieldValue.serverTimestamp() });
    });
    return staffResponse({ success: true });
  } catch (error) {
    return staffFailure(error);
  }
}
