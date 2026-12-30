# WattHood mobile • Stage 21

Step 354 adds an offline Expo Router app for trying the booking flow from both sides. The sample day stays at 9 AM IST. Choose a charger, choose a time, request a slot, and use Host to accept or decline. Return to Bookings to reveal a fictional entrance. Change tabs, leave the app, wait 30 seconds or cancel to hide it. Reload to start again.

All data is in memory. The role switch is a demonstration control. It grants no access to an account or a real charger. The app makes no booking requests to WattHood. There is no live map, GPS, microphone, authentication, messaging, payment or analytics integration. Device typography follows system settings. The colors follow the shared Electric Forest tokens.

## Test without installing packages

From the repository root use Node 24.24 or newer.

```powershell
node.exe --test scripts/mobileDemo.test.mjs
```

The separate HTML in the Step 354 ZIP renders the same screen components through a browser adapter. Open it locally for a quick walkthrough. It is outside the mobile app and never ships to GitHub Pages.

## Try Expo in a disposable directory

The optional Check-Expo.ps1 in the Step 354 kit copies only the verified preview sources outside Git. It downloads public dependencies from npm, checks TypeScript and exports the Android JavaScript bundle there. It leaves the working copy, lockfile and dependencies in that temporary preview folder so you can use npm.cmd run web from that folder. The version ranges target Expo SDK 57. Review and commit a verified lockfile before relying on repeatable builds. No EAS login is needed.

## Before distribution

The preview package identifier world.watthood.preview is temporary. Do not submit this demo to Play. Choose the production application ID before the first upload and keep signing material outside Git. Connect a dedicated test environment with server-side authorization. Remove role switching and fixtures from any distribution build. Verify duplicate booking prevention across devices, host acceptance, location expiry and cancellation, account deletion and privacy disclosures. Test a signed build on physical Android devices before inviting users. An Expo JavaScript export is not an installable APK or a signed AAB.
