# The Apple side: accounts, builds and the Screen Time entitlement

This is the path from the Expo Go MVP to a real iOS app lock. Keep it for when
you decide to flip the switch.

## Do you need the $99 Apple Developer Program now?

**No - not today.** The whole MVP runs in Expo Go, which is free: no Apple
account, no build, no cost.

You need the $99/year membership when you want any of these:

| You want...                                            | $99 needed? |
| ------------------------------------------------------ | ----------- |
| Run the MVP in Expo Go on your iPhone                   | No          |
| A custom build (native modules Expo Go doesn't have)   | Yes         |
| The Screen Time / Family Controls lock                 | Yes         |
| Install a dev build on a physical iPhone via EAS        | Yes         |
| TestFlight or App Store distribution                   | Yes         |

Why: installing your own app on a physical iPhone requires Apple code signing.
A free Apple ID can only sign 7-day-expiring apps through Xcode on a Mac - not
available from Windows or EAS - and free "personal teams" cannot receive
entitlements like Family Controls at all.

## When you're ready: build track

1. **Enroll** in the Apple Developer Program at
   https://developer.apple.com/programs ($99/year). Approval is usually 1-2 days.
2. **Expo account** (free) + login:
   `npx eas-cli login`
3. **Add the dev client** to the project:
   `npx expo install expo-dev-client`
4. **Build for your iPhone:**
   `npx eas-cli build --profile development --platform ios`
   EAS asks you to sign in to Apple, registers your device, and creates the
   certificates and provisioning profile for you.
5. **Install** from the build page link/QR (no Mac needed).

## The Screen Time entitlement

The lock uses Apple's Screen Time APIs (`FamilyControls`, `ManagedSettings`,
`DeviceActivity`). They are gated by the `com.apple.developer.family-controls`
entitlement:

- **Development builds**: add the Family Controls capability to the App ID and
  you can develop and test on your own iPhone.
- **Distribution (TestFlight / App Store)**: the Apple Developer Account Holder
  must request the Family Controls (Distribution) entitlement at
  https://developer.apple.com/contact/request/family-controls-distribution
  Approval is manual, typically days to a few weeks. If you add app extensions
  (Device Activity Monitor/Report, Shield Action/Configuration), each extension
  bundle ID needs the capability too.

Request text you can adapt:

> Shelf is a personal focus tool that helps readers stay in a book instead of
> scrolling. During a reading session the user can shield social media, video
> and browser apps they selected themselves using FamilyControls and apply the
> shield with ManagedSettings, while DeviceActivity schedules the session
> windows. All usage data stays on the device; it is never used for advertising
> or profiling.

## What's left to build in code after the account exists

- A local Expo module (Swift) exposing: authorize, app picker, shield on/off,
  session schedule.
- A config plugin adding the Family Controls capability + app extensions.
- The JS layer that starts a lock when a focus session starts.

## Free alternatives while you wait

- **Windows lock prototype** - block browsers/social apps on this machine during
  a session. No gate, testable today.
- **Android** - accessibility-based blocking works without any paid account
  (needs an Android device or emulator).
