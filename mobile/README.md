# ChatSphere Android (Capacitor)

Thin Capacitor v7 Android shell (`app.chatsphere.mobile`) wrapping the live hosted ChatSphere server so Next.js API routes, NextAuth sessions, Prisma, and Socket.IO work natively on Android.

## Prerequisites
- **Node.js** >= 20
- **Java JDK 21** (`JAVA_HOME` set; Capacitor 7 targets `JavaVersion.VERSION_21`)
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
- **Google OAuth** opens the system browser from the APK. The app keeps a random verifier, then exchanges the one-time return code in the WebView. See [deployment and device checks](../docs/auth-rollout.md).
- **Signing for Distribution**: Sign `app-release-unsigned.apk` with Android Studio (*Build -> Generate Signed App Bundle / APK*) or `apksigner` using a release `.keystore` (keep `.keystore` files out of git).
