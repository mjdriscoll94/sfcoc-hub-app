import { NextResponse } from 'next/server';
import { sendAccountStatusEmail } from '@/lib/email/accountStatusEmail';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, displayName, status } = body as {
      email: string;
      displayName?: string | null;
      status: 'approved' | 'rejected';
    };

    if (!email || typeof email !== 'string' || !email.trim()) {
      return NextResponse.json(
        { error: 'Email is required' },
        { status: 400 }
      );
    }

    if (status !== 'approved' && status !== 'rejected') {
      return NextResponse.json(
        { error: 'Status must be "approved" or "rejected"' },
        { status: 400 }
      );
    }

    await sendAccountStatusEmail(email, displayName, status);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error sending account status notification:', error);
    return NextResponse.json(
      { error: 'Failed to send notification email' },
      { status: 500 }
    );
  }
}
