# Reports and disputes · Step 279

This backend test workflow adds private text responses and optional photo evidence. It runs only in the isolated dispute harness. It adds no public URLs, application routes, browser UI, outbound invitations, payments or safety actions.

## Test policy

- The reporter can add responses before resolution. A different booking participant needs a case-specific invitation from the currently assigned investigator after inspection. Only booking, meter and billing disputes support invitations. Safety, conduct and charger access reports stay one-sided.
- The service derives the other participant from the booking and host. It checks that participant's current account and the host's approval when the host is the invited participant. No client-supplied target ID is accepted. A new case revision ends the invitation.
- A participant can check their own submission allowance. They cannot use this workflow to read another person's case description, responses, files or identities. An invited participant does not receive reporter status access.
- Each account may submit up to five responses per case, including across handoffs. Each response needs 1 to 1,000 visible or normalized text characters with at least one visible character. The text limit counts Unicode code points. A response may include one JPEG or PNG.
- Uploads are limited to 3 MiB, 12 million pixels and 8,192 pixels on either axis. Sharp checks the declared type against the image, decodes the content, applies orientation, flattens transparency and creates a JPEG with at most 1,800 pixels per side and 2 MiB total. The stored copy omits the original filename, metadata and input bytes. The image can still show personal details. Use synthetic images only.
- This is a lossy derivative for testing. It does not preserve forensic originals or establish authenticity. Digest checks detect inconsistencies with the stored record. They do not protect against a database administrator rewriting the record and audit trail.

## Calling the service

Import the operations from the dispute lifecycle service. Supply trusted account or admin login context separately. Do not expose the transaction helpers directly.

| Operation | Purpose |
| --- | --- |
| getTestResponseWindow(auth, caseId) | Returns the current revision and remaining quota |
| submitTestResponse(auth, caseId, body, file) | Accepts exactly requestId, revision and text in the body. Omit file or pass a trusted pair of contentType and Buffer bytes |
| inviteTestRespondent(auth, caseId, revision) | Grants the eligible counterpart a submission window for this investigation revision |
| listTestResponses(auth, caseId, revision) | Returns response ID, time, side and attachment presence only |
| inspectTestResponse(auth, caseId, revision, responseId) | Returns the text and optional private JPEG after writing an access event |

Use a random 32-character lowercase hexadecimal request ID per submission. Authorized retries with the same case, revision, normalized text and sanitized image return the initial acknowledgement. Conflicting retries fail. Reusing the same sanitized image under a different key on the same case and account is rejected. Resolution blocks new responses. An exact reporter retry still recovers its receipt.

## Investigation and resolution

The assigned admin must first inspect the case with the existing inspectTestCase operation. Opening a response creates a private access record bound to its digest, case, revision, investigator, login and case inspection. Listing responses does not grant inspection credit. Before resolving, the service requires a case inspection and access to each response in the last 15 minutes by this investigator and login at the current revision. It checks the response count and content digests again in the resolution transaction. A handoff requires fresh inspections. An access event records retrieval, not proof that a human evaluated the content.

Submissions, reads and decisions serialize on the same case guard. If a new submission wins the race, a decision must wait for inspection of that response. If resolution wins, the late submission fails. The original case and opening receipt are unchanged.

## Verification and boundaries

Run the extracted Run.ps1 with -Root pointing to WattHood. Enter only a dedicated test replica set URI at the masked prompt. The backend test suite and three isolated database scripts run in sequence. Check all three removal messages. The existing backend Sharp dependency is required. No dependency or activation setting changes are included.

Before public use, define retention and deletion, encryption and restricted storage access, malware scanning, transport limits before buffering, request limits, safe delivery headers, protected invitation delivery, response deadlines and appeal policy. A recorded invitation does not itself block resolution while a response is outstanding. This batch processes only responses already submitted.
