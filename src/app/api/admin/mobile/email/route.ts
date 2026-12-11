import { FieldValue } from 'firebase-admin/firestore';
import { after } from 'next/server';
import { resolveBroadcastRecipients, sendAdminBroadcast } from '@/lib/email/adminBroadcast';
import { getEmailFromInformationHub, transporter } from '@/lib/email/config';
import { wrapMemberEmailHtml } from '@/lib/email/memberEmailTemplate';
import { getAdminDb } from '@/lib/firebase/admin';
import { readEmailAttachments, writeEmailChunk } from '@/lib/staff/emailUploads';
import type { EmailDelivery } from '@/lib/staff/contracts';
import { documentId, requireStaff, StaffError, staffBody, staffFailure, staffResponse } from '@/lib/staff/server';

export const maxDuration = 300;

export async function GET(request: Request) {
  try {
    const actor = await requireStaff(request, 'isAdmin');
    const query = new URL(request.url).searchParams;
    const db = getAdminDb();
    const id = query.get('id');
    if (id) {
      if (!documentId(id)) throw new StaffError('Invalid delivery reference.');
      const job = await db.collection('mobileBroadcasts').doc(id).get();
      if (!job.exists || job.get('uid') !== actor.uid) throw new StaffError('Delivery status was not found.', 404);
      const { status, sent, total } = job.data() as EmailDelivery;
      const updated = job.get('updatedAt')?.toMillis();
      const interrupted = status === 'sending' && typeof updated === 'number' && Date.now() - updated > 6 * 60 * 1000;
      return staffResponse({ status: interrupted ? 'incomplete' : status, sent, total });
    }
    const audience = query.get('audience');
    if (audience !== null) {
      const { emails, revision, suppressedCount } = await resolveBroadcastRecipients(db, audience, query.get('listId') ?? '');
      return staffResponse({ count: emails.length, revision, suppressedCount });
    }
    const lists = await db.collection('emailLists').get();
    return staffResponse({ lists: lists.docs.map(doc => ({ id: doc.id, name: String(doc.get('name') || 'Unnamed list') }))
      .sort((a, b) => a.name.localeCompare(b.name)) });
  } catch (error) {
    return staffFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireStaff(request, 'isAdmin');
    if (new URL(request.url).searchParams.get('upload') === 'chunk') {
      await writeEmailChunk(actor.uid, await staffBody(request));
      return staffResponse({ success: true });
    }
    const data = await request.formData().catch(() => null);
    if (!data) throw new StaffError('Enter a subject and message.');
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const subject = field('subject');
    const content = field('content');
    if (!subject || subject.length > 200 || /[\r\n]/.test(subject) || !content || content.length > 30000) {
      throw new StaffError('Enter a subject and message within the length limits.');
    }
    const loadAttachments = () => readEmailAttachments(actor.uid, field('uploadId'), data)
      .catch((error: Error) => { throw new StaffError(error.message); });
    if (field('action') === 'test') {
      const email = actor.email?.trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new StaffError('Your Hub account needs a valid email address.');
      const { attachments, cleanup } = await loadAttachments();
      await transporter.sendMail({ from: getEmailFromInformationHub(), to: email, subject: '[Test] ' + subject,
        html: wrapMemberEmailHtml(content), attachments });
      after(() => cleanup().catch(() => console.error('Could not clean up test email attachments.')));
      return staffResponse({ success: true });
    }
    const id = field('id');
    if (field('action') !== 'send' || !/^[A-Za-z0-9]{20}$/.test(id)) throw new StaffError('Review the email before sending.');
    const db = getAdminDb();
    const job = db.collection('mobileBroadcasts').doc(id);
    const existing = await job.get();
    if (existing.exists) {
      if (existing.get('uid') !== actor.uid) throw new StaffError('This email could not be submitted.', 409);
      return staffResponse({ id }, 202);
    }

    const planned = await resolveBroadcastRecipients(db, field('audience'), field('listId'));
    if (!planned.emails.length || field('revision') !== planned.revision) {
      throw new StaffError('The audience changed. Review the eligible recipient count again before sending.', 409);
    }
    const { attachments, cleanup } = await loadAttachments();
    const created = await db.runTransaction(async transaction => {
      const current = await transaction.get(job);
      if (current.exists) {
        if (current.get('uid') !== actor.uid) throw new StaffError('This email could not be submitted.', 409);
        return false;
      }
      transaction.create(job, {
        uid: actor.uid, status: 'sending', sent: 0, total: planned.emails.length, updatedAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
    if (created) {
      after(async () => {
        await cleanup().catch(() => console.error('Could not clean up email attachments.'));
        const result = await sendAdminBroadcast(db, planned.emails, { subject, content, attachments }, {
          onProgress: async ({ sent }) => {
            await job.update({ sent, updatedAt: FieldValue.serverTimestamp() })
              .catch(() => console.error('Could not update email delivery progress.'));
          },
        });
        await job.update({
          status: result.failed || result.skipped ? 'incomplete' : 'sent',
          sent: result.sent, updatedAt: FieldValue.serverTimestamp(),
        });
      });
    }
    return staffResponse({ id }, 202);
  } catch (error) {
    return staffFailure(error);
  }
}
