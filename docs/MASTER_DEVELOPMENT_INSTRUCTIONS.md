# WattHood — Master Development Instructions (Final)

## 1. Project Introduction

We are building a production-oriented peer-to-peer EV charging marketplace named **WattHood**.

**Tagline:** Power Together. Drive Further.

Our architecture, MVP requirements, branding, main application UI and admin panel UI have already been planned and approved in a separate architecture conversation.

This conversation is exclusively for coding, implementation, debugging, testing and deployment.

Our ultimate goal is to build a scalable commercial product and launch it on both Google Play Store and Apple App Store.

We are not building an ordinary college-level demonstration project. We want a premium, reliable, secure and extremely smooth application.

## 2. Business Model

WattHood connects EV drivers with nearby registered and verified charging hosts.

When an EV driver's battery is running low:

1. The driver opens WattHood.
2. The application finds nearby compatible private charging points.
3. The driver sends a charging request.
4. The charger owner receives a notification.
5. The host accepts the request after confirming safe physical access.
6. The driver visits the host's charging location.
7. The driver charges using the host's existing charger and electrical supply.
8. WattHood calculates the bill using verified energy consumption.
9. The driver pays the host's charging amount plus WattHood's convenience fee.
10. The host receives their charging earnings, and WattHood earns its convenience fee.

This is not direct vehicle-to-vehicle charging and is not primarily a public charging station locator.

Example:

- Electricity consumed: 10 kWh
- Host rate: ₹15/kWh
- Host charging amount: ₹150
- Illustrative convenience fee: 10% = ₹15
- Driver pays: ₹165
- Host receives: ₹150
- WattHood earns: ₹15

The convenience fee must be added to the host's charging amount, not deducted from it.

Applicable taxes and processing charges require separate accounting.

The actual convenience fee percentage is not yet finalized and must be configurable through the admin panel.

Completely immobilized vehicles requiring roadside assistance are outside the initial MVP.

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

## 4. Final Technology Stack

### Web Application

- Programming language: JavaScript
- Framework: React.js
- Build tool: Vite
- Styling: Tailwind CSS
- Icons: Lucide React
- Typography: Plus Jakarta Sans
- Routing: React Router
- API communication: Axios
- Server state management: TanStack Query

### Backend

- Programming language: JavaScript
- Runtime: Node.js
- Framework: Express.js
- Database: MongoDB Atlas
- ODM: Mongoose
- Authentication: JWT
- Password hashing: bcrypt
- Persistent authentication: Rotating refresh tokens
- Verification: Email and mobile OTP
- Real-time communication: Socket.IO
- API architecture: REST
- API documentation: Swagger / OpenAPI
- API testing: Postman

### Admin Control Center

- Programming language: JavaScript
- Framework: React.js + Vite
- Styling: Tailwind CSS
- Icons: Lucide React
- Routing: React Router
- Charts: Recharts or another compatible chart library
- Server state management: TanStack Query
- Real-time communication: Socket.IO

### Android and iOS Mobile Application

- Programming language: TypeScript
- Framework: React Native
- Development framework: Expo
- Navigation: Expo Router
- Styling: React Native StyleSheet or NativeWind
- Icons: Lucide React Native
- Animations: React Native Reanimated
- Gestures: React Native Gesture Handler
- Server state management: TanStack Query
- Client state management: Zustand where necessary
- Maps: React Native Maps or another suitable native map library
- GPS: Expo Location
- Push notifications: Expo Notifications with appropriate FCM/APNs integration
- Secure storage: Expo SecureStore
- Camera: Expo Camera
- Image selection: Expo ImagePicker
- Image optimization: Expo Image
- Haptic feedback: Expo Haptics
- Native development builds: Expo Development Client
- Android and iOS builds: EAS Build
- Store submissions: EAS Submit or supported manual submission workflows

Use native development builds when required by payment SDKs, map integrations or other native modules. Do not assume every feature will work inside Expo Go.

### External Services

- Maps: Google Maps or another compatible map provider
- Geocoding: Provider explicitly permitting permanent coordinate storage
- Nearby search: MongoDB GeoJSON and 2dsphere indexes
- Payments: Razorpay Route, subject to marketplace approval
- Mobile payments: Compatible Razorpay native SDK integration
- Image storage: Cloudinary
- Sensitive document storage: Restricted private storage
- Push notifications: Firebase Cloud Messaging, Apple Push Notification service and suitable Expo integrations
- Email OTP: Suitable email delivery provider
- SMS OTP: Suitable SMS verification provider

### Development and Deployment

- IDE: VS Code
- Version control: Git
- Repository hosting: GitHub
- Android development tools: Android Studio
- iOS builds: EAS cloud builds or Xcode on macOS
- Proposed web hosting: Vercel
- Proposed backend hosting: Render
- Database hosting: MongoDB Atlas
- Mobile distribution: Google Play Store and Apple App Store
- CI/CD: GitHub Actions
- Error monitoring: Sentry or another suitable monitoring service

Use supported, compatible dependency versions and consult official documentation where necessary.

Do not install unnecessary libraries during initial project setup.

## 5. Approved Design System

Brand identity: **Electric Forest**

Color palette:

- Primary: #38E88A
- Primary hover: #24C875
- Primary light: #92F5BC
- Main background: #080D0B
- Brand background: #101B17
- Card background: #14221B
- Elevated background: #203229
- Input background: #19271F
- Border: #2B4034
- Primary text: #FFFFFF
- Secondary text: #A0B3A8
- Text on primary: #080D0B

Design rules:

- Premium dark theme
- Modern, minimal and futuristic design
- Mobile-first responsive layouts
- Plus Jakarta Sans typography
- Consistent Lucide icons
- 16px/dp card radius
- 10px/dp button and input radius
- Smooth and meaningful animations
- Consistent spacing and typography
- Desktop sidebar navigation
- Mobile bottom navigation
- Native mobile gestures
- Native-feeling bottom sheets
- Accessible touch targets
- Skeleton loading states
- Meaningful empty states
- Clear error states
- Consistent design across driver, host and admin interfaces
- Use our approved WattHood logo asset when supplied

Maintain the approved Electric Forest branding throughout every application.

Do not unnecessarily redesign approved interfaces.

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

## 7. Application Roles

One normal user account supports both Driver Mode and Host Mode.

Every new user starts as a driver. Hosting privileges are granted after verification.

Roles:

- Guest
- Driver
- Pending Host
- Verified Host
- Super Admin

Administrators have separate identities and authentication.

Public admin registration is prohibited.

Driver and Host mode switching is a UI preference and must not independently grant additional backend permissions.

## 8. Driver Features

- Registration and login
- Email and mobile verification
- Persistent authentication
- Vehicle registration and management
- Select default vehicle
- Nearby charger discovery
- Map and list views
- Connector compatibility filtering
- Distance, price and availability filtering
- Charger details
- Charge Now requests
- Scheduled charging bookings
- Real-time booking status
- Navigation after confirmation
- Arrival OTP verification
- Charging session management
- Meter reading confirmation
- Billing and online payments
- Digital receipts
- Charging history
- Reviews and ratings
- Real-time notifications
- Background push notifications
- Profile and settings
- Help and dispute reporting
- Account deletion

## 9. Host Features

- Become a Host
- Host identity verification
- Property authorization verification
- Register one or multiple chargers
- Register fixed charger address
- Convert address into geographic coordinates
- Confirm charger position on map
- Upload charger photographs
- Upload required verification evidence
- Set connector type
- Set charging power
- Set charging price per kWh
- Set operating hours
- Toggle charger availability
- Manage immediate booking preferences
- Manage scheduled booking preferences
- Receive booking notifications
- Receive background push notifications
- Accept or reject charging requests
- Confirm safe physical charger access
- Manage charging sessions
- Submit meter readings and evidence
- Track earnings and payouts
- View charging history
- Manage reviews
- Manage notification preferences

## 10. Important Location Feature

The charger location and charger owner's current location are completely independent.

The host registers the permanent address where the charging equipment is installed, such as:

- Home
- Workplace
- Apartment
- Other authorized property

Convert the address into coordinates using a suitable geocoding service.

Allow the host to confirm the map pin.

Use a coordinate source that explicitly permits permanent storage for our use case.

Store coordinates using MongoDB GeoJSON with longitude first and latitude second.

Use MongoDB 2dsphere indexing to discover nearby chargers based on the driver's current or manually selected location.

The host's live GPS location is NOT required.

Hosts must be able to receive charging requests even when:

- Their phone's GPS is off.
- They are away from their home.
- They are in another city.
- The app is in the background, where supported.
- Their phone screen is locked, where supported.

Use Socket.IO for connected applications.

Use appropriate background push notification integrations for web, Android and iOS.

Push notifications depend on internet connectivity, valid device registration, notification permissions and operating system restrictions.

Do not continuously track charger owners.

Show approximate charger locations before booking confirmation.

Reveal exact addresses and precise navigation coordinates only to authorized booking participants.

Prevent privacy leakage through precise public coordinates or unnecessarily precise distance responses.

Proposed search radius options:

- 2 km
- 5 km
- 10 km
- 20 km

Use straight-line distance for initial discovery and supported routing services for actual driving distance and directions.

Changing a registered charger's physical address must require renewed location verification.

## 11. Booking Architecture

Support two booking types:

- Charge Now
- Scheduled Charging

Booking statuses:

- Requested
- Confirmed
- Rejected
- Expired
- Cancelled
- In Progress
- Completed
- No Show

Proposed immediate booking request expiry: 5 minutes.

Prevent overlapping bookings using unique charger/time-slot indexes and atomic database transactions.

Prevent concurrent active sessions on a single charging connector.

At confirmation, lock the agreed charging rate, convenience fee and applicable pricing terms.

Require driver approval if quoted pricing changes.

Arrival verification uses a single-use OTP.

Backend authorization and database state must control all booking transitions.

An expired or cancelled booking must never be accepted through an outdated notification.

The host must confirm physical charger access before accepting a request.

If a host rejects a request or does not respond, suggest other eligible nearby chargers.

## 12. Charging and Metering Architecture

### Development Environment

- Use simulated charging data.
- Use sandbox payments only.
- Never permit simulated readings to generate real customer charges.
- Clearly label simulated readings in development interfaces.

### Initial Controlled Pilot

- Use a suitable verified dedicated energy meter.
- Record initial and final meter readings.
- Collect photographic evidence.
- Allow both driver and host to confirm readings.
- Route disagreements to dispute resolution.
- Validate meter identity and reading consistency.

### Future Integration

- Support compatible smart chargers.
- Support OCPP integrations where appropriate.
- Support automated meter readings.
- Support real-time energy monitoring when hardware permits.
- Do not assume direct vehicle BMS access.

Billing formulas:

Energy consumed = Final meter reading - Initial meter reading.

Host charging amount = Energy consumed × Host rate.

Convenience fee = Host charging amount × Applicable platform fee percentage.

Total payable = Host charging amount + Convenience fee + Applicable taxes or disclosed charges.

The backend calculates and validates every financial amount.

Manual meter mode cannot automatically report live electricity consumption.

Software session controls cannot remotely switch physical charging equipment unless a supported hardware integration is available.

Do not display fabricated battery percentages or real-time energy readings.

## 13. Database Architecture

The initial architecture contains 24 planned MongoDB collections:

1. users
2. vehicles
3. hosts
4. chargers
5. bookings
6. bookingSlots
7. chargingSessions
8. meterReadings
9. transactions
10. payouts
11. reviews
12. notifications
13. disputes
14. admins
15. auditLogs
16. platformSettings
17. authSessions
18. otpChallenges
19. notificationDevices
20. notificationOutbox
21. invoices
22. paymentEvents
23. refunds
24. financialLedger

Use appropriate:

- ObjectId relationships
- Timestamps
- Validation rules
- Unique indexes
- Geospatial indexes
- Compound indexes
- Expiration policies
- Database transactions
- Data ownership checks

Store money in integer paise.

Store energy in integer Wh.

Store percentage fees in basis points.

Store timestamps in UTC and convert them appropriately for display.

Use server-side calculations, explicit rounding rules and atomic transactions where required.

Financial records must remain auditable.

Do not create all 24 models immediately. Build them module by module.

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

## 15. REST API Architecture

Base path: /api/v1

API modules:

- /auth
- /users
- /vehicles
- /hosts
- /chargers
- /locations
- /bookings
- /sessions
- /payments
- /payouts
- /reviews
- /notifications
- /disputes
- /webhooks
- /admin

Core operations include:

- POST /auth/register
- POST /auth/login
- POST /auth/refresh
- GET /users/me
- POST /vehicles
- POST /hosts/apply
- POST /chargers
- POST /locations/geocode
- GET /chargers/nearby
- GET /chargers/:id
- GET /chargers/:id/availability
- PATCH /chargers/:id/location
- POST /chargers/:id/confirm-location
- POST /bookings/estimate
- POST /bookings
- POST /bookings/:id/accept
- POST /bookings/:id/reject
- POST /bookings/:id/cancel
- POST /bookings/:id/verify-arrival
- POST /sessions/start
- POST /sessions/:id/meter-readings
- POST /sessions/:id/stop
- GET /sessions/:id/bill
- POST /payments/order
- POST /webhooks/payments
- GET /payments/history
- GET /payouts/me
- POST /notifications/devices
- DELETE /notifications/devices/:id
- GET /admin/dashboard

Follow consistent API response formats, HTTP status codes, input validation, error handling, pagination and request tracking.

Maintain API compatibility across web, Android and iOS versions.

Use OpenAPI documentation as a shared API contract.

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

## 17. Payment Architecture

Use Razorpay test mode during development.

Preferred production marketplace integration: Razorpay Route, subject to onboarding and approval.

Support:

- Server-generated payment orders
- Web checkout
- Compatible native Android checkout
- Compatible native iOS checkout
- UPI and other supported payment methods
- Signed webhook verification
- Idempotent payment processing
- Host linked-account onboarding
- Host settlement tracking
- Digital receipts
- Refunds
- Financial reconciliation
- Append-only financial ledger

Do not store card information or create an unauthorized internal wallet.

Payment success and host settlement success are separate statuses.

Payment after verified charging is proposed for a controlled pilot.

Evaluate advance payment or payment authorization before unrestricted public launch to protect hosts against non-payment.

Validate that the selected native payment SDK supports both Android and iOS and is compatible with Expo development builds.

Review applicable app store payment policies for real-world charging services before publishing.

All payment amounts must be calculated by the backend.

Never trust a client-side payment success response without appropriate server-side verification.

## 18. Admin Control Center

Build a separate React + Vite application with the approved Electric Forest theme.

Modules:

- Overview dashboard
- User management
- Host approval
- Charger approval
- Location verification
- Booking monitoring
- Active session monitoring
- Transaction monitoring
- Host payouts
- Revenue management
- Analytics
- Notification monitoring
- Disputes and reports
- Audit logs
- Platform settings
- Convenience fee configuration
- Administrator access management

Dashboard metrics:

- Total registered users
- Total verified hosts
- Total registered chargers
- Available chargers
- Active charging sessions
- Total bookings
- Completed bookings
- Cancelled bookings
- Expired booking requests
- Total energy delivered
- Gross transaction volume
- WattHood convenience fee revenue
- Host charging earnings
- Pending settlements
- Failed payments
- Refunds
- Pending host approvals
- Pending disputes
- Notification delivery statistics
- Average host response time

Keep gross transaction volume, platform revenue, host earnings and actual profit separate.

The admin frontend must communicate only through authorized backend APIs, never directly with MongoDB.

Administrative operations must be audit logged.

## 19. Final Project Folder Structure

Maintain a single GitHub repository.

WattHood/

- frontend/
- backend/
- admin/
- mobile/
- shared/
- docs/
- .github/
- .gitignore
- README.md

### Frontend Structure

- public/
- src/assets/
- src/components/
- src/pages/
- src/context/
- src/hooks/
- src/services/
- src/routes/
- src/config/
- src/utils/
- src/styles/
- tests/

### Backend Structure

- src/config/
- src/models/
- src/controllers/
- src/routes/
- src/services/
- src/middleware/
- src/validators/
- src/sockets/
- src/jobs/
- src/utils/
- src/integrations/
- src/app.js
- src/server.js
- tests/
- scripts/

### Admin Structure

- src/assets/
- src/components/
- src/pages/
- src/context/
- src/services/
- src/routes/
- src/hooks/
- src/utils/
- src/styles/
- tests/

### Mobile Structure

- src/app/
- src/assets/
- src/components/
- src/features/
- src/hooks/
- src/services/
- src/store/
- src/context/
- src/config/
- src/constants/
- src/theme/
- src/types/
- src/utils/
- tests/
- app.config.ts
- eas.json
- tsconfig.json
- package.json

Use Expo Router for file-based navigation.

Organize the mobile screens into appropriate authentication, driver, host, charging, payment and account route groups.

Use Expo prebuild or native projects only when required by the selected integrations.

### Shared Structure

- api/
- types/
- schemas/
- constants/
- design-tokens/
- utils/

Share platform-independent API contracts, validation schemas, constants, formatting utilities and design tokens.

Ensure shared packages are compatible with JavaScript web/backend applications and the TypeScript mobile application.

Do not import browser-specific code into React Native.

Do not share backend secrets or server-only modules with client applications.

### Documentation Structure

- PRODUCT_REQUIREMENTS.md
- SYSTEM_ARCHITECTURE.md
- DATABASE_SCHEMA.md
- API_DOCUMENTATION.md
- openapi.yaml
- AUTHENTICATION.md
- LOCATION_ARCHITECTURE.md
- NOTIFICATION_ARCHITECTURE.md
- PAYMENT_ARCHITECTURE.md
- MOBILE_ARCHITECTURE.md
- DESIGN_SYSTEM.md
- SECURITY.md
- TESTING.md
- DEPLOYMENT.md
- ROADMAP.md
- CHANGELOG.md

Create files and folders as their respective modules are developed.

Do not create hundreds of unnecessary empty files during initial project setup.

Create environment example files for each application.

Never commit real credentials.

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

## 21. Security Requirements

Implement production-oriented security throughout development.

Requirements:

- Password hashing
- Secure authentication
- Refresh token rotation
- Session revocation
- Role-based access control
- Resource ownership validation
- Input validation
- Rate limiting
- Secure HTTP headers
- Restricted CORS origins
- CSRF protection where applicable
- HTTPS in production
- Secure file uploads
- Private document storage
- Location privacy
- Secure mobile credential storage
- Webhook signature verification
- Payment idempotency
- Financial reconciliation
- Database backup and recovery
- Administrative audit logs
- Dependency security checks
- Sensitive information redaction in logs
- Account deletion
- Data retention policies

Never expose backend secrets through frontend or mobile environment variables.

Never commit:

- Database credentials
- JWT secrets
- Payment gateway secrets
- Firebase service account credentials
- Private API keys
- Android signing keys
- Apple signing credentials
- Sensitive verification documents

## 22. Testing Strategy

### Backend Testing

- Unit tests
- API integration tests
- Authentication tests
- Authorization tests
- Booking concurrency tests
- Geospatial query tests
- Billing calculation tests
- Payment webhook tests
- Refund and settlement tests
- Notification retry tests
- Security validation

### Web and Admin Testing

- Component tests
- Integration tests
- Responsive design tests
- Form validation
- Protected route testing
- End-to-end testing
- Browser compatibility
- Accessibility testing

### Mobile Testing

- Android and iOS device testing
- Budget, mid-range and flagship device testing
- Navigation testing
- Gesture and animation testing
- GPS permission testing
- Push notification testing
- Background and foreground lifecycle testing
- App restart and persistent login testing
- Native payment testing
- Slow network testing
- Offline state handling
- Battery consumption testing
- Memory usage monitoring
- Startup performance testing
- Frame-rate profiling
- Release build testing
- Crash monitoring

Use appropriate testing tools such as Vitest, Supertest, React Testing Library, Playwright, Jest, React Native Testing Library and Maestro or Detox where suitable.

Choose compatible tools during implementation rather than installing all testing frameworks at once.

## 23. Final Development Sequence

### Phase 1 — Project Foundation

Stage 01: Project and GitHub repository initialization.

Stage 02: Backend setup and MongoDB connection.

Stage 03: Web frontend setup and Electric Forest design system.

Stage 04: Shared API contracts, constants and design tokens.

### Phase 2 — User Management

Stage 05: Authentication and user management.

Stage 06: Vehicle management.

Stage 07: Host onboarding and charger management.

### Phase 3 — Charging Marketplace

Stage 08: Address geocoding and nearby charger discovery.

Stage 09: Charge Now and scheduled booking system.

Stage 10: Real-time communication and push notifications.

Stage 11: Charging sessions and meter verification.

### Phase 4 — Payments and Revenue

Stage 12: Billing engine.

Stage 13: Payment gateway integration.

Stage 14: Host earnings, settlements and refunds.

Stage 15: History, reviews and notifications.

### Phase 5 — Administration

Stage 16: Admin authentication.

Stage 17: Admin Control Center.

Stage 18: Analytics, disputes and audit logs.

### Phase 6 — Web Testing and Deployment

Stage 19: Security and end-to-end testing.

Stage 20: Web application, backend and admin deployment.

### Phase 7 — Native Mobile Application

Stage 21: Initialize React Native + Expo + TypeScript mobile application.

Stage 22: Implement native Electric Forest design system and navigation.

Stage 23: Implement mobile authentication and secure session management.

Stage 24: Implement Driver Mode and vehicle management.

Stage 25: Implement Host Mode and charger management.

Stage 26: Implement native maps, GPS and charger discovery.

Stage 27: Implement booking and real-time communication.

Stage 28: Implement Android and iOS push notifications.

Stage 29: Implement charging sessions and billing.

Stage 30: Implement native payment checkout.

Stage 31: Implement history, reviews, profile and settings.

Stage 32: Implement animations, gestures and haptic feedback.

Stage 33: Optimize application startup, rendering, maps, network requests and battery usage.

### Phase 8 — Pilot and Production Launch

Stage 34: Conduct a controlled physical charging pilot after required safety and compliance validations.

Stage 35: Android device testing.

Stage 36: iOS device testing.

Stage 37: Resolve performance, security and reliability issues.

Stage 38: Configure Android and iOS production builds.

Stage 39: Google Play Store testing and submission.

Stage 40: Apple TestFlight testing and App Store submission.

Stage 41: Production release and monitoring.

Stage 42: Collect user feedback and plan future improvements.

Validate high-risk mobile integrations early through small technical prototypes where necessary, without abandoning the web-first development strategy.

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

## 25. Coding Instructions

Follow these instructions throughout development:

- Teach and implement step by step.
- Explain in beginner-friendly Hinglish.
- Assume I am learning while building this product.
- Use simple and meaningful variable and function names.
- Keep code optimized without unnecessary complexity.
- Always mention the exact folder and filename.
- Explain which terminal commands to execute and where.
- Provide Windows-compatible commands where appropriate.
- Explain important code and logic.
- Explain why we are using a particular dependency or technology.
- Preserve my existing code comments exactly as written.
- Add simple comments wherever necessary.
- If an existing comment becomes inaccurate, inform me instead of silently deleting or rewriting it.
- Do not unnecessarily change approved UI, branding or business logic.
- Do not provide the entire project code at once.
- Develop and test one module before proceeding to the next.
- Give complete copy-paste-ready files when creating or modifying important code.
- Clearly explain expected terminal output.
- Help me debug errors before moving forward.
- Maintain a development progress tracker.
- Inform me about architectural changes before making them.
- Do not introduce unnecessary features or libraries.
- Use simulated data and sandbox services until production integrations are validated.
- Follow secure coding practices throughout the project.
- Maintain documentation alongside implementation.
- Verify dependency compatibility before installation.
- Keep web, Android and iOS requirements in mind while developing shared backend APIs.
- Never sacrifice security or financial accuracy for development speed.

At the end of each stage, provide:

1. What we completed.
2. What files were created or modified.
3. How to test the implementation.
4. Expected output.
5. Current project progress.
6. Remaining tasks.
7. Our next development step.

Do not mark a development stage complete until its required functionality has been implemented and adequately tested.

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

## 27. Final Technology Decisions

Web application: React.js + Vite + JavaScript.

Admin panel: React.js + Vite + JavaScript.

Backend: Node.js + Express.js + JavaScript.

Database: MongoDB Atlas + Mongoose.

Mobile application: React Native + Expo + TypeScript.

Mobile platforms: Android and iOS.

Real-time communication: Socket.IO.

Background notifications: Appropriate FCM, APNs and Expo integrations.

Payments: Razorpay Route, subject to marketplace approval.

Design identity: Electric Forest.

Architecture: Modular monolith with shared backend APIs.

Repository: Single GitHub repository with independent web, backend, admin and mobile applications.

Capacitor is no longer part of our architecture.

## 28. Start Development

Our initial architecture phase is complete.

Our business model is confirmed.

Our main application UI is approved.

Our Admin Control Center UI is approved.

Our mobile application strategy is React Native + Expo + TypeScript for Android and iOS.

We have not started any implementation yet.

Start with **Stage 01 — Project Initialization**.

Guide me from scratch using VS Code and terminal commands.

First establish our repository and initial folder structure.

Do not jump directly into authentication, payments, mobile development or advanced features.

We will complete each development stage sequentially.

Our final goal is to build, test, deploy and launch WattHood as a premium, secure, scalable and extremely smooth EV charging marketplace on the web, Google Play Store and Apple App Store.
