import { useEffect, type ComponentType, type ReactNode } from 'react';
import { BackHandler, type KeyboardTypeOptions } from 'react-native';
import type { User } from 'firebase/auth';
import { collection, doc } from 'firebase/firestore';
import { db, HubRequestError } from './hub';

export type StaffPalette = { accent: string; text: string; secondary: string; line: string; surface: string };
export type StaffControls<P extends StaffPalette> = {
  Button: ComponentType<{ label: string; colors: P; onPress: () => void; primary?: boolean; disabled?: boolean; selected?: boolean; accessibilityLabel?: string }>;
  Field: ComponentType<{ label: string; colors: P; value: string; onChange: (value: string) => void; disabled: boolean;
    keyboardType?: KeyboardTypeOptions; multiline?: boolean }>;
  Message: ComponentType<{ colors: P; children: ReactNode }>;
  Section: ComponentType<{ colors: P; title: string; children: ReactNode }>;
  Row: ComponentType<{ colors: P; title: string; detail?: string; action?: () => void }>;
  Toggle: ComponentType<{ label: string; colors: P; value: boolean; onChange: (value: boolean) => void; disabled: boolean }>;
  Back: ComponentType<{ label: string; colors: P; onPress: () => void; disabled?: boolean }>;
};
export type StaffProps<P extends StaffPalette> = { colors: P; ui: StaffControls<P>; user: User };
export const staffPath = '/api/admin/mobile/';
export const staffMessage = (error: unknown, fallback: string) => error instanceof HubRequestError ? error.message : fallback;

export function staffOperationId() {
  if (!db) throw new Error('The Hub connection is unavailable.');
  return doc(collection(db, 'announcements')).id;
}

export function useStaffBack(active: boolean, onBack: () => void) {
  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [active, onBack]);
}
