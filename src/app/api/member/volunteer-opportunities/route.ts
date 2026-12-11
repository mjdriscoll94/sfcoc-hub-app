import { NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminApp, getAdminDb } from '@/lib/firebase/admin';
import { RequestAuthorizationError, requireApprovedMember } from '@/lib/auth/requestAuthorization';

export const dynamic = 'force-dynamic';

function toMillis(value: unknown, fallback = Date.now()): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  return fallback;
}

export async function GET(request: Request) {
  try {
    const includeOwnClosed = new URL(request.url).searchParams.get('view') === 'mobile';
    const db = getAdminDb();
    let uid: string;
    if (includeOwnClosed) {
      uid = (await requireApprovedMember(request)).uid;
    } else {
      const authorization = request.headers.get('authorization');
      if (!authorization?.startsWith('Bearer ')) {
        return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
      }
      uid = (await getAuth(getAdminApp()).verifyIdToken(authorization.slice(7))).uid;
      const userSnapshot = await db.collection('users').doc(uid).get();
      const approvalStatus = userSnapshot.data()?.approvalStatus;
      if (!userSnapshot.exists || approvalStatus === 'pending' || approvalStatus === 'rejected') {
        return NextResponse.json({ error: 'Member access is not approved.' }, { status: 403 });
      }
    }

    const snapshot = await db.collection('volunteerOpportunities')
      .where('status', includeOwnClosed ? 'in' : '==', includeOwnClosed ? ['open', 'closed'] : 'open')
      .where('approvalStatus', '==', 'approved')
      .orderBy('dateTime', 'asc')
      .get();

    const items = snapshot.docs.map((document) => {
      const data = document.data();
      const volunteers = Array.isArray(data.volunteers)
        ? data.volunteers.flatMap((volunteer: unknown) => {
            if (!volunteer || typeof volunteer !== 'object') return [];
            const entry = volunteer as Record<string, unknown>;
            return [{ id: String(entry.id ?? ''), name: String(entry.name ?? '') }];
          })
        : [];
      const createdBy = data.createdBy && typeof data.createdBy === 'object'
        ? data.createdBy as Record<string, unknown>
        : {};
      return {
        id: document.id,
        title: String(data.title ?? 'Volunteer opportunity'),
        description: String(data.description ?? ''),
        dateTime: toMillis(data.dateTime),
        location: String(data.location ?? ''),
        contactEmail: String(data.contactEmail ?? ''),
        contactPhone: data.contactPhone ? String(data.contactPhone) : undefined,
        maxVolunteers: Number(data.maxVolunteers) || 1,
        currentVolunteers: Number(data.currentVolunteers) || 0,
        volunteers,
        status: data.status === 'closed' ? 'closed' as const : 'open' as const,
        createdAt: toMillis(data.createdAt),
        createdBy: {
          uid: String(createdBy.uid ?? ''),
          displayName: String(createdBy.displayName ?? ''),
        },
      };
    }).filter(item => item.status === 'open' || item.volunteers.some(person => person.id === uid));

    return NextResponse.json(
      { items },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    if (error instanceof RequestAuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Error loading volunteer opportunities:', error);
    return NextResponse.json(
      { error: 'We couldn’t load volunteer opportunities. Please try again.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const member = await requireApprovedMember(request);
    const body = await request.json().catch(() => null);
    if (body?.action === 'propose') {
      const clean = (value: unknown, limit: number) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
      const title = clean(body.title, 100);
      const description = clean(body.description, 1000);
      const location = clean(body.location, 200);
      const contactEmail = clean(body.contactEmail, 254);
      const contactPhone = clean(body.contactPhone, 60);
      const date = new Date(typeof body.dateTime === 'number' ? body.dateTime : NaN);
      const capacity = body.maxVolunteers;
      const requestId = body.requestId;
      if (!title || !description || !location || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)
        || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()
        || !Number.isInteger(capacity) || capacity < 1 || capacity > 1000
        || typeof requestId !== 'string' || !/^[A-Za-z0-9]{20}$/.test(requestId)) {
        return NextResponse.json({ error: 'Enter the required details and a future date.' }, { status: 400 });
      }
      const db = getAdminDb();
      const proposal = db.collection('volunteerOpportunities').doc(requestId);
      const accepted = await db.runTransaction(async transaction => {
        const existing = await transaction.get(proposal);
        if (existing.exists) return existing.data()?.createdBy?.uid === member.uid;
        transaction.create(proposal, {
          title, description, location, contactEmail, contactPhone: contactPhone || null,
          dateTime: Timestamp.fromDate(date),
          maxVolunteers: capacity, currentVolunteers: 0, volunteers: [],
          status: 'open', approvalStatus: 'pending',
          createdAt: Timestamp.now(),
          createdBy: { uid: member.uid, displayName: member.displayName || member.email || 'Member' },
        });
        return true;
      });
      return accepted ? NextResponse.json({ success: true }) : NextResponse.json({ error: 'Start a new proposal.' }, { status: 409 });
    }

    const id = body?.id;
    const action = body?.action;
    if (typeof id !== 'string' || !id || id === '.' || id === '..' || id.includes('/') || id.length > 1500
      || (action !== 'join' && action !== 'leave')) {
      return NextResponse.json({ error: 'Choose a volunteer opportunity and action.' }, { status: 400 });
    }

    const db = getAdminDb();
    const opportunity = db.collection('volunteerOpportunities').doc(id);
    const result = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(opportunity);
      const data = snapshot.data();
      if (!data || data.approvalStatus !== 'approved' || !['open', 'closed'].includes(data.status)) {
        return { status: 404, error: 'That volunteer opportunity is no longer available.' };
      }
      const volunteers: { id: string; name: string }[] = Array.isArray(data.volunteers) ? data.volunteers : [];
      const signedUp = volunteers.some(person => person?.id === member.uid);
      if (signedUp === (action === 'join')) return { status: 200 };

      const capacity = Number(data.maxVolunteers) || 1;
      if (action === 'join' && (data.status !== 'open' || volunteers.length >= capacity)) {
        return { status: 409, error: 'This opportunity is full.' };
      }

      const next = action === 'join'
        ? [...volunteers, { id: member.uid, name: member.displayName || member.email || 'Member' }]
        : volunteers.filter(person => person?.id !== member.uid);
      transaction.update(opportunity, {
        volunteers: next,
        currentVolunteers: next.length,
        status: next.length >= capacity ? 'closed' : 'open',
      });
      return { status: 200 };
    });

    return result.error
      ? NextResponse.json({ error: result.error }, { status: result.status })
      : NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof RequestAuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Volunteer sign-up failed:', error);
    return NextResponse.json({ error: 'We couldn’t update your sign-up. Please try again.' }, { status: 500 });
  }
}
