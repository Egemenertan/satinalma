-- İhale Talepleri güvenlik sıkılaştırması (Defense-in-Depth):
-- 1) Sadece site_manager (ve admin) oluşturabilir.
-- 2) site_manager sadece kendi oluşturduğu veya atandığı şantiyeye (profiles.site_id) ait talepleri görebilir.
-- 3) purchasing_officer (ve admin) tüm talepleri görebilir ve durum/not işlemi yapabilir.
-- 4) Diğer tüm rollerin erişimi DB seviyesinde tamamen engellenir.
-- 5) Tüm satın alma işlemleri tender_request_actions tablosunda değiştirilemez şekilde loglanır.

ALTER TABLE public.tender_requests
  ADD COLUMN IF NOT EXISTS purchasing_notes TEXT,
  ADD COLUMN IF NOT EXISTS assigned_purchasing_officer UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_action_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_action_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.tender_request_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_request_id UUID NOT NULL REFERENCES public.tender_requests(id) ON DELETE CASCADE,
  acted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_name TEXT,
  actor_role TEXT NOT NULL,
  action_type TEXT NOT NULL
    CHECK (action_type IN ('created', 'status_changed', 'note_added', 'cancelled')),
  from_status TEXT,
  to_status TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tender_request_actions_request_id
  ON public.tender_request_actions(tender_request_id, created_at DESC);

ALTER TABLE public.tender_request_actions ENABLE ROW LEVEL SECURITY;

-- Helper: Kullanıcının bir ihale talebini görme yetkisi var mı?
CREATE OR REPLACE FUNCTION public.can_view_tender_request(
  p_requested_by UUID,
  p_site_id UUID,
  p_deleted_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_deleted_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND (
          p.role::text IN ('admin', 'purchasing_officer')
          OR (
            p.role::text = 'site_manager'
            AND (
              p_requested_by = p.id
              OR (p_site_id IS NOT NULL AND p.site_id IS NOT NULL AND p_site_id = ANY(p.site_id))
            )
          )
        )
    );
$$;

-- BEFORE UPDATE trigger: site_manager kendi talebini onaylayamaz veya satın alma alanlarını değiştiremez
CREATE OR REPLACE FUNCTION public.enforce_tender_request_update_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  SELECT p.role::text INTO v_role
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid());

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Yetkisiz işlem: kullanıcı profili bulunamadı';
  END IF;

  -- Değiştirilemez alanlar
  IF NEW.tender_number IS DISTINCT FROM OLD.tender_number THEN
    RAISE EXCEPTION 'İhale numarası değiştirilemez';
  END IF;

  IF NEW.requested_by IS DISTINCT FROM OLD.requested_by THEN
    RAISE EXCEPTION 'Talep sahibi değiştirilemez';
  END IF;

  IF v_role IN ('admin', 'purchasing_officer') THEN
    RETURN NEW;
  END IF;

  IF v_role = 'site_manager' THEN
    IF OLD.requested_by <> (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'Yalnızca kendi oluşturduğunuz talebi güncelleyebilirsiniz';
    END IF;

    IF OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'İncelemeye alınmış ihale talebi düzenlenemez veya silinemez';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled' THEN
      RAISE EXCEPTION 'Şantiye yöneticisi ihale durumunu bu değere değiştiremez';
    END IF;

    IF NEW.purchasing_notes IS DISTINCT FROM OLD.purchasing_notes
       OR NEW.assigned_purchasing_officer IS DISTINCT FROM OLD.assigned_purchasing_officer THEN
      RAISE EXCEPTION 'Satın alma alanlarını yalnızca satın alma sorumlusu güncelleyebilir';
    END IF;

    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Bu işlem için yetkiniz bulunmuyor';
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_tender_update_permissions ON public.tender_requests;
CREATE TRIGGER trg_enforce_tender_update_permissions
  BEFORE UPDATE ON public.tender_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_tender_request_update_permissions();

-- Eski politikaları temizle
DROP POLICY IF EXISTS "tender_requests_select_authenticated" ON public.tender_requests;
DROP POLICY IF EXISTS "tender_requests_insert_own" ON public.tender_requests;
DROP POLICY IF EXISTS "tender_requests_update_authorized" ON public.tender_requests;
DROP POLICY IF EXISTS "tender_requests_delete_authorized" ON public.tender_requests;

DROP POLICY IF EXISTS "tender_request_items_select_authenticated" ON public.tender_request_items;
DROP POLICY IF EXISTS "tender_request_items_insert_authorized" ON public.tender_request_items;
DROP POLICY IF EXISTS "tender_request_items_update_authorized" ON public.tender_request_items;
DROP POLICY IF EXISTS "tender_request_items_delete_authorized" ON public.tender_request_items;

-- Yeni sıkı politikalar: tender_requests
CREATE POLICY "tender_requests_select_restricted"
  ON public.tender_requests
  FOR SELECT
  TO authenticated
  USING (public.can_view_tender_request(requested_by, site_id, deleted_at));

CREATE POLICY "tender_requests_insert_site_manager_only"
  ON public.tender_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    requested_by = (SELECT auth.uid())
    AND status = 'pending'
    AND deleted_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND (
          p.role::text = 'admin'
          OR (
            p.role::text = 'site_manager'
            AND (
              tender_requests.site_id IS NULL
              OR p.site_id IS NULL
              OR cardinality(p.site_id) = 0
              OR tender_requests.site_id = ANY(p.site_id)
            )
          )
        )
    )
  );

CREATE POLICY "tender_requests_update_restricted"
  ON public.tender_requests
  FOR UPDATE
  TO authenticated
  USING (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND (
          p.role::text IN ('admin', 'purchasing_officer')
          OR (
            p.role::text = 'site_manager'
            AND requested_by = p.id
            AND status = 'pending'
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND (
          p.role::text IN ('admin', 'purchasing_officer')
          OR (
            p.role::text = 'site_manager'
            AND requested_by = p.id
          )
        )
    )
  );

CREATE POLICY "tender_requests_delete_admin_only"
  ON public.tender_requests
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role::text = 'admin'
    )
  );

-- Yeni sıkı politikalar: tender_request_items
CREATE POLICY "tender_request_items_select_restricted"
  ON public.tender_request_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.tender_requests tr
      WHERE tr.id = tender_request_id
        AND public.can_view_tender_request(tr.requested_by, tr.site_id, tr.deleted_at)
    )
  );

CREATE POLICY "tender_request_items_insert_site_manager_only"
  ON public.tender_request_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.tender_requests tr
      JOIN public.profiles p ON p.id = (SELECT auth.uid())
      WHERE tr.id = tender_request_id
        AND tr.deleted_at IS NULL
        AND (
          p.role::text = 'admin'
          OR (
            p.role::text = 'site_manager'
            AND tr.requested_by = p.id
            AND tr.status = 'pending'
          )
        )
    )
  );

CREATE POLICY "tender_request_items_update_restricted"
  ON public.tender_request_items
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.tender_requests tr
      JOIN public.profiles p ON p.id = (SELECT auth.uid())
      WHERE tr.id = tender_request_id
        AND tr.deleted_at IS NULL
        AND (
          p.role::text IN ('admin', 'purchasing_officer')
          OR (
            p.role::text = 'site_manager'
            AND tr.requested_by = p.id
            AND tr.status = 'pending'
          )
        )
    )
  );

CREATE POLICY "tender_request_items_delete_restricted"
  ON public.tender_request_items
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.tender_requests tr
      JOIN public.profiles p ON p.id = (SELECT auth.uid())
      WHERE tr.id = tender_request_id
        AND (
          p.role::text = 'admin'
          OR (
            p.role::text = 'site_manager'
            AND tr.requested_by = p.id
            AND tr.status = 'pending'
          )
        )
    )
  );

-- İşlem geçmişi (Audit Log) politikaları: değiştirilemez (UPDATE/DELETE yok)
CREATE POLICY "tender_request_actions_select_restricted"
  ON public.tender_request_actions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.tender_requests tr
      WHERE tr.id = tender_request_id
        AND public.can_view_tender_request(tr.requested_by, tr.site_id, tr.deleted_at)
    )
  );

CREATE POLICY "tender_request_actions_insert_restricted"
  ON public.tender_request_actions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    acted_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.tender_requests tr
      JOIN public.profiles p ON p.id = (SELECT auth.uid())
      WHERE tr.id = tender_request_id
        AND (
          (p.role::text IN ('admin', 'purchasing_officer'))
          OR (
            p.role::text = 'site_manager'
            AND tr.requested_by = p.id
            AND action_type IN ('created', 'cancelled')
          )
        )
    )
  );
