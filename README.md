# اتصل نصل - مارع

تطبيق ويب (PWA) لتوصيل الطلبات في بلدة مارع: زبائن، متاجر، سائقون، وإدارة.
مبني بـ **React + TypeScript + Vite**، والخلفية **Supabase** (Postgres + Auth + Realtime + Storage + Edge Functions).

> الحالة الحالية: **المرحلة 1 (الأساس)**. راجع `docs/ROADMAP.md`.

## المتطلبات
- Node.js 20 أو أحدث (للتطوير المحلي فقط؛ النشر يبني تلقائياً).
- حساب GitHub، وحساب Supabase، وحساب Cloudflare (كلها مجانية).

## التشغيل المحلي (اختياري)
```bash
npm install
cp .env.example .env     # ثم املأ القيم
npm run dev              # http://localhost:5173
```

## الأوامر
| الأمر | الوظيفة |
|---|---|
| `npm run dev` | تشغيل التطوير |
| `npm run typecheck` | فحص الأنواع (TypeScript) |
| `npm test` | الاختبارات (Vitest) |
| `npm run build` | فحص الأنواع ثم بناء نسخة الإنتاج في `dist/` |
| `npm run preview` | معاينة نسخة الإنتاج محلياً |

## متغيرات البيئة
تُضبط في ملف `.env` محلياً، وفي **Cloudflare Pages ← Settings ← Environment variables** عند النشر.

| المتغير | الوصف |
|---|---|
| `VITE_SUPABASE_URL` | رابط مشروع Supabase |
| `VITE_SUPABASE_ANON_KEY` | المفتاح العام (publishable) |
| `VITE_VAPID_PUBLIC_KEY` | المفتاح العام للإشعارات (المرحلة 6) |
| `VITE_APP_ENV` | `development` أو `staging` أو `production` |

⚠️ كل متغيرات `VITE_` **عامة** (تظهر في الصفحة). الأسرار الحقيقية (`VAPID_PRIVATE`, `PUSH_SECRET`, مفتاح service_role…) توضع فقط في **Supabase ← Edge Functions ← Secrets**، ولا تدخل هذا المستودع أبداً. والحماية الفعلية في سياسات RLS.

## قاعدة البيانات
راجع `supabase/README.md`: إنشاء مشروع، إعداد الدخول بالهاتف، وتنفيذ `0001_foundation.sql`.

## النشر على Cloudflare (Workers مع الملفات الثابتة)
1. ارفع هذا المجلد إلى مستودع GitHub جديد (مثلاً `atasil-nasil`).
2. Cloudflare ← **العمال والصفحات ← إنشاء ← استيراد مستودع Git** واختر المستودع.
3. إعدادات البناء:
   - أمر البناء: `npm run build`
   - أمر النشر: `npx wrangler deploy`
   - **متغيرات البناء** (إعدادات ← البناء ← المتغيرات والأسرار): `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY` و`VITE_APP_ENV`
4. ملف `wrangler.jsonc` في جذر المشروع يعرّف مجلد `dist` ويفعّل توجيه الصفحة الواحدة (SPA). **قيمة `name` يجب أن تطابق اسم العامل في Cloudflare.**
5. كل رفع إلى الفرع `main` ينشر تلقائياً. القيم تُدمج وقت البناء، فبعد تغيير أي متغير أعد البناء.
6. افتح `/status` على الموقع المنشور: يجب أن ترى «الاتصال بقاعدة البيانات: يعمل ✓».

## فحص الجودة التلقائي (CI)
`.github/workflows/ci.yml` يشغّل عند كل رفع: فحص الأنواع ← الاختبارات ← البناء.
> لا يوجد `package-lock.json` بعد. بعد أول تثبيت ناجح يُنصح بإضافته إلى المستودع لتثبيت إصدارات الحزم.

## بنية المجلدات
```
src/
  app/          الإطار العام، الموجّه، المزوّدات، معالجة الأخطاء
  pages/        صفحات المسارات (تتوسع في المراحل القادمة إلى features/)
  components/ui مكوّنات التصميم المشتركة (RTL)
  lib/          env، supabase، تنسيق، أدوار، سجل أخطاء (+ اختباراتها)
  styles/       tokens + base + ui + shell
public/         manifest وأيقونات وservice worker وترويسات الأمان (_headers)
supabase/       الترحيلات وتعليمات قاعدة البيانات
docs/           المعمارية وخارطة الطريق
```

## الأمان (ملخص)
- لا أسرار في الكود. سياسة محتوى صارمة (CSP) عبر `public/_headers`.
- التحقق من المدخلات في الواجهة، ثم في الدوال، ثم بقيود قاعدة البيانات.
- كل جدول بـ RLS، والكتابة الحساسة عبر دوال `security definer` فقط.

## استكشاف الأخطاء
- شاشة «إعدادات التطبيق ناقصة»: متغيرات البيئة غير مضبوطة.
- `/status` يعرض «فشل»: لم تُنفَّذ الترحيلات، أو المفتاح/الرابط خاطئ.
- فشل البناء: افتح سجل البناء في Cloudflare أو تبويب Actions في GitHub.
