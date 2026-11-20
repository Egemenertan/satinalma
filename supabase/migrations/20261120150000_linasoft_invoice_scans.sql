-- Okunan faturaların geçmişi. Fotoğraf saklanmaz; çıkarılan başlık, satırlar ve
-- hesap düzeni durur. Linasoft'a gönderilince aynı satır güncellenir.

CREATE TABLE IF NOT EXISTS public.linasoft_invoice_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  supplier_name text NOT NULL DEFAULT '',
  invoice_no text NOT NULL DEFAULT '',
  invoice_date date NULL,
  grand_total numeric NULL,
  price_basis text NOT NULL DEFAULT 'exclusive' CHECK (price_basis IN ('exclusive', 'inclusive')),
  status text NOT NULL DEFAULT 'scanned' CHECK (status IN ('scanned', 'sent', 'failed')),
  linasoft_fis_no integer NULL,
  error_message text NULL,
  snapshot jsonb NOT NULL
);

COMMENT ON TABLE public.linasoft_invoice_scans IS
  'Fatura işleme ekranında okunan alış faturaları. Geçmiş listesi buradan gelir.';

CREATE INDEX IF NOT EXISTS idx_linasoft_invoice_scans_created_at
  ON public.linasoft_invoice_scans (created_at DESC);

ALTER TABLE public.linasoft_invoice_scans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "linasoft_invoice_scans_select" ON public.linasoft_invoice_scans;
CREATE POLICY "linasoft_invoice_scans_select"
  ON public.linasoft_invoice_scans
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  );

DROP POLICY IF EXISTS "linasoft_invoice_scans_insert" ON public.linasoft_invoice_scans;
CREATE POLICY "linasoft_invoice_scans_insert"
  ON public.linasoft_invoice_scans
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  );

DROP POLICY IF EXISTS "linasoft_invoice_scans_update" ON public.linasoft_invoice_scans;
CREATE POLICY "linasoft_invoice_scans_update"
  ON public.linasoft_invoice_scans
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  );
