-- =====================================================================
-- 0018_v9_syp_only_and_store_upgrade.sql
-- 1) تثبيت العملة بالليرة السورية فقط (ل.س) في إعدادات التطبيق
-- 2) إضافة عمود لافتة العرض الخاص لكل متجر (offer_text)
-- 3) دالة آمنة لمدير المتجر لتحديث الأقسام الداخلية والدوام والعرض الخاص لمتجره فقط
-- آمن للتشغيل أكثر من مرة (idempotent) مع كامل سياسات الحماية و GRANT.
-- =====================================================================

BEGIN;

-- 1) تثبيت العملة بالليرة السورية فقط
INSERT INTO public.app_settings (key, value, audience)
VALUES
  ('currency_label', '"ل.س"'::jsonb, 'public'),
  ('display_currency', '"SYP"'::jsonb, 'public')
ON CONFLICT (key) DO UPDATE
SET value = EXCLUDED.value,
    audience = 'public';

-- 2) عمود العرض الخاص لكل متجر
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS offer_text text;

-- 3) دالة آمنة لتعديل إعدادات المتجر التشغيلية من قِبل مدير المتجر أو الإدارة
CREATE OR REPLACE FUNCTION public.update_store_profile_by_staff(
  p_store_id uuid,
  p_working_hours text DEFAULT NULL,
  p_menu_sections text[] DEFAULT NULL,
  p_offer_text text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  v_allowed := public.is_admin() OR EXISTS (
    SELECT 1 FROM public.store_staff
    WHERE store_id = p_store_id AND user_id = v_uid
  );

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'لا تملك صلاحية تعديل إعدادات هذا المتجر.';
  END IF;

  UPDATE public.stores
  SET working_hours = NULLIF(left(trim(COALESCE(p_working_hours, '')), 120), ''),
      menu_sections = COALESCE(p_menu_sections, menu_sections),
      offer_text = NULLIF(left(trim(COALESCE(p_offer_text, '')), 240), '')
  WHERE id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'المتجر غير موجود.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_profile_by_staff(uuid, text, text[], text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_store_profile_by_staff(uuid, text, text[], text) TO authenticated;

COMMIT;
