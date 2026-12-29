# UVS Prime — Supabase Staging Database Integration Preparation

**Status:** Historical preparation report. Use only the current migration runbook below for the two-phase workflow. The remaining project references, `.env.staging.local` guidance, and 22-migration count are retained as historical context and are not current target instructions.

## Current staging migration runbook — 2026-11-24

This section supersedes the historical project references and migration counts below for the two-phase staging migration workflow. The approved non-secret staging project reference is `oyxcobiuevowdxjlqjsn`. Do not use any Production project or older project reference described in this historical report.

The ordered local migration set contains 40 migrations. The verified boundary is:

- Migration 26: `20261114121500_catalog_performance_indexes`
- Migration 31 (Phase 1 cutoff): `20261116152200_vendor_payout`
- Migration 32 (first migration held for preflight): `20261117100000_marketplace_safety_foundation`
- Migrations 33–40 follow migration 32 in timestamp order.

The Prisma CLI requires `DIRECT_URL`; the staging workflow reads that already-injected process variable, validates its Supabase project reference in memory, and never loads `.env`. Supply the variable through the approved secret manager or a protected operator shell without printing it. Both commands require typing the exact staging project reference and a separate phase authorization. Phase 2 additionally requires an explicit preflight-review confirmation and a ledger containing exactly the successfully applied first 31 migrations.

## Staging credential rotation inventory and verification

This is a post-rotation procedure only. No password rotation, environment update, deployment, or database query was performed while preparing it.

| Consumer | Variables and scope | Rotation action |
|---|---|---|
| Local `.env.staging.local` | `DATABASE_URL` and `DIRECT_URL`; local Staging file, both previously identity-checked against the approved project | Replace both connection values after the owner rotates the Staging database password. |
| Vercel `uvs-frontend-preview` | Preview `DATABASE_URL` is configured; Preview `DIRECT_URL` is absent. The saved secret is write-only, so its project identity and whether it uses the exposed password are unverified. | After rotation, set Preview `DATABASE_URL` to the approved Staging value and verify its project reference in memory. Do not add Preview `DIRECT_URL`: the Preview runtime uses `DATABASE_URL`; staging migration commands consume an operator-injected `DIRECT_URL`. |
| Preview API and Worker | `DATABASE_URL`, via the shared runtime Prisma client in `server/db.js` and `server/worker-runtime.js` | Refresh the Preview deployment/runtime after updating its Preview variable so new database connections use the rotated credential. |
| Local read-only connection verifier | `DATABASE_URL` and `DIRECT_URL` loaded only from `.env.staging.local` | It validates both URLs before creating Prisma and performs only `SELECT 1`. Use only after the owner authorizes that read-only check. |
| `scripts/staging-migrate.js`, `scripts/initialize-staging-payment-environment.js`, and `scripts/seed-staging-catalog.js` | Operator-injected `DIRECT_URL`; catalog seeding also requires `DATABASE_URL`. These scripts can migrate or write data. | Refresh secured operator-supplied values if these scripts are separately approved for use. Do not run them for credential verification. |

Repository and available Vercel metadata do not establish whether external secret managers, operator shells, or other deployment systems also hold Staging credentials. The owner must inventory those consumers before rotation. Do not inspect generic `.env` files or Production-scoped settings as part of this Staging procedure.

### Post-rotation sequence

1. The owner rotates the database password only for project `oyxcobiuevowdxjlqjsn` in the official Staging Supabase settings. Obtain fresh connection URIs from that project's **Connect** settings; never reconstruct, display, or log them.
2. Securely replace both local `DATABASE_URL` and `DIRECT_URL` in `.env.staging.local`. Update only Vercel Preview `DATABASE_URL` for `uvs-frontend-preview`; do not add `DIRECT_URL` there unless a separately approved Preview migration workflow proves it is required.
3. Before any database connection, run the verifier's in-memory target checks. It requires both URLs, validates each against `STAGING_PROJECT_REFERENCE` through `assertScriptDatabaseTarget`, rejects mismatched targets, and only then creates Prisma. After explicit owner authorization, `node scripts/verify-staging-db-connection.js` performs only read-only `SELECT 1`.
4. Only after target identity is proven and a read-only query is explicitly authorized, open the SQL Editor from the dashboard for the exact approved Staging project and run this marker read:

   ```sql
   SELECT "id", "environment"
   FROM "PaymentDataEnvironment"
   WHERE "id" = 'primary';
   ```

   Do not use `scripts/verify-test-payment-database.js` or `scripts/initialize-staging-payment-environment.js` for this check; they can upsert the marker. Do not run migrations, seeds, payment operations, or writes. Stop if project identity or the marker result is unexpected.

### Phase 1 — apply migrations 1–31 only

```powershell
npm run db:migrate:staging:phase1
```

The helper validates that the local migration names still match the reviewed 40-migration sequence. It copies the original first 31 `migration.sql` files byte-for-byte, plus `migration_lock.toml`, to a temporary directory; invokes Prisma `migrate deploy` with a temporary config pointing to that snapshot; and verifies the ledger afterward. It does not edit migration SQL, the schema, or `_prisma_migrations`. On success, the process exits after printing the preflight instructions. **Phase 2 is never automatic.**

### Mandatory pause — read-only Migration 32 preflight

In the Supabase SQL Editor opened from the project whose reference is exactly `oyxcobiuevowdxjlqjsn`:

1. Run [`scripts/marketplace-backfill-preflight.sql`](../scripts/marketplace-backfill-preflight.sql) and securely review all results.
2. The file does not include Migration 32's orphan-`VendorOrder` guard. Also run:

   ```sql
   SELECT COUNT(*) AS orphan_vendor_orders
   FROM "VendorOrder" vo
   LEFT JOIN "Order" o ON o."id" = vo."orderId"
   WHERE o."id" IS NULL;
   ```

3. Stop for manual review if any counts or reserved-vendor details are unexpected, if partially attributed order items or orphan vendor orders exist, or if the preflight's expected baseline is not understood. The preflight includes order identifiers; protect its output and do not paste customer/order data into chat.
4. Do not apply migration 32 until the operator has reviewed and approved the results.

### Phase 2 — apply migrations 32–40 after approval

```powershell
npm run db:migrate:staging:phase2
```

This is a distinct invocation. It revalidates the staging project reference, requires the operator to confirm preflight review and authorize Phase 2, and refuses unless the ledger contains exactly the complete first 31 migrations. It then uses the original full migration directory, so Prisma applies only the pending migrations 32–40. If the command fails or its outcome is uncertain, inspect the ledger read-only before any retry.

**Superseded on 2026-11-25:** Earlier guidance stated that `npm run db:migrate` applied all pending migrations. It now uses a local-only target guard and rejects remote Supabase databases. For Staging, use only the phased commands above. Production migrations require a separately reviewed and approved path. Never edit migration history, use `migrate resolve` to simulate application, or manually replay SQL. This runbook does not establish that any migration is currently applied and does not replace target-specific ledger review.

## Operator-reported Staging status — 2026-11-25

The project operator reports that migrations 1–40 have been completed and verified on the approved Staging project, and that `PaymentDataEnvironment` row `primary` is verified as `test`. This is an operator-reported status, not an independent verification by this documentation update; no database connection or ledger/marker query was performed.

This report does not independently establish that the historical StoreConfig checksum discrepancy has been resolved. Do not infer checksum verification from the reported migration count alone.

## Follow-up audit — 2026-11-12

Supabase MCP confirmed `UVSPRIME-STAGING` (`fwupxtoosmmcnzesliat`) in `ap-south-1`, `ACTIVE_HEALTHY`, PostgreSQL 17. The local staging URLs passed sanitized checks for the exact project reference, Session Pooler region/port, username, database, and encoded-password round trip.

The runtime `DATABASE_URL` had been using the Transaction Pooler (port 6543), which is not the selected mode for the persistent Node API/Worker. It was changed to the already-configured staging Session Pooler endpoint (port 5432); `DIRECT_URL` and its credential were preserved. The verifier now requires the staging reference and Session Pooler mode and reports only allowlisted error codes/categories.

One post-fix read-only Prisma `SELECT 1` attempt was rejected during authentication. Prisma did not expose a PostgreSQL SQLSTATE or a safe underlying code, so the exact authentication cause remains unverified. No successful database connection is claimed. No `.env` was read or modified, and no migration, write, seed, application process, or Production project was accessed.

## Staging-only read-only connection verification

The local `.env.staging.local` template is Git-ignored by the repository's `.env.*` and `*.local` rules. Enter only the staging `DATABASE_URL` and `DIRECT_URL` values there; do not use or replace `.env`. Run `node scripts/verify-staging-db-connection.js` only after explicit authorization for its read-only check. The verifier loads only `.env.staging.local`, validates both required URLs against the authoritative `STAGING_PROJECT_REFERENCE` before creating Prisma, and runs only `SELECT 1`. It does not start the API or Worker, invoke Prisma CLI configuration, or run migrations.

## Repository configuration

- [`prisma/schema.prisma`](../prisma/schema.prisma) uses PostgreSQL and reads `DATABASE_URL`.
- [`server/db.js`](../server/db.js) creates `PrismaClient` when `DATABASE_URL` is present. The API and Worker use this same runtime configuration.
- [`prisma.config.ts`](../prisma.config.ts) loads `.env`, requires `DIRECT_URL` for Prisma CLI commands, and assigns it to `DATABASE_URL` for those CLI operations. Therefore `DIRECT_URL` is the migration/Prisma CLI connection target. The schema itself does not declare `directUrl`; runtime Prisma uses `DATABASE_URL`. `DIRECT_URL` is also consumed by guarded admin-setup/recovery target validation.
- [`prisma/migrations/migration_lock.toml`](../prisma/migrations/migration_lock.toml) identifies PostgreSQL. There are 22 local migration SQL files.
- [`.env.example`](../.env.example) remains a local-development template; it contains no staging or production connection details. Its comments now distinguish local configuration from staging and explain the connection-mode choice.
- The generic `npm run db:migrate` command is local-only and rejects remote Supabase targets. Use the phased Staging commands above; do not treat this generic command as a Staging or Production migration path.

## Supabase MCP read-only findings

The connected MCP returned one project: **UVSPRIME**, reference `awsmydslvxuujzetlptc`, region `ap-southeast-1`, status `ACTIVE_HEALTHY`, PostgreSQL 17 (`17.11.0.003`). This is the Production project. It must not be used by Development or Staging provisioning.

The project list exposed no separate staging project. The MCP `list_migrations` operation returned an empty list. That operation does not inspect Prisma's `_prisma_migrations` table, so it does not establish whether any of the 22 repository migrations are applied to a database. No application tables, rows, or migration ledger were queried.

There is currently no independently verified remote Development Supabase project approved. Development Admin setup, recovery, and account-update paths therefore accept only local loopback database targets. **A separate isolated Staging Supabase project (or explicitly approved disposable Staging branch) and its own credentials are prerequisites. Do not reuse the Production project or its connection details.**

## Local configuration presence check

The repository `.env` file exists, but its contents were not opened, parsed, loaded, or copied. The current PowerShell process does not have `DATABASE_URL` or `DIRECT_URL` set; this does not establish whether the uninspected `.env` contains either variable. The API and Worker entry points import `dotenv/config`, so starting either would load `.env`; neither process was started. No application-level database connection check was possible without a verified staging target.

The project-local Prisma CLI exists, but `prisma validate` was intentionally not run because Prisma config loads `.env`. No Prisma CLI operation or connection attempt was made.

## Connection method

Supabase's [Postgres connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) recommends:

- **Direct connection** for persistent backend services when the hosting network supports IPv6 (or the project has IPv4 connectivity enabled).
- **Supavisor Session mode** when the application host is IPv4-only and needs a persistent backend connection.
- **Not Transaction mode** for this long-running API and Worker. Supabase positions transaction pooling for serverless or short-lived tasks.

For UVS Prime, select Direct if the approved staging host supports the project's direct connection; otherwise select the **Session** pooler option in the staging project's Dashboard **Connect** panel. Use the generated connection URI rather than constructing one manually. Set runtime `DATABASE_URL` to the chosen persistent-runtime endpoint. Set `DIRECT_URL` to the approved staging database endpoint intended for Prisma CLI/migration operations; `prisma.config.ts` requires it and copies it into `DATABASE_URL` for CLI runs. Direct is preferable for migration tools when network access supports it; otherwise use the staging project's Session pooler URI. Do not configure Transaction mode for the persistent API/Worker.

Official references:

- [Supabase — Connect to your database](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Supabase — Prisma](https://supabase.com/docs/guides/database/prisma)

## Safe setup template and sequence

Do not place real credentials in this document, chat, source control, or `.env.example`. The URI shape below is illustrative only; copy the actual URI only from the **staging** project's Dashboard and store it directly in the approved staging secret manager:

```text
DATABASE_URL=<staging-project-generated-PostgreSQL-URI>
```

1. Owner creates or explicitly designates an isolated staging Supabase project. Record its non-secret project identity and verify that it is not the production project or the WordPress database.
2. In that staging project's Dashboard, open **Connect** and choose Direct or Supavisor Session mode according to the host's network support. Do not choose Transaction mode for the persistent API/Worker.
3. Store the staging runtime URI as `DATABASE_URL` and the approved CLI/migration URI as `DIRECT_URL` in the server-side secret manager. Both must identify the same isolated staging database. Configure API and Worker to use that staging target, with distinct `UVS_PROCESS_ROLE=api` and `UVS_PROCESS_ROLE=worker`. Do not put database credentials in any `VITE_` variable.
4. Ensure the `DIRECT_URL` chosen for CLI use also passes the repository's guarded admin-setup/recovery target validation where those flows are used.
5. Before any database write, have the owner approve the staging target, recovery plan, and migration execution. Verify the target identity through the authorized staging procedure, then rehearse recovery on a disposable target. Never migrate production as part of staging setup.
6. Only after separate approval, run the reviewed migration operation against the verified staging target. This preparation task did not run `prisma validate`, migration commands, SQL, or any database tests.

## Schema and migration consistency limits

Static inspection confirms the repository's datasource/provider and migration lock are PostgreSQL, but it does **not** prove that the local schema, full migration chain, or any deployed database are fully consistent.

The existing [`Prisma–Production consistency review`](./prisma-production-consistency-review.md) records unresolved historical StoreConfig migration checksum drift and other differences previously observed against Production: `PaymentStatus` enum order, an additional `WebhookEvent` index, and a `PaymentDataEnvironment.updatedAt` database default. Those observations are historical documentation, not freshly verified database facts. Do not edit the historical migration, infer the current production ledger, or use these differences to justify a production change.

The `20261110170200_payment_outbox_worker_leases` migration is present locally and its `lockToken` addition matches the nullable Prisma field by static comparison. Its deployment status is unknown. The empty MCP migration-list result cannot resolve that status or the Prisma checksum issue.

The 22 local migration directories, in Prisma timestamp order, are:

1. `20261006200000_init`
2. `20261006220000_payments_shipping`
3. `20261007110000_auth_sessions_password_resets`
4. `20261007120000_enable_auth_token_rls`
5. `20261007220000_add_admin_role`
6. `20261008100000_add_product_reviews`
7. `20261008160000_homepage_hero_slides`
8. `20261008180000_browser_notifications`
9. `20261008210000_add_gst_invoice_snapshots`
10. `20261009100000_product_badges_price_history`
11. `20261010100000_product_variations`
12. `20261010130000_product_wizard_foundation`
13. `20261010140000_hero_slide_video`
14. `20261010150000_store_config`
15. `20261010190000_woo_catalog_metadata`
16. `20261010193000_attribute_terms_and_taxonomy_description`
17. `20261010194500_catalog_thumbnail_fields`
18. `20261010200000_storefront_site_content`
19. `20261013170000_stock_movement_history`
20. `20261029170000_order_lifecycle_requests`
21. `20261101130000_payment_lifecycle_durability`
22. `20261110170200_payment_outbox_worker_leases`

This is repository order only, not a deployment instruction for any currently known database. Before staging deployment, resolve the historical checksum issue against the actual approved staging target and confirm its Prisma migration ledger. Once approved, `prisma migrate deploy` is the repository's deployment command; do not skip, reorder, edit, or manually replay migrations based on the empty MCP result.

## Readiness and owner prerequisites

**Ready locally:** the PostgreSQL datasource is defined; the local example remains non-production; the connection method for a persistent Node API/Worker is identified; the relevant source and migration metadata were inspected without a database connection.

**Not ready to connect or migrate:** the local `.env` exists but was not inspected; no distinct staging project or staging URI/credentials were available in the MCP project list; actual network compatibility of the future host is unknown; no recovery/restore rehearsal is established; target Prisma migration history and the historical checksum issue remain unverified.

Owner approval and external setup are required to create/select the isolated staging project, provide its runtime and CLI URIs only through the secure secret manager, confirm host IPv6/session-pooler compatibility, approve recovery and migration work, and verify migration state on the staging target. Production must remain untouched.

No `.env` file was read or modified. No database, SQL, migration, seed, backup, restore, API, Worker, or external database service was accessed or operated.
