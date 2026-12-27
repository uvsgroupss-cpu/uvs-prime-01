# UVS Prime — Supabase CLI & Backup Tool Readiness

**Checked:** 2026-11-11 17:30 (+05:30)  
**Method:** Local executable resolution and version checks only. No credentials or environment variables were inspected.

## Minimum safe manual-backup tooling recommendation

**Rechecked:** 2026-11-11 17:40 (+05:30)

Read-only checks found no `psql`, `pg_dump`, `supabase`, or `supabase.exe` in PATH. Common local Supabase CLI candidate paths also did not exist. This only describes the checked commands and paths; it is not an exhaustive filesystem search.

**Corrected recommendation:** For a no-Docker manual logical backup, use PostgreSQL's `pg_dump` directly after the owner separately approves the target, authorized credential handling, and backup operation. `pg_dump` is not currently available in PATH, so it is a missing prerequisite and must not be installed or run without separate approval. Supabase's official CLI backup/restore walkthrough documents a workflow requiring Docker Desktop and PostgreSQL client tools; invoking the CLI through `npx` does not remove those workflow dependencies. The available Node.js/npx versions alone are not sufficient for that documented workflow.

Supabase documents `pg_dump` as an alternative logical-backup method. Review the current official instructions and options before any approved operation:

- [Supabase backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase CLI `db dump` reference](https://supabase.com/docs/reference/cli/supabase-db-dump)

This is a future recommendation only; this task did not run `npx`, install/fetch software, authenticate, connect, or create a backup.

Before any real backup, separately approve the production project identity, owner/operator, secure non-interactive credential handling, output destination and encryption, backup scope, integrity verification, and evidence retention. Do not pass credentials in command-line arguments or save them in shell history or the repository. Backup creation and restore rehearsal remain distinct approved operations.

## Docker Desktop and Node.js checks

**Checked:** 2026-11-11 17:34 (+05:30)  
**Method:** Read-only file existence checks, Windows uninstall registry lookup, and version commands.

| Check | Result |
|---|---|
| Docker Desktop installed | Not found by the checks performed. |
| Standard installation path | Not found: `C:\Program Files\Docker\Docker\Docker Desktop.exe` |
| User programs path | Not found: `C:\Users\Welcome\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe` |
| Windows uninstall registry | No Docker Desktop entry found in the checked HKLM 64-bit, HKLM 32-bit, and HKCU uninstall locations. |
| Node.js | Available; `node --version` returned `v24.21.0`. |
| npx | Available; `npx --version` returned `11.19.0`. |

These read-only checks did not find Docker Desktop in the specified locations or checked uninstall entries; they do not prove that no nonstandard or portable copy exists elsewhere.

### Can Supabase CLI run through npx?

Potentially, yes: Node.js and npx are available, so an approved Supabase CLI package may be invoked ephemerally through npx in a future task. This check did not run npx to fetch or execute a package and does not establish that the CLI is currently installed, that an ephemeral invocation is supported by the selected package/version, or that Docker is available. Verify the official package instructions and version after separate approval. No login, project linking, database connection, backup, or deployment is authorized by this report.

## Additional local tool checks

**Checked:** 2026-11-11 17:32 (+05:30)  
**Commands:** `docker --version`, `docker compose version`, `supabase --version`, and `Get-Command docker,supabase -ErrorAction SilentlyContinue`.

| Tool | Status | Exact version | Available in PATH | Result |
|---|---|---|---|---|
| Docker CLI (`docker`) | NOT INSTALLED / unavailable | Not available | No | `docker --version` reported that `docker` was not recognized. `Get-Command` returned no matching command. Docker Desktop application installation itself cannot be established from these requested CLI checks. |
| Docker Compose (`docker compose`) | NOT INSTALLED / unavailable | Not available | No | `docker compose version` reported that `docker` was not recognized; Compose version is unavailable. |
| Supabase CLI (`supabase`) | NOT INSTALLED / unavailable | Not available | No | `supabase --version` reported that `supabase` was not recognized. `Get-Command` returned no matching command. |

| Tool | Status | Version | Available in PATH | Sufficiency for future manual backup workflow |
|---|---|---|---|---|
| Supabase CLI (`supabase`) | NOT INSTALLED | Not available | No | Not sufficient for a CLI-based workflow. Install/approve the CLI only if the owner selects this workflow; then verify the approved version before use. |
| Supabase CLI (`supabase.exe`) | NOT INSTALLED | Not available | No | Windows executable alias was also not found. Same prerequisite as above. |
| PostgreSQL `pg_dump` | NOT INSTALLED | Not available | No | Required for a logical database dump workflow; PostgreSQL client utilities are not available in PATH. |
| PostgreSQL `pg_restore` | NOT INSTALLED | Not available | No | Required to inspect/restore a custom-format dump for the proposed rehearsal; not available in PATH. |
| PostgreSQL `psql` | NOT INSTALLED | Not available | No | Not required to create a custom-format dump by itself, but may be needed for approved identity/validation steps in the recovery runbook; not available in PATH. |

## Next prerequisites

1. Owner/recovery operator selects and approves the backup method and names the authorized operator. This check does not authorize production access or a backup operation.
2. If the selected workflow needs local utilities, obtain approval to install the appropriate Supabase CLI and PostgreSQL client tools from official sources, then verify their versions and PATH availability. No software was installed here.
3. Before any future production backup, separately approve the project/target, backup timing, secure credential handling, protected backup destination, integrity verification, and evidence retention. Do not put credentials in command history, reports, or repository files.
4. Separately approve a disposable restore target and restore rehearsal. Tool availability alone does not establish access, permission, backup existence, or recoverability.

No production backup has been created or claimed. No `supabase login`, `supabase link`, `supabase db dump`, `pg_dump`, `pg_restore`, or `psql` operation was run. Docker containers were not started.

## Safety boundary

No `.env` file, process environment values, saved credentials, database URLs, passwords, tokens, API keys, production data, or backup files were accessed. No Supabase or PostgreSQL service was contacted, and no API or Worker was started.
