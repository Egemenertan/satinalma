-- Tedarikçi + fatura ürün açıklaması -> Linasoft stok kartı eşleştirme hafızası.
-- Kullanıcı bir faturayı onaylayıp Linasoft'a gönderdiğinde (veya eksik stok kartı
-- otomatik oluşturulduğunda) eşleşmeler burada saklanır; aynı tedarikçiden aynı ürün
-- tekrar geldiğinde doğrudan bu stok kartı seçilir.

CREATE TABLE IF NOT EXISTS public.linasoft_stock_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id integer NOT NULL DEFAULT 1,
  cari_kart_id integer NOT NULL,
  normalized_key text NOT NULL,
  product_code text NOT NULL DEFAULT '',
  raw_description text NOT NULL,
  stok_id integer NOT NULL,
  stok_kodu integer NOT NULL DEFAULT 0,
  stok_adi text NOT NULL,
  stok_birim_id integer NOT NULL DEFAULT 1,
  birim_adi text NOT NULL DEFAULT '',
  usage_count integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.linasoft_stock_mappings IS
  'Fatura işleme sırasında onaylanan veya otomatik oluşturulan tedarikçi+ürün -> Linasoft stok kartı eşleştirme hafızası.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_linasoft_stock_mappings_lookup
  ON public.linasoft_stock_mappings (firma_id, cari_kart_id, normalized_key);

CREATE INDEX IF NOT EXISTS idx_linasoft_stock_mappings_stok_id
  ON public.linasoft_stock_mappings (stok_id);

ALTER TABLE public.linasoft_stock_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "linasoft_stock_mappings_select" ON public.linasoft_stock_mappings;
CREATE POLICY "linasoft_stock_mappings_select"
  ON public.linasoft_stock_mappings
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  );

DROP POLICY IF EXISTS "linasoft_stock_mappings_insert" ON public.linasoft_stock_mappings;
CREATE POLICY "linasoft_stock_mappings_insert"
  ON public.linasoft_stock_mappings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  );

DROP POLICY IF EXISTS "linasoft_stock_mappings_update" ON public.linasoft_stock_mappings;
CREATE POLICY "linasoft_stock_mappings_update"
  ON public.linasoft_stock_mappings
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
