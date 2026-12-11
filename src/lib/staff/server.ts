import { NextResponse } from 'next/server';
import { RequestAuthorizationError, requireApprovedMember } from '@/lib/auth/requestAuthorization';
import { getRoleCapabilities } from '@/types/roles';

export class StaffError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const staffResponse = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export function staffFailure(error: unknown) {
  if (error instanceof StaffError || error instanceof RequestAuthorizationError) {
    return staffResponse({ error: error.message }, error.status);
  }
  console.error('Staff tool request failed:', error);
  return staffResponse({ error: 'The Hub couldn’t complete that request. Please try again.' }, 500);
}

export async function requireStaff(
  request: Request,
  capability: keyof ReturnType<typeof getRoleCapabilities> | 'calendar'
) {
  const profile = await requireApprovedMember(request);
  const caps = getRoleCapabilities({ ...profile, isAdmin: profile.isAdmin || profile.role === 'admin' });
  const allowed = capability === 'calendar'
    ? caps.isAdmin || caps.canManageVolunteerOpportunities || caps.canAssignServiceRoles
    : caps[capability];
  if (!allowed) throw new RequestAuthorizationError('Your role does not have access to this tool.', 403);
  return profile;
}

export function documentId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    && value !== '.' && value !== '..' && !/[\/\s]/.test(value);
}

export function readText(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

export async function staffBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new StaffError('Enter valid details.');
  return body;
}
