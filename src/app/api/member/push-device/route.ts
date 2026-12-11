import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import { RequestAuthorizationError, requireApprovedMember } from '@/lib/auth/requestAuthorization';
import { getAdminDb } from '@/lib/firebase/admin';
import { mobilePushDeviceId, mobilePushDevices, validExpoToken } from '@/lib/notifications/mobilePush';

async function update(request: Request, remove: boolean) {
  try {
    const member = await requireApprovedMember(request);
    const data = await request.json().catch(() => null);
    if (!validExpoToken(data?.token)) return NextResponse.json({ error: 'Invalid device token.' }, { status: 400 });
    if (!remove && !process.env.EXPO_PUSH_ACCESS_TOKEN) {
      return NextResponse.json({ error: 'Phone alerts are unavailable in this environment.' }, { status: 503 });
    }
    const db = getAdminDb();
    const ref = db.collection(mobilePushDevices).doc(mobilePushDeviceId(data.token));
    if (remove) {
      await db.runTransaction(async transaction => {
        if ((await transaction.get(ref)).get('uid') === member.uid) transaction.delete(ref);
      });
    } else {
      await ref.set({ uid: member.uid, token: data.token, updatedAt: FieldValue.serverTimestamp() });
    }
    return NextResponse.json({ enabled: !remove }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof RequestAuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Mobile push registration failed:', error);
    return NextResponse.json({ error: 'We couldn’t update phone alerts.' }, { status: 500 });
  }
}

export function POST(request: Request) { return update(request, false); }
export function DELETE(request: Request) { return update(request, true); }
