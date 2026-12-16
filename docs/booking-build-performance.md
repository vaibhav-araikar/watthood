# Booking build performance investigation

Batch 5A reported a 468.21 kB main JS asset (148.49 kB gzip). Batch 6C reported 706.94 kB (215.89 kB gzip). The Batch 6C external Verify.ps1 set NODE_ENV=development for backend integration and did not restore it before npm run build. This is a concrete environment leak and a likely explanation for the increased bundle, not a measured attribution until a clean build is run.

The frontend npm build command now launches Vite with NODE_ENV=production in its child process. Other environment variables are preserved. No dependency, runtime component, Vite warning threshold, or booking activation changes are made. The wrapper does not modify the caller's environment. The patch verification deliberately sets the parent environment to development before building and restores it in finally. The expected main JS budget for this comparison is 500 kB decimal; exceeding it is reported, not hidden. Inspect the actual Vite output, including gzip sizes and warnings, before declaring the regression resolved.

If the bundle remains large, inspect build mode, local configuration, dependency lockfile, and emitted module composition before changing chunk splitting. Browser acceptance remains separate. Future combined PowerShell verification scripts should save and restore NODE_ENV around backend checks.
