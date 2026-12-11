-- 0004_chat_and_compliance: India IT Rules synthetic-media disclosure columns on social_drafts
-- plus workspace-isolated ChatSession & ChatMessage persistence with FORCE ROW LEVEL SECURITY.

ALTER TABLE public.social_drafts
  ADD COLUMN IF NOT EXISTS "synthetic_media_disclosure" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "disclosure_label" TEXT;

CREATE TABLE IF NOT EXISTS "chat_sessions" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "voice_profile_id" TEXT,
  "title" TEXT NOT NULL,
  "rolling_summary" TEXT,
  "active_model" TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  "active_thinking_level" TEXT NOT NULL DEFAULT 'LOW',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chat_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "chat_messages" (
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

CREATE INDEX IF NOT EXISTS "chat_sessions_workspace_id_updated_at_idx"
  ON "chat_sessions"("workspace_id", "updated_at");

CREATE INDEX IF NOT EXISTS "chat_messages_workspace_id_session_id_created_at_idx"
  ON "chat_messages"("workspace_id", "session_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'chat_sessions_workspace_id_fkey'
  ) THEN
    ALTER TABLE "chat_sessions"
      ADD CONSTRAINT "chat_sessions_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'chat_messages_session_id_fkey'
  ) THEN
    ALTER TABLE "chat_messages"
      ADD CONSTRAINT "chat_messages_session_id_fkey"
      FOREIGN KEY ("session_id") REFERENCES "chat_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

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
