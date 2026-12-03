# Database architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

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
