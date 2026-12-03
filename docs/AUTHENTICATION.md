# Authentication architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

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
