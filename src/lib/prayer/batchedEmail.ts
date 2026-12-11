import 'server-only';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { chicagoInstant } from '@/lib/calendar/churchTime';
import { churchDateKey, shiftCalendarDay } from '@/lib/calendar/mobileCalendar';
import { getAdminDb } from '@/lib/firebase/admin';
import { memberEmailOrigin, sendOptionalEmail } from '@/lib/email/scheduledDelivery';
import { readEmailSubscriptions } from '@/lib/utils/emailPreferences';

const subject = 'Prayer and praise from your church';
const escape = (value: unknown) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export async function sendBatchedPrayerPraiseEmailServer(now = new Date()) {
  const db = getAdminDb();
  const day = churchDateKey(now.getTime());
  const start = chicagoInstant(shiftCalendarDay(day, -1), '18:00').getTime();
  const end = chicagoInstant(day, '18:00').getTime();
  const [postsSnapshot, usersSnapshot] = await Promise.all([
    db.collection('prayerPraise').where('status', '==', 'active').get(),
    db.collection('users').where('approvalStatus', '==', 'approved').get(),
  ]);
  const posts = postsSnapshot.docs.filter(document => {
    const data = document.data();
    const timestamp = data.approvedAt ?? data.dateCreated;
    const approved = timestamp instanceof Timestamp ? timestamp.toMillis() : 0;
    return data.approvalStatus === 'approved' && data.priority !== 'Urgent' && data.isAdminOnly !== true
      && data.isSent !== true && approved >= start && approved < end && ['prayer', 'praise'].includes(data.type);
  });
  if (!posts.length) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  for (const user of usersSnapshot.docs) {
    const profile = user.data();
    if (profile.disabled === true || typeof profile.email !== 'string') continue;
    const preferences = readEmailSubscriptions(profile);
    const selected = posts.filter(item => item.get('type') === 'prayer' ? preferences.prayerRequests : preferences.praiseReports);
    if (!selected.length) continue;
    const sections = ['prayer', 'praise'].flatMap(type => {
      const entries = selected.filter(item => item.get('type') === type);
      return entries.length ? [
        '<h2>' + (type === 'prayer' ? 'Prayer Requests' : 'Praise Reports') + '</h2>',
        ...entries.map(item => '<h3>' + escape(item.get('title')) + '</h3><p>'
          + escape(item.get('description')).replaceAll('\n', '<br>') + '</p><p>'
          + escape(item.get('isAnonymous') ? 'Anonymous' : item.get('author.name')) + '</p>'),
      ] : [];
    });
    try {
      const content = sections.join('') + '<p><a href="' + escape(memberEmailOrigin()) + '/prayer-board">Open the Prayer Board</a></p>';
      if (await sendOptionalEmail(db, 'prayer-digest-' + day, profile.email, subject,
        content, 'New Prayer Board posts from your church.', true)) sent += 1;
    } catch {
      failed += 1;
    }
  }
  for (let index = 0; index < posts.length; index += 400) {
    const batch = db.batch();
    posts.slice(index, index + 400).forEach(item => batch.update(item.ref, { isSent: true, digestAt: FieldValue.serverTimestamp() }));
    await batch.commit();
  }
  return { sent, failed };
}
