-- GoTrip AI Feature 4: Planned vs Actual Trip Learning Migration
-- File: 005_trip_execution_feedback.sql

-- 1. Create public.trip_execution_feedback table
CREATE TABLE IF NOT EXISTS public.trip_execution_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL,
  activity_index INTEGER NOT NULL,
  activity_name TEXT NOT NULL,
  activity_category TEXT,
  
  -- Planned values (immutable reference to original plan)
  planned_time TEXT,
  planned_duration_minutes INTEGER,
  
  -- Actual recorded values
  actual_status TEXT NOT NULL CHECK (actual_status IN ('completed', 'skipped', 'started_late', 'finished_early', 'not_visited')),
  actual_start_time TEXT,
  actual_end_time TEXT,
  actual_duration_minutes INTEGER,
  
  -- Computed differences
  delay_minutes INTEGER,
  duration_difference_minutes INTEGER,
  
  -- Optional user feedback
  user_rating INTEGER CHECK (user_rating IS NULL OR (user_rating >= 1 AND user_rating <= 5)),
  user_note TEXT,
  
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  
  -- Prevent accidental duplicates: exactly one feedback record per activity per day per trip
  CONSTRAINT unique_trip_day_activity UNIQUE (trip_id, day_number, activity_index)
);

-- Index for fast user queries and isolation
CREATE INDEX IF NOT EXISTS idx_trip_execution_user_id ON public.trip_execution_feedback(user_id);
CREATE INDEX IF NOT EXISTS idx_trip_execution_trip_id ON public.trip_execution_feedback(trip_id);

-- Trigger for auto-updating updated_at
CREATE TRIGGER set_trip_execution_feedback_updated_at
  BEFORE UPDATE ON public.trip_execution_feedback
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- 2. Enable Row Level Security (RLS)
ALTER TABLE public.trip_execution_feedback ENABLE ROW LEVEL SECURITY;

-- 3. Strict RLS Policies tied to authenticated auth.uid()
CREATE POLICY "Users can view own trip execution feedback"
  ON public.trip_execution_feedback FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own trip execution feedback"
  ON public.trip_execution_feedback FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own trip execution feedback"
  ON public.trip_execution_feedback FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own trip execution feedback"
  ON public.trip_execution_feedback FOR DELETE
  USING (auth.uid() = user_id);

-- 4. Explicit Grants
GRANT ALL ON TABLE public.trip_execution_feedback TO postgres, authenticated, service_role;
GRANT SELECT ON TABLE public.trip_execution_feedback TO anon;
