import { after } from 'next/server';
import webpush from 'web-push';
import DOMPurify from 'isomorphic-dompurify';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase/admin';
import { getEmailFromAnnouncements, transporter } from '@/lib/email/config';
import { createUnsubscribeUrl, unsubscribeHeaders } from '@/lib/email/broadcastEmail';
import { wrapMemberEmailFormattedHtml, wrapMemberEmailHtml } from '@/lib/email/memberEmailTemplate';
import { filterSuppressedEmailAddresses } from '@/lib/email/unsubscribeStore';
import { getSubscriptionsForTopic, removeSubscription } from '@/lib/notifications/subscriptionStore';
import { sendMobilePush } from '@/lib/notifications/mobilePush';
import { announcementText } from '@/lib/utils/announcementText';
import { readEmailSubscriptions } from '@/lib/utils/emailPreferences';
import { announcementTypes } from '@/lib/staff/contracts';
import { readText, requireStaff, StaffError, staffBody, staffFailure, staffResponse } from '@/lib/staff/server';

export const maxDuration = 300;

async function notifyWeb(title: string, content: string, type: string) {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const email = process.env.VAPID_EMAIL;
  if (!publicKey || !privateKey || !email) return;
  const subscriptions = await getSubscriptionsForTopic('announcements');
  const payload = JSON.stringify({
    title: 'New ' + type + ': ' + title, body: content.length > 100 ? content.slice(0, 97) + '…' : content,
    url: '/announcements', data: { topic: 'announcements' },
  });
  await Promise.allSettled(subscriptions.map(async subscription => {
    try {
      await webpush.sendNotification(subscription, payload, {
        vapidDetails: { subject: 'mailto:' + email, publicKey, privateKey },
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await removeSubscription(subscription);
      else console.error('Announcement web notification failed.');
    }
  }));
}

export async function POST(request: Request) {
  try {
    const actor = await requireStaff(request, 'canManageAnnouncements');
    const body = await staffBody(request);
    const title = readText(body.title, 200);
    const content = readText(body.content, 12000);
    const sanitized = body.format === 'rich' ? DOMPurify.sanitize(content, {
      ALLOWED_TAGS: ['p', 'h1', 'h2', 'strong', 'em', 'u', 'a', 'ul', 'ol', 'li', 'br'],
      ALLOWED_ATTR: ['href'],
    }) : null;
    const type = announcementTypes.find(item => item === body.type);
    const id = body.id;
    if (!title || !content || !type || typeof id !== 'string' || !/^[A-Za-z0-9]{20}$/.test(id)) {
      throw new StaffError('Enter a title, category, and announcement.');
    }
    const db = getAdminDb();
    const ref = db.collection('announcements').doc(id);
    const created = await db.runTransaction(async transaction => {
      const current = await transaction.get(ref);
      if (current.exists) {
        if (current.get('createdBy.uid') !== actor.uid || current.get('title') !== title
          || current.get('content') !== content || current.get('type') !== type) {
          throw new StaffError('This announcement has already been published.', 409);
        }
        return false;
      }
      transaction.create(ref, {
        title, content, type, createdAt: FieldValue.serverTimestamp(), mobileAlertQueuedAt: FieldValue.serverTimestamp(),
        createdBy: { uid: actor.uid, displayName: actor.displayName ?? 'Church staff' },
      });
      return true;
    });
    if (created) {
      after(async () => {
        const results = await Promise.allSettled([
          sendMobilePush(db, { kind: 'announcement', id }),
          notifyWeb(title, announcementText(content), type),
          (async () => {
            const subscribers = await db.collection('users').where('approvalStatus', '==', 'approved').get();
            const addresses = subscribers.docs.flatMap(doc => {
              const email = doc.get('email');
              return doc.get('approvalStatus') === 'approved' && doc.get('disabled') !== true && readEmailSubscriptions(doc.data()).announcements && typeof email === 'string' ? [email] : [];
            });
            const { emails } = await filterSuppressedEmailAddresses(db, addresses);
            for (const to of emails) {
              const url = createUnsubscribeUrl(to);
              try {
                await transporter.sendMail({ from: getEmailFromAnnouncements(), to, subject: title,
                  html: sanitized ? wrapMemberEmailFormattedHtml(sanitized, { unsubscribeUrl: url })
                    : wrapMemberEmailHtml(announcementText(content), { unsubscribeUrl: url }), headers: unsubscribeHeaders(url) });
              } catch (error) {
                console.error('Announcement email delivery failed:', error instanceof Error ? error.name : 'Unknown error');
              }
            }
          })(),
        ]);
        if (results.some(result => result.status === 'rejected')) console.error('Announcement notification delivery failed.');
      });
    }
    return staffResponse({ id });
  } catch (error) {
    return staffFailure(error);
  }
}
