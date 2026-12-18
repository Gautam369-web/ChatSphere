# ChatSphere authentication review and rollout

## Before deployment

The production site is https://dosox.vercel.app. The public provider list advertises Google, credentials and the mobile handoff. This confirms discovery only. The changes in this checkout need a coordinated web and socket release.

1. Set NEXTAUTH_URL to https://dosox.vercel.app in Vercel. Store a private random NEXTAUTH_SECRET there. Rotate it if the old fallback or sample was ever used. Rotation signs out existing sessions.
2. Use a Google Web application OAuth client. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the server environment. Register the exact redirect URI https://dosox.vercel.app/api/auth/callback/google and origin https://dosox.vercel.app. Use a separate localhost redirect for development. Keep secrets out of the APK and public environment variables.
3. Generate an independent random SOCKET_INTERNAL_SECRET and set the same value in Vercel and the socket service. Generate each secret separately with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Set NEXT_PUBLIC_SOCKET_URL to your HTTPS socket host before building the web app. Set SOCKET_INTERNAL_URL if the server needs a separate internal address. Both services need DATABASE_URL for the same PostgreSQL database.
4. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and EMAIL_FROM for TLS email. Leave ADMIN_ALERT_EMAIL unset unless an approved administrator should receive account alerts. Verify delivery to a controlled inbox. There is no simulated OTP or reset link fallback.
5. Deploy both services during the same maintenance window. Old clients need a refresh to get signed socket tickets. Previous OTPs, reset links and pending app returns must be requested again. No Prisma schema migration is required.
6. For a new Android build, use the existing signing key, increment the release version and code, and sync Capacitor with CAPACITOR_SERVER_URL=https://dosox.vercel.app/chat. Build with JDK 21 and Android SDK 35. Follow the existing Android workflow for signing.

## Acceptance checks

- Register a test email. Confirm that the latest code works once, the password field supports autofill and a wrong password returns a generic message. Check reset delivery, success, rejection of the old password and rejection of the used link.
- Sign in with a new Google account and again with the same account. Confirm the same user ID and profile. A password account with the same email must sign in by password. Automatic account merging is disabled. Check the account picker, denied consent and retry.
- On Android, launch Google from the APK, select an account in the browser and return automatically or tap Open ChatSphere. Verify that the app shows the intended account and PIN prompt. Try cancelling, reopening, returning after two minutes, and returning after Android terminates the app process. Confirm the browser session closes and the app stays signed in.
- Verify delivery, read receipts, group changes and calls between two test devices. Reconnect one device. Confirm unsigned clients cannot join private chat and instant rooms still work.

## Coverage and outstanding risks

The local review focused on credential login, registration, OTPs, password recovery, Google OAuth, the Android bridge, admin authorization, socket identity, guest isolation and npm dependencies. It was not an exhaustive audit or a production penetration test.

- Authentication limits are per process. Add shared limits across Vercel instances for login, registration, email delivery, verification and PIN attempts.
- Password reset changes the password but previously issued JWTs can remain valid. Add per-user session revocation before relying on reset to end all sessions. The PIN gate is a client-side screen lock.
- Socket room membership is cached for the connection. Enforce immediate eviction after membership removal and validate individual event recipients, message ownership and call permissions against durable records. Presence visibility needs a separate privacy review.
- Review Android bridge exposure to embedded frames, production OAuth consent configuration, release signing and offline cache isolation on real devices. Browser simulation does not test Android intent routing.
- Dependency audit results cover npm manifests only. Review native Gradle dependencies separately.

## References

- [Google guidance on verified identities](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
- [OWASP password recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
