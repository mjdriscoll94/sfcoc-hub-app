import { Firestore } from '@google-cloud/firestore';
import { getVercelOidcToken } from '@vercel/oidc';
import { type Credential } from 'firebase-admin/app';
import { ExternalAccountClient, GoogleAuth } from 'google-auth-library';

export function createFederatedAdmin(projectId: string, provider: string, serviceAccount: string) {
  if (!/^\/\/iam\.googleapis\.com\/projects\/\d+\/locations\/global\/workloadIdentityPools\/[\w-]+\/providers\/[\w-]+$/.test(provider)
    || !serviceAccount.endsWith(`@${projectId}.iam.gserviceaccount.com`)) {
    throw new Error('Firebase workload identity is configured for an unexpected provider or service account.');
  }

  const client = ExternalAccountClient.fromJSON({
    type: 'external_account',
    audience: provider,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url:
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccount)}:generateAccessToken`,
    subject_token_supplier: { getSubjectToken: () => getVercelOidcToken() },
  });
  if (!client) throw new Error('Could not initialize Firebase workload identity.');
  client.scopes = ['https://www.googleapis.com/auth/cloud-platform'];

  const credential: Credential = {
    async getAccessToken() {
      const { token } = await client.getAccessToken();
      const expiry = client.credentials.expiry_date;
      if (!token || !expiry) throw new Error('Firebase workload identity returned no valid access token.');
      return { access_token: token, expires_in: Math.floor((expiry - Date.now()) / 1000) };
    },
  };
  // Firestore forwards the GoogleAuth instance to its underlying API client.
  // The Firebase Admin Firestore helper accepts only certificate credentials or ADC.
  const settings = { projectId, preferRest: true, auth: new GoogleAuth({ authClient: client, projectId }) };
  return { credential, db: new Firestore(settings) };
}
