import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { saveScrollForKey } from '@/lib/scrollMemory';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows } from '@/lib/api';
import { useOrdersRealtime } from '@/lib/realtime';
import { useAction, useLoad } from '@/lib/useLoad';
import { logAudit } from '@/lib/audit';
import { isSuperAdmin } from '@/lib/roles';
import { money } from '@/lib/money';
import { isTodayLocal, minutesSince, timeAgoAr } from '@/lib/timeAgo';
import { fetchTodayDutyPharmacies } from '@/lib/pharmacies';
import { STATUS_LABELS, type OrderStatus } from '@/lib/types';
import { ErrorBox } from '@/components/common';
import { InstallAppCard } from '@/components/InstallAppCard';
import { isStoreOpenNow } from '@/lib/storeHours';
import { AdminAds } from '@/pages/admin/AdminAds';
import { AdminCustomDelivery } from '@/pages/admin/AdminCustomDelivery';
import { AdminReadiness } from '@/pages/admin/AdminReadiness';
import { AdminAuditLog } from '@/pages/admin/AdminAuditLog';
import { AdminBroadcasts } from '@/pages/admin/AdminBroadcasts';
import { AdminCategories } from '@/pages/admin/AdminCategories';
import { AdminDrivers } from '@/pages/admin/AdminDrivers';
import { AdminManagers } from '@/pages/admin/AdminManagers';
import { AdminOrders } from '@/pages/admin/AdminOrders';
import { AdminPayments } from '@/pages/admin/AdminPayments';
import { AdminPharmacies } from '@/pages/admin/AdminPharmacies';
import { AdminPromos } from '@/pages/admin/AdminPromos';
import { AdminReports } from '@/pages/admin/AdminReports';
import { AdminSettings } from '@/pages/admin/AdminSettings';
import { AdminStores } from '@/pages/admin/AdminStores';
import { AdminTickets } from '@/pages/admin/AdminTickets';
import { AdminUsers } from '@/pages/admin/AdminUsers';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

type MainTab = 'operations' | 'orders' | 'stores' | 'drivers' | 'more';

type MoreSection =
  | null
  | 'reports'
  | 'tickets'
  | 'general'
  | 'categories'
  | 'area'
  | 'payments'
  | 'broadcasts'
  | 'ads'
  | 'pharmacies'
  | 'managers'
  | 'promos'
  | 'users'
  | 'custom_delivery'
  | 'readiness'
  | 'audit';

interface OpsOrderRow {
  id: string;
  order_no: number;
  customer_name: string;
  status: OrderStatus;
  total: number;
  created_at: string;
}

interface DutyPharmacyInfo {
  name: string;
  duty_hours?: string | null;
}

interface OpsData {
  newOrders: number;
  preparingOrders: number;
  onTheWayOrders: number;
  deliveredToday: number;
  salesToday: number;
  lateOrders: number;
  onlineDrivers: number;
  totalDrivers: number;
  openStores: number;
  totalStores: number;
  openTickets: number;
  dutyPharmacies: DutyPharmacyInfo[];
  recentOrders: OpsOrderRow[];
}

const MORE_META: Record<Exclude<MoreSection, null>, { icon: string; title: string }> = {
  reports: { icon: '📊', title: 'التقرير والحسابات' },
  tickets: { icon: '🛟', title: 'الشكاوى والدعم' },
  general: { icon: '⚙️', title: 'الإعدادات العامة' },
  categories: { icon: '📦', title: 'الأقسام والخدمات المباشرة' },
  area: { icon: '🧭', title: 'نطاق الخدمة' },
  payments: { icon: '💳', title: 'طرق الدفع' },
  broadcasts: { icon: '📣', title: 'إشعارات عامة' },
  ads: { icon: '📢', title: 'الإعلانات' },
  pharmacies: { icon: '🩺', title: 'الصيدليات المناوبة' },
  managers: { icon: '👑', title: 'المدراء' },
  promos: { icon: '🏷️', title: 'أكواد الخصم' },
  users: { icon: '👥', title: 'المستخدمون والحظر وكلمات السر' },
  custom_delivery: { icon: '🛵', title: 'طلبات التوصيل الخاص' },
  readiness: { icon: '✅', title: 'فحص الجاهزية قبل النشر' },
  audit: { icon: '📜', title: 'سجل التدقيق' },
};

export function AdminPage() {
  const { account } = useAuth();
  const { settings, reload: reloadSettings } = useSettings();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const cur = settings?.currency ?? 'ل.س';
  const superAdmin = account ? isSuperAdmin(account.roles) : false;

  const rawTab = searchParams.get('tab') || 'operations';
  const tab: MainTab =
    rawTab === 'orders' || rawTab === 'stores' || rawTab === 'drivers' || rawTab === 'more'
      ? rawTab
      : 'operations';

  const rawSec = searchParams.get('sec');
  const moreSection: MoreSection =
    rawSec && Object.prototype.hasOwnProperty.call(MORE_META, rawSec)
      ? (rawSec as Exclude<MoreSection, null>)
      : null;
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const [quickPauseMsg, setQuickPauseMsg] = useState('');
  const pauseAct = useAction();

  async function toggleOrderingPaused(nextPaused: boolean, customMsg?: string) {
    if (!superAdmin) return;
    const msg =
      (customMsg ?? settings?.orderingPaused.message ?? '').trim() ||
      'خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.';
    const ok = await pauseAct.run(async () => {
      const { error } = await sb()
        .from('app_settings')
        .upsert(
          [
            {
              key: 'ordering_paused',
              value: { paused: nextPaused, message: msg },
              audience: 'public',
            },
          ],
          { onConflict: 'key' },
        );
      if (error) throw error;
      await logAudit({
        actorName: account?.fullName || account?.phone || 'المدير العام',
        action: nextPaused ? 'pause_orders' : 'resume_orders',
        entityType: 'app_settings',
        entityId: 'ordering_paused',
        details: { paused: nextPaused, message: msg },
      });
    });
    if (ok) {
      setPauseModalOpen(false);
      await reloadSettings();
    }
  }

  function openMoreSection(sub: Exclude<MoreSection, null>) {
    // حفظ موضع التمرير في قائمة «المزيد» قبل الدخول لأي قسم فرعي
    saveScrollForKey('/admin?tab=more', window.scrollY);
    navigate(`/admin?tab=more&sec=${sub}`, { state: { fromMore: true } });
  }

  function closeMoreSection() {
    const fromMore = Boolean((location.state as { fromMore?: boolean } | null)?.fromMore);
    if (fromMore && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/admin?tab=more', { state: { restoreScroll: true } });
    }
    void ops.reload();
  }

  function goTab(next: MainTab, sub: MoreSection = null) {
    if (next === 'more' && sub) {
      navigate(`/admin?tab=more&sec=${sub}`);
    } else {
      navigate(`/admin?tab=${next}`, { state: { restoreScroll: true } });
    }
  }

  const ops = useLoad<OpsData>(
    async () => {
      const client = sb();
      const [ordersRes, storesRes, shiftsRes, driverRolesRes, ticketsRes, pharmRes] =
        await Promise.all([
          client
            .from('orders')
            .select('id, order_no, customer_name, status, total, created_at')
            .order('created_at', { ascending: false })
            .limit(120),
          client.from('stores').select('id, is_open, is_active, is_direct_category, auto_schedule_enabled, open_time, close_time').eq('is_active', true),
          client.from('driver_shifts').select('driver_id, is_online'),
          client.from('user_roles').select('user_id').eq('role', 'driver'),
          client.from('tickets').select('id, status').neq('status', 'resolved'),
          fetchTodayDutyPharmacies(),
        ]);

      const ordersList = rows<OpsOrderRow>(ordersRes);
      const storesList = storesRes.error
        ? []
        : ((storesRes.data ?? []) as Array<{ id: string; is_open: boolean }>);
      const shiftsList = shiftsRes.error
        ? []
        : ((shiftsRes.data ?? []) as Array<{ driver_id: string; is_online: boolean }>);
      const roleDrivers = driverRolesRes.error
        ? []
        : ((driverRolesRes.data ?? []) as Array<{ user_id: string }>);
      const openTickets = ticketsRes.error ? 0 : (ticketsRes.data ?? []).length;
      const dutyPharmacies: DutyPharmacyInfo[] = pharmRes;

      const newOrders = ordersList.filter((o) => o.status === 'pending').length;
      const preparingOrders = ordersList.filter(
        (o) => o.status === 'accepted' || o.status === 'preparing' || o.status === 'ready',
      ).length;
      const onTheWayOrders = ordersList.filter((o) => o.status === 'on_the_way').length;
      const deliveredTodayList = ordersList.filter(
        (o) => o.status === 'delivered' && isTodayLocal(o.created_at),
      );
      const salesToday = deliveredTodayList.reduce((acc, o) => acc + Number(o.total || 0), 0);
      const lateOrders = ordersList.filter(
        (o) =>
          (o.status === 'pending' ||
            o.status === 'accepted' ||
            o.status === 'preparing' ||
            o.status === 'ready' ||
            o.status === 'on_the_way') &&
          minutesSince(o.created_at) >= 30,
      ).length;

      const totalDriverIds = new Set([
        ...roleDrivers.map((r) => r.user_id),
        ...shiftsList.map((s) => s.driver_id),
      ]);
      const onlineDrivers = shiftsList.filter((s) => s.is_online).length;

      return {
        newOrders,
        preparingOrders,
        onTheWayOrders,
        deliveredToday: deliveredTodayList.length,
        salesToday,
        lateOrders,
        onlineDrivers,
        totalDrivers: totalDriverIds.size,
        openStores: storesList.filter((s) => s.is_open).length,
        totalStores: storesList.length,
        openTickets,
        dutyPharmacies,
        recentOrders: ordersList.slice(0, 12),
      };
    },
    [],
    20000,
  );

  useOrdersRealtime(async () => {
    await ops.reload();
  }, false);

  const d = ops.data;

  // --- تبويب الطلبات ---
  if (tab === 'orders') {
    return <AdminOrders cur={cur} onManagePharmacies={superAdmin ? () => goTab('more', 'pharmacies') : undefined} />;
  }

  // --- تبويب المحلات ---
  if (tab === 'stores') {
    return <AdminStores cur={cur} />;
  }

  // --- تبويب السائقون ---
  if (tab === 'drivers') {
    return <AdminDrivers cur={cur} />;
  }

  // --- تبويب المزيد ---
  if (tab === 'more') {
    if (moreSection) {
      const meta = MORE_META[moreSection];
      return (
        <div className="page">
          <div className="store-detail-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                className="sq-icon-btn"
                onClick={closeMoreSection}
                aria-label="رجوع"
              >
                →
              </button>
              <h2 className="section-top-bar__title">
                {meta.icon} {meta.title}
              </h2>
            </div>
          </div>

          {moreSection === 'reports' && <AdminReports cur={cur} />}
          {moreSection === 'tickets' && <AdminTickets />}
          {moreSection === 'general' && superAdmin && <AdminSettings mode="general" />}
          {moreSection === 'categories' && <AdminCategories />}
          {moreSection === 'area' && superAdmin && <AdminSettings mode="area" />}
          {moreSection === 'payments' && superAdmin && <AdminPayments cur={cur} />}
          {moreSection === 'broadcasts' && <AdminBroadcasts />}
          {moreSection === 'ads' && superAdmin && <AdminAds />}
          {moreSection === 'custom_delivery' && <AdminCustomDelivery cur={cur} />}
          {moreSection === 'readiness' && superAdmin && (
            <AdminReadiness
              onJump={(t) => {
                if (t === 'stores' || t === 'drivers') goTab(t);
                else openMoreSection(t);
              }}
            />
          )}
          {moreSection === 'pharmacies' && superAdmin && <AdminPharmacies />}
          {moreSection === 'managers' && <AdminManagers />}
          {moreSection === 'promos' && <AdminPromos cur={cur} />}
          {moreSection === 'users' && <AdminUsers />}
          {moreSection === 'audit' && superAdmin && <AdminAuditLog />}
        </div>
      );
    }

    type MoreItem = {
      id: string;
      icon: string;
      title: string;
      sub: string;
      onClick: () => void;
      superOnly?: boolean;
    };

    const menuGroups: Array<{ title: string; items: MoreItem[] }> = [
      {
        title: '📦 الأقسام والمتاجر والعروض',
        items: [
          {
            id: 'categories',
            icon: '📦',
            title: 'الأقسام والخدمات المباشرة',
            sub: superAdmin
              ? 'إدارة الأقسام، إضافة خدمات مباشرة وتعيين مسؤول بالرقم'
              : 'إضافة وتعديل وحذف الأقسام والصور',
            onClick: () => openMoreSection('categories'),
          },
          {
            id: 'ads',
            icon: '📢',
            title: 'لوحة الإعلانات الرئيسية',
            sub: 'للمدير العام فقط · صور وبانرات وعروض المتاجر',
            onClick: () => openMoreSection('ads'),
            superOnly: true,
          },
          {
            id: 'promos',
            icon: '🏷️',
            title: 'أكواد الخصم',
            sub: 'إنشاء كوبونات الخصم ومراقبة استخدامها',
            onClick: () => openMoreSection('promos'),
          },
          {
            id: 'pharmacies',
            icon: '🩺',
            title: 'الصيدليات المناوبة',
            sub: 'للمدير العام فقط · المناوبة اليومية وجدولها',
            onClick: () => openMoreSection('pharmacies'),
            superOnly: true,
          },
        ],
      },
      {
        title: '🧾 العمليات والتقارير والدعم',
        items: [
          {
            id: 'custom_delivery',
            icon: '🛵',
            title: 'طلبات التوصيل الخاص',
            sub: 'متابعة وتعيين السائقين لطلبات «اطلب أي شيء»',
            onClick: () => openMoreSection('custom_delivery'),
          },
          {
            id: 'reports',
            icon: '📊',
            title: 'التقرير والحسابات',
            sub: 'المبيعات وتسوية السائقين',
            onClick: () => openMoreSection('reports'),
          },
          {
            id: 'tickets',
            icon: '🛟',
            title: 'الشكاوى والدعم',
            sub:
              d && d.openTickets > 0
                ? `يوجد ${d.openTickets} شكاوى مفتوحة`
                : 'لا توجد شكاوى مفتوحة',
            onClick: () => openMoreSection('tickets'),
          },
        ],
      },
      {
        title: '👥 المستخدمون والصلاحيات',
        items: [
          {
            id: 'users',
            icon: '👥',
            title: 'بحث المستخدمين والحظر وكلمات السر',
            sub: 'بحث، حظر، والسماح بتعيين كلمة سر جديدة بالرقم',
            onClick: () => openMoreSection('users'),
          },
          {
            id: 'managers',
            icon: '👑',
            title: 'المدراء',
            sub: 'إضافة وإزالة المدراء',
            onClick: () => openMoreSection('managers'),
          },
          {
            id: 'broadcasts',
            icon: '📣',
            title: 'إشعارات عامة',
            sub: 'إرسال إشعار لكل المستخدمين',
            onClick: () => openMoreSection('broadcasts'),
          },
        ],
      },
      {
        title: '⚙️ الإعدادات والأمان',
        items: [
          {
            id: 'general',
            icon: '⚙️',
            title: 'الإعدادات العامة',
            sub: 'أجرة التوصيل، إيقاف الطلبات مؤقتاً، اللافتة وواتساب',
            onClick: () => openMoreSection('general'),
            superOnly: true,
          },
          {
            id: 'area',
            icon: '🧭',
            title: 'نطاق الخدمة',
            sub: 'المنطقة المسموح الطلب منها',
            onClick: () => openMoreSection('area'),
            superOnly: true,
          },
          {
            id: 'payments',
            icon: '💳',
            title: 'طرق الدفع',
            sub: 'متابعة شام كاش لكل المتاجر والإيصالات المعلّقة',
            onClick: () => openMoreSection('payments'),
            superOnly: true,
          },
          {
            id: 'readiness',
            icon: '✅',
            title: 'فحص الجاهزية قبل النشر',
            sub: 'للمدير العام فقط · التأكد من الإعدادات قبل الإطلاق',
            onClick: () => openMoreSection('readiness'),
            superOnly: true,
          },
          {
            id: 'audit',
            icon: '📜',
            title: 'سجل التدقيق',
            sub: 'تتبع كل عمليات الإدارة',
            onClick: () => openMoreSection('audit'),
            superOnly: true,
          },
          {
            id: 'status',
            icon: '📡',
            title: 'حالة النظام',
            sub: 'فحص الاتصال والخدمات (للمدير العام فقط)',
            onClick: () => navigate('/status'),
            superOnly: true,
          },
          {
            id: 'change-password',
            icon: '🔑',
            title: 'تغيير كلمة السر',
            sub: 'تحديث كلمة سر حسابك الشخصي',
            onClick: () => navigate('/change-password'),
          },
        ],
      },
    ];

    return (
      <div className="page">
        <InstallAppCard />
        {menuGroups.map((grp) => {
          const visibleItems = grp.items.filter((m) => !m.superOnly || superAdmin);
          if (visibleItems.length === 0) return null;
          return (
            <section key={grp.title} className="more-group">
              <h3 className="more-group-title">{grp.title}</h3>
              <div className="more-list">
                {visibleItems.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="more-item-card"
                    onClick={m.onClick}
                  >
                    <span className="more-item-card__icon" aria-hidden="true">
                      {m.icon}
                    </span>
                    <div className="more-item-card__text">
                      <strong>{m.title}</strong>
                      <span>{m.sub}</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  // --- التبويب الافتراضي: مركز العمليات ---
  const dutyText =
    d && d.dutyPharmacies.length > 0
      ? d.dutyPharmacies
          .map((p) => (p.duty_hours ? `${p.name} (${p.duty_hours})` : p.name))
          .join('، ')
      : 'لم تُحدد صيدلية مناوبة';

  return (
    <div className="page">
      <div className="section-top-bar">
        <h2 className="section-top-bar__title">📡 مركز العمليات</h2>
        <button type="button" className="live-pill" onClick={() => void ops.reload()}>
          • مباشر
        </button>
      </div>

      <ErrorBox message={ops.error} />

      {/* بطاقة التحكم السريع للمدير العام فقط: إيقاف/تشغيل الطلبات + أجرة التوصيل الموحّدة */}
      {superAdmin ? (
        <section
          className={
            settings?.orderingPaused.paused
              ? 'admin-list-card ops-ctrl-card ops-ctrl-card--paused'
              : 'admin-list-card ops-ctrl-card ops-ctrl-card--live'
          }
        >
          <div className="store-card__head">
            <div>
              <strong style={{ fontSize: 15, color: settings?.orderingPaused.paused ? '#991b1b' : '#14532d' }}>
                {settings?.orderingPaused.paused ? '⏸️ الطلبات متوقفة مؤقتاً' : '▶️ استقبال الطلبات مفعّل'}
              </strong>
              <div className="auth-muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                {settings?.orderingPaused.paused
                  ? settings.orderingPaused.message
                  : `أجرة التوصيل الموحّدة: ${
                      (settings?.defaultDeliveryFee ?? 0) > 0
                        ? money(settings!.defaultDeliveryFee, cur)
                        : 'مجاني'
                    }`}
              </div>
            </div>

            {settings?.orderingPaused.paused ? (
              <button
                type="button"
                className="sky-pill-btn btn-sm"
                disabled={pauseAct.busy}
                onClick={() => void toggleOrderingPaused(false)}
              >
                {pauseAct.busy ? '…' : '▶️ تشغيل الطلبات'}
              </button>
            ) : (
              <button
                type="button"
                className="danger-outline-btn btn-sm"
                disabled={pauseAct.busy}
                onClick={() => {
                  setQuickPauseMsg(
                    settings?.orderingPaused.message || 'خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.',
                  );
                  setPauseModalOpen(true);
                }}
              >
                ⏸️ إيقاف مؤقت
              </button>
            )}
          </div>

          {!settings?.orderingPaused.paused && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
              <button
                type="button"
                className="duty-banner__link"
                style={{ fontSize: 12.5 }}
                onClick={() => goTab('more', 'general')}
              >
                ⚙️ تعديل أجرة التوصيل الموحّدة
              </button>
            </div>
          )}
          <ErrorBox message={pauseAct.error} />
        </section>
      ) : (
        settings?.orderingPaused.paused && (
          <div className="paused-banner" role="alert">
            <strong>⏸️ الطلبات متوقفة مؤقتاً للزبائن</strong>
            <div style={{ fontSize: 13, marginTop: 4 }}>{settings.orderingPaused.message}</div>
          </div>
        )
      )}

      <div className="ops-grid-3">
        <button
          type="button"
          className="ops-card ops-card--blue"
          onClick={() => goTab('orders')}
        >
          <span className="ops-card__icon" aria-hidden="true">🛒</span>
          <strong className="ops-card__val">{d?.newOrders ?? 0}</strong>
          <span className="ops-card__lbl">طلبات جديدة</span>
        </button>

        <button type="button" className="ops-card" onClick={() => goTab('orders')}>
          <span className="ops-card__icon" aria-hidden="true">👨‍🍳</span>
          <strong className="ops-card__val">{d?.preparingOrders ?? 0}</strong>
          <span className="ops-card__lbl">قيد التجهيز</span>
        </button>

        <button type="button" className="ops-card" onClick={() => goTab('orders')}>
          <span className="ops-card__icon" aria-hidden="true">🛵</span>
          <strong className="ops-card__val">{d?.onTheWayOrders ?? 0}</strong>
          <span className="ops-card__lbl">جاري التوصيل</span>
        </button>

        <button type="button" className="ops-card" onClick={() => goTab('orders')}>
          <span className="ops-card__icon" aria-hidden="true">✅</span>
          <strong className="ops-card__val">{d?.deliveredToday ?? 0}</strong>
          <span className="ops-card__lbl">مسلّمة اليوم</span>
        </button>

        <button
          type="button"
          className="ops-card"
          onClick={() => goTab('more', 'reports')}
        >
          <span className="ops-card__icon" aria-hidden="true">💰</span>
          <strong className="ops-card__val">{money(d?.salesToday ?? 0, cur)}</strong>
          <span className="ops-card__lbl">مبيعات اليوم</span>
        </button>

        <button type="button" className="ops-card" onClick={() => goTab('orders')}>
          <span className="ops-card__icon" aria-hidden="true">⏰</span>
          <strong className="ops-card__val">{d?.lateOrders ?? 0}</strong>
          <span className="ops-card__lbl">طلبات متأخرة</span>
        </button>

        <button type="button" className="ops-card" onClick={() => goTab('drivers')}>
          <span className="ops-card__icon" aria-hidden="true">🟢</span>
          <strong className="ops-card__val">
            {d ? `${d.onlineDrivers}/${d.totalDrivers}` : '0/0'}
          </strong>
          <span className="ops-card__lbl">سائقون على الدوام</span>
        </button>

        <button type="button" className="ops-card" onClick={() => goTab('stores')}>
          <span className="ops-card__icon" aria-hidden="true">🏪</span>
          <strong className="ops-card__val">
            {d ? `${d.openStores}/${d.totalStores}` : '0/0'}
          </strong>
          <span className="ops-card__lbl">متاجر مفتوحة</span>
        </button>

        <button
          type="button"
          className="ops-card"
          onClick={() => goTab('more', 'tickets')}
        >
          <span className="ops-card__icon" aria-hidden="true">🛟</span>
          <strong className="ops-card__val">{d?.openTickets ?? 0}</strong>
          <span className="ops-card__lbl">شكاوى مفتوحة</span>
        </button>
      </div>

      <div className="duty-banner">
        <span>
          🩺 <strong>المناوبة اليوم:</strong> {dutyText}
        </span>{' '}
        {superAdmin && (
          <button
            type="button"
            className="duty-banner__link"
            onClick={() => goTab('more', 'pharmacies')}
          >
            إدارة
          </button>
        )}
      </div>

      <div className="sec-title">
        <span>آخر الطلبات (مباشر)</span>
      </div>

      {(d?.recentOrders ?? []).length === 0 ? (
        <div className="empty-box">لا توجد طلبات حتى الآن.</div>
      ) : (
        (d?.recentOrders ?? []).map((o) => (
          <button
            key={o.id}
            type="button"
            className="live-order-card"
            onClick={() => goTab('orders')}
          >
            <div className="live-order-card__right">
              <strong>
                #{o.order_no} · {o.customer_name || 'زبون'}
              </strong>
              <span>{timeAgoAr(o.created_at)}</span>
            </div>
            <div className="live-order-card__left">
              <span className={`badge badge--${o.status}`}>
                {STATUS_LABELS[o.status] ?? o.status}
              </span>
              <strong>{money(o.total, cur)}</strong>
            </div>
          </button>
        ))
      )}

      {/* نافذة إيقاف الطلبات مؤقتاً للمدير العام فقط */}
      {superAdmin && pauseModalOpen && (
        <div className="sheet-backdrop" onClick={() => setPauseModalOpen(false)}>
          <div className="sheet-panel sheet-panel--sand auth-form" onClick={(e) => e.stopPropagation()}>
            <h3 className="auth-title" style={{ margin: 0 }}>⏸️ إيقاف الطلبات مؤقتاً</h3>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
              ستظهر هذه الرسالة فوراً للزبائن ولن يتمكن أحد من إرسال طلبات جديدة حتى تعيد التشغيل:
            </p>
            <input
              className="auth-input"
              style={{ background: '#ffffff' }}
              placeholder="مثال: الخدمة متوقفة مؤقتاً بسبب الضغط، نعود خلال نصف ساعة."
              value={quickPauseMsg}
              onChange={(e) => setQuickPauseMsg(e.target.value)}
            />
            <ErrorBox message={pauseAct.error} />
            <div className="row">
              <button
                type="button"
                className="danger-outline-btn"
                style={{ flex: 1, padding: '11px 14px', fontSize: 15 }}
                disabled={pauseAct.busy}
                onClick={() => void toggleOrderingPaused(true, quickPauseMsg)}
              >
                {pauseAct.busy ? 'جارٍ الإيقاف…' : 'تأكيد إيقاف الطلبات'}
              </button>
              <button
                type="button"
                className="pill-btn"
                style={{ padding: '11px 16px' }}
                onClick={() => setPauseModalOpen(false)}
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
