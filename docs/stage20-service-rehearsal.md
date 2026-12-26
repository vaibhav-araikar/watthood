# Isolated staging service rehearsal

Phase 6 · Stage 20 · Step 336 · B1. Start from clean main
`fe72f41946975a96c1d62c9172507eab06d6f73b`. The Step 335 package and
the Step 313 offline host checker stay unchanged. Release HOLD.

## What to run locally

From the repository root, run `node scripts/stagingService.mjs --verify`
or `.\scripts\Verify-StagingService.ps1`. Use the same Node and OpenSSL
setup as Step 334. Supply no credential files or connection strings.
The test runner excludes application settings from the child environment.

| Check | Windows | Linux |
| --- | ---: | ---: |
| Previous host, configuration, logging, HTTPS and credential suites | 103 | 106 |
| New service and process tests | 14 | 16 |
| Total | 117 | 122 |

Cases 1–5 verify the entire unit template, reject changed directives and
unsupported launch modes, and exercise the exact rehearsal argument.
Cases 6–11 test simulated connection, primary, schema, index, lost connection
and bind failures. A refusal is expected to exit with status 1 and no open
listener. Cases 12–13 use IPC to reach both registered shutdown handlers.
Case 14 expects the simulated disconnect failure to be reported once with a
nonzero status after the listener closes. Linux cases 15–16 deliver SIGTERM
and SIGINT to separate child processes.

## Boundaries of the test

The controller forks one bounded Node child at a time. Each child evaluates
the repository's server.js entry inside the existing backend test fixture.
Only reviewed source belongs here. The VM is for dependency substitution.
It uses a synthetic database, catalog and Express dispatch, dummy workers,
generated in-memory settings and a process event adapter. The staging policy
must request 127.0.0.1 and port 5000. The transport maps that request to OS
port zero and reports the assigned loopback port to the parent over IPC.

The controller requires HTTP 200 for the health route and HTTP 404 for
login, admin operations and a query-string variant. It opens an idle TCP
connection and waits for the child to acknowledge acceptance before stopping
it. The child checks that the listener stopped and the driver disconnected
exactly once. The controller checks the socket closure and OS exit status.
An emergency timeout kills the rehearsal child and fails verification.

On Linux the child receives OS signals and forwards each to the fixture's
registered handler. Windows uses IPC messages for these handlers. This does
not demonstrate systemd delivering signals or Windows service behavior.
No full Express deployment, hosted HTTPS, real database or worker is started.

## Linux review only

`scripts/watthood-stage-rehearsal.service` is a separate one-shot template.
It describes a reviewed Linux source tree at `/opt/watthood/rehearsal` with
the repository's backend/src and scripts layout and a compatible executable
at `/usr/bin/node`. The Step 335 archive alone has no rehearsal controller.
The unit calls only the bounded `--rehearse` mode. It has no credential
directives, automatic restart, install target or permanent listener.
The existing `watthood-stage-check.service` stays separate.

For offline syntax review on an appropriate Linux image, an operator can use
`systemd-analyze verify ./scripts/watthood-stage-rehearsal.service`. The
template still requires independent host checks for the Node binary, service
account, effective isolation, readable source paths, stop behavior and logs.
This step authorizes no service installation, startup on a host, credential
handoff, AWS provisioning, Atlas connection or release. Authorized INR 0.
