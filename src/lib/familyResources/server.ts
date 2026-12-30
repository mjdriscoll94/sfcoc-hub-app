import 'server-only';
import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase/admin';
import { RequestAuthorizationError } from '@/lib/auth/requestAuthorization';
import { FamilyResourceInputError, parseFamilyResource } from './input';

export function familyResources() {
  return getAdminDb().collection('familyResources');
}

export async function readFamilyResource(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (body === null) throw new FamilyResourceInputError('Send a valid resource.');
  return parseFamilyResource(body);
}

export function familyResourcesError(error: unknown, message: string) {
  if (error instanceof RequestAuthorizationError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof FamilyResourceInputError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 5) {
    return NextResponse.json({ error: 'This resource is no longer available.' }, { status: 404 });
  }
  console.error('Family Resources API error:', error);
  return NextResponse.json({ error: message }, { status: 500 });
}
