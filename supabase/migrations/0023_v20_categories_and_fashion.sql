-- =====================================================================
-- 0023_v20_categories_and_fashion.sql
-- تحديث v20:
-- إضافة وتثبيت الأقسام الـ 12 الكاملة (الـ 11 الأساسية + قسم «ألبسة وأحذية» الجديد)
-- بدون صور مسبقة (image_url = NULL للأقسام الجديدة ليقوم المدير العام بتعبئتها بنفسه)
-- وبدون تكرار أي قسم موجود مسبقاً أو المساس بصور الأقسام الموجودة.
-- آمن للتشغيل أكثر من مرة (idempotent).
-- =====================================================================

BEGIN;

DO $$
DECLARE
  v_rec record;
  v_existing_id uuid;
BEGIN
  FOR v_rec IN
    SELECT * FROM (VALUES
      (1,  'حلويات ومعجنات',  '🍰', ARRAY['حلويات ومعجنات', 'حلويات و معجنات', 'حلويات']),
      (2,  'صيدليات',         '💊', ARRAY['صيدليات', 'الصيدليات', 'صيدلية']),
      (3,  'ماركت',           '🛒', ARRAY['ماركت', 'سوبر ماركت', 'سوبرماركت', 'مار ماركت']),
      (4,  'خضار وفواكه',     '🥬', ARRAY['خضار وفواكه', 'خضار و فواكه']),
      (5,  'لحوم ودواجن',     '🍗', ARRAY['لحوم ودواجن', 'لحوم و دواجن', 'لحوم']),
      (6,  'مطاعم',           '🍔', ARRAY['مطاعم', 'المطاعم', 'مطعم']),
      (7,  'أدوات منزلية',    '🏠', ARRAY['أدوات منزلية', 'ادوات منزلية']),
      (8,  'مكتبات وقرطاسية', '📚', ARRAY['مكتبات وقرطاسية', 'مكتبات و قرطاسية', 'قرطاسية']),
      (9,  'غاز ومحروقات',    '⛽', ARRAY['غاز ومحروقات', 'غاز و محروقات', 'غاز']),
      (10, 'هدايا',           '🎁', ARRAY['هدايا', 'الهدايا']),
      (11, 'فواتير وخدمات',   '💳', ARRAY['فواتير وخدمات', 'فواتير و خدمات', 'خدمات']),
      (12, 'ألبسة وأحذية',    '👕', ARRAY['ألبسة وأحذية', 'البسة واحذية', 'ألبسة و أحذية', 'البسة و احذية', 'ألبسة', 'ملابس وأحذية'])
    ) AS t(sort_no, title, emoji, aliases)
  LOOP
    SELECT id INTO v_existing_id
    FROM public.categories
    WHERE regexp_replace(trim(name), '\s+', ' ', 'g') = ANY(v_rec.aliases)
    ORDER BY sort ASC, name ASC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      -- تحديث الأيقونة فقط إذا كانت فارغة، مع إبقاء صورة القسم كما وضعها المدير العام
      UPDATE public.categories
      SET icon = COALESCE(NULLIF(trim(icon), ''), v_rec.emoji),
          is_active = true
      WHERE id = v_existing_id;
    ELSE
      INSERT INTO public.categories (name, icon, sort, is_active, image_url)
      VALUES (v_rec.title, v_rec.emoji, v_rec.sort_no, true, NULL);
    END IF;
  END LOOP;
END $$;

COMMIT;
