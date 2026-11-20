-- Telefon yüklemesi başlar başlamaz satır açılır (reading). Bilgisayar aynı kaydı
-- Supabase Realtime ile görür; okuma bitince satır güncellenir.

ALTER TABLE public.linasoft_invoice_scans DROP CONSTRAINT IF EXISTS linasoft_invoice_scans_status_check;
ALTER TABLE public.linasoft_invoice_scans
  ADD CONSTRAINT linasoft_invoice_scans_status_check
  CHECK (status IN ('reading', 'scanned', 'sent', 'failed'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'linasoft_invoice_scans'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.linasoft_invoice_scans;
  END IF;
END $$;
