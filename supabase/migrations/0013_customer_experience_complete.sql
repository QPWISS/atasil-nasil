-- =====================================================================
-- 0013_customer_experience_complete.sql
-- 1) صور وإيموجيات الأقسام (categories.image_url, categories.icon + مخزن categories)
-- 2) أكواد الخصم (promo_codes + validate_promo_code + apply_order_promo)
-- 3) تقييم الطلبات بعد التسليم (order_ratings + submit_order_rating)
-- 4) مخزن صور إثباتات الدفع في Supabase Storage (payment-proofs)
-- 5) إزالة أي دالة كشف بيانات السائق للزبون (get_order_driver)
-- آمن للتشغيل أكثر من مرة (idempotent) مع كامل سياسات RLS و GRANT.
-- =====================================================================

BEGIN;

-- ---------- 0) إزالة دالة كشف السائق للزبون إن كانت موجودة ----------
DROP FUNCTION IF EXISTS public.get_order_driver(uuid);

-- ---------- 1) صور وإيموجيات الأقسام ----------
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS icon text;

GRANT SELECT ON public.categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.categories TO authenticated;

INSERT INTO storage.buckets (id, name, public)
VALUES ('categories', 'categories', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS categories_bucket_public_read ON storage.objects;
CREATE POLICY categories_bucket_public_read
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'categories');

DROP POLICY IF EXISTS categories_bucket_admin_insert ON storage.objects;
CREATE POLICY categories_bucket_admin_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'categories' AND public.is_admin());

DROP POLICY IF EXISTS categories_bucket_admin_update ON storage.objects;
CREATE POLICY categories_bucket_admin_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'categories' AND public.is_admin())
  WITH CHECK (bucket_id = 'categories' AND public.is_admin());

DROP POLICY IF EXISTS categories_bucket_admin_delete ON storage.objects;
CREATE POLICY categories_bucket_admin_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'categories' AND public.is_admin());

-- ---------- 2) أعمدة الخصم في جدول الطلبات ----------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS promo_code text,
  ADD COLUMN IF NOT EXISTS discount_amount numeric(10,2) NOT NULL DEFAULT 0;

-- ---------- 3) جدول أكواد الخصم ----------
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL UNIQUE,
  discount_type    text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value   numeric(10,2) NOT NULL CHECK (discount_value > 0),
  min_order_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  max_uses         int CHECK (max_uses IS NULL OR max_uses > 0),
  used_count       int NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at       timestamptz,
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS promo_codes_code_idx ON public.promo_codes (upper(code));

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.promo_codes TO authenticated;

DROP POLICY IF EXISTS promo_codes_admin_all ON public.promo_codes;
CREATE POLICY promo_codes_admin_all
  ON public.promo_codes
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.validate_promo_code(
  p_code text,
  p_subtotal numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code     text := upper(trim(coalesce(p_code, '')));
  v_promo    public.promo_codes%rowtype;
  v_discount numeric(10,2);
BEGIN
  IF v_code = '' THEN
    RETURN jsonb_build_object('valid', false, 'message', 'اكتب كود الخصم أولاً.');
  END IF;

  SELECT * INTO v_promo
  FROM public.promo_codes
  WHERE upper(code) = v_code
  LIMIT 1;

  IF NOT FOUND OR NOT v_promo.is_active THEN
    RETURN jsonb_build_object('valid', false, 'message', 'كود الخصم غير موجود أو غير فعّال.');
  END IF;

  IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at < now() THEN
    RETURN jsonb_build_object('valid', false, 'message', 'انتهت صلاحية كود الخصم.');
  END IF;

  IF v_promo.max_uses IS NOT NULL AND v_promo.used_count >= v_promo.max_uses THEN
    RETURN jsonb_build_object('valid', false, 'message', 'وصل كود الخصم للحد الأقصى من الاستخدام.');
  END IF;

  IF coalesce(p_subtotal, 0) < v_promo.min_order_amount THEN
    RETURN jsonb_build_object(
      'valid', false,
      'message', format('الحد الأدنى لاستخدام هذا الكود هو %s.', v_promo.min_order_amount)
    );
  END IF;

  IF v_promo.discount_type = 'percent' THEN
    v_discount := round((coalesce(p_subtotal, 0) * v_promo.discount_value) / 100.0, 2);
  ELSE
    v_discount := v_promo.discount_value;
  END IF;

  v_discount := least(coalesce(p_subtotal, 0), greatest(0, v_discount));

  RETURN jsonb_build_object(
    'valid', true,
    'code', v_promo.code,
    'discount_type', v_promo.discount_type,
    'discount_value', v_promo.discount_value,
    'discount_amount', v_discount
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.validate_promo_code(text, numeric) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.apply_order_promo(
  p_order_id uuid,
  p_code text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_code     text := upper(trim(coalesce(p_code, '')));
  v_order    public.orders%rowtype;
  v_promo    public.promo_codes%rowtype;
  v_discount numeric(10,2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND customer_id = v_uid
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;

  IF v_order.promo_code IS NOT NULL THEN
    RETURN v_order.discount_amount;
  END IF;

  SELECT * INTO v_promo
  FROM public.promo_codes
  WHERE upper(code) = v_code
  FOR UPDATE;

  IF NOT FOUND OR NOT v_promo.is_active THEN
    RAISE EXCEPTION 'كود الخصم غير موجود أو غير فعّال.';
  END IF;

  IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at < now() THEN
    RAISE EXCEPTION 'انتهت صلاحية كود الخصم.';
  END IF;

  IF v_promo.max_uses IS NOT NULL AND v_promo.used_count >= v_promo.max_uses THEN
    RAISE EXCEPTION 'وصل كود الخصم للحد الأقصى من الاستخدام.';
  END IF;

  IF v_order.items_total < v_promo.min_order_amount THEN
    RAISE EXCEPTION 'قيمة الطلب أقل من الحد الأدنى لكود الخصم.';
  END IF;

  IF v_promo.discount_type = 'percent' THEN
    v_discount := round((v_order.items_total * v_promo.discount_value) / 100.0, 2);
  ELSE
    v_discount := v_promo.discount_value;
  END IF;

  v_discount := least(v_order.items_total, greatest(0, v_discount));

  UPDATE public.promo_codes
  SET used_count = used_count + 1
  WHERE id = v_promo.id;

  UPDATE public.orders
  SET promo_code = v_promo.code,
      discount_amount = v_discount,
      total = greatest(0, items_total - v_discount + delivery_fee)
  WHERE id = v_order.id;

  RETURN v_discount;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_order_promo(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.apply_order_promo(uuid, text) TO authenticated;

-- ---------- 4) جدول ودالة تقييم الطلبات ----------
CREATE TABLE IF NOT EXISTS public.order_ratings (
  order_id    uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  store_id    uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  rating      int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_ratings_store_idx ON public.order_ratings (store_id);

ALTER TABLE public.order_ratings ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.order_ratings TO anon, authenticated;

DROP POLICY IF EXISTS order_ratings_select_all ON public.order_ratings;
CREATE POLICY order_ratings_select_all
  ON public.order_ratings
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE OR REPLACE FUNCTION public.submit_order_rating(
  p_order_id uuid,
  p_rating int,
  p_comment text DEFAULT null
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_order public.orders%rowtype;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'التقييم يجب أن يكون بين 1 و 5 نجوم.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND customer_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;

  IF v_order.status <> 'delivered' THEN
    RAISE EXCEPTION 'يمكن تقييم الطلب بعد تسليمه فقط.';
  END IF;

  INSERT INTO public.order_ratings (order_id, customer_id, store_id, rating, comment)
  VALUES (
    v_order.id,
    v_uid,
    v_order.store_id,
    p_rating,
    nullif(left(trim(coalesce(p_comment, '')), 300), '')
  )
  ON CONFLICT (order_id) DO UPDATE
  SET rating = excluded.rating,
      comment = excluded.comment;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_order_rating(uuid, int, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_order_rating(uuid, int, text) TO authenticated;

-- ---------- 5) مخزن إثباتات دفع شام كاش (Supabase Storage) ----------
INSERT INTO storage.buckets (id, name, public)
VALUES ('payment-proofs', 'payment-proofs', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS payment_proofs_public_read ON storage.objects;
CREATE POLICY payment_proofs_public_read
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'payment-proofs');

DROP POLICY IF EXISTS payment_proofs_auth_upload ON storage.objects;
CREATE POLICY payment_proofs_auth_upload
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

COMMIT;
