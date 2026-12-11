import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  role: 'admin',
  addresses: ['a@example.com', 'b@example.com'],
  deliveries: vi.fn(),
  after: vi.fn(),
  reads: vi.fn(),
  jobUpdate: vi.fn(),
  suppressed: new Set<string>(),
  suppressAfterPreview: '',
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/email/broadcastEmail', () => ({
  createUnsubscribeUrl: (address: string) => 'https://hub.example/unsubscribe/' + address,
  unsubscribeHeaders: (url: string) => ({ 'List-Unsubscribe': '<' + url + '>' }),
}));
vi.mock('next/server', async original => ({
  ...await original<typeof import('next/server')>(),
  after: state.after,
}));
vi.mock('@/lib/auth/requestAuthorization', () => ({
  requireApprovedMember: async () => ({ uid: 'tester', role: state.role, isAdmin: state.role === 'admin' }),
  RequestAuthorizationError: class extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  },
}));
vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ exists: false }), update: async (fields: object) => state.jobUpdate(fields) }),
      where: () => ({
        get: async () => {
          state.reads();
          return { docs: state.addresses.map(email => ({ data: () => ({ email }) })) };
        },
      }),
    }),
    runTransaction: async (action: (transaction: object) => Promise<unknown>) => action({
      get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
      create: vi.fn(),
    }),
  }),
}));
vi.mock('@/lib/email/config', () => ({
  getEmailFromInformationHub: () => 'church@example.com',
  transporter: { sendMail: state.deliveries },
}));
vi.mock('@/lib/email/unsubscribeStore', () => ({
  filterSuppressedEmailAddresses: async (_db: unknown, addresses: string[]) => {
    const emails = addresses.filter(address => !state.suppressed.has(address));
    if (addresses.length > 1 && state.suppressAfterPreview) state.suppressed.add(state.suppressAfterPreview);
    return { emails, suppressedCount: addresses.length - emails.length };
  },
}));

import { GET, POST } from '../../app/api/admin/mobile/email/route';
import { POST as sendWebEmail } from '../../app/api/admin/send-email/route';

const url = 'https://hub.example/api/admin/mobile/email';

beforeEach(() => {
  state.role = 'admin';
  state.addresses = ['a@example.com', 'b@example.com'];
  state.suppressed = new Set(['opted-out@example.com']);
  state.suppressAfterPreview = '';
  vi.resetAllMocks();
});

describe('mobile email confirmation', () => {
  it('keeps mobile broadcasts admin-only even for staff who can use other tools', async () => {
    state.role = 'organizer';
    expect((await GET(new Request(url + '?audience=all'))).status).toBe(403);
    expect(state.reads).not.toHaveBeenCalled();
  });

  it('requires a newly approved preview when the eligible audience changes', async () => {
    state.addresses.push('opted-out@example.com');
    const preview = await (await GET(new Request(url + '?audience=all'))).json();
    expect(preview.count).toBe(2);
    expect(preview.suppressedCount).toBe(1);
    state.addresses = ['a@example.com', 'new@example.com'];
    const form = new FormData();
    form.set('id', '12345678901234567890');
    form.set('action', 'send');
    form.set('subject', 'Staff test');
    form.set('content', 'Preview only');
    form.set('audience', 'all');
    form.set('revision', preview.revision);
    expect((await POST(new Request(url, { method: 'POST', body: form }))).status).toBe(409);
    expect(state.deliveries).not.toHaveBeenCalled();
    expect(state.after).not.toHaveBeenCalled();
  });

  it('reports mobile delivery progress using the same unsubscribe checks as the web', async () => {
    const preview = await (await GET(new Request(url + '?audience=all'))).json();
    state.suppressAfterPreview = 'b@example.com';
    const form = new FormData();
    form.set('id', '12345678901234567890');
    form.set('action', 'send');
    form.set('subject', 'Staff test');
    form.set('content', 'Send with progress');
    form.set('audience', 'all');
    form.set('revision', preview.revision);
    const response = await POST(new Request(url, { method: 'POST', body: form }));
    expect(response.status).toBe(202);
    const [deliver] = state.after.mock.calls[0];
    await deliver();
    expect(state.deliveries).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: 'a@example.com' }));
    expect(state.jobUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ sent: 1, status: 'incomplete' }));
  });

});

function sendWeb(audience = 'all') {
  return sendWebEmail(new Request('https://hub.example/api/admin/send-email', {
    method: 'POST',
    body: JSON.stringify({ subject: 'Church update', content: 'News <with details>', audience }),
  }));
}

describe('shared web and mobile broadcast rules', () => {
  it('lets a service organizer send on the web and honors an unsubscribe after recipient selection', async () => {
    state.role = 'organizer';
    state.suppressAfterPreview = 'b@example.com';
    const response = await sendWeb();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, recipientCount: 1, suppressedCount: 1 });
    expect(state.deliveries).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      to: 'a@example.com',
      html: expect.stringContaining('News &lt;with details&gt;'),
      headers: { 'List-Unsubscribe': '<https://hub.example/unsubscribe/a@example.com>' },
    }));
  });

  it('does not send to all members when the saved list selection is missing', async () => {
    expect((await sendWeb('list')).status).toBe(400);
    expect(state.reads).not.toHaveBeenCalled();
    expect(state.deliveries).not.toHaveBeenCalled();
  });
});
