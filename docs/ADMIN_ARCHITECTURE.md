# Admin architecture

> Planning reference extracted from the supplied master instructions. Requirements are not implemented unless stated in the progress tracker.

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
