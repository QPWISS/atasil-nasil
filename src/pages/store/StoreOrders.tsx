import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows, setOrderStatus } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { playBeep, useOrdersRealtime } from '@/lib/realtime';
import { useAction, useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import { timeAgoAr } from '@/lib/timeAgo';
import type { Order, OrderStatus } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';

interface PaymentRow {
  order_id: string;
  method: string;
  proof_url: string | null;
  status: string;
  rejection_reason?: string | null;
}

interface DriverOption {
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  is_online: boolean;
}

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
  if (o.driver_id) return 'تم تعيين سائق';
  if (o.status === 'ready') return 'جاهز للاستلام';
  return 'قيد التجهيز';
}

export function StoreOrders({ storeId, cur }: { storeId: string; cur: string }) {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير متجر';
  const act = useAction();

  const [ackIds, setAckIds] = useState<Set<string>>(() => new Set());
  const [assignOrder, setAssignOrder] = useState<Order | null>(null);
  const [proofModal, setProofModal] = useState<string | null>(null);
  const [rejectPayOrder, setRejectPayOrder] = useState<Order | null>(null);
  const [rejectOrderTarget, setRejectOrderTarget] = useState<Order | null>(null);
  const [customReason, setCustomReason] = useState('');
  const [toast, setToast] = useState('');

  const knownOrderIdsRef = useRef<Set<string>>(new Set());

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
          .select('*, order_items(*)')
          .eq('store_id', storeId)
          .in('status', ['pending', 'accepted', 'preparing', 'ready', 'on_the_way'])
          .order('created_at', { ascending: false })
          .limit(40),
      ),
    [storeId],
    10000,
  );

  const orderIds = (q.data ?? []).map((o) => o.id);
  const orderIdsKey = orderIds.join(',');

  const paysQ = useLoad(
    async () => {
      if (orderIds.length === 0) return [];
      return rows<PaymentRow>(
        await sb().from('order_payments').select('*').in('order_id', orderIds),
      );
    },
    [orderIdsKey],
    10000,
  );

  const driversQ = useLoad(
    async () =>
      rows<DriverOption>(
        await sb()
          .from('driver_shifts')
          .select('driver_id, driver_name, driver_phone, is_online')
          .order('is_online', { ascending: false })
          .order('updated_at', { ascending: false }),
      ),
    [],
    15000,
  );

  useEffect(() => {
    const list = q.data ?? [];
    if (knownOrderIdsRef.current.size === 0) {
      for (const o of list) knownOrderIdsRef.current.add(o.id);
      return;
    }
    const fresh = list.filter((o) => !knownOrderIdsRef.current.has(o.id) && o.status === 'pending');
    if (fresh.length > 0) {
      playBeep();
      setToast(`🔔 وصل طلب جديد #${fresh[0]!.order_no}`);
      for (const o of fresh) knownOrderIdsRef.current.add(o.id);
    }
  }, [q.data]);

  useOrdersRealtime(async () => {
    await q.reload();
    await paysQ.reload();
  }, true);

  const payMap = new Map((paysQ.data ?? []).map((p) => [p.order_id, p]));
  const drivers = driversQ.data ?? [];
  const driverById = new Map(drivers.map((d) => [d.driver_id, d]));

  function ackOrder(id: string) {
    setAckIds((prev) => new Set(prev).add(id));
  }

  async function move(id: string, to: OrderStatus, msg: string) {
    const ok = await act.run(() => setOrderStatus(id, to));
    if (ok) {
      setToast(msg);
      await q.reload();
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
        action: 'store_approve_payment',
        entityType: 'orders',
        entityId: String(o.order_no),
      });
    });
    if (ok) {
      setToast('تم تأكيد الدفع وقبول الطلب ✅');
      await paysQ.reload();
      await q.reload();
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
        action: 'store_reject_payment',
        entityType: 'orders',
        entityId: String(rejectPayOrder.order_no),
        details: { reason: clean },
      });
      setRejectPayOrder(null);
      setCustomReason('');
    });
    if (ok) {
      setToast('تم رفض الإيصال وإشعار الزبون');
      await paysQ.reload();
      await q.reload();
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
      setRejectOrderTarget(null);
      setCustomReason('');
    });
    if (ok) {
      setToast('تم رفض الطلب');
      await q.reload();
    }
  }

  async function assignDriverToOrder(o: Order, d: DriverOption) {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_assign_driver', {
        p_order_id: o.id,
        p_driver_id: d.driver_id,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'store_assign_driver',
        entityType: 'orders',
        entityId: String(o.order_no),
        details: { driver_name: d.driver_name },
      });
    });
    if (ok) {
      setAssignOrder(null);
      setToast('تم تعيين السائق ✅');
      await q.reload();
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 className="store-sec-heading">طلبات متجرك</h2>
      {q.loading && <Loading />}
      <ErrorBox message={q.error ?? act.error} />

      {(q.data ?? []).map((o) => {
        const pay = payMap.get(o.id);
        const isShamCash = pay?.method === 'shamcash';
        const shamPending = isShamCash && pay?.status === 'pending';
        const shamRejected = isShamCash && pay?.status === 'rejected';
        const shamApproved = isShamCash && pay?.status === 'approved';
        const payOk = !isShamCash || shamApproved || o.payment_status === 'paid';
        const isFresh = o.status === 'pending' && !ackIds.has(o.id);
        const drv = o.driver_id ? driverById.get(o.driver_id) : undefined;
        const items = o.order_items ?? [];

        const custWa = waUrl(o.customer_phone, `مرحباً، بخصوص طلبك #${o.order_no}`);
        const drvWa = waUrl(drv?.driver_phone, `🔔 لديك طلب جاهز #${o.order_no} للزبون ${o.customer_name}`);

        return (
          <section key={o.id} className={o.status === 'pending' ? 'oc-card oc-card--new' : 'oc-card'}>
            {isFresh && (
              <div className="ord-ack-bar">
                <span>🔔 طلب جديد لمتجرك</span>
                <button type="button" className="sky-pill-btn btn-sm" onClick={() => ackOrder(o.id)}>
                  علمت
                </button>
              </div>
            )}

            <div className="oc-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong className="oc-no">#{o.order_no}</strong>
                <span className={`badge badge--${o.status}`}>{shortStatusLabel(o)}</span>
              </div>
              <span className="auth-muted" style={{ fontSize: 12 }}>
                {timeAgoAr(o.created_at)}
              </span>
            </div>

            <div className="oc-customer">
              <strong className="oc-customer__name">{o.customer_name || 'زبون'}</strong>{' '}
              {o.customer_phone && (
                <span className="auth-muted auth-ltr" style={{ fontSize: 13 }}>
                  {o.customer_phone}
                </span>
              )}
            </div>

            <div className="ord-store-strip">
              {items.map((it) => `${it.name} × ${it.qty}`).join('، ')}
            </div>

            {o.notes && (
              <div style={{ background: '#fef9c3', padding: '7px 10px', borderRadius: 10, fontSize: 13 }}>
                <strong>📝 ملاحظة للمتجر:</strong> {o.notes}
              </div>
            )}

            <div className="oc-price-row">
              <div>
                <div style={{ fontSize: 13.5, color: 'var(--primary)', fontWeight: 700 }}>
                  المنتجات {money(o.items_total, cur)} + توصيل {money(o.delivery_fee, cur)}
                </div>
                <div className="auth-muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                  {isShamCash
                    ? shamApproved
                      ? '✅ مدفوع بشام كاش'
                      : shamRejected
                        ? '❌ إيصال شام كاش مرفوض (بانتظار الإعادة)'
                        : '⏳ دفع شام كاش بانتظار المراجعة'
                    : '💵 كاش عند الاستلام'}
                </div>
              </div>
              <strong className="oc-total">{money(o.total, cur)}</strong>
            </div>

            {drv && (
              <div className="ord-driver-strip">
                🛵 <strong>{drv.driver_name}</strong>
              </div>
            )}

            {/* مراجعة إيصال شام كاش */}
            {isShamCash && (
              <div className="oc-sham-box">
                <div className="store-card__head">
                  <strong style={{ fontSize: 13, color: 'var(--primary)' }}>
                    📲 إيصال شام كاش ({money(o.total, cur)})
                  </strong>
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

            {/* أزرار بسيطة وواضحة مثل mare-main */}
            <div className="ord-actions-grid">
              {o.status === 'pending' && payOk && (
                <button
                  type="button"
                  className="oc-big-btn oc-big-btn--blue"
                  disabled={act.busy}
                  onClick={() => void move(o.id, 'accepted', 'تم قبول الطلب ✅')}
                >
                  ✅ قبول
                </button>
              )}

              {o.status !== 'on_the_way' && payOk && (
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

            <div className="ord-sec-row">
              {custWa && (
                <a className="oc-chip-btn" href={custWa} target="_blank" rel="noopener noreferrer">
                  💬 الزبون
                </a>
              )}
              {drvWa && (
                <a className="oc-chip-btn" href={drvWa} target="_blank" rel="noopener noreferrer">
                  🔔 نبّه السائق
                </a>
              )}
            </div>
          </section>
        );
      })}

      {!q.loading && (q.data ?? []).length === 0 && (
        <div className="store-empty-orders">
          <div className="store-empty-orders__icon" aria-hidden="true">🧾</div>
          <strong>لا توجد طلبات جارية</strong>
          <p className="auth-muted">سيظهر هنا أي طلب جديد مع تنبيه صوتي</p>
        </div>
      )}

      {/* نافذة اختيار السائق السفلية */}
      {assignOrder && (
        <div className="sheet-backdrop" onClick={() => setAssignOrder(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 12px', color: 'var(--primary)', fontSize: 18 }}>
              🛵 اختر السائق · طلب #{assignOrder.order_no}
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {drivers.length === 0 ? (
                <div className="empty-box">لا يوجد سائقون مسجّلون بالوردية بعد.</div>
              ) : (
                drivers.map((d) => {
                  const isCurrent = assignOrder.driver_id === d.driver_id;
                  return (
                    <div key={d.driver_id} className="driver-pick-row">
                      <div>
                        <strong style={{ color: 'var(--primary)', fontSize: 16 }}>
                          {d.driver_name || d.driver_phone}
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

      {/* عرض صورة الإيصال */}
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
              سيظهر السبب للزبون مع إمكانية إعادة الدفع ورفع إيصال جديد:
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
