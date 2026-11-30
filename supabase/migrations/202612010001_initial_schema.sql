-- VendraLoop Initial Relational Schema (PostgreSQL / Supabase)
-- Single source of truth for all 10 core domain tables.
-- Currency fields use Malaysian Ringgit (RM) with explicit `_rm` suffixes.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper trigger function to maintain `updated_at` timestamps automatically.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. Machines
CREATE TABLE IF NOT EXISTS public.machines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_code TEXT NOT NULL,
  name TEXT NOT NULL,
  location_name TEXT NOT NULL,
  district TEXT NOT NULL DEFAULT 'Shah Alam',
  lat DOUBLE PRECISION CHECK (lat IS NULL OR (lat >= -90 AND lat <= 90)),
  lng DOUBLE PRECISION CHECK (lng IS NULL OR (lng >= -180 AND lng <= 180)),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'maintenance', 'offline', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, machine_code)
);

CREATE TRIGGER trg_machines_updated_at
  BEFORE UPDATE ON public.machines
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_machines_owner_id ON public.machines(owner_id);

-- 2. Slots
CREATE TABLE IF NOT EXISTS public.slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  selection_code TEXT NOT NULL,
  sku_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'chilled_beverage'
    CHECK (category IN ('chilled_beverage', 'coffee_tea', 'ambient_snack', 'fresh_chilled')),
  capacity INTEGER NOT NULL CHECK (capacity > 0 AND capacity <= 200),
  current_stock INTEGER NOT NULL CHECK (current_stock >= 0 AND current_stock <= capacity),
  wholesale_cost_rm NUMERIC(8, 2) NOT NULL CHECK (wholesale_cost_rm >= 0),
  retail_price_rm NUMERIC(8, 2) NOT NULL CHECK (retail_price_rm > 0),
  empty_earlier_flag BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (machine_id, selection_code)
);

CREATE TRIGGER trg_slots_updated_at
  BEFORE UPDATE ON public.slots
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_slots_machine_id ON public.slots(machine_id);
CREATE INDEX IF NOT EXISTS idx_slots_owner_id ON public.slots(owner_id);

-- 3. Sales Logs
CREATE TABLE IF NOT EXISTS public.sales_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  slot_id UUID REFERENCES public.slots(id) ON DELETE SET NULL,
  sku_code TEXT NOT NULL,
  units_sold INTEGER NOT NULL CHECK (units_sold >= 0),
  revenue_rm NUMERIC(10, 2) NOT NULL CHECK (revenue_rm >= 0),
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'dex_upload', 'csv_upload')),
  sold_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_logs_machine_date
  ON public.sales_logs(machine_id, sold_at DESC);

-- 4. Restock Logs
CREATE TABLE IF NOT EXISTS public.restock_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  slot_id UUID REFERENCES public.slots(id) ON DELETE SET NULL,
  sku_code TEXT NOT NULL,
  units_added INTEGER NOT NULL CHECK (units_added >= 0),
  stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
  stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
  restock_cost_rm NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (restock_cost_rm >= 0),
  notes TEXT,
  restocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_restock_logs_machine_date
  ON public.restock_logs(machine_id, restocked_at DESC);

-- 5. Health Issues
CREATE TABLE IF NOT EXISTS public.health_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  issue_type TEXT NOT NULL
    CHECK (issue_type IN ('cooling', 'coil_jam', 'payment', 'power', 'other')),
  severity TEXT NOT NULL DEFAULT 'moderate'
    CHECK (severity IN ('low', 'moderate', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'bundled_with_refill', 'resolved')),
  description TEXT NOT NULL,
  recommended_part_code TEXT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_health_issues_machine_status
  ON public.health_issues(machine_id, status);

-- 6. Dispatch Plans
CREATE TABLE IF NOT EXISTS public.dispatch_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('tier_1_auto', 'tier_2_owner_approval')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'completed', 'cancelled')),
  total_stops INTEGER NOT NULL DEFAULT 0 CHECK (total_stops >= 0),
  total_distance_km NUMERIC(8, 2) NOT NULL DEFAULT 0 CHECK (total_distance_km >= 0),
  estimated_cost_rm NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (estimated_cost_rm >= 0),
  plan_payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_dispatch_plans_updated_at
  BEFORE UPDATE ON public.dispatch_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_dispatch_plans_owner_date
  ON public.dispatch_plans(owner_id, plan_date DESC);

-- 7. Approvals
CREATE TABLE IF NOT EXISTS public.approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dispatch_plan_id UUID REFERENCES public.dispatch_plans(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL
    CHECK (action_type IN ('routine_restock', 'scarcity_po', 'maintenance_bundle')),
  estimated_cost_rm NUMERIC(10, 2) NOT NULL CHECK (estimated_cost_rm >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  matched_rules JSONB NOT NULL DEFAULT '[]'::JSONB,
  owner_summary_en TEXT NOT NULL,
  owner_summary_ms TEXT NOT NULL,
  operator_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approvals_owner_status
  ON public.approvals(owner_id, status);

-- 8. Audit Logs (append-only operational trail)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor TEXT NOT NULL CHECK (actor IN ('owner', 'system_auto', 'dex_ingest')),
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_owner_created
  ON public.audit_logs(owner_id, created_at DESC);

-- 9. DEX / CSV Uploads
CREATE TABLE IF NOT EXISTS public.dex_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID REFERENCES public.machines(id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  file_format TEXT NOT NULL CHECK (file_format IN ('dex', 'csv')),
  record_count INTEGER NOT NULL DEFAULT 0 CHECK (record_count >= 0),
  warning_count INTEGER NOT NULL DEFAULT 0 CHECK (warning_count >= 0),
  parsed_summary JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dex_uploads_owner_created
  ON public.dex_uploads(owner_id, created_at DESC);

-- 10. Prediction Logs (ML monitoring and actuals backfill)
CREATE TABLE IF NOT EXISTS public.prediction_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  sku_code TEXT NOT NULL,
  model_version TEXT NOT NULL,
  inference_mode TEXT NOT NULL
    CHECK (inference_mode IN ('cold_start_prior', 'calibrated_quantile_lgbm')),
  censoring_adjusted BOOLEAN NOT NULL DEFAULT FALSE,
  predicted_daily_p50 DOUBLE PRECISION NOT NULL CHECK (predicted_daily_p50 >= 0),
  predicted_daily_p80 DOUBLE PRECISION NOT NULL CHECK (predicted_daily_p80 >= 0),
  predicted_daily_p90 DOUBLE PRECISION NOT NULL CHECK (predicted_daily_p90 >= 0),
  predicted_days_left DOUBLE PRECISION NOT NULL CHECK (predicted_days_left >= 0),
  actual_observed_units DOUBLE PRECISION CHECK (actual_observed_units IS NULL OR actual_observed_units >= 0),
  inference_latency_ms DOUBLE PRECISION NOT NULL CHECK (inference_latency_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prediction_logs_machine_created
  ON public.prediction_logs(machine_id, created_at DESC);
