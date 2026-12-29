# UVS Prime Database Backup & Recovery — Final Safety Review

**Review date:** 2026-11-11  
**Status:** Repository review only. No backup, restore, provider setting, database, or migration state was verified operationally. This review does not certify staging or production recoverability.

## 1. Verified repository facts

- [`prisma/schema.prisma`](../prisma/schema.prisma) defines PostgreSQL and models customer identity, catalog/inventory, orders, payment attempts, environment markers, webhook evidence, outbox work, and operational configuration. A database recovery must preserve relations and state/history, not merely current order or stock values.
- [`prisma/migrations/`](../prisma/migrations/) contains ordered SQL migration files and a PostgreSQL `migration_lock.toml`. The repository includes, among others, `20261010150000_store_config`, `20261101130000_payment_lifecycle_durability`, and `20261110170200_payment_outbox_worker_leases`. Local files do not establish which migrations have run against a particular target.
- The backup plan is explicitly **planning only**. It records no demonstrated current backup, checksum, archive inspection, or successful restore rehearsal.
- [`prisma-production-consistency-review.md`](./prisma-production-consistency-review.md) records historical evidence of a Production ledger checksum for `20261010150000_store_config` that differed from the current local migration file, and that the original applied SQL was not recovered in that review. The current Production ledger and checksum have not been reverified for this review. Do not edit the historical migration or ledger to make them match.
- Repository documents describe `20261110170200_payment_outbox_worker_leases` as pending/unapplied and the payment lifecycle migration as not revalidated. The current deployed schema, migration ledger, and state of either migration remain unknown. The local schema includes `PaymentOutboxEvent.lockToken`, which that lease migration adds.
- The latest backup plan recommends two recovery layers: provider-managed backups/PITR if actually included and enabled, plus independent encrypted logical backups. It suggests daily/weekly/monthly retention targets and discusses PITR/RPO, but these are recommendations, not configured service settings.
- The plan explicitly separates PostgreSQL data from Supabase Storage objects, provider-side payment/shipping state, secrets, and hosting configuration. A database dump alone is not a complete service recovery.

## 2. Responsibilities and evidence still required

| Party | Responsibility to establish | Not verified here |
|---|---|---|
| Supabase/provider | What managed backup and PITR features the selected project/tier provides; actual enablement, recovery granularity, retention window, regional/account scope, and supported restore target/procedure. | Entitlement, settings, recoverable points, and provider restore behavior. |
| Application hosting operator | Preserve and recover application build/release artifacts, process configuration references, and deployment settings; coordinate a compatible release with the recovered database. Keep credentials in the approved secret store and never in backup manifests. | Hosting backup policy, artifact retention, configuration recovery, and deployment rollback capability. |
| Project owner/data owner | Approve backup policy, independent encrypted backup ownership/storage/access, retention and deletion rules, RPO/RTO, restore operator, privacy controls for copied customer data, and recovery/cutover decisions. Ensure media and external state have separate recovery plans. | All ownership, approvals, schedules, and evidence. |
| Database/recovery operator | Produce or request an authorized backup, validate its integrity, restore only into a verified disposable target, compare schema/data/migration history, record results, and protect/expire artifacts per policy. | Named operator, tools/version compatibility, backup artifact, and rehearsal. |

Hosting should not be assumed to back up the Supabase database; Supabase should not be assumed to preserve application-host artifacts or media-object state. Confirm each boundary with the responsible account owner.

## 3. Frequency, retention, RPO, and RTO

No effective schedule, retention setting, RPO, or RTO is demonstrated by repository evidence.

The existing plan proposes the following **policy candidates requiring owner approval**:

- Daily independent logical backups retained at least 30 days.
- Weekly recovery points retained at least 12 weeks.
- Monthly recovery points retained at least 12 months, where legal and operational policy permits.
- If provider PITR is available, consider an RPO of 15 minutes or better, but only after confirming the entitlement, retention window, recovery granularity, and restore procedure. This is not a current guarantee.
- If recovery relies only on a successful daily logical-backup schedule, the nominal recovery-point gap can approach 24 hours; a missed/failed backup can make it longer. The owner must explicitly accept or improve that exposure.
- RTO is **undecided**. Set it before staging and measure it with a full restore rehearsal, including validation and service cutover planning; dump duration alone is not an RTO.

Approve retention with privacy, regulatory, cost, and deletion requirements in mind. Encrypt transfers and stored backups, restrict access to named operators, separate encryption-key custody from backup storage, and protect at least one approved copy from accidental deletion or ransomware. Do not store production dumps in the repository or developer workspace.

## 4. Risks and blockers

### Migration history

1. **Historical checksum drift:** the prior consistency report recorded a mismatch for `20261010150000_store_config`; original applied SQL was unavailable then. The exact deployed migration and its effects cannot be inferred from the current local SQL. Current status remains unknown.
2. **Unverified migration application state:** repository documents record the payment lifecycle migration as not revalidated and the worker lease migration as pending. Do not infer either state from the presence of files or an old report. The lease migration is necessary for application code that reads/writes `lockToken`; deploying incompatible code before verifying/applying the authorized migration risks runtime failure.
3. **Data-transforming migrations:** the payment lifecycle migration changes webhook uniqueness/environment classification and payment structures; stock history and product variation migrations include backfills. These require target-specific precondition review and rehearsal, not a blanket assumption that migrations are additive or reversible.
4. **No history repair shortcut:** never edit historical SQL, rewrite `_prisma_migrations`, or use migration resolution to silence drift. Recover the originally applied SQL from an authorized archive/source, compare it, and obtain a separately approved resolution.

### Recovery evidence

- Supabase managed backup/PITR availability and retention are unconfirmed.
- No independent logical backup, protected checksum manifest, readable archive, or successful full restore is evidenced here.
- No restore rehearsal, measured RTO, recovery operator, or approved RPO/retention policy is evidenced.
- A PostgreSQL restore does not restore Supabase Storage objects, provider-side payment/shipment state, secrets, hosting configuration, DNS, or external provider records. Reconciliation and separate recovery procedures are required.
- A rehearsal using real customer data creates a sensitive copy. Require explicit data-owner/privacy approval, isolation, least privilege, access logging, and a defined cleanup/retention period. Prefer synthetic or appropriately minimized data where it can validate the intended recovery properties.

## 5. Separate disposable-database restore procedure

The procedure below is a recommendation only; each backup access, database connection, restore, migration rehearsal, and cleanup requires separate approval.

1. Approve a named operator, a source backup and its permitted data scope, and a dedicated local PostgreSQL instance or isolated non-production branch/project with a disposable empty database. Never rehearse by restoring over Production or a valuable staging/customer-data target.
2. Verify destination identity independently before credentials are supplied to restore tooling. Confirm host/project/branch/database, isolation, and that the destination contains no valuable data. Use a least-privilege test role. Abort if identity or isolation is uncertain.
3. Obtain the backup through the approved protected channel. Verify a separately stored SHA-256 checksum and inspect archive readability/object inventory without printing PII, secrets, or connection strings. A checksum or archive listing is not proof of restorability.
4. Restore with a PostgreSQL client compatible with the source major version, using an explicit disposable-destination connection kept in an approved secret mechanism. Decide ownership/ACL handling in advance; do not blindly import production roles or grants.
5. Verify the destination identity again after restore. Check expected schema, extensions, constraints, indexes, triggers, and migration history. Compare approved aggregate counts and relationship/invariant checks for orders, payments, webhook/outbox work, and inventory without emitting row-level customer data.
6. Compare the restored schema and ledger to the exact intended repository release. Investigate checksum drift and migration differences without modifying historical files or ledger entries.
7. Record backup ID, capture metadata, tool versions, checksum result, restore duration, validation findings, and cleanup confirmation in a protected non-secret record. Keep the source backup immutable.
8. If an approved migration rehearsal is needed, use a fresh disposable copy, review each migration and its data/locking implications first, and test recovery from the pre-migration copy. Do not run API/Worker jobs or contact providers during the rehearsal unless separately authorized.
9. Reverify the disposable target before any cleanup. Retain/delete only according to the approved data-handling policy.

### Can this be rehearsed without Production access?

Yes, in principle: an already available, authorized backup can be restored into a separate disposable local PostgreSQL instance or isolated non-production project without connecting to Production. However, the repository does not evidence that such a backup exists or is readable. If one is not available, obtaining a fresh source backup may require separately approved provider/database access; do not imply that the rehearsal has occurred or use a live Production connection under this review.

## 6. Prioritized pre-staging tasks

1. **Owner decisions:** name the recovery owner/operator; approve independent backup location, encryption/access model, retention, data-copy policy, RPO, RTO, and escalation/cutover authority.
2. **Provider/hosting evidence:** through authorized account owners, verify actual Supabase backup/PITR entitlement/settings and retention, plus separate application-host artifact/configuration recovery. Record evidence without secrets.
3. **First recoverable backup:** produce or obtain an approved encrypted backup, create a protected checksum/metadata manifest, inspect archive readability, and confirm the recovery point is available. Do not mark the task done on job success alone.
4. **Disposable restore rehearsal:** restore to a verified empty isolated target; validate structure, critical relationships, aggregates, and migration history; record measured recovery duration and result.
5. **Migration reconciliation:** obtain separately authorized, current read-only evidence for the target schema and migration ledger. Resolve the historical StoreConfig checksum drift only after original applied SQL is recovered. Verify payment lifecycle and worker lease migration status and review/rehearse all pending changes before any approved deployment.
6. **Recovery runbook:** document stop/abort conditions, write/job quiescence approval, backup freshness, restore decision-maker, data-loss window, provider-state reconciliation, and post-recovery validation. Keep Production replacement, PITR, cutover, and migration execution as separately authorized operations.
7. **Staging gate:** before staging database writes or application release, confirm the isolated database identity and migration state, applicable restore evidence, payment environment marker, and current recovery owner/contacts. Do not infer these from this repository review.

## 7. Actions requiring separate approval

- Accessing Supabase or hosting control panels to verify backup settings or trigger/export a backup.
- Connecting to any database, including staging or a disposable target; any SQL, schema/migration inspection against a target, or database identity query.
- Creating, using, retaining, or deleting a customer-data copy; creating or destroying a disposable database.
- Running restore tools, PITR, migration rehearsal, migrations, data repair, ledger resolution, production restore, write freeze, or cutover.
- Changing backup/PITR configuration, retention, hosting configuration, or production/staging settings.
- Resolving the StoreConfig checksum discrepancy after its source SQL and actual target history are available.

## 8. Review conclusion

The repository contains a thoughtful recovery plan, but no repository fact proves that a backup exists or that the system can be restored. F13 remains an externally dependent pre-staging safety blocker until owner-approved backup policy, provider/hosting responsibilities, a protected recoverable backup, and a successful isolated restore rehearsal are evidenced. Migration checksum and application-state questions remain separate required controls; this document does not authorize or resolve them.

No `.env` values or credentials were read. No database, production service, API, Worker, Supabase project, hosting control panel, or external provider was accessed. No SQL, Prisma migration, backup, or restore operation was performed.
