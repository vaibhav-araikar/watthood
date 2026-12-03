# Deployment requirements

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

## 20. Local Development Ports

- Frontend: 5173
- Admin panel: 5174
- Backend: 5000
- API base: http://localhost:5000/api/v1
- Socket.IO: Port 5000
- Mobile Metro development server: Typically 8081

Keep development, staging and production environments separate.

For physical mobile device testing, use an accessible development API address rather than localhost.

For Android emulator testing, use the appropriate emulator-to-host networking configuration.

Production clients must use HTTPS APIs.

## 24. Mobile Deployment Requirements

### Android

- Configure application package identifier.
- Configure Android app permissions.
- Configure Firebase integration.
- Configure notification channels.
- Configure application icons and splash screens.
- Configure signing credentials.
- Generate signed Android App Bundle.
- Test release builds.
- Complete required Play Store testing.
- Prepare store listing.
- Complete data safety declarations.
- Submit for review.
- Publish after approval.

### iOS

- Configure application bundle identifier.
- Configure Apple Developer account.
- Configure signing certificates and provisioning profiles.
- Configure APNs credentials.
- Configure iOS permission descriptions.
- Configure application icons and splash screens.
- Generate iOS builds using EAS Build or Xcode.
- Test on real iPhones.
- Distribute beta builds through TestFlight.
- Prepare App Store listing.
- Complete privacy disclosures.
- Submit for App Store review.
- Publish after approval.

Proposed application identifier: com.watthood.app.

Confirm identifier availability before production configuration.

The mobile application must support both platforms without assuming that Android-specific behavior will automatically work on iOS.

Verify the current publication requirements for both stores when preparing releases.

## 26. Pending Production Requirements

Before commercial operation, validate:

- Electrical safety and charger installation
- Metering accuracy and suitability for billing
- Applicable Indian and Maharashtra charging regulations
- Residential charging facility commercial-use eligibility
- Property authorization
- Geocoding provider licensing
- Marketplace payment approval
- Host settlement onboarding
- Payment gateway native SDK compatibility
- Tax and accounting requirements
- Insurance and liability
- Public rollout payment risk
- User privacy and data protection requirements
- Google Play Store publication requirements
- Apple App Store publication requirements
- Android and iOS notification policies
- Mobile performance on real devices

The initial architecture is complete, but these external requirements remain pending.

Do not activate real charging payments or unrestricted commercial operations until the necessary validations have been completed.
