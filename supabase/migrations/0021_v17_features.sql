-- =====================================================================
-- 0021_v17_features.sql
-- تحديث v17 الشامل:
-- 1) لوحة الإعلانات المنزلقّة: ربط بالمتجر (store_id) + حصر التعديل بالمدير العام (super_admin) فقط
-- 2) خيارات وإضافات المنتجات (products.options jsonb) مع التحقق الكامل من السعر على السيرفر
-- 3) الفتح والإغلاق التلقائي للمتجر حسب ساعات الدوام (auto_schedule_enabled, open_time, close_time)
-- 4) خدمة التوصيل الخاص / اطلب أي شيء (custom_delivery_requests + دوال RPC المحمية)
-- 5) مؤشّر تأكيد استلام الكاش من السائق في محفظة السائقين (cash_confirmed + admin_confirm_driver_cash)
-- 6) حماية التكرار السريع للطلبات (cooldown) داخل place_order
-- آمن للتشغيل أكثر من مرة (idempotent) مع كامل سياسات RLS و GRANT.
-- =====================================================================

BEGIN;

-- =====================================================================
-- 1) الإعلانات (public.ads): ربط بالمتجر + حصر التعديل بالمدير العام فقط
-- =====================================================================
ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL;

ALTER TABLE public.ads ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.ads TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.ads TO authenticated;

DROP POLICY IF EXISTS "ads_select_all" ON public.ads;
CREATE POLICY "ads_select_all"
  ON public.ads
  FOR SELECT
  TO anon, authenticated
  USING (is_active OR public.is_super_admin());

DROP POLICY IF EXISTS "ads_write_auth" ON public.ads;
DROP POLICY IF EXISTS "ads_admin_write" ON public.ads;
DROP POLICY IF EXISTS "ads_super_admin_write" ON public.ads;
CREATE POLICY "ads_super_admin_write"
  ON public.ads
  FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- =====================================================================
-- 2) خيارات وإضافات المنتجات (products.options)
-- =====================================================================
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS options jsonb NOT NULL DEFAULT '[]'::jsonb;

-- =====================================================================
-- 3) الفتح والإغلاق التلقائي للمتجر حسب ساعات الدوام
-- =====================================================================
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS auto_schedule_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS open_time text,
  ADD COLUMN IF NOT EXISTS close_time text;

DROP FUNCTION IF EXISTS public.update_store_profile_by_staff(uuid, text, text[], text);
DROP FUNCTION IF EXISTS public.update_store_profile_by_staff(uuid, text, text[], text, boolean, text, text);

CREATE OR REPLACE FUNCTION public.update_store_profile_by_staff(
  p_store_id uuid,
  p_working_hours text DEFAULT NULL,
  p_menu_sections text[] DEFAULT NULL,
  p_offer_text text DEFAULT NULL,
  p_auto_schedule_enabled boolean DEFAULT NULL,
  p_open_time text DEFAULT NULL,
  p_close_time text DEFAULT NULL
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
    RAISE EXCEPTION 'لا تملك صلاحية تعديل بيانات هذا المتجر.';
  END IF;

  UPDATE public.stores
  SET working_hours = CASE WHEN p_working_hours IS NULL THEN working_hours ELSE NULLIF(left(trim(p_working_hours), 120), '') END,
      menu_sections = COALESCE(p_menu_sections, menu_sections),
      offer_text = CASE WHEN p_offer_text IS NULL THEN offer_text ELSE NULLIF(left(trim(p_offer_text), 240), '') END,
      auto_schedule_enabled = COALESCE(p_auto_schedule_enabled, auto_schedule_enabled),
      open_time = CASE WHEN p_auto_schedule_enabled IS NULL THEN open_time ELSE NULLIF(left(trim(COALESCE(p_open_time, '')), 5), '') END,
      close_time = CASE WHEN p_auto_schedule_enabled IS NULL THEN close_time ELSE NULLIF(left(trim(COALESCE(p_close_time, '')), 5), '') END
  WHERE id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'المتجر غير موجود.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_profile_by_staff(uuid, text, text[], text, boolean, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_store_profile_by_staff(uuid, text, text[], text, boolean, text, text) TO authenticated;

-- دالة مساعدة لفحص هل المتجر مفتوح حالياً حسب توقيت سوريا (Asia/Damascus)
CREATE OR REPLACE FUNCTION public.is_store_within_schedule(
  p_auto boolean,
  p_open text,
  p_close text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_now time;
  v_open time;
  v_close time;
BEGIN
  IF NOT COALESCE(p_auto, false) THEN
    RETURN true;
  END IF;
  IF p_open IS NULL OR p_close IS NULL OR p_open !~ '^\d{2}:\d{2}$' OR p_close !~ '^\d{2}:\d{2}$' THEN
    RETURN true;
  END IF;

  v_now := (now() AT TIME ZONE 'Asia/Damascus')::time;
  v_open := p_open::time;
  v_close := p_close::time;

  IF v_open = v_close THEN
    RETURN true;
  ELSIF v_open < v_close THEN
    RETURN v_now >= v_open AND v_now < v_close;
  ELSE
    -- دوام يمتد لما بعد منتصف الليل (مثال 18:00 حتى 02:00)
    RETURN v_now >= v_open OR v_now < v_close;
  END IF;
END;
$$;

-- =====================================================================
-- 4) ترقية place_order:
--    - التحقق من الجدول التلقائي للمتجر
--    - حماية التكرار السريع (20 ثانية بين طلبين مختلفين لنفس الزبون)
--    - حساب إضافات/خيارات المنتجات على السيرفر بدقة وأمان 100%
-- =====================================================================
DROP FUNCTION IF EXISTS public.place_order(uuid, uuid, jsonb, text, text, text);

CREATE OR REPLACE FUNCTION public.place_order(
  p_store uuid,
  p_address uuid,
  p_items jsonb,
  p_notes text DEFAULT NULL,
  p_location_note text DEFAULT NULL,
  p_client_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_store public.stores%rowtype;
  v_addr public.customer_addresses%rowtype;
  v_product public.products%rowtype;
  v_item jsonb;
  v_qty int;
  v_count int;
  v_order uuid;
  v_existing_id uuid;
  v_clean_key text;
  v_items_total numeric(10,2) := 0;
  v_delivery_fee numeric(10,2) := 0;
  v_pause_val jsonb;
  v_fee_val jsonb;
  v_final_addr_details text;
  v_opt jsonb;
  v_grp jsonb;
  v_ch jsonb;
  v_opt_extra numeric(10,2);
  v_opt_labels text[];
  v_item_name text;
  v_unit_price numeric(10,2);
  v_recent_exists boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  -- مفتاح عدم التكرار عند انقطاع الإنترنت
  v_clean_key := NULLIF(left(trim(COALESCE(p_client_key, '')), 80), '');
  IF v_clean_key IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.orders
    WHERE customer_id = v_uid AND client_request_id = v_clean_key
    LIMIT 1;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  -- حماية التكرار السريع (منع الإرسال العشوائي المتكرر خلال 20 ثانية)
  SELECT EXISTS (
    SELECT 1 FROM public.orders
    WHERE customer_id = v_uid
      AND created_at > now() - interval '20 seconds'
      AND (v_clean_key IS NULL OR client_request_id IS DISTINCT FROM v_clean_key)
  ) INTO v_recent_exists;
  IF v_recent_exists THEN
    RAISE EXCEPTION 'too_fast_order';
  END IF;

  SELECT value INTO v_pause_val FROM public.app_settings WHERE key = 'ordering_paused';
  IF v_pause_val IS NOT NULL AND COALESCE((v_pause_val->>'paused')::boolean, false) = true THEN
    RAISE EXCEPTION '%', COALESCE(NULLIF(trim(v_pause_val->>'message'), ''), 'خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR v_profile.blocked THEN RAISE EXCEPTION 'account_blocked'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = p_store AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'store_not_found'; END IF;
  IF NOT v_store.is_open OR NOT public.is_store_within_schedule(v_store.auto_schedule_enabled, v_store.open_time, v_store.close_time) THEN
    RAISE EXCEPTION 'store_closed';
  END IF;

  SELECT * INTO v_addr FROM public.customer_addresses WHERE id = p_address AND customer_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'address_required'; END IF;
  IF NOT public.in_service_area(v_addr.lat, v_addr.lng) THEN RAISE EXCEPTION 'out_of_service_area'; END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart';
  END IF;
  IF jsonb_array_length(p_items) > 40 THEN RAISE EXCEPTION 'cart_too_large'; END IF;

  SELECT count(*) INTO v_count FROM public.orders WHERE customer_id = v_uid AND status = 'pending';
  IF v_count >= 3 THEN RAISE EXCEPTION 'too_many_pending'; END IF;

  -- أجرة التوصيل الموحّدة من المدير العام
  SELECT value INTO v_fee_val FROM public.app_settings WHERE key = 'delivery_fee';
  IF v_fee_val IS NOT NULL AND jsonb_typeof(v_fee_val) = 'number' THEN
    v_delivery_fee := GREATEST(0, (v_fee_val::text)::numeric(10,2));
  ELSE
    v_delivery_fee := 0;
  END IF;

  v_final_addr_details := NULLIF(
    left(trim(COALESCE(NULLIF(trim(COALESCE(p_location_note, '')), ''), v_addr.details, '')), 300),
    ''
  );

  INSERT INTO public.orders (
    customer_id, store_id, customer_name, customer_phone, lat, lng,
    address_details, address_source, items_total, delivery_fee, total, notes,
    client_request_id
  ) VALUES (
    v_uid, p_store, COALESCE(v_profile.full_name, ''), COALESCE(v_profile.phone, ''),
    v_addr.lat, v_addr.lng, v_final_addr_details, v_addr.source,
    0, v_delivery_fee, 0,
    NULLIF(left(trim(COALESCE(p_notes, '')), 300), ''),
    v_clean_key
  ) RETURNING id INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_item->>'qty')::int, 0);
    IF v_qty < 1 OR v_qty > 50 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
    SELECT * INTO v_product FROM public.products
     WHERE id = (v_item->>'product_id')::uuid AND store_id = p_store AND is_available;
    IF NOT FOUND THEN RAISE EXCEPTION 'product_unavailable'; END IF;

    -- التحقق من خيارات وإضافات المنتج وحساب سعرها من السيرفر فقط
    v_opt_extra := 0;
    v_opt_labels := ARRAY[]::text[];
    IF jsonb_typeof(v_item->'options') = 'array' AND jsonb_typeof(v_product.options) = 'array' THEN
      FOR v_opt IN SELECT * FROM jsonb_array_elements(v_item->'options') LOOP
        FOR v_grp IN SELECT * FROM jsonb_array_elements(v_product.options) LOOP
          IF (v_grp->>'name') = (v_opt->>'group') AND jsonb_typeof(v_grp->'choices') = 'array' THEN
            FOR v_ch IN SELECT * FROM jsonb_array_elements(v_grp->'choices') LOOP
              IF (v_ch->>'label') = (v_opt->>'label') THEN
                v_opt_extra := v_opt_extra + GREATEST(0, COALESCE((v_ch->>'price_delta')::numeric(10,2), 0));
                v_opt_labels := array_append(v_opt_labels, v_ch->>'label');
              END IF;
            END LOOP;
          END IF;
        END LOOP;
      END LOOP;
    END IF;

    v_unit_price := v_product.price + v_opt_extra;
    v_item_name := CASE
      WHEN array_length(v_opt_labels, 1) > 0
      THEN left(v_product.name || ' (' || array_to_string(v_opt_labels, '، ') || ')', 180)
      ELSE v_product.name
    END;

    INSERT INTO public.order_items (order_id, product_id, name, price, qty)
    VALUES (v_order, v_product.id, v_item_name, v_unit_price, v_qty);

    v_items_total := v_items_total + v_unit_price * v_qty;
  END LOOP;

  IF v_items_total < v_store.min_order THEN RAISE EXCEPTION 'below_min_order'; END IF;

  UPDATE public.orders
     SET items_total = v_items_total, total = v_items_total + v_delivery_fee
   WHERE id = v_order;

  INSERT INTO public.order_events (order_id, status, by_user) VALUES (v_order, 'pending', v_uid);
  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.place_order(uuid, uuid, jsonb, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, jsonb, text, text, text) TO authenticated;

-- =====================================================================
-- 5) خدمة التوصيل الخاص / اطلب أي شيء (custom_delivery_requests)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.custom_delivery_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_no     integer GENERATED ALWAYS AS IDENTITY,
  customer_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  customer_name  text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  pickup_place   text NOT NULL,
  dropoff_place  text NOT NULL,
  details        text NOT NULL,
  notes          text,
  delivery_fee   numeric(10,2) NOT NULL DEFAULT 0,
  status         text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','accepted','on_the_way','delivered','cancelled','rejected')),
  driver_id      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_note     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS custom_delivery_created_idx
  ON public.custom_delivery_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS custom_delivery_customer_idx
  ON public.custom_delivery_requests (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS custom_delivery_driver_idx
  ON public.custom_delivery_requests (driver_id, status);

ALTER TABLE public.custom_delivery_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.custom_delivery_requests FROM public, anon, authenticated;
GRANT SELECT ON public.custom_delivery_requests TO authenticated;

DROP POLICY IF EXISTS custom_delivery_select_scoped ON public.custom_delivery_requests;
CREATE POLICY custom_delivery_select_scoped
  ON public.custom_delivery_requests
  FOR SELECT
  TO authenticated
  USING (
    customer_id = auth.uid()
    OR public.is_admin()
    OR (public.has_role(auth.uid(), 'driver') AND driver_id = auth.uid())
  );

CREATE OR REPLACE FUNCTION public.create_custom_delivery(
  p_pickup text,
  p_dropoff text,
  p_details text,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_pause_val jsonb;
  v_fee_val jsonb;
  v_fee numeric(10,2) := 0;
  v_pending_count int;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  SELECT value INTO v_pause_val FROM public.app_settings WHERE key = 'ordering_paused';
  IF v_pause_val IS NOT NULL AND COALESCE((v_pause_val->>'paused')::boolean, false) = true THEN
    RAISE EXCEPTION '%', COALESCE(NULLIF(trim(v_pause_val->>'message'), ''), 'خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR v_profile.blocked THEN RAISE EXCEPTION 'account_blocked'; END IF;

  IF trim(COALESCE(p_pickup, '')) = '' OR trim(COALESCE(p_dropoff, '')) = '' OR trim(COALESCE(p_details, '')) = '' THEN
    RAISE EXCEPTION 'يرجى تعبئة مكان الاستلام ومكان التسليم وتفاصيل الغرض.';
  END IF;

  SELECT count(*) INTO v_pending_count
  FROM public.custom_delivery_requests
  WHERE customer_id = v_uid AND status = 'pending';
  IF v_pending_count >= 3 THEN
    RAISE EXCEPTION 'لديك 3 طلبات توصيل خاص قيد الانتظار. انتظر معالجتها أولاً.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.custom_delivery_requests
    WHERE customer_id = v_uid AND created_at > now() - interval '20 seconds'
  ) THEN
    RAISE EXCEPTION 'too_fast_order';
  END IF;

  SELECT value INTO v_fee_val FROM public.app_settings WHERE key = 'delivery_fee';
  IF v_fee_val IS NOT NULL AND jsonb_typeof(v_fee_val) = 'number' THEN
    v_fee := GREATEST(0, (v_fee_val::text)::numeric(10,2));
  END IF;

  INSERT INTO public.custom_delivery_requests (
    customer_id, customer_name, customer_phone,
    pickup_place, dropoff_place, details, notes, delivery_fee
  ) VALUES (
    v_uid,
    COALESCE(v_profile.full_name, ''),
    COALESCE(v_profile.phone, ''),
    left(trim(p_pickup), 200),
    left(trim(p_dropoff), 200),
    left(trim(p_details), 400),
    NULLIF(left(trim(COALESCE(p_notes, '')), 250), ''),
    v_fee
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_custom_delivery(text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_custom_delivery(text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_custom_delivery(
  p_id uuid,
  p_status text DEFAULT NULL,
  p_driver_id uuid DEFAULT NULL,
  p_fee numeric DEFAULT NULL,
  p_admin_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.custom_delivery_requests%rowtype;
  v_is_admin boolean := public.is_admin();
  v_is_driver boolean := public.has_role(v_uid, 'driver');
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  SELECT * INTO v_req FROM public.custom_delivery_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'الطلب غير موجود.'; END IF;

  IF p_status IS NOT NULL AND p_status NOT IN ('pending','accepted','on_the_way','delivered','cancelled','rejected') THEN
    RAISE EXCEPTION 'حالة غير صالحة.';
  END IF;

  IF v_is_admin THEN
    UPDATE public.custom_delivery_requests
    SET status = COALESCE(p_status, status),
        driver_id = COALESCE(p_driver_id, driver_id),
        delivery_fee = CASE WHEN p_fee IS NOT NULL AND p_fee >= 0 THEN p_fee ELSE delivery_fee END,
        admin_note = CASE WHEN p_admin_note IS NOT NULL THEN NULLIF(left(trim(p_admin_note), 250), '') ELSE admin_note END,
        updated_at = now()
    WHERE id = p_id;
  ELSIF v_is_driver AND v_req.driver_id = v_uid
    AND (
      (v_req.status = 'accepted' AND p_status = 'on_the_way')
      OR (v_req.status = 'on_the_way' AND p_status = 'delivered')
    ) THEN
    UPDATE public.custom_delivery_requests
    SET status = p_status,
        updated_at = now()
    WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'not_allowed';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_custom_delivery(uuid, text, uuid, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_custom_delivery(uuid, text, uuid, numeric, text) TO authenticated;

-- =====================================================================
-- 6) مؤشّر تأكيد استلام الكاش من السائق (driver_ledger.cash_confirmed)
-- =====================================================================
ALTER TABLE public.driver_ledger
  ADD COLUMN IF NOT EXISTS cash_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.admin_confirm_driver_cash(
  p_order_id uuid,
  p_confirmed boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'تأكيد استلام الكاش مخصص للإدارة فقط.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الطلب غير موجود.';
  END IF;

  -- إذا لم يوجد سطر سابق في الدفتر (لطلبات قديمة قبل التحديث) ننشئه تلقائياً
  IF NOT EXISTS (
    SELECT 1 FROM public.driver_ledger
    WHERE order_id = p_order_id AND entry_type = 'delivery_cash'
  ) THEN
    IF v_order.driver_id IS NULL THEN
      RAISE EXCEPTION 'لا يوجد سائق مسجّل على هذا الطلب.';
    END IF;
    INSERT INTO public.driver_ledger (
      driver_id, driver_name, order_id, order_no, amount, entry_type, note,
      cash_confirmed, confirmed_at, confirmed_by
    ) VALUES (
      v_order.driver_id, '', v_order.id, v_order.order_no, v_order.total, 'delivery_cash',
      'تحصيل كاش طلب #' || v_order.order_no,
      COALESCE(p_confirmed, false),
      CASE WHEN COALESCE(p_confirmed, false) THEN now() ELSE NULL END,
      CASE WHEN COALESCE(p_confirmed, false) THEN v_uid ELSE NULL END
    );
  ELSE
    UPDATE public.driver_ledger
    SET cash_confirmed = COALESCE(p_confirmed, false),
        confirmed_at = CASE WHEN COALESCE(p_confirmed, false) THEN now() ELSE NULL END,
        confirmed_by = CASE WHEN COALESCE(p_confirmed, false) THEN v_uid ELSE NULL END
    WHERE order_id = p_order_id AND entry_type = 'delivery_cash';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_confirm_driver_cash(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_confirm_driver_cash(uuid, boolean) TO authenticated;

-- تفعيل Realtime لجدول التوصيل الخاص (إن أمكن)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'custom_delivery_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.custom_delivery_requests;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

COMMIT;
