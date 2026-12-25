-- =====================================================================
-- 0014_admin_full_suite.sql
-- 1) إصلاح دائم لصلاحيات قراءة user_roles و profiles للإدارة
-- 2) تطوير الأقسام (bg_color) والمتاجر (image_url, working_hours, menu_sections)
-- 3) تطوير المنتجات (original_price, discount_percent, section_name)
-- 4) ساعات المناوبة للصيدليات (duty_hours)
-- 5) جدول الإشعارات العامة وإشعارات التحديث (app_broadcasts) + Realtime
-- 6) مخازن الصور (stores, app-assets) مع سياسات Storage
-- 7) دوال الإدارة المساعدة (admin_list_admins, admin_get_store_staff, admin_remove_store_staff_by_id)
-- آمن للتشغيل أكثر من مرة (idempotent) مع كامل سياسات RLS و GRANT.
-- =====================================================================

BEGIN;

-- ---------- 1) صلاحيات قراءة user_roles و profiles للإدارة ----------
GRANT SELECT ON public.user_roles TO authenticated;
GRANT SELECT ON public.profiles TO authenticated;

DROP POLICY IF EXISTS user_roles_select ON public.user_roles;
CREATE POLICY user_roles_select
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

-- ---------- 2) أعمدة الأقسام والمتاجر والمنتجات والصيدليات ----------
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS icon text,
  ADD COLUMN IF NOT EXISTS bg_color text;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS working_hours text,
  ADD COLUMN IF NOT EXISTS menu_sections text[] NOT NULL DEFAULT ARRAY[]::text[];

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS original_price numeric(10,2),
  ADD COLUMN IF NOT EXISTS discount_percent numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS section_name text;

ALTER TABLE public.pharmacies
  ADD COLUMN IF NOT EXISTS duty_hours text NOT NULL DEFAULT '9:30 م - 3:30 ص';

-- ---------- 3) جدول الإشعارات العامة وإشعارات تحديث التطبيق ----------
CREATE TABLE IF NOT EXISTS public.app_broadcasts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_audience text NOT NULL DEFAULT 'all'
    CHECK (target_audience IN ('all', 'customer', 'driver', 'store_manager')),
  kind            text NOT NULL DEFAULT 'general'
    CHECK (kind IN ('general', 'app_update')),
  title           text NOT NULL,
  body            text NOT NULL DEFAULT '',
  created_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_broadcasts_created_idx
  ON public.app_broadcasts (created_at DESC);

ALTER TABLE public.app_broadcasts ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.app_broadcasts TO anon, authenticated;
GRANT INSERT, DELETE ON public.app_broadcasts TO authenticated;

DROP POLICY IF EXISTS app_broadcasts_read ON public.app_broadcasts;
CREATE POLICY app_broadcasts_read
  ON public.app_broadcasts
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS app_broadcasts_admin_write ON public.app_broadcasts;
CREATE POLICY app_broadcasts_admin_write
  ON public.app_broadcasts
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'app_broadcasts'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.app_broadcasts;
    END IF;
  END IF;
END $$;

-- ---------- 4) مخازن الصور (stores + app-assets) ----------
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('stores', 'stores', true),
  ('app-assets', 'app-assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS stores_bucket_public_read ON storage.objects;
CREATE POLICY stores_bucket_public_read
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'stores');

DROP POLICY IF EXISTS stores_bucket_admin_write ON storage.objects;
CREATE POLICY stores_bucket_admin_write
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (bucket_id = 'stores' AND public.is_admin())
  WITH CHECK (bucket_id = 'stores' AND public.is_admin());

DROP POLICY IF EXISTS app_assets_public_read ON storage.objects;
CREATE POLICY app_assets_public_read
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'app-assets');

DROP POLICY IF EXISTS app_assets_admin_write ON storage.objects;
CREATE POLICY app_assets_admin_write
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (bucket_id = 'app-assets' AND public.is_admin())
  WITH CHECK (bucket_id = 'app-assets' AND public.is_admin());

-- ---------- 5) دوال الإدارة المساعدة ----------

-- جلب قائمة المدراء والمدراء العامين
CREATE OR REPLACE FUNCTION public.admin_list_admins()
RETURNS TABLE (
  id uuid,
  full_name text,
  phone text,
  is_super boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    coalesce(p.full_name, '') AS full_name,
    coalesce(p.phone, '') AS phone,
    bool_or(ur.role = 'super_admin'::public.app_role) AS is_super
  FROM public.profiles p
  JOIN public.user_roles ur ON ur.user_id = p.id
  WHERE ur.role IN ('admin'::public.app_role, 'super_admin'::public.app_role)
  GROUP BY p.id, p.full_name, p.phone
  ORDER BY bool_or(ur.role = 'super_admin'::public.app_role) DESC, p.full_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_admins() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_admins() TO authenticated;

-- جلب قائمة مسؤولي متجر معيّن
CREATE OR REPLACE FUNCTION public.admin_get_store_staff(p_store uuid)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  phone text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;

  RETURN QUERY
  SELECT
    ss.user_id,
    coalesce(p.full_name, '') AS full_name,
    coalesce(p.phone, '') AS phone
  FROM public.store_staff ss
  JOIN public.profiles p ON p.id = ss.user_id
  WHERE ss.store_id = p_store
  ORDER BY ss.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_store_staff(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_store_staff(uuid) TO authenticated;

-- إزالة مسؤول متجر بالمعرّف
CREATE OR REPLACE FUNCTION public.admin_remove_store_staff_by_id(
  p_store uuid,
  p_user uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;

  DELETE FROM public.store_staff
  WHERE store_id = p_store AND user_id = p_user;

  IF NOT EXISTS (SELECT 1 FROM public.store_staff WHERE user_id = p_user) THEN
    DELETE FROM public.user_roles
    WHERE user_id = p_user AND role = 'store_manager'::public.app_role;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_store_staff_by_id(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_store_staff_by_id(uuid, uuid) TO authenticated;

COMMIT;
