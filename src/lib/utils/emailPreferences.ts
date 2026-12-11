export const defaultEmailSubscriptions = {
  announcements: true,
  events: true,
  newsletter: true,
  prayerRequests: true,
  praiseReports: true,
  followedPrayerRequests: true,
};

export type EmailSubscriptions = typeof defaultEmailSubscriptions;

export function readEmailSubscriptions(profile?: {
  emailSubscriptions?: Partial<EmailSubscriptions>;
  emailGloballyUnsubscribed?: boolean;
}): EmailSubscriptions {
  const enabled = profile?.emailGloballyUnsubscribed !== true;
  const saved = profile?.emailSubscriptions;
  return {
    announcements: enabled && saved?.announcements !== false,
    events: enabled && saved?.events !== false,
    newsletter: enabled && saved?.newsletter !== false,
    prayerRequests: enabled && saved?.prayerRequests !== false,
    praiseReports: enabled && saved?.praiseReports !== false,
    followedPrayerRequests: enabled && saved?.followedPrayerRequests !== false,
  };
}
