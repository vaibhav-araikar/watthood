# Step 346 · Private call integration

This is a development check for WattHood. The release stays on hold. The lab does
not enable calling for any deployed app. It never uses a supplied database URI,
production account, phone service, physical microphone, Atlas or AWS.

## Local prerequisites

Use a clean checkout with the existing backend dependencies, a recent Node
runtime (24.24 or 26), Docker Desktop running Linux containers, the cached Node
image from Step 338 and Chrome or Edge. Run from the repository root. After
installation, `node scripts/callLab.mjs --verify` uses cached images only.
`--verify-pull-if-missing` also permits a single pull of the official
`docker.io/library/mongo:8.0` tag when absent. A pulled image remains in the
Docker cache. The tag tracks 8.0 patch releases. The lab checks local repository
metadata and starts by image ID. It does not attest image provenance.

## How the check works

1. A temporary MongoDB instance starts with no external container network,
   no published Docker ports and memory-backed test storage. A second container
   shares its isolated loopback and provides a byte pipe. Neither container
   receives the project directory. The Node runner uses a temporary local TCP
   bridge on 127.0.0.1 and verifies a fresh replica set before inserting fixtures.
   The database is unauthenticated inside this temporary setup. Run on a
   trusted personal machine only. Other local processes could reach the bridge.
2. A booking-only HTTP server runs on another random loopback port. It loads the
   repository router, authentication middleware, transaction code and models.
   Three temporary accounts represent a driver, a host and a third party.
   Only generated session credentials are used. The outbox worker stays off.
3. Two isolated headless browser profiles load the call view, stylesheet, call
   manager, contact controller, booking service, audio code and capture worklet.
   A test shell supplies the development build flags and a local HTTP adapter.
   It uses a generated tone for each participant. Hardware capture is blocked.
   The exercise checks in-app invitation, decline, reverse direction, acceptance,
   audio in both directions, silence after mute, unmute, sound control state,
   timer, minimize, return and hangup. It checks track shutdown on both sides.
4. Separate HTTP checks exercise reservation, host acceptance, rejection,
   location timing, privacy, cancellation during a call, tab binding and revoked
   sessions. Charging and meter states are seeded in the disposable database.
   Quick messages require completion and two separate confirmations. Concurrent
   duplicate sends must result in exactly one stored message.
5. Profiles, sockets and test containers are removed on ordinary exit or error.
   A forced shutdown may interrupt cleanup. Check Docker Desktop for the two
   names beginning with `watthood-346-` if interrupted. Preserve unrelated data.

## Limits

The tests do not exercise the full React navigation, physical devices, speaker
routing, microphone prompts, sound quality, OS push notifications or an app
that is closed. The check covers in-app signals while both pages are open.
A successful result does not authorize production calling, hosting or spending.
People can speak a number aloud during any voice call. The privacy checks cover
what the app itself returns, renders or accepts in structured messages.
