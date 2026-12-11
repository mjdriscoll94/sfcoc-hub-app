import { NextResponse } from 'next/server';
import { requireStaff, staffFailure } from '@/lib/staff/server';
import { getAdminDb } from '@/lib/firebase/admin';
import { resolveBroadcastRecipients, sendAdminBroadcast } from '@/lib/email/adminBroadcast';
import { attachmentsFromFormData } from '@/lib/email/attachments';

export const maxDuration = 300;

async function parseRequestBody(request: Request): Promise<{
  subject: string;
  content: string;
  audience: string;
  listId?: string;
  attachments: Awaited<ReturnType<typeof attachmentsFromFormData>>;
}> {
  const contentType = request.headers.get('content-type') ?? '';

  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    const subject = String(formData.get('subject') ?? '').trim();
    const content = String(formData.get('content') ?? '').trim();
    const audience = String(formData.get('audience') ?? 'all');
    const listId = String(formData.get('listId') ?? '').trim() || undefined;
    const attachments = await attachmentsFromFormData(formData);
    return { subject, content, audience, listId, attachments };
  }

  const body = await request.json();
  const { subject, content, audience, listId } = body as {
    subject?: string;
    content?: string;
    audience?: string;
    listId?: string;
  };
  return {
    subject: subject?.trim() ?? '',
    content: content?.trim() ?? '',
    audience: audience ?? 'all',
    listId: listId?.trim() || undefined,
    attachments: [],
  };
}

export async function POST(request: Request) {
  try {
    await requireStaff(request, 'canSendEmail');
    let parsed: Awaited<ReturnType<typeof parseRequestBody>>;
    try {
      parsed = await parseRequestBody(request);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid request';
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const { subject, content, audience, listId, attachments } = parsed;

    if (!subject || !content) {
      return NextResponse.json(
        { error: 'Subject and content are required' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const planned = await resolveBroadcastRecipients(db, audience, listId);
    if (!planned.emails.length) {
      return NextResponse.json({
        error: planned.suppressedCount > 0
          ? 'Every address in this audience has unsubscribed from optional church emails.'
          : 'No recipients found for the selected audience',
      }, { status: 400 });
    }

    const result = await sendAdminBroadcast(db, planned.emails, { subject, content, attachments }, { stopOnError: true });
    if (result.failed) {
      const progress = result.sent ? ` (${result.sent} of ${planned.emails.length} sent before failure)` : '';
      return NextResponse.json({
        error: `Failed to send email${attachments.length ? ' with attachment' : ''}${progress}.`,
      }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      recipientCount: result.sent,
      suppressedCount: planned.suppressedCount + result.skipped,
      attachmentCount: attachments.length,
    });
  } catch (error) {
    return staffFailure(error);
  }
}
