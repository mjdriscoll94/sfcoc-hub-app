import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  add: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  list: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      add: store.add,
      orderBy: () => ({ get: store.list }),
      doc: () => ({ update: store.update, delete: store.remove }),
    }),
  }),
}));
vi.mock('@/lib/auth/requestAuthorization', () => {
  class RequestAuthorizationError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return {
    RequestAuthorizationError,
    requireAdministrator: async (request: Request) => {
      if (!request.headers.has('authorization')) throw new RequestAuthorizationError('Sign in required.', 401);
      if (request.headers.get('authorization') !== 'Bearer simulated-admin') {
        throw new RequestAuthorizationError('Administrator access is required.', 403);
      }
    },
  };
});

import { GET, POST } from '@/app/api/family-resources/route';
import { DELETE, PATCH } from '@/app/api/family-resources/[id]/route';

const example = {
  title: 'Family devotional',
  description: 'Read together at home.',
  category: 'devotional',
  url: 'https://example.com/devo.pdf',
};
const context = { params: Promise.resolve({ id: 'sample-id' }) };

function request(method: string, authorization?: string, body: unknown = example) {
  return new Request('https://hub.example/api/family-resources', {
    method,
    headers: authorization ? { authorization } : undefined,
    body: method === 'DELETE' ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  store.add.mockResolvedValue({ id: 'sample-id' });
});

describe('shared Family Resources API', () => {
  it('lists public entries using only the resource fields', async () => {
    store.list.mockResolvedValue({ docs: [{ id: 'sample-id', data: () => ({ ...example, createdAt: 25 }) }] });
    expect(await (await GET()).json()).toEqual({ items: [{ ...example, id: 'sample-id' }] });
  });

  it('rejects anonymous and non-admin writes before calling Firestore', async () => {
    expect((await POST(request('POST'))).status).toBe(401);
    expect((await PATCH(request('PATCH', 'Bearer simulated-member'), context)).status).toBe(403);
    expect((await DELETE(request('DELETE', 'Bearer simulated-member'), context)).status).toBe(403);
    expect(store.add).not.toHaveBeenCalled();
    expect(store.update).not.toHaveBeenCalled();
    expect(store.remove).not.toHaveBeenCalled();
  });

  it.each(['javascript:alert(1)', 'https://name:password@example.com/devo.pdf', 'http://example.com/devo.pdf'])(
    'rejects an unsafe resource URL %s',
    async url => {
      expect((await POST(request('POST', 'Bearer simulated-admin', { ...example, url }))).status).toBe(400);
      expect(store.add).not.toHaveBeenCalled();
    },
  );

  it('lets an administrator publish, update, and remove library entries', async () => {
    const created = await POST(request('POST', 'Bearer simulated-admin'));
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ item: { ...example, id: 'sample-id' } });
    const edited = { ...example, category: 'podcast', url: 'https://example.com/episode' };
    expect((await PATCH(request('PATCH', 'Bearer simulated-admin', edited), context)).status).toBe(200);
    expect(store.update).toHaveBeenCalledWith(edited);
    expect((await DELETE(request('DELETE', 'Bearer simulated-admin'), context)).status).toBe(204);
    expect(store.remove).toHaveBeenCalledOnce();
  });
});
