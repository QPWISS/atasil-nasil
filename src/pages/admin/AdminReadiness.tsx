import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb } from '@/lib/api';
import { money } from '@/lib/money';
import { fetchTodayDutyPharmacies } from '@/lib/pharmacies';
import { isSuperAdmin } from '@/lib/roles';
import { isStoreOpenNow } from '@/lib/storeHours';
import { useLoad } from '@/lib/useLoad';
import type { Store } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';

interface ReadinessCheckItem {
  id: string;
  ok: boolean;
  title: string;
  detail: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function AdminReadiness({
  onJump,
}: {
  onJump: (target: 'general' | 'area' | 'payments' | 'pharmacies' | 'ads' | 'stores' | 'drivers') => void;
}) {
  const { account } = useAuth();
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';

  const q = useLoad(async () => {
    const [storesRes, prodsRes, driversRes, adsRes, dutyList] = await Promise.all([
      sb().from('stores').select('id, name, is_active, is_open, auto_schedule_enabled, open_time, close_time, shamcash_enabled, shamcash_code, shamcash_qr_url'),
      sb().from('products').select('id').eq('is_available', true),
      sb().from('user_roles').select('user_id').eq('role', 'driver'),
      sb().from('ads').select('id').eq('is_active', true),
      fetchTodayDutyPharmacies(),
    ]);

    const stores = (storesRes.data ?? []) as Store[];
    const activeStores = stores.filter((s) => s.is_active);
    const openStores = activeStores.filter((s) => isStoreOpenNow(s));
    const shamStores = activeStores.filter((s) => s.shamcash_enabled);
    const shamIncomplete = shamStores.filter((s) => !s.shamcash_code && !s.shamcash_qr_url);

    return {
      activeStoresCount: activeStores.length,
      openStoresCount: openStores.length,
      productsCount: (prodsRes.data ?? []).length,
      driversCount: (driversRes.data ?? []).length,
      activeAdsCount: (adsRes.data ?? []).length,
      dutyCount: dutyList.length,
      dutyNames: dutyList.map((p) => p.name).join('، '),
      shamEnabledCount: shamStores.length,
      shamIncompleteCount: shamIncomplete.length,
    };
  }, []);

  if (!superAdmin) {
    return (
      <div className="page">
        <ErrorBox message="فحص الجاهزية قبل النشر مخصص للمدير العام فقط." />
      </div>
    );
  }

  if (q.loading || !settings) return <Loading />;
  if (q.error) return <ErrorBox message={q.error} />;

  const d = q.data!;
  const checks: ReadinessCheckItem[] = [
    {
      id: 'fee',
      ok: settings.defaultDeliveryFee > 0,
      title: 'أجرة التوصيل الموحّدة',
      detail:
        settings.defaultDeliveryFee > 0
          ? `مضبوطة على ${money(settings.defaultDeliveryFee, cur)} لجميع المتاجر.`
          : 'الأجرة الحالية 0 ل.س (توصيل مجاني) — تأكد إن كان هذا مقصوداً.',
      actionLabel: 'تعديل',
      onAction: () => onJump('general'),
    },
    {
      id: 'wa',
      ok: Boolean(settings.whatsapp),
      title: 'رقم واتساب الدعم والإدارة',
      detail: settings.whatsapp
        ? `الرقم المضبوط: ${settings.whatsapp}`
        : 'لم يُضبط رقم واتساب الدعم بعد (مهم لزر «نسيت كلمة السر» واستفسارات الطلبات).',
      actionLabel: 'ضبط الرقم',
      onAction: () => onJump('general'),
    },
    {
      id: 'paused',
      ok: !settings.orderingPaused.paused,
      title: 'حالة استقبال الطلبات',
      detail: settings.orderingPaused.paused
        ? 'الطلبات متوقفة مؤقتاً حالياً! أعد تشغيلها قبل الإطلاق.'
        : 'استقبال الطلبات مفعّل وجاهز.',
      actionLabel: 'الإعدادات',
      onAction: () => onJump('general'),
    },
    {
      id: 'area',
      ok: settings.serviceArea.radius_km > 0,
      title: 'نطاق الخدمة الجغرافي',
      detail: `نصف قطر التغطية المضبوط: ${settings.serviceArea.radius_km} كم.`,
      actionLabel: 'مراجعة النطاق',
      onAction: () => onJump('area'),
    },
    {
      id: 'duty',
      ok: d.dutyCount > 0,
      title: 'الصيدلية المناوبة لليوم',
      detail:
        d.dutyCount > 0
          ? `المناوبة اليوم: ${d.dutyNames}`
          : 'لم تُحدّد أي صيدلية مناوبة لليوم بعد.',
      actionLabel: 'جدول الصيدليات',
      onAction: () => onJump('pharmacies'),
    },
    {
      id: 'sham',
      ok: d.shamIncompleteCount === 0,
      title: 'إعدادات شام كاش للمتاجر',
      detail:
        d.shamIncompleteCount > 0
          ? `يوجد ${d.shamIncompleteCount} متجر فعّل شام كاش بدون باركود أو كود تحويل!`
          : `مفعّل ومكتمل في ${d.shamEnabledCount} من أصل ${d.activeStoresCount} متجر.`,
      actionLabel: 'طرق الدفع',
      onAction: () => onJump('payments'),
    },
    {
      id: 'stores',
      ok: d.activeStoresCount > 0 && d.productsCount > 0,
      title: 'المتاجر والمنتجات النشطة',
      detail: `${d.openStoresCount} متجر مفتوح الآن من أصل ${d.activeStoresCount} · ${d.productsCount} منتج متاح.`,
      actionLabel: 'المتاجر',
      onAction: () => onJump('stores'),
    },
    {
      id: 'drivers',
      ok: d.driversCount > 0,
      title: 'السائقون المسجّلون',
      detail:
        d.driversCount > 0
          ? `يوجد ${d.driversCount} سائق مسجّل في المنصة.`
          : 'لا يوجد سائقون مسجّلون بعد!',
      actionLabel: 'السائقون',
      onAction: () => onJump('drivers'),
    },
    {
      id: 'ads',
      ok: d.activeAdsCount > 0,
      title: 'لوحة الإعلانات الرئيسية',
      detail:
        d.activeAdsCount > 0
          ? `يوجد ${d.activeAdsCount} إعلان فعّال في الواجهة الرئيسية.`
          : 'لا توجد إعلانات مضافة بعد (اختياري).',
      actionLabel: 'الإعلانات',
      onAction: () => onJump('ads'),
    },
  ];

  const passed = checks.filter((c) => c.ok).length;
  const pct = Math.round((passed / checks.length) * 100);

  return (
    <div className="page">
      <section className="hero-banner" style={{ marginBottom: 0 }}>
        <div className="store-card__head">
          <div>
            <h2 className="hero-banner__title">✅ فحص الجاهزية قبل النشر</h2>
            <p className="hero-banner__sub">
              اكتمل {passed} من أصل {checks.length} بنود ({pct}%)
            </p>
          </div>
          <button
            type="button"
            className="admin-hdr__logout"
            onClick={() => void q.reload()}
          >
            🔄 إعادة فحص
          </button>
        </div>
      </section>

      {checks.map((item) => (
        <div
          key={item.id}
          className={item.ok ? 'admin-list-card readiness-item readiness-item--ok' : 'admin-list-card readiness-item readiness-item--warn'}
        >
          <div className="store-card__head">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <span style={{ fontSize: 20, lineHeight: 1.1 }}>{item.ok ? '✅' : '⚠️'}</span>
              <div>
                <strong style={{ color: 'var(--primary)', fontSize: 15, display: 'block' }}>
                  {item.title}
                </strong>
                <span className="auth-muted" style={{ fontSize: 13 }}>{item.detail}</span>
              </div>
            </div>
            {item.actionLabel && item.onAction && (
              <button
                type="button"
                className={item.ok ? 'pill-btn btn-sm' : 'sky-pill-btn btn-sm'}
                onClick={item.onAction}
              >
                {item.actionLabel}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
