# UVS Prime Managed Redis Hosting Requirements

**Status:** Read-only hosting requirements review. No provider was selected or purchased. No `.env` file or credential was read; no Redis, database, external service, API, or Worker was contacted or started.

## Context and recommendation

The proposed shared limiter in [the implementation plan](./shared-rate-limiter-implementation-plan.md) would be used by every API instance through `express-rate-limit`. The separate Worker serves no HTTP requests and should not receive Redis credentials or open a Redis connection for this purpose.

Redis should hold **ephemeral rate-limit counters only**. It is not the application database, and the limiter does not require durable business data, backup/restore, or point-in-time recovery. Availability and correct short-lived counter sharing are important: if policy requires fail-closed behavior, a Redis outage can make rate-limited API routes unavailable until Redis recovers.

No evidence in the repository establishes whether the future API host, including any Hostinger plan, permits secure outbound connections to a managed Redis endpoint. Host compatibility, region, performance, service limits, availability, and price must be confirmed with the future API hosting provider and the Redis service owner before implementation or procurement.

## Minimum service requirements

### Redis version, protocol, and operations

There is **no defensible exact Redis major/minor version requirement until the implementation chooses and pins a specific `express-rate-limit` store adapter and Node.js Redis client**. The project currently uses `express-rate-limit` 8.x and has no Redis client/adapter dependency; the store adapter determines the exact protocol and command requirements. Do not treat “Redis-compatible” as sufficient without compatibility confirmation.

At minimum, the managed service must:

- Speak a Redis protocol version supported by the selected Node.js client and adapter (including any TLS/SNI/auth requirements the client uses).
- Support the adapter's required **atomic counter increment** and per-key expiration/remaining-time behavior. Counter keys must expire according to the policy windows rather than accumulate indefinitely.
- Support the store operations the selected adapter uses to implement the `express-rate-limit` store contract (`increment`, and, if used, `decrement`, `get`, and `resetKey`).
- Preserve atomicity and expiration semantics across concurrent calls and all API instances. If the adapter depends on a transaction, Lua script, server-side function, or a specific command such as `EVAL`, `EVALSHA`, `PTTL`, or `PEXPIRE`, the provider must permit that exact feature. This list is a compatibility checklist, **not** a claim that a particular adapter uses every listed command.
- Permit the selected client library's connection setup, health/readiness check (if used), and graceful disconnect behavior. Restricted serverless/REST-only offerings may not support the protocol or command interface required by the chosen adapter.

Before deciding a minimum server version, select candidate adapter and client versions, review their documented server-version support and command usage, and confirm the managed service's supported Redis/Valkey version and restrictions. Pin compatible dependency versions and test against the provider's actual Redis-compatible product in an isolated staging environment. Avoid using undocumented or provider-specific command behavior as an implicit compatibility guarantee.

### TLS and connection security

- Require encrypted TLS connections from API instances to Redis whenever the provider supports remote connections; reject plaintext public-internet access.
- Confirm certificate validation and hostname verification work with the Node.js client; do not disable TLS verification to work around certificate or SNI problems.
- Prefer private networking/peering or a provider-supported private endpoint. If the hosting platform cannot use private networking, confirm the provider's supported secure public endpoint, source-IP restrictions (if stable egress IPs exist), firewall policy, and TLS requirements.
- Use a unique, least-privilege Redis ACL/user credential for the API limiter. Grant only the commands/key patterns needed by the selected adapter. Keep credentials in the API secret manager; never put them in `VITE_` variables, source control, logs, health responses, or error messages.
- Use distinct staging and production instances or otherwise strictly isolated credentials and key namespaces. Do not share counters or credentials across environments.
- Define credential rotation and revocation without exposing credentials or interrupting API traffic unexpectedly.

### Connections and traffic capacity

No measured API traffic or hosting replica count is available, so exact capacity cannot be calculated from this repository. Provision only after gathering expected and peak request rates and running a representative load test.

Capacity planning must account for:

- Every request to `/api` currently consumes one global-policy counter operation.
- Authentication paths are covered by the global limiter and `/api/auth`; selected admin-auth paths add another overlapping policy. Thus those requests can perform multiple counter updates. The current policy windows are 15 minutes for global/auth/admin account/password and 1 hour for admin setup; see the rate-limit audit for exact limits.
- Peak concurrent API requests, burst patterns, API replica count/autoscaling maximum, number of policy stores, reconnect behavior, and health-check traffic.
- One reusable bounded connection pool per API process (or the chosen client's supported shared connection strategy), not a new TCP connection for each request. Total configured connections scale approximately with API replicas; ask the Redis provider for per-user and per-instance connection limits, idle timeout, connection rate limits, and failover behavior.
- Command latency at peak, maximum memory/throughput quotas, throttling behavior, and how the service behaves when a plan quota is reached.

Ask the provider for the exact limits and metrics included in the proposed plan. Set conservative connection and command timeouts, monitor latency/errors/connections/memory, and test that API autoscaling cannot exceed the Redis connection cap. Never size by multiplying the configured request quota alone; those quotas are thresholds, not a workload forecast.

### Availability and persistence

- Select a service whose availability target and support model are acceptable for a fail-closed API dependency. Confirm maintenance windows, failover behavior, regional outage handling, incident notification, and service-level commitment.
- Rate-limit counters are transient and may be lost/partially reset during failover or maintenance. Persistent storage and backups are not required for data recovery, but counter loss can temporarily weaken limits. Explicitly decide whether that risk is acceptable alongside a fail-closed policy during connection errors.
- Do not silently fall back to per-process memory when shared Redis is unavailable; that would mask loss of shared enforcement. The application plan proposes a safe 503 for affected requests, plus alerting and readiness behavior.
- Confirm TTL expiration is honored during normal operation and failover. Expired keys should not persist indefinitely. Configure a service memory policy suitable for short-lived limiter keys and understand whether eviction may remove active counters before the window expires.
- The Redis service should be independent of the Worker scheduler and should not share application PostgreSQL schema or business-data recovery procedures.

### Node.js runtime and client compatibility

`package.json` does not declare a Node.js `engines` range and contains no Redis client or `express-rate-limit` Redis store adapter. The hosting Node.js version is therefore not established by this review.

Before package selection:

1. Confirm the Node.js runtime version supported by the future API host and commit to a supported runtime range for deployment.
2. Select a maintained client and adapter compatible with the project's ESM module type and installed `express-rate-limit` 8.x API.
3. Verify their Node.js engine ranges, TLS options, ACL/auth format, command compatibility, connection pooling, reconnect behavior, timeouts, and shutdown APIs.
4. Confirm the adapter's store behavior and error propagation; avoid libraries that silently bypass limits or reconnect forever without bounded request behavior.
5. Test dependency security/maintenance and lock exact versions. This audit installed or researched no package and does not endorse a specific client/adapter.

## API hosting provider confirmation checklist

Ask the **future API hosting provider**, not assume from a generic platform description:

- [ ] Does this exact hosting plan support persistent Node.js API processes and long-lived outbound TCP/TLS connections to an external managed Redis endpoint?
- [ ] Are outbound Redis ports/protocols permitted? Are there egress firewalls, connection proxies, idle timeouts, TLS inspection, or plan restrictions?
- [ ] Can the API use a private Redis endpoint, private network, VPC peering, or equivalent? If public TLS is required, can the provider supply stable egress IPs for allowlisting?
- [ ] What source IP will Redis observe, and can it change during redeployment/autoscaling/failover?
- [ ] What is the API's actual region and maximum replica count? Can the Redis service be placed in the same or a nearby region?
- [ ] What are measured/expected network latency and packet-loss characteristics from the API host to the candidate Redis region?
- [ ] Does the platform recycle processes, suspend idle instances, or impose connection/request limits that affect a persistent Redis client?
- [ ] How are API-only secrets injected, rotated, and excluded from build logs/artifacts? Can the Worker have a different secret set?
- [ ] What are the hosting plan's outbound bandwidth, process, memory, and connection constraints?
- [ ] Does the platform already provide shared gateway/WAF rate limiting that would meet the required policies without an application Redis store?
- [ ] What additional monthly or usage charges apply to external egress, private networking, stable egress IPs, or Redis connectivity?

If the host cannot establish secure, supported, low-latency connectivity, do not proceed with the Redis approach on that plan. Re-evaluate edge/gateway limits or a separately reviewed shared backend architecture; do not claim in-memory counters are equivalent.

## Redis provider and region confirmation checklist

- [ ] Supported Redis/Redis-compatible server versions, protocol versions, command allowlist, Lua/script/transaction restrictions, maximum key/value sizes, and adapter compatibility.
- [ ] TLS versions/certificate chain/SNI, authenticated ACL support, private endpoint availability, IP allowlisting support, and credential rotation procedure.
- [ ] Per-instance and per-account connection limits, command/throughput limits, memory ceilings, plan throttling, and autoscaling behavior.
- [ ] Availability target, maintenance/failover behavior, regional disaster behavior, status/incident notification, support level, and applicable SLA.
- [ ] TTL accuracy and eviction policy; whether active limiter counters can be evicted under memory pressure.
- [ ] Service metrics available for connections, command latency, errors, memory, throttling, failover, and expiration.
- [ ] Data location/region, privacy and contractual requirements, retention behavior, and price including minimum tier, network egress, private networking, and support.

### Region placement

Prefer Redis in the **same cloud region** as the API when both products support it. This typically reduces round-trip latency and network variability for per-request counter operations. Co-location is a performance/reliability preference, not a correctness requirement: the API and Redis can operate across regions only if secure routing, latency, outage behavior, data-location requirements, and cost are acceptable.

The repository does not identify the future API region or any Redis provider region. Confirm actual regions and measure latency from the staging API host. Do not infer region from a public website domain, database region, or existing WordPress/Hostinger location.

## Deployment boundary and next decision

The proposed architecture is Redis shared by API instances only; the Worker remains Redis-free. No exact Redis version, service tier, connection count, region, cost, or Hostinger compatibility can be asserted until a client/adapter and hosting plan are selected for evaluation.

Before purchasing or implementing, obtain written answers to the API-host checklist, select a candidate adapter/client and verify its version/command requirements, then run isolated staging connectivity, multi-instance quota, latency/load, TLS, failover, and outage-policy tests. No production or staging readiness is claimed by this document.
