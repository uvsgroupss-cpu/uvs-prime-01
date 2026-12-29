# UVS Prime Prisma–Production Consistency Review

## Scope and method

This report records findings from the completed read-only consistency review of the local Prisma schema and the UVS Prime Supabase Production database. It does not authorize or describe any schema or database changes. Future representation changes require separate review and explicit approval.

## Findings

### 1. StoreConfig migration checksum

- **Status:** **UNRESOLVED — HISTORICAL CHECKSUM DRIFT**
- The successful Production migration ledger checksum for `20261010150000_store_config` is `1df44cc2d3d8604030222a8d674e805a0700dbeafdd52dede487653b7791ebe7`.
- The current local [migration.sql](../prisma/migrations/20261010150000_store_config/migration.sql) SHA-256 is `a433a7526ed5ad9eba4b1c558c0ef2423ffaa4584e0a8d73658d66337e9553d1`.
- The original applied SQL could not be recovered from available local history, backups, archives, or Git.
- The exact SQL differences are therefore unknown; no speculation is made about what changed.
- **Risk:** Unknown until the original applied SQL is available for comparison.
- **Classification:** Unresolved historical checksum drift.
- **Recommendation:** Keep the mismatch unresolved until the applied SQL can be recovered and compared. Do not modify the migration file or Production migration ledger as part of this review.

### 2. `PaymentStatus` enum ordering

- Prisma declares the order `pending, processing, paid, failed, cancelled, refunded` in [schema.prisma](../prisma/schema.prisma).
- Production PostgreSQL orders the values as `pending, paid, failed, refunded, processing, cancelled`.
- Inspected application code uses equality checks and `IN` filters. No dependency on PostgreSQL enum ordering was found in the inspected application code.
- **Risk:** Low.
- **Classification:** Harmless drift for inspected application usage.
- **Recommendation:** Keep as-is.

### 3. `WebhookEvent` indexes

- Production has an additional nonunique B-tree index on `(provider, processedAt)`, created by [the payments/shipping migration](../prisma/migrations/20261006220000_payments_shipping/migration.sql). It supports an observed query pattern that filters by provider and orders by `processedAt`.
- The long composite processing index uses `(provider, providerEnvironment, processingStatus, receivedAt)`. Its columns and order match the Prisma declaration in [schema.prisma](../prisma/schema.prisma).
- PostgreSQL truncates the long composite index identifier to `WebhookEvent_provider_providerEnvironment_processingStatus_rece`.
- **Risk:** Low.
- **Classification:** The additional index needs a future decision about representing it in Prisma; the truncated identifier is harmless drift.
- **Recommendation:** Keep the existing indexes. Do not drop or recreate them. Consider representing the additional index in Prisma only through a separately reviewed and approved schema change.

### 4. `PaymentDataEnvironment.updatedAt`

- Prisma declares `updatedAt DateTime @updatedAt` without a database default in [schema.prisma](../prisma/schema.prisma).
- Production has `updatedAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`, as defined by [the payment lifecycle migration](../prisma/migrations/20261101130000_payment_lifecycle_durability/migration.sql).
- Inspected application code only reads this model.
- The database default provides fallback protection for inserts outside Prisma that omit `updatedAt`.
- **Risk:** Low.
- **Classification:** Likely intentional, with schema representation drift.
- **Recommendation:** Keep the database default. Consider representing it in Prisma during a separately approved future schema change.

## Overall assessment

- No immediate application or database correction was identified.
- No changes are currently necessary.
- The StoreConfig migration checksum mismatch remains unresolved.
- Future representation changes require separate review and explicit approval.
