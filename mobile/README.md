# ChatSphere Android (Capacitor)

Thin Capacitor v7 Android shell (`app.chatsphere.mobile`) wrapping the live hosted ChatSphere server so Next.js API routes, NextAuth sessions, Prisma, and Socket.IO work natively on Android.

## Prerequisites
- **Node.js** >= 20
- **Java JDK 17 or 21** (`JAVA_HOME` set; Gradle 8 does not support JDK 25 cleanly)
- **Android SDK / Android Studio** (`ANDROID_HOME` configured, Platform SDK 35 + Build Tools)

## Configure & Sync Server URL
Point Capacitor at your deployed HTTPS ChatSphere URL (or `http://10.0.2.2:3412` when testing in Android Emulator):

```powershell
$env:CAPACITOR_SERVER_URL="https://your-chatsphere-domain.vercel.app"
npm run android:sync
```

## Build APK
```powershell
# Debug APK -> mobile/android/app/build/outputs/apk/debug/app-debug.apk
npm run android:debug

# Unsigned Release APK -> mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk
npm run android:release
```

## Notes
- **Calls, Mic & Files**: `MainActivity` + `AndroidManifest.xml` configure camera, microphone, vibration, notifications, WebRTC playback, and WebView history back navigation.
- **Google OAuth**: Google blocks `accounts.google.com` inside Android System WebView. Email + Password login and the 4-digit PIN work natively; to enable Google sign-in inside the APK, wire `@codetrix-studio/capacitor-google-auth` / native Google Credential Manager with a backend token exchange.
- **Signing for Distribution**: Sign `app-release-unsigned.apk` with Android Studio (*Build -> Generate Signed App Bundle / APK*) or `apksigner` using a release `.keystore` (keep `.keystore` files out of git).
