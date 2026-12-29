# UVS Prime CORS, CSP, HTTPS & Proxy Security Fix Plan

**Status:** Read-only implementation plan. No code, tests, hosting, domain, DNS, WordPress, or deployment settings were changed. No `.env` file was read and no external service was contacted.

## Goal and scope

Plan minimal code/test changes for the findings in the [CORS/CSP/HTTPS audit](./cors-csp-https-security-audit.md), consistent with the broader [production security readiness report](./production-security-readiness.md). Preserve bearer-token authentication and the separate API + Worker architecture. Do not turn CORS into authentication, enable cookie credentials, or make unrelated security changes.

## Proposed minimal implementation

### 1. Validate production frontend origins strictly

**Likely code:** [`server/config.js`](../server/config.js)

- Make `parseFrontendUrls` aware of the selected `NODE_ENV` (or pass the required protocol policy) and allow only `https:` origins when production.
- Keep current local HTTP origins/defaults for development and test. Preserve staging policy deliberately; default to HTTPS for non-local staging origins, while allowing local HTTP only for explicitly recognized local development/test origins if needed.
- In production, require `FRONTEND_URL` to be explicitly configured and non-empty; do not fall back to `http://localhost:5173`.
- Continue enforcing origin-only URLs, no credentials, no path/query/fragment, and reject empty comma-separated entries. Do not silently drop an invalid origin.
- Do not broaden wildcard/subdomain matching. The runtime CORS allowlist should contain exactly the configured origins.

**Focused tests:** extend [`server/config.test.js`](../server/config.test.js) for production missing `FRONTEND_URL`, production HTTP rejection, valid HTTPS origin acceptance, invalid origin/path/credentials rejection, and unchanged development localhost defaults. Verify errors list variable names only and never echo values.

### 2. Make CORS rejection explicit and testable

**Likely code:** new [`server/cors.js`](../server/cors.js) (or a small exported factory in an existing server module), plus [`server/index.js`](../server/index.js).

- Extract an origin-checking CORS factory taking an explicit validated allowlist. Preserve no-Origin support for non-browser clients, but never treat it as trusted authorization.
- Ensure unlisted browser origins receive no `Access-Control-Allow-Origin` header and a deliberate, safe client error (prefer an explicit 403 policy response rather than letting an origin denial become an unhandled generic 500). Avoid reflecting the rejected origin.
- Keep `credentials` disabled for the current bearer-token transport. Keep the existing methods and allowed headers unless separately approved.
- Ensure proxy/edge CORS behavior cannot add a broader wildcard or conflicting allow-origin header.

**Focused tests:** new [`server/cors.test.js`](../server/cors.test.js) or existing middleware tests should check exact allowed-origin matching, disallowed origin/no reflected CORS header/status, missing-Origin behavior, no credential header, preflight methods/headers, and that CORS does not bypass authentication. Use an Express app with stub route handlers; no database or provider required.

### 3. Align CSP with the actual frontend and integrations

**Likely code:** new [`server/security-headers.js`](../server/security-headers.js) or focused CSP factory, [`server/index.js`](../server/index.js), and tests in [`server/security-headers.test.js`](../server/security-headers.test.js). The actual static frontend policy belongs to its serving host, not the API process.

- Keep Helmet and its safe defaults. Make the API CSP distinct from the **frontend document CSP**; do not assume API response headers govern the static page.
- Identify the actual production frontend/API origins and enabled features before narrowing directives. The static frontend needs `connect-src` for its HTTPS API origin; `script-src`/`frame-src`/`connect-src` for Razorpay only if checkout is enabled; Google Identity script/frame/connect sources only if Google sign-in is enabled; and `img-src` for the intended Supabase public storage origin(s) only if those URLs are used.
- Replace broad `img-src https:` with explicit required image sources when practical. Do not add a generic API origin to a CSP directive that does not need it. Preserve `default-src`, `object-src 'none'`, and other protections.
- Treat CSP changes as behavior-sensitive: first validate real page resource requirements in staging, then enforce the narrow policy. If a staged report-only period is used, it must be temporary and have a sign-off to move to enforcement.
- Verify Razorpay checkout's actual script/frame/connect needs against the implemented checkout, and Google Identity's actual browser traffic; do not assume the API's current CSP is sufficient for the frontend.

**Focused tests:** assert the API Helmet CSP directives emitted by the configured middleware and ensure disallowed arbitrary image origins are absent after the chosen allowlist is applied. Static-host CSP requires staging response inspection/browser testing because it is not controlled by Express.

### 4. Define safe proxy trust and client-IP behavior

**Likely code:** [`server/index.js`](../server/index.js), optionally new [`server/proxy-config.js`](../server/proxy-config.js), [`server/config.js`](../server/config.js), and focused proxy/middleware tests.

- Do not set `trust proxy: true` or trust arbitrary `X-Forwarded-*` values.
- If the API must derive the original client IP/protocol behind a reverse proxy, configure a narrowly trusted proxy boundary (known IP/CIDR or exact hop count only where topology is fixed), and require the edge to strip client-supplied forwarding headers and write canonical values.
- Prefer host-provided trusted-proxy ranges/configuration over a hard-coded hop count if instances can be reached directly or routing depth varies. Ensure direct public access to the API origin cannot bypass the trusted edge.
- Keep request IP keying and HTTPS decisions based only on Express values after trusted proxy configuration. Do not use raw forwarded headers in app logic.
- If the hosting topology cannot guarantee a trustworthy client IP, rely on the gateway for client-IP limits rather than enabling unsafe application trust. Coordinate this with the [shared rate-limit plan](./shared-rate-limiter-implementation-plan.md).

**Focused tests:** create a test app with the proposed trust policy; verify known proxy headers produce the expected `request.ip`/`request.protocol`, untrusted arbitrary forwarding headers do not change them, and direct requests cannot impersonate the trusted proxy. Tests must reflect the selected topology and not encode a blanket trust setting.

### 5. Separate HTTPS enforcement responsibilities

**Application/build code likely to change:** [`src/api/client.js`](../src/api/client.js) and its tests only if a safe production build-time guard can be made without breaking local/test use; [`server/config.js`](../server/config.js) for HTTPS `FRONTEND_URL`.

- Require `VITE_API_URL` to be absolute HTTPS in production builds when cross-origin, while preserving same-origin `/api` and local HTTP development. Consider validating this at build/config time rather than attempting an insecure-runtime redirect.
- The API process currently listens with Express HTTP and should remain behind the approved TLS terminator unless a separately reviewed architecture requires end-to-end TLS. Application-level code should not issue a redirect based on untrusted `X-Forwarded-Proto`.
- CORS is not HTTPS enforcement. `upgrade-insecure-requests` and HSTS are browser policies, not a substitute for certificates, edge redirects, or TLS termination.

## Hosting and staging responsibilities (not code fixes)

The API host/reverse proxy and frontend host must own the following. They are outside this repository's current proof and must not be changed under this plan:

1. Provide valid TLS certificates for frontend and API hostnames and redirect/reject public HTTP at the edge before requests reach application routes.
2. Terminate TLS securely; ensure the API is reachable only through the trusted proxy/network if the application trusts proxy headers.
3. Strip incoming untrusted `Forwarded`, `X-Forwarded-For`, and `X-Forwarded-Proto` headers and set canonical values. Document proxy addresses/hops and the stable egress/networking model.
4. Configure frontend document CSP and security headers where the static frontend is served. Express API Helmet headers do not set headers on a separately hosted SPA document.
5. Configure exact `FRONTEND_URL` production origins and frontend build `VITE_API_URL` through approved deployment configuration; do not place secrets in build variables.
6. Confirm all subdomains covered by HSTS `includeSubDomains` support HTTPS before enabling/retaining that policy.
7. Verify hosting-level WAF/CORS/header behavior does not override or broaden the application allowlist/policy.

No hosting platform, Hostinger plan, proxy topology, domain, DNS, or external provider should be assumed or modified. Obtain written topology/configuration details from the deployment owner before selecting proxy trust behavior.

## Exact files likely to change

| File | Expected implementation change |
|---|---|
| `server/config.js` | Environment-aware strict origin parsing; require explicit HTTPS `FRONTEND_URL` for production; optionally validate a narrowly scoped trusted-proxy configuration if needed. |
| `server/config.test.js` | Production/development origin validation tests and secret-safe validation assertions. |
| `server/cors.js` (new) | Testable allowlist-based CORS middleware and safe rejection policy. |
| `server/cors.test.js` (new) | Origin allow/deny, preflight, credentials-off, and authentication-separation tests. |
| `server/index.js` | Wire CORS factory; set proxy trust only according to approved, validated topology; wire extracted Helmet/CSP policy if introduced. |
| `server/security-headers.js` (optional new) | Export testable Helmet/CSP configuration using minimal allowed sources. |
| `server/security-headers.test.js` (optional new) | Assert required API security headers and CSP sources/restrictions. |
| `src/api/client.js` (only if needed) | Production HTTPS validation for cross-origin `VITE_API_URL`; keep local and same-origin behavior. |
| Existing `src/api` tests or `src/api/client.test.js` (new only if absent) | Verify HTTPS production URL contract without network calls. |

No changes to authentication, payment logic, Worker behavior, database schema, deployment files, `.htaccess`, WordPress, DNS, or hosting configuration are part of the proposed code patch.

## Focused validation plan

1. Run only the config and new CORS/security-header/API-origin focused tests.
2. Run Oxlint on changed JavaScript/JSX files.
3. Do not start API/Worker, contact external services, or connect to a database as part of unit validation.
4. In approved staging, inspect actual frontend and API response headers; exercise allowed/disallowed origins, preflight, HTTP-to-HTTPS edge behavior, and spoofed forwarding headers.
5. Exercise the actual enabled Google/Razorpay flows and storage image loading only with authorized staging/test configuration; no production credential or real payment is needed.
6. Verify CSP in browser devtools/reporting and resolve all required-resource violations before enforcement/sign-off.

## Rollout and rollback considerations

- Deploy HTTPS origin validation and CORS policy with the explicit production origin list available; otherwise production startup should stop rather than fall back to localhost.
- Keep the previous known-good release/configuration available for application rollback. Do not roll back to wildcard CORS or blanket proxy trust.
- CSP narrowing can block checkout, sign-in, or images. Roll back only to a reviewed known policy if staging demonstrates a functional regression; keep the exact policy and cause documented. Do not loosen to broad `https:` sources as a reflex.
- Hosting TLS, redirects, proxy header sanitation, and frontend headers must have their own authorized configuration rollback plan from the hosting owner.
- Roll back all API replicas consistently so they do not enforce conflicting origin/proxy/CSP behavior. Re-verify staging before any production change.

## Readiness boundary

This plan does not assert that any current host accepts or rejects HTTP, that any frontend CSP is deployed, or that proxy headers are sanitized. Code changes can close parser/middleware gaps but cannot prove TLS termination, domain configuration, frontend response headers, or real browser behavior. Production readiness requires owner-approved staging verification.
