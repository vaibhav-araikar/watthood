# Notification architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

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
