import { NextRequest, NextResponse } from 'next/server';
import { getAdminApp, getAdminDb } from '@/lib/firebase/admin';
import { getAuth } from 'firebase-admin/auth';
import { RequestAuthorizationError, requireAdministrator } from '@/lib/auth/requestAuthorization';

export async function POST(request: NextRequest) {
  try {
    const administrator = await requireAdministrator(request);
    const app = getAdminApp();
    const auth = getAuth(app);
    const adminDb = getAdminDb();

    const { uid } = await request.json();

    if (typeof uid !== 'string' || !uid.trim() || uid.includes('/')) {
      return NextResponse.json(
        { error: 'User ID is required' },
        { status: 400 }
      );
    }
    if (uid === administrator.uid) {
      return NextResponse.json({ error: 'Use account settings to manage your own account.' }, { status: 400 });
    }

    // Preserve the deletion request on the profile if Auth fails, so staff can retry.
    try {
      await auth.deleteUser(uid);
    } catch (authError: any) {
      // If user doesn't exist in Auth, that's okay - just log it
      if (authError.code !== 'auth/user-not-found') {
        console.error('Error deleting user from Auth:', authError);
        throw authError;
      }
    }
    await adminDb.collection('users').doc(uid).delete();

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof RequestAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Error deleting user:', error);
    return NextResponse.json(
      { error: 'Failed to delete user' },
      { status: 500 }
    );
  }
}
