# Charging session foundation — steps 231–235

Baseline: booking milestone f9cab68, 577 backend and 111 frontend tests previously verified.

Manual dedicated EV meter readings first; no remote control, automatic telemetry, or live billing. A shared household meter is not sufficient. Session start is allowed only during the confirmed reservation window (start inclusive, end exclusive), with current booking eligibility and vehicle compatibility. The booking hostId references Host, not User. Snapshot pricePerKWhPaise and powerKW from booking, never client input.

Lifecycle: awaiting_arrival → checked_in → awaiting_authorization → ready_to_start → in_progress → awaiting_final_verification → completed. Cancellation only before start; disputed sessions stay occupied pending a later reviewed resolution. Initial/final readings need distinct independently verified references. Integer Wh and paise; actual billing arithmetic deferred. No fee policy assumed.

Models declare unique booking and partial unique occupied charger indexes, plus a verified initial/final reading uniqueness constraint. Index creation and concurrency must be verified on a dedicated database before any runtime activation. Model validation cannot prove referenced documents are valid or verified. Future transaction services must enforce actor identity, evidence access, reading chronology and plausibility, booking revision, atomic booking status/charger occupancy/slot coordination, and overrun handling. Mongoose casting is not an API input validator. No API, startup registration, upload storage, migration, or production activation added here.

Run backend npm test using existing explicit tests glob. Full regression and model tests require installed dependencies. Never enable charging or booking APIs in normal development or production based on this foundation alone.
