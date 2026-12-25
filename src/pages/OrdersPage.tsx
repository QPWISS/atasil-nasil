import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows } from '@/lib/api';
import { useOrdersRealtime } from '@/lib/realtime';
import { useLoad } from '@/lib/useLoad';
import { fmtTime, money } from '@/lib/money';
import type { CustomDeliveryRequest, CustomDeliveryStatus, Order, OrderStatus } from '@/lib/types';
import { ErrorBox, Loading, OrderStepper } from '@/components/common';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

const SHORT_BADGE: Record<OrderStatus, string> = {
  pending: 'جديد',
  accepted: 'مقبول',
  preparing: 'قيد التجهيز',
  ready: 'جاهز',
  on_the_way: 'في الطريق',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
  rejected: 'مرفوض',
};

const STATUS_HINT: Record<OrderStatus, string> = {
  pending: '⏳ سيتم قبول الطلب خلال دقائق',
  accepted: '✅ تم قبول طلبك وجارٍ التحضير',
  preparing: '👨‍🍳 يتم تجهيز طلبك الآن',
  ready: '📦 طلبك جاهز وبانتظار السائق',
  on_the_way: '🛵 طلبك في الطريق إليك',
  delivered: '✅ تم تسليم الطلب بنجاح',
  cancelled: '❌ تم إلغاء هذا الطلب',
  rejected: '❌ تم رفض الطلب من المتجر',
};

const CD_BADGE: Record<CustomDeliveryStatus, string> = {
  pending: 'جديد',
  accepted: 'مقبول',
  on_the_way: 'في الطريق',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
  rejected: 'مرفوض',
};

export function OrdersPage() {
  const { session } = useAuth();
  const uid = session?.user.id ?? '';
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';

  const list = useLoad(
    async () =>
      rows<Order>(
        await sb()
          .from('orders')
          .select('*, stores(name, phone), order_items(*)')
          .eq('customer_id', uid)
          .order('created_at', { ascending: false })
          .limit(50),
      ),
    [uid],
    15000,
  );

  const customQ = useLoad(
    async () =>
      rows<CustomDeliveryRequest>(
        await sb()
          .from('custom_delivery_requests')
          .select('*')
          .eq('customer_id', uid)
          .order('created_at', { ascending: false })
          .limit(15),
      ),
    [uid],
    20000,
  );

  useOrdersRealtime(async () => {
    await list.reload();
  }, false);

  return (
    <div className="page">
      {list.loading && <Loading />}
      <ErrorBox message={list.error} />

      {(list.data ?? []).map((o) => {
        const items = o.order_items ?? [];
        const failed = o.status === 'cancelled' || o.status === 'rejected';
        return (
          <Link
            key={o.id}
            to={`/orders/${o.id}`}
            className="admin-list-card"
            style={{ textDecoration: 'none', color: 'inherit', display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <div className="store-card__head">
              <strong style={{ fontSize: 16.5, color: 'var(--primary)' }}>
                طلب #{o.order_no} {o.stores?.name ? `· ${o.stores.name}` : ''}
              </strong>
              <span className={`badge badge--${o.status}`}>
                {SHORT_BADGE[o.status] ?? o.status}
              </span>
            </div>

            {!failed && <OrderStepper status={o.status} />}

            {items.length > 0 && (
              <div className="auth-muted" style={{ fontSize: 13 }}>
                {items.slice(0, 3).map((it) => `${it.name} × ${it.qty}`).join('، ')}
                {items.length > 3 ? ` (+${items.length - 3})` : ''}
              </div>
            )}

            <div className="store-card__head">
              <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--primary)' }}>
                المجموع {money(o.total, cur)}
              </span>
              <span className="auth-muted" style={{ fontSize: 12.5 }}>
                {STATUS_HINT[o.status]}
              </span>
            </div>
          </Link>
        );
      })}

      {!list.loading && (list.data ?? []).length === 0 && (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          ما عندك طلبات متاجر بعد.
        </div>
      )}

      {(customQ.data ?? []).length > 0 && (
        <>
          <div className="sec-title">
            <span>🛵 طلبات التوصيل الخاص ({(customQ.data ?? []).length})</span>
            <Link to="/custom-delivery" className="duty-banner__link">
              + طلب جديد
            </Link>
          </div>
          {(customQ.data ?? []).map((r) => (
            <div key={r.id} className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="store-card__head">
                <strong style={{ color: 'var(--primary)' }}>توصيل خاص #{r.request_no}</strong>
                <span className={`badge badge--${r.status}`}>{CD_BADGE[r.status]}</span>
              </div>
              <small className="auth-muted">{fmtTime(r.created_at)}</small>
              <div style={{ fontSize: 13.5, color: 'var(--primary)' }}>
                من <strong>{r.pickup_place}</strong> ← إلى <strong>{r.dropoff_place}</strong>
              </div>
              <div className="auth-muted" style={{ fontSize: 13 }}>{r.details}</div>
              {r.admin_note && (
                <div style={{ fontSize: 12.5, color: '#1a6ec4', fontWeight: 700 }}>
                  📣 الإدارة: {r.admin_note}
                </div>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
