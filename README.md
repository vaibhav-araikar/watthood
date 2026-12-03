# WattHood

**Power Together. Drive Further.**

Peer-to-peer EV charging marketplace connecting drivers with verified private charger hosts. Web first, native Android and iOS later, using one shared backend.

## Stage 01 — Project initialization

This is the repository foundation, not a runnable application. It deliberately contains no installed dependencies, app entrypoints, authentication, live payments or simulated charging code. The approved logo and screen mockups were not supplied with the master instructions and are not included.

```text
WattHood/
├── frontend/     React + Vite + JavaScript (planned)
├── backend/      Express + Node.js + MongoDB (planned)
├── admin/        React + Vite + JavaScript (planned)
├── mobile/       React Native + Expo + TypeScript (planned)
├── shared/       Contracts, tokens and utilities (planned)
├── docs/         Master instructions and architecture references
├── .github/      CI/CD configuration reserved for later
├── .gitignore
└── README.md
```

## Windows setup (PowerShell)

1. Extract the ZIP and open the extracted `WattHood` folder in VS Code.
2. Open Terminal → New Terminal (PowerShell). Confirm you are at the root:

```powershell
Get-Location
Get-ChildItem -Force
git --version
node --version
npm --version
```

3. Initialize and inspect Git:

```powershell
git init -b main
git add .
git status
```

4. Check that no credentials or unwanted files are staged, then commit:

```powershell
git commit -m "Initialize WattHood repository foundation"
```

If Git asks for an identity, configure your own name and email using `git config user.name` and `git config user.email`, then retry.

5. Optionally create an empty private repository called `WattHood` on GitHub. Copy its actual HTTPS URL, then run:

```powershell
git remote add origin <YOUR_GITHUB_REPOSITORY_URL>
git push -u origin main
```

Replace the placeholder (including angle brackets) with your repository URL before running. Do not publish credentials. If GitHub is unavailable, keep the local repository and connect it later.

## Verification

```powershell
git status
git log -1 --oneline
Get-ChildItem -Force
```

Expected: branch `main`, one initialization commit, a clean working tree, and all six application/documentation directories plus `.github`. Empty reserved subdirectories are included in the ZIP but Git does not track empty directories; they will be recreated as modules are implemented.

## Planned local ports

| Application | Port |
|---|---:|
| Frontend | 5173 |
| Admin | 5174 |
| Backend / Socket.IO | 5000 |
| Mobile Metro | 8081 |

Environment examples are templates for future stages. No environment file needs to be activated at Stage 01. Never use a production secret in a public client variable.

## Documentation

Start with [Master instructions](docs/MASTER_DEVELOPMENT_INSTRUCTIONS.md), [Roadmap](docs/ROADMAP.md), [Progress](docs/PROGRESS.md) and [Design system](docs/DESIGN_SYSTEM.md). The other documents preserve the relevant requirements from the supplied source. `docs/openapi.yaml` is a route inventory draft, not a finalized API contract.

## Next step

After local repository verification: Stage 02 — Backend setup and MongoDB connection. Install only the dependencies needed for that stage. No real charging or payment operations may be enabled until required external validations are complete.
