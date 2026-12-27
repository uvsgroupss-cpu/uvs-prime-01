# UVS Prime Production Database Backup & Restore Plan

**Status:** Planning only. This document does not verify the current Supabase database, authorize a backup/restore operation, or authorize any migration.

## 1. Scope and evidence boundaries

The local Prisma schema uses PostgreSQL and defines the application data model in `prisma/schema.prisma`. The repository contains an ordered migration history in `prisma/migrations/`, including:

- `20261101130000_payment_lifecycle_durability`
- `20261110170200_payment_outbox_worker_leases`

The previous local [Prisma production consistency review](./prisma-production-consistency-review.md) recorded that a production migration ledger entry for `20261010150000_store_config` had a checksum different from the current local SQL. It also reported that the originally applied SQL could not be recovered in that review. **This is historical evidence only.** No database was contacted for this plan, so the current target’s migration rows, schema, data, backup state, and checksum status are not verified. Do not infer the current state from old reports, README text, or repository migration files.

## 2. Data and artifacts to preserve

Treat all production database rows as valuable and preserve relationships, identifiers, ordering, and timestamps. In particular:

| Data group | Examples and preservation concerns |
|---|---|
| Identity and access | `User`, roles and reconciliation permissions, `AuthSession`, `PasswordResetToken`, addresses. Preserve account IDs and role/permission state; protect credentials and token hashes as sensitive data. |
| Catalog and inventory | Categories and hierarchy, products, variants, taxonomy/attributes, product price history, `StockMovement`. Preserve current stock and append-only stock ledger records; do not rebuild inventory from product counts alone. |
| Customer activity | Carts/items, wishlists, reviews and moderation states, browser notifications. Preserve customer ownership and product references. |
| Orders and fulfillment | `Order`, `OrderItem` snapshots, shipping details, tracking/shipment references, cancellation and return requests/items, refund reviews, lifecycle events. Preserve immutable purchase snapshots and state/history, not merely current catalog values. |
| Payments and webhooks | `PaymentAttempt`, `PaymentDataEnvironment`, `WebhookEvent` including digests, conflict evidence, environment/status and unmatched reason, `PaymentOutboxEvent` including status, attempt count, availability, lease timestamps and token. Preserve provider IDs, unresolved outcomes, deduplication evidence, and pending work. |
| Store operation | Coupons and usage counts, `ShippingConfig`, `StoreConfig`, homepage slides/content and other configuration rows. Preserve unique keys and customer-visible settings. |
| Database structure and migration history | PostgreSQL types, tables, columns, indexes, constraints, triggers/functions, extensions, and Prisma `_prisma_migrations` history. Never “repair” history by editing migration rows or historical files during a restore. |

Database backups do **not** necessarily include Supabase Storage objects, auth-provider configuration, secrets, DNS, or external provider state. Maintain a separate inventory and recovery method for media objects and provider configuration. Do not assume a PostgreSQL dump alone restores uploaded images/videos or provider-side payment/shipment state.

## 3. Recommended backup strategy and retention

Use two complementary recovery layers:

1. **Provider-managed backups and point-in-time recovery (PITR), if available for the project and plan.** Confirm the actual feature, retention window, recovery granularity, and restore procedure with the project owner before relying on it. Do not assume it is enabled or included.
2. **Independent encrypted logical backups** produced with a PostgreSQL client compatible with the database major version. Use a consistent PostgreSQL custom-format dump for the application database, stored outside the database provider’s account boundary where policy permits. Capture required schema/data and Prisma migration ledger. Review Supabase-specific role/ownership limitations; do not export or copy service credentials into backup files.

Suggested policy, subject to owner/legal requirements:

- Daily logical backup, retained at least 30 days.
- Weekly recovery points, retained at least 12 weeks.
- Monthly recovery points, retained at least 12 months where retention policy permits.
- If provider PITR is available, target an RPO of 15 minutes or better for operational incidents; verify entitlement and recovery window. If unavailable, formally accept and document the larger RPO represented by the logical backup schedule.
- Define an approved RTO before launch. Measure it by a full restore rehearsal rather than estimating from dump duration.

Encrypt backups in transit and at rest; restrict access to named operators; store encryption keys separately from the backup files; log backup creation, transfer, validation, access, and expiration. Retain a protected copy against accidental deletion/ransomware. Never place production dumps in the repository, developer workspace, or an unapproved test environment.

## 4. Backup integrity verification

For each backup:

1. Record a non-secret backup ID, capture time/time zone, database/project identity through an approved operator, PostgreSQL version, tool version, backup format, file size, and source snapshot or PITR point. Do not record a connection URL or password.
2. Generate and store a SHA-256 checksum in a separate protected manifest. Verify it after every copy/transfer. A matching checksum proves file integrity, **not** that the database can be restored.
3. Use the PostgreSQL restore-list/inspection tool to confirm the archive is readable and contains the expected schemas and object categories without dumping sensitive row values to terminal logs.
4. Perform a full restore rehearsal into a newly created, isolated disposable database. Do not treat archive listing or a successful backup job as proof of recoverability.
5. Compare source capture metadata or approved aggregate checks against the restored copy: table/object presence, row counts for critical entities, order/payment/stock ledger totals, migration history, constraints/indexes/triggers, and representative relationship checks. Avoid printing PII or secrets.
6. Record restore duration, validation results, errors, and cleanup confirmation. Repeat regularly and after material schema/provider changes.

## 5. Safe restore rehearsal in a separate disposable database

All steps below are future procedure only and require separate authorization. Never restore over production for a rehearsal.

1. Obtain approval for a dedicated local PostgreSQL instance or isolated non-production Supabase branch/project and a disposable database name. A production database, production branch, staging/customer-data database, Hostinger database, or any target of uncertain identity is prohibited.
2. Independently verify the destination before providing credentials to any tool. Confirm host is local or the approved non-production target, project/branch and database names are expected, and the target has no valuable data. Use a dedicated test-only role with minimum required privileges.
3. Create an empty, isolated destination. Do not reuse `DATABASE_URL` from an application environment. Keep the approved restore URL process-scoped and secret-managed; never echo it, place it in shell history, commit it, or save it in `.env`.
4. Verify the source archive checksum and inspect its contents. Restore only to that verified disposable target, using an explicit target connection and fail-fast behavior. Ownership/ACL handling must be decided for the destination; do not blindly import production roles or grants.
5. Verify the connected destination identity before and after restore using non-secret database/project identity checks. Abort if identity differs, if target isolation cannot be proven, or if any connection points outside the approved disposable environment.
6. Validate restored structure and data using the checks in Section 6. Keep application API/worker stopped; do not run customer-facing jobs or contact payment/shipping/email providers during the restore test.
7. If migration rehearsal is separately approved, rehearse only against a fresh copy or disposable clone. Keep the source backup immutable. Test each proposed migration separately, compare before/after schema and key data, and preserve logs that do not contain secrets or PII.
8. Retain only approved test artifacts. Drop/expire the disposable test database only after results are recorded and the correct disposable target is reverified.

For a real production recovery, use the provider-supported recovery mechanism into an explicitly approved recovery target first. Verify data and schema there. Any later cutover, DNS change, production restore, or write freeze requires its own authorization and recovery runbook; it is outside this document’s approval.

## 6. Restored data and schema verification

Run verification against the restored disposable target, not production, and avoid returning raw customer data:

- Confirm expected PostgreSQL database identity, version, schemas, extensions, table/view/materialized-object inventory, and migration ledger.
- Compare `User`, `Order`, `OrderItem`, `PaymentAttempt`, `WebhookEvent`, `PaymentOutboxEvent`, and `StockMovement` counts and approved date/status aggregates to the backup snapshot manifest.
- Check that every order’s item rows exist; payment attempts and outbox events reference valid orders/attempts; webhook unique keys and environment classifications are retained; stock-movement references and append-only protections are present.
- Check product/variant stock values against movement history where the application’s ledger rules allow, without automatically “correcting” values.
- Check key unique indexes, foreign keys, check constraints, enum types, indexes, triggers, and trigger functions. Confirm Prisma `_prisma_migrations` rows have not been omitted or edited.
- Compare the restored schema with the matching repository schema and migration state using a reviewed, read-only method. Investigate differences; do not use `db push`, migration resolution, or manual DDL to make the copy appear to match.
- Perform only safe, non-mutating application smoke checks against the restored target if separately approved. Keep payment/shipping/email modes mocked or disabled and ensure no scheduler can dispatch notifications or shipments.

## 7. Migration safety checks before future deployment

Before any production migration:

1. Obtain an authorized, current read-only snapshot of production schema and migration history. Historical status reports are not proof of present state.
2. Compare the exact deployed application version, Prisma schema, migration directories, database `_prisma_migrations` entries/checksums, and actual schema. Preserve the historical `20261010150000_store_config` checksum discrepancy until the originally applied SQL is recovered and compared. Do not alter the old migration, recompute its historical checksum, delete the migration row, or use `migrate resolve` as a shortcut.
3. Review every pending migration’s SQL, dependencies/order, locks/runtime implications, nullability/default/backfill behavior, uniqueness and FK preconditions, data transformation, rollback limits, and compatibility with old/new application processes.
4. Rehearse the exact migration chain or targeted approved migration on a fresh disposable copy of a verified backup. Compare critical data and schema before/after; test restore from the pre-migration backup.
5. Take and verify a fresh recoverable backup immediately before the approved production change. Confirm the restore point is available, checksum-valid where applicable, and has a successful restore rehearsal.
6. Write an execution plan with operator, exact target identity, change window, write/quiescence plan, expected duration/locks, monitoring, stop conditions, and recovery decision point. Do not allow application code to use a new field before the migration is applied.
7. Apply only after explicit migration authorization. Verify schema/history and critical workflows afterward. If any unexpected difference or data anomaly occurs, stop follow-on deployment and use the approved recovery decision process.

### Migration-specific notes from local SQL inspection

- The pending `20261110170200_payment_outbox_worker_leases` migration is a single additive `ALTER TABLE` adding nullable `"lockToken" TEXT` to `"PaymentOutboxEvent"`. It does not itself delete or rewrite existing rows; existing records can retain `NULL`. It is still unapplied/unverified with respect to the current database, and production execution remains separately blocked pending review and approval.
- `20261101130000_payment_lifecycle_durability` is not purely additive: it drops the old `WebhookEvent(provider,eventId)` uniqueness constraint/index, adds a replacement unique key including provider environment, and updates existing Shiprocket webhook rows to `providerEnvironment='not_applicable'`. It also changes payment attempt columns and adds payment environment/outbox structures. Rehearse against a disposable copy and verify duplicate-key/data assumptions before any execution.
- `20261013170000_stock_movement_history` backfills `Order.stockReservationId` and selected active `PaymentAttempt.stockReservationId` values and adds stock movement history/protection. Validate row eligibility and stock-ledger implications on a restored copy.
- `20261010100000_product_variations` backfills product type/variation data and drops an older cart-item unique index while introducing the revised variant-aware uniqueness structure. Validate cart/product behavior and uniqueness preconditions on a copy.
- Other migration SQL creates or alters domain tables, constraints, indexes, and enums. Review the complete ordered migration set against the actual target; do not assume that “mostly additive” means operationally risk-free.

## 8. Recovery and rollback checklist

### Before change

- [ ] Confirm authorization, environment, database/project/branch, application release, and operator roles.
- [ ] Capture current migration ledger and schema evidence without secrets or row-level PII.
- [ ] Quiesce writes/jobs only as approved; identify in-flight payments, webhooks, outbox leases, orders, stock reservations, and shipments.
- [ ] Produce a fresh backup and confirm checksum/archive readability and restore-point availability.
- [ ] Confirm a successful restore rehearsal and agreed RPO/RTO.
- [ ] Record explicit abort criteria and decision-maker.

### If migration or deployment fails

- [ ] Stop further migration/deployment steps; do not edit migration history or try unreviewed corrective SQL.
- [ ] Preserve logs, exact release/migration identifiers, timestamps, and non-secret error details.
- [ ] Determine whether the migration committed and whether any application process has written using the new schema.
- [ ] Do not assume down-migration is safe. For the nullable `lockToken` addition, an application rollback can generally leave the unused column in place; do not drop it merely to revert code.
- [ ] If data/schema integrity is uncertain, restore the pre-change backup into a separate recovery database and validate first.
- [ ] Any production replacement, point-in-time recovery, data replay, or cutover must be separately authorized with an explicit data-loss window and reconciliation plan. Never overwrite the original production database as an exploratory step.
- [ ] Reconcile orders, payments, provider webhooks, stock reservations/movements, coupons, and outbox work from the recovery point to the failure time before resuming business writes.
- [ ] Resume API/worker processes only after the target, schema, migration history, provider environment marker, and recovery decision are confirmed.
- [ ] Document outcome and schedule a new backup/restore rehearsal after recovery.

## 9. Remaining blockers

- Current production database identity, schema, rows, migration statuses, and checksum state have not been verified for this plan.
- Availability and retention of Supabase managed backups/PITR have not been confirmed.
- No current independent logical backup, checksum, archive validation, or successful restore rehearsal has been demonstrated here.
- Historical StoreConfig checksum drift remains unresolved pending recovery of the original applied SQL.
- The payment lifecycle migration status is not revalidated; its existing-row update and uniqueness replacement need exact-target review.
- The worker lease migration is pending and must be separately reviewed and approved before deployment; it has not been applied by this plan.
- Storage objects and external provider state require separate recovery plans.
- RPO/RTO, retention approval, recovery operator, and any production write-freeze/cutover procedure still need owner decisions.

No `.env` values were read. No database or external provider was contacted. No backup, restore, database change, migration, deployment, or application-code change was performed.
