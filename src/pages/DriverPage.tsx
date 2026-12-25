import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows, setOrderStatus } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { playBeep, useOrdersRealtime } from '@/lib/realtime';
import { useAction, useLoad } from '@/lib/useLoad';
import { fmtDateTime, money } from '@/lib/money';
import { directionsLink } from '@/lib/geo';
import { isTodayLocal } from '@/lib/timeAgo';
import type { CustomDeliveryRequest, Order } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';
import { InstallAppCard } from '@/components/InstallAppCard';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

interface ShiftRow {
  driver_id: string;
  is_online: boolean;
}

interface LedgerRow {
  id: string;
  amount: number;
}

interface PaymentInfo {
  order_id: string;
  method: string;
  status: string;
}

interface DeliveredBundle {
  orders: Order[];
  shamPaidIds: string[];
  todayStats: {
    collected: number;
    paidToStores: number;
    deliveryFees: number;
    count: number;
  };
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

function waPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('09') && digits.length === 10) return `963${digits.slice(1)}`;
  return digits;
}

export function DriverPage() {
  const { session, account } = useAuth();
  const uid = session?.user.id ?? '';
  const driverName = account?.fullName || account?.phone || 'سائق';
  const driverPhone = account?.phone || '';
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const act = useAction();

  const [ackIds, setAckIds] = useState<Set<string>>(() => new Set());
  const [deliveredFilter, setDeliveredFilter] = useState<'today' | 'all'>('all');
  const [toast, setToast] = useState('');
  const knownIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const shiftQ = useLoad(
    async () => {
      if (!uid) return false;
      const list = rows<ShiftRow>(
        await sb().from('driver_shifts').select('driver_id, is_online').eq('driver_id', uid),
      );
      return list[0]?.is_online ?? false;
    },
    [uid],
  );

  const walletQ = useLoad(
    async () => {
      if (!uid) return 0;
      const list = rows<LedgerRow>(
        await sb().from('driver_ledger').select('id, amount').eq('driver_id', uid),
      );
      return list.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    },
    [uid],
    15000,
  );

  // سجل الطلبات المُسلّمة مع التاريخ والتفاصيل + حساب ملخص اليوم للمحفظة
  const deliveredQ = useLoad<DeliveredBundle>(
    async () => {
      if (!uid) {
        return {
          orders: [],
          shamPaidIds: [],
          todayStats: { collected: 0, paidToStores: 0, deliveryFees: 0, count: 0 },
        };
      }
      const list = rows<Order>(
        await sb()
          .from('orders')
          .select('*, stores(name, phone), order_items(*)')
          .eq('driver_id', uid)
          .eq('status', 'delivered')
          .order('updated_at', { ascending: false })
          .limit(60),
      );
      if (list.length === 0) {
        return {
          orders: [],
          shamPaidIds: [],
          todayStats: { collected: 0, paidToStores: 0, deliveryFees: 0, count: 0 },
        };
      }
      const ids = list.map((o) => o.id);
      const pays = rows<PaymentInfo>(
        await sb().from('order_payments').select('order_id, method, status').in('order_id', ids),
      );
      const shamPaidSet = new Set(
        pays.filter((p) => p.method === 'shamcash' && p.status === 'approved').map((p) => p.order_id),
      );

      let collected = 0;
      let paidToStores = 0;
      let deliveryFees = 0;
      let todayCount = 0;
      for (const o of list) {
        if (isTodayLocal(o.updated_at || o.created_at)) {
          todayCount += 1;
          deliveryFees += Number(o.delivery_fee || 0);
          if (!shamPaidSet.has(o.id)) {
            collected += Number(o.total || 0);
            paidToStores += Number(o.items_total || 0);
          }
        }
      }
      return {
        orders: list,
        shamPaidIds: Array.from(shamPaidSet),
        todayStats: { collected, paidToStores, deliveryFees, count: todayCount },
      };
    },
    [uid],
    20000,
  );

  const mine = useLoad(
    async () =>
      rows<Order>(
        await sb()
          .from('orders')
          .select('*, stores(name, phone), order_items(*)')
          .in('status', ['accepted', 'preparing', 'ready', 'on_the_way'])
          .eq('driver_id', uid)
          .order('created_at', { ascending: true }),
      ),
    [uid],
    12000,
  );

  const customMine = useLoad(
    async () =>
      rows<CustomDeliveryRequest>(
        await sb()
          .from('custom_delivery_requests')
          .select('*')
          .eq('driver_id', uid)
          .in('status', ['accepted', 'on_the_way'])
          .order('created_at', { ascending: true }),
      ),
    [uid],
    15000,
  );

  async function moveCustom(r: CustomDeliveryRequest, to: 'on_the_way' | 'delivered') {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('update_custom_delivery', {
        p_id: r.id,
        p_status: to,
      });
      if (error) throw error;
    });
    if (ok) {
      setToast(to === 'on_the_way' ? '🛵 تم استلام الغرض' : '✅ تم تسليم التوصيل الخاص');
      await customMine.reload();
    }
  }

  const myOrderIds = (mine.data ?? []).map((o) => o.id);
  const myOrderIdsKey = myOrderIds.join(',');

  const paysQ = useLoad(
    async () => {
      if (myOrderIds.length === 0) return [];
      return rows<PaymentInfo>(
        await sb()
          .from('order_payments')
          .select('order_id, method, status')
          .in('order_id', myOrderIds),
      );
    },
    [myOrderIdsKey],
    12000,
  );

  useEffect(() => {
    const list = mine.data ?? [];
    if (knownIdsRef.current.size === 0) {
      for (const o of list) knownIdsRef.current.add(o.id);
      return;
    }
    const newlyAssigned = list.filter((o) => !knownIdsRef.current.has(o.id));
    if (newlyAssigned.length > 0) {
      playBeep();
      setToast(`🔔 تم تعيين طلب جديد #${newlyAssigned[0]!.order_no}`);
      for (const o of newlyAssigned) knownIdsRef.current.add(o.id);
    }
  }, [mine.data]);

  useOrdersRealtime(async () => {
    await mine.reload();
    await paysQ.reload();
  }, true);

  const isOnline = shiftQ.data ?? false;
  const balance = walletQ.data ?? 0;
  const todayStats = deliveredQ.data?.todayStats ?? {
    collected: 0,
    paidToStores: 0,
    deliveryFees: 0,
    count: 0,
  };
  const allDelivered = deliveredQ.data?.orders ?? [];
  const deliveredShamSet = new Set(deliveredQ.data?.shamPaidIds ?? []);
  const visibleDelivered =
    deliveredFilter === 'today'
      ? allDelivered.filter((o) => isTodayLocal(o.updated_at || o.created_at))
      : allDelivered;

  const payMap = new Map((paysQ.data ?? []).map((p) => [p.order_id, p]));

  useEffect(() => {
    let sentinel: WakeLockSentinelLike | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (isOnline && nav.wakeLock) {
      nav.wakeLock
        .request('screen')
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {
          /* تجاهل إذا لم يدعم الجهاز WakeLock */
        });
    }
    return () => {
      if (sentinel) {
        void sentinel.release().catch(() => {});
      }
    };
  }, [isOnline]);

  async function toggleShift() {
    const next = !isOnline;
    if (next) playBeep();
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('set_driver_shift', {
        p_on: next,
        p_name: driverName,
        p_phone: driverPhone,
      });
      if (error) throw error;
    });
    if (ok) {
      setToast(next ? '🟢 تم بدء الدوام' : '⚪ تم إنهاء الدوام');
      await shiftQ.reload();
    }
  }

  async function move(o: Order, to: 'on_the_way' | 'delivered', isShamCashPaid: boolean) {
    const ok = await act.run(async () => {
      await setOrderStatus(o.id, to);
      if (to === 'delivered' && !isShamCashPaid) {
        const { error: cashErr } = await sb().rpc('record_driver_cash', {
          p_order_id: o.id,
          p_order_no: o.order_no,
          p_amount: o.total,
          p_driver_name: driverName,
        });
        if (cashErr) throw cashErr;
      }
      await logAudit({
        actorName: driverName,
        action: to === 'on_the_way' ? 'driver_pickup' : 'driver_deliver',
        entityType: 'orders',
        entityId: String(o.order_no),
        details: { order_id: o.id, to, total: o.total, shamcash: isShamCashPaid },
      });
    });
    if (ok) {
      setToast(to === 'on_the_way' ? '🛵 تم استلام الطلب' : '✅ تم تسليم الطلب بنجاح');
      await Promise.all([mine.reload(), walletQ.reload(), deliveredQ.reload()]);
    }
  }

  const netLabel = balance === 0 ? 'متوازن' : balance > 0 ? 'بذمتك' : 'لك';

  return (
    <div className="page">
      {/* بطاقة الدوام */}
      {isOnline ? (
        <section className="admin-list-card">
          <div className="store-card__head">
            <div>
              <strong style={{ color: 'var(--primary)', fontSize: 15 }}>🟢 الدوام فعّال</strong>
              <div className="auth-muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                الشاشة تبقى مضاءة ويرنّ الجوال عند وصول طلب
              </div>
            </div>
            <button
              type="button"
              className="pill-btn btn-sm"
              disabled={act.busy || shiftQ.loading}
              onClick={() => void toggleShift()}
            >
              إنهاء الدوام
            </button>
          </div>
        </section>
      ) : (
        <section className="admin-list-card" style={{ textAlign: 'center', padding: '18px 16px' }}>
          <strong style={{ color: 'var(--primary)', fontSize: 17, display: 'block' }}>
            ابدأ دوامك لتصلك الطلبات
          </strong>
          <div className="auth-muted" style={{ fontSize: 13, margin: '6px 0 14px' }}>
            يُبقي الشاشة مضاءة ويفعّل صوت التنبيه
          </div>
          <button
            type="button"
            className="sky-pill-btn"
            style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
            disabled={act.busy || shiftQ.loading}
            onClick={() => void toggleShift()}
          >
            بدء الدوام
          </button>
        </section>
      )}

      <ErrorBox message={mine.error ?? act.error} />

      {/* طلباتي الحالية */}
      <div className="sec-title">
        <span>طلباتي الحالية ({(mine.data ?? []).length})</span>
      </div>

      {mine.loading && <Loading />}

      {(mine.data ?? []).map((o) => {
        const pay = payMap.get(o.id);
        const isShamCash = pay?.method === 'shamcash';
        const isShamPaid = isShamCash && (pay?.status === 'approved' || o.payment_status === 'paid');
        const waNum = waPhone(o.customer_phone || '');
        const isFresh = o.status !== 'on_the_way' && !ackIds.has(o.id);
        const items = o.order_items ?? [];

        return (
          <section key={o.id} className="oc-card oc-card--new">
            {isFresh && (
              <div className="ord-ack-bar">
                <span>🔔 طلب جديد معيّن لك</span>
                <button
                  type="button"
                  className="sky-pill-btn btn-sm"
                  onClick={() => setAckIds((prev) => new Set(prev).add(o.id))}
                >
                  علمت
                </button>
              </div>
            )}

            <div className="oc-head">
              <strong className="oc-no">طلب #{o.order_no}</strong>
              <span className={`badge badge--${o.status}`}>
                {o.status === 'on_the_way' ? 'جاري التوصيل' : 'تم تعيين سائق'}
              </span>
            </div>

            <div className="ord-store-strip">
              <strong style={{ display: 'block', marginBottom: 2 }}>
                {o.stores?.name ?? 'متجر'}
              </strong>
              <div className="auth-muted" style={{ fontSize: 13 }}>
                {items.map((it) => `${it.name} × ${it.qty}`).join('، ')}
              </div>
              <div style={{ fontSize: 13.5, marginTop: 4, color: 'var(--primary)' }}>
                {isShamPaid ? (
                  <>
                    ✅ مدفوع بشام كاش — استلم أجرة التوصيل{' '}
                    <strong>{money(o.delivery_fee, cur)}</strong> من المحل
                  </>
                ) : (
                  <>
                    المبلغ المطلوب دفعه للمحل:{' '}
                    <strong>{money(o.items_total, cur)}</strong>
                  </>
                )}
              </div>
            </div>

            {isShamCash ? (
              <div
                style={{
                  background: isShamPaid ? '#dcfce7' : '#fef3c7',
                  color: isShamPaid ? '#166534' : '#92400e',
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontWeight: 800,
                  fontSize: 13,
                }}
              >
                {isShamPaid
                  ? '✅ مدفوع بالكامل عبر شام كاش — لا تستلم كاش من الزبون'
                  : '⏳ دفع شام كاش بانتظار تأكيد المدير — لا تسلّم قبل التأكيد'}
              </div>
            ) : (
              <div className="oc-price-row">
                <span className="auth-muted" style={{ fontSize: 13.5 }}>
                  المبلغ المطلوب تحصيله من الزبون (كاش)
                </span>
                <strong className="oc-total">{money(o.total, cur)}</strong>
              </div>
            )}

            <div className="auth-muted" style={{ fontSize: 13 }}>
              {o.customer_name || 'زبون'}
              {o.address_details ? ` · 📍 ${o.address_details}` : ''}
            </div>

            <div className="drv-action-row">
              <a
                className="sky-pill-btn drv-pill"
                href={directionsLink(o)}
                target="_blank"
                rel="noopener noreferrer"
              >
                📍 اتجاهات
              </a>
              {o.customer_phone && (
                <a className="pill-btn drv-pill" href={`tel:${o.customer_phone}`}>
                  اتصال
                </a>
              )}
              {waNum && (
                <a
                  className="pill-btn drv-pill"
                  href={`https://wa.me/${waNum}?text=${encodeURIComponent(
                    `مرحباً، أنا سائق اتصل نصل ومعي طلبك #${o.order_no}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  واتساب
                </a>
              )}
            </div>

            {o.status !== 'on_the_way' ? (
              <button
                type="button"
                className="sky-pill-btn"
                style={{ width: '100%', padding: '12px 16px', fontSize: 15.5 }}
                disabled={act.busy || (isShamCash && !isShamPaid)}
                onClick={() => void move(o, 'on_the_way', isShamPaid)}
              >
                استلمت الطلب
              </button>
            ) : (
              <button
                type="button"
                className="sky-pill-btn"
                style={{ width: '100%', padding: '12px 16px', fontSize: 15.5 }}
                disabled={act.busy}
                onClick={() => void move(o, 'delivered', isShamPaid)}
              >
                سلّمت للزبون
              </button>
            )}
          </section>
        );
      })}

      {!mine.loading && (mine.data ?? []).length === 0 && (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد طلبات معيّنة لك الآن.
        </div>
      )}

      {/* طلبات التوصيل الخاص المعيّنة للسائق */}
      {(customMine.data ?? []).length > 0 && (
        <>
          <div className="sec-title">
            <span>🛵 طلبات توصيل خاص معيّنة لك ({(customMine.data ?? []).length})</span>
          </div>
          {(customMine.data ?? []).map((r) => {
            const waNum = waPhone(r.customer_phone || '');
            return (
              <section key={r.id} className="oc-card oc-card--new">
                <div className="oc-head">
                  <strong className="oc-no">توصيل خاص #{r.request_no}</strong>
                  <span className={`badge badge--${r.status}`}>
                    {r.status === 'on_the_way' ? 'جاري التوصيل' : 'معيّن لك'}
                  </span>
                </div>
                <div className="ord-store-strip">
                  <div><strong>من:</strong> {r.pickup_place}</div>
                  <div><strong>إلى:</strong> {r.dropoff_place}</div>
                  <div style={{ marginTop: 4 }}>{r.details}</div>
                </div>
                <div className="oc-price-row">
                  <span className="auth-muted" style={{ fontSize: 13 }}>أجرة التوصيل</span>
                  <strong className="oc-total">{money(r.delivery_fee, cur)}</strong>
                </div>
                <div className="auth-muted" style={{ fontSize: 13 }}>
                  👤 {r.customer_name || 'زبون'}
                </div>
                <div className="drv-action-row">
                  {r.customer_phone && (
                    <a className="pill-btn drv-pill" href={`tel:${r.customer_phone}`}>
                      اتصال
                    </a>
                  )}
                  {waNum && (
                    <a
                      className="pill-btn drv-pill"
                      href={`https://wa.me/${waNum}?text=${encodeURIComponent(`مرحباً، أنا سائق اتصل نصل بخصوص طلب التوصيل الخاص #${r.request_no}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      واتساب
                    </a>
                  )}
                </div>
                {r.status === 'accepted' ? (
                  <button
                    type="button"
                    className="sky-pill-btn"
                    style={{ width: '100%', padding: '12px 16px', fontSize: 15.5 }}
                    disabled={act.busy}
                    onClick={() => void moveCustom(r, 'on_the_way')}
                  >
                    استلمت الغرض
                  </button>
                ) : (
                  <button
                    type="button"
                    className="sky-pill-btn"
                    style={{ width: '100%', padding: '12px 16px', fontSize: 15.5 }}
                    disabled={act.busy}
                    onClick={() => void moveCustom(r, 'delivered')}
                  >
                    سلّمت للزبون
                  </button>
                )}
              </section>
            );
          })}
        </>
      )}

      {/* المحفظة 2×2 */}
      <div className="sec-title">
        <span>المحفظة</span>
      </div>

      <div className="drv-wallet-grid">
        <div className="drv-wallet-card">
          <span className="drv-wallet-card__icon" aria-hidden="true">💵</span>
          <small>المحصّل نقداً اليوم</small>
          <strong>{money(todayStats.collected, cur)}</strong>
        </div>
        <div className="drv-wallet-card">
          <span className="drv-wallet-card__icon" aria-hidden="true">🏪</span>
          <small>المدفوع للمتاجر اليوم</small>
          <strong>{money(todayStats.paidToStores, cur)}</strong>
        </div>
        <div className="drv-wallet-card">
          <span className="drv-wallet-card__icon" aria-hidden="true">🛵</span>
          <small>رسوم التوصيل اليوم</small>
          <strong>{money(todayStats.deliveryFees, cur)}</strong>
        </div>
        <div className="drv-wallet-card drv-wallet-card--hl">
          <span className="drv-wallet-card__icon" aria-hidden="true">📋</span>
          <small>غير المسوّى: {netLabel}</small>
          <strong>{money(Math.abs(balance), cur)}</strong>
        </div>
      </div>

      {/* قائمة الطلبات المُسلّمة مع التاريخ والوقت */}
      <div className="sec-title" style={{ marginTop: 18 }}>
        <span>✅ الطلبات المُسلّمة ({allDelivered.length})</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={deliveredFilter === 'today' ? 'pill-btn pill-btn--active btn-sm' : 'pill-btn btn-sm'}
            onClick={() => setDeliveredFilter('today')}
          >
            اليوم ({todayStats.count})
          </button>
          <button
            type="button"
            className={deliveredFilter === 'all' ? 'pill-btn pill-btn--active btn-sm' : 'pill-btn btn-sm'}
            onClick={() => setDeliveredFilter('all')}
          >
            الكل ({allDelivered.length})
          </button>
        </div>
      </div>

      {deliveredQ.loading && <Loading />}
      <ErrorBox message={deliveredQ.error} />

      {visibleDelivered.length === 0 && !deliveredQ.loading ? (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          {deliveredFilter === 'today'
            ? 'لم تُسلّم طلبات اليوم بعد.'
            : 'لا توجد طلبات مُسلّمة مسجّلة حتى الآن.'}
        </div>
      ) : (
        visibleDelivered.map((o) => {
          const isSham = deliveredShamSet.has(o.id);
          const items = o.order_items ?? [];
          return (
            <section key={o.id} className="oc-card oc-card--done">
              <div className="oc-head">
                <strong className="oc-no">
                  طلب #{o.order_no} · {o.stores?.name ?? 'متجر'}
                </strong>
                <span className="badge badge--delivered">تم التسليم ✓</span>
              </div>

              <div className="auth-muted" style={{ fontSize: 12.5 }}>
                📅 {fmtDateTime(o.updated_at || o.created_at)}
              </div>

              <div style={{ fontSize: 13.5, color: 'var(--primary)' }}>
                👤 <strong>{o.customer_name || 'زبون'}</strong>
                {items.length > 0 && (
                  <span className="auth-muted">
                    {' '}
                    · {items.map((it) => `${it.name} × ${it.qty}`).join('، ')}
                  </span>
                )}
              </div>

              <div className="oc-price-row">
                <span className="auth-muted" style={{ fontSize: 12.5 }}>
                  {isSham
                    ? `📲 شام كاش · أجرة التوصيل: ${money(o.delivery_fee, cur)}`
                    : `💵 كاش · للمحل ${money(o.items_total, cur)} + توصيل ${money(o.delivery_fee, cur)}`}
                </span>
                <strong className="oc-total">{money(o.total, cur)}</strong>
              </div>
            </section>
          );
        })
      )}

      <InstallAppCard />

      {toast && (
        <div className="mare-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
