import 'server-only';
import { createHash } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { createUnsubscribeUrl, unsubscribeHeaders } from './broadcastEmail';
import { getEmailFromInformationHub, transporter } from './config';
import { wrapMemberEmailFormattedHtml, wrapMemberEmailHtml } from './memberEmailTemplate';
import { filterSuppressedEmailAddresses } from './unsubscribeStore';

export const memberEmailOrigin = () => (process.env.NEXT_PUBLIC_BASE_URL?.trim() || 'https://app.siouxfallschurchofchrist.org').replace(/\/$/, '');

export async function deliverScheduledEmail(db: Firestore, key: string, address: string, action: () => Promise<unknown>) {
  const id = createHash('sha256').update(key + '\n' + address.trim().toLowerCase()).digest('hex');
  const ref = db.collection('systemEmailDeliveries').doc(id);
  const claimed = await db.runTransaction(async transaction => {
    if ((await transaction.get(ref)).exists) return false;
    transaction.create(ref, { delivery: key, state: 'sending', createdAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!claimed) return false;
  try {
    await action();
  } catch (error) {
    await ref.update({ state: 'failed', updatedAt: FieldValue.serverTimestamp() }).catch(() => {});
    throw error;
  }
  await ref.update({ state: 'sent', updatedAt: FieldValue.serverTimestamp() });
  return true;
}

export async function sendOptionalEmail(db: Firestore, key: string, to: string, subject: string, content: string, preheader: string, formatted = false) {
  const { emails } = await filterSuppressedEmailAddresses(db, [to]);
  if (!emails.length) return false;
  return deliverScheduledEmail(db, key, to, () => {
    const unsubscribeUrl = createUnsubscribeUrl(to);
    return transporter.sendMail({ from: getEmailFromInformationHub(), to, subject,
      html: (formatted ? wrapMemberEmailFormattedHtml : wrapMemberEmailHtml)(content, { preheader, unsubscribeUrl }), headers: unsubscribeHeaders(unsubscribeUrl) });
  });
}
