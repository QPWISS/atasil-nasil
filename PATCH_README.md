# حزمة التعديلات المطلوبة لتطبيق «اتصل نصل» (Batch Patch)

تضم هذه الحزمة التعديلات والملفات الجاهزة للنقاط المختارة:
1. **وضع الزبون لمدير المتجر (Store Customer Mode):** يتيح لصاحب المتجر تبديل وضعه لتصفح المتاجر وإضافة المنتجات للسلة وإتمام الطلب ليقوم السائق بتوصيله.
2. **تصفح المتاجر للقراءة فقط للسائق (Driver Read-Only Store Browsing):** يتيح للسائق استعراض المتاجر والمنتجات والأسعار دون إمكانية الطلب أو التعديل.
3. **محفظة السائق وكشف الحساب (Driver Wallet & Ledger):** سجل مالي لحساب أجور التوصيل، المبالغ المحصّلة، التسويات، والرصيد الصافي.
4. **حماية صلاحيات السوبر أدمن (Super-Admin Guard):** منع حذف حساب المدير العام أو خفض رتبته أو رفع رتبة مستخدم إلى `super_admin` من غير صلاحية.
5. **رفع وضغط صور المنتجات (StoreProducts Image Compression & Upload):** ضغط الصور تلقائياً قبل الرفع وحفظ `image_url`.

## خطوات الرفع على GitHub بعد التحميل:
1. فك ضغط ملف `atasils-nasil-patch.zip` في مجلد المشروع المحلي.
2. نفّذ ملف الهجرة `supabase/migrations/20261216_wallet_promo_superadmin.sql` داخل **SQL Editor** في لوحة تحكم **Supabase**.
3. اربط المكونات والملفات داخل `src/` وتأكد من سلامة الأنواع عبر:
   ```cmd
   npx tsc --noEmit
   ```
4. ارفع التعديلات إلى مستودعك `QPWISS/-` على فرع `main` عبر **GitHub Desktop** أو أوامر Git:
   ```cmd
   git add .
   git commit -m "feat: add store customer mode, driver read-only browser, wallet ledger, super-admin guard, and image compression"
   git push origin main
   ```
