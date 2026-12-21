-- İhale Talepleri için Firma Fiyat Teklifleri & Dosyaları
-- Sadece purchasing_officer ve admin görebilir ve işlem yapabilir (site_manager erişemez).

CREATE TABLE IF NOT EXISTS public.tender_request_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_request_id UUID NOT NULL REFERENCES public.tender_requests(id) ON DELETE CASCADE,
  supplier_name TEXT NOT NULL,
  contact_person TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  total_amount NUMERIC(15, 2) NOT NULL CHECK (total_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'TRY'
    CHECK (currency IN ('TRY', 'USD', 'EUR', 'GBP')),
  vat_included BOOLEAN NOT NULL DEFAULT false,
  delivery_time TEXT,
  payment_terms TEXT,
  valid_until DATE,
  item_prices JSONB NOT NULL DEFAULT '[]'::jsonb,
  files JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  is_selected BOOLEAN NOT NULL DEFAULT false,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tender_request_quotes_request_id
  ON public.tender_request_quotes(tender_request_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_tender_request_quotes_updated_at ON public.tender_request_quotes;
CREATE TRIGGER trg_tender_request_quotes_updated_at
  BEFORE UPDATE ON public.tender_request_quotes
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_tender_updated_at();

ALTER TABLE public.tender_request_quotes ENABLE ROW LEVEL SECURITY;

-- Sadece purchasing_officer ve admin okuyabilir
CREATE POLICY "tender_request_quotes_select_purchasing_only"
  ON public.tender_request_quotes
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text IN ('admin', 'purchasing_officer')
    )
  );

-- Sadece purchasing_officer ve admin teklif ekleyebilir
CREATE POLICY "tender_request_quotes_insert_purchasing_only"
  ON public.tender_request_quotes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text IN ('admin', 'purchasing_officer')
    )
  );

-- Sadece purchasing_officer ve admin teklif güncelleyebilir
CREATE POLICY "tender_request_quotes_update_purchasing_only"
  ON public.tender_request_quotes
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text IN ('admin', 'purchasing_officer')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text IN ('admin', 'purchasing_officer')
    )
  );

-- Sadece purchasing_officer ve admin teklif silebilir
CREATE POLICY "tender_request_quotes_delete_purchasing_only"
  ON public.tender_request_quotes
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text IN ('admin', 'purchasing_officer')
    )
  );
