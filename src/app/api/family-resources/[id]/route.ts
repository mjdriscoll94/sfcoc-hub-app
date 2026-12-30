import { NextResponse } from 'next/server';
import { requireAdministrator } from '@/lib/auth/requestAuthorization';
import { familyResources, familyResourcesError, readFamilyResource } from '@/lib/familyResources/server';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    await requireAdministrator(request);
    const { id } = await params;
    const resource = await readFamilyResource(request);
    await familyResources().doc(id).update(resource);
    return NextResponse.json({ item: { ...resource, id } });
  } catch (error) {
    return familyResourcesError(error, 'We couldn’t save the resource.');
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    await requireAdministrator(request);
    const { id } = await params;
    await familyResources().doc(id).delete();
    return new Response(null, { status: 204 });
  } catch (error) {
    return familyResourcesError(error, 'We couldn’t remove the resource.');
  }
}
