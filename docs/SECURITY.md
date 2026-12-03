# Security requirements

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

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
