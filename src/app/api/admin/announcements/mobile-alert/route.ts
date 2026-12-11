import { after, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { RequestAuthorizationError, requireApprovedMember } from '@/lib/auth/requestAuthorization';
import { getAdminDb } from '@/lib/firebase/admin';
import { sendMobilePush } from '@/lib/notifications/mobilePush';
import { getRoleCapabilities } from '@/types/roles';

export async function POST(request: Request) {
  try {
    const member = await requireApprovedMember(request);
    const capabilities = getRoleCapabilities(member);
    if (!capabilities.canManageAnnouncements) throw new RequestAuthorizationError('Announcement access required.', 403);
    const body = await request.json().catch(() => null);
    const id = body?.id;
    if (typeof id !== 'string' || !/^[A-Za-z0-9]{20}$/.test(id)) {
      return NextResponse.json({ error: 'Invalid announcement.' }, { status: 400 });
    }
    if (!process.env.EXPO_PUSH_ACCESS_TOKEN) return NextResponse.json({ queued: false });
    const db = getAdminDb();
    const announcement = db.collection('announcements').doc(id);
    const queued = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(announcement);
      const created = snapshot.get('createdAt');
      if (!(created instanceof Timestamp) || Date.now() - created.toMillis() > 15 * 60 * 1000
        || snapshot.get('mobileAlertQueuedAt')
        || (!capabilities.isAdmin && snapshot.get('createdBy.uid') !== member.uid)) return false;
      transaction.update(announcement, { mobileAlertQueuedAt: FieldValue.serverTimestamp() });
      return true;
    });
    if (queued) after(() => sendMobilePush(db, { kind: 'announcement', id }).catch(() => console.error('Announcement phone alert failed.')));
    return NextResponse.json({ queued });
  } catch (error) {
    if (error instanceof RequestAuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Could not queue announcement phone alert:', error);
    return NextResponse.json({ error: 'Could not queue the phone alert.' }, { status: 500 });
  }
}
