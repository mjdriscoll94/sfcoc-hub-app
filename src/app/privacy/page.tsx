import type { Metadata } from 'next';
import Link from 'next/link';
import { CHURCH_COMMONS_ACCOUNT_DELETION_PATH, CHURCH_COMMONS_SUPPORT_EMAIL } from '@/lib/utils/churchCommonsPrivacy';

export const metadata: Metadata = {
  title: 'Privacy Policy | The Church Commons',
  description: 'How Sioux Falls Church of Christ handles information in The Church Commons.',
};

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-8 px-4 py-10 text-text sm:px-6">
      <header className="space-y-3">
        <h1 className="text-3xl font-bold">The Church Commons Privacy Policy</h1>
        <p>Sioux Falls Church of Christ operates The Church Commons app and the associated member Hub. This policy explains how we handle information when you use them.</p>
      </header>

      <section className="space-y-3" aria-labelledby="information">
        <h2 id="information" className="text-xl font-semibold">Information we use</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>We use your name, email address, account identifier, and access status to manage your account and verify member access. Firebase Authentication handles your sign-in credentials.</li>
          <li>We use the information you choose to submit, such as prayer requests, praise reports, updates, volunteer sign-ups, and directory details or photos, to provide those features. Prayer requests can contain sensitive personal information. Share only what you have permission to share with the intended audience.</li>
          <li>We store your email and phone alert preferences, followed prayer requests, and device notification token when you enable phone alerts so we can send the updates you choose.</li>
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="access">
        <h2 id="access" className="text-xl font-semibold">Who can access information</h2>
        <p>Church staff use account and submission information to approve access, moderate content, and respond to requests. Approved members can see information shared with them through member features, such as published prayer requests. Posting anonymously hides your displayed name from other members. The Hub still records the account that submitted the request.</p>
        <p>We use Firebase and Vercel to run the Hub, Expo and mobile platform services to deliver phone alerts, and an email delivery provider to send email. Media and external services, including YouTube, Spotify, Instant Church Directory, and Tithe.ly, can process information you provide or generate when you use them under their own privacy policies. Tithe.ly handles giving and payment details.</p>
      </section>

      <section className="space-y-3" aria-labelledby="retention">
        <h2 id="retention" className="text-xl font-semibold">Your choices and account deletion</h2>
        <p>You can change alert and email preferences in the app. To request deletion of your account and the data associated with it, use the request option in the app or visit our <Link href={CHURCH_COMMONS_ACCOUNT_DELETION_PATH} className="font-medium text-primary underline">account deletion page</Link>.</p>
        <p>We keep account information while it is needed to provide the service and handle requests. Church staff verify deletion requests and can explain the timing and any records that must be kept to meet legal or security obligations.</p>
      </section>

      <section className="space-y-3" aria-labelledby="contact">
        <h2 id="contact" className="text-xl font-semibold">Contact us</h2>
        <p>Email <a className="font-medium text-primary underline" href={`mailto:${CHURCH_COMMONS_SUPPORT_EMAIL}`}>{CHURCH_COMMONS_SUPPORT_EMAIL}</a> for privacy questions or help with your account.</p>
      </section>
    </article>
  );
}
