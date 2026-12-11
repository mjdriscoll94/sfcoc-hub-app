import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import { RequestAuthorizationError, requireApprovedMember, type AuthorizedProfile } from '@/lib/auth/requestAuthorization';
import { allDayLastDateKey, dateForKey, isCalendarRange, occurrenceDays, type CalendarOccurrence, type DateRange } from '@/lib/calendar/mobileCalendar';
import { dateOnlyKeyFromUtc } from '@/lib/calendar/dateOnly';
import { calendarEventFromFirestore, expandAllEvents } from '@/lib/calendar/recurrence';
import { getAdminDb } from '@/lib/firebase/admin';
import { getRoleCapabilities } from '@/types/roles';
import { loadPublicYouTubeUploads } from '@/lib/dashboard/latestMedia';
import { getActiveHouseholdMembers } from '@/lib/utils/householdMembers';
import { SERVICE_ROLES } from '@/types/serviceRoles';
import { fetchSermons } from '@/lib/youtube/api';

export const dynamic = 'force-dynamic';

const text = (value: unknown) => typeof value === 'string' ? value : '';
const join = (...parts: unknown[]) => parts.map(text).filter(Boolean).join(' · ');

async function calendar(db: Firestore, month: string | null, range?: DateRange): Promise<CalendarOccurrence[]> {
  const from = new Date();
  from.setUTCHours(0, 0, 0, 0);
  from.setUTCDate(from.getUTCDate() - 1);
  const to = new Date(from);
  if (range) {
    // Include both UTC all-day dates and timed events on either side of Chicago midnight.
    from.setTime(dateForKey(range.from).getTime());
    from.setUTCDate(from.getUTCDate() - 1);
    to.setTime(dateForKey(range.to).getTime());
    to.setUTCDate(to.getUTCDate() + 1);
  } else if (month && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
    const first = new Date(month + '-01T00:00:00Z');
    from.setTime(first.getTime() - 86400000);
    to.setTime(first.getTime());
    to.setUTCMonth(to.getUTCMonth() + 1);
    to.setUTCDate(to.getUTCDate() + 1);
  } else {
    to.setUTCDate(to.getUTCDate() + 91);
  }
  const end = Timestamp.fromDate(to);
  const collection = db.collection('calendarEvents');
  const [upcoming, recurring, overlapping] = await Promise.all([
    collection.where('startDate', '>=', Timestamp.fromDate(from)).where('startDate', '<=', end).get(),
    collection.where('hasRecurrence', '==', true).where('startDate', '<=', end).get(),
    range ? collection.where('endDate', '>=', Timestamp.fromDate(from)).get() : null,
  ]);
  const records = new Map(upcoming.docs.map(doc => [doc.id, calendarEventFromFirestore(doc.id, doc.data())]));
  for (const doc of overlapping?.docs ?? []) {
    const event = calendarEventFromFirestore(doc.id, doc.data());
    if (event.startDate < from && !event.hasRecurrence) records.set(doc.id, event);
  }
  let longestRecurrence = 0;
  for (const doc of recurring.docs) {
    const event = calendarEventFromFirestore(doc.id, doc.data());
    records.set(doc.id, event);
    const duration = event.endDate ? event.endDate.getTime() - event.startDate.getTime() : 0;
    if (range && Number.isFinite(duration)) longestRecurrence = Math.max(longestRecurrence, duration);
  }
  return expandAllEvents(Array.from(records.values()), new Date(from.getTime() - longestRecurrence), to)
    .filter(event => Number.isFinite(event.startDate.getTime()))
    .map(event => {
      const endDate = event.endDate && Number.isFinite(event.endDate.getTime()) ? event.endDate : undefined;
      return {
        id: `${event.id}-${event.startDate.getTime()}`,
        title: event.title,
        detail: event.location,
        body: event.description,
        startDate: event.startDate.getTime(),
        endDate: endDate?.getTime(),
        dateKey: event.allDay ? dateOnlyKeyFromUtc(event.startDate) : undefined,
        endDateKey: event.allDay && endDate ? allDayLastDateKey(event.startDate, endDate) : undefined,
        allDay: event.allDay,
      };
    })
    .filter(event => !range || occurrenceDays(event, range).length > 0);
}

async function list(db: Firestore, section: string, member: AuthorizedProfile) {
  switch (section) {
    case 'sermons': {
      const key = process.env.YOUTUBE_API_KEY ?? process.env.NEXT_PUBLIC_YOUTUBE_API_KEY;
      const channel = process.env.YOUTUBE_CHANNEL_ID ?? process.env.NEXT_PUBLIC_YOUTUBE_CHANNEL_ID;
      const sermons = key && channel
        ? await fetchSermons(key, channel)
        : (await loadPublicYouTubeUploads(channel)).map(sermon => ({ ...sermon, description: '' }));
      return sermons.map(sermon => ({
        id: sermon.id,
        title: sermon.title,
        body: sermon.description,
        dateTime: Date.parse(sermon.publishedAt),
        youtubeVideoId: sermon.id,
      }));
    }
    case 'service-roles':
    case 'service-history': {
      const history = section === 'service-history';
      const today = Timestamp.now();
      const cutoff = Timestamp.fromMillis(today.toMillis() + 63 * 86400000);
      const assignments = db.collection('serviceAssignments').where('date', history ? '<' : '>=', today);
      const [results, participants] = await Promise.all([
        history ? assignments.orderBy('date', 'desc').get() : assignments.where('date', '<=', cutoff).orderBy('date').get(),
        db.collection('serviceRoleParticipants').select('name').get(),
      ]);
      const names = new Map(participants.docs.map(doc => [doc.id, text(doc.data().name)]));
      return results.docs.flatMap(doc => {
        const data = doc.data();
        if (!SERVICE_ROLES.includes(data.role) || !(data.date instanceof Timestamp)) return [];
        return [{
          id: doc.id,
          title: data.role as string,
          detail: join(names.get(text(data.userId)) || 'Assigned', text(data.status).replace(/_/g, ' ')),
          dateTime: data.date.toMillis(),
          allDay: true,
          dateKey: dateOnlyKeyFromUtc(data.date.toDate()),
        }];
      });
    }
    case 'announcements': {
      const snapshot = await db.collection('announcements').orderBy('createdAt', 'desc').get();
      return snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id, title: text(data.title), detail: text(data.type), body: text(data.content), richText: true,
          createdAt: data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : undefined,
        };
      });
    }
    case 'bulletins':
    case 'lesson-notes': {
      const snapshot = await db.collection(section).orderBy('uploadedAt', 'desc').get();
      return snapshot.docs.map(doc => {
        const data = doc.data();
        return { id: doc.id, title: text(data.title), url: text(data.fileUrl) };
      });
    }
    case 'life-groups': {
      const snapshot = await db.collection('lifeGroups').where('isActive', '==', true).get();
      const isAdmin = getRoleCapabilities(member).isAdmin;
      const leadsGroup = snapshot.docs.some(doc => doc.data().leaderId === member.uid);
      const canSeeCurriculum = isAdmin || leadsGroup || ['lifeGroupLeader', 'organizer'].includes(member.role ?? '');
      const canSeeContacts = canSeeCurriculum || member.role === 'lifeGroupOrganizer';
      const canSeeMemberResources = isAdmin || Boolean(member.role && member.role !== 'user');
      const groupRecords = snapshot.docs.map(doc => ({ id: doc.id, data: doc.data() }));
      const familyIds = Array.from(new Set(groupRecords.flatMap(({ data }) =>
        Array.isArray(data.familyUnitIds) ? data.familyUnitIds.filter((id: unknown): id is string => typeof id === 'string' && !!id && !id.includes('/')) : [],
      )));
      const resourcesRef = db.collection('lifeGroupResources');
      const [families, resources] = await Promise.all([
        familyIds.length ? db.getAll(...familyIds.map(id => db.collection('attendanceHouseholds').doc(id))) : [],
        canSeeCurriculum ? resourcesRef.get() : canSeeMemberResources ? resourcesRef.where('type', '==', 'memberResource').get() : null,
      ]);
      const byId = new Map(families.flatMap(doc => doc.exists ? [[doc.id, doc.data()!] as const] : []));
      const groups = groupRecords.map(({ id, data }) => {
        const households = (Array.isArray(data.familyUnitIds) ? data.familyUnitIds : []).flatMap((familyId: string) => {
          const family = byId.get(familyId);
          if (!family || family.active === false) return [];
          const members = Array.isArray(family.members) ? getActiveHouseholdMembers(family.members.filter(Boolean)) : [];
          if (family.members?.length && !members.length) return [];
          return [{
            name: text(family.householdName),
            members: members.map(person => ({
              name: join(person.firstName, person.lastName).replace(' · ', ' '),
              ...(canSeeContacts && { phone: text(person.phoneNumber || person.phone) }),
            })),
          }];
        });
        return {
          id, households,
          title: text(data.name),
          detail: join(data.meetingDay, data.meetingTime, data.meetingLocation),
          body: join(data.leaderName, data.description),
          leaderName: text(data.leaderName),
          meetingDay: text(data.meetingDay),
          meetingTime: text(data.meetingTime),
          meetingLocation: text(data.meetingLocation),
          description: text(data.description),
        };
      }).sort((a, b) => a.title.localeCompare(b.title));
      const files = resources?.docs.flatMap(doc => {
        const data = doc.data();
        if ((data.type !== 'curriculum' || !canSeeCurriculum)
          && (data.type !== 'memberResource' || !canSeeMemberResources)) return [];
        const url = text(data.url);
        return url ? [{
          id: 'resource-' + doc.id,
          title: text(data.title || data.fileName) || 'Life Group resource',
          detail: data.type === 'curriculum' ? 'Leader curriculum' : 'Member resource',
          resourceType: data.type,
          url,
        }] : [];
      }) ?? [];
      return [...files, ...groups];
    }
    case 'directory': {
      const snapshot = await db.collection('members').get();
      return snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          title: [text(data.firstName), text(data.lastName)].filter(Boolean).join(' '),
          detail: text(data.email),
          phone: text(data.phoneNumber),
          address: text(data.address),
          photoURL: text(data.photoURL),
          family: Array.isArray(data.familyMembers) ? data.familyMembers.filter(Boolean).map(person => ({
            name: join(person.firstName, person.lastName).replace(' · ', ' '),
            relationship: text(person.relationship),
            birthday: text(person.birthday),
          })) : [],
        };
      }).sort((a, b) => a.title.localeCompare(b.title));
    }
    default: return null;
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ section: string }> }) {
  try {
    const member = await requireApprovedMember(request);
    const { section } = await params;
    if (section === 'directory' && !getRoleCapabilities(member).canAccessDirectory) {
      return NextResponse.json({ error: 'Directory access requires permission.' }, { status: 403 });
    }
    if (section === 'calendar') {
      const query = new URL(request.url).searchParams;
      const from = query.get('from');
      const to = query.get('to');
      const summary = query.get('summary') === '1';
      if ((from !== null || to !== null || summary) && (!from || !to || !isCalendarRange(from, to))) {
        return NextResponse.json({ error: 'Choose a calendar range of one year or less.' }, { status: 400 });
      }
      const range = from && to ? { from, to } : undefined;
      const items = await calendar(getAdminDb(), query.get('month'), range);
      const headers = { 'Cache-Control': 'private, no-store' };
      if (summary && range) {
        const days: Record<string, number> = {};
        for (const item of items) {
          for (const day of occurrenceDays(item, range)) days[day] = (days[day] ?? 0) + 1;
        }
        return NextResponse.json({ days, range }, { headers });
      }
      return NextResponse.json({ items, range }, { headers });
    }
    const items = await list(getAdminDb(), section, member);
    if (!items) return NextResponse.json({ error: 'Page not found.' }, { status: 404 });
    const photoUpload = section === 'directory' && process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
      && process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET ? {
        cloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
        preset: process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
      } : undefined;
    return NextResponse.json({ items, photoUpload }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof RequestAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Mobile member content failed to load:', error);
    return NextResponse.json({ error: 'We couldn’t load this section of the Hub.' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ section: string }> }) {
  try {
    const member = await requireApprovedMember(request);
    if ((await params).section !== 'directory') return NextResponse.json({ error: 'Page not found.' }, { status: 404 });
    if (!getRoleCapabilities(member).canAccessDirectory) {
      return NextResponse.json({ error: 'Directory access requires permission.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const requestId = text(body?.requestId);
    const firstName = text(body?.firstName).trim().slice(0, 100);
    const lastName = text(body?.lastName).trim().slice(0, 100);
    const email = text(body?.email).trim().slice(0, 254);
    if (!/^[A-Za-z0-9]{20}$/.test(requestId) || !firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Enter your name and a valid email address.' }, { status: 400 });
    }
    const photoURL = text(body?.photoURL);
    if (photoURL) {
      const photo = URL.canParse(photoURL) ? new URL(photoURL) : undefined;
      const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
      if (!cloud || photo?.origin !== 'https://res.cloudinary.com' || !photo.pathname.startsWith('/' + cloud + '/image/upload/')) {
        return NextResponse.json({ error: 'Choose a photo to upload through the Hub.' }, { status: 400 });
      }
    }
    const familyMembers = Array.isArray(body.familyMembers) ? body.familyMembers.slice(0, 30).flatMap((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return [];
      const person = entry as Record<string, unknown>;
      const firstName = text(person.firstName).trim().slice(0, 100);
      const lastName = text(person.lastName).trim().slice(0, 100);
      return firstName && lastName ? [{
        firstName,
        lastName,
        relationship: text(person.relationship).trim().slice(0, 100),
        birthday: text(person.birthday).slice(0, 10),
      }] : [];
    }) : [];
    const db = getAdminDb();
    const submission = db.collection('directorySubmissions').doc(requestId);
    const accepted = await db.runTransaction(async transaction => {
      const existing = await transaction.get(submission);
      if (existing.exists) return existing.data()?.submittedBy === member.uid;
      transaction.create(submission, {
        firstName, lastName, email, photoURL, familyMembers,
        phoneNumber: text(body.phoneNumber).trim().slice(0, 60),
        address: text(body.address).trim().slice(0, 400),
        anniversary: text(body.anniversary).slice(0, 10),
        submittedBy: member.uid,
        submittedAt: Timestamp.now(),
        status: 'pending',
      });
      return true;
    });
    return accepted ? NextResponse.json({ success: true })
      : NextResponse.json({ error: 'Start a new directory submission.' }, { status: 409 });
  } catch (error) {
    if (error instanceof RequestAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Directory submission failed:', error);
    return NextResponse.json({ error: 'We couldn’t submit your directory details.' }, { status: 500 });
  }
}
