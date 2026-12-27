-- Revoke all table privileges (including SELECT, INSERT, UPDATE, DELETE,
-- TRUNCATE, REFERENCES, TRIGGER, and MAINTAIN) from PostgREST Data API roles
-- and PUBLIC on all existing tables in schema public.
-- Backend Prisma connects directly as postgres (table owner, rolbypassrls) and
-- Storage uses service_role via the Storage HTTP API, so neither is affected.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA "public" FROM "anon", "authenticated", PUBLIC;

-- Ensure future tables created by postgres in schema public do not inherit
-- table privileges for anon, authenticated, or PUBLIC.
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public"
  REVOKE ALL PRIVILEGES ON TABLES FROM "anon", "authenticated", PUBLIC;
