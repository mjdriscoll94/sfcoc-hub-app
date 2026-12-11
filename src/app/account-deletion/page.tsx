import type { Metadata } from 'next';
import Link from 'next/link';
import { CHURCH_COMMONS_PRIVACY_PATH, CHURCH_COMMONS_SUPPORT_EMAIL } from '@/lib/utils/churchCommonsPrivacy';

export const metadata: Metadata = {
  title: 'Request Account Deletion | The Church Commons',
  description: 'Request deletion of your Church Commons account and associated data.',
};

const emailSubject = 'The Church Commons account deletion request';
const emailBody = 'Please delete my account in The Church Commons and the data associated with it.\n\nEmail address used to sign in: ';
const emailRequest = `mailto:${CHURCH_COMMONS_SUPPORT_EMAIL}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

export default function AccountDeletionPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-text sm:px-6">
      <header className="space-y-3">
        <h1 className="text-3xl font-bold">Request account deletion</h1>
        <p>You can ask Sioux Falls Church of Christ to delete your account in The Church Commons and the data associated with it.</p>
      </header>
      <a href={emailRequest} className="inline-flex min-h-12 items-center rounded-lg bg-charcoal px-4 py-2 font-semibold text-white hover:bg-charcoal-light">
        Email your deletion request
      </a>
      <p>If the button doesn’t open your email app, send your request to <a href={`mailto:${CHURCH_COMMONS_SUPPORT_EMAIL}`} className="font-medium text-primary underline">{CHURCH_COMMONS_SUPPORT_EMAIL}</a>. Include the email address you used to sign in. Keep your password private.</p>
      <p>Church staff will reply to verify your request and explain what happens next, including the timing and any records that must be kept. You can also request deletion from the <strong>More</strong> tab in the app.</p>
      <Link href={CHURCH_COMMONS_PRIVACY_PATH} className="inline-flex min-h-12 items-center font-medium text-primary underline">Read the privacy policy</Link>
    </article>
  );
}
