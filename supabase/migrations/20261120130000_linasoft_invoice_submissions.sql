-- Linasoft'a gönderilen (ya da gönderilmeye çalışılan) alış faturalarının kaydı.
-- Linasoft'ta fatura silme/iptal API'si olmadığı için, her denemenin burada
-- izlenebilir olması önemli: kim, ne zaman, hangi cariye, ne tutarda göndermiş,
-- başarılı mı olmuş yoksa hangi hatayla başarısız olmuş.

CREATE TABLE IF NOT EXISTS public.linasoft_invoice_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
    10|  status text NOT NULL CHECK (status IN ('sent', 'failed')),
  firma_id integer NOT NULL,
  cari_kart_id integer NOT NULL,
  cari_unvani text NOT NULL,
  para_cinsi_id integer NOT NULL,
  fatura_tarihi date NOT NULL,
  toplam_tutar numeric NOT NULL,
  line_count integer NOT NULL,
  payload jsonb NOT NULL,
  linasoft_fis_no integer NULL,
    20|  error_message text NULL
);

COMMENT ON TABLE public.linasoft_invoice_submissions IS
  'Linasoft FaturaKayit çağrılarının denetim kaydı. Linasoft tarafında silme API''si olmadığı için gönderim geçmişi burada tutulur.';

CREATE INDEX IF NOT EXISTS idx_linasoft_invoice_submissions_created_at
  ON public.linasoft_invoice_submissions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_linasoft_invoice_submissions_cari_kart_id
    30|  ON public.linasoft_invoice_submissions (cari_kart_id);

ALTER TABLE public.linasoft_invoice_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "linasoft_invoice_submissions_select" ON public.linasoft_invoice_submissions;
CREATE POLICY "linasoft_invoice_submissions_select"
  ON public.linasoft_invoice_submissions
  FOR SELECT
  TO authenticated
  USING (
    40|    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  );

DROP POLICY IF EXISTS "linasoft_invoice_submissions_insert" ON public.linasoft_invoice_submissions;
CREATE POLICY "linasoft_invoice_submissions_insert"
  ON public.linasoft_invoice_submissions
    50|  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('admin', 'purchasing_officer')
    )
  );
