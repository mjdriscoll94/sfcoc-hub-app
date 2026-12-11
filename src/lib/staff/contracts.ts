export const announcementTypes = ['General', 'KFC', 'Weekly', 'Young Adult', 'Youth'] as const;

export type AttendanceEntry = {
  count: number | null;
  exemption: string;
  notes: string;
  wantedMoreInformation: boolean;
  hasBeenContacted: boolean;
  contactedBy: string;
};
export type AttendanceHousehold = {
  id: string;
  name: string;
  members: string[];
  visitor: boolean;
  longTermExempt: boolean;
  entry: AttendanceEntry;
};
export type AttendanceDay = { households: AttendanceHousehold[] };
export type AttendanceChange = { id: string; before: AttendanceEntry; after: AttendanceEntry };
export const blankAttendance: AttendanceEntry = {
  count: null, exemption: '', notes: '', wantedMoreInformation: false, hasBeenContacted: false, contactedBy: '',
};

export type StaffLifeGroup = {
  id: string;
  name: string;
  households: { id: string; name: string; leadsGroup: boolean }[];
};

export const emailAudiences = [
  { id: 'all', label: 'All approved members' },
  { id: 'announcements', label: 'Announcement subscribers' },
  { id: 'events', label: 'Event subscribers' },
  { id: 'newsletter', label: 'Newsletter subscribers' },
] as const;
export type EmailAudience = typeof emailAudiences[number]['id'] | 'list';
export type EmailDelivery = { status: 'sending' | 'sent' | 'incomplete'; sent: number; total: number };

export const recurrenceTypes = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const;
export type CalendarEditScope = 'event' | 'future' | 'series';
export type StaffEventFields = {
  title: string;
  description: string;
  location: string;
  categoryId: string;
  startDay: string;
  endDay: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  repeat: typeof recurrenceTypes[number];
  interval: number;
  until: string;
  weekdays: number[];
  monthlyMode: 'sameDay' | 'nthWeekday';
  nth: number;
  weekday: number;
};
export type StaffEvent = {
  id: string;
  day: string;
  version: number;
  fields: StaffEventFields;
  series: StaffEventFields | null;
};
