-- =====================================================================
-- 0012_super_admin_guard.sql
-- حماية صلاحيات وحساب المدير العام (super_admin) على مستوى قاعدة البيانات.
-- متوافق مع جدول public.user_roles وجدول public.profiles.
-- آمن للتشغيل أكثر من مرة (idempotent).
-- =====================================================================

BEGIN;

-- 1) حماية جدول الأدوار public.user_roles
CREATE OR REPLACE FUNCTION public.protect_super_admin_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'super_admin' THEN
      RAISE EXCEPTION 'لا يمكن سحب صلاحية المدير العام (super_admin).';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.role = 'super_admin' AND NEW.role IS DISTINCT FROM 'super_admin' THEN
      RAISE EXCEPTION 'لا يمكن تعديل أو تخفيض صلاحية المدير العام (super_admin).';
    END IF;
    IF NEW.role = 'super_admin' AND OLD.role IS DISTINCT FROM 'super_admin'
       AND auth.uid() IS NOT NULL AND NOT public.is_super_admin(auth.uid()) THEN
      RAISE EXCEPTION 'فقط المدير العام يمكنه منح صلاحية super_admin.';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'super_admin'
       AND auth.uid() IS NOT NULL AND NOT public.is_super_admin(auth.uid()) THEN
      RAISE EXCEPTION 'فقط المدير العام يمكنه منح صلاحية super_admin.';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_super_admin_role ON public.user_roles;
CREATE TRIGGER trg_protect_super_admin_role
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin_role();

-- 2) حماية حساب المدير العام في public.profiles من الحذف أو الحظر
CREATE OR REPLACE FUNCTION public.protect_super_admin_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF public.is_super_admin(OLD.id) THEN
      RAISE EXCEPTION 'لا يمكن حذف حساب المدير العام (super_admin).';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF public.is_super_admin(OLD.id) AND NEW.blocked = true AND COALESCE(OLD.blocked, false) = false THEN
      RAISE EXCEPTION 'لا يمكن حظر حساب المدير العام (super_admin).';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_super_admin_profile ON public.profiles;
CREATE TRIGGER trg_protect_super_admin_profile
  BEFORE UPDATE OR DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin_profile();

COMMIT;
