# WattHood - Authentication and Account Settings

## 1. Overview

WattHood is a peer-to-peer EV charging marketplace
that connects EV drivers with private charger hosts.

This document describes the authentication and
account settings foundation of the web application.

## 2. Technology Stack

Frontend:
- React
- Vite
- React Router
- TanStack React Query
- Axios
- Custom CSS
- Lucide React

Backend:
- Node.js
- Express.js
- MongoDB
- Mongoose
- JWT
- bcrypt

## 3. Authentication

Implemented functionality:

- User registration
- Email and mobile number login
- Email OTP verification
- Password recovery
- Password reset
- Access token authentication
- Refresh token rotation
- Persistent session restoration
- Session-bound logout
- Role-based access control
- Protected routes

Access tokens are maintained in application memory.
Refresh tokens are stored in HttpOnly cookies.

## 4. Account Settings

### Personal Information

- View account information
- Update full name
- View verified email address
- View registered mobile number
- Upload profile picture
- Crop, zoom and rotate profile picture
- Replace and remove profile picture

### Security

- Change account password
- Invalidate sessions after password change
- Redirect to login after credential invalidation

### Active Devices

- View active authentication sessions
- Identify current device
- View browser and operating system information
- View session timestamps
- Sign out individual devices
- Sign out all other devices

### Notifications

- Manage notification channels
- Manage notification categories
- Save individual preferences
- Restore notification defaults

Notification preference management is implemented.
Actual notification delivery is a future module.

### Account Preferences

Editable preferences:

- Reduced motion: System or Reduce
- Time zone: Asia/Kolkata or UTC
- Distance unit: Kilometres or Miles
- Charging search radius: 5, 10, 20, 30 or 50 km

Default preferences:

- Reduced motion: System
- Time zone: Asia/Kolkata
- Distance unit: Kilometres
- Search radius: 10 km

Read-only settings:

- Theme: Electric Forest Dark
- Language: English
- Currency: INR

Search radius and distance preferences will be
integrated with future charger discovery features.

## 5. Session Isolation

The frontend maintains a session generation identifier.

Session generations change when a new authentication
session is established or the current session is cleared.

Normal access token refresh preserves the generation
when the authentication session remains unchanged.

Session isolation mechanisms include:

- Queued request identity validation
- Session ID validation during token refresh
- Session-specific protected component remounting
- Session-specific account preferences
- Independent authenticated React Query caches
- Profile image request cancellation
- Profile image object URL cleanup
- Session-bound logout requests

Session identifiers are not authentication credentials.
Authorization remains the responsibility of the backend.

## 6. Unsaved Changes Protection

Navigation protection is implemented for:

- Profile name changes
- Profile photo adjustments
- Password form changes
- Notification preference changes
- Account preference changes

The application provides discard confirmation
before leaving pages containing unsaved changes.

Already submitted API writes are not automatically undone.

## 7. Design System

Brand: Electric Forest

Primary: #38E88A
Primary hover: #24C875
Primary light: #92F5BC
Main background: #080D0B
Brand background: #101B17
Card background: #14221B
Elevated background: #203229
Input background: #19271F
Border: #2B4034
Primary text: #FFFFFF
Secondary text: #A0B3A8
Text on primary: #080D0B

The application uses custom CSS, responsive layouts,
keyboard navigation and reduced motion support.

## 8. Performance Optimization

Route-based lazy loading is implemented for 10 pages.

Main JavaScript bundle before optimization:
664.04 kB

Main JavaScript bundle after optimization:
452.27 kB

Main JavaScript reduction:
31.89 percent

Gzip bundle size before optimization:
197.29 kB

Gzip bundle size after optimization:
144.33 kB

These measurements describe the main bundle,
not the combined size of all application chunks.

## 9. Testing

Previously confirmed automated test results:

- Backend: 224 passed
- Frontend: 28 passed
- MongoDB integration: 10 passed
- Total: 262 passed

Both frontend and backend npm audits previously
reported zero known dependency vulnerabilities.

Run backend verification:

    cd backend
    npm test
    npm audit

Run frontend verification:

    cd frontend
    npm test
    npm run build
    npm audit

## 10. Remaining Verification

- Advanced session mismatch automated tests
- Cross-tab logout security verification
- Cross-tab refresh and cookie handling audit
- Logout API script compatibility
- Combined navigation regression
- Live account preferences API verification
- Final frontend and backend regression

Production security certification is not implied
by passing development tests.

## 11. Future Business Modules

- Driver vehicle management
- Host registration and approval
- Private charger registration
- Charger discovery and maps
- Booking management
- Charging sessions and meter readings
- Payments and host payouts
- Reviews and disputes
- Notification delivery
- Admin dashboard

Mobile development will use React Native,
Expo and TypeScript with the shared backend.

## 12. Project Status

Authentication and account settings implementation
is approaching development closure.

Remaining security and regression checks must be
completed before marking the module fully verified.

WattHood
Power Together. Drive Further.
