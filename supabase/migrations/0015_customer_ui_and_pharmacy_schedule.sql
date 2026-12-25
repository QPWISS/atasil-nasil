-- =====================================================================
-- 0015_customer_ui_and_pharmacy_schedule.sql
-- 1) جدول مناوبات الصيدليات اليومي (pharmacy_schedules)
-- آمن للتشغيل أكثر من مرة (idempotent) مع كامل سياسات RLS و GRANT.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.pharmacy_schedules (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pharmacy_id uuid NOT NULL REFERENCES public.pharmacies(id) ON DELETE CASCADE,
  duty_date   date NOT NULL,
  duty_hours  text NOT NULL DEFAULT '9:30 م - 3:30 ص',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pharmacy_schedules_date_idx
  ON public.pharmacy_schedules (duty_date ASC, created_at ASC);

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
CREATE POLICY pharmacy_schedules_admin_write
  ON public.pharmacy_schedules
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

COMMIT;
