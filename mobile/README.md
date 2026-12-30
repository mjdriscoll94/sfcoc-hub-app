# The Church Commons mobile

This Expo project is the first iOS and Android implementation. It shares the
Hub's Firebase identity and calls the existing member APIs.

## Local development

1. In this directory, run `npm ci`.
2. Copy `.env.example` to `.env.local` and fill in the **public Firebase client
   configuration** and HTTPS Hub origin for an isolated test environment.
   The Hub server and Firebase client must use the same Firebase project. Test
   with sample content and test accounts.
3. Run `npm start` to serve the project, or `npm run typecheck` and
   `npx expo export --platform all` to check both JavaScript bundles.

The member app uses the same Hub account and data for announcements, calendar,
Prayer Board, resources, directory, Life Groups, volunteering, service
assignments, and account settings. Volunteer sign-ups and proposals, directory
submissions, prayer updates and archive management, and password changes are
completed inside the app. Documents, YouTube, Spotify, and Tithe.ly open in
the in-app browser. Authorized staff can take attendance, publish announcements,
manage calendar events and Life Group rosters, and review pending submissions
in the app. Admins can also send email to a selected audience.

## Build for TestFlight and Google Play internal testing

1. Use the isolated Firebase project `sfcoc-hub-beta` and an HTTPS beta Hub
   deployment with sample data. Connect both the Firebase client and the Hub
   server to that project. The Vercel project `sfcoc-hub-beta` uses Google
   workload identity federation tied to its beta deployment environment.
   Its service account has access only to the beta Firebase project. Future beta rules deployments should use
   `firebase.beta.json` and explicitly target `sfcoc-hub-beta`. These rules cover the
   beta's common data and approval flows. Other web staff tools may require
   additional collection rules before they can be exercised in the beta.
   Keep real recipient lists and production email credentials out of staging.
2. This app is linked to `@mdriscoll94/sioux-falls-hub`. Its EAS `preview`
   environment has the beta Firebase client configuration, Android Google
   Services file, and `EXPO_PUBLIC_HUB_ORIGIN` set to
   `https://sfcoc-hub-beta.vercel.app`. Configure
   Apple's push credentials, Android's Firebase app configuration
   (`GOOGLE_SERVICES_JSON` points to the file), and FCM credentials. Enable
   enhanced security for Expo Push and define `EXPO_PUSH_ACCESS_TOKEN` on the
   **staging Hub server**. The App Store bundle identifier is
   `org.siouxfallschurchofchrist.hub`. The Google Play package name is
   `org.thechurchcommons.hub` and must match the Android Firebase configuration.
3. From this directory, start the first iPhone build interactively with
   `npx eas-cli env:exec preview 'npx eas-cli build --platform ios --profile beta'`.
   The preview variables must be loaded before the beta Expo config is
   evaluated. Sign in to Apple in the terminal when Expo requests signing access.
   For Android, use the same command with `--platform android`.
   Upload the iOS build to TestFlight and the Android bundle to the internal
   test track. The first Android upload can be done in Google Play Console.
   The Android EAS submit configuration creates a draft internal release.
4. Before sharing tester links, check on both devices with sample accounts:
   - Approved members can sign in and see the same sample content as the web.
   - Pending, rejected, disabled, and signed-out users cannot open protected
     content. A regular member cannot change their role or the approval status.
   - A member can join and leave a full volunteer opportunity and submit a new
     opportunity for approval. Staff can see the proposed opportunity in the
     web approval queue.
   - A member can submit a directory entry with family details and a photo,
     and staff can review the pending entry. A basic user cannot submit or
     read directory entries.
   - A request author can edit or delete an update, archive a request, and
     restore it. A follower can unfollow an archived request without seeing
     private details.
   - View a calendar month, a service assignment, and a Life Group resource,
     then open a bulletin, sermon, podcast, and the giving page on both phones.
   - Password changes and email preferences also apply when signing in on
     the website.
   - Announcements and followed Prayer Request updates reach opted-in devices.
     Lock-screen text contains no announcement title or prayer details. Tapping
     an alert opens the corresponding section after sign-in.
   - Members can turn alerts off and send an account deletion request. Confirm
     that the request appears on the web admin's user-management screen.

Account deletion is a staff-reviewed request in this beta. Before store
submission, finish the deletion and retention workflow for associated data,
the public deletion entry point for Google Play, privacy disclosures, and
reviewer access. Resolve dependency audit findings and verify production rules
before directing a distributed app to live church data.

## Website and production rollout checklist

Update this checklist with each mobile release. Record changes to website
behavior, Hub APIs, Firebase rules, and production settings. Mark an item done
after verifying it against the production website and both apps. TestFlight
and Google Play beta uploads are separate from a production Hub deployment.

### December 10 beta, iOS 13 and Android 11

- **Mobile screens** — The calendar grid, sermon links, back arrows, announcement
  detail screen, and pull-to-refresh are implemented in the shared mobile app.
- [x] **Beta Hub** — Deployed the announcement date fix to the beta Hub used by
  both builds.
- [ ] **Production Hub** — Include the announcement date fix in the production
  rollout. Check that Home and the Announcements list open the matching item
  in both apps and that the main website still shows the correct dates.
- [ ] **Life Groups** — Bring over the mobile endpoint and verify the same
  published group and resources appear on the website and in both apps. Check
  who can see leader contacts and curriculum.
- [ ] **Staff review** — Bring over the mobile review endpoints. Verify that
  decisions on member access, Prayer Board submissions, and volunteer proposals
  appear in the corresponding website queues and that regular members cannot
  use those endpoints.

### Shared features to verify before connecting to live church data

- [ ] **Phone alerts** — Verify production device registration, Firestore rules
  for device tokens, Expo push credentials and server settings. Confirm a web
  announcement and a followed Prayer Request update each reach opted-in phones.
- [ ] **Volunteer sign-ups and proposals** — Verify the shared Hub endpoint
  saves joins and withdrawals consistently, respects capacity, and makes app
  proposals visible to staff on the website.
- [ ] **Account deletion** — Verify that app and web requests reach the website
  admin queue. Check the public request page and the staff deletion workflow.
- [ ] **Production access and data** — Verify that both clients point to the
  production Hub and Firebase project for a live release. Test an approved
  member, a pending account, and a staff account across web, iOS, and Android.

### Native staff workflows

- [ ] **Staff access** — Deploy and verify the Firestore rules that protect
  account approval and role fields, along with server-only email data and job
  records. Audit existing privileged accounts before turning on live access.
  Check an admin, service organizer, Life Group organizer, regular member, and
  signed-out visitor.
- [ ] **Attendance** — Deploy the staff endpoint. On both devices, record a
  count of zero and leave another household unmarked. Add visitor notes and an
  exemption. Verify the shared Sunday record on the website. Repeat offline and
  resolve a conflict after a website edit to the same household.
- [ ] **Announcements and email** — Configure production email and notification
  providers, then test with an isolated audience. Verify announcement publishing,
  subscriber email, web alerts, native alerts, and unsubscribe filtering. Check
  the website's authenticated Send Email and Email Lists workflows. Verify test
  copies, PDF and photo uploads, and delivery progress on both devices. Configure
  Firestore TTL on `mobileBroadcastChunks.expiresAt` for abandoned uploads.
- [ ] **Calendar** — Deploy the shared recurrence changes. Check one-time
  events, a recurring series spanning a daylight saving change, skipped dates,
  and each editing scope. Compare the website, both apps, and the calendar feed.
- [ ] **Life Groups and approvals** — Check that a household move updates both
  rosters together and that a leader household requires reassignment first.
  Verify approval decisions in the matching website queues. Full reshuffles
  and email list management remain in the website's staff dashboard.

### Email notification rollout

- [ ] **First phone sign-in** — Test on a fresh iPhone and Android app install.
  Confirm the offer appears after approval, opens the system request only after
  choosing to enable alerts, and stays dismissed after “Not now.”
- [ ] **Preferences** — Verify new accounts default to all email categories.
  Check saved off switches and global unsubscribes remain off. Verify that
  disabling phone topics does not change email or followed requests.
- [ ] **Weekly email** — Start with scheduled delivery Off. In Admin → Send
  Email → This Week at Church preview, review the content and send a test to
  the signed-in admin. Use Pilot before changing to live membership delivery.
- [ ] **Scheduling and service assignments** — Configure the scheduled job
  secret and verify timing in Sioux Falls across daylight saving changes.
  On a Vercel plan with hour-level scheduling, jobs may run later within
  the configured hour.
  Schedule beta with sample recipients and isolated credentials. Check one
  daily Prayer and Praise Digest, one reminder for an unconfirmed role,
  per-announcement delivery, and live suppression. Verify an unchanged
  assignment preserves its link and confirmation status. Deploy the new
  Firestore rules and web server as part of this change.

### Family Resources rollout

- [ ] **Website and API** — Deploy the shared Family Resources API and update
  the production Firestore rules. Manage entries in Manage Church → Content →
  Family Resources. Confirm that a published item appears on the signed-out
  website and that a regular member cannot modify the library.
- [ ] **iPhone and Android** — After deploying the API to the Hub used by the
  builds, verify Resources → Family Resources on both devices. Open a podcast
  and a video link, download a PDF, then confirm a website edit and removal
  appear in both apps.
