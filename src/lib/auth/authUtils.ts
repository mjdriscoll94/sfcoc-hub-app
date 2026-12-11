import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { User, UserProfile } from '@/types';
import { sendWelcomeEmail } from '@/lib/email/emailService';
import { db } from '@/lib/firebase/config';
import { defaultEmailSubscriptions, readEmailSubscriptions } from '@/lib/utils/emailPreferences';
import { convertToDate } from '@/lib/utils/dateUtils';

// Function to ensure user profile has all required fields
async function ensureUserProfileFields(uid: string, data: Partial<UserProfile>): Promise<UserProfile> {
  const updates: Partial<UserProfile> = {};
  let needsUpdate = false;

  const subscriptions = readEmailSubscriptions(data);
  // Ensure dates exist
  if (!data.createdAt) {
    updates.createdAt = new Date();
    needsUpdate = true;
  }
  if (!data.updatedAt) {
    updates.updatedAt = new Date();
    needsUpdate = true;
  }

  // If any required fields are missing, update the document
  if (needsUpdate) {
    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, updates);
  return {
    ...data,
    ...updates,
    emailSubscriptions: subscriptions,
    createdAt: convertToDate(updates.createdAt || data.createdAt),
    updatedAt: convertToDate(updates.updatedAt || data.updatedAt),
    photoURL: data.photoURL || null
  } as UserProfile;
  }

  return {
    ...data,
    emailSubscriptions: subscriptions,
    createdAt: convertToDate(data.createdAt),
    updatedAt: convertToDate(data.updatedAt),
    photoURL: data.photoURL || null
  } as UserProfile;
}

export const createUserProfile = async (user: User, additionalData?: Partial<UserProfile>) => {
  if (!user.uid) return null;

  const userRef = doc(db, 'users', user.uid);
  const snapshot = await getDoc(userRef);

  if (!snapshot.exists()) {
    const { email, displayName, photoURL } = user;
    const now = new Date();

    const newProfile: UserProfile = {
      uid: user.uid,
      email,
      displayName,
      ...(photoURL !== null && { photoURL }),
      createdAt: now,
      updatedAt: now,
      emailSubscriptions: defaultEmailSubscriptions,
      role: 'user',
      isAdmin: false,
      notificationsEnabled: false,
      approvalStatus: 'pending',
      ...additionalData
    };

    try {
      await setDoc(userRef, newProfile);

      // Send welcome email
      if (email) {
        try {
          await sendWelcomeEmail(email, displayName || undefined);
        } catch (error) {
          console.error('Error sending welcome email:', error);
        }
      }

      return newProfile;
    } catch (error) {
      console.error('Error creating user profile:', error);
      return null;
    }
  }

  // For existing profiles, ensure all required fields exist
  const data = snapshot.data();
  if (!data) return null;

  return ensureUserProfileFields(user.uid, data as Partial<UserProfile>);
}; 