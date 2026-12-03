# Product requirements

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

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
