import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import { RequestAuthorizationError, requireApprovedMember } from '@/lib/auth/requestAuthorization';
import { getAdminDb } from '@/lib/firebase/admin';

export async function POST(request: Request) {
  try {
    const member = await requireApprovedMember(request);
    const profile = getAdminDb().collection('users').doc(member.uid);
    await profile.firestore.runTransaction(async transaction => {
      const snapshot = await transaction.get(profile);
      if (!snapshot.exists) throw new RequestAuthorizationError('Member profile not found.', 403);
      if (!snapshot.get('accountDeletionRequestedAt')) {
        transaction.update(profile, { accountDeletionRequestedAt: FieldValue.serverTimestamp() });
      }
    });
    return NextResponse.json({ requested: true }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof RequestAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Account deletion request failed:', error);
    return NextResponse.json({ error: 'We couldn’t request account deletion.' }, { status: 500 });
  }
}
