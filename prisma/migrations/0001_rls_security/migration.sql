-- 0001_rls_security: Dual-role PostgreSQL RLS enforcement for multi-tenant isolation.
-- Run via DIRECT_URL (migration role / postgres) after initial table creation.
-- Runtime queries MUST connect as `app_runtime` (NOBYPASSRLS), NEVER as `postgres`.

-- 1. Create dedicated non-superuser, NOBYPASSRLS runtime role idempotently.
--    Note: Set the role password in Supabase SQL Editor via:
--    ALTER ROLE app_runtime WITH PASSWORD '<strong-secret>';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime
      LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  ELSE
    ALTER ROLE app_runtime
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOBYPASSRLS;
  END IF;
END
$$;

-- 2. Lock down Supabase PostgREST roles (anon, authenticated) from direct public schema access.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON SCHEMA public FROM anon;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;
  END IF;
END
$$;

-- 3. Grant least-privilege DML access to app_runtime on public schema tables & sequences.
GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_runtime;

-- 4. Enable & FORCE Row-Level Security on every tenant-scoped table.
--    Policies evaluate BOTH USING (reads/updates/deletes) and WITH CHECK (inserts/updates).
--    Using NULLIF(current_setting('app.workspace_id', true), '') ensures an unset or empty
--    setting evaluates to NULL, failing closed (zero rows returned, writes rejected).

-- workspaces (scoped by id)
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_workspaces ON public.workspaces;
CREATE POLICY tenant_isolation_workspaces ON public.workspaces
  FOR ALL
  TO app_runtime
  USING (id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (id = NULLIF(current_setting('app.workspace_id', true), ''));

-- workspace_users (scoped by workspace_id; also allows user lookup via app.user_id for session resolution)
ALTER TABLE public.workspace_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_workspace_users ON public.workspace_users;
CREATE POLICY tenant_isolation_workspace_users ON public.workspace_users
  FOR ALL
  TO app_runtime
  USING (
    workspace_id = NULLIF(current_setting('app.workspace_id', true), '')
    OR user_id = NULLIF(current_setting('app.user_id', true), '')
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('app.workspace_id', true), '')
  );

-- tenant_social_accounts
ALTER TABLE public.tenant_social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_social_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tenant_social_accounts ON public.tenant_social_accounts;
CREATE POLICY tenant_isolation_tenant_social_accounts ON public.tenant_social_accounts
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- articles
ALTER TABLE public.articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.articles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_articles ON public.articles;
CREATE POLICY tenant_isolation_articles ON public.articles
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- social_drafts
ALTER TABLE public.social_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_drafts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_social_drafts ON public.social_drafts;
CREATE POLICY tenant_isolation_social_drafts ON public.social_drafts
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- carousels (denormalized workspace_id)
ALTER TABLE public.carousels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carousels FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_carousels ON public.carousels;
CREATE POLICY tenant_isolation_carousels ON public.carousels
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- publish_queue (denormalized workspace_id)
ALTER TABLE public.publish_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publish_queue FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_publish_queue ON public.publish_queue;
CREATE POLICY tenant_isolation_publish_queue ON public.publish_queue
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- telemetry_logs
ALTER TABLE public.telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_telemetry_logs ON public.telemetry_logs;
CREATE POLICY tenant_isolation_telemetry_logs ON public.telemetry_logs
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- draft_comments (denormalized workspace_id)
ALTER TABLE public.draft_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.draft_comments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_draft_comments ON public.draft_comments;
CREATE POLICY tenant_isolation_draft_comments ON public.draft_comments
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- audit_logs
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_audit_logs ON public.audit_logs;
CREATE POLICY tenant_isolation_audit_logs ON public.audit_logs
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

-- users & organizations (backend app_runtime only; anon/authenticated remain revoked)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_runtime_users_access ON public.users;
CREATE POLICY app_runtime_users_access ON public.users
  FOR ALL
  TO app_runtime
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_runtime_organizations_access ON public.organizations;
CREATE POLICY app_runtime_organizations_access ON public.organizations
  FOR ALL
  TO app_runtime
  USING (true)
  WITH CHECK (true);
