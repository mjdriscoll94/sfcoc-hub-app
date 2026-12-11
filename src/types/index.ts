import { User as FirebaseUser } from 'firebase/auth';
import { UserRole } from './roles';

export type User = FirebaseUser;

export interface UserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string;
  role: UserRole;
  isAdmin: boolean;
  notificationsEnabled: boolean;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  createdAt: Date;
  updatedAt: Date;
  disabled?: boolean;
  accountDeletionRequestedAt?: Date;
  customClaims?: { admin: boolean };
  emailSubscriptions: {
    announcements: boolean;
    events: boolean;
    newsletter: boolean;
    prayerRequests?: boolean;
    praiseReports?: boolean;
    followedPrayerRequests?: boolean;
  };
  /** True after the member uses the global unsubscribe link in an email. */
  emailGloballyUnsubscribed?: boolean;
  emailUnsubscribedAt?: Date;
  /** Set to true after user completes or dismisses the onboarding tour (e.g. on first login). */
  hasSeenOnboardingTour?: boolean;
}

export type Quarter = 'Fall' | 'Winter' | 'Spring' | 'Summer';
export type ClassType = 'Sunday' | 'Wednesday' | 'Decorators';
export type AgeGroup = 'Cradle Roll' | 'Toddlers' | 'Elementary A' | 'Elementary B' | 'Middle School' | 'High School' | 'Decorators';

export interface TeacherAssignment {
  id: string;
  classType: ClassType;
  ageGroup: AgeGroup;
  quarter: Quarter;
  teacherName: string;
  isHelper?: boolean;
  isSecondChoice?: boolean;
  notes?: string;
  assignedBy: string;
  assignedAt: Date;
  updatedAt: Date;
}

export interface TeachingSchedule {
  id: string;
  schoolYear: string; // e.g., "2025-2026"
  assignments: TeacherAssignment[];
  createdAt: Date;
  updatedAt: Date;
}

export interface Teacher {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
  gender: 'Male' | 'Female';
  preferHelper?: boolean;
  preferMainTeacher?: boolean;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  isActive: boolean;
}

export interface LifeGroupMember {
  userId: string;
  displayName: string | null;
  email: string | null;
  addedAt: Date;
  addedBy: string;
}

/** Stored in Firestore `lifeGroupResources` with type `memberResource` (visible to member+ on public life groups page). */
export interface LifeGroupMemberFacingResource {
  id: string;
  url: string;
  fileName: string;
  title?: string;
  createdAt: Date;
  createdBy?: string;
}

export interface LifeGroup {
  id: string;
  name: string;
  description?: string;
  leaderId: string;
  /** Household selected to lead this group. */
  leaderHouseholdId?: string;
  leaderName: string;
  members: LifeGroupMember[];
  /** IDs of documents in `attendanceHouseholds` assigned to this life group. */
  familyUnitIds?: string[];
  meetingDay?: string;
  meetingTime?: string;
  meetingLocation?: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  isActive: boolean;
}

export type AgeCategory = 'Infant' | 'Toddler' | 'Adolescent' | 'Teenager' | 'Young Adult' | 'Adult' | 'Elder Adult';

export interface FamilyMember {
  id: string;
  firstName: string;
  lastName: string;
  age?: AgeCategory | number; // Support both category (string) and legacy numeric age
  relationship?: string; // e.g., "Parent", "Child", "Spouse"
  phoneNumber?: string;
  isLifeGroupLeader?: boolean;
  active?: boolean;
  inactiveReason?: string;
}

export interface FamilyUnit {
  id: string;
  familyName: string; // e.g., "Smith Family"
  members: FamilyMember[];
  totalCount: number; // Auto-calculated from members.length
  lifeGroupId?: string; // Optional: if associated with a specific life group
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
}

export interface LifeGroupHistoryHousehold {
  id: string;
  name: string;
  members: Array<Pick<FamilyMember, 'id' | 'firstName' | 'lastName'>>;
  missing?: boolean;
}

export interface LifeGroupHistoryGroup {
  id: string;
  name: string;
  description: string | null;
  leaderId: string;
  leaderName: string;
  meetingDay: string | null;
  meetingTime: string | null;
  meetingLocation: string | null;
  isActive: boolean;
  householdIds: string[];
  households: LifeGroupHistoryHousehold[];
}

export interface LifeGroupYearSnapshot {
  id: string;
  year: number;
  groups: LifeGroupHistoryGroup[];
  capturedAt: Date;
  capturedBy: string;
}

/** Icon identifier for home page events - maps to SVG in EventIcon component */
export type HomePageEventIcon = 'church' | 'book' | 'people';

export interface HomePageEvent {
  id?: string;
  name: string;
  time: string;
  day: string;
  description: string;
  icon: HomePageEventIcon;
}

export interface EventCategory {
  id: string;
  title: string;
  order: number;
  events: HomePageEvent[];
  createdAt?: Date;
  updatedAt?: Date;
}
