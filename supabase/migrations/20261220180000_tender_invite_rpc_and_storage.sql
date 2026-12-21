-- Service role key gerektirmeden, anon'a tablo yetkisi açmadan
-- dış tedarikçi davet portalını güvenli şekilde çalıştıran SECURITY DEFINER RPC'ler
-- ve token_hash doğrulamalı dar kapsamlı Storage upload politikası.

CREATE OR REPLACE FUNCTION public.is_valid_tender_invite_hash(p_token_hash TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tender_quote_invites i
    JOIN public.tender_requests tr ON tr.id = i.tender_request_id
    WHERE i.token_hash = p_token_hash
      AND i.revoked_at IS NULL
      AND i.expires_at > NOW()
      AND (i.allow_multiple OR i.submission_count < COALESCE(i.max_submissions, 1))
      AND (i.max_submissions IS NULL OR i.submission_count < i.max_submissions)
      AND tr.deleted_at IS NULL
      AND tr.status NOT IN ('cancelled', 'completed')
  );
$$;

-- Sadece geçerli bir aktif davet token_hash'i klasörü altına dosya yüklemeye izin ver (UPDATE/DELETE yok)
DROP POLICY IF EXISTS "Valid tender invite can upload quote files" ON storage.objects;
CREATE POLICY "Valid tender invite can upload quote files"
  ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'satinalma'
    AND (storage.foldername(name))[1] = 'tender-external-quotes'
    AND (storage.foldername(name))[2] IS NOT NULL
    AND public.is_valid_tender_invite_hash((storage.foldername(name))[2])
  );

-- 1) Dış tedarikçi davet okuma RPC'si (asla bütçe, iç not, diğer teklif veya PIN hash dönmez)
CREATE OR REPLACE FUNCTION public.get_tender_invite_payload(
  p_token_hash TEXT,
  p_pin TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invite public.tender_quote_invites%ROWTYPE;
  v_tender public.tender_requests%ROWTYPE;
  v_items JSONB;
  v_expected_hash TEXT;
BEGIN
  IF p_token_hash IS NULL OR length(trim(p_token_hash)) <> 64 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TOKEN', 'error', 'Geçersiz teklif bağlantısı');
  END IF;

  SELECT * INTO v_invite
  FROM public.tender_quote_invites
  WHERE token_hash = trim(p_token_hash)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Teklif bağlantısı bulunamadı veya geçersiz');
  END IF;

  IF v_invite.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REVOKED', 'error', 'Bu teklif bağlantısı satın alma birimi tarafından iptal edilmiştir');
  END IF;

  IF v_invite.expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXPIRED', 'error', 'Bu teklif bağlantısının süresi dolmuştur');
  END IF;

  IF NOT v_invite.allow_multiple AND v_invite.submission_count >= COALESCE(v_invite.max_submissions, 1) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_USED', 'error', 'Bu tek kullanımlık bağlantı ile teklif daha önce gönderilmiştir');
  END IF;

  IF v_invite.max_submissions IS NOT NULL AND v_invite.submission_count >= v_invite.max_submissions THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_REACHED', 'error', 'Bu bağlantı için maksimum teklif sayısına ulaşıldı');
  END IF;

  SELECT * INTO v_tender
  FROM public.tender_requests
  WHERE id = v_invite.tender_request_id
    AND deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND OR v_tender.status IN ('cancelled', 'completed') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TENDER_CLOSED', 'error', 'Bu ihale talebi teklif alımına kapatılmıştır');
  END IF;

  -- PIN kontrolü
  IF v_invite.has_pin THEN
    IF p_pin IS NULL OR trim(p_pin) = '' THEN
      RETURN jsonb_build_object(
        'ok', true,
        'requiresPin', true,
        'inviteId', v_invite.id,
        'tenderSummary', jsonb_build_object(
          'tender_number', v_tender.tender_number,
          'title', v_tender.title,
          'expires_at', v_invite.expires_at
        )
      );
    END IF;

    v_expected_hash := encode(
      sha256(convert_to(COALESCE(v_invite.pin_salt, '') || ':' || trim(p_pin), 'UTF8')),
      'hex'
    );

    IF v_expected_hash IS DISTINCT FROM v_invite.pin_hash THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'INVALID_PIN',
        'requiresPin', true,
        'inviteId', v_invite.id,
        'error', 'Erişim kodu hatalı'
      );
    END IF;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'product_name', i.product_name,
        'category_label', i.category_label,
        'brand_preference', i.brand_preference,
        'quantity', i.quantity,
        'unit', i.unit,
        'technical_specs', i.technical_specs,
        'spec_files', i.spec_files,
        'photos', i.photos
      )
      ORDER BY i.item_order ASC, i.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.tender_request_items i
  WHERE i.tender_request_id = v_tender.id;

  RETURN jsonb_build_object(
    'ok', true,
    'requiresPin', false,
    'invite', jsonb_build_object(
      'id', v_invite.id,
      'label', v_invite.label,
      'allow_multiple', v_invite.allow_multiple,
      'expires_at', v_invite.expires_at
    ),
    'tender', jsonb_build_object(
      'id', v_tender.id,
      'tender_number', v_tender.tender_number,
      'title', v_tender.title,
      'description', v_tender.description,
      'site_name', v_tender.site_name,
      'target_delivery_date', v_tender.target_delivery_date,
      'currency', v_tender.currency,
      'items', v_items
    )
  );
END;
$$;

-- 2) Dış tedarikçi teklif gönderme RPC'si (atomik kilitleme + doğrulama + kayıt)
CREATE OR REPLACE FUNCTION public.submit_tender_invite_quote(
  p_token_hash TEXT,
  p_pin TEXT DEFAULT NULL,
  p_supplier_name TEXT DEFAULT NULL,
  p_contact_person TEXT DEFAULT NULL,
  p_contact_phone TEXT DEFAULT NULL,
  p_contact_email TEXT DEFAULT NULL,
  p_total_amount NUMERIC DEFAULT NULL,
  p_currency TEXT DEFAULT 'TRY',
  p_vat_included BOOLEAN DEFAULT false,
  p_delivery_time TEXT DEFAULT NULL,
  p_payment_terms TEXT DEFAULT NULL,
  p_valid_until DATE DEFAULT NULL,
  p_item_prices JSONB DEFAULT '[]'::jsonb,
  p_files JSONB DEFAULT '[]'::jsonb,
  p_notes TEXT DEFAULT NULL,
  p_submitted_ip TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invite public.tender_quote_invites%ROWTYPE;
  v_tender public.tender_requests%ROWTYPE;
  v_expected_hash TEXT;
  v_quote_id UUID;
  v_created_at TIMESTAMPTZ;
BEGIN
  IF p_token_hash IS NULL OR length(trim(p_token_hash)) <> 64 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TOKEN', 'error', 'Geçersiz teklif bağlantısı');
  END IF;

  -- Atomik kilit: tek kullanımlık linkte eşzamanlı iki gönderimi engeller
  SELECT * INTO v_invite
  FROM public.tender_quote_invites
  WHERE token_hash = trim(p_token_hash)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Teklif bağlantısı bulunamadı');
  END IF;

  IF v_invite.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REVOKED', 'error', 'Bu teklif bağlantısı iptal edilmiştir');
  END IF;

  IF v_invite.expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXPIRED', 'error', 'Bu teklif bağlantısının süresi dolmuştur');
  END IF;

  IF NOT v_invite.allow_multiple AND v_invite.submission_count >= COALESCE(v_invite.max_submissions, 1) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_USED', 'error', 'Bu tek kullanımlık bağlantı daha önce kullanılmıştır');
  END IF;

  IF v_invite.max_submissions IS NOT NULL AND v_invite.submission_count >= v_invite.max_submissions THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LIMIT_REACHED', 'error', 'Maksimum teklif sayısına ulaşıldı');
  END IF;

  IF v_invite.has_pin THEN
    v_expected_hash := encode(
      sha256(convert_to(COALESCE(v_invite.pin_salt, '') || ':' || COALESCE(trim(p_pin), ''), 'UTF8')),
      'hex'
    );
    IF v_expected_hash IS DISTINCT FROM v_invite.pin_hash THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PIN', 'error', 'Erişim kodu doğrulanamadı');
    END IF;
  END IF;

  SELECT * INTO v_tender
  FROM public.tender_requests
  WHERE id = v_invite.tender_request_id
    AND deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND OR v_tender.status IN ('cancelled', 'completed') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TENDER_CLOSED', 'error', 'Bu ihale talebi teklif alımına kapatılmıştır');
  END IF;

  IF p_supplier_name IS NULL OR length(trim(p_supplier_name)) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'error', 'Lütfen firma adını girin');
  END IF;

  IF p_total_amount IS NULL OR p_total_amount < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'error', 'Geçerli bir toplam teklif tutarı girin');
  END IF;

  IF p_currency NOT IN ('TRY', 'USD', 'EUR', 'GBP') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION', 'error', 'Geçersiz para birimi');
  END IF;

  INSERT INTO public.tender_request_quotes (
    tender_request_id,
    supplier_name,
    contact_person,
    contact_phone,
    contact_email,
    total_amount,
    currency,
    vat_included,
    delivery_time,
    payment_terms,
    valid_until,
    item_prices,
    files,
    notes,
    source,
    invite_id,
    submitted_ip,
    created_by,
    created_by_name
  ) VALUES (
    v_invite.tender_request_id,
    left(trim(p_supplier_name), 160),
    NULLIF(left(trim(COALESCE(p_contact_person, '')), 120), ''),
    NULLIF(left(trim(COALESCE(p_contact_phone, '')), 60), ''),
    NULLIF(left(trim(COALESCE(p_contact_email, '')), 160), ''),
    p_total_amount,
    p_currency,
    COALESCE(p_vat_included, false),
    NULLIF(left(trim(COALESCE(p_delivery_time, '')), 120), ''),
    NULLIF(left(trim(COALESCE(p_payment_terms, '')), 160), ''),
    p_valid_until,
    COALESCE(p_item_prices, '[]'::jsonb),
    COALESCE(p_files, '[]'::jsonb),
    NULLIF(left(trim(COALESCE(p_notes, '')), 2000), ''),
    'supplier_link',
    v_invite.id,
    left(COALESCE(p_submitted_ip, ''), 64),
    v_invite.created_by,
    left(trim(p_supplier_name), 120) || ' (Tedarikçi Linki)'
  )
  RETURNING id, created_at INTO v_quote_id, v_created_at;

  UPDATE public.tender_quote_invites
  SET submission_count = submission_count + 1
  WHERE id = v_invite.id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_quote_id,
    'created_at', v_created_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_valid_tender_invite_hash(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_tender_invite_payload(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_tender_invite_quote(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, BOOLEAN, TEXT, TEXT, DATE, JSONB, JSONB, TEXT, TEXT
) TO anon, authenticated;
