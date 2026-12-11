import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import type { User } from 'firebase/auth';
import { Platform } from 'react-native';
import { HubRequestError, hubRequest } from './hub';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

const deviceKey = (uid: string) => `hub:push-device:${uid}`;
const enabledKey = (uid: string) => `hub:push-enabled:${uid}`;
const offerKey = (uid: string) => `hub:push-offer:${uid}`;

export async function shouldOfferPhoneAlerts(user: User) {
  if (!(Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId)) return false;
  const saved = await AsyncStorage.multiGet([offerKey(user.uid), enabledKey(user.uid)]);
  return saved.every(([, value]) => value === null);
}

export function rememberPhoneAlertOffer(user: User) {
  return AsyncStorage.setItem(offerKey(user.uid), 'seen');
}

export async function phoneAlertsEnabled(user: User) {
  if (!(await AsyncStorage.getItem(enabledKey(user.uid)))) return false;
  return (await Notifications.getPermissionsAsync()).granted;
}

export async function enablePhoneAlerts(user: User) {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error('Phone alerts are available in configured beta builds.');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('hub-updates', {
      name: 'Church updates', importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  if (!(await Notifications.requestPermissionsAsync()).granted) {
    throw new Error('Allow The Church Commons notifications in your phone settings.');
  }
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const previous = await AsyncStorage.getItem(deviceKey(user.uid));
  if (previous && previous !== token) await disablePhoneAlerts(user);
  // Save first so that a timeout after the server writes can still be undone.
  await AsyncStorage.setItem(deviceKey(user.uid), token);
  try {
    await hubRequest(user, '/api/member/push-device', { method: 'POST', body: JSON.stringify({ token }) });
  } catch (error) {
    if (error instanceof HubRequestError && error.status === 503) {
      throw new Error('Phone alerts are temporarily unavailable. Try again later.');
    }
    throw error;
  }
  await AsyncStorage.multiSet([[enabledKey(user.uid), 'yes'], [offerKey(user.uid), 'seen']]);
}

export async function disablePhoneAlerts(user: User) {
  const token = await AsyncStorage.getItem(deviceKey(user.uid));
  if (!token) return;
  await hubRequest(user, '/api/member/push-device', { method: 'DELETE', body: JSON.stringify({ token }) });
  await AsyncStorage.multiRemove([deviceKey(user.uid), enabledKey(user.uid)]);
}
