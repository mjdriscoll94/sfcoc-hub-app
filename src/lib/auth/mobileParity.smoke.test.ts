import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  records: new Map<string, Record<string, unknown>>(),
  role: 'member',
  uid: 'member-1',
  authorized: true,
  operations: Promise.resolve(),
}));

vi.mock('@/lib/auth/requestAuthorization', () => {
  class RequestAuthorizationError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return { RequestAuthorizationError, requireApprovedMember: async (request: Request) => {
    if (!state.authorized) throw new RequestAuthorizationError('Member access is not approved.', 403);
    return { uid: request.headers.get('x-test-uid'), displayName: 'Sample member', role: state.role };
  } };
});

vi.mock('server-only', () => ({}));

vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => name + '/' + id }),
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
      const execution = state.operations.then(() => callback({
        get: (key: string) => ({ exists: state.records.has(key), data: () => state.records.get(key) }),
        create: (key: string, data: Record<string, unknown>) => state.records.set(key, data),
        update: (key: string, data: Record<string, unknown>) => {
          state.records.set(key, { ...state.records.get(key), ...data });
        },
      }));
      state.operations = execution.then(() => undefined, () => undefined);
      return execution;
    },
  }),
}));

import { POST as volunteer } from '../../app/api/member/volunteer-opportunities/route';
import { POST as directory } from '../../app/api/member/mobile/[section]/route';

const id = 'a'.repeat(20);
const opportunity = 'volunteerOpportunities/' + id;
const submission = 'directorySubmissions/' + id;
const request = (body: object, uid = state.uid) => new Request('https://hub.example/api', {
  method: 'POST', headers: { 'x-test-uid': uid }, body: JSON.stringify(body),
});
const directoryPost = (body: object) => directory(request(body), { params: Promise.resolve({ section: 'directory' }) });

beforeEach(() => {
  state.records.clear();
  state.uid = 'member-1';
  state.role = 'member';
  state.authorized = true;
});

describe('Member workflows', () => {
  it('enforces access and keeps directory retries idempotent', async () => {
    const details = { requestId: id, firstName: 'Sample', lastName: 'Member', email: 'sample@example.com' };
    state.role = 'user';
    expect((await directoryPost(details)).status).toBe(403);
    state.role = 'member';
    expect((await directoryPost(details)).status).toBe(200);
    expect((await directoryPost(details)).status).toBe(200);
    expect(state.records.size).toBe(1);
    expect(state.records.get(submission)).toMatchObject({ firstName: 'Sample', submittedBy: 'member-1', status: 'pending' });
    state.uid = 'member-2';
    expect((await directoryPost(details)).status).toBe(409);
  });

  it('awards the last volunteer spot only once and reopens it when that member leaves', async () => {
    state.records.set(opportunity, { approvalStatus: 'approved', status: 'open', maxVolunteers: 1, volunteers: [] });
    const responses = await Promise.all([
      volunteer(request({ id, action: 'join' }, 'member-1')),
      volunteer(request({ id, action: 'join' }, 'member-2')),
    ]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    state.uid = responses[0].ok ? 'member-2' : 'member-1';
    expect(state.records.get(opportunity)).toMatchObject({ status: 'closed', currentVolunteers: 1 });
    expect((await volunteer(request({ id, action: 'leave' }))).status).toBe(200);
    expect(state.records.get(opportunity)).toMatchObject({ status: 'closed', currentVolunteers: 1 });
    state.uid = responses[0].ok ? 'member-1' : 'member-2';
    expect((await volunteer(request({ id, action: 'leave' }))).status).toBe(200);
    expect(state.records.get(opportunity)).toMatchObject({ status: 'open', currentVolunteers: 0 });
  });

  it('keeps volunteer submissions pending and blocks unapproved members', async () => {
    const details = {
      action: 'propose', requestId: id, title: 'Sample event', description: 'Help out',
      location: 'Church', contactEmail: 'sample@example.com', dateTime: Date.now() + 60_000, maxVolunteers: 2,
    };
    state.authorized = false;
    expect((await volunteer(request(details))).status).toBe(403);
    state.authorized = true;
    expect((await volunteer(request(details))).status).toBe(200);
    expect((await volunteer(request(details))).status).toBe(200);
    expect(state.records.size).toBe(1);
    expect(state.records.get(opportunity)).toMatchObject({ approvalStatus: 'pending', currentVolunteers: 0 });
    expect((await volunteer(request({ id, action: 'join' }))).status).toBe(404);
  });
});
