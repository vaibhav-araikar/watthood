# REST API architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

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
