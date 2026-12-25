import { useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { useAction, useLoad } from '@/lib/useLoad';
import { fmtTime, money } from '@/lib/money';
import type { Order } from '@/lib/types';
import { ErrorBox, Loading, StatusBadge } from '@/components/common';

interface DriverOption {
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  is_online: boolean;
}

export function StoreDriverAssign({ storeId, cur }: { storeId: string; cur: string }) {
  const { account } = useAuth();
  const actorName = account?.fullName || account?.phone || 'مدير متجر';
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  const act = useAction();

  const ordersQ = useLoad(
    async () =>
      rows<Order>(
        await sb()
          .from('orders')
          .select('*')
          .eq('store_id', storeId)
          .in('status', ['pending', 'accepted', 'preparing', 'ready'])
          .order('created_at', { ascending: false })
          .limit(30),
      ),
    [storeId],
    15000,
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

  const drivers = driversQ.data ?? [];

  async function assign(o: Order) {
    const drvId = picks[o.id] ?? o.driver_id ?? '';
    if (!drvId) return;
    const drv = drivers.find((d) => d.driver_id === drvId);
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_assign_driver', {
        p_order_id: o.id,
        p_driver_id: drvId,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'store_assign_driver',
        entityType: 'orders',
        entityId: String(o.order_no),
        details: { driver_name: drv?.driver_name ?? drvId },
      });
      setMsg((prev) => ({ ...prev, [o.id]: `تم تعيين: ${drv?.driver_name ?? '✓'}` }));
    });
    if (ok) await ordersQ.reload();
  }

  return (
    <section className="page">
      {(ordersQ.loading || driversQ.loading) && <Loading />}
      <ErrorBox message={ordersQ.error ?? driversQ.error ?? act.error} />
      {!ordersQ.loading && (ordersQ.data ?? []).length === 0 && (
        <p className="auth-muted">لا توجد طلبات نشطة حالياً لتعيين سائق لها.</p>
      )}
      {(ordersQ.data ?? []).map((o) => {
        const val = picks[o.id] ?? o.driver_id ?? '';
        return (
          <div key={o.id} className="auth-card">
            <div className="store-card__head">
              <strong>طلب #{o.order_no}</strong>
              <StatusBadge status={o.status} />
            </div>
            <small className="auth-muted">
              {fmtTime(o.created_at)} · {o.customer_name} · {money(o.total, cur)}
            </small>
            <div className="row" style={{ marginTop: 8 }}>
              <select
                className="auth-input input-sm"
                value={val}
                onChange={(e) => setPicks((prev) => ({ ...prev, [o.id]: e.target.value }))}
              >
                <option value="">
                  {drivers.length > 0 ? 'اختر سائقاً...' : 'لا يوجد سائقون متاحون حالياً'}
                </option>
                {drivers.map((d) => (
                  <option key={d.driver_id} value={d.driver_id}>
                    {d.is_online ? '🟢' : '⚪'} {d.driver_name || d.driver_phone}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="auth-btn btn-sm"
                disabled={act.busy || !val || val === o.driver_id}
                onClick={() => void assign(o)}
              >
                تعيين
              </button>
            </div>
            {msg[o.id] && <small className="auth-muted">{msg[o.id]}</small>}
          </div>
        );
      })}
    </section>
  );
}
