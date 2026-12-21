-- Contract BOQ (Sözleşme Keşif Kalemleri) & Progress Payments (Hakediş)

CREATE OR REPLACE FUNCTION public.is_hakedis_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role::text IN (
        'admin',
        'manager',
        'purchasing_officer',
        'site_manager',
        'santiye_depo_yonetici'
      )
  );
$$;

-- 1. Contract BOQ Items (Sözleşme Keşfi)
CREATE TABLE IF NOT EXISTS public.contract_boq_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.supplier_contracts(id) ON DELETE CASCADE,
  row_index integer NOT NULL,
  item_no text,
  section_name text,
  subsection_name text,
  group_name text,
  description text NOT NULL,
  unit text NOT NULL DEFAULT 'ad',
  block_quantities jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_quantity numeric(18, 4) NOT NULL DEFAULT 0,
  labor_man_hours numeric(18, 4),
  labor_unit_price numeric(18, 4),
  material_unit_price numeric(18, 4),
  overhead_unit_price numeric(18, 4),
  profit_unit_price numeric(18, 4),
  unit_price numeric(18, 4) NOT NULL DEFAULT 0,
  total_price numeric(18, 2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'GBP',
  brand text,
  model text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, row_index)
);

CREATE INDEX IF NOT EXISTS idx_contract_boq_items_contract_row
  ON public.contract_boq_items (contract_id, row_index);

CREATE INDEX IF NOT EXISTS idx_contract_boq_items_contract_group
  ON public.contract_boq_items (contract_id, group_name);

CREATE INDEX IF NOT EXISTS idx_contract_boq_items_contract_section
  ON public.contract_boq_items (contract_id, section_name);

-- 2. Progress Payments (Hakediş Kayıtları)
CREATE TABLE IF NOT EXISTS public.progress_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.supplier_contracts(id) ON DELETE CASCADE,
  site_id uuid REFERENCES public.sites(id) ON DELETE SET NULL,
  hakedis_no integer NOT NULL,
  hakedis_code text NOT NULL,
  title text,
  period_start date,
  period_end date,
  payment_date date NOT NULL DEFAULT current_date,
  block_scope text NOT NULL DEFAULT 'Tümü',
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('draft', 'submitted', 'approved', 'paid', 'cancelled')),
  currency text NOT NULL DEFAULT 'GBP',
  previous_cumulative_amount numeric(18, 2) NOT NULL DEFAULT 0,
  period_amount numeric(18, 2) NOT NULL DEFAULT 0,
  cumulative_amount numeric(18, 2) NOT NULL DEFAULT 0,
  vat_rate numeric(6, 2) NOT NULL DEFAULT 0,
  vat_amount numeric(18, 2) NOT NULL DEFAULT 0,
  retention_rate numeric(6, 2) NOT NULL DEFAULT 0,
  retention_amount numeric(18, 2) NOT NULL DEFAULT 0,
  other_deductions numeric(18, 2) NOT NULL DEFAULT 0,
  net_payable_amount numeric(18, 2) NOT NULL DEFAULT 0,
  contract_total_amount numeric(18, 2) NOT NULL DEFAULT 0,
  completion_percent numeric(8, 4) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, hakedis_no)
);

CREATE INDEX IF NOT EXISTS idx_progress_payments_contract
  ON public.progress_payments (contract_id, hakedis_no DESC);

CREATE INDEX IF NOT EXISTS idx_progress_payments_site
  ON public.progress_payments (site_id, payment_date DESC);

-- 3. Progress Payment Line Items (Hakediş Kalem İlerlemeleri)
CREATE TABLE IF NOT EXISTS public.progress_payment_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  progress_payment_id uuid NOT NULL REFERENCES public.progress_payments(id) ON DELETE CASCADE,
  boq_item_id uuid NOT NULL REFERENCES public.contract_boq_items(id) ON DELETE CASCADE,
  block_name text NOT NULL DEFAULT 'Genel',
  contracted_quantity numeric(18, 4) NOT NULL DEFAULT 0,
  previous_quantity numeric(18, 4) NOT NULL DEFAULT 0,
  period_quantity numeric(18, 4) NOT NULL DEFAULT 0,
  cumulative_quantity numeric(18, 4) NOT NULL DEFAULT 0,
  unit_price numeric(18, 4) NOT NULL DEFAULT 0,
  previous_amount numeric(18, 2) NOT NULL DEFAULT 0,
  period_amount numeric(18, 2) NOT NULL DEFAULT 0,
  cumulative_amount numeric(18, 2) NOT NULL DEFAULT 0,
  progress_percent numeric(8, 4) NOT NULL DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (progress_payment_id, boq_item_id, block_name)
);

CREATE INDEX IF NOT EXISTS idx_progress_payment_items_payment
  ON public.progress_payment_items (progress_payment_id);

CREATE INDEX IF NOT EXISTS idx_progress_payment_items_boq
  ON public.progress_payment_items (boq_item_id, block_name);

-- RLS Policies
ALTER TABLE public.contract_boq_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_payment_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contract_boq_items_select ON public.contract_boq_items;
CREATE POLICY contract_boq_items_select ON public.contract_boq_items
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS contract_boq_items_insert ON public.contract_boq_items;
CREATE POLICY contract_boq_items_insert ON public.contract_boq_items
  FOR INSERT TO authenticated WITH CHECK (public.is_hakedis_manager());

DROP POLICY IF EXISTS contract_boq_items_update ON public.contract_boq_items;
CREATE POLICY contract_boq_items_update ON public.contract_boq_items
  FOR UPDATE TO authenticated USING (public.is_hakedis_manager()) WITH CHECK (public.is_hakedis_manager());

DROP POLICY IF EXISTS contract_boq_items_delete ON public.contract_boq_items;
CREATE POLICY contract_boq_items_delete ON public.contract_boq_items
  FOR DELETE TO authenticated USING (public.is_hakedis_manager());

DROP POLICY IF EXISTS progress_payments_select ON public.progress_payments;
CREATE POLICY progress_payments_select ON public.progress_payments
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS progress_payments_insert ON public.progress_payments;
CREATE POLICY progress_payments_insert ON public.progress_payments
  FOR INSERT TO authenticated WITH CHECK (public.is_hakedis_manager());

DROP POLICY IF EXISTS progress_payments_update ON public.progress_payments;
CREATE POLICY progress_payments_update ON public.progress_payments
  FOR UPDATE TO authenticated USING (public.is_hakedis_manager()) WITH CHECK (public.is_hakedis_manager());

DROP POLICY IF EXISTS progress_payments_delete ON public.progress_payments;
CREATE POLICY progress_payments_delete ON public.progress_payments
  FOR DELETE TO authenticated USING (public.is_hakedis_manager());

DROP POLICY IF EXISTS progress_payment_items_select ON public.progress_payment_items;
CREATE POLICY progress_payment_items_select ON public.progress_payment_items
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS progress_payment_items_insert ON public.progress_payment_items;
CREATE POLICY progress_payment_items_insert ON public.progress_payment_items
  FOR INSERT TO authenticated WITH CHECK (public.is_hakedis_manager());

DROP POLICY IF EXISTS progress_payment_items_update ON public.progress_payment_items;
CREATE POLICY progress_payment_items_update ON public.progress_payment_items
  FOR UPDATE TO authenticated USING (public.is_hakedis_manager()) WITH CHECK (public.is_hakedis_manager());

DROP POLICY IF EXISTS progress_payment_items_delete ON public.progress_payment_items;
CREATE POLICY progress_payment_items_delete ON public.progress_payment_items
  FOR DELETE TO authenticated USING (public.is_hakedis_manager());
