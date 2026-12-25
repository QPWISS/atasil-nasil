-- =====================================================================
-- 0022_v19_services_and_reset.sql
-- تحديث v19:
-- 1) الأقسام المباشرة والخدمات للمدير العام (categories.direct_store_id + stores.is_direct_category)
--    مع دالة super_admin_toggle_direct_category لتفعيل أي قسم وإضافة خدمات/منتجات ومسؤولين عليه
-- 2) نظام السماح بإعادة تعيين كلمة السر ذاتياً عبر إذن مؤقت من الإدارة (password_reset_approvals)
--    ودوال: admin_allow_password_reset / admin_revoke_password_reset / admin_list_password_reset_approvals
--    و: check_password_reset_allowed / complete_password_reset_by_phone
-- 3) دوال بحث المستخدمين وحظرهم بشكل موحّد ومضمون (admin_search_users / admin_set_user_blocked)
-- آمن للتشغيل أكثر من مرة (idempotent).
-- =====================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- =====================================================================
-- 1) الأقسام المباشرة والخدمات (مثال: خدمات / تعبئة كهرباء / رصيد سيرياتيل و MTN)
-- =====================================================================
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS is_direct_category boolean NOT NULL DEFAULT false;

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS direct_store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.super_admin_toggle_direct_category(
  p_category_id uuid,
  p_enable boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat public.categories%rowtype;
  v_store_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'هذه الميزة مخصصة للمدير العام فقط.';
  END IF;

  SELECT * INTO v_cat FROM public.categories WHERE id = p_category_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'القسم غير موجود.';
  END IF;

  IF COALESCE(p_enable, false) THEN
    IF v_cat.direct_store_id IS NOT NULL THEN
      UPDATE public.stores
      SET name = v_cat.name,
          category_id = v_cat.id,
          is_direct_category = true,
          is_active = true,
          is_open = true,
          min_order = 0
      WHERE id = v_cat.direct_store_id
      RETURNING id INTO v_store_id;
    END IF;

    IF v_store_id IS NULL THEN
      INSERT INTO public.stores (
        category_id, name, description, delivery_fee, min_order,
        is_open, is_active, sort, is_direct_category
      ) VALUES (
        v_cat.id, v_cat.name, 'خدمات ومنتجات قسم ' || v_cat.name,
        0, 0, true, true, 0, true
      )
      RETURNING id INTO v_store_id;

      UPDATE public.categories
      SET direct_store_id = v_store_id
      WHERE id = v_cat.id;
    END IF;

    RETURN v_store_id;
  ELSE
    IF v_cat.direct_store_id IS NOT NULL THEN
      UPDATE public.stores
      SET is_active = false,
          is_open = false
      WHERE id = v_cat.direct_store_id;

      UPDATE public.categories
      SET direct_store_id = NULL
      WHERE id = v_cat.id;
    END IF;
    RETURN NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.super_admin_toggle_direct_category(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_toggle_direct_category(uuid, boolean) TO authenticated;

-- مزامنة اسم المتجر الخلفي تلقائياً عند تعديل اسم القسم
CREATE OR REPLACE FUNCTION public.sync_direct_category_store_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.direct_store_id IS NOT NULL AND NEW.name IS DISTINCT FROM OLD.name THEN
    UPDATE public.stores
    SET name = NEW.name
    WHERE id = NEW.direct_store_id AND is_direct_category = true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_direct_category_store_name ON public.categories;
CREATE TRIGGER trg_sync_direct_category_store_name
  AFTER UPDATE OF name ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_direct_category_store_name();

-- =====================================================================
-- 2) دالة مساعدة لتوحيد مقارنة أرقام الهواتف
-- =====================================================================
CREATE OR REPLACE FUNCTION public.phone_digits_key(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_d text;
BEGIN
  v_d := regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g');
  IF left(v_d, 2) = '00' THEN
    v_d := substr(v_d, 3);
  END IF;
  IF left(v_d, 3) = '963' AND length(v_d) >= 12 THEN
    v_d := '0' || substr(v_d, 4);
  END IF;
  IF length(v_d) = 9 AND left(v_d, 1) = '9' THEN
    v_d := '0' || v_d;
  END IF;
  RETURN v_d;
END;
$$;

-- =====================================================================
-- 3) نظام السماح بإعادة تعيين كلمة السر ذاتياً بإذن الإدارة
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.password_reset_approvals (
  user_id     uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  phone       text NOT NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL DEFAULT (now() + interval '60 minutes'),
  used_at     timestamptz
);

ALTER TABLE public.password_reset_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_reset_approvals FROM public, anon, authenticated;

-- السماح لرقم هاتف معيّن بتعيين كلمة سر جديدة (من لوحة الإدارة)
CREATE OR REPLACE FUNCTION public.admin_allow_password_reset(
  p_phone text,
  p_minutes int DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_key text := public.phone_digits_key(p_phone);
  v_user public.profiles%rowtype;
  v_mins int := GREATEST(5, LEAST(COALESCE(p_minutes, 60), 1440));
  v_exp timestamptz := now() + make_interval(mins => v_mins);
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'هذه العملية مخصصة للإدارة فقط.';
  END IF;

  IF length(v_key) < 8 THEN
    RAISE EXCEPTION 'أدخل رقم هاتف صحيحاً.';
  END IF;

  SELECT * INTO v_user
  FROM public.profiles
  WHERE public.phone_digits_key(phone) = v_key
     OR (length(v_key) >= 9 AND right(public.phone_digits_key(phone), 9) = right(v_key, 9))
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  IF public.has_role(v_user.id, 'super_admin') AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'لا يمكن تفعيل إعادة تعيين كلمة سر المدير العام إلا من المدير العام نفسه.';
  END IF;

  INSERT INTO public.password_reset_approvals (user_id, phone, approved_by, approved_at, expires_at, used_at)
  VALUES (v_user.id, COALESCE(v_user.phone, v_key), v_uid, now(), v_exp, NULL)
  ON CONFLICT (user_id) DO UPDATE
  SET phone = EXCLUDED.phone,
      approved_by = EXCLUDED.approved_by,
      approved_at = now(),
      expires_at = EXCLUDED.expires_at,
      used_at = NULL;

  RETURN jsonb_build_object(
    'user_id', v_user.id,
    'full_name', COALESCE(v_user.full_name, ''),
    'phone', COALESCE(v_user.phone, ''),
    'expires_at', v_exp
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_allow_password_reset(text, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_allow_password_reset(text, int) TO authenticated;

-- إلغاء إذن إعادة تعيين كلمة السر
CREATE OR REPLACE FUNCTION public.admin_revoke_password_reset(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك.';
  END IF;
  DELETE FROM public.password_reset_approvals WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_password_reset(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_password_reset(uuid) TO authenticated;

-- عرض قائمة الأذونات النشطة حالياً
CREATE OR REPLACE FUNCTION public.admin_list_password_reset_approvals()
RETURNS TABLE (
  user_id uuid,
  full_name text,
  phone text,
  approved_at timestamptz,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك.';
  END IF;

  RETURN QUERY
  SELECT a.user_id,
         COALESCE(p.full_name, ''),
         COALESCE(p.phone, a.phone),
         a.approved_at,
         a.expires_at
  FROM public.password_reset_approvals a
  JOIN public.profiles p ON p.id = a.user_id
  WHERE a.used_at IS NULL
    AND a.expires_at > now()
  ORDER BY a.approved_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_password_reset_approvals() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_password_reset_approvals() TO authenticated;

-- فحص هل الرقم لديه إذن نشط لتعيين كلمة سر جديدة (متاح للزائر في شاشة الدخول)
CREATE OR REPLACE FUNCTION public.check_password_reset_allowed(p_phone text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := public.phone_digits_key(p_phone);
BEGIN
  IF length(v_key) < 8 THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.password_reset_approvals a
    JOIN public.profiles p ON p.id = a.user_id
    WHERE a.used_at IS NULL
      AND a.expires_at > now()
      AND (
        public.phone_digits_key(p.phone) = v_key
        OR (length(v_key) >= 9 AND right(public.phone_digits_key(p.phone), 9) = right(v_key, 9))
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_password_reset_allowed(text) FROM public;
GRANT EXECUTE ON FUNCTION public.check_password_reset_allowed(text) TO anon, authenticated;

-- إتمام تعيين كلمة السر الجديدة بواسطة المستخدم نفسه بعد موافقة الإدارة
CREATE OR REPLACE FUNCTION public.complete_password_reset_by_phone(
  p_phone text,
  p_new_password text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, auth
AS $$
DECLARE
  v_key text := public.phone_digits_key(p_phone);
  v_approval public.password_reset_approvals%rowtype;
  v_pw text := COALESCE(p_new_password, '');
BEGIN
  IF length(v_key) < 8 THEN
    RAISE EXCEPTION 'أدخل رقم هاتف صحيحاً.';
  END IF;

  IF length(v_pw) < 6 THEN
    RAISE EXCEPTION 'كلمة السر الجديدة يجب أن تكون 6 أحرف أو أرقام على الأقل.';
  END IF;

  IF length(v_pw) > 72 THEN
    RAISE EXCEPTION 'كلمة السر طويلة جداً.';
  END IF;

  SELECT a.* INTO v_approval
  FROM public.password_reset_approvals a
  JOIN public.profiles p ON p.id = a.user_id
  WHERE a.used_at IS NULL
    AND a.expires_at > now()
    AND (
      public.phone_digits_key(p.phone) = v_key
      OR (length(v_key) >= 9 AND right(public.phone_digits_key(p.phone), 9) = right(v_key, 9))
    )
  ORDER BY a.approved_at DESC
  LIMIT 1
  FOR UPDATE OF a;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'لم يتم تفعيل إذن إعادة تعيين كلمة السر لهذا الرقم بعد، أو انتهت صلاحية الإذن. تواصل مع الإدارة عبر واتساب أولاً.';
  END IF;

  UPDATE auth.users
  SET encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')),
      updated_at = now()
  WHERE id = v_approval.user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الحساب غير موجود في نظام المصادقة.';
  END IF;

  UPDATE public.password_reset_approvals
  SET used_at = now()
  WHERE user_id = v_approval.user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_password_reset_by_phone(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.complete_password_reset_by_phone(text, text) TO anon, authenticated;

-- =====================================================================
-- 4) دوال بحث المستخدمين والحظر الموحّدة للإدارة
-- =====================================================================
CREATE OR REPLACE FUNCTION public.admin_search_users(p_query text DEFAULT '')
RETURNS TABLE (
  id uuid,
  full_name text,
  phone text,
  blocked boolean,
  created_at timestamptz,
  roles text[],
  reset_allowed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q text := trim(COALESCE(p_query, ''));
  v_digits text := public.phone_digits_key(v_q);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك.';
  END IF;

  RETURN QUERY
  SELECT p.id,
         COALESCE(p.full_name, ''),
         COALESCE(p.phone, ''),
         COALESCE(p.blocked, false),
         p.created_at,
         COALESCE(
           (SELECT array_agg(r.role::text ORDER BY r.role::text) FROM public.user_roles r WHERE r.user_id = p.id),
           ARRAY[]::text[]
         ) AS roles,
         EXISTS (
           SELECT 1 FROM public.password_reset_approvals a
           WHERE a.user_id = p.id AND a.used_at IS NULL AND a.expires_at > now()
         ) AS reset_allowed
  FROM public.profiles p
  WHERE v_q = ''
     OR p.full_name ILIKE '%' || v_q || '%'
     OR p.phone ILIKE '%' || v_q || '%'
     OR (length(v_digits) >= 4 AND public.phone_digits_key(p.phone) LIKE '%' || v_digits || '%')
  ORDER BY p.created_at DESC
  LIMIT 50;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_users(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_users(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(
  p_user_id uuid,
  p_blocked boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك.';
  END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'لا يمكنك حظر حسابك الشخصي.';
  END IF;

  IF public.has_role(p_user_id, 'super_admin') THEN
    RAISE EXCEPTION 'لا يمكن حظر حساب المدير العام.';
  END IF;

  IF public.has_role(p_user_id, 'admin') AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'حظر المدير مخصص للمدير العام فقط.';
  END IF;

  UPDATE public.profiles
  SET blocked = COALESCE(p_blocked, false)
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'المستخدم غير موجود.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_blocked(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_blocked(uuid, boolean) TO authenticated;

COMMIT;
