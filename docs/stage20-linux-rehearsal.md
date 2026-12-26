# Local Linux rehearsal with Docker Desktop

Phase 6 · Stage 20 · Step 338 V2 · Batch B1

Start from `main` at `6c9dc1d1ac200af4302f0b1483edf377b7d524bb`.
**Release HOLD. Authorized spend ₹0.** The owner prefers Mumbai and has
kept AWS changes on hold. This test is independent of the cloud plan.

## Run from the existing checkout

Use the trusted local Docker Desktop installation in Linux container mode.
Wait for the engine to be ready. No WSL distribution setup is needed by the
runner itself. Use the same Windows Node installation as Step 337.

| Command | Scope |
| --- | --- |
| `node scripts/stagingLinux.mjs --engine` | Check local engine availability without inspecting images or running containers. |
| `node scripts/stagingLinux.mjs --verify` | 32 host checks only. The command makes no Docker call. |
| `node scripts/stagingLinux.mjs --docker` | Host checks and Linux rehearsal using an existing local image. |
| `node scripts/stagingLinux.mjs --docker-pull-if-missing` | Same rehearsal with one conditional official image pull. |

The PowerShell wrapper `scripts/Verify-StagingLinux.ps1` uses `--verify`
by default for host checks. Select `-EngineOnly` to check the engine, `-Docker` for cached images or `-PullIfMissing` for a
conditional download. Never add an account ID, secret, database URI or
private build path. The verifier has no deployment or service installation mode.

## What gets tested

1. Check 18 specific files against their SHA-256 values after normalizing
   checkout line endings. The runner reads nine backend files and nine
   rehearsal inputs. It skips local settings, real credentials, private kits,
   Git metadata, dependencies and unrelated files.
2. Ask the local daemon for `docker info --format '{{.OSType}}'`. On Windows
   try `dockerDesktopLinuxEngine` and then `docker_engine`. On Linux use
   only the local system socket. Allow up to 90 seconds for engine startup.
   Require a successful Linux response, then keep that same endpoint. The
   runner uses a fresh client configuration and a limited environment. It
   never selects a remote context. Use a trusted workstation and engine.
3. Choose a local Linux Node image carrying Docker Hub Node repository
   digest metadata with Node 24.12 or later in the 24 series, or Node 26.
   Run by the observed local image ID. This checks local metadata and
   assumes a trusted Docker installation. It does not verify a publisher
   signature. If explicitly permitted and no matching image is available,
   pull `docker.io/library/node:24.24.0-bookworm-slim` once. The image stays
   cached. An unsuitable existing fallback tag stops the run.
4. Start a disposable probe with no backend files. Check Linux, UID/GID
   1000, zero effective capabilities, no new privileges, read-only root,
   private temporary storage with no executable permission, and loopback
   addresses only. A failed probe blocks the source transfer.
5. Run a second container with the same image ID and restrictions. Send the
   selected files over local standard input. No source mount, Docker build,
   Docker socket mount, published port or registry push is used. Verify
   restrictions and hashes again before running the suites. Test files and
   a minimal module declaration live under a unique directory in `/tmp`.
6. Require complete TAP results with zero skips, cancellations or failures.
   The credential suite has 19 checks, including Linux permissions and
   hard/symbolic links. The service suite has 16, including six simulated
   startup refusals, IPC, native SIGTERM and SIGINT, idle TCP socket closure
   and a cleanup failure case. The new runner requires all 35 and checks
   removal of both named containers. The 32 host checks are reported separately.

The test uses the same Step 334 and 336 cases. These are a subset of the
earlier suite. Do not add them to the old totals. Only the rehearsal children
receive native OS signals. Test traffic stays on an ephemeral loopback port
inside the container. The database, Express dispatch and workers are doubles.

## Local engine diagnostics

If Desktop shows **Engine running**, leave it open. Use the existing
PowerShell terminal in VS Code. A local engine check prints only a fixed
endpoint label and a short status. It never switches the active Docker context,
starts Desktop, enables TCP, changes permissions or prints raw Docker errors.
Use `-EngineOnly` after installation to recheck a connection without a pull.

| Result | Next check |
| --- | --- |
| `permission` | Confirm PowerShell and Docker Desktop are running as the same authorized user. |
| `unavailable` or `starting` | Check the Desktop engine status and wait for it to finish starting. |
| `timeout` or `backend` | Check Desktop for a local backend or WSL error. Keep existing Docker data. |
| `windows` | Linux mode is required. The runner leaves the engine unchanged. |
| `cli-format` or `api-mismatch` | Check whether the installed Docker CLI and engine are compatible. |

## Interpreting results

| Finding | Action |
| --- | --- |
| Host checks only | Linux execution remains unverified. |
| Docker engine unavailable or Windows mode | Check Desktop state. The tool does not change the engine. |
| Download failed | Check connectivity and disk space. The original checkout should be unchanged. |
| Probe refused | Review the local engine and isolation settings. Keep the restrictions in place. |
| Linux suite or cleanup incomplete | Preserve the checkout. Review only the exact generated container name if reported. Do not prune Docker resources. |
| All local checks passed | Record local evidence. Keep hosted runtime and release decisions on hold. |

No systemd manager starts the unit. A future host still requires validation
of the Linux image, service user, executable and file paths, effective unit
restrictions, shutdown under the service manager, configuration delivery,
logs and revocation. The test never connects to Atlas or AWS, starts real
workers, delivers messages, creates DNS records or authorizes a preview.

## References

- [Docker system information and formatting](https://docs.docker.com/reference/cli/docker/system/info/)
- [Docker Desktop on Windows and the local engine pipe](https://docs.docker.com/desktop/troubleshoot-and-support/faqs/general/)
- [Official Node images](https://hub.docker.com/_/node)
- [Docker run options](https://docs.docker.com/reference/cli/docker/container/run/)
- [Loopback-only networking](https://docs.docker.com/engine/network/drivers/none/)
- [Temporary filesystems](https://docs.docker.com/engine/storage/tmpfs/)
