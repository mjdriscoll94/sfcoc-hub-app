import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAdministrator } from '@/lib/auth/requestAuthorization';
import { parseFamilyResource } from '@/lib/familyResources/input';
import { familyResources, familyResourcesError, readFamilyResource } from '@/lib/familyResources/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const snapshot = await familyResources().orderBy('createdAt', 'desc').get();
    const items = snapshot.docs.map(document => ({
      ...parseFamilyResource(document.data()),
      id: document.id,
    }));
    return NextResponse.json({ items });
  } catch (error) {
    console.error('Family Resources listing error:', error);
    return NextResponse.json({ error: 'We couldn’t load Family Resources.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requireAdministrator(request);
    const resource = await readFamilyResource(request);
    const reference = await familyResources().add({ ...resource, createdAt: FieldValue.serverTimestamp() });
    return NextResponse.json({ item: { ...resource, id: reference.id } }, { status: 201 });
  } catch (error) {
    return familyResourcesError(error, 'We couldn’t add the resource.');
  }
}
