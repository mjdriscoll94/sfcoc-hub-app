import { describe, expect, it } from 'vitest';
import { defaultEmailSubscriptions, readEmailSubscriptions } from '@/lib/utils/emailPreferences';

describe('Hub email defaults', () => {
  it('enables every optional email category when no preference has been stored', () => {
    expect(readEmailSubscriptions()).toEqual(defaultEmailSubscriptions);
    expect(Object.values(defaultEmailSubscriptions)).not.toContain(false);
  });

  it('preserves an off choice while defaulting new categories on', () => {
    expect(readEmailSubscriptions({ emailSubscriptions: { announcements: false, newsletter: false } }))
      .toEqual({ ...defaultEmailSubscriptions, announcements: false, newsletter: false });
  });

  it('keeps a global unsubscribe off across all categories, including followed updates', () => {
    const subscriptions = readEmailSubscriptions({
      emailSubscriptions: { announcements: true, followedPrayerRequests: true },
      emailGloballyUnsubscribed: true,
    });
    expect(Object.values(subscriptions)).not.toContain(true);
  });
});
