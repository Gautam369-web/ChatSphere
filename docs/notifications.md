# ChatSphere notifications

## Turn on alerts

Open Settings → Notifications & Sounds. Turn on Message Notifications and choose Enable Alerts. Allow notifications in the OS or site permissions. If blocked, change the permission for this site in your browser or use Android Settings → Apps → ChatSphere → Notifications. Check that the chat is unmuted and Do Not Disturb is off.

- Test Alert requests a local notification. It does not prove that background delivery works.
- Test Push sends to every registered device for the signed-in account. The count reports provider acceptance, not delivery. Check the target device with the app in the background.
- For a real test, use two separate accounts. Send a direct message from the first to the second, then tap the notification on the second device. Check the correct conversation opens. Do not force-stop the app.

## Browser delivery

Use HTTPS in production or localhost for development. A service worker receives Web Push. The server reads VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY together, or generates and stores a pair in the database PushConfig table. Keep the existing pair stable across deployments. Set VAPID_SUBJECT to a monitored mailto address. Do not expose private keys in client-side variables.

## Android background delivery

1. Register the exact Android package app.chatsphere.mobile in Firebase. Download google-services.json to mobile/android/app/google-services.json before building. The Android build skips Firebase setup when the file is missing. The GitHub Android workflow accepts GOOGLE_SERVICES_JSON_BASE64 as a repository secret.
2. Enable Firebase Cloud Messaging HTTP v1 for the same project and give the server service account permission to send messages. Store its JSON as the server-only FIREBASE_SERVICE_ACCOUNT_JSON environment variable in Vercel. Alternatively set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY. Never include the service-account key in the APK, a public variable or Git.
3. Redeploy the web server. Sync Capacitor and rebuild and install the signed APK with the client config. Sign in and allow notifications. Android registers its token through /api/push/subscribe. Check the notification diagnostics for a token and an FCM subscription. Subscription counts cover the account across devices.
4. If local alerts work but background alerts fail, verify both Firebase configs belong to the same project, the token registered, and the server can send. Check server delivery errors without sharing tokens or keys.

The message API skips muted conversations and users who disabled notifications. Foreground socket messages and background push are separate delivery paths.

[Android setup](https://firebase.google.com/docs/cloud-messaging/android/client) · [Server authorization](https://firebase.google.com/docs/cloud-messaging/auth-server) · [Browser Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)
