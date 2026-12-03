# System architecture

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
