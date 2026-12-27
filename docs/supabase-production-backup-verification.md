# UVS Prime — Supabase Production Backup & PITR Verification

**Verification date/time:** 2026-11-11 17:22 (+05:30)  
**Method:** Official Supabase Dashboard in the available browser session, read-only.  
**Result:** Unable to verify project backup or PITR settings. The dashboard redirected to its sign-in page; no authenticated project view was available. No production project could be selected.

## Observed evidence

| Setting | Observed status | Visible value / evidence |
|---|---|---|
| Production project identity | Not visible / unable to verify | No project list or project details were accessible without signing in. |
| Automated backups | Not visible / unable to verify | No backup settings or status were displayed. This does not establish whether automated backups exist or are enabled. |
| Backup frequency | Not visible / unable to verify | No value displayed. |
| Backup retention | Not visible / unable to verify | No value displayed. |
| PITR availability under current plan | Not visible / unable to verify | Plan and project subscription details were inaccessible. Cannot classify PITR as included or not included. |
| PITR enabled/disabled | Not visible / unable to verify | No PITR setting was displayed. |
| Earliest/latest recoverable timestamps | Not visible / unable to verify | No recovery window was displayed. |
| Plan restrictions | Not visible / unable to verify | No plan information was accessible. |
| Existing backup artifact | Not verified | No backup listing was available. No backup was downloaded. |

No setting can be classified as **verified and enabled**, **available but disabled**, or **not included in the current plan** from this session. Dashboard access is required before any of those determinations can be made. Do not treat this report as evidence that a backup exists or PITR is available.

## Manual read-only dashboard verification

When an authorized owner has an authenticated Supabase Dashboard session:

1. Open `https://supabase.com/dashboard` and sign in through the approved account. Do not share credentials or session tokens.
2. Select the exact **production** organization and project; confirm its identity using the project name and non-secret project reference shown in the Dashboard. Do not open SQL Editor or database tables.
3. In the project navigation, open **Database → Backups**. Record only the displayed automated-backup status, frequency, retention, and any visible backup/recovery-point timestamps. Do not download or restore a backup.
4. On the same database backup/recovery page, open the **PITR / Point in Time Recovery** section or tab if present. Record whether PITR is enabled, its visible recovery window/granularity, and earliest/latest recoverable timestamps if shown. A plan offering a feature is not evidence that it is enabled.
5. To check plan eligibility only, inspect the project/organization billing or subscription details in the Dashboard. Record any visible restriction; do not change the plan, add an add-on, or purchase/enable anything.
6. If a setting or recovery timestamp is absent, record **Not visible / unable to verify** rather than inferring its state. If activation or an upgrade is required, stop and obtain owner approval.
7. Record the verification date/time and sanitized visible values in this document. Do not capture credentials, tokens, database connection details, customer data, or backup contents.

Dashboard navigation labels can change. If the **Database → Backups** or PITR section is not present, stop and ask the project owner to identify the current read-only Dashboard location; do not substitute CLI, API, SQL, or provider operations.

## Remaining owner actions

- An authorized project owner must provide access to the production project's Dashboard view or perform the read-only inspection and report sanitized settings.
- Confirm actual backup frequency, retention, and availability from visible project settings; separately determine PITR plan eligibility and its enabled state.
- If PITR is unavailable, disabled, or requires a plan change, obtain an explicit owner decision on the acceptable recovery point objective and any configuration/plan change. No setting or plan was changed here.
- Verify backup existence only from an explicit Dashboard listing/status; do not infer it from plan entitlement.
- The disposable restore rehearsal remains pending. It requires separate approval and is outside this verification.

## Safety and evidence boundary

No `.env` file, credential, token, connection string, customer record, database contents, or backup was accessed. No database connection, SQL, Supabase CLI/MCP data operation, backup operation, restore, setting change, plan purchase, API, Worker, WordPress, hosting, domain, DNS, or external provider operation was performed. The only external interaction was opening the official Supabase Dashboard in the browser; it showed the sign-in page and no project data.
