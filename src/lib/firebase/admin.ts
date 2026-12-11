import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import { getFirestore } from 'firebase-admin/firestore';
import { createFederatedAdmin } from './federatedAdmin';

let federatedAdmin: ReturnType<typeof createFederatedAdmin> | undefined;

function escapeControlCharactersInJsonStrings(value: string): string {
  let normalized = '';
  let inString = false;
  let escaped = false;

  for (const character of value) {
    if (!inString) {
      normalized += character;
      if (character === '"') inString = true;
      continue;
    }

    if (escaped) {
      normalized += character;
      escaped = false;
    } else if (character === '\\') {
      normalized += character;
      escaped = true;
    } else if (character === '"') {
      normalized += character;
      inString = false;
    } else if (character === '\n') {
      normalized += '\\n';
    } else if (character === '\r') {
      normalized += '\\r';
    } else if (character === '\t') {
      normalized += '\\t';
    } else {
      normalized += character;
    }
  }

  return normalized;
}

function parseServiceAccount(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return JSON.parse(escapeControlCharactersInJsonStrings(value));
  }
}

export const initAdmin = () => {
  try {
    if (getApps().length === 0) {
      console.log('Initializing Firebase Admin...');
      const expectedProject = process.env.HUB_EXPECTED_FIREBASE_PROJECT_ID;
      const databaseURL = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;
      if (expectedProject && (
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== expectedProject
        || databaseURL !== `https://${expectedProject}-default-rtdb.firebaseio.com`
      )) {
        throw new Error('The Hub Firebase settings do not match the expected project.');
      }
      
      const provider = process.env.HUB_FIREBASE_OIDC_PROVIDER;
      const serverIdentity = process.env.HUB_FIREBASE_OIDC_SERVICE_ACCOUNT;
      if (provider || serverIdentity) {
        if (!expectedProject || !provider || !serverIdentity) {
          throw new Error('Firebase workload identity configuration is incomplete.');
        }
        const federated = createFederatedAdmin(expectedProject, provider, serverIdentity);
        const app = initializeApp({ credential: federated.credential, projectId: expectedProject, databaseURL });
        federatedAdmin = federated;
        return { app, rtdb: getDatabase(app) };
      }

      const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
      if (!serviceAccount) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY environment variable is missing');
      }
      
      try {
        const serviceAccountJson = parseServiceAccount(serviceAccount);
        if (expectedProject && serviceAccountJson.project_id !== expectedProject) {
          throw new Error('The Hub Firebase settings do not match the expected project.');
        }
        console.log('Service account parsed successfully:', {
          projectId: serviceAccountJson.project_id,
          clientEmail: serviceAccountJson.client_email
        });
        
        const app = initializeApp({
          credential: cert(serviceAccountJson),
          databaseURL
        });
        
        console.log('Firebase Admin app initialized successfully');
        
        // Initialize Realtime Database
        console.log('Initializing Admin Realtime Database...');
        const rtdb = getDatabase(app);
        console.log('Admin Realtime Database initialized successfully');
        
        return { app, rtdb };
      } catch (parseError) {
        console.error('Failed to parse service account JSON:', parseError);
        throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT_KEY format');
      }
    } else {
      console.log('Firebase Admin already initialized');
      const app = getApps()[0];
      const rtdb = getDatabase(app);
      return { app, rtdb };
    }
  } catch (error) {
    console.error('Error initializing Firebase Admin:', error);
    throw error;
  }
};

/** Lazy app reference — avoids requiring FIREBASE_SERVICE_ACCOUNT_KEY at build time (e.g. Vercel). */
export function getAdminApp() {
  initAdmin();
  return getApps()[0];
}

/** Lazy Firestore instance. */
export function getAdminDb() {
  const app = getAdminApp();
  return federatedAdmin?.db ?? getFirestore(app);
}
