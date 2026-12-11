import 'server-only';
import { createHash } from 'node:crypto';
import type { Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';

export const mobilePushDevices = 'mobilePushDevices';
export const validExpoToken = (value: unknown): value is string =>
  typeof value === 'string' && /^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{1,160}\]$/.test(value);
export const mobilePushDeviceId = (token: string) => createHash('sha256').update(token).digest('hex');

type Alert = { kind: 'announcement'; id: string } | { kind: 'prayer-update'; id: string; updateId: string };

export async function sendMobilePush(db: Firestore, alert: Alert, followerIds?: string[]): Promise<void> {
  const accessToken = process.env.EXPO_PUSH_ACCESS_TOKEN;
  if (!accessToken) return;
  const devices = db.collection(mobilePushDevices);
  let candidates: QueryDocumentSnapshot[];
  if (followerIds) {
    const ids = Array.from(new Set(followerIds));
    candidates = [];
    for (let index = 0; index < ids.length; index += 30) {
      candidates.push(...(await devices.where('uid', 'in', ids.slice(index, index + 30)).get()).docs);
    }
  } else {
    candidates = (await devices.get()).docs;
  }

  const registered = candidates.flatMap(doc => {
    const { token, uid } = doc.data();
    return validExpoToken(token) && typeof uid === 'string' && uid ? [{ id: doc.id, token, uid }] : [];
  });
  const profiles = db.collection('users');
  const approved = new Set<string>();
  const ids = Array.from(new Set(registered.map(device => device.uid)));
  for (let index = 0; index < ids.length; index += 100) {
    const snapshots = await db.getAll(...ids.slice(index, index + 100).map(uid => profiles.doc(uid)));
    for (const snapshot of snapshots) {
      const topic = alert.kind === 'announcement' ? 'announcements' : 'followedPrayerRequests';
      if (snapshot.get('approvalStatus') === 'approved' && snapshot.get('disabled') !== true
        && snapshot.get('phoneAlertTopics.' + topic) !== false) approved.add(snapshot.id);
    }
  }
  const eligible = registered.filter(device => approved.has(device.uid));
  for (let index = 0; index < eligible.length; index += 100) {
    const batch = eligible.slice(index, index + 100);
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify(batch.map(device => ({
        to: device.token,
        title: 'The Church Commons',
        body: alert.kind === 'announcement' ? 'A new church announcement is available.' : 'A prayer request you follow has an update.',
        channelId: 'hub-updates',
        data: alert,
      }))),
    });
    if (!response.ok) throw new Error(`Mobile push service returned ${response.status}.`);
    const result = await response.json() as {
      data?: { status?: string; details?: { error?: string } }[];
    };
    const inactive = (result.data ?? []).flatMap((ticket, offset) =>
      ticket.details?.error === 'DeviceNotRegistered' && batch[offset] ? [batch[offset]] : [],
    );
    await Promise.all(inactive.map(device => db.runTransaction(async transaction => {
      const ref = devices.doc(device.id);
      if ((await transaction.get(ref)).get('uid') === device.uid) transaction.delete(ref);
    })));
    if (result.data?.some(ticket => ticket.status === 'error' && ticket.details?.error !== 'DeviceNotRegistered')) {
      console.warn('Mobile push service reported one or more unsuccessful tickets.');
    }
  }
}
