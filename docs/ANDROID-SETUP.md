# Android: running Shelf and enabling the focus lock

## Today: run it in Expo Go (no build needed)

1. Install **Expo Go** from the Play Store.
2. On this PC: `npx expo start`
3. Scan the QR from inside Expo Go (same Wi-Fi as the PC).

Everything in the reader works: EPUB/PDF/TXT, bookmarks, highlights, words,
dictionary, TOC, focus sessions. What Expo Go cannot do is the **hard lock** -
Expo Go doesn't include our blocker module.

## The hard lock: a development build

Android blocking uses an Accessibility Service (`modules/blocker`):

- While a session runs, the service watches which app comes to the foreground.
- If it is on the blocklist (Instagram, TikTok, YouTube, Chrome, ...), it is
  sent straight back to the home screen.
- The blocklist and the session end time live in shared preferences written by
  the app, so the lock keeps working even if the JS side is killed.

No root, and unlike iOS, no paid developer account is needed.

### Build it (cloud build - no Android Studio on this PC)

You need a free Expo account: https://expo.dev/signup

```bash
npx eas-cli login
npx expo install expo-dev-client
npx eas-cli build --profile development --platform android
```

EAS builds an APK in the cloud (~10-15 min on the free tier) and gives you a
download link. Install the APK on the phone (allow "install unknown apps" for
your browser/file manager once).

For later "just give me an APK without dev tools":

```bash
npx eas-cli build --profile preview --platform android
```

### After installing

1. Open Shelf, start a focus session.
2. On the lock-in screen, tap **Open Accessibility settings**.
3. Enable **Shelf focus lock** (Settings → Accessibility → Downloaded apps →
   Shelf focus lock).
4. Start reading - blocked apps now bounce to home while the session runs.

### Lock mode (strict hardcore vs blocklist)

Shelf → **Lock mode**:

- **Strict hardcore** (default): every app is blocked during a session except
  Shelf itself, the launcher, system essentials, and the apps you tick under
  "Apps you can keep" (dialer, messages, ...). The system Settings app is
  never kept - it is where this service gets switched off. Strict mode only
  closes real apps (packages with a launcher icon): the keyboard, system
  dialogs, share sheets and call surfaces are never bounced, so Shelf can
  never be closed by its own lock.
- **Blocklist**: only the apps you tick under "Apps to block" are blocked.

Changing these settings needs the commitment passcode when one is set, so the
lock cannot be dismantled between sessions.

### If blocking stops working

Installing an app update kills the running accessibility service, and Android
then keeps it in a "crashed" state - it shows as enabled but never receives
events, so nothing is blocked. Fix: toggle **Shelf focus lock** off and on again
in Settings → Accessibility. (You can check with
`adb shell dumpsys accessibility`: the service must be under "Bound services",
not "Crashed services".)

The picker lists your installed apps (needs `QUERY_ALL_PACKAGES`, declared in
the module manifest).

### Permissions used

| Permission | Why |
| --- | --- |
| Accessibility service (user-granted) | Detect the foreground app and close blocked ones |

No internet permission beyond the app's own downloads, no device admin, no root.

## Files

```
modules/blocker/
  android/src/main/java/expo/modules/blocker/
    BlockerModule.kt             # JS bridge: session start/end, settings
    ShelfAccessibilityService.kt # watches the foreground app
  android/src/main/AndroidManifest.xml
```

JS side: `src/lib/blocker.ts` - every call is a no-op inside Expo Go, so the
same code runs in both.
