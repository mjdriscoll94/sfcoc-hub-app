import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  approved: true,
  role: 'member',
  uid: 'member',
  reads: 0,
}));

vi.mock('@/lib/auth/requestAuthorization', () => {
  class RequestAuthorizationError extends Error {
    readonly status = 403;
  }
  return {
    RequestAuthorizationError,
    requireApprovedMember: async () => {
      if (!state.approved) throw new RequestAuthorizationError('Member access is not approved.');
      return { uid: state.uid, role: state.role, isAdmin: false };
    },
  };
});
vi.mock('@/lib/dashboard/latestMedia', () => ({ loadPublicYouTubeUploads: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => {
    const docs = (records: Record<string, Record<string, unknown>>) =>
      Object.entries(records).map(([id, data]) => ({ id, data: () => data }));
    const collections = {
      lifeGroups: docs({
        active: { name: 'Sunday Group', isActive: true, leaderId: 'leader', leaderName: 'Taylor',
          meetingDay: 'Sunday', meetingTime: '6 PM', meetingLocation: 'Fellowship hall', familyUnitIds: ['family'] },
        inactive: { name: 'Old Group', isActive: false },
      }),
      lifeGroupResources: docs({
        guide: { title: 'Discussion guide', type: 'memberResource', url: 'https://example.com/guide.pdf' },
        leader: { title: 'Leader guide', type: 'curriculum', url: 'https://example.com/leader.pdf' },
      }),
    };
    return {
      collection: (name: keyof typeof collections | 'attendanceHouseholds') => ({
        doc: (id: string) => id,
        get: async () => ({ docs: collections[name as keyof typeof collections] }),
        where: (field: string, _operator: string, value: unknown) => ({
          get: async () => {
            state.reads++;
            return { docs: collections[name as keyof typeof collections].filter(doc => doc.data()[field] === value) };
          },
        }),
      }),
      getAll: async () => [{ id: 'family', exists: true, data: () => ({
        householdName: 'Example household',
        members: [{ firstName: 'Sample', lastName: 'Member', phoneNumber: '555-0100' }],
      }) }],
    };
  },
}));

import { GET } from '../../app/api/member/mobile/[section]/route';

const getLifeGroups = () => GET(new Request('https://hub.example/api/member/mobile/life-groups'), {
  params: Promise.resolve({ section: 'life-groups' }),
});

beforeEach(() => Object.assign(state, { approved: true, role: 'member', uid: 'member', reads: 0 }));

describe('mobile Life Groups', () => {
  it('blocks unapproved accounts before reading groups', async () => {
    state.approved = false;
    expect((await getLifeGroups()).status).toBe(403);
    expect(state.reads).toBe(0);
  });

  it('returns active group details and member resources without private contacts or leader curriculum', async () => {
    const response = await getLifeGroups();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const { items } = await response.json();
    expect(items.map((item: { id: string }) => item.id)).toEqual(['resource-guide', 'active']);
    expect(items[1]).toMatchObject({ leaderName: 'Taylor', meetingDay: 'Sunday',
      meetingTime: '6 PM', meetingLocation: 'Fellowship hall' });
    expect(items[1].households[0].members).toEqual([{ name: 'Sample Member' }]);
  });

  it('shows contacts and leader curriculum to the assigned leader', async () => {
    state.uid = 'leader';
    const { items } = await (await getLifeGroups()).json();
    expect(items[1]).toMatchObject({ id: 'resource-leader', resourceType: 'curriculum' });
    expect(items[2].households[0].members).toEqual([{ name: 'Sample Member', phone: '555-0100' }]);
  });
});
