# UVS Prime Rate-Limit Security Audit

**Status:** Read-only source audit. No `.env` files or credential values were read. No Redis, database, or external service was contacted, and no API or Worker was started.

## Summary

The API uses `express-rate-limit` v8 with the default in-memory store and default IP key generator. There is one general limiter on `/api` and additional, overlapping limiters on `/api/auth` and three selected admin-auth paths. Because each API process keeps independent counters in memory, these settings do not enforce a shared quota across multiple API instances. The entry point does not configure Express `trust proxy`; the actual client IP observed by the limiter must be verified for the deployed proxy topology.

`express-rate-limit` supports custom external stores, but this application does not configure one and no Redis/database rate-limit store dependency was found in the application manifest. For multiple API replicas, a trusted gateway/WAF or a supported shared store is required if the configured limits are intended to apply across the deployment.

## Confirmed code findings

### Coverage and configured windows

The following middleware is registered in [`server/index.js`](../server/index.js), after CORS and before the route handlers:

| Scope | Limit | What it covers |
|---|---:|---|
| `/api` | 300 requests per 15 minutes | All API routes, including public reads, authenticated/customer routes, admin routes, webhooks, and health. |
| `/api/auth` | 20 requests per 15 minutes | All authentication endpoints, including registration, customer/admin login, Google sign-in, password reset requests, and reset submission. These requests also count toward the general `/api` limit. |
| `/api/auth/admin-setup` | 5 requests per hour | Initial admin setup attempts. Also counts toward `/api/auth` and `/api`. |
| `/api/auth/admin/account` | 10 requests per 15 minutes | Admin account update. Also counts toward `/api/auth` and `/api`. |
| `/api/auth/admin/change-password` | 10 requests per 15 minutes | Admin password change. Also counts toward `/api/auth` and `/api`. |

These are request-count limits, not per-account or per-operation limits. The selected admin-auth paths have their own narrower buckets; other `/api/admin/*` operations are covered only by the general `/api` limiter. Static `/uploads` files are mounted outside `/api` and are not covered by these API limiters. CORS is registered before the limiters and may answer browser preflight requests without passing them through the API rate-limit middleware.

### Storage, keying, and multiple instances

- No limiter specifies a `store`; `express-rate-limit` therefore uses its built-in `MemoryStore`. Its counters are local to the Node process and are cleared on process restart.
- The default key generator uses the request IP (including the package's default IPv6 subnet handling); no application `keyGenerator` is configured.
- The middleware does not share state between API processes. With N independent instances, requests distributed among them can consume separate counters, and the practical deployment-wide allowance can increase with instance count. Load-balancer affinity does not make the store durable and does not guarantee consistent enforcement through restarts or routing changes.
- Express `trust proxy` is not configured in the API entry point. Unless set elsewhere by hosting/bootstrap code, Express defaults to not trusting forwarded proxy headers. In that case the limiter uses the socket peer address rather than a client IP asserted via `X-Forwarded-For`. If proxy trust is enabled by deployment code or infrastructure, the trusted-hop configuration and header sanitization become security-sensitive; trusting arbitrary client-supplied forwarding headers can make IP-based limits spoofable.
- `express-rate-limit` exposes a custom `store` option and supports external store adapters. No shared Redis or database store is wired into the project manifest or API configuration. The package's default store is appropriate only for best-effort per-process limits, not deployment-wide limits for a horizontally scaled API.

### Headers and rejection response

- All configured limiters enable `standardHeaders: 'draft-8'` and disable legacy headers. The library emits standardized rate-limit metadata; the default response when a limit is exceeded uses HTTP 429 and the package's generic message, “Too many requests, please try again later.” The library also provides retry timing metadata.
- No custom handler or message is configured. The response is generic and contains no account, token, credential, or internal configuration data. Standard quota/reset headers intentionally disclose the applicable quota and reset timing to the requester; that is normal protocol behavior, but the values should be reviewed if policy requires hiding quotas.
- No application-specific JSON 429 contract or `Retry-After` handling is defined in `server/index.js`; clients should not assume the API's usual JSON error envelope for rate-limit rejections. Confirm exact response headers/body against the pinned installed dependency and deployed proxy behavior.

### Tests and coverage gaps

- No application test was found that exercises the API limit thresholds, overlapping buckets, 429 body/status/headers, IP keying, proxy behavior, limiter store failures, reset behavior, or multi-instance behavior.
- `express-rate-limit` itself has package tests/documentation and the installed v8 package supports standard headers and custom stores, but package-level tests do not verify this application's deployment or middleware wiring.
- Without starting the API, this audit did not exercise actual responses or determine whether the hosting platform changes Express proxy settings.

## Staging and deployment verification required

These checks require an explicitly approved non-production environment. None was performed for this audit.

1. Document the number of API instances, load-balancer routing behavior, and whether limits must be per-IP, per-account, per-route, or deployment-wide. Confirm whether the global 300/15-minute quota and narrower auth limits fit expected legitimate traffic and abuse scenarios.
2. Verify the actual Express `request.ip` behind the production-equivalent proxy. Configure only the known proxy hop/range or a platform-supported trusted-proxy setting; ensure the edge overwrites untrusted client forwarding headers. Do not enable blanket proxy trust without confirming the network topology.
3. If limits must be shared, choose one approved architecture: enforce limits at a trusted gateway/WAF, or wire a maintained shared store such as a Redis adapter supported by `express-rate-limit`. Confirm atomic increments, expiration/window behavior, key namespace/environment isolation, store access controls, and behavior when the shared store is unavailable. Do not use the application business database as a limiter store without a separately reviewed capacity/availability design.
4. Decide fail-open/fail-closed behavior for shared-store outages. The package option defaults to not passing requests on store errors, but the in-memory implementation currently has no shared-store outage path. Validate the selected behavior with synthetic staging failures and alerts.
5. From a controlled test client, verify one under-limit request, threshold boundary, 429 status/body, draft-8 headers, retry timing, and that credentials/PII are absent. Test all overlapping auth/admin paths, including that admin business routes currently use only the global bucket.
6. With multiple staging API instances, verify a client's requests share the intended quota across instances and after process restart/deployment. Confirm no testing affects production or real customer traffic.
7. Verify behavior for IPv4, IPv6 clients, internal health probes, and expected proxy/NAT groupings. Confirm browser preflight behavior and whether edge-level controls also count or bypass `OPTIONS`.

## Overall disposition

**Confirmed code gap:** rate limits are process-local, and there is no configured shared store; proxy trust is not configured in the inspected API entry point. These are launch blockers if production runs multiple API instances and requires deployment-wide limits.

**Unverified deployment facts:** actual replica count, gateway/WAF protections, proxy trust established outside the application, client-IP forwarding, and runtime 429 behavior require staging/hosting verification. This document does not establish whether production is single-instance or whether its edge already enforces shared limits.

No application code or tests were modified. No environment file, database, Redis service, API, Worker, migration, or external service was accessed.
