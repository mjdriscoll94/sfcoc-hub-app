import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blankAttendance } from '@/lib/staff/contracts';

const state = vi.hoisted(() => ({
  role: 'organizer',
  record: {} as Record<string, unknown>,
  update: vi.fn(),
}));

vi.mock('@/lib/auth/requestAuthorization', () => ({
  requireApprovedMember: async () => ({ uid: 'tester', role: state.role, isAdmin: false }),
  RequestAuthorizationError: class extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  },
}));

vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => name + '/' + id }),
    runTransaction: async (run: (tx: unknown) => Promise<unknown>) => run({
      getAll: async (...refs: string[]) => refs.map(ref => ({
        exists: true,
        data: () => ref.startsWith('attendanceRecords/') ? state.record : { active: true },
      })),
      update: state.update,
    }),
  }),
}));

import { POST } from '../../app/api/admin/mobile/attendance/route';

const post = (changes: unknown) => POST(new Request('https://hub.example/api/admin/mobile/attendance', {
  method: 'POST', body: JSON.stringify({ day: '2026-12-13', changes }),
}));

beforeEach(() => {
  state.role = 'organizer';
  state.record = {};
  state.update.mockClear();
});

describe('mobile staff attendance saves', () => {
  it('keeps zero different from unmarked and preserves unedited counts', async () => {
    state.record = { counts: { other: 4 } };
    const first = { id: 'selected', before: blankAttendance, after: { ...blankAttendance, count: 0 } };
    expect(await (await post([first])).json()).toEqual({ conflicts: [] });
    expect(state.update.mock.calls[0][1].counts).toEqual({ selected: 0, other: 4 });
    state.record = { counts: { selected: 0, other: 4 } };
    await post([{ id: 'selected', before: first.after, after: blankAttendance }]);
    expect(state.update.mock.calls[1][1].counts).toEqual({ other: 4 });
  });

  it('checks all changed household entries before writing any draft counts', async () => {
    state.record = { counts: { selected: 3 } };
    const proposed = { ...blankAttendance, count: 2 };
    const reply = await post([
      { id: 'selected', before: blankAttendance, after: proposed },
      { id: 'other', before: blankAttendance, after: proposed },
    ]);
    expect(await reply.json()).toEqual({ conflicts: [{ id: 'selected', entry: { ...blankAttendance, count: 3 } }] });
    expect(state.update).not.toHaveBeenCalled();
  });

  it('does not let a member submit staff attendance', async () => {
    state.role = 'member';
    expect((await post([])).status).toBe(403);
    expect(state.update).not.toHaveBeenCalled();
  });
});
