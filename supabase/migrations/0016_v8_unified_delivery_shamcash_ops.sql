-- =====================================================================
-- 0016_v8_unified_delivery_shamcash_ops.sql
-- 1) شام كاش خاص بكل متجر (shamcash_enabled, shamcash_code, shamcash_qr_url)
-- 2) سبب رفض إيصال الدفع في order_payments + إعادة الدفع من الزبون
-- 3) أجرة التوصيل الموحّدة + إيقاف الطلبات مؤقتاً في app_settings و place_order
-- 4) حصر تعيين السائق ومراجعة الدفع بالمدير العام ومدير المتجر صاحب الطلب فقط
-- 5) رفض الطلب مع سبب واضح (cancel_reason)
-- آمن للتشغيل أكثر من مرة (idempotent) مع كامل سياسات RLS و GRANT.
-- =====================================================================

BEGIN;

-- 1) أعمدة شام كاش لكل متجر
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS shamcash_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shamcash_code text,
  ADD COLUMN IF NOT EXISTS shamcash_qr_url text;

-- السماح لمدير المتجر بتحديث إعدادات شام كاش لمتجره فقط
CREATE OR REPLACE FUNCTION public.update_store_shamcash(
  p_store_id uuid,
  p_enabled boolean,
  p_code text DEFAULT NULL,
  p_qr_url text DEFAULT NULL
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
    RAISE EXCEPTION 'لا تملك صلاحية تعديل إعدادات شام كاش لهذا المتجر.';
  END IF;

  UPDATE public.stores
  SET shamcash_enabled = COALESCE(p_enabled, false),
      shamcash_code = NULLIF(trim(COALESCE(p_code, '')), ''),
      shamcash_qr_url = NULLIF(trim(COALESCE(p_qr_url, '')), '')
  WHERE id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'المتجر غير موجود.';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_store_shamcash(uuid, boolean, text, text) TO authenticated;

-- 2) عمود سبب رفض إيصال الدفع في order_payments
ALTER TABLE public.order_payments
  ADD COLUMN IF NOT EXISTS rejection_reason text;

-- 3) إعداد افتراضي لإيقاف الطلبات مؤقتاً في app_settings
INSERT INTO public.app_settings (key, value)
VALUES ('ordering_paused', '{"paused": false, "message": "خدمة التوصيل متوقفة مؤقتاً، نعود قريباً."}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 4) تحديث place_order:
--    - التحقق من إيقاف الطلبات مؤقتاً (ordering_paused)
--    - قراءة أجرة التوصيل الموحّدة من app_settings (delivery_fee) وحسابها على السيرفر
--    - دعم وصف المكان الاختياري للسائق (p_location_note) بشكل منفصل عن ملاحظات المتجر (p_notes)
CREATE OR REPLACE FUNCTION public.place_order(
  p_store uuid,
  p_address uuid,
  p_items jsonb,
  p_notes text DEFAULT NULL,
  p_location_note text DEFAULT NULL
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
  v_items_total numeric(10,2) := 0;
  v_delivery_fee numeric(10,2) := 0;
  v_pause_val jsonb;
  v_fee_val jsonb;
  v_final_addr_details text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  -- التحقق من إيقاف الطلبات مؤقتاً
  SELECT value INTO v_pause_val FROM public.app_settings WHERE key = 'ordering_paused';
  IF v_pause_val IS NOT NULL AND COALESCE((v_pause_val->>'paused')::boolean, false) = true THEN
    RAISE EXCEPTION '%', COALESCE(NULLIF(trim(v_pause_val->>'message'), ''), 'خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR v_profile.blocked THEN RAISE EXCEPTION 'account_blocked'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = p_store AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'store_not_found'; END IF;
  IF NOT v_store.is_open THEN RAISE EXCEPTION 'store_closed'; END IF;

  SELECT * INTO v_addr FROM public.customer_addresses WHERE id = p_address AND customer_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'address_required'; END IF;
  IF NOT public.in_service_area(v_addr.lat, v_addr.lng) THEN RAISE EXCEPTION 'out_of_service_area'; END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart';
  END IF;
  IF jsonb_array_length(p_items) > 40 THEN RAISE EXCEPTION 'cart_too_large'; END IF;

  SELECT count(*) INTO v_count FROM public.orders WHERE customer_id = v_uid AND status = 'pending';
  IF v_count >= 3 THEN RAISE EXCEPTION 'too_many_pending'; END IF;

  SELECT count(*) INTO v_count FROM public.order_events
   WHERE by_user = v_uid AND status = 'cancelled' AND created_at > now() - interval '24 hours';
  IF v_count >= 3 THEN RAISE EXCEPTION 'too_many_cancelled'; END IF;

  -- قراءة أجرة التوصيل الموحّدة من app_settings
  SELECT value INTO v_fee_val FROM public.app_settings WHERE key = 'delivery_fee';
  IF v_fee_val IS NOT NULL AND jsonb_typeof(v_fee_val) = 'number' THEN
    v_delivery_fee := GREATEST(0, (v_fee_val::text)::numeric(10,2));
  ELSE
    v_delivery_fee := COALESCE(v_store.delivery_fee, 0);
  END IF;

  v_final_addr_details := NULLIF(
    left(trim(COALESCE(NULLIF(trim(COALESCE(p_location_note, '')), ''), v_addr.details, '')), 300),
    ''
  );

  INSERT INTO public.orders (
    customer_id, store_id, customer_name, customer_phone, lat, lng,
    address_details, address_source, items_total, delivery_fee, total, notes
  ) VALUES (
    v_uid, p_store, COALESCE(v_profile.full_name, ''), COALESCE(v_profile.phone, ''),
    v_addr.lat, v_addr.lng, v_final_addr_details, v_addr.source,
    0, v_delivery_fee, 0,
    NULLIF(left(trim(COALESCE(p_notes, '')), 300), '')
  ) RETURNING id INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_item->>'qty')::int, 0);
    IF v_qty < 1 OR v_qty > 50 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
    SELECT * INTO v_product FROM public.products
     WHERE id = (v_item->>'product_id')::uuid AND store_id = p_store AND is_available;
    IF NOT FOUND THEN RAISE EXCEPTION 'product_unavailable'; END IF;
    INSERT INTO public.order_items (order_id, product_id, name, price, qty)
    VALUES (v_order, v_product.id, v_product.name, v_product.price, v_qty);
    v_items_total := v_items_total + v_product.price * v_qty;
  END LOOP;

  IF v_items_total < v_store.min_order THEN RAISE EXCEPTION 'below_min_order'; END IF;

  UPDATE public.orders
     SET items_total = v_items_total, total = v_items_total + v_delivery_fee
   WHERE id = v_order;

  INSERT INTO public.order_events (order_id, status, by_user) VALUES (v_order, 'pending', v_uid);
  RETURN v_order;
END;
$$;

GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, jsonb, text, text) TO authenticated;

-- 5) تحديث submit_order_payment لمسح سبب الرفض عند إعادة رفع الإيصال من الزبون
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
  v_cust uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  SELECT customer_id INTO v_cust FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الطلب غير موجود.';
  END IF;
  IF v_cust <> v_uid AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'لا يمكنك تعديل دفع طلب لا يخصّك.';
  END IF;

  INSERT INTO public.order_payments (order_id, method, proof_url, status, rejection_reason, updated_at)
  VALUES (
    p_order_id,
    COALESCE(NULLIF(p_method, ''), 'cash'),
    p_proof_url,
    CASE WHEN p_method = 'shamcash' THEN 'pending' ELSE 'approved' END,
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

GRANT EXECUTE ON FUNCTION public.submit_order_payment(uuid, text, text) TO authenticated;

-- 6) مراجعة إثبات الدفع (للمدير العام ومدير المتجر صاحب الطلب فقط) مع سبب الرفض
CREATE OR REPLACE FUNCTION public.review_order_payment(
  p_order_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_store_id uuid;
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  IF p_status NOT IN ('approved', 'rejected', 'pending') THEN
    RAISE EXCEPTION 'حالة الدفع غير صالحة.';
  END IF;

  SELECT store_id INTO v_store_id FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الطلب غير موجود.';
  END IF;

  v_allowed := public.is_admin() OR EXISTS (
    SELECT 1 FROM public.store_staff
    WHERE store_id = v_store_id AND user_id = v_uid
  );

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'مراجعة الدفع مخصصة للمدير العام ومدير المتجر فقط.';
  END IF;

  UPDATE public.order_payments
  SET status = p_status,
      rejection_reason = CASE WHEN p_status = 'rejected' THEN NULLIF(trim(COALESCE(p_reason, '')), '') ELSE NULL END,
      updated_at = now()
  WHERE order_id = p_order_id;

  IF p_status = 'approved' THEN
    UPDATE public.orders
    SET payment_status = 'paid'
    WHERE id = p_order_id;
  ELSIF p_status = 'rejected' THEN
    UPDATE public.orders
    SET payment_status = 'unpaid'
    WHERE id = p_order_id;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.review_order_payment(uuid, text, text) TO authenticated;

-- 7) قفل تعيين السائق بالمدير العام ومدير المتجر صاحب الطلب فقط
CREATE OR REPLACE FUNCTION public.admin_assign_driver(
  p_order_id uuid,
  p_driver_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_store_id uuid;
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  SELECT store_id INTO v_store_id FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الطلب غير موجود.';
  END IF;

  v_allowed := public.is_admin() OR EXISTS (
    SELECT 1 FROM public.store_staff
    WHERE store_id = v_store_id AND user_id = v_uid
  );

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'تعيين السائق مخصص للمدير العام ومدير المتجر صاحب الطلب فقط.';
  END IF;

  UPDATE public.orders
  SET driver_id = p_driver_id,
      status = CASE WHEN status = 'pending' THEN 'accepted' ELSE status END
  WHERE id = p_order_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_assign_driver(uuid, uuid) TO authenticated;

-- 8) رفض الطلب نهائياً مع سبب واضح للزبون (للمدير العام ومدير المتجر صاحب الطلب)
CREATE OR REPLACE FUNCTION public.reject_order_with_reason(
  p_order_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_store_id uuid;
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'غير مصرح لك بهذه العملية.';
  END IF;

  SELECT store_id INTO v_store_id FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الطلب غير موجود.';
  END IF;

  v_allowed := public.is_admin() OR EXISTS (
    SELECT 1 FROM public.store_staff
    WHERE store_id = v_store_id AND user_id = v_uid
  );

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'لا تملك صلاحية رفض هذا الطلب.';
  END IF;

  UPDATE public.orders
  SET status = 'rejected',
      cancel_reason = NULLIF(left(trim(COALESCE(p_reason, '')), 250), '')
  WHERE id = p_order_id
    AND status IN ('pending', 'accepted', 'preparing', 'ready');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'لا يمكن رفض هذا الطلب في حالته الحالية.';
  END IF;

  INSERT INTO public.order_events (order_id, status, by_user, note)
  VALUES (p_order_id, 'rejected', v_uid, NULLIF(left(trim(COALESCE(p_reason, '')), 250), ''));
END;
$$;

GRANT EXECUTE ON FUNCTION public.reject_order_with_reason(uuid, text) TO authenticated;

COMMIT;
