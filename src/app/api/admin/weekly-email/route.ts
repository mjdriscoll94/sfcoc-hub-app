import { FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getAdminApp, getAdminDb } from '@/lib/firebase/admin';
import { getEmailFromInformationHub, transporter } from '@/lib/email/config';
import { wrapMemberEmailFormattedHtml } from '@/lib/email/memberEmailTemplate';
import { loadWeeklyChurchEmail, weeklyPreview, weeklySettings, weeklySettingsRef, weeklySubject } from '@/lib/email/weeklyChurchEmail';
import { requireStaff, StaffError, staffBody, staffFailure, staffResponse } from '@/lib/staff/server';

export async function GET(request: Request) {
  try {
    await requireStaff(request, 'isAdmin');
    const db = getAdminDb();
    const [settings, preview] = await Promise.all([weeklySettings(db), loadWeeklyChurchEmail(db)]);
    return staffResponse({ settings, preview: { friday: preview.friday, sections: preview.sections } });
  } catch (error) {
    return staffFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireStaff(request, 'isAdmin');
    const { action, mode, pilot } = await staffBody(request);
    const db = getAdminDb();
    if (action === 'test') {
      const email = (await getAuth(getAdminApp()).getUser(actor.uid)).email;
      if (!email) throw new StaffError('Your Hub account needs an email address.');
      const preview = await loadWeeklyChurchEmail(db);
      await transporter.sendMail({ from: getEmailFromInformationHub(), to: email, subject: '[Test] ' + weeklySubject,
        html: wrapMemberEmailFormattedHtml(preview.html, { preheader: weeklyPreview }) });
      return staffResponse({ success: true });
    }
    if (mode !== 'off' && mode !== 'pilot' && mode !== 'live') throw new StaffError('Choose a delivery mode.');
    const validEmail = (email: unknown): email is string => typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
    if (!Array.isArray(pilot) || pilot.length > 25 || pilot.some(email => !validEmail(email)) || (mode === 'pilot' && !pilot.length)) {
      throw new StaffError('Enter up to 25 valid pilot addresses.');
    }
    await weeklySettingsRef(db).set({
      mode, pilot: Array.from(new Set(pilot.map(email => email.trim().toLowerCase()))),
      updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
    });
    return staffResponse({ success: true });
  } catch (error) {
    return staffFailure(error);
  }
}
