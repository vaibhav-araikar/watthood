# Step 344 · Booking privacy in local development

This change leaves production and staging contact disabled. The installer does not start a server, access a database, read credentials, request microphone access, send audio or activate any feature.

## What each participant can do

| Booking state | Voice | Exact charger location for the booked driver | Quick messages |
| --- | --- | --- | --- |
| Requested, rejected, expired, cancelled or no-show | Closed | Hidden | Closed |
| Confirmed by the host | Each person can call. The other must accept. | Only in the verified location window | Closed |
| Charging in progress | Open until charging stops | Only in the same window | Closed |
| Stopped and awaiting final verification | Closed | Existing booking rule while still in progress | Closed |
| Completed and zero or one end confirmation | Closed | Hidden | Closed |
| Completed with both confirmations | Closed | Hidden | Approved phrases for that session only |

The charger address window begins 24 hours before the booked start and ends at the scheduled end. The existing server checks driver identity, verified location, access safety and account eligibility. Discovery still uses approximate coordinates. Opening contact never retrieves a location. The location screen hides a revealed address after 30 seconds or on tab hide. A cancellation blocks new requests. A person may remember or copy previously disclosed information.

No contact operation returns a phone, email, free-form profile, address, peer ID or live GPS. The address and discovery guards reject recognizable contact strings. They can reject some valid addresses and cannot detect every disguised contact detail. An audio conversation can convey a spoken number. Existing meter evidence is a separate workflow and needs its own privacy review.

## Controlled local use

Both roles use their existing booking and charging screens. This development feature is off by default. Controlled testing requires the existing development booking and charging test gates, the test authorization key, a dedicated local wh_test_ replica set, the backend BOOKING_CONTACT_TEST_ENABLED flag and the Vite VITE_BOOKING_CONTACT flag set to true. Never use real accounts, credentials, meter photos or Atlas for this check. Keep both the browser and the API on loopback, with the browser origin in the trusted origins list. Do not expose through a tunnel or reverse proxy. The server checks the direct socket address and does not trust forwarded IP headers. The database name gate alone cannot prove where a database is hosted.

Use separate browser profiles for the two synthetic users. Open the same booking on both charging screens and keep both visible. One user calls. The other accepts or declines inside WattHood. After acceptance each must explicitly choose Connect microphone. Leaving or hiding the screen aborts capture. Calls are foreground only. Neither telephone service nor external signaling is used.

A single Node process relays raw mono PCM over authenticated requests. Participants must trust this local server with their audio. This is a functional prototype with audible delay, no end-to-end encryption, no mobile background notifications and no multi-server call routing. One pending frame per direction expires after 1.1 seconds. Ringing expires after 30 seconds. A connected sender has a five-second heartbeat. Up to 32 concurrent calls are allowed in the process. A restart loses calls. The relay does not write audio to disk. Already delivered or playing audio cannot be recalled.

Either party can stop charging without waiting for the other. The existing final meter verification and session completion flow stays in place. Afterwards each participant must independently confirm the end. The acknowledgements are tied to the completed session and its final reading. The server reconstructs message text from approved codes. No arbitrary text, files, URLs or peer selection are supported. The private session subdocument retains role and code only for each message. Tests cap a session at 50 messages. No new collection or index is required. A retention and deletion policy is still needed before real use.

## Verification and release boundary

The Node suite uses generated records, model doubles, test audio, mocked browser APIs and middleware checks. It does not establish live database concurrency, real devices, browser permissions or audio quality. Next test both roles on an isolated local replica set with two visible browser profiles. Include competing end acknowledgements, revoked credentials, a booking cancellation during a call, a stop during playback, microphone denial and an unrelated account. Rebuild and recheck both site artifacts and the backend kit after this source change. Earlier build reports cover their original revisions only.

Keep release, hosting, AWS plan changes, real users, Atlas and spending on hold. Step 343 mobile recovery geometry remains a separate investigation.
