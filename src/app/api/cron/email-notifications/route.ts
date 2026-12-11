import { NextResponse } from 'next/server';
import { churchTime } from '@/lib/calendar/churchTime';
import { churchDateKey, weekdayForKey } from '@/lib/calendar/mobileCalendar';
import { getAdminDb } from '@/lib/firebase/admin';
import { sendServiceAssignmentReminders } from '@/lib/email/serviceAssignmentEmail';
import { sendWeeklyChurchEmail } from '@/lib/email/weeklyChurchEmail';
import { sendBatchedPrayerPraiseEmailServer } from '@/lib/prayer/batchedEmail';

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== 'Bearer ' + secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const now = new Date();
  const hour = churchTime(now).slice(0, 2);
  const job = new URL(request.url).searchParams.get('job');
  try {
    if (job === 'prayer' && hour === '18') return NextResponse.json(await sendBatchedPrayerPraiseEmailServer(now));
    if (job === 'weekly' && hour === '09' && weekdayForKey(churchDateKey(now.getTime())) === 5) {
      return NextResponse.json(await sendWeeklyChurchEmail(getAdminDb(), now));
    }
    if (job === 'service' && hour === '09') return NextResponse.json(await sendServiceAssignmentReminders(getAdminDb(), now));
    return NextResponse.json({ skipped: true });
  } catch (error) {
    console.error('Scheduled Hub email failed:', error instanceof Error ? error.name : 'Unknown error');
    return NextResponse.json({ error: 'Scheduled email did not finish.' }, { status: 500 });
  }
}
