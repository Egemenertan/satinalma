-- İhale Talepleri (Tender Requests) modülü için tablolar ve RLS politikaları
-- Kullanıcılar katalogdan seçmek yerine her zaman kendi ürünlerini oluşturur,
-- teknik şartname dosyalarını ve ürün fotoğraflarını yükler.

CREATE TABLE IF NOT EXISTS public.tender_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_number TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  site_id UUID REFERENCES public.sites(id) ON DELETE SET NULL,
  site_name TEXT,
  requested_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  requester_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_review', 'in_tender', 'completed', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('normal', 'high', 'urgent')),
  target_delivery_date DATE,
  estimated_budget NUMERIC(15, 2),
  currency TEXT NOT NULL DEFAULT 'TRY'
    CHECK (currency IN ('TRY', 'USD', 'EUR', 'GBP')),
  notes TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tender_request_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_request_id UUID NOT NULL REFERENCES public.tender_requests(id) ON DELETE CASCADE,
  item_order INTEGER NOT NULL DEFAULT 0,
  product_name TEXT NOT NULL,
  category_label TEXT,
  brand_preference TEXT,
  quantity NUMERIC(15, 3) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'Adet',
  estimated_unit_price NUMERIC(15, 2),
  technical_specs TEXT,
  spec_files JSONB NOT NULL DEFAULT '[]'::jsonb,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tender_requests_requested_by
  ON public.tender_requests(requested_by);
CREATE INDEX IF NOT EXISTS idx_tender_requests_site_id
  ON public.tender_requests(site_id);
CREATE INDEX IF NOT EXISTS idx_tender_requests_status
  ON public.tender_requests(status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tender_requests_created_at
  ON public.tender_requests(created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tender_request_items_request_id
  ON public.tender_request_items(tender_request_id);

-- Otomatik ihale talep numarası: IHL-YYYY-0001
CREATE SEQUENCE IF NOT EXISTS public.tender_request_number_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_tender_number()
RETURNS TRIGGER AS $$
DECLARE
  next_val BIGINT;
BEGIN
  IF NEW.tender_number IS NULL OR NEW.tender_number = '' THEN
    next_val := nextval('public.tender_request_number_seq');
    NEW.tender_number := 'IHL-' || to_char(NOW(), 'YYYY') || '-' || lpad(next_val::TEXT, 4, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_generate_tender_number ON public.tender_requests;
CREATE TRIGGER trg_generate_tender_number
  BEFORE INSERT ON public.tender_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.generate_tender_number();

CREATE OR REPLACE FUNCTION public.touch_tender_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tender_requests_updated_at ON public.tender_requests;
CREATE TRIGGER trg_tender_requests_updated_at
  BEFORE UPDATE ON public.tender_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_tender_updated_at();

DROP TRIGGER IF EXISTS trg_tender_request_items_updated_at ON public.tender_request_items;
CREATE TRIGGER trg_tender_request_items_updated_at
  BEFORE UPDATE ON public.tender_request_items
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_tender_updated_at();

-- RLS
ALTER TABLE public.tender_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tender_request_items ENABLE ROW LEVEL SECURITY;

-- Okuma: oturum açmış kullanıcılar silinmemiş ihale taleplerini görebilir
CREATE POLICY "tender_requests_select_authenticated"
  ON public.tender_requests
  FOR SELECT
  TO authenticated
  USING (deleted_at IS NULL);

-- Oluşturma: oturum açmış kullanıcı kendi adına talep oluşturabilir
CREATE POLICY "tender_requests_insert_own"
  ON public.tender_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (requested_by = (SELECT auth.uid()));

-- Güncelleme: talep sahibi veya yetkili roller (admin, manager, purchasing_officer, site_manager, santiye_depo_yonetici)
CREATE POLICY "tender_requests_update_authorized"
  ON public.tender_requests
  FOR UPDATE
  TO authenticated
  USING (
    requested_by = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role IN ('admin', 'manager', 'purchasing_officer', 'site_manager', 'santiye_depo_yonetici')
    )
  )
  WITH CHECK (
    requested_by = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role IN ('admin', 'manager', 'purchasing_officer', 'site_manager', 'santiye_depo_yonetici')
    )
  );

-- Silme: talep sahibi veya admin/manager
CREATE POLICY "tender_requests_delete_authorized"
  ON public.tender_requests
  FOR DELETE
  TO authenticated
  USING (
    requested_by = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role IN ('admin', 'manager')
    )
  );

-- Kalemler için RLS
CREATE POLICY "tender_request_items_select_authenticated"
  ON public.tender_request_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tender_requests tr
      WHERE tr.id = tender_request_id AND tr.deleted_at IS NULL
    )
  );

CREATE POLICY "tender_request_items_insert_authorized"
  ON public.tender_request_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.tender_requests tr
      WHERE tr.id = tender_request_id
        AND (
          tr.requested_by = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = (SELECT auth.uid())
              AND p.role IN ('admin', 'manager', 'purchasing_officer')
          )
        )
    )
  );

CREATE POLICY "tender_request_items_update_authorized"
  ON public.tender_request_items
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tender_requests tr
      WHERE tr.id = tender_request_id
        AND (
          tr.requested_by = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = (SELECT auth.uid())
              AND p.role IN ('admin', 'manager', 'purchasing_officer', 'site_manager', 'santiye_depo_yonetici')
          )
        )
    )
  );

CREATE POLICY "tender_request_items_delete_authorized"
  ON public.tender_request_items
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tender_requests tr
      WHERE tr.id = tender_request_id
        AND (
          tr.requested_by = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = (SELECT auth.uid())
              AND p.role IN ('admin', 'manager')
          )
        )
    )
  );
