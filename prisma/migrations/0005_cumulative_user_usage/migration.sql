-- 0005_cumulative_user_usage: Add per-user attribution and full telemetry counters to usage_logs.

ALTER TABLE public.usage_logs
  ADD COLUMN IF NOT EXISTS "user_id" TEXT,
  ADD COLUMN IF NOT EXISTS "thought_tokens" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "grounding_queries" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "duration_ms" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "usage_logs_workspace_id_user_id_created_at_idx"
  ON "usage_logs"("workspace_id", "user_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'usage_logs_user_id_fkey'
  ) THEN
    ALTER TABLE "usage_logs"
      ADD CONSTRAINT "usage_logs_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.usage_logs TO app_runtime;
