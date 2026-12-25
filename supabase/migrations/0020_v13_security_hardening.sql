-- =====================================================================
-- 0020_v13_security_hardening.sql
-- إغلاق شامل لجميع ثغرات الصلاحيات و RLS في قاعدة البيانات:
-- 1) الصيدليات المناوبة وجدولها (pharmacies, pharmacy_schedules): قراءة للجميع، تعديل للمدير العام (super_admin) فقط
-- 2) الإعلانات (ads): تعديل للإدارة فقط
-- 3) الشكاوى والدعم (tickets): خصوصية تامة (صاحب الشكوى والإدارة فقط)
-- 4) المدفوعات وشام كاش (order_payments + submit_order_payment + admin_review_payment):
--    منع التعديل المباشر من المتصفح، وحصر القراءة والمراجعة بأصحاب الصلاحية فقط
-- 5) محفظة السائقين ووردياتهم (driver_ledger, driver_shifts + الدوال):
--    منع الإدخال/التعديل المباشر، التحقق من السعر الحقيقي من السيرفر، وحصر التسوية بالإدارة فقط
-- 6) الطلبات (orders): السائق يرى طلباته المُعيّنة له فقط (إلغاء شرط السحب التلقائي القديم)
-- 7) سجل التدقيق (audit_logs): قراءة للمدير العام فقط، ومنع الحذف أو التعديل
-- 8) سحب صلاحية الاستدعاء من public و anon على جميع دوال RPC الحساسة
-- آمن للتشغيل أكثر من مرة (idempotent).
-- =====================================================================

BEGIN;

-- =====================================================================
-- 1) الصيدليات المناوبة وجدولها — التعديل للمدير العام (super_admin) فقط
-- =====================================================================
ALTER TABLE public.pharmacies ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.pharmacies TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.pharmacies TO authenticated;

DROP POLICY IF EXISTS "pharmacies_select_all" ON public.pharmacies;
CREATE POLICY "pharmacies_select_all"
  ON public.pharmacies
  FOR SELECT
  TO anon, authenticated
  USING (is_active OR public.is_admin());

DROP POLICY IF EXISTS "pharmacies_write_auth" ON public.pharmacies;
DROP POLICY IF EXISTS "pharmacies_super_admin_write" ON public.pharmacies;
CREATE POLICY "pharmacies_super_admin_write"
  ON public.pharmacies
  FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DO $$
BEGIN
  IF to_regclass('public.pharmacy_schedules') IS NOT NULL THEN
    ALTER TABLE public.pharmacy_schedules ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.pharmacy_schedules TO anon, authenticated;
    GRANT INSERT, UPDATE, DELETE ON public.pharmacy_schedules TO authenticated;

    DROP POLICY IF EXISTS pharmacy_schedules_read ON public.pharmacy_schedules;
    CREATE POLICY pharmacy_schedules_read
      ON public.pharmacy_schedules
      FOR SELECT
      TO anon, authenticated
      USING (true);

    DROP POLICY IF EXISTS pharmacy_schedules_admin_write ON public.pharmacy_schedules;
    DROP POLICY IF EXISTS pharmacy_schedules_super_admin_write ON public.pharmacy_schedules;
    CREATE POLICY pharmacy_schedules_super_admin_write
      ON public.pharmacy_schedules
      FOR ALL
      TO authenticated
      USING (public.is_super_admin())
      WITH CHECK (public.is_super_admin());
  END IF;
END $$;

-- =====================================================================
-- 2) الإعلانات (ads) — التعديل للإدارة فقط
-- =====================================================================
ALTER TABLE public.ads ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.ads TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.ads TO authenticated;

DROP POLICY IF EXISTS "ads_select_all" ON public.ads;
CREATE POLICY "ads_select_all"
  ON public.ads
  FOR SELECT
  TO anon, authenticated
  USING (is_active OR public.is_admin());

DROP POLICY IF EXISTS "ads_write_auth" ON public.ads;
DROP POLICY IF EXISTS "ads_admin_write" ON public.ads;
CREATE POLICY "ads_admin_write"
  ON public.ads
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- =====================================================================
-- 3) الشكاوى والدعم (tickets) — صاحب الشكوى والإدارة فقط
-- =====================================================================
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tickets FROM public, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tickets TO authenticated;

DROP POLICY IF EXISTS "tickets_select_auth" ON public.tickets;
DROP POLICY IF EXISTS "tickets_select_own_or_admin" ON public.tickets;
CREATE POLICY "tickets_select_own_or_admin"
  ON public.tickets
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "tickets_insert_own" ON public.tickets;
CREATE POLICY "tickets_insert_own"
  ON public.tickets
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

DROP POLICY IF EXISTS "tickets_update_auth" ON public.tickets;
DROP POLICY IF EXISTS "tickets_update_admin" ON public.tickets;
CREATE POLICY "tickets_update_admin"
  ON public.tickets
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "tickets_delete_admin" ON public.tickets;
CREATE POLICY "tickets_delete_admin"
  ON public.tickets
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- =====================================================================
-- 4) مدفوعات شام كاش (order_payments + الدوال) — منع أي تعديل مباشر
-- =====================================================================
ALTER TABLE public.order_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_payments FROM public, anon, authenticated;
GRANT SELECT ON public.order_payments TO authenticated;

DROP POLICY IF EXISTS "order_payments_select_auth" ON public.order_payments;
DROP POLICY IF EXISTS "order_payments_write_auth" ON public.order_payments;
DROP POLICY IF EXISTS "order_payments_select_scoped" ON public.order_payments;

CREATE POLICY "order_payments_select_scoped"
  ON public.order_payments
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_payments.order_id
        AND (
          o.customer_id = auth.uid()
          OR o.driver_id = auth.uid()
          OR public.auth_is_staff_of(o.store_id)
        )
    )
  );

-- تشديد دالة إرسال/إعادة إرسال إثبات الدفع من الزبون
CREATE OR REPLACE FUNCTION public.submit_order_payment(
  p_order_id uuid,
  p_method text,
  p_proof_url text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_existing public.order_payments%rowtype;
  v_method text := lower(trim(COALESCE(NULLIF(p_method, ''), 'cash')));
  v_proof text := NULLIF(trim(COALESCE(p_proof_url, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  IF v_method NOT IN ('cash', 'shamcash') THEN
    RAISE EXCEPTION 'طريقة الدفع غير صالحة.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الطلب غير موجود.';
  END IF;

  IF v_order.customer_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'لا يمكنك تعديل دفع طلب لا يخصّك.';
  END IF;

  IF v_order.status IN ('delivered', 'cancelled', 'rejected') THEN
    RAISE EXCEPTION 'لا يمكن تعديل الدفع لطلب منتهٍ أو ملغى.';
  END IF;

  IF v_method = 'shamcash' AND v_proof IS NULL THEN
    RAISE EXCEPTION 'يرجى إرفاق صورة إشعار تحويل شام كاش.';
  END IF;

  SELECT * INTO v_existing FROM public.order_payments WHERE order_id = p_order_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.status = 'approved' AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'تم تأكيد دفع هذا الطلب مسبقاً ولا يمكن تغييره.';
    END IF;
    -- منع التحايل بتحويل طلب شام كاش مرفوض أو قيد المراجعة إلى كاش لتجاوز المراجعة
    IF v_existing.method = 'shamcash' AND v_method <> 'shamcash' AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'لا يمكن تغيير طريقة الدفع بعد اختيار شام كاش؛ أعد رفع صورة الإيصال.';
    END IF;
  END IF;

  INSERT INTO public.order_payments (order_id, method, proof_url, status, rejection_reason, updated_at)
  VALUES (
    p_order_id,
    v_method,
    CASE WHEN v_method = 'shamcash' THEN v_proof ELSE NULL END,
    CASE WHEN v_method = 'shamcash' THEN 'pending' ELSE 'approved' END,
    NULL,
    now()
  )
  ON CONFLICT (order_id) DO UPDATE
  SET method = excluded.method,
      proof_url = excluded.proof_url,
      status = excluded.status,
      rejection_reason = NULL,
      updated_at = now();
END;
$$;

-- قفل الدالة القديمة admin_review_payment بتوجيهها مباشرة إلى review_order_payment المحمية
CREATE OR REPLACE FUNCTION public.admin_review_payment(
  p_order_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.review_order_payment(p_order_id, p_status, NULL);
END;
$$;

-- سحب صلاحية الاستدعاء من public و anon على جميع دوال الدفع والتعيين والرفض
REVOKE ALL ON FUNCTION public.submit_order_payment(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_order_payment(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.review_order_payment(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.review_order_payment(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_review_payment(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_payment(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_store_shamcash(uuid, boolean, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_store_shamcash(uuid, boolean, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_assign_driver(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_driver(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.reject_order_with_reason(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.reject_order_with_reason(uuid, text) TO authenticated;

-- =====================================================================
-- 5) محفظة السائقين ووردياتهم (driver_ledger, driver_shifts + الدوال)
-- =====================================================================
ALTER TABLE public.driver_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_ledger FROM public, anon, authenticated;
GRANT SELECT ON public.driver_ledger TO authenticated;

DROP POLICY IF EXISTS "driver_ledger_select_auth" ON public.driver_ledger;
DROP POLICY IF EXISTS "driver_ledger_insert_auth" ON public.driver_ledger;
DROP POLICY IF EXISTS "driver_ledger_select_own_or_admin" ON public.driver_ledger;
DROP POLICY IF EXISTS "driver_ledger_select_scoped" ON public.driver_ledger;

CREATE POLICY "driver_ledger_select_scoped"
  ON public.driver_ledger
  FOR SELECT
  TO authenticated
  USING (driver_id = auth.uid() OR public.is_admin());

ALTER TABLE public.driver_shifts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_shifts FROM public, anon, authenticated;
GRANT SELECT ON public.driver_shifts TO authenticated;

DROP POLICY IF EXISTS "driver_shifts_select_auth" ON public.driver_shifts;
DROP POLICY IF EXISTS "driver_shifts_upsert_own" ON public.driver_shifts;
DROP POLICY IF EXISTS "driver_shifts_update_own" ON public.driver_shifts;
DROP POLICY IF EXISTS "driver_shifts_select_scoped" ON public.driver_shifts;

CREATE POLICY "driver_shifts_select_scoped"
  ON public.driver_shifts
  FOR SELECT
  TO authenticated
  USING (
    driver_id = auth.uid()
    OR public.is_admin()
    OR public.has_role(auth.uid(), 'store_manager')
    OR EXISTS (SELECT 1 FROM public.store_staff ss WHERE ss.user_id = auth.uid())
  );

-- تشديد بدء/إنهاء الوردية: للسائقين والإدارة فقط
CREATE OR REPLACE FUNCTION public.set_driver_shift(
  p_on boolean,
  p_name text DEFAULT '',
  p_phone text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  IF NOT (public.has_role(v_uid, 'driver') OR public.is_admin()) THEN
    RAISE EXCEPTION 'هذه العملية مخصصة للسائقين فقط.';
  END IF;

  INSERT INTO public.driver_shifts (driver_id, driver_name, driver_phone, is_online, updated_at)
  VALUES (v_uid, COALESCE(p_name, ''), COALESCE(p_phone, ''), COALESCE(p_on, false), now())
  ON CONFLICT (driver_id) DO UPDATE
  SET driver_name = excluded.driver_name,
      driver_phone = excluded.driver_phone,
      is_online = excluded.is_online,
      updated_at = now();
END;
$$;

-- تشديد تسجيل كاش التسليم: يقرأ المبلغ الحقيقي من الطلب على السيرفر ويتحقق من السائق والدفع
CREATE OR REPLACE FUNCTION public.record_driver_cash(
  p_order_id uuid,
  p_order_no integer,
  p_amount numeric,
  p_driver_name text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_is_sham_paid boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الطلب غير موجود.';
  END IF;

  IF v_order.driver_id IS NULL THEN
    RAISE EXCEPTION 'لا يوجد سائق مُعيّن على هذا الطلب.';
  END IF;

  IF v_order.driver_id <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'لا تملك صلاحية تسجيل كاش لهذا الطلب.';
  END IF;

  IF v_order.status <> 'delivered' THEN
    RAISE EXCEPTION 'لا يُسجّل الكاش إلا بعد تسليم الطلب.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.order_payments
    WHERE order_id = p_order_id
      AND method = 'shamcash'
      AND status = 'approved'
  ) INTO v_is_sham_paid;

  -- لا يُسجّل كاش بذمة السائق إذا كان الطلب مدفوعاً ومؤكداً عبر شام كاش
  IF v_is_sham_paid THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.driver_ledger
    WHERE order_id = p_order_id AND entry_type = 'delivery_cash'
  ) THEN
    RETURN;
  END IF;

  -- استخدام المبلغ الحقيقي من السيرفر (v_order.total) وليس المرسل من المتصفح
  INSERT INTO public.driver_ledger (driver_id, driver_name, order_id, order_no, amount, entry_type, note)
  VALUES (
    v_order.driver_id,
    COALESCE(NULLIF(trim(p_driver_name), ''), ''),
    v_order.id,
    v_order.order_no,
    v_order.total,
    'delivery_cash',
    'تحصيل كاش طلب #' || v_order.order_no
  );
END;
$$;

-- تشديد تسوية محفظة السائق: للإدارة فقط
CREATE OR REPLACE FUNCTION public.settle_driver_wallet(
  p_driver_id uuid,
  p_driver_name text,
  p_amount numeric,
  p_note text DEFAULT 'تسوية حساب'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'تسوية حسابات السائقين مخصصة للإدارة فقط.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'المبلغ لازم يكون أكبر من صفر.';
  END IF;

  INSERT INTO public.driver_ledger (driver_id, driver_name, amount, entry_type, note)
  VALUES (
    p_driver_id,
    COALESCE(p_driver_name, ''),
    -abs(p_amount),
    'settlement',
    COALESCE(NULLIF(trim(p_note), ''), 'تسوية حساب')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_driver_shift(boolean, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_driver_shift(boolean, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.record_driver_cash(uuid, integer, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_driver_cash(uuid, integer, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.settle_driver_wallet(uuid, text, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.settle_driver_wallet(uuid, text, numeric, text) TO authenticated;

-- =====================================================================
-- 6) تشديد قراءة الطلبات (orders_read): السائق يرى طلباته المُعيّنة فقط
-- =====================================================================
DROP POLICY IF EXISTS orders_read ON public.orders;
CREATE POLICY orders_read
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (
    customer_id = auth.uid()
    OR public.auth_is_admin()
    OR public.auth_is_staff_of(store_id)
    OR (public.auth_has_role('driver') AND driver_id = auth.uid())
  );

-- =====================================================================
-- 7) سجل التدقيق (audit_logs) — قراءة للمدير العام فقط، ومنع التعديل/الحذف
-- =====================================================================
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_logs FROM public, anon, authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

DROP POLICY IF EXISTS "audit_logs_select_authenticated" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_select_super_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_super_admin"
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "audit_logs_insert_authenticated" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_insert_staff" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_staff"
  ON public.audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (actor_id IS NULL OR actor_id = auth.uid())
    AND (
      public.is_admin()
      OR public.has_role(auth.uid(), 'driver')
      OR public.has_role(auth.uid(), 'store_manager')
      OR EXISTS (SELECT 1 FROM public.store_staff ss WHERE ss.user_id = auth.uid())
    )
  );

COMMIT;
