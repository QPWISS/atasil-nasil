# المعمارية

## القرارات
| الطبقة | الاختيار | السبب |
|---|---|---|
| الواجهة | React 18 + TypeScript + Vite (SPA / PWA) | تقسيم نظيف، تهريب نصوص تلقائي (يقلل XSS)، CSP صارمة |
| البيانات | TanStack Query + اشتراكات Realtime | يلغي الاستطلاع الدوري ويحسّن السرعة |
| الخلفية | Supabase: Postgres + RLS + دوال SQL + Edge Functions (TypeScript) | لا خادم لتشغيله، مجاني ضمن الحدود |
| الاستضافة | Cloudflare Pages | رؤوس أمان (CSP) وبيئات معاينة |
| الجودة | TypeScript strict + Vitest + CI | كشف الأخطاء قبل النشر |

## طبقات الكود
```
واجهة (pages/features/components)
   ↓ تستدعي
خدمات الوصول للبيانات (features/*/api)   ← الطبقة الوحيدة التي تعرف Supabase
   ↓
Supabase: PostgREST (RLS) + RPC + Edge Functions
```
القاعدة: المكوّنات لا تستدعي Supabase مباشرة (تبدأ هذه القاعدة من المرحلة 2).

## الأمان
- الحماية الفعلية في **RLS ودوال security definer**. حراس المسارات في الواجهة للراحة فقط.
- XSS: React يهرّب تلقائياً + CSP بلا `unsafe-inline` للنصوص البرمجية.
- CSRF: غير وارد (رمز JWT في الترويسة لا كوكيز).
- Injection: استعلامات مُعلَّمة فقط، بلا SQL ديناميكي.
- الأسرار في Supabase/GitHub Secrets فقط.

## الأدوار
`customer` · `driver` · `store_manager` · `admin` · `super_admin` (جدول `user_roles` متعدد الأدوار).
- تعيين `super_admin` يدوي بـ SQL فقط.
- تعيين `admin` للمدير العام فقط، عبر `admin_set_role`.

## مخطط البيانات (يتوسع مع كل مرحلة)
- **المرحلة 1 (موجود):** `profiles`, `user_roles`, `app_settings`, `audit_log`.
- **المرحلة 3:** `categories`, `stores`, `store_members`, `products`, `product_groups`, `ads`, `pharmacies`, `duty_schedule`.
- **المرحلة 4:** `customer_locations`, `orders`, `order_items`, `order_status_history`, `payments`.
- **المرحلة 5:** `driver_profiles`, `driver_ledger`, `driver_settlements`, `tickets`.
- **المرحلة 6:** `push_subscriptions`, `notification_outbox`.

## ضعف معروف
رقم الهاتف غير موثّق برسالة (لأن SMS غير متاح أو مكلف). المعالجة: إعادة تعيين كلمة السر عبر الإدارة بواتساب، وعلامة `phone_verified` للتوثيق اليدوي.
