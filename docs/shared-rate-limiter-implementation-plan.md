# UVS Prime Shared Rate Limiter Implementation Plan

**Status:** Read-only design plan. No code or dependencies were changed, no `.env` file was read, and no Redis, PostgreSQL, external service, API, or Worker was accessed or started.

## Recommendation

Use a **managed Redis-compatible service with a shared `express-rate-limit` store** for production API replicas, while retaining the existing in-memory store only for development and tests. The API instances should share the same Redis endpoint and policy-specific key prefixes. The separate Worker does not need rate-limit access because it does not serve HTTP.

This is the best fit of the three compared options when production runs multiple API instances: shared counters are Redis's intended use case, short-lived counters need no application-database schema, and limiter traffic remains independent of PostgreSQL business queries. It introduces a paid/managed service (or a separately operated Redis service), credentials, network/TLS configuration, and an availability dependency. Do not select or deploy it until the API host is confirmed able to reach a managed Redis-compatible endpoint securely.

If the approved API hosting platform already provides reliable deployment-wide request limiting at its gateway/WAF and that capability satisfies the required policies, using that edge service may avoid adding Redis; it should be evaluated as an alternative architecture, not assumed to be active. This plan recommends Redis among the three requested application limiter choices.

## Current state from repository review

- [`server/index.js`](../server/index.js) mounts a 300-per-15-minute `/api` limiter and overlapping narrower auth/admin-auth limiters. No limiter supplies a store, so `express-rate-limit` v8 uses its process-local `MemoryStore`.
- The existing limiter policies use the package's default IP keying, draft-8 standard headers, and no legacy headers or custom rejection handler.
- No shared Redis or PostgreSQL limiter adapter is configured in [`package.json`](../package.json). The production rate-limit audit found no application tests for policy enforcement or multi-instance behavior.
- The production architecture uses distinct API and Worker processes. Only API processes serve these HTTP requests; the Worker should not receive the Redis rate-limit credential.
- The repository requires persistent Node processes for the API/Worker but does **not** establish the actual API hosting plan's outbound Redis support, VPC/networking, Redis availability, or product cost. These require hosting-owner verification.

## Options compared

| Criterion | Redis-backed shared store | PostgreSQL-backed shared store | Existing in-memory store |
|---|---|---|---|
| Multi-instance consistency | Shared, subject to all API instances using the same store, key policy, prefix, and compatible window/atomic operation semantics. Best application-level fit. | Can share counters if the adapter uses atomic updates/transactions and every API uses the same database/schema. Correctness depends on adapter implementation and transaction design. | No cross-process sharing. Each API instance has independent counters; restart clears them. |
| Availability and failure | Adds a service dependency. Redis outage/timeout needs explicit fail-closed behavior for protected routes, with a clear 503 and alert. Highly available managed Redis reduces, but does not eliminate, this risk. | Reuses the application database but ties abuse protection to database availability and connection capacity; database degradation can impair both business requests and throttling. | No external dependency, and continues while the API process is alive; limits silently fragment across replicas and reset on restarts. |
| Security and IP/proxy | Requires secret-protected TLS/network access and a scoped Redis user/credential. Shared IP keys still depend on correct trusted-proxy configuration and sanitized forwarding headers. | Reuses DB connectivity but adds counter tables/permissions or an adapter-specific persistence design. Use parameterized operations, bounded retention, and least-privilege DB permissions. Same proxy/IP risk. | No store credential. Uses process-observed IP; without trusted proxy configuration this may be the proxy/socket address rather than the client. Same IP spoofing concern if forwarded headers are trusted incorrectly. |
| Performance | Typically low-latency counter operations, but adds a network round trip for each limiter hit and an extra dependency. Use connection reuse and sensible timeouts. | Adds database reads/writes to request handling, transaction contention, table/index churn, and cleanup work; can contend with order/auth/application traffic. | Lowest per-request overhead and simplest runtime behavior, but unsuitable for deployment-wide enforcement. |
| Operational complexity | Requires provisioning, access control, TLS, monitoring, availability/backup policy, network reachability, and outage runbooks. Counters are transient; persistence/backup is generally unnecessary, but environment isolation and namespace separation are necessary. | Requires schema/adapter ownership, migration or table lifecycle, cleanup/index maintenance, capacity monitoring, permissions, and contention testing. | Simplest. No additional service or environment configuration. |
| Hostinger/API host compatibility | Not established by repository evidence. The API host must support a persistent Node process and outbound TLS/network access to the chosen Redis endpoint; private networking, egress restrictions, and latency must be checked with the host. A separately managed Redis service may add monthly cost. | Likely reachable wherever the current app database is reachable, but increases traffic to that database. No extra service may be needed if reusing the existing PostgreSQL service, though adapter development/maintenance still has cost. | Works wherever the API process runs. Does not satisfy shared limits for horizontally scaled instances. |
| Additional hosting cost | Managed Redis or Redis-compatible service may incur a separate monthly/usage charge; exact price and minimum plan depend on selected provider and were not researched/verified. Self-hosting adds operations and availability cost. | May avoid a new Redis subscription but can require higher PostgreSQL capacity, and possibly adapter/engineering costs. | No direct infrastructure cost, at the expense of weakened deployment-wide limits. |

### Redis versus PostgreSQL assessment

Redis is recommended over PostgreSQL for limiter state because request counters are short-lived coordination data, not business records. PostgreSQL-backed limiting remains a reasonable fallback only if Redis connectivity is not supported and a reviewed adapter provides atomic increments, expiration, cleanup, and acceptable request latency. Avoid ad hoc read-then-write counters: races can over-allow requests. Avoid adding limiter writes to the existing order/auth database without load and failure-isolation analysis.

The current in-memory approach is acceptable for local development and tests, or for intentionally best-effort per-process throttling. It is not a production substitute for shared enforcement when multiple API instances are expected.

## Proposed implementation boundaries

### Middleware and policy structure

1. Extract limiter creation into a small server module, proposed [`server/rate-limit.js`](../server/rate-limit.js), or an equivalent focused factory. Preserve the existing windows/limits and overlapping scopes until product/traffic owners explicitly approve policy changes.
2. Provide independent policy-specific Redis key prefixes for the general API, auth, admin setup, admin account, and admin password-change limiters. Keep the same relevant configuration and prefixes across API replicas, but namespace counters by environment/application so staging cannot affect production.
3. Configure each limiter to use its own Redis store instance/prefix while reusing a bounded shared Redis client/connection. Confirm the selected adapter's supported `express-rate-limit` version/API and atomicity before implementation; do not assume two limiter instances can safely share a store namespace.
4. Preserve draft-8 standard headers and generic 429 behavior unless an explicit API contract change is approved. Add a consistent safe error response for limiter-store failures, distinct from 429.
5. Keep the limiter on API requests only. Do not start a Redis client in the Worker and do not give the Worker Redis credentials unless a separately approved Worker feature requires it.

### Production availability behavior

- Production must not silently fall back to `MemoryStore` if shared mode is configured or its connection fails.
- Recommended behavior: **fail closed** for rate-limited API traffic when Redis is unavailable, returning a generic 503 service-unavailable response (not a false 429 and not a success-shaped bypass), logging safe error metadata, and raising an operational alert. Ensure Express error middleware can distinguish store errors without returning internal Redis details.
- Initialize/validate the Redis client before the API accepts traffic or make readiness fail until the shared store is usable. Bound connect/command timeouts; do not leave requests indefinitely pending.
- Keep health checks lightweight. Readiness may include the limiter dependency or its connection state; do not expose Redis hostnames, key names, or error details in public health responses.
- Use a Redis service with an explicit availability target appropriate to the API. Define recovery behavior after outages and understand that expired limiter counters may temporarily reset/enforcement may change after failover depending on the service.

## Likely files to change during a separately authorized implementation

| File | Expected change |
|---|---|
| `server/rate-limit.js` (new) | Construct policy-specific shared stores and middleware; retain a testable in-memory mode for local use. Map backend-store failures to a safe operational error. |
| `server/index.js` | Replace inline limiter construction with the factory; configure readiness/error integration and ensure initialization occurs before accepting requests. |
| `server/config.js` | Validate a production shared-store mode and Redis URL/connection settings; keep local development defaults. Avoid exposing URL credentials in config errors/logs. |
| `server/config.test.js` | Cover required/invalid production settings, local defaults, secret-safe errors, and API-vs-Worker configuration scope. |
| `server/rate-limit.test.js` (new) | Unit/integration tests using fake store commands or an in-memory test adapter; no production Redis needed. Cover shared keys, policies, errors, 429 contract, and failure responses. |
| `package.json`, `package-lock.json` | Add a maintained `express-rate-limit` compatible Redis store/client dependency, after verifying current versions/APIs and license/maintenance status. |
| `docs/production-configuration-checklist.md` | Document production Redis settings, API-only secret scope, readiness, and required host connectivity. |
| `docs/production-security-readiness.md` | Mark code-level limiter risk addressed only after implementation; retain staging verification items. |
| `README.md` | Update if it describes current memory-store behavior or deployment configuration that changes. |

No application code, dependency manifest, or other document was modified as part of this plan.

## Proposed environment configuration

Names below are proposals, not currently supported settings:

| Setting | Classification | Proposed use |
|---|---|---|
| `RATE_LIMIT_STORE` | Non-secret | `redis` in production; default to `memory` for development/test. Production startup should reject `memory` when shared limiting is the approved production requirement. |
| `RATE_LIMIT_REDIS_URL` | Secret connection string | TLS URL to the approved Redis-compatible service, stored only in the API secret manager. Never expose in frontend variables, logs, diagnostics, or config error text. |

Alternatively the host may inject separate host/port/user/password/TLS settings rather than a URL; choose one reviewed interface and validate it without echoing values. Require encrypted transport when supported, least-privilege credentials, network restrictions, connection reuse, and environment-specific key prefixes. Do not put these values in `VITE_` variables. Do not provide Redis settings to the Worker. Avoid repurposing `DATABASE_URL` or a generic `REDIS_URL` if that makes ownership/scope unclear.

## Required tests and validation for implementation

### Automated, focused tests

- Existing threshold semantics and exact route scopes are preserved, including overlapping auth/admin counters.
- A fake shared store demonstrates that independently constructed API limiter instances use the same policy keys and observe shared counter state. Do not rely on `MemoryStore` to claim multi-instance sharing.
- Store namespaces are distinct by policy and environment; counters from one limiter do not collide with another.
- 429 returns HTTP 429 with generic body and expected draft-8 headers; no credential, IP, account, or internal store details are added to the body.
- Store timeout/connection errors produce the selected safe 503/fail-closed behavior; they are not reported as 429, silently bypassed, or leaked to clients. Verify logs contain only safe error metadata.
- Invalid/missing production store settings fail config validation; development/test may use memory with no Redis dependency.
- Worker-role config does not require or instantiate Redis; production API-role config requires the configured shared store when that mode is mandated.
- Reconnect/shutdown behavior does not leak Redis connections or hang API shutdown.

Run the new focused tests, existing config tests, and Oxlint for changed JavaScript. No live Redis test is required in unit tests.

### Staging-only operational checks

After code review and explicit staging approval:

1. Confirm the API host can reach the isolated staging Redis endpoint over TLS with the intended authentication; confirm the provider plan, network path, and expected costs with the host/service owner.
2. Deploy at least two staging API instances and demonstrate shared quotas across instances and across a restart/redeployment.
3. Verify Express client-IP values and forwarding-header sanitization behind the production-equivalent proxy before relying on IP-keyed limits.
4. Test rate-limit thresholds, headers, CORS preflights, IPv4/IPv6 behavior, and health probes using synthetic traffic.
5. Simulate a Redis timeout/unavailability in staging and verify the agreed fail-closed response, alerts, and recovery. Confirm payment/webhook/API flows do not falsely appear to have succeeded after limiter-store failure.
6. Confirm the Worker has no Redis connection or Redis secret and continues to run independently.
7. Check Redis service metrics, connection counts, latency, limits, alert routing, key expiry, and isolation between staging and production.

## Rollback strategy

1. Keep the implementation behind a validated `RATE_LIMIT_STORE` setting or feature/config switch. In production, do **not** automatically fall back to per-process memory when Redis fails; such a fallback hides a loss of shared enforcement.
2. If the Redis-backed release fails, remove/roll back the API release or route traffic to a known-good API version. If a temporary memory-limiter rollback is explicitly accepted, first document that deployment-wide limits are degraded, apply compensating gateway/WAF limits, and obtain owner approval. Do not describe that state as shared protection.
3. Keep the Redis service and credentials until all API instances are rolled back and no deployed code uses them. Then revoke or rotate the API-only credential and remove the setting through the secret manager. Rate-limit counters are transient; do not migrate them into PostgreSQL or alter application data during rollback.
4. Roll back API replicas consistently; mixed versions using different prefixes/configuration can fragment counters. Verify routing and intended rate limits after rollback in staging before production action.
5. No schema migration should be required for the Redis plan. If an implementation later chooses PostgreSQL storage instead, its table/migration and rollback lifecycle need a separate reviewed plan.

## Readiness boundary

This plan does not establish that the current or future API host supports Redis, that PostgreSQL has spare capacity for limiter traffic, or that a multi-instance deployment is currently configured. Confirm hosting capabilities and costs before implementation. Production readiness still requires approved staging verification and deployment-owner acceptance of the shared-store outage policy.
