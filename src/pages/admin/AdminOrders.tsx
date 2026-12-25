import { useEffect, useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows, setOrderStatus } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { useOrdersRealtime } from '@/lib/realtime';
import { useAction, useLoad } from '@/lib/useLoad';
import { directionsLink } from '@/lib/geo';
import { money } from '@/lib/money';
import { fetchTodayDutyPharmacies } from '@/lib/pharmacies';
import { isTodayLocal, minutesSince, timeAgoAr } from '@/lib/timeAgo';
import type { Order, OrderStatus } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';

interface DriverOption {
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  is_online: boolean;
}

interface PaymentRow {
  order_id: string;
  method: string;
  proof_url: string | null;
  status: string;
  rejection_reason?: string | null;
}

const ACTIVE_STATUSES: ReadonlyArray<OrderStatus> = [
  'pending',
  'accepted',
  'preparing',
  'ready',
  'on_the_way',
];

const PAY_REJECT_REASONS = ['لم يتم الدفع', 'المبلغ ناقص', 'الصورة غير واضحة'];
const ORDER_REJECT_REASONS = ['المنتج غير متوفر', 'المتجر مزدحم حالياً', 'خارج وقت الدوام'];

function waUrl(phone: string | null | undefined, text: string): string | null {
  if (!phone) return null;
  let d = phone.replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('09') && d.length === 10) d = `963${d.slice(1)}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

function shortStatusLabel(o: Order): string {
  if (o.status === 'pending') return 'جديد';
  if (o.status === 'on_the_way') return 'في الطريق';
  if (o.status === 'delivered') return 'تم التسليم';
  if (o.status === 'cancelled') return 'ملغي';
  if (o.status === 'rejected') return 'مرفوض';
  if (o.driver_id) return 'تم تعيين سائق';
  if (o.status === 'ready') return 'جاهز للاستلام';
  return 'قيد التجهيز';
}

function storeOrderMessage(o: Order, cur: string): string {
  const lines = (o.order_items ?? []).map((it) => `• ${it.name} × ${it.qty}`).join('\n');
  return `طلب جديد #${o.order_no}\nالزبون: ${o.customer_name}\n${lines}\nقيمة المنتجات: ${money(o.items_total, cur)}`;
}

export function AdminOrders({
  cur,
  onManagePharmacies,
}: {
  cur: string;
  onManagePharmacies?: () => void;
}) {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير النظام';
  const [filter, setFilter] = useState<'active' | 'finished'>('active');
  const [proofModal, setProofModal] = useState<string | null>(null);
  const [assignOrder, setAssignOrder] = useState<Order | null>(null);
  const [rejectPayOrder, setRejectPayOrder] = useState<Order | null>(null);
  const [rejectOrderTarget, setRejectOrderTarget] = useState<Order | null>(null);
  const [customReason, setCustomReason] = useState('');
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const q = useLoad(
    async () =>
      rows<Order>(
        await sb()
          .from('orders')
          .select('*, stores(name, phone), order_items(*)')
          .order('created_at', { ascending: false })
          .limit(80),
      ),
    [],
    15000,
  );

  const driversQ = useLoad<DriverOption[]>(
    async () => {
      const [roleRes, shiftRes] = await Promise.all([
        sb().from('user_roles').select('user_id').eq('role', 'driver'),
        sb()
          .from('driver_shifts')
          .select('driver_id, driver_name, driver_phone, is_online')
          .order('is_online', { ascending: false })
          .order('updated_at', { ascending: false }),
      ]);

      const shifts = shiftRes.error ? [] : ((shiftRes.data ?? []) as DriverOption[]);
      const roleIds = roleRes.error
        ? []
        : ((roleRes.data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);

      const shiftMap = new Map(shifts.map((s) => [s.driver_id, s]));
      const allIds = Array.from(new Set([...shifts.map((s) => s.driver_id), ...roleIds]));

      let profileMap = new Map<string, { full_name: string; phone: string }>();
      if (allIds.length > 0) {
        const profRes = await sb()
          .from('profiles')
          .select('id, full_name, phone')
          .in('id', allIds);
        if (!profRes.error && profRes.data) {
          for (const p of profRes.data as Array<{ id: string; full_name: string; phone: string }>) {
            profileMap.set(p.id, { full_name: p.full_name, phone: p.phone });
          }
        }
      }

      const merged: DriverOption[] = allIds.map((id) => {
        const s = shiftMap.get(id);
        const p = profileMap.get(id);
        return {
          driver_id: id,
          driver_name: s?.driver_name || p?.full_name || p?.phone || 'سائق',
          driver_phone: s?.driver_phone || p?.phone || '',
          is_online: Boolean(s?.is_online),
        };
      });

      merged.sort((a, b) => Number(b.is_online) - Number(a.is_online) || a.driver_name.localeCompare(b.driver_name, 'ar'));
      return merged;
    },
    [],
    20000,
  );

  const paymentsQ = useLoad(
    async () =>
      rows<PaymentRow>(
        await sb()
          .from('order_payments')
          .select('order_id, method, proof_url, status, rejection_reason')
          .order('created_at', { ascending: false })
          .limit(120),
      ),
    [],
    15000,
  );

  const dutyQ = useLoad(() => fetchTodayDutyPharmacies(), [], 60000);

  useOrdersRealtime(async () => {
    await q.reload();
    await paymentsQ.reload();
  }, true);

  const payMap = new Map<string, PaymentRow>();
  for (const p of paymentsQ.data ?? []) {
    payMap.set(p.order_id, p);
  }

  const drivers = driversQ.data ?? [];
  const driverById = new Map(drivers.map((d) => [d.driver_id, d]));

  const allOrders = q.data ?? [];
  const newCount = allOrders.filter((o) => o.status === 'pending').length;
  const activeOrders = allOrders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const finishedOrders = allOrders.filter((o) => !ACTIVE_STATUSES.includes(o.status));
  const deliveredTodayCount = allOrders.filter(
    (o) => o.status === 'delivered' && isTodayLocal(o.created_at),
  ).length;

  const displayed = filter === 'active' ? activeOrders : finishedOrders;
  const dutyList = dutyQ.data ?? [];

  async function reloadAll() {
    await Promise.all([q.reload(), paymentsQ.reload()]);
  }

  async function acceptOrder(o: Order) {
    const ok = await act.run(async () => {
      await setOrderStatus(o.id, 'accepted');
      await logAudit({
        actorName,
        action: 'accept_order',
        entityType: 'orders',
        entityId: String(o.order_no),
      });
    });
    if (ok) {
      setToast('تم قبول الطلب ✅');
      await reloadAll();
    }
  }

  async function assignDriverToOrder(o: Order, driver: DriverOption) {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_assign_driver', {
        p_order_id: o.id,
        p_driver_id: driver.driver_id,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'assign_driver',
        entityType: 'orders',
        entityId: String(o.order_no),
        details: { driver_name: driver.driver_name, driver_phone: driver.driver_phone },
      });
    });
    if (ok) {
      setAssignOrder(null);
      setToast('تم تعيين السائق ✅');
      await reloadAll();
    }
  }

  async function approvePayment(o: Order) {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('review_order_payment', {
        p_order_id: o.id,
        p_status: 'approved',
        p_reason: null,
      });
      if (error) throw error;
      if (o.status === 'pending') {
        await setOrderStatus(o.id, 'accepted');
      }
      await logAudit({
        actorName,
        action: 'review_shamcash',
        entityType: 'order_payments',
        entityId: String(o.order_no),
        details: { status: 'approved' },
      });
    });
    if (ok) {
      setToast('تم تأكيد دفع شام كاش ✅');
      await reloadAll();
    }
  }

  async function confirmRejectPayment(reason: string) {
    if (!rejectPayOrder) return;
    const clean = reason.trim() || 'لم يتم الدفع';
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('review_order_payment', {
        p_order_id: rejectPayOrder.id,
        p_status: 'rejected',
        p_reason: clean,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'review_shamcash',
        entityType: 'order_payments',
        entityId: String(rejectPayOrder.order_no),
        details: { status: 'rejected', reason: clean },
      });
      setRejectPayOrder(null);
      setCustomReason('');
    });
    if (ok) {
      setToast('تم رفض الإيصال وإشعار الزبون');
      await reloadAll();
    }
  }

  async function confirmRejectOrder(reason: string) {
    if (!rejectOrderTarget) return;
    const clean = reason.trim() || 'تعذّر تلبية الطلب';
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('reject_order_with_reason', {
        p_order_id: rejectOrderTarget.id,
        p_reason: clean,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'reject_order',
        entityType: 'orders',
        entityId: String(rejectOrderTarget.order_no),
        details: { reason: clean },
      });
      setRejectOrderTarget(null);
      setCustomReason('');
    });
    if (ok) {
      setToast('تم رفض الطلب');
      await reloadAll();
    }
  }

  async function cancelOrderQuick(o: Order) {
    if (!window.confirm(`هل تريد إلغاء الطلب #${o.order_no}؟`)) return;
    const ok = await act.run(async () => {
      await setOrderStatus(o.id, 'cancelled', 'تم الإلغاء من الإدارة');
      await logAudit({
        actorName,
        action: 'cancel_order',
        entityType: 'orders',
        entityId: String(o.order_no),
      });
    });
    if (ok) {
      setToast('تم إلغاء الطلب');
      await reloadAll();
    }
  }

  return (
    <div className="page">
      {/* 3 بطاقات ملخص الطلبات */}
      <div className="ops-grid-3">
        <div className="ops-card ops-card--blue">
          <span className="ops-card__icon" aria-hidden="true">🛒</span>
          <strong className="ops-card__val">{newCount}</strong>
          <span className="ops-card__lbl">جديد</span>
        </div>
        <div className="ops-card ops-card--green">
          <span className="ops-card__icon" aria-hidden="true">🛵</span>
          <strong className="ops-card__val">{activeOrders.length}</strong>
          <span className="ops-card__lbl">جارية</span>
        </div>
        <div className="ops-card ops-card--warm">
          <span className="ops-card__icon" aria-hidden="true">✅</span>
          <strong className="ops-card__val">{deliveredTodayCount}</strong>
          <span className="ops-card__lbl">تم اليوم</span>
        </div>
      </div>

      {/* شريط الصيدليات المناوبة */}
      <div className="duty-banner">
        <span>
          🩺 <strong>المناوبة اليوم:</strong>{' '}
          {dutyList.length > 0
            ? dutyList.map((p) => (p.duty_hours ? `${p.name} (${p.duty_hours})` : p.name)).join('، ')
            : 'لم تُحدّد'}
        </span>{' '}
        {onManagePharmacies && (
          <button type="button" className="duty-banner__link" onClick={onManagePharmacies}>
            إدارة
          </button>
        )}
      </div>

      {/* أزرار التصفية: الجارية / المنتهية */}
      <div className="pill-filter-row">
        <button
          type="button"
          className={filter === 'active' ? 'pill-btn pill-btn--active' : 'pill-btn'}
          onClick={() => setFilter('active')}
        >
          الجارية ({activeOrders.length})
        </button>
        <button
          type="button"
          className={filter === 'finished' ? 'pill-btn pill-btn--active' : 'pill-btn'}
          onClick={() => setFilter('finished')}
        >
          المنتهية ({finishedOrders.length})
        </button>
      </div>

      {q.loading && <Loading />}
      <ErrorBox message={q.error ?? act.error} />

      {displayed.map((o) => {
        const pay = payMap.get(o.id);
        const isShamCash = pay?.method === 'shamcash';
        const shamPending = isShamCash && pay?.status === 'pending';
        const shamRejected = isShamCash && pay?.status === 'rejected';
        const shamApproved = isShamCash && pay?.status === 'approved';
        const payOk = !isShamCash || shamApproved || o.payment_status === 'paid';

        const mins = minutesSince(o.created_at);
        const isFinished = !ACTIVE_STATUSES.includes(o.status);
        const isUnacceptedLate = o.status === 'pending' && mins >= 10;
        const isDeliveryLate = !isFinished && o.status !== 'pending' && mins >= 35;
        const isLate = isUnacceptedLate || isDeliveryLate;

        const drv = o.driver_id ? driverById.get(o.driver_id) : undefined;
        const items = o.order_items ?? [];
        const storeName = o.stores?.name ?? 'متجر';

        const storeWa = waUrl(o.stores?.phone, storeOrderMessage(o, cur));
        const custWa = waUrl(o.customer_phone, `مرحباً، بخصوص طلبك #${o.order_no} من اتصل نصل`);
        const drvWa = waUrl(drv?.driver_phone, `🔔 لديك طلب #${o.order_no} من ${storeName} للزبون ${o.customer_name}`);

        const cardCls = isLate
          ? 'oc-card oc-card--late'
          : o.status === 'pending'
            ? 'oc-card oc-card--new'
            : 'oc-card';

        return (
          <section key={o.id} className={cardCls}>
            {/* سطر الرقم والحالة والوقت */}
            <div className="oc-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong className="oc-no">#{o.order_no}</strong>
                <span className={`badge badge--${o.status}`}>{shortStatusLabel(o)}</span>
              </div>
              <span className="auth-muted" style={{ fontSize: 12 }}>
                {timeAgoAr(o.created_at)}
              </span>
            </div>

            {/* شارة التأخر الحمراء مثل mare-main */}
            {isLate && (
              <div>
                <span className="ord-late-pill">
                  ⏱️ {isUnacceptedLate ? 'لم يُقبل بعد' : 'تأخر التسليم'}
                </span>
              </div>
            )}

            {/* بيانات الزبون والعنوان */}
            <div className="oc-customer">
              <strong className="oc-customer__name">{o.customer_name || 'زبون'}</strong>{' '}
              {o.customer_phone && (
                <span className="auth-muted auth-ltr" style={{ fontSize: 13 }}>
                  {o.customer_phone}
                </span>
              )}
              {o.address_details && (
                <div className="auth-muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                  📍 {o.address_details}
                </div>
              )}
            </div>

            {/* شريط المتجر والمنتجات */}
            <div className="ord-store-strip">
              <strong>{storeName}</strong>{' '}
              {items.length > 0 && (
                <span className="auth-muted">
                  {items.map((it) => `${it.name} × ${it.qty}`).join('، ')}
                </span>
              )}
            </div>

            {o.notes && (
              <div style={{ background: '#fef9c3', padding: '6px 10px', borderRadius: 10, fontSize: 12.5 }}>
                <strong>📝 ملاحظة:</strong> {o.notes}
              </div>
            )}

            {/* تفصيل المبلغ وطريقة الدفع */}
            <div className="oc-price-row">
              <div>
                <div style={{ fontSize: 13.5, color: 'var(--primary)', fontWeight: 700 }}>
                  {money(o.items_total, cur)} + توصيل {money(o.delivery_fee, cur)}
                </div>
                <div className="auth-muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                  {isShamCash
                    ? shamApproved
                      ? '✅ شام كاش — تم تأكيد الدفع'
                      : shamRejected
                        ? '❌ شام كاش — الإيصال مرفوض (بانتظار الإعادة)'
                        : '⏳ شام كاش — بانتظار مراجعة الإيصال'
                    : '💵 كاش عند الاستلام'}
                </div>
              </div>
              <strong className="oc-total">{money(o.total, cur)}</strong>
            </div>

            {/* السائق المعيّن */}
            {drv && (
              <div className="ord-driver-strip">
                🛵 <strong>{drv.driver_name}</strong>
              </div>
            )}

            {/* مراجعة إيصال شام كاش عند وجوده */}
            {isShamCash && (
              <div className="oc-sham-box">
                <div className="store-card__head">
                  <strong style={{ fontSize: 13, color: 'var(--primary)' }}>📲 إيصال شام كاش</strong>
                  {pay?.proof_url && (
                    <button
                      type="button"
                      className="pill-btn btn-sm"
                      onClick={() => setProofModal(pay.proof_url!)}
                    >
                      عرض الإيصال 🖼️
                    </button>
                  )}
                </div>
                {shamPending && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="sky-pill-btn"
                      style={{ flex: 1, padding: '10px 12px' }}
                      disabled={act.busy}
                      onClick={() => void approvePayment(o)}
                    >
                      ✅ تأكيد الدفع
                    </button>
                    <button
                      type="button"
                      className="pill-btn"
                      style={{ padding: '10px 14px' }}
                      disabled={act.busy}
                      onClick={() => {
                        setCustomReason('');
                        setRejectPayOrder(o);
                      }}
                    >
                      رفض الإيصال
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* الأزرار الرئيسية البسيطة تماماً مثل mare-main */}
            {!isFinished && (
              <div className="ord-actions-grid">
                {o.status === 'pending' && payOk && (
                  <button
                    type="button"
                    className="oc-big-btn oc-big-btn--blue"
                    disabled={act.busy}
                    onClick={() => void acceptOrder(o)}
                  >
                    ✅ قبول
                  </button>
                )}

                {['pending', 'accepted', 'preparing', 'ready'].includes(o.status) && payOk && (
                  <button
                    type="button"
                    className={
                      o.driver_id
                        ? 'oc-big-btn oc-big-btn--outline'
                        : 'oc-big-btn oc-big-btn--blue'
                    }
                    disabled={act.busy}
                    onClick={() => setAssignOrder(o)}
                  >
                    🛵 {o.driver_id ? 'تغيير السائق' : 'تعيين سائق'}
                  </button>
                )}

                {o.status === 'pending' && (
                  <button
                    type="button"
                    className="oc-big-btn oc-big-btn--outline"
                    disabled={act.busy}
                    onClick={() => {
                      setCustomReason('');
                      setRejectOrderTarget(o);
                    }}
                  >
                    رفض
                  </button>
                )}
              </div>
            )}

            {/* أزرار التواصل والخريطة والتنبيه والحذف المرتبة */}
            <div className="ord-sec-row">
              {storeWa && (
                <a className="oc-chip-btn" href={storeWa} target="_blank" rel="noopener noreferrer">
                  💬 {storeName}
                </a>
              )}
              {custWa && (
                <a className="oc-chip-btn" href={custWa} target="_blank" rel="noopener noreferrer">
                  💬 الزبون
                </a>
              )}
              <a
                className="oc-chip-btn"
                href={directionsLink(o)}
                target="_blank"
                rel="noopener noreferrer"
              >
                📍 فتح الموقع على الخريطة
              </a>
              {drvWa && !isFinished && (
                <a className="oc-chip-btn" href={drvWa} target="_blank" rel="noopener noreferrer">
                  🔔 نبّه السائق
                </a>
              )}
              {!isFinished && (
                <button
                  type="button"
                  className="oc-chip-btn oc-chip-btn--danger"
                  title="إلغاء الطلب"
                  aria-label="إلغاء الطلب"
                  disabled={act.busy}
                  onClick={() => void cancelOrderQuick(o)}
                >
                  🗑️
                </button>
              )}
            </div>
          </section>
        );
      })}

      {!q.loading && displayed.length === 0 && (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد طلبات.
        </div>
      )}

      {/* نافذة اختيار السائق السفلية مثل mare-main */}
      {assignOrder && (
        <div className="sheet-backdrop" onClick={() => setAssignOrder(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 12px', color: 'var(--primary)', fontSize: 18 }}>
              🛵 اختر السائق · طلب #{assignOrder.order_no}
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {drivers.length === 0 ? (
                <div className="empty-box">لا يوجد سائقون مسجّلون بعد.</div>
              ) : (
                drivers.map((d) => {
                  const isCurrent = assignOrder.driver_id === d.driver_id;
                  return (
                    <div key={d.driver_id} className="driver-pick-row">
                      <div>
                        <strong style={{ color: 'var(--primary)', fontSize: 16 }}>
                          {d.driver_name}
                        </strong>
                        <div className="auth-muted" style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                          <span className={d.is_online ? 'online-dot online-dot--on' : 'online-dot'} />
                          {d.is_online ? 'متصل — على الدوام' : 'غير متصل'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={d.is_online && !isCurrent ? 'sky-pill-btn' : 'pill-btn'}
                        disabled={act.busy}
                        onClick={() => void assignDriverToOrder(assignOrder, d)}
                      >
                        {isCurrent ? '✓ الحالي' : 'تعيين'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              className="pill-btn"
              style={{ width: '100%', padding: '12px 16px', marginTop: 14, fontSize: 16 }}
              onClick={() => setAssignOrder(null)}
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* نافذة عرض إيصال شام كاش */}
      {proofModal && (
        <div className="sheet-backdrop" onClick={() => setProofModal(null)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <strong style={{ display: 'block', marginBottom: 10, color: 'var(--primary)' }}>
              إيصال تحويل شام كاش
            </strong>
            <img
              src={proofModal}
              alt="إيصال التحويل"
              style={{ width: '100%', maxHeight: '65dvh', objectFit: 'contain', borderRadius: 12 }}
            />
            <button
              type="button"
              className="pill-btn"
              style={{ width: '100%', marginTop: 12, padding: '11px 16px' }}
              onClick={() => setProofModal(null)}
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* نافذة أسباب رفض إيصال شام كاش */}
      {rejectPayOrder && (
        <div className="sheet-backdrop" onClick={() => setRejectPayOrder(null)}>
          <div className="sheet-panel auth-form" onClick={(e) => e.stopPropagation()}>
            <h3 className="auth-title" style={{ margin: 0 }}>
              رفض إيصال الدفع — طلب #{rejectPayOrder.order_no}
            </h3>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
              يبقى الطلب مفتوحاً ويظهر السبب للزبون لإعادة رفع الإيصال:
            </p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {PAY_REJECT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  className="pill-btn"
                  disabled={act.busy}
                  onClick={() => void confirmRejectPayment(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="أو اكتب سبباً آخر…"
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
            />
            <div className="row">
              <button
                type="button"
                className="danger-outline-btn"
                style={{ flex: 1, padding: '10px 14px' }}
                disabled={!customReason.trim() || act.busy}
                onClick={() => void confirmRejectPayment(customReason)}
              >
                تأكيد رفض الإيصال
              </button>
              <button type="button" className="pill-btn" onClick={() => setRejectPayOrder(null)}>
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة أسباب رفض الطلب نهائياً */}
      {rejectOrderTarget && (
        <div className="sheet-backdrop" onClick={() => setRejectOrderTarget(null)}>
          <div className="sheet-panel auth-form" onClick={(e) => e.stopPropagation()}>
            <h3 className="auth-title" style={{ margin: 0 }}>
              رفض الطلب نهائياً — #{rejectOrderTarget.order_no}
            </h3>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {ORDER_REJECT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  className="pill-btn"
                  disabled={act.busy}
                  onClick={() => void confirmRejectOrder(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="أو اكتب سبب الرفض…"
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
            />
            <div className="row">
              <button
                type="button"
                className="danger-outline-btn"
                style={{ flex: 1, padding: '10px 14px' }}
                disabled={!customReason.trim() || act.busy}
                onClick={() => void confirmRejectOrder(customReason)}
              >
                تأكيد رفض الطلب
              </button>
              <button type="button" className="pill-btn" onClick={() => setRejectOrderTarget(null)}>
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="mare-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
