-- Dış Tedarikçi Teklif Davet Linkleri (Zero-Trust External Quote Portal)
-- Token'ın kendisi değil yalnızca SHA-256 hash'i saklanır.
-- anon rolüne hiçbir erişim verilmez; tüm dış erişim sunucu tarafı API route üzerinden yapılır.

CREATE TABLE IF NOT EXISTS public.tender_quote_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_request_id UUID NOT NULL REFERENCES public.tender_requests(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  label TEXT,
  has_pin BOOLEAN NOT NULL DEFAULT false,
  pin_salt TEXT,
  pin_hash TEXT,
  allow_multiple BOOLEAN NOT NULL DEFAULT true,
  max_submissions INTEGER CHECK (max_submissions IS NULL OR max_submissions > 0),
  submission_count INTEGER NOT NULL DEFAULT 0 CHECK (submission_count >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tender_quote_invites_request_id
  ON public.tender_quote_invites(tender_request_id, created_at DESC);

ALTER TABLE public.tender_quote_invites ENABLE ROW LEVEL SECURITY;

-- Yalnızca purchasing_officer ve admin okuyabilir / yönetebilir (anon tamamen kapalı)
CREATE POLICY "tender_quote_invites_select_purchasing_only"
  ON public.tender_quote_invites
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text IN ('admin', 'purchasing_officer')
    )
  );

CREATE POLICY "tender_quote_invites_insert_purchasing_only"
  ON public.tender_quote_invites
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

CREATE POLICY "tender_quote_invites_update_purchasing_only"
  ON public.tender_quote_invites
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

CREATE POLICY "tender_quote_invites_delete_purchasing_only"
  ON public.tender_quote_invites
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text IN ('admin', 'purchasing_officer')
    )
  );

-- Teklif tablosuna kaynak ve davet referansı ekle
ALTER TABLE public.tender_request_quotes
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'supplier_link')),
  ADD COLUMN IF NOT EXISTS invite_id UUID REFERENCES public.tender_quote_invites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_ip TEXT;
