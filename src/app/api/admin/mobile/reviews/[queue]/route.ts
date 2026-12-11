import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { after, NextResponse } from 'next/server';
import { RequestAuthorizationError } from '@/lib/auth/requestAuthorization';
import { sendAccountStatusEmail } from '@/lib/email/accountStatusEmail';
import { getAdminDb } from '@/lib/firebase/admin';
import { sendUrgentPrayerApprovalEmail } from '@/lib/prayer/email';
import { toMillis } from '@/lib/prayer/server';
import { requireStaff } from '@/lib/staff/server';

const queues = {
  members: 'users',
  prayer: 'prayerPraise',
  volunteer: 'volunteerOpportunities',
} as const;
type Queue = keyof typeof queues;
const permissions = {
  members: 'canManageUsers',
  prayer: 'canApprovePrayerRequests',
  volunteer: 'canManageVolunteerOpportunities',
} as const;
type RouteContext = { params: Promise<{ queue: string }> };
const headers = { 'Cache-Control': 'private, no-store' };
const text = (value: unknown) => typeof value === 'string' ? value : '';

function queueName(value: string): Queue | undefined {
  return value === 'members' || value === 'prayer' || value === 'volunteer' ? value : undefined;
}

function reviewItem(queue: Queue, id: string, data: DocumentData) {
  if (queue === 'members') {
    return { id, title: text(data.displayName) || 'Member access request', detail: text(data.email),
      createdAt: toMillis(data.createdAt, 0) };
  }
  if (queue === 'prayer') {
    return {
      id, title: text(data.title), description: text(data.description),
      detail: data.isAnonymous === true ? 'Anonymous' : text(data.author?.name),
      kind: data.type === 'praise' ? 'Praise report' : 'Prayer request',
      staffOnly: data.isAdminOnly === true, createdAt: toMillis(data.dateCreated, 0),
    };
  }
  return {
    id, title: text(data.title), description: text(data.description),
    detail: text(data.location), eventAt: toMillis(data.dateTime, 0),
    capacity: typeof data.maxVolunteers === 'number' ? data.maxVolunteers : undefined,
    contact: [text(data.contactEmail), text(data.contactPhone)].filter(Boolean).join(' · '),
    createdAt: toMillis(data.createdAt, 0),
  };
}

function failure(error: unknown) {
  if (error instanceof RequestAuthorizationError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers });
  }
  console.error('Mobile staff review failed.', error);
  return NextResponse.json({ error: 'We couldn’t complete the staff review.' }, { status: 500, headers });
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const queue = queueName((await params).queue);
    if (!queue) return NextResponse.json({ error: 'Review queue not found.' }, { status: 404, headers });
    await requireStaff(request, permissions[queue]);
    const snapshot = await getAdminDb().collection(queues[queue]).where('approvalStatus', '==', 'pending').get();
    const items = snapshot.docs.map(doc => reviewItem(queue, doc.id, doc.data()))
      .sort((a, b) => b.createdAt - a.createdAt);
    return NextResponse.json({ items }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const queue = queueName((await params).queue);
    if (!queue) return NextResponse.json({ error: 'Review queue not found.' }, { status: 404, headers });
    await requireStaff(request, permissions[queue]);
    const body = await request.json().catch(() => null);
    const id = text(body?.id);
    const status = body?.status;
    const priority = body?.priority;
    if (!id || id.length > 128 || /[\/\s]/.test(id) || id === '.' || id === '..'
      || (status !== 'approved' && status !== 'rejected')
      || (priority !== undefined && (queue !== 'prayer' || status !== 'approved' || !['Urgent', 'Batched'].includes(priority)))) {
      return NextResponse.json({ error: 'Choose a valid review action.' }, { status: 400, headers });
    }

    const db = getAdminDb();
    const ref = db.collection(queues[queue]).doc(id);
    const outcome = await db.runTransaction(async transaction => {
      const current = (await transaction.get(ref)).data();
      if (!current || current.approvalStatus !== 'pending') return { changed: false };
      const urgent = queue === 'prayer' && status === 'approved' && priority === 'Urgent'
        && current.type === 'prayer' && current.isAdminOnly !== true;

      if (queue === 'volunteer' && status === 'rejected') {
        transaction.delete(ref);
      } else {
        transaction.update(ref, {
          approvalStatus: status,
          ...(queue === 'members' && { updatedAt: FieldValue.serverTimestamp() }),
          ...(queue === 'prayer' && status === 'approved' && {
            priority: urgent ? 'Urgent' : 'Batched', isSent: urgent, approvedAt: FieldValue.serverTimestamp(),
          }),
        });
      }
      return { changed: true, current, urgent };
    });

    if (outcome.changed && outcome.current) {
      const data = outcome.current;
      const email = text(data.email).trim();
      if (queue === 'members' && email) {
        after(() => sendAccountStatusEmail(email, text(data.displayName), status)
          .catch(() => console.error('Mobile account decision email failed.')));
      } else if (outcome.urgent) {
        after(() => sendUrgentPrayerApprovalEmail(db, id, text(data.title), text(data.description))
          .catch(() => console.error('Mobile urgent prayer approval email failed.')));
      }
    }
    return NextResponse.json({ changed: outcome.changed }, { headers });
  } catch (error) {
    return failure(error);
  }
}
