-- Migration: Driver Wallet & Ledger, Promo Codes, and Super-Admin Guard
-- Ensures idempotency, proper grants, and Row-Level Security (RLS)

BEGIN;

-- 1. Promo Codes table
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value numeric(12, 2) NOT NULL CHECK (discount_value > 0),
  min_order_amount numeric(12, 2) NOT NULL DEFAULT 0,
  max_uses integer,
  used_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON TABLE public.promo_codes TO authenticated, anon;
GRANT INSERT, UPDATE, DELETE ON TABLE public.promo_codes TO authenticated;

DROP POLICY IF EXISTS promo_codes_select_active ON public.promo_codes;
CREATE POLICY promo_codes_select_active ON public.promo_codes
  FOR SELECT
  USING (
    is_active = true
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS promo_codes_admin_manage ON public.promo_codes;
CREATE POLICY promo_codes_admin_manage ON public.promo_codes
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
    )
  );

-- 2. Driver Wallet & Financial Ledger table
CREATE TABLE IF NOT EXISTS public.driver_wallet_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL,
  order_id uuid,
  entry_type text NOT NULL CHECK (
    entry_type IN ('delivery_fee', 'cash_collected', 'payout', 'adjustment')
  ),
  amount numeric(12, 2) NOT NULL,
  currency text NOT NULL DEFAULT 'TRY',
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_driver_wallet_driver_created
  ON public.driver_wallet_entries (driver_id, created_at DESC);

ALTER TABLE public.driver_wallet_entries ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON TABLE public.driver_wallet_entries TO authenticated;

DROP POLICY IF EXISTS driver_wallet_select_own_or_admin ON public.driver_wallet_entries;
CREATE POLICY driver_wallet_select_own_or_admin ON public.driver_wallet_entries
  FOR SELECT
  USING (
    driver_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS driver_wallet_insert_driver_or_admin ON public.driver_wallet_entries;
CREATE POLICY driver_wallet_insert_driver_or_admin ON public.driver_wallet_entries
  FOR INSERT
  WITH CHECK (
    driver_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('admin', 'super_admin')
    )
  );

-- 3. Super-Admin Protection Trigger on profiles
CREATE OR REPLACE FUNCTION public.protect_super_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_super boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'super_admin'
  ) INTO caller_is_super;

  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'super_admin' THEN
      RAISE EXCEPTION 'Cannot delete a super_admin account';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.role = 'super_admin' AND NEW.role IS DISTINCT FROM 'super_admin' THEN
      RAISE EXCEPTION 'Cannot demote or alter a super_admin role';
    END IF;

    IF NEW.role = 'super_admin' AND OLD.role IS DISTINCT FROM 'super_admin' AND NOT COALESCE(caller_is_super, false) THEN
      RAISE EXCEPTION 'Only a super_admin can assign super_admin role';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'super_admin' AND NOT COALESCE(caller_is_super, false) AND auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'Only a super_admin can create a super_admin account';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_super_admin ON public.profiles;
CREATE TRIGGER trg_protect_super_admin
  BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin();

-- RPC helper to increment promo usage safely
CREATE OR REPLACE FUNCTION public.apply_promo_code(p_code text, p_subtotal numeric)
RETURNS TABLE (
  promo_id uuid,
  code text,
  discount_type text,
  discount_value numeric,
  discount_amount numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.promo_codes%ROWTYPE;
  v_calc numeric(12, 2);
BEGIN
  SELECT * INTO v_row
  FROM public.promo_codes
  WHERE upper(trim(public.promo_codes.code)) = upper(trim(p_code))
    AND is_active = true
    AND (expires_at IS NULL OR expires_at > now())
    AND (max_uses IS NULL OR used_count < max_uses)
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or expired promo code';
  END IF;

  IF p_subtotal < v_row.min_order_amount THEN
    RAISE EXCEPTION 'Order subtotal does not meet minimum requirement for this promo code';
  END IF;

  IF v_row.discount_type = 'percent' THEN
    v_calc := ROUND((p_subtotal * v_row.discount_value) / 100.0, 2);
  ELSE
    v_calc := LEAST(p_subtotal, v_row.discount_value);
  END IF;

  UPDATE public.promo_codes
  SET used_count = used_count + 1
  WHERE id = v_row.id;

  RETURN QUERY
  SELECT v_row.id, v_row.code, v_row.discount_type, v_row.discount_value, v_calc;
END;
$$;

GRANT EXECUTE ON FUNCTION public.apply_promo_code(text, numeric) TO authenticated, anon;

COMMIT;
