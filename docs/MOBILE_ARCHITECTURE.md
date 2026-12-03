# Mobile architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

## 3. Final Development Strategy

- Develop a responsive web application first.
- Develop a separate Admin Control Center.
- Build a dedicated cross-platform mobile application using React Native, Expo and TypeScript.
- Support both Android and iOS from a common mobile codebase.
- Do not use Capacitor or simply wrap the website inside a WebView.
- Reuse platform-independent business logic, API contracts, validation schemas and design tokens where practical.
- Develop dedicated native mobile UI components.
- Use one centralized backend and database.
- Begin with a modular monolith, not microservices.
- Eventually publish on Google Play Store and Apple App Store.

All applications must remain synchronized through the same backend APIs and database.

## 6. Mobile Application Performance Requirements

One of our highest priorities is developing a very smooth and premium Android and iOS application.

Performance targets:

- Target stable 60 FPS interactions on supported devices.
- Support higher refresh rates, including 90 Hz and 120 Hz, where hardware, operating systems and implementation permit.
- Minimize application startup time.
- Maintain responsive gestures and animations.
- Optimize performance on budget and mid-range devices.
- Reduce unnecessary battery consumption.
- Avoid unnecessary network requests.
- Minimize unnecessary component re-rendering.

Implementation requirements:

- Use the React Native New Architecture where supported by our dependencies.
- Use Hermes where supported and appropriate.
- Use React Native Reanimated for optimized animations.
- Use React Native Gesture Handler for smooth gestures.
- Use virtualized lists for large datasets.
- Use FlashList where beneficial and compatible.
- Optimize map markers and use clustering when necessary.
- Optimize images and enable appropriate caching.
- Implement pagination and lazy loading.
- Use TanStack Query for caching and server state synchronization.
- Use debouncing for search operations.
- Avoid unnecessary global state.
- Avoid blocking the JavaScript and UI threads.
- Use native-thread animations where appropriate.
- Minimize unnecessary background location activity.
- Handle slow and unstable internet connections gracefully.
- Provide cached data where safe.
- Never present stale charger availability as guaranteed availability.
- Prevent duplicate actions during network retries.
- Support system accessibility and reduced-motion preferences.
- Use haptic feedback for meaningful interactions.
- Test production release builds, not only development builds.
- Profile performance and resolve bottlenecks based on measurements.

Performance targets are engineering goals, not guaranteed results.

The final mobile application should feel like a dedicated premium mobile product, not a converted website.

## 14. Authentication Architecture

Features:

- Email/mobile registration
- Password hashing with bcrypt
- Email and mobile verification
- JWT access tokens
- Rotating refresh tokens
- Persistent login
- Server-side session revocation
- Forgot and reset password
- Logout from current device
- Logout from all devices
- Role-based authorization
- Resource ownership authorization
- Account suspension
- Account deletion

Proposed access token validity: 15 minutes.

Proposed refresh session validity: 30 days.

### Web Authentication

- Store refresh tokens using Secure, HttpOnly cookies in production.
- Keep access tokens in memory.
- Apply appropriate CSRF protections.
- Configure restricted CORS origins.
- Avoid storing long-lived authentication tokens in localStorage.

### Android and iOS Authentication

- Store refresh credentials using OS-backed secure storage.
- Use Expo SecureStore where appropriate.
- Do not store sensitive credentials in AsyncStorage.
- Restore valid sessions when the application restarts.
- Automatically refresh expired access tokens.
- Handle simultaneous token refresh requests safely.
- Remove credentials when users log out.
- Revalidate sessions when appropriate after returning from the background.

### Admin Authentication

- Separate administrator credentials
- Mandatory two-factor authentication
- Restricted permissions
- Shorter session lifetime
- Administrative audit logging
- Reauthentication for sensitive financial operations
- No public administrator registration

Never trust frontend route protection as the only security mechanism.

## 16. Socket.IO and Notification Architecture

Main real-time events:

- booking:new
- booking:accepted
- booking:rejected
- booking:expired
- booking:cancelled
- charger:availability_changed
- session:started
- session:meter_updated
- session:completed
- payment:successful
- payout:completed
- host:verified
- notification:new
- admin:activity

Use authenticated sockets and server-authorized rooms.

Store notifications persistently and use a durable notification outbox for delivery attempts and retries.

REST APIs and the database are the source of truth.

Socket.IO provides real-time updates.

Clients must resynchronize after reconnecting.

### Web Notifications

- Firebase Cloud Messaging
- Service workers
- Browser notification permissions
- In-app notification center

### Android Notifications

- Expo Notifications
- Firebase Cloud Messaging
- Android notification channels
- Runtime notification permissions
- Background notification handling
- Deep links to booking details

### iOS Notifications

- Expo Notifications
- Apple Push Notification service
- iOS notification permissions
- Appropriate notification categories
- Background notification handling where supported
- Deep links to booking details

### Notification Requirements

- Notify hosts without requiring GPS permission.
- Support multiple registered devices.
- Handle expired and rotated push tokens.
- Remove device registrations when appropriate.
- Avoid duplicate notifications.
- Respect user notification preferences.
- Retry failed transient delivery attempts.
- Respect booking expiry deadlines.
- Avoid exposing sensitive information on lock screens.
- Track provider acceptance, delivery information where available, and user-read status separately.

The system must not guarantee push delivery when the operating system restricts it, the device is offline or notification permissions are disabled.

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
