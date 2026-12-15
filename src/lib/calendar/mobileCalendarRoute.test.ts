import { Timestamp } from 'firebase-admin/firestore';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  approved: true,
  reads: 0,
  events: [] as { id: string; data: () => Record<string, unknown> }[],
}));

vi.mock('@/lib/auth/requestAuthorization', () => {
  class RequestAuthorizationError extends Error {
    readonly status = 403;
  }
  return {
    RequestAuthorizationError,
    requireApprovedMember: async () => {
      if (!state.approved) throw new RequestAuthorizationError('Member access is not approved.');
      return { uid: 'member', role: 'member', isAdmin: false };
    },
  };
});
vi.mock('@/lib/dashboard/latestMedia', () => ({ loadPublicYouTubeUploads: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const query = (docs: typeof state.events) => ({
        where: (field: string, op: '==' | '>=' | '<=', condition: unknown) => query(docs.filter(doc => {
          const value = doc.data()[field];
          if (op === '==') return value === condition;
          if (!(value instanceof Timestamp) || !(condition instanceof Timestamp)) return false;
          return op === '>=' ? value.toMillis() >= condition.toMillis() : value.toMillis() <= condition.toMillis();
        })),
        get: async () => {
          state.reads++;
          return { docs };
        },
      });
      return query(state.events);
    },
  }),
}));

import { GET } from '../../app/api/member/mobile/[section]/route';
import { calendarRange } from './mobileCalendar';

function handle(query: string) {
  return GET(new Request('https://hub.example/api/member/mobile/calendar?' + query), {
    params: Promise.resolve({ section: 'calendar' }),
  });
}

function event(id: string, start: string, end: string, allDay = false) {
  return { id, data: () => ({
    title: id, description: 'Sample event details', allDay,
    startDate: Timestamp.fromDate(new Date(start)), endDate: Timestamp.fromDate(new Date(end)),
  }) };
}

describe('member calendar API', () => {
  it('protects dated ranges and rejects oversized requests before reading events', async () => {
    state.approved = false;
    state.reads = 0;
    expect((await handle('from=2026-12-01&to=2027-01-01')).status).toBe(403);
    state.approved = true;
    expect((await handle('from=2026-01-01&to=2028-01-01')).status).toBe(400);
    expect(state.reads).toBe(0);
  });

  it('includes overlapping events while rejecting days outside the period', async () => {
    state.events = [
      event('Retreat', '2026-11-27T06:00:00Z', '2026-12-02T05:59:59Z', true),
      event('Evening event', '2026-12-02T01:00:00Z', '2026-12-02T02:00:00Z'),
      event('Outside', '2026-12-03T06:00:00Z', '2026-12-03T07:00:00Z'),
    ];
    const response = await handle('from=2026-12-01&to=2026-12-02');
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.items.map((item: { title: string }) => item.title)).toEqual(['Retreat', 'Evening event']);
    expect(data.items[0].endDateKey).toBe('2026-12-01');
    expect(data.range).toEqual({ from: '2026-12-01', to: '2026-12-02' });
  });

  it('supplies day counts without event descriptions for the year overview', async () => {
    state.events = [
      event('Retreat', '2026-12-05T06:00:00Z', '2026-12-07T05:59:59Z', true),
      event('Sunday evening', '2026-12-07T01:00:00Z', '2026-12-07T02:00:00Z'),
    ];
    const response = await handle('from=2026-01-01&to=2027-01-01&summary=1');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      range: { from: '2026-01-01', to: '2027-01-01' },
      days: { '2026-12-05': 1, '2026-12-06': 2 },
    });
  });

  it('returns a recurring evening event on the final date visible in the app', async () => {
    const study = event('Midweek study', '2026-12-16T01:00:00Z', '2026-12-16T02:00:00Z');
    state.events = [{ ...study, data: () => ({
      ...study.data(), hasRecurrence: true, recurrenceType: 'weekly', calendarTimeZone: 'America/Chicago',
      recurrenceByWeekday: [2], recurrenceExceptions: ['2026-12-22'],
    }) }];
    const range = calendarRange('threeDays', '2026-12-27');
    const result = await handle(new URLSearchParams(range).toString());
    expect(result.status).toBe(200);
    expect((await result.json()).items).toMatchObject([
      { title: 'Midweek study', startDate: Date.parse('2026-12-30T01:00:00Z') },
    ]);
  });
});
