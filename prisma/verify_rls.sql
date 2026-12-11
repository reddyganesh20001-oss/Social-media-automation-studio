-- verify_rls.sql
-- Run against DIRECT_URL after applying Prisma schema + 0001_rls_security/migration.sql.
-- Wrapped in BEGIN ... ROLLBACK so zero test records remain in your database.

BEGIN;

-- 1. Assert app_runtime exists with rolsuper = false AND rolbypassrls = false.
DO $$
DECLARE
  v_super boolean;
  v_bypass boolean;
BEGIN
  SELECT rolsuper, rolbypassrls
    INTO v_super, v_bypass
    FROM pg_roles
   WHERE rolname = 'app_runtime';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAIL: Role app_runtime does not exist.';
  END IF;

  IF v_super IS DISTINCT FROM false OR v_bypass IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FAIL: app_runtime must have rolsuper=false and rolbypassrls=false (got super=%, bypass=%).', v_super, v_bypass;
  END IF;
END
$$;

-- 2. Assert ENABLE + FORCE ROW LEVEL SECURITY on all tenant tables.
DO $$
DECLARE
  tbl text;
  v_enabled boolean;
  v_forced boolean;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'workspaces',
    'workspace_users',
    'tenant_social_accounts',
    'articles',
    'social_drafts',
    'carousels',
    'publish_queue',
    'telemetry_logs',
    'draft_comments',
    'audit_logs',
    'sources',
    'source_extracts',
    'voice_profiles',
    'voice_examples',
    'briefs',
    'drafts',
    'media_assets',
    'media_variants',
    'usage_logs',
    'chat_sessions',
    'chat_messages'
  ]
  LOOP
    SELECT c.relrowsecurity, c.relforcerowsecurity
      INTO v_enabled, v_forced
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = tbl;

    IF NOT FOUND OR v_enabled IS DISTINCT FROM true OR v_forced IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'FAIL: Table public.% missing ENABLE/FORCE RLS (enabled=%, forced=%).', tbl, v_enabled, v_forced;
    END IF;
  END LOOP;
END
$$;

-- 3. Seed two isolated test workspaces as migration owner before switching to app_runtime.
INSERT INTO public.organizations (id, name, slug, created_at, updated_at)
VALUES ('org_rls_test', 'RLS Test Org', 'rls-test-org', NOW(), NOW());

INSERT INTO public.workspaces (id, organization_id, name, slug, created_at, updated_at)
VALUES
  ('ws_rls_a', 'org_rls_test', 'Workspace A', 'ws-a', NOW(), NOW()),
  ('ws_rls_b', 'org_rls_test', 'Workspace B', 'ws-b', NOW(), NOW());

INSERT INTO public.articles (
  id, workspace_id, source_hash, input_type, source_kind, canonical_url, domain,
  title, clean_markdown, raw_char_count, clean_char_count, urls_stripped_count,
  extract_latency_ms, created_at, updated_at
)
VALUES
  ('art_a', 'ws_rls_a', 'hash_a', 'url', 'blog', 'https://a.example.com', 'a.example.com',
   'Tenant A Private Note', 'Secret architectural notes for tenant A only.', 50, 50, 0, 10, NOW(), NOW()),
  ('art_b', 'ws_rls_b', 'hash_b', 'url', 'blog', 'https://b.example.com', 'b.example.com',
   'Tenant B Private Note', 'Secret architectural notes for tenant B only.', 50, 50, 0, 10, NOW(), NOW());

-- 4. Switch to app_runtime and verify fail-closed + cross-tenant isolation.
--    On PostgreSQL 16+ (including Supabase), the `postgres` role does not automatically
--    receive SET ROLE permission on newly created roles; grant it temporarily inside this
--    rolled-back transaction if needed.
DO $$
BEGIN
  BEGIN
    SET LOCAL ROLE app_runtime;
  EXCEPTION WHEN insufficient_privilege THEN
    BEGIN
      EXECUTE format('GRANT app_runtime TO %I', current_user);
      SET LOCAL ROLE app_runtime;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE EXCEPTION 'Cannot SET ROLE app_runtime from % (missing SET/ADMIN privilege). Steps 1 & 2 already verified app_runtime + FORCE RLS on all tables; to test runtime isolation directly, run queries over your app_runtime DATABASE_URL.', current_user;
    END;
  END;
END
$$;

DO $$
DECLARE
  v_count int;
  v_blocked boolean := false;
BEGIN
  -- 4a. Unset app.workspace_id must return 0 rows (fail closed).
  PERFORM set_config('app.workspace_id', '', true);
  SELECT COUNT(*) INTO v_count FROM public.articles;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: Unset app.workspace_id leaked % rows from articles.', v_count;
  END IF;

  -- 4b. Workspace A context must see ONLY Workspace A rows.
  PERFORM set_config('app.workspace_id', 'ws_rls_a', true);
  SELECT COUNT(*) INTO v_count FROM public.articles;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Workspace A expected 1 article, saw %.', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.articles WHERE workspace_id = 'ws_rls_b';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: Workspace A read % rows belonging to Workspace B.', v_count;
  END IF;

  -- 4c. Workspace A context MUST be blocked by WITH CHECK from inserting into Workspace B.
  BEGIN
    INSERT INTO public.articles (
      id, workspace_id, source_hash, input_type, source_kind, canonical_url, domain,
      title, clean_markdown, raw_char_count, clean_char_count, urls_stripped_count,
      extract_latency_ms, created_at, updated_at
    )
    VALUES (
      'art_cross_tenant', 'ws_rls_b', 'hash_x', 'url', 'blog', 'https://x.example.com', 'x.example.com',
      'Cross-tenant injection attempt', 'Should be rejected by WITH CHECK.', 40, 40, 0, 5, NOW(), NOW()
    );
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL: Cross-tenant INSERT into Workspace B was NOT blocked by RLS WITH CHECK.';
  END IF;

  RAISE NOTICE 'PASS: app_runtime (rolsuper=false, rolbypassrls=false) enforced strict cross-tenant RLS isolation.';
END
$$;

ROLLBACK;
