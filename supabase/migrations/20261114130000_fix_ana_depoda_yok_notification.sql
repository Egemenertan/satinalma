-- "ana depoda yok" bildirimi düzeltmesi:
-- 1) Departman eşleşmesi şartı kaldırıldı. Gerçek veride talepler ağırlıkla
--    department='Genel' ama birçok şantiyede 'Genel' departmanlı site_manager
--    yok (her site_manager farklı bir departmana atanmış) — bu yüzden bildirim
--    pratikte hiç gitmiyordu. Artık "depoda mevcut değil" dalındaki gibi
--    sadece şantiye eşleşmesine bakılıyor.
-- 2) Şantiye depo yöneticisi de bu durumda "satın almaya gönder" aksiyonunu
--    yapabildiği için (SantiyeDepoView), o da site_manager ile aynı anda
--    bilgilendiriliyor.
-- 3) Mesaj metni, site yöneticisinin alması gereken aksiyonu daha açık belirtir.

CREATE OR REPLACE FUNCTION public.notify_site_manager_depot_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'it_incelemesinde'
     AND OLD.status IS DISTINCT FROM 'it_incelemesinde'
     AND COALESCE(NEW.it_workflow_applies, false) = true
  THEN
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
    SELECT
      p.id,
      'IT Yönetim — İnceleme bekliyor',
      format(
        '%s — %s. Talep IT Yönetim incelemesinde.',
        NEW.request_number,
        COALESCE(NEW.title, '')
      ),
      'it_incelemesinde_department_head',
      'purchase_request',
      NEW.id,
      false
    FROM public.profiles p
    WHERE COALESCE(p.is_active, true) = true
      AND p.role::text = 'department_head'
      AND trim(both from COALESCE(p.department, '')) ILIKE 'pazarlama'
      AND p.id IS DISTINCT FROM NEW.requested_by;
  END IF;

  IF NEW.status = 'it_onaylandi'
     AND OLD.status IS DISTINCT FROM 'it_onaylandi'
     AND COALESCE(NEW.it_workflow_applies, false) = true
  THEN
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
    SELECT
      p.id,
      'IT Yönetim — Satın almaya hazır',
      format(
        '%s — %s. IT onayı tamamlandı. Talebi satın almaya gönderebilirsiniz.',
        NEW.request_number,
        COALESCE(NEW.title, '')
      ),
      'it_onaylandi_site_manager',
      'purchase_request',
      NEW.id,
      false
    FROM public.profiles p
    WHERE COALESCE(p.is_active, true) = true
      AND p.role::text = 'site_manager'
      AND trim(both from COALESCE(p.department, '')) ILIKE 'pazarlama'
      AND p.id IS DISTINCT FROM NEW.requested_by;
  END IF;

  IF NEW.status = 'ana depoda yok'
     AND NEW.site_id IS NOT NULL
     AND OLD.status IS DISTINCT FROM 'ana depoda yok' THEN
    -- Site yöneticisi: talebi satın almaya göndermesi gereken kişi.
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
    SELECT
      p.id,
      'Satın alım onayı gerekiyor',
      format(
        '%s — %s. Talebiniz ana depoda mevcut değil. Satın alımı onaylayın.',
        NEW.request_number,
        COALESCE(NEW.title, '')
      ),
      'ana_depoda_yok',
      'purchase_request',
      NEW.id,
      false
    FROM public.profiles p
    WHERE COALESCE(p.is_active, true) = true
      AND p.role::text = 'site_manager'
      AND (
        (p.site_id IS NOT NULL AND NEW.site_id = ANY (p.site_id))
        OR p.construction_site_id IS NOT DISTINCT FROM NEW.site_id
      );

    -- Şantiye depo yöneticisi de aynı "satın almaya gönder" aksiyonunu yapabilir.
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
    SELECT
      p.id,
      'Satın alım onayı gerekiyor',
      format(
        '%s — %s. Talep ana depoda mevcut değil. Satın alımı onaylayın.',
        NEW.request_number,
        COALESCE(NEW.title, '')
      ),
      'ana_depoda_yok',
      'purchase_request',
      NEW.id,
      false
    FROM public.profiles p
    WHERE COALESCE(p.is_active, true) = true
      AND p.role::text = 'santiye_depo_yonetici'
      AND (
        (p.site_id IS NOT NULL AND NEW.site_id = ANY (p.site_id))
        OR p.construction_site_id IS NOT DISTINCT FROM NEW.site_id
      );
  ELSIF NEW.status = 'depoda mevcut değil'
        AND NEW.site_id IS NOT NULL
        AND NOT (OLD.status IN ('ana depoda yok', 'depoda mevcut değil')) THEN
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
    SELECT
      p.id,
      'Onay bekleyen talep',
      format('%s — %s. Talep durumu: %s. Site yöneticisi onayı bekleniyor.', NEW.request_number, NEW.title, NEW.status),
      'pending_site_approval',
      'purchase_request',
      NEW.id,
      false
    FROM public.profiles p
    WHERE COALESCE(p.is_active, true) = true
      AND p.role::text = 'site_manager'
      AND (
        (p.site_id IS NOT NULL AND NEW.site_id = ANY (p.site_id))
        OR p.construction_site_id IS NOT DISTINCT FROM NEW.site_id
      );

    -- Şantiye depo yöneticisi: talebi satın almaya göndermesi gereken kişi,
    -- bu durumdan site_manager ile aynı anda haberdar olmalı.
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
    SELECT
      p.id,
      'Satın almaya gönderilmesi gerekiyor',
      format(
        '%s — %s. Ana depoda mevcut değil. Talebi satın almaya göndermeniz bekleniyor.',
        NEW.request_number,
        COALESCE(NEW.title, '')
      ),
      'pending_site_approval',
      'purchase_request',
      NEW.id,
      false
    FROM public.profiles p
    WHERE COALESCE(p.is_active, true) = true
      AND p.role::text = 'santiye_depo_yonetici'
      AND (
        (p.site_id IS NOT NULL AND NEW.site_id = ANY (p.site_id))
        OR p.construction_site_id IS NOT DISTINCT FROM NEW.site_id
      );
  END IF;

  IF NEW.status = 'satın almaya gönderildi'
     AND OLD.status IS DISTINCT FROM 'satın almaya gönderildi' THEN
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id, is_read)
    SELECT
      p.id,
      'Satın almaya gönderildi',
      format('%s — %s. Talep satın alma birimine iletildi.', NEW.request_number, COALESCE(NEW.title, '')),
      'sent_to_procurement',
      'purchase_request',
      NEW.id,
      false
    FROM public.profiles p
    WHERE COALESCE(p.is_active, true) = true
      AND p.role::text = 'purchasing_officer'
      AND p.id IS DISTINCT FROM NEW.requested_by
      AND (
        NEW.site_id IS NULL
        OR (p.site_id IS NOT NULL AND NEW.site_id = ANY (p.site_id))
        OR p.construction_site_id IS NOT DISTINCT FROM NEW.site_id
      );
  END IF;

  RETURN NEW;
END;
$function$;
