# Private host credential preflight

Phase 6 · Stage 20 · Step 334 · B1. The starting point is main at
`293d8a313c2bda72cf45135164d036583b5bda8f`. Release remains on HOLD.

## Operator check

From the repository root, run `node scripts/stagingCredentialCheck.mjs --verify`
or use `.\scripts\Verify-StagingCredentialCheck.ps1`. The verifier supplies
its own synthetic inputs in temporary folders. It never needs your host files,
private builds, AWS account, actual database URL or access keys. No package
installation is required. The prior Step 333 tests still use temporary
loopback HTTP and HTTPS listeners and a simulated database.

The standalone `scripts/stagingHost.mjs` checker now verifies the same ten
settings through the packaged `startupPolicy` function. A missing policy,
wrong target, invalid startup mode or unapproved host input blocks the check.
The service remains a single offline preflight. The command does not pass
secrets to the real backend, merge them into the process environment or start
a service. The checker returns only the hold status and the pinned plan counts.

## File handling

The five inputs remain `host.json` and the exact four file names in the example.
The checker compares metadata before opening, on the open descriptor, after
reading and across the set. Each input must have one hard link, contain
1 to 8,192 bytes, decode as strict UTF-8 without a byte order mark and match
the pinned example or the corresponding credential format. One LF or CRLF
ending is accepted on credential values. The directory cannot contain
extra files. The command rejects conflicting application and delivery settings.

On Linux this preflight requires the effective service user to own the
credential directory and files, with directory mode 0500 or 0700 and file
mode 0400 or 0600. The service manager must provide a trusted, stable directory
throughout the check. These checks cannot attest to the parent chain, an ACL,
a concurrent writer, source-file permissions before delivery or the identity
of a real host. Review the actual service account and mounts separately.
Windows runs the synthetic format and policy checks without evaluating Linux
permissions or Windows ACLs. Do not supply live credentials to these tests.

## Test results and limits

| Suite | Required |
| --- | ---: |
| Host kit | 24 |
| Backend configuration | 32 |
| Logging | 20 |
| Loopback HTTP and HTTPS | 11 |
| Credential checks on both platforms | 16 |
| Additional Linux mode and link checks | 3 |

Cases 1–2 check valid input and fixed output. Cases 3–10 cover file structure,
encoding, size and host or database mismatches. Cases 11–15 check CLI isolation,
a separate copy with a missing or rejecting policy, plan drift and the exact
input fields. Case 16 checks the service template. On Linux, cases 17–19 cover
permissions, hard links and symbolic links. The summary reports 103 on Windows
and 106 on Linux. A failure stops the run. Report the failing suite and case
numbers only. Keep the sources, secret values and private build records private.

The approved example still uses reserved test names. Existing private archives
remain unchanged. A later authorized host rehearsal needs a newly verified
kit, account and service identities, controlled access, a separate runtime
handoff and a revocation test. This step leaves all of those decisions open.
No hosted access, cloud spend, migration or release is approved.
