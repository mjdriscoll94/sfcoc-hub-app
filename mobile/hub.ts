import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApps, initializeApp } from 'firebase/app';
import { getAuth, getReactNativePersistence, initializeAuth, type User } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

function hubOrigin(value?: string) {
  try {
    const url = new URL(value ?? '');
    if (url.protocol === 'https:' && !url.username && !url.password) return url.origin;
  } catch {
    return null;
  }
  return null;
}

export const origin = hubOrigin(process.env.EXPO_PUBLIC_HUB_ORIGIN);
const configured = origin && Object.values(firebaseConfig).every(Boolean);
const existingApp = getApps().find(({ name }) => name === 'church-hub-mobile');
const app = configured ? existingApp ?? initializeApp(firebaseConfig, 'church-hub-mobile') : null;

export const auth = app
  ? existingApp ? getAuth(app) : initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) })
  : null;
export const db = app ? getFirestore(app) : null;

export class HubRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'HubRequestError';
  }
}

export async function hubRequest<T>(user: User, path: string, init?: RequestInit): Promise<T> {
  if (!origin) throw new Error('The Hub connection needs to be configured.');
  const token = await user.getIdToken();
  const controller = new AbortController();
  const staffAction = path.startsWith('/api/admin/mobile/');
  const form = init?.body instanceof FormData;
  const timeout = setTimeout(() => controller.abort(), form ? 60000 : 12000);
  try {
    const response = await fetch(origin + path, {
      ...init,
      headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = staffAction ? await response.json().catch(() => null) : null;
      if (typeof body?.error === 'string') throw new HubRequestError(response.status, body.error);
      throw new HubRequestError(response.status, response.status === 403
        ? 'This feature requires approved member access.'
        : 'We couldn’t load this from the Hub. Please try again.');
    }
    return await response.json() as T;
  } finally {
    clearTimeout(timeout);
  }
}

export type Profile = {
  displayName?: string;
  approvalStatus?: string;
  disabled?: boolean;
  isAdmin?: boolean;
  role?: string;
  accountDeletionRequestedAt?: unknown;
};

type DocumentResource = { title: string; fileUrl: string };
type MediaResource = { title: string; url: string };

export type Dashboard = {
  announcements: { id: string; title: string; type: string; preview?: string }[];
  events: { id: string; title: string; startDate: number; allDay: boolean; dateKey?: string; location?: string }[];
  bulletin: DocumentResource | null;
  lessonNote: DocumentResource | null;
  partialError: boolean;
  failedSections?: { announcements: boolean; events: boolean; documents: boolean };
};

export type Media = { sermon: MediaResource | null; podcast: MediaResource | null; podcastShowUrl: string };

export type Prayer = {
  id: string;
  type: 'prayer' | 'praise';
  title: string;
  description: string;
  dateCreated: number;
  author: { name: string };
  isAnonymous: boolean;
  prayerCount: number;
  updateCount: number;
  canFollow: boolean;
  isFollowing: boolean;
  canManage: boolean;
  approvalStatus: 'approved' | 'pending' | 'rejected';
  status: 'active' | 'archived';
};

export type PrayerUpdate = { id: string; text: string; authorId: string; authorName: string; createdAt: number };
