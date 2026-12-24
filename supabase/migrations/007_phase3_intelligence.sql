-- GoTrip AI Phase 3 Stage 7: Safe Preference Signals Migration
-- Migration File: 007_phase3_intelligence.sql
-- DO NOT apply automatically. Run manually via Supabase SQL Editor or `npx supabase db push`.
--
-- Stores raw, user-isolated preference observation signals so isolated interactions
-- never prematurely overwrite explicit user preferences in public.user_preferences.

CREATE TABLE IF NOT EXISTS public.user_preference_signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  signal_type TEXT NOT NULL CHECK (
    signal_type IN (
      'like',
      'dislike',
      'save',
      'remove',
      'completed',
      'skipped',
      'started_late',
      'finished_early',
      'duration_longer',
      'duration_shorter',
      'style_selected',
      'replan_not_interested'
    )
  ),
  source TEXT NOT NULL CHECK (
    source IN ('explicit_ui', 'wishlist', 'execution_feedback', 'replan', 'planner')
  ),
  trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
  activity_name TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for fast per-user aggregation and recency weighting
CREATE INDEX IF NOT EXISTS idx_pref_signals_user_id
  ON public.user_preference_signals(user_id);

CREATE INDEX IF NOT EXISTS idx_pref_signals_user_category
  ON public.user_preference_signals(user_id, category);

CREATE INDEX IF NOT EXISTS idx_pref_signals_user_created_at
  ON public.user_preference_signals(user_id, created_at DESC);

-- Enable Row Level Security (RLS)
ALTER TABLE public.user_preference_signals ENABLE ROW LEVEL SECURITY;

-- Strict user-isolated RLS policies (no cross-user access)
CREATE POLICY "Users can view own preference signals"
  ON public.user_preference_signals FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own preference signals"
  ON public.user_preference_signals FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own preference signals"
  ON public.user_preference_signals FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Least-privilege grants
REVOKE ALL ON TABLE public.user_preference_signals FROM anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.user_preference_signals TO authenticated;
GRANT ALL ON TABLE public.user_preference_signals TO postgres, service_role;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
