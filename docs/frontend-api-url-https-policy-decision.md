# UVS Prime Frontend API URL HTTPS Policy Decision

**Status:** Decision needed for build-time enforcement; no code or deployment configuration changed.  
**Finding:** F11 in [remaining-pre-staging-readiness-audit.md](./remaining-pre-staging-readiness-audit.md).  
**Safety:** No `.env` was read. No server, database, provider, or deployed host was accessed.

## Finding and evidence

- `src/api/client.js` sets the API base from public build-time `VITE_API_URL` (stripping trailing slashes) or defaults to same-origin `/api`. It does not validate absolute URL protocols.
- `vite.config.js` contains no deployment-target selection or URL validation.
- `package.json` uses the bare `vite build` script; there is no repository policy for deployment-specific modes. A static `vite preview` is a local preview server, not proof of how production deployment artifacts are built.
- The frontend is separately hosted; this repository cannot confirm TLS termination, redirects, host CSP, or the actual deployed API/media origins.
- No production API domain is hardcoded, and the fix must preserve that.

The API-side HTTPS validation for `FRONTEND_URL` does not validate the frontend's outbound `VITE_API_URL`; they are separate configuration directions.

## Decision required

The code can be guarded without knowing a domain, but the repository currently cannot reliably distinguish a production-targeted artifact build from a local/static preview build. Guessing from the default Vite mode risks either accepting an HTTP API URL in a deployed artifact or breaking legitimate local preview workflows. This is therefore a small build-policy decision, not a fully resolved finding.

## Options

### Option A — Validate every build as production

For every Vite build, require absolute `VITE_API_URL` values to use HTTPS; continue accepting relative `/api`.

- **Advantages:** Simple rule; custom production/staging modes cannot accidentally skip enforcement.
- **Risks:** A developer making a static local build against an HTTP localhost API must switch to relative proxy/API configuration or use a different approved workflow.
- **Decision needed:** Whether local static builds must be supported with HTTP API targets.

### Option B — Use an explicit deployment-target signal (recommended)

Set a non-secret build-target indicator only in production-deployment build environments. When explicitly production-targeted, validate a non-empty absolute `VITE_API_URL` as HTTPS and accept relative `/api`. Leave ordinary development and local preview builds unchanged. The signal could be a dedicated Vite mode or a documented build environment variable; select one convention before implementation.

- **Advantages:** Strict for intended deployment artifacts while preserving local workflows; no domain is embedded.
- **Risks:** A hosting pipeline that forgets to set the signal could bypass the check. The release/build checklist must require it, and CI/build tests should verify it.
- **Decision needed:** Choose the signal and whether staging builds use the production-targeted rule.

### Option C — Require HTTPS for every absolute URL except localhost

Validate `VITE_API_URL` on all builds, allowing HTTP only for loopback hosts.

- **Advantages:** Does not depend on target identification and prevents accidental remote HTTP URLs broadly.
- **Risks:** Changes validation for all custom/local builds and treats an environment exception as policy. It may still not fully represent deployed build intent.
- **Decision needed:** Whether a localhost exception and all-build validation are acceptable.

## Recommendation

Choose **Option B**: make production-targeted build intent explicit and enforce at Vite config/build time rather than in browser runtime. When enabled:

1. If `VITE_API_URL` is unset or relative `/api`, preserve same-origin behavior.
2. If it is an absolute URL, require a valid HTTPS URL with a host and no embedded credentials.
3. Reject malformed or insecure absolute URLs with a clear error naming `VITE_API_URL`, without echoing URL values.
4. Do not define, inject, or hardcode any production hostname.
5. Apply the same rule to staging artifacts intended to exercise production-like cross-origin/TLS behavior; keep local Vite development and local preview builds outside the strict target unless the owner chooses otherwise.

## Proposed implementation and offline tests after approval

The smallest likely change is a small validation helper in `vite.config.js` (or an existing shared config utility if one is already established) that runs only for the selected deployment target. Keep `src/api/client.js` defaulting to `/api`; do not add a runtime rewrite or redirect.

Add focused tests for:

- Production-targeted relative `/api` accepted.
- Production-targeted absolute HTTPS URL accepted.
- Production-targeted HTTP, malformed URL, and URL credentials rejected without echoing supplied values.
- Non-production development and local preview builds retain current behavior.
- No domain is hardcoded.

Run only the focused build-config tests and Oxlint for changed JavaScript. No server, database, provider, or deployment connection is needed for these checks.

## Staging verification required

After policy approval and deployment:

- Inspect the generated frontend configuration to confirm the intended HTTPS API base or relative `/api` was built, with no secrets.
- Verify frontend and API are served over HTTPS, HTTP redirects to HTTPS, and browser requests use the intended API origin.
- Verify host-level frontend CSP allows only the approved API and media origins and does not rely on API middleware headers to configure a static frontend host.
- Verify actual API/media origins and browser behavior in isolated staging. This repository-only review cannot establish these host properties.

**Approval required:** Yes, for the explicit build-target convention and treatment of local static preview builds. Hosting TLS/CSP configuration and staging verification require separate hosting-owner approval.
