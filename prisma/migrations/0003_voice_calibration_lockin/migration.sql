-- 0003_voice_calibration_lockin: Additive workspace-scoped adaptive voice calibration & lock-in columns.
-- Preserves 0002_phase1_brd_solo_loop schema, grants, and FORCE ROW LEVEL SECURITY policies intact.

ALTER TABLE public.voice_profiles
  ADD COLUMN IF NOT EXISTS "voice_profile_json" JSONB,
  ADD COLUMN IF NOT EXISTS "voice_locked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "voice_confidence" INTEGER NOT NULL DEFAULT 0;
