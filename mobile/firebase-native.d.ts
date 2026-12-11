import type AsyncStorage from '@react-native-async-storage/async-storage';
import type { Persistence } from 'firebase/auth';

// The Firebase JavaScript SDK exports this at runtime on React Native, while
// its package-level declaration points to the platform-agnostic entry.
declare module 'firebase/auth' {
  function getReactNativePersistence(storage: typeof AsyncStorage): Persistence;
}
