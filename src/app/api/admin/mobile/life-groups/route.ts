import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase/admin';
import type { StaffLifeGroup } from '@/lib/staff/contracts';
import { documentId, requireStaff, StaffError, staffBody, staffFailure, staffResponse } from '@/lib/staff/server';

const roster = (data: FirebaseFirestore.DocumentData) =>
  Array.isArray(data.familyUnitIds) ? data.familyUnitIds.filter(documentId) : [];

const leads = (data: FirebaseFirestore.DocumentData, id: string) =>
  data.leaderHouseholdId === id || (typeof data.leaderId === 'string' && data.leaderId.startsWith(id + '|'));

export async function GET(request: Request) {
  try {
    await requireStaff(request, 'canManageLifeGroups');
    const db = getAdminDb();
    const [groups, households] = await Promise.all([
      db.collection('lifeGroups').get(), db.collection('attendanceHouseholds').get(),
    ]);
    const names = new Map(households.docs.map(doc => [doc.id, String(doc.get('householdName') || 'Unnamed household')]));
    const items: StaffLifeGroup[] = groups.docs.flatMap(doc => {
      const data = doc.data();
      if (data.isActive === false) return [];
      return [{
        id: doc.id,
        name: String(data.name || 'Unnamed Life Group'),
        households: roster(data).map((id: string) => ({ id, name: names.get(id) ?? 'Unnamed household', leadsGroup: leads(data, id) }))
          .sort((a: StaffLifeGroup['households'][number], b: StaffLifeGroup['households'][number]) => a.name.localeCompare(b.name)),
      }];
    });
    return staffResponse({ items: items.sort((a, b) => a.name.localeCompare(b.name)) });
  } catch (error) {
    return staffFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireStaff(request, 'canManageLifeGroups');
    const { householdId, from, to } = await staffBody(request);
    if (!documentId(householdId) || !documentId(from) || !documentId(to) || from === to) {
      throw new StaffError('Choose a household and a different destination group.');
    }

    const db = getAdminDb();
    const groups = db.collection('lifeGroups');
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(groups);
      const source = snapshot.docs.find(doc => doc.id === from);
      const destination = snapshot.docs.find(doc => doc.id === to);
      if (!source || !destination || source.get('isActive') === false || destination.get('isActive') === false) {
        throw new StaffError('One of these groups is no longer active.', 409);
      }
      const memberships = snapshot.docs.filter(doc => roster(doc.data()).includes(householdId));
      if (memberships.length === 1 && memberships[0].id === to) return;
      if (memberships.length !== 1 || memberships[0].id !== from) {
        throw new StaffError('This roster changed. Reload the groups before moving this household.', 409);
      }
      if (leads(source.data(), householdId)) {
        throw new StaffError('Assign a different leader to the current group on the website before moving this household.', 409);
      }
      transaction.update(source.ref, { familyUnitIds: FieldValue.arrayRemove(householdId), updatedAt: FieldValue.serverTimestamp() });
      transaction.update(destination.ref, { familyUnitIds: FieldValue.arrayUnion(householdId), updatedAt: FieldValue.serverTimestamp() });
    });
    return staffResponse({ success: true });
  } catch (error) {
    return staffFailure(error);
  }
}
