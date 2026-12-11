-- ============================================================================
-- Supabase PostgreSQL Bootstrap Script (Schema + Dual-Role FORCE RLS)
-- Run once inside Supabase Dashboard -> SQL Editor -> New query -> Run.
-- After running this script, set a strong password for app_runtime:
--   ALTER ROLE app_runtime WITH PASSWORD 'YOUR_STRONG_PASSWORD_HERE';
-- ============================================================================

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "WorkspaceRole" AS ENUM ('ADMIN', 'CREATOR', 'REVIEWER');

-- CreateEnum
CREATE TYPE "SocialPlatform" AS ENUM ('X', 'THREADS', 'LINKEDIN');

-- CreateEnum
CREATE TYPE "DraftStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "PublishQueueStatus" AS ENUM ('PENDING', 'PROCESSING', 'DISPATCHED', 'FAILED', 'CANCELED');

-- CreateEnum
CREATE TYPE "WorkspaceMode" AS ENUM ('SOLO', 'AGENCY_CLIENT');

-- CreateEnum
CREATE TYPE "SoloSourceKind" AS ENUM ('FAVORITE_LINK', 'SUGGESTED_CARD', 'MANUAL_PASTE', 'MEDIA');

-- CreateEnum
CREATE TYPE "SourceExtractStatus" AS ENUM ('READY', 'BLOCKED_FALLBACK', 'NEEDS_PASTE');

-- CreateEnum
CREATE TYPE "VoiceSentiment" AS ENUM ('KEEP', 'AVOID', 'SAMPLE');

-- CreateEnum
CREATE TYPE "BriefStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateEnum
CREATE TYPE "SoloDraftStage" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "MediaType" AS ENUM ('IMAGE', 'AUDIO', 'VIDEO');

-- CreateEnum
CREATE TYPE "MediaVariantStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspaces" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "owner_user_id" TEXT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "workspace_mode" "WorkspaceMode" NOT NULL DEFAULT 'SOLO',
    "brand_voice" TEXT,
    "banned_terms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "display_name" TEXT,
    "password_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_users" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "WorkspaceRole" NOT NULL DEFAULT 'CREATOR',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_social_accounts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'buffer',
    "platform" "SocialPlatform" NOT NULL,
    "external_channel_id" TEXT NOT NULL,
    "display_handle" TEXT,
    "encrypted_access_token" TEXT NOT NULL,
    "encrypted_refresh_token" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_social_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "articles" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "source_hash" TEXT NOT NULL,
    "input_type" TEXT NOT NULL,
    "source_kind" TEXT NOT NULL,
    "canonical_url" TEXT NOT NULL DEFAULT '',
    "domain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "clean_markdown" TEXT NOT NULL,
    "raw_char_count" INTEGER NOT NULL,
    "clean_char_count" INTEGER NOT NULL,
    "urls_stripped_count" INTEGER NOT NULL DEFAULT 0,
    "extract_latency_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_drafts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "article_id" TEXT,
    "platform" "SocialPlatform" NOT NULL,
    "status" "DraftStatus" NOT NULL DEFAULT 'DRAFT',
    "post_body" TEXT NOT NULL,
    "reply_link" TEXT,
    "topic_tag" TEXT,
    "media_prompt" TEXT,
    "model_used" TEXT,
    "passed_quality_gate" BOOLEAN NOT NULL DEFAULT false,
    "repair_attempted" BOOLEAN NOT NULL DEFAULT false,
    "gate_violations_json" JSONB,
    "synthetic_media_disclosure" BOOLEAN NOT NULL DEFAULT false,
    "disclosure_label" TEXT,
    "scheduled_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carousels" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "document_title" TEXT NOT NULL,
    "aspect_ratio" TEXT NOT NULL DEFAULT '4:5 (1080x1350)',
    "theme_json" JSONB NOT NULL,
    "slides_json" JSONB NOT NULL,
    "slide_count" INTEGER NOT NULL DEFAULT 7,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "carousels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publish_queue" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "social_account_id" TEXT,
    "platform" "SocialPlatform" NOT NULL,
    "status" "PublishQueueStatus" NOT NULL DEFAULT 'PENDING',
    "idempotency_key" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3),
    "external_post_id" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "dispatched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "publish_queue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telemetry_logs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "platform" "SocialPlatform",
    "model" TEXT,
    "extract_latency_ms" INTEGER,
    "gen_latency_ms" INTEGER,
    "repair_attempted" BOOLEAN NOT NULL DEFAULT false,
    "degraded" BOOLEAN NOT NULL DEFAULT false,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telemetry_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "draft_comments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "author_id" TEXT,
    "author_role" "WorkspaceRole" NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "draft_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "actor_user_id" TEXT,
    "action" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "resource_id" TEXT,
    "metadata_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable (Phase 1 BRD Solo Loop & Cost Telemetry)
CREATE TABLE "sources" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "kind" "SoloSourceKind" NOT NULL,
    "url" TEXT,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "source_extracts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "status" "SourceExtractStatus" NOT NULL,
    "raw_text" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "source_extracts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "voice_profiles" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sliders_json" JSONB NOT NULL,
    "banned_terms_json" JSONB NOT NULL,
    "calibration_answers_json" JSONB,
    "voice_profile_json" JSONB,
    "voice_locked" BOOLEAN NOT NULL DEFAULT false,
    "voice_confidence" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "voice_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "voice_examples" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "voice_profile_id" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "sentiment" "VoiceSentiment" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voice_examples_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "briefs" (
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

CREATE TABLE "drafts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "brief_id" TEXT NOT NULL,
    "voice_profile_id" TEXT,
    "platform" TEXT NOT NULL DEFAULT 'linkedin',
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "stage" "SoloDraftStage" NOT NULL DEFAULT 'DRAFT',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drafts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "media_assets" (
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

CREATE TABLE "media_variants" (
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

CREATE TABLE "usage_logs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT,
    "action_type" TEXT NOT NULL,
    "model" TEXT,
    "tokens_in" INTEGER NOT NULL DEFAULT 0,
    "tokens_out" INTEGER NOT NULL DEFAULT 0,
    "thought_tokens" INTEGER NOT NULL DEFAULT 0,
    "grounding_queries" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chat_sessions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "voice_profile_id" TEXT,
    "title" TEXT NOT NULL,
    "rolling_summary" TEXT,
    "active_model" TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
    "active_thinking_level" TEXT NOT NULL DEFAULT 'LOW',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chat_messages" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "model" TEXT,
    "thinking_level" TEXT,
    "thought_steps_json" JSONB,
    "duration_ms" INTEGER,
    "tokens_in" INTEGER NOT NULL DEFAULT 0,
    "tokens_out" INTEGER NOT NULL DEFAULT 0,
    "thought_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stopped" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");
CREATE INDEX "workspaces_organization_id_idx" ON "workspaces"("organization_id");
CREATE INDEX "workspaces_owner_user_id_idx" ON "workspaces"("owner_user_id");
CREATE UNIQUE INDEX "workspaces_organization_id_slug_key" ON "workspaces"("organization_id", "slug");
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "workspace_users_user_id_idx" ON "workspace_users"("user_id");
CREATE INDEX "workspace_users_workspace_id_role_idx" ON "workspace_users"("workspace_id", "role");
CREATE UNIQUE INDEX "workspace_users_workspace_id_user_id_key" ON "workspace_users"("workspace_id", "user_id");
CREATE INDEX "tenant_social_accounts_workspace_id_platform_idx" ON "tenant_social_accounts"("workspace_id", "platform");
CREATE UNIQUE INDEX "tenant_social_accounts_workspace_id_provider_external_chann_key" ON "tenant_social_accounts"("workspace_id", "provider", "external_channel_id");
CREATE INDEX "articles_workspace_id_created_at_idx" ON "articles"("workspace_id", "created_at");
CREATE UNIQUE INDEX "articles_workspace_id_source_hash_key" ON "articles"("workspace_id", "source_hash");
CREATE INDEX "social_drafts_workspace_id_status_updated_at_idx" ON "social_drafts"("workspace_id", "status", "updated_at");
CREATE INDEX "social_drafts_workspace_id_platform_idx" ON "social_drafts"("workspace_id", "platform");
CREATE INDEX "social_drafts_workspace_id_article_id_idx" ON "social_drafts"("workspace_id", "article_id");
CREATE UNIQUE INDEX "carousels_draft_id_key" ON "carousels"("draft_id");
CREATE INDEX "carousels_workspace_id_draft_id_idx" ON "carousels"("workspace_id", "draft_id");
CREATE INDEX "carousels_workspace_id_updated_at_idx" ON "carousels"("workspace_id", "updated_at");
CREATE UNIQUE INDEX "publish_queue_idempotency_key_key" ON "publish_queue"("idempotency_key");
CREATE INDEX "publish_queue_workspace_id_status_scheduled_at_idx" ON "publish_queue"("workspace_id", "status", "scheduled_at");
CREATE INDEX "publish_queue_workspace_id_draft_id_idx" ON "publish_queue"("workspace_id", "draft_id");
CREATE INDEX "telemetry_logs_workspace_id_created_at_idx" ON "telemetry_logs"("workspace_id", "created_at");
CREATE INDEX "telemetry_logs_workspace_id_run_id_idx" ON "telemetry_logs"("workspace_id", "run_id");
CREATE INDEX "draft_comments_workspace_id_draft_id_created_at_idx" ON "draft_comments"("workspace_id", "draft_id", "created_at");
CREATE INDEX "audit_logs_workspace_id_created_at_idx" ON "audit_logs"("workspace_id", "created_at");
CREATE INDEX "audit_logs_workspace_id_resource_type_resource_id_idx" ON "audit_logs"("workspace_id", "resource_type", "resource_id");
CREATE INDEX "sources_workspace_id_created_at_idx" ON "sources"("workspace_id", "created_at");
CREATE INDEX "source_extracts_workspace_id_source_id_idx" ON "source_extracts"("workspace_id", "source_id");
CREATE INDEX "voice_profiles_workspace_id_updated_at_idx" ON "voice_profiles"("workspace_id", "updated_at");
CREATE INDEX "voice_examples_workspace_id_voice_profile_id_idx" ON "voice_examples"("workspace_id", "voice_profile_id");
CREATE INDEX "briefs_workspace_id_created_at_idx" ON "briefs"("workspace_id", "created_at");
CREATE INDEX "briefs_workspace_id_source_id_idx" ON "briefs"("workspace_id", "source_id");
CREATE INDEX "drafts_workspace_id_updated_at_idx" ON "drafts"("workspace_id", "updated_at");
CREATE INDEX "drafts_workspace_id_brief_id_idx" ON "drafts"("workspace_id", "brief_id");
CREATE INDEX "media_assets_workspace_id_created_at_idx" ON "media_assets"("workspace_id", "created_at");
CREATE INDEX "media_assets_workspace_id_draft_id_idx" ON "media_assets"("workspace_id", "draft_id");
CREATE INDEX "media_variants_workspace_id_media_asset_id_idx" ON "media_variants"("workspace_id", "media_asset_id");
CREATE INDEX "usage_logs_workspace_id_created_at_idx" ON "usage_logs"("workspace_id", "created_at");
CREATE INDEX "usage_logs_workspace_id_user_id_created_at_idx" ON "usage_logs"("workspace_id", "user_id", "created_at");
CREATE INDEX "chat_sessions_workspace_id_updated_at_idx" ON "chat_sessions"("workspace_id", "updated_at");
CREATE INDEX "chat_messages_workspace_id_session_id_created_at_idx" ON "chat_messages"("workspace_id", "session_id", "created_at");

-- AddForeignKey
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "workspace_users" ADD CONSTRAINT "workspace_users_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workspace_users" ADD CONSTRAINT "workspace_users_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tenant_social_accounts" ADD CONSTRAINT "tenant_social_accounts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "articles" ADD CONSTRAINT "articles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_drafts" ADD CONSTRAINT "social_drafts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_drafts" ADD CONSTRAINT "social_drafts_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "carousels" ADD CONSTRAINT "carousels_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "carousels" ADD CONSTRAINT "carousels_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "social_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "publish_queue" ADD CONSTRAINT "publish_queue_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "publish_queue" ADD CONSTRAINT "publish_queue_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "social_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "publish_queue" ADD CONSTRAINT "publish_queue_social_account_id_fkey" FOREIGN KEY ("social_account_id") REFERENCES "tenant_social_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "telemetry_logs" ADD CONSTRAINT "telemetry_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "draft_comments" ADD CONSTRAINT "draft_comments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "draft_comments" ADD CONSTRAINT "draft_comments_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "social_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "draft_comments" ADD CONSTRAINT "draft_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sources" ADD CONSTRAINT "sources_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "source_extracts" ADD CONSTRAINT "source_extracts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "source_extracts" ADD CONSTRAINT "source_extracts_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "voice_examples" ADD CONSTRAINT "voice_examples_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "voice_examples" ADD CONSTRAINT "voice_examples_voice_profile_id_fkey" FOREIGN KEY ("voice_profile_id") REFERENCES "voice_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "briefs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_voice_profile_id_fkey" FOREIGN KEY ("voice_profile_id") REFERENCES "voice_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "drafts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "media_variants" ADD CONSTRAINT "media_variants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "media_variants" ADD CONSTRAINT "media_variants_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "chat_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Dual-Role PostgreSQL RLS Enforcement
-- ============================================================================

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

GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_runtime;

ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_workspaces ON public.workspaces;
CREATE POLICY tenant_isolation_workspaces ON public.workspaces
  FOR ALL
  TO app_runtime
  USING (id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (id = NULLIF(current_setting('app.workspace_id', true), ''));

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

ALTER TABLE public.tenant_social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_social_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tenant_social_accounts ON public.tenant_social_accounts;
CREATE POLICY tenant_isolation_tenant_social_accounts ON public.tenant_social_accounts
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.articles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_articles ON public.articles;
CREATE POLICY tenant_isolation_articles ON public.articles
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.social_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_drafts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_social_drafts ON public.social_drafts;
CREATE POLICY tenant_isolation_social_drafts ON public.social_drafts
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.carousels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carousels FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_carousels ON public.carousels;
CREATE POLICY tenant_isolation_carousels ON public.carousels
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.publish_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publish_queue FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_publish_queue ON public.publish_queue;
CREATE POLICY tenant_isolation_publish_queue ON public.publish_queue
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_telemetry_logs ON public.telemetry_logs;
CREATE POLICY tenant_isolation_telemetry_logs ON public.telemetry_logs
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.draft_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.draft_comments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_draft_comments ON public.draft_comments;
CREATE POLICY tenant_isolation_draft_comments ON public.draft_comments
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_audit_logs ON public.audit_logs;
CREATE POLICY tenant_isolation_audit_logs ON public.audit_logs
  FOR ALL
  TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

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

ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_chat_sessions ON public.chat_sessions;
CREATE POLICY tenant_isolation_chat_sessions ON public.chat_sessions
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_chat_messages ON public.chat_messages;
CREATE POLICY tenant_isolation_chat_messages ON public.chat_messages
  FOR ALL TO app_runtime
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), ''));
