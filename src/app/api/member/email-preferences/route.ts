import { NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminApp, getAdminDb } from '@/lib/firebase/admin';
import { removeEmailSuppression } from '@/lib/email/unsubscribeStore';

const SUBSCRIPTION_KEYS = [
  'announcements',
  'events',
  'newsletter',
  'prayerRequests',
  'praiseReports',
  'followedPrayerRequests',
] as const;

export async function PATCH(request: Request) {
  try {
    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const decodedToken = await getAuth(getAdminApp()).verifyIdToken(authorization.slice(7), true);
    const body = (await request.json()) as {
      emailSubscriptions?: Record<string, unknown>;
      phoneAlertTopics?: { announcements?: unknown; followedPrayerRequests?: unknown };
    };
    if (body.phoneAlertTopics && !body.emailSubscriptions) {
      const topics = body.phoneAlertTopics;
      if (typeof topics.announcements !== 'boolean' || typeof topics.followedPrayerRequests !== 'boolean') {
        return NextResponse.json({ error: 'Choose a setting for each phone alert.' }, { status: 400 });
      }
      const ref = getAdminDb().collection('users').doc(decodedToken.uid);
      const profile = (await ref.get()).data();
      if (profile?.approvalStatus !== 'approved' || profile.disabled === true) {
        return NextResponse.json({ error: 'Approved access is required.' }, { status: 403 });
      }
      const phoneAlertTopics = { announcements: topics.announcements, followedPrayerRequests: topics.followedPrayerRequests };
      await ref.update({ phoneAlertTopics, updatedAt: Timestamp.now() });
      return NextResponse.json({ phoneAlertTopics });
    }
    const supplied = body.emailSubscriptions;
    if (!supplied || SUBSCRIPTION_KEYS.some((key) => key !== 'followedPrayerRequests' && typeof supplied[key] !== 'boolean')) {
      return NextResponse.json({ error: 'Complete email preferences are required.' }, { status: 400 });
    }

    const emailSubscriptions = Object.fromEntries(
      SUBSCRIPTION_KEYS.flatMap((key) => typeof supplied[key] === 'boolean' ? [[key, supplied[key] as boolean]] : [])
    );
    const db = getAdminDb();
    const userRef = db.collection('users').doc(decodedToken.uid);
    const userSnapshot = await userRef.get();
    if (!userSnapshot.exists) {
      return NextResponse.json({ error: 'Member profile not found.' }, { status: 404 });
    }

    const isExplicitlyResubscribing = Object.values(emailSubscriptions).some(Boolean);
    const email = String(userSnapshot.data()?.email || decodedToken.email || '').trim();
    const merged = { ...userSnapshot.data()?.emailSubscriptions, ...emailSubscriptions };
    const updates: Record<string, unknown> = {
      emailSubscriptions: merged,
      updatedAt: Timestamp.now(),
    };

    if (isExplicitlyResubscribing) {
      if (email) await removeEmailSuppression(db, email);
      updates.emailGloballyUnsubscribed = false;
      updates.emailUnsubscribedAt = FieldValue.delete();
    }

    await userRef.update(updates);
    return NextResponse.json({ success: true, emailSubscriptions: merged });
  } catch (error) {
    console.error('PATCH email preferences error:', error);
    return NextResponse.json(
      { error: 'We couldn’t update your email preferences. Please try again.' },
      { status: 500 }
    );
  }
}
