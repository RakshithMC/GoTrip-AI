-- GoTrip AI Hotelbeds Static Destination Cache Migration
-- Migration File: 006_hotelbeds_destinations.sql
-- Follows Hotelbeds Content API best practice: periodically sync static destinations
-- to local storage (Supabase) and serve autocomplete queries locally.
-- Note: Kept separate from public.cities (editorial GoTrip catalog with images/experiences).

-- 1. Official Hotelbeds destinations table (primary key on official code prevents duplicates)
CREATE TABLE IF NOT EXISTS public.hotelbeds_destinations (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country_code TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'ENG',
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hotelbeds_destinations_country_code
  ON public.hotelbeds_destinations(country_code);

CREATE INDEX IF NOT EXISTS idx_hotelbeds_destinations_name_lower
  ON public.hotelbeds_destinations(lower(name));

CREATE TRIGGER set_hotelbeds_destinations_updated_at
  BEFORE UPDATE ON public.hotelbeds_destinations
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- 2. Sync state tracking table (tracks last successful sync & supports incremental updates)
CREATE TABLE IF NOT EXISTS public.hotelbeds_sync_state (
  sync_key TEXT PRIMARY KEY,
  last_successful_sync_at TIMESTAMPTZ,
  last_update_date TEXT,
  records_synced INTEGER NOT NULL DEFAULT 0,
  total_reported INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'running', 'succeeded', 'failed')),
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER set_hotelbeds_sync_state_updated_at
  BEFORE UPDATE ON public.hotelbeds_sync_state
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.hotelbeds_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotelbeds_sync_state ENABLE ROW LEVEL SECURITY;

-- 4. RLS Policies: Authenticated read-only access; writes strictly restricted to service_role
CREATE POLICY "Authenticated users can view hotelbeds destinations"
  ON public.hotelbeds_destinations FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can view hotelbeds sync state"
  ON public.hotelbeds_sync_state FOR SELECT
  TO authenticated
  USING (true);

-- 5. Least-privilege Grants
REVOKE ALL ON TABLE public.hotelbeds_destinations FROM anon;
REVOKE ALL ON TABLE public.hotelbeds_sync_state FROM anon;
GRANT SELECT ON TABLE public.hotelbeds_destinations TO authenticated;
GRANT SELECT ON TABLE public.hotelbeds_sync_state TO authenticated;
GRANT ALL ON TABLE public.hotelbeds_destinations TO postgres, service_role;
GRANT ALL ON TABLE public.hotelbeds_sync_state TO postgres, service_role;

-- 6. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
