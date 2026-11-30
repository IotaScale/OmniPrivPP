-- Close Supabase advisor findings `rls_disabled_in_public` and `sensitive_columns_exposed`.
--
-- The portal and the customer-support app reach PostgreSQL directly as `postgres`
-- (table owner, BYPASSRLS), never through the Supabase Data API. The Data API roles
-- `anon` / `authenticated` therefore need no access at all to the `public` schema.
--
-- 1. Row Level Security on every public table, with no policies: API roles see no rows.
--    `postgres` (owner, BYPASSRLS) and `service_role` (BYPASSRLS) are unaffected.
-- 2. Revoke the API roles' privileges on existing tables and sequences.
-- 3. Stop granting future tables / sequences created by `postgres` to the API roles,
--    so a later `prisma db push` or SQL script cannot re-expose data.
--
-- Idempotent: safe to re-run (re-run it after creating new tables to enable RLS on them).
-- Rollback: db-backups/pre-rls-2026-11-30/rollback-lock-down-public-api.sql

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
