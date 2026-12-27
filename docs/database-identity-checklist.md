# Database Identity & Supabase Project Reference Audit

**Status:** Read-only audit complete. **Neither project was selected automatically, no database connection was opened, and no migrations or writes were executed.**

## 1. Project References Found in Repository

### A. `oyxcobiuevowdxjlqjsn` (Currently Pinned as Staging)

Used in runtime guard code, tests, and staging docs:

| File | Line(s) | Usage |
|---|---|---|
| `server/database-target.js` | 8 | `export const STAGING_PROJECT_REFERENCE = 'oyxcobiuevowdxjlqjsn'` |
| `docs/staging-preview.example` | 8, 20 | Synthetic Preview fixture (`DATABASE_URL`, `SUPABASE_URL`) |
| `docs/supabase-staging-database-integration.md` | 7, 34, 57, 111 | Staging database integration documentation |
| `docs/final-pre-staging-consolidated-status.md` | 38, 48 | Pre-staging status summary |
| `server/admin-payment-reconciliation.test.js` | 25, 26, 400 | Test fixture |
| `server/admin-provisioning-target.test.js` | 7, 8 | Test fixture |
| `server/admin-provisioning.test.js` | 13, 14 | Test fixture |
| `server/admin-recovery.test.js` | 12, 13 | Test fixture |
| `server/auth.test.js` | 10 | Test fixture |
| `server/database-target.test.js` | 14 | Test fixture |
| `server/database-url.test.js` | 5, 6 | Test fixture |
| `scripts/database-script-safety.test.js` | 7 | Test fixture |
| `scripts/initialize-staging-payment-environment.test.js` | 9 | Test fixture |
| `scripts/staging-migration-workflow.test.js` | 67, 71 | Test fixture |
| `scripts/verify-staging-db-connection.test.js` | 6 | Test fixture |

### B. `ywjoqvafaexaxyxuerxy` (Unverified Candidate Mentioned in Prep Notes)

Appears **only** in documentation/example files — not wired into any code, guard, or test:

| File | Line(s) | Usage |
|---|---|---|
| `docs/SUPABASE-LOCAL-PREP.md` | 8 | Notes this URL was supplied during setup and differs from the pinned staging ref; not connected or queried |
| `docs/supabase-project.example` | 3 | Documentation template `SUPABASE_URL=https://ywjoqvafaexaxyxuerxy.supabase.co` |

### C. `awsmydslvxuujzetlptc` (Test Fixture Only)

| File | Line(s) | Usage |
|---|---|---|
| `server/auth.test.js` | 346 | Rejected-target regression test fixture (`Development Admin setup rejects Production and Staging Supabase targets`) |

## 2. Read-Only Owner Verification Checklist

Before approving any remote connection, variable change, or migration:

1. **Dashboard ownership check (Supabase):**
   - Sign in to the Supabase Dashboard and record the exact **Organization**, **Project Name**, **Project Reference**, **Region**, and **Plan** for:
     - `oyxcobiuevowdxjlqjsn`
     - `ywjoqvafaexaxyxuerxy`
   - Explicitly designate **one** project for Staging and a **different** project for Production (never share a project between Preview/Staging and Production).
2. **Vercel environment inspection (metadata only — never print secrets):**
   - In `uvs-frontend-preview` (Preview), confirm `SUPABASE_URL` matches the approved Staging ref and verify via approved secure method that the secret `DATABASE_URL` and `DIRECT_URL` point to that **exact same** project ref.
   - Confirm `UVS_PRODUCTION_SUPABASE_PROJECT_REF` is **absent** from Preview.
   - In Production, configure `UVS_PRODUCTION_SUPABASE_PROJECT_REF` to the exact 20-char lowercase Production ref (must differ from `STAGING_PROJECT_REFERENCE`).
3. **Read-only database queries (run only after owner confirms target):**
   ```sql
   -- 1. Confirm connected database name & server identity (read-only)
   SELECT current_database(), current_user, inet_server_addr(), version();

   -- 2. Confirm applied Prisma migrations (expect 42 once fully migrated; read-only)
   SELECT migration_name, finished_at, rolled_back_at, checksum
   FROM "_prisma_migrations"
   ORDER BY finished_at NULLS LAST, migration_name;

   -- 3. Confirm payment environment marker (read-only; NEVER run upsert scripts during audit)
   SELECT id, environment, "updatedAt"
   FROM "PaymentDataEnvironment"
   WHERE id = 'primary';
   ```
4. **Stop conditions:**
   - Stop immediately if `DATABASE_URL` and `SUPABASE_URL` reference different projects.
   - Stop if `PaymentDataEnvironment` is missing, `live` on Staging, `test` on Production, or has conflicting rows.
   - Stop if `_prisma_migrations` has failed/rolled-back entries or unexpected checksums (especially `StoreConfig`).
   - Do **not** run `payments:verify-test-db` for read-only audits because it can write the marker row when missing.
   - Do **not** update `STAGING_PROJECT_REFERENCE` in `server/database-target.js` until the owner explicitly confirms which project replaces or remains Staging.
