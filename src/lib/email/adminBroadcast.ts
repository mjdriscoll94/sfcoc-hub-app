import 'server-only';
import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { emailAudiences, type EmailAudience } from '@/lib/staff/contracts';
import { documentId, StaffError } from '@/lib/staff/server';
import { readEmailSubscriptions } from '@/lib/utils/emailPreferences';
import type { EmailAttachment } from './attachments';
import { createUnsubscribeUrl, unsubscribeHeaders } from './broadcastEmail';
import { getEmailFromInformationHub, transporter } from './config';
import { wrapMemberEmailHtml } from './memberEmailTemplate';
import { filterSuppressedEmailAddresses } from './unsubscribeStore';

export async function resolveBroadcastRecipients(db: Firestore, audience: string, listId = '') {
  let addresses: string[];
  if (audience === 'list') {
    if (!documentId(listId)) throw new StaffError('Choose a valid email list.');
    const list = await db.collection('emailLists').doc(listId).get();
    if (!list.exists) throw new StaffError('Email list not found.', 404);
    const emails: unknown = list.get('emails');
    addresses = Array.isArray(emails) ? emails.filter((email): email is string => typeof email === 'string') : [];
  } else {
    if (!emailAudiences.some(option => option.id === audience)) throw new StaffError('Choose a valid email audience.');
    const selection = audience as Exclude<EmailAudience, 'list'>;
    const users = await db.collection('users').where('approvalStatus', '==', 'approved').get();
    addresses = users.docs.flatMap(doc => {
      const user = doc.data();
      return user.disabled !== true && user.emailGloballyUnsubscribed !== true && typeof user.email === 'string'
        && (selection === 'all' || readEmailSubscriptions(user)[selection]) ? [user.email] : [];
    });
  }

  const { emails, suppressedCount } = await filterSuppressedEmailAddresses(db, addresses);
  const revision = createHash('sha256').update(JSON.stringify([audience, listId, [...emails].sort()])).digest('hex');
  return { emails, revision, suppressedCount };
}

type BroadcastMessage = { subject: string; content: string; attachments: EmailAttachment[] };
type BroadcastProgress = { sent: number; failed: number; skipped: number };
type DeliveryOptions = {
  stopOnError?: boolean;
  onProgress?: (progress: Readonly<BroadcastProgress>) => Promise<void>;
};

export async function sendAdminBroadcast(
  db: Firestore,
  recipients: string[],
  message: BroadcastMessage,
  options: DeliveryOptions = {},
): Promise<BroadcastProgress> {
  const from = getEmailFromInformationHub();
  const totals: BroadcastProgress = { sent: 0, failed: 0, skipped: 0 };

  for (const to of recipients) {
    try {
      const eligible = await filterSuppressedEmailAddresses(db, [to]);
      if (eligible.emails.length === 0) {
        totals.skipped += 1;
      } else {
        const unsubscribeUrl = createUnsubscribeUrl(to);
        await transporter.sendMail({
          from,
          to,
          subject: message.subject,
          html: wrapMemberEmailHtml(message.content, { unsubscribeUrl }),
          headers: unsubscribeHeaders(unsubscribeUrl),
          ...(message.attachments.length > 0 && { attachments: message.attachments }),
        });
        totals.sent += 1;
      }
    } catch (error) {
      totals.failed += 1;
      console.error('Admin broadcast delivery failed:', error instanceof Error ? error.name : 'Unknown error');
    }
    await options.onProgress?.({ ...totals });
    if (options.stopOnError && totals.failed) break;
  }
  return totals;
}
