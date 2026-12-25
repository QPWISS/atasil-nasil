-- =====================================================================
-- 0019_v12_no_customer_cancel_and_dedup.sql
-- 1) منع الزبون نهائياً من إلغاء/حذف الطلب بعد إرساله (لحماية المنصة من الطلبات الوهمية)
-- 2) منع تكرار الطلب عند انقطاع الإنترنت أو ضعف الشبكة عبر مفتاح عدم التكرار (client_request_id)
-- آمن للتشغيل أكثر من مرة (idempotent) مع كامل سياسات الحماية و GRANT.
-- =====================================================================

BEGIN;

-- 1) تعطيل دالة إلغاء الطلب من طرف الزبون على السيرفر
CREATE OR REPLACE FUNCTION public.cancel_my_order(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'لا يمكن إلغاء الطلب بعد إرساله. للتعديل أو الإلغاء يرجى التواصل مع الإدارة عبر واتساب.';
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_my_order(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cancel_my_order(uuid) TO authenticated;

-- 2) تحديث set_order_status: إزالة صلاحية الإلغاء للزبون مع الإبقاء على صلاحية السائق والمدير والمتجر
CREATE OR REPLACE FUNCTION public.set_order_status(
  p_order uuid, p_status text, p_reason text default null
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  o public.orders%rowtype;
  v_admin boolean;
  v_staff boolean;
  v_driver boolean;
  v_ok boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND blocked) THEN
    RAISE EXCEPTION 'account_blocked';
  END IF;
  IF p_status NOT IN ('pending','accepted','preparing','ready','on_the_way','delivered','cancelled','rejected') THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;

  v_admin := public.auth_is_admin();
  v_staff := public.auth_is_staff_of(o.store_id);
  v_driver := public.auth_has_role('driver');

  IF v_admin THEN
    v_ok := true;
  ELSIF v_staff AND (
       (o.status = 'pending'   AND p_status IN ('accepted','rejected'))
    OR (o.status = 'accepted'  AND p_status IN ('preparing','ready','cancelled'))
    OR (o.status = 'preparing' AND p_status IN ('ready','cancelled'))
  ) THEN
    v_ok := true;
  ELSIF v_driver AND o.driver_id = v_uid
    AND o.status IN ('accepted', 'preparing', 'ready')
    AND p_status = 'on_the_way' THEN
    v_ok := true;
  ELSIF v_driver AND o.driver_id = v_uid
    AND o.status = 'on_the_way'
    AND p_status = 'delivered' THEN
    v_ok := true;
  END IF;

  IF NOT v_ok THEN RAISE EXCEPTION 'not_allowed'; END IF;

  UPDATE public.orders SET
    status = p_status,
    driver_id = CASE WHEN p_status = 'on_the_way' AND v_driver THEN COALESCE(driver_id, v_uid) ELSE driver_id END,
    payment_status = CASE WHEN p_status = 'delivered' THEN 'paid' ELSE payment_status END,
    cancel_reason = CASE WHEN p_status IN ('cancelled','rejected')
                         THEN NULLIF(left(trim(COALESCE(p_reason, '')), 200), '') ELSE cancel_reason END,
    updated_at = now()
  WHERE id = p_order;

  INSERT INTO public.order_events (order_id, status, by_user, note)
  VALUES (p_order, p_status, v_uid, NULLIF(left(trim(COALESCE(p_reason, '')), 200), ''));
END;
$$;

REVOKE ALL ON FUNCTION public.set_order_status(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_order_status(uuid, text, text) TO authenticated;

-- 3) عمود مفتاح عدم التكرار في جدول الطلبات لمنع تكرار الطلب عند تقطّع الإنترنت
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS client_request_id text;

CREATE UNIQUE INDEX IF NOT EXISTS orders_customer_client_req_uidx
  ON public.orders (customer_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

-- إسقاط التوقيعات القديمة لـ place_order وتوحيدها بتوقيع واحد يدعم p_client_key الاختياري
DROP FUNCTION IF EXISTS public.place_order(uuid, uuid, jsonb, text);
DROP FUNCTION IF EXISTS public.place_order(uuid, uuid, jsonb, text, text);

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
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  -- فحص مفتاح عدم التكرار: إذا كان الطلب قد وصل للسيرفر مسبقاً عند انقطاع النت نعيد نفس الطلب دون تكرار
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

REVOKE ALL ON FUNCTION public.place_order(uuid, uuid, jsonb, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, jsonb, text, text, text) TO authenticated;

COMMIT;
