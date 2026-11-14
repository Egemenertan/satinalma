-- Ürün silme talebi iş akışı
-- "operate" yetkili kullanıcı silme talebi oluşturur (neden girer).
-- "manage" yetkili kullanıcı (veya manage-all/admin/manager) onaylar ya da reddeder.
-- Onaylanırsa ürün DB'den silinmez: products.deleted_at/deleted_by doldurulur,
-- ürün artık listelerde/verilerde görünmez ama kayıt kalıcı olarak saklanır.

CREATE TABLE IF NOT EXISTS public.product_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  warehouse_id uuid NULL REFERENCES public.sites(id) ON DELETE SET NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  resolved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz NULL,
  resolution_note text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.product_deletion_requests IS
  'Operate kullanıcısının ürün silme talebi; manage kullanıcısı onaylar/reddeder. Onayda products.deleted_at doldurulur, satır silinmez.';

-- Aynı ürün için birden fazla bekleyen talep açılamaz.
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_deletion_requests_pending
  ON public.product_deletion_requests (product_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_product_deletion_requests_product
  ON public.product_deletion_requests (product_id);

CREATE INDEX IF NOT EXISTS idx_product_deletion_requests_status
  ON public.product_deletion_requests (status)
  WHERE status = 'pending';

ALTER TABLE public.product_deletion_requests ENABLE ROW LEVEL SECURITY;

-- Ürünler gibi: herkes görüntüleyebilir (hassas veri yok, sadece neden metni).
DROP POLICY IF EXISTS "product_deletion_requests_select" ON public.product_deletion_requests;
CREATE POLICY "product_deletion_requests_select"
  ON public.product_deletion_requests
  FOR SELECT
  TO authenticated
  USING (true);

-- Talebi yalnızca kendi adına, operate/manage yetkisi olan kullanıcı açabilir.
-- Gerçek iş kuralları request_product_deletion() içinde de tekrar doğrulanır.
DROP POLICY IF EXISTS "product_deletion_requests_insert" ON public.product_deletion_requests;
CREATE POLICY "product_deletion_requests_insert"
  ON public.product_deletion_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    requested_by = auth.uid()
    AND public.user_role_cannot_write()
    AND (
      public.has_warehouse_manage_all()
      OR EXISTS (
        SELECT 1
        FROM public.warehouse_access wa
        WHERE wa.user_id = auth.uid()
          AND wa.access_level IN ('manage', 'operate')
          AND (wa.warehouse_id IS NULL OR warehouse_id IS NULL OR wa.warehouse_id = warehouse_id)
      )
    )
  );

-- Yalnızca manage yetkili/manage-all kullanıcı sonuçlandırabilir (savunma amaçlı; asıl kontrol RPC'de).
DROP POLICY IF EXISTS "product_deletion_requests_update" ON public.product_deletion_requests;
CREATE POLICY "product_deletion_requests_update"
  ON public.product_deletion_requests
  FOR UPDATE
  TO authenticated
  USING (
    public.has_warehouse_manage_all()
    OR EXISTS (
      SELECT 1
      FROM public.warehouse_access wa
      WHERE wa.user_id = auth.uid()
        AND wa.access_level = 'manage'
        AND (wa.warehouse_id IS NULL OR warehouse_id IS NULL OR wa.warehouse_id = warehouse_id)
    )
  );

-- ============================================================
-- RPC: talep oluştur
-- ============================================================
CREATE OR REPLACE FUNCTION public.request_product_deletion(
  p_product_id text,
  p_warehouse_id uuid,
  p_reason text
)
RETURNS public.product_deletion_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.product_deletion_requests;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum bulunamadı';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'Ürün seçin';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Silme nedeni girin';
  END IF;

  IF NOT (
    public.has_warehouse_manage_all()
    OR EXISTS (
      SELECT 1
      FROM public.warehouse_access wa
      WHERE wa.user_id = v_uid
        AND wa.access_level IN ('manage', 'operate')
        AND (wa.warehouse_id IS NULL OR p_warehouse_id IS NULL OR wa.warehouse_id = p_warehouse_id)
    )
  ) THEN
    RAISE EXCEPTION 'Bu işlem için yetkiniz yok';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.product_deletion_requests
    WHERE product_id = p_product_id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Bu ürün için zaten bekleyen bir silme talebi var';
  END IF;

  INSERT INTO public.product_deletion_requests (product_id, warehouse_id, requested_by, reason)
  VALUES (p_product_id, p_warehouse_id, v_uid, trim(p_reason))
  RETURNING * INTO v_row;

  -- Manage yetkili kullanıcılara (bu depoyu yönetenler + manage-all + admin/manager) bildirim.
  INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
  SELECT
    p.id,
    'Ürün silme talebi',
    format(
      '%s ürünü için silme talebi oluşturuldu. Onayınız bekleniyor.',
      COALESCE((SELECT pr.name FROM public.products pr WHERE pr.id = p_product_id), 'Ürün')
    ),
    'product_deletion_request',
    'product_deletion_request',
    v_row.id,
    false
  FROM public.profiles p
  WHERE p.id <> v_uid
    AND COALESCE(p.is_active, true) = true
    AND (
      p.role::text IN ('admin', 'manager')
      OR EXISTS (
        SELECT 1
        FROM public.warehouse_access wa
        WHERE wa.user_id = p.id
          AND wa.access_level = 'manage'
          AND (wa.warehouse_id IS NULL OR p_warehouse_id IS NULL OR wa.warehouse_id = p_warehouse_id)
      )
    );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.request_product_deletion(text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_product_deletion(text, uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.request_product_deletion(text, uuid, text) TO authenticated;

-- ============================================================
-- RPC: onayla — ürünü soft-delete yapar (DB'den silmez)
-- ============================================================
CREATE OR REPLACE FUNCTION public.approve_product_deletion_request(
  p_request_id uuid,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.product_deletion_requests;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum bulunamadı';
  END IF;

  SELECT * INTO v_req
  FROM public.product_deletion_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Talep bulunamadı';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Bu talep zaten sonuçlandırılmış';
  END IF;

  IF NOT (
    public.has_warehouse_manage_all()
    OR EXISTS (
      SELECT 1
      FROM public.warehouse_access wa
      WHERE wa.user_id = v_uid
        AND wa.access_level = 'manage'
        AND (wa.warehouse_id IS NULL OR v_req.warehouse_id IS NULL OR wa.warehouse_id = v_req.warehouse_id)
    )
  ) THEN
    RAISE EXCEPTION 'Bu işlem için yetkiniz yok';
  END IF;

  -- Soft delete: kayıt DB'de kalır, sadece listelerden/verilerden gizlenir.
  UPDATE public.products
  SET deleted_at = now()::text,
      deleted_by = v_uid::text
  WHERE id = v_req.product_id;

  UPDATE public.product_deletion_requests
  SET status = 'approved',
      resolved_by = v_uid,
      resolved_at = now(),
      resolution_note = p_note
  WHERE id = p_request_id;

  INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
  VALUES (
    v_req.requested_by,
    'Silme talebi onaylandı',
    format(
      '%s ürünü için silme talebiniz onaylandı.',
      COALESCE((SELECT pr.name FROM public.products pr WHERE pr.id = v_req.product_id), 'Ürün')
    ),
    'product_deletion_approved',
    'product_deletion_request',
    v_req.id,
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_product_deletion_request(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_product_deletion_request(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.approve_product_deletion_request(uuid, text) TO authenticated;

-- ============================================================
-- RPC: reddet
-- ============================================================
CREATE OR REPLACE FUNCTION public.reject_product_deletion_request(
  p_request_id uuid,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.product_deletion_requests;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum bulunamadı';
  END IF;

  SELECT * INTO v_req
  FROM public.product_deletion_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Talep bulunamadı';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Bu talep zaten sonuçlandırılmış';
  END IF;

  IF NOT (
    public.has_warehouse_manage_all()
    OR EXISTS (
      SELECT 1
      FROM public.warehouse_access wa
      WHERE wa.user_id = v_uid
        AND wa.access_level = 'manage'
        AND (wa.warehouse_id IS NULL OR v_req.warehouse_id IS NULL OR wa.warehouse_id = v_req.warehouse_id)
    )
  ) THEN
    RAISE EXCEPTION 'Bu işlem için yetkiniz yok';
  END IF;

  UPDATE public.product_deletion_requests
  SET status = 'rejected',
      resolved_by = v_uid,
      resolved_at = now(),
      resolution_note = p_note
  WHERE id = p_request_id;

  INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
  VALUES (
    v_req.requested_by,
    'Silme talebi reddedildi',
    format(
      '%s ürünü için silme talebiniz reddedildi.%s',
      COALESCE((SELECT pr.name FROM public.products pr WHERE pr.id = v_req.product_id), 'Ürün'),
      CASE WHEN p_note IS NOT NULL AND length(trim(p_note)) > 0 THEN ' Not: ' || p_note ELSE '' END
    ),
    'product_deletion_rejected',
    'product_deletion_request',
    v_req.id,
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_product_deletion_request(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_product_deletion_request(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.reject_product_deletion_request(uuid, text) TO authenticated;
