import { beforeEach, describe, expect, it, vi } from 'vitest';

type RecordData = Record<string, unknown>;

const state = vi.hoisted(() => ({
  role: 'admin',
  data: new Map<string, RecordData>(),
  read: vi.fn(),
  notifications: [] as Array<() => Promise<unknown>>,
  accountEmail: vi.fn(async () => {}),
  prayerEmail: vi.fn(async () => {}),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/server', async importOriginal => ({
  ...await importOriginal<typeof import('next/server')>(),
  after: (callback: () => Promise<unknown>) => state.notifications.push(callback),
}));
vi.mock('@/lib/auth/requestAuthorization', () => {
  class RequestAuthorizationError extends Error {
    constructor(message: string, readonly status: 401 | 403) { super(message); }
  }
  return {
    RequestAuthorizationError,
    requireApprovedMember: async () => ({ uid: 'reviewer', role: state.role, isAdmin: state.role === 'admin' }),
  };
});
vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => `${name}/${id}`,
      where: (field: string, _operator: string, value: unknown) => ({
        get: async () => ({
          docs: Array.from(state.data).flatMap(([key, data]) => key.startsWith(name + '/') && data[field] === value
            ? [{ id: key.split('/')[1], data: () => data }]
            : []),
        }),
      }),
    }),
    runTransaction: async (action: (transaction: unknown) => Promise<unknown>) => action({
      get: async (key: string) => { state.read(key); return { data: () => state.data.get(key) }; },
      update: (key: string, updates: RecordData) => state.data.set(key, { ...state.data.get(key), ...updates }),
      delete: (key: string) => state.data.delete(key),
    }),
  }),
}));
vi.mock('@/lib/email/accountStatusEmail', () => ({ sendAccountStatusEmail: state.accountEmail }));
vi.mock('@/lib/prayer/email', () => ({ sendUrgentPrayerApprovalEmail: state.prayerEmail }));

import { GET, POST } from '../../app/api/admin/mobile/reviews/[queue]/route';

const url = 'https://hub.example/api/admin/mobile/reviews';
const context = (queue: string) => ({ params: Promise.resolve({ queue }) });
const review = (queue: string, body: RecordData) => POST(
  new Request(`${url}/${queue}`, { method: 'POST', body: JSON.stringify(body) }), context(queue),
);

beforeEach(() => {
  state.role = 'admin';
  state.data.clear();
  state.notifications.length = 0;
  vi.clearAllMocks();
});

describe('mobile staff reviews', () => {
  it('blocks members from reading the queues or changing decisions', async () => {
    state.role = 'member';
    expect((await GET(new Request(url), context('members'))).status).toBe(403);
    expect((await review('members', { id: 'member', status: 'approved' })).status).toBe(403);
    expect(state.read).not.toHaveBeenCalled();
  });

  it('lets a service organizer review volunteer proposals only', async () => {
    state.role = 'organizer';
    expect((await GET(new Request(url), context('volunteer'))).status).toBe(200);
    expect((await GET(new Request(url), context('members'))).status).toBe(403);
    expect((await GET(new Request(url), context('prayer'))).status).toBe(403);
  });

  it('returns only pending records and only fields needed for the review', async () => {
    state.data.set('users/first', { approvalStatus: 'pending', displayName: 'First', email: 'first@example.com',
      createdAt: 100, internalNote: 'Private staff note' });
    state.data.set('users/last', { approvalStatus: 'pending', displayName: 'Last', createdAt: 300 });
    state.data.set('users/approved', { approvalStatus: 'approved', createdAt: 900 });
    const response = await GET(new Request(url), context('members'));
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect((await response.json()).items).toEqual([
      { id: 'last', title: 'Last', detail: '', createdAt: 300 },
      { id: 'first', title: 'First', detail: 'first@example.com', createdAt: 100 },
    ]);
  });

  it('records an account decision once and sends its existing email notification once', async () => {
    state.data.set('users/member', { approvalStatus: 'pending', email: 'member@example.com', displayName: 'Member' });
    const body = { id: 'member', status: 'approved' };
    expect(await (await review('members', body)).json()).toEqual({ changed: true });
    expect(await (await review('members', body)).json()).toEqual({ changed: false });
    expect(state.data.get('users/member')?.approvalStatus).toBe('approved');
    await Promise.all(state.notifications.map(notify => notify()));
    expect(state.accountEmail).toHaveBeenCalledExactlyOnceWith('member@example.com', 'Member', 'approved');
  });

  it('does not send urgent emails for staff-only posts or praise reports', async () => {
    state.data.set('prayerPraise/private', { approvalStatus: 'pending', type: 'prayer', isAdminOnly: true });
    state.data.set('prayerPraise/praise', { approvalStatus: 'pending', type: 'praise' });
    state.data.set('prayerPraise/public', { approvalStatus: 'pending', type: 'prayer', title: 'Example', description: 'Test' });
    for (const id of ['private', 'praise', 'public']) {
      expect((await review('prayer', { id, status: 'approved', priority: 'Urgent' })).status).toBe(200);
    }
    expect(state.data.get('prayerPraise/private')).toMatchObject({ isAdminOnly: true, priority: 'Batched', isSent: false });
    expect(state.data.get('prayerPraise/praise')).toMatchObject({ priority: 'Batched', isSent: false });
    expect(state.data.get('prayerPraise/public')).toMatchObject({ priority: 'Urgent', isSent: true });
    await Promise.all(state.notifications.map(notify => notify()));
    expect(state.prayerEmail).toHaveBeenCalledTimes(1);
    expect(state.prayerEmail.mock.calls[0]?.slice(1)).toEqual(['public', 'Example', 'Test']);
  });

  it('removes a rejected pending volunteer proposal but leaves published opportunities alone', async () => {
    state.data.set('volunteerOpportunities/pending', { approvalStatus: 'pending' });
    state.data.set('volunteerOpportunities/published', { approvalStatus: 'approved' });
    expect(await (await review('volunteer', { id: 'pending', status: 'rejected' })).json()).toEqual({ changed: true });
    expect(await (await review('volunteer', { id: 'published', status: 'rejected' })).json()).toEqual({ changed: false });
    expect(state.data.has('volunteerOpportunities/pending')).toBe(false);
    expect(state.data.has('volunteerOpportunities/published')).toBe(true);
  });
});
