-- 0002_phase1_brd_solo_loop: Phase 1 Solo Loop & Platform Preview schema + FORCE RLS policies.
-- Run via DIRECT_URL after 0001_rls_security.

-- 1. CreateEnum idempotently
DO $$ BEGIN CREATE TYPE "WorkspaceMode" AS ENUM ('SOLO', 'AGENCY_CLIENT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SoloSourceKind" AS ENUM ('FAVORITE_LINK', 'SUGGESTED_CARD', 'MANUAL_PASTE', 'MEDIA'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SourceExtractStatus" AS ENUM ('READY', 'BLOCKED_FALLBACK', 'NEEDS_PASTE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "VoiceSentiment" AS ENUM ('KEEP', 'AVOID', 'SAMPLE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "BriefStatus" AS ENUM ('DRAFT', 'APPROVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SoloDraftStage" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "MediaType" AS ENUM ('IMAGE', 'AUDIO', 'VIDEO'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "MediaVariantStatus" AS ENUM ('PENDING', 'READY', 'FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend workspaces with owner_user_id and workspace_mode
ALTER TABLE "workspaces"
  ADD COLUMN IF NOT EXISTS "owner_user_id" TEXT,
  ADD COLUMN IF NOT EXISTS "workspace_mode" "WorkspaceMode" NOT NULL DEFAULT 'SOLO';

CREATE INDEX IF NOT EXISTS "workspaces_owner_user_id_idx" ON "workspaces"("owner_user_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'workspaces_owner_user_id_fkey'
  ) THEN
    ALTER TABLE "workspaces"
      ADD CONSTRAINT "workspaces_owner_user_id_fkey"
      FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Create Phase 1 BRD tables
CREATE TABLE IF NOT EXISTS "sources" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "kind" "SoloSourceKind" NOT NULL,
    "url" TEXT,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "source_extracts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "status" "SourceExtractStatus" NOT NULL,
    "raw_text" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "source_extracts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "voice_profiles" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sliders_json" JSONB NOT NULL,
    "banned_terms_json" JSONB NOT NULL,
    "calibration_answers_json" JSONB,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "voice_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "voice_examples" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "voice_profile_id" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "sentiment" "VoiceSentiment" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "voice_examples_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "briefs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "takeaway" TEXT NOT NULL,
    "angle" TEXT NOT NULL,
    "focus_note" TEXT,
    "status" "BriefStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "briefs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "drafts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "voice_profile_id" TEXT,
    "platform" TEXT NOT NULL DEFAULT 'linkedin',
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "stage" "SoloDraftStage" NOT NULL DEFAULT 'DRAFT',
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "drafts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "media_assets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "source_id" TEXT,
    "draft_id" TEXT,
    "media_type" "MediaType" NOT NULL,
    "storage_ref" TEXT NOT NULL,
    "context_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "media_variants" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "media_asset_id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "aspect_ratio" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "status" "MediaVariantStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "media_variants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "usage_logs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "action_type" TEXT NOT NULL,
    "model" TEXT,
    "tokens_in" INTEGER NOT NULL DEFAULT 0,
    "tokens_out" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "usage_logs_pkey" PRIMARY KEY ("id")
);

-- 4. Indexes
CREATE INDEX IF NOT EXISTS "sources_workspace_id_created_at_idx" ON "sources"("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "source_extracts_workspace_id_source_id_idx" ON "source_extracts"("workspace_id", "source_id");
CREATE INDEX IF NOT EXISTS "voice_profiles_workspace_id_updated_at_idx" ON "voice_profiles"("workspace_id", "updated_at");
CREATE INDEX IF NOT EXISTS "voice_examples_workspace_id_voice_profile_id_idx" ON "voice_examples"("workspace_id", "voice_profile_id");
CREATE INDEX IF NOT EXISTS "briefs_workspace_id_created_at_idx" ON "briefs"("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "briefs_workspace_id_source_id_idx" ON "briefs"("workspace_id", "source_id");
CREATE INDEX IF NOT EXISTS "drafts_workspace_id_updated_at_idx" ON "drafts"("workspace_id", "updated_at");
CREATE INDEX IF NOT EXISTS "drafts_workspace_id_brief_id_idx" ON "drafts"("workspace_id", "brief_id");
CREATE INDEX IF NOT EXISTS "media_assets_workspace_id_created_at_idx" ON "media_assets"("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "media_assets_workspace_id_draft_id_idx" ON "media_assets"("workspace_id", "draft_id");
CREATE INDEX IF NOT EXISTS "media_variants_workspace_id_media_asset_id_idx" ON "media_variants"("workspace_id", "media_asset_id");
CREATE INDEX IF NOT EXISTS "usage_logs_workspace_id_created_at_idx" ON "usage_logs"("workspace_id", "created_at");

-- 5. Foreign keys
DO $$ BEGIN ALTER TABLE "sources" ADD CONSTRAINT "sources_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "source_extracts" ADD CONSTRAINT "source_extracts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "source_extracts" ADD CONSTRAINT "source_extracts_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "voice_examples" ADD CONSTRAINT "voice_examples_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "voice_examples" ADD CONSTRAINT "voice_examples_voice_profile_id_fkey" FOREIGN KEY ("voice_profile_id") REFERENCES "voice_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "briefs" ADD CONSTRAINT "briefs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "briefs" ADD CONSTRAINT "briefs_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "drafts" ADD CONSTRAINT "drafts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "drafts" ADD CONSTRAINT "drafts_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "drafts" ADD CONSTRAINT "drafts_voice_profile_id_fkey" FOREIGN KEY ("voice_profile_id") REFERENCES "voice_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "drafts"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "media_variants" ADD CONSTRAINT "media_variants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "media_variants" ADD CONSTRAINT "media_variants_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 6. Ensure PostgREST roles remain locked out and app_runtime holds DML grants
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;

-- 7. Enable & FORCE Row-Level Security on all 9 Phase 1 tenant-scoped tables
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_sources ON public.sources;
CREATE POLICY tenant_isolation_sources ON public.sources
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.source_extracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_extracts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_source_extracts ON public.source_extracts;
CREATE POLICY tenant_isolation_source_extracts ON public.source_extracts
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.voice_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_voice_profiles ON public.voice_profiles;
CREATE POLICY tenant_isolation_voice_profiles ON public.voice_profiles
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.voice_examples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_examples FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_voice_examples ON public.voice_examples;
CREATE POLICY tenant_isolation_voice_examples ON public.voice_examples
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.briefs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_briefs ON public.briefs;
CREATE POLICY tenant_isolation_briefs ON public.briefs
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drafts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_drafts ON public.drafts;
CREATE POLICY tenant_isolation_drafts ON public.drafts
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_assets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_assets ON public.media_assets;
CREATE POLICY tenant_isolation_media_assets ON public.media_assets
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.media_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_variants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_media_variants ON public.media_variants;
CREATE POLICY tenant_isolation_media_variants ON public.media_variants
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_usage_logs ON public.usage_logs;
CREATE POLICY tenant_isolation_usage_logs ON public.usage_logs
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));
