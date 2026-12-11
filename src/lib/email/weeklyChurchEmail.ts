import 'server-only';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { chicagoInstant } from '@/lib/calendar/churchTime';
import { churchDateKey, shiftCalendarDay, weekdayForKey } from '@/lib/calendar/mobileCalendar';
import { calendarEventFromFirestore, expandAllEvents } from '@/lib/calendar/recurrence';
import { readEmailSubscriptions } from '@/lib/utils/emailPreferences';
import { memberEmailOrigin, sendOptionalEmail } from './scheduledDelivery';

export const weeklySubject = 'This Week at Church';
export const weeklyPreview = 'Church announcements, upcoming events, and this week’s resources.';
const formatDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Chicago' });

export type WeeklySettings = { mode: 'off' | 'pilot' | 'live'; pilot: string[] };
export const weeklySettingsRef = (db: Firestore) => db.collection('emailNotificationSettings').doc('weeklyChurchEmail');

export async function weeklySettings(db: Firestore): Promise<WeeklySettings> {
  const data = (await weeklySettingsRef(db).get()).data();
  return {
    mode: data?.mode === 'live' || data?.mode === 'pilot' ? data.mode : 'off',
    pilot: Array.isArray(data?.pilot) ? data.pilot.filter((email: unknown) => typeof email === 'string') : [],
  };
}

const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export async function loadWeeklyChurchEmail(db: Firestore, now = new Date()) {
  const day = churchDateKey(now.getTime());
  const friday = shiftCalendarDay(day, (5 - weekdayForKey(day) + 7) % 7);
  const start = chicagoInstant(friday, '00:00');
  const end = chicagoInstant(shiftCalendarDay(friday, 7), '00:00');
  const [announcements, events, recurring, bulletin, notes] = await Promise.all([
    db.collection('announcements').where('createdAt', '>=', Timestamp.fromDate(chicagoInstant(shiftCalendarDay(friday, -7), '00:00')))
      .orderBy('createdAt', 'desc').limit(8).get(),
    db.collection('calendarEvents').where('startDate', '>=', Timestamp.fromDate(start))
      .where('startDate', '<', Timestamp.fromDate(end)).get(),
    db.collection('calendarEvents').where('hasRecurrence', '==', true)
      .where('startDate', '<=', Timestamp.fromDate(end)).get(),
    db.collection('bulletins').orderBy('uploadedAt', 'desc').limit(1).get(),
    db.collection('lesson-notes').orderBy('uploadedAt', 'desc').limit(1).get(),
  ]);
  const upcoming = expandAllEvents([...events.docs, ...recurring.docs]
    .map(doc => calendarEventFromFirestore(doc.id, doc.data())), start, end).slice(0, 12);
  const origin = memberEmailOrigin();
  const sections = [
    { title: 'Announcements', items: announcements.docs.map(doc => ({
      text: String(doc.get('title') ?? 'Church announcement'), link: origin + '/announcements',
    })) },
    { title: 'Upcoming events', items: upcoming.map(event => ({
      text: formatDate.format(event.startDate) + ' · ' + event.title, link: origin + '/calendar',
    })) },
    { title: 'This week’s resources', items: [
      bulletin.empty ? null : { text: String(bulletin.docs[0].get('title') ?? 'Latest bulletin'), link: origin + '/resources' },
      notes.empty ? null : { text: String(notes.docs[0].get('title') ?? 'Latest lesson notes'), link: origin + '/resources' },
    ].filter(item => item !== null) },
  ].filter(section => section.items.length > 0);
  const html = sections.map(section => '<h2>' + escape(section.title) + '</h2><ul>'
    + section.items.map(item => '<li><a href="' + escape(item.link) + '">' + escape(item.text) + '</a></li>').join('') + '</ul>').join('');
  return { friday, sections, html };
}

export async function sendWeeklyChurchEmail(db: Firestore, now: Date) {
  const initial = await weeklySettings(db);
  if (initial.mode === 'off') return { sent: 0, failed: 0 };
  const [message, users] = await Promise.all([loadWeeklyChurchEmail(db, now),
    db.collection('users').where('approvalStatus', '==', 'approved').get()]);
  if (!message.sections.length) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  for (const user of users.docs) {
    const profile = user.data();
    if (profile.disabled === true || !readEmailSubscriptions(profile).newsletter || typeof profile.email !== 'string') continue;
    const email = profile.email.trim().toLowerCase();
    if (initial.mode === 'pilot' && !initial.pilot.includes(email)) continue;
    const settings = await weeklySettings(db);
    if (settings.mode !== initial.mode) break;
    if (settings.mode === 'pilot' && !settings.pilot.includes(email)) continue;
    try {
      if (await sendOptionalEmail(db, 'weekly-church-' + message.friday, email, weeklySubject, message.html, weeklyPreview, true)) sent += 1;
    } catch { failed += 1; }
  }
  return { sent, failed };
}
