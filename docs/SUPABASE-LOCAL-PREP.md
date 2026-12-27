# UVS Prime Supabase preparation

UVS Prime uses React with Vite, an Express API and Prisma with PostgreSQL.
The existing application already accesses its database through Prisma.
The Next.js examples supplied during setup do not apply to this project.

The requested Supabase project URL is
`https://ywjoqvafaexaxyxuerxy.supabase.co`.
The existing staging configuration identifies a different Supabase project.
The new project has not been connected or modified.

## Local preparation

Keep the current development database in use while reviewing the new target.
The project already contains Prisma migrations and a Supabase directory.
Use the existing Prisma schema as the application data model.
The supplied HTTPS URL identifies the Supabase API endpoint. Prisma needs a
PostgreSQL connection URL for database access.

The companion example lists the connection fields needed for a separate
environment. Keep it as a template until the destination is confirmed.
The server must receive DATABASE_URL and DIRECT_URL for the intended database.
Use the connection details shown in the new project's Connect dialog.

## Verification status

The new project has not been queried. Its tables, migration history and
storage contents remain unverified. No migrations or seed scripts have run
against it. Existing project checks refer to the earlier staging target and
need a separate review before the application can use the new project.

After the intended environment is confirmed, the next step is a read-only
connection and schema check. Plan any migration or data transfer separately
before applying changes to the hosted database.
