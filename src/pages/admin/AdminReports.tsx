import { sb, rows } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import { isTodayLocal } from '@/lib/timeAgo';
import { ErrorBox, Loading } from '@/components/common';

interface OrderSummaryRow {
  id: string;
  status: string;
  total: number;
  delivery_fee: number;
  discount_amount?: number;
  created_at: string;
}

interface LedgerRow {
  driver_id: string;
  driver_name: string | null;
  amount: number;
}

export function AdminReports({ cur }: { cur: string }) {
  const ordersQ = useLoad(
    async () =>
      rows<OrderSummaryRow>(
        await sb()
          .from('orders')
          .select('id, status, total, delivery_fee, discount_amount, created_at')
          .order('created_at', { ascending: false })
          .limit(500),
      ),
    [],
  );

  const ledgerQ = useLoad(
    async () =>
      rows<LedgerRow>(
        await sb()
          .from('driver_ledger')
          .select('driver_id, driver_name, amount')
          .limit(500),
      ),
    [],
  );

  const orders = ordersQ.data ?? [];
  const delivered = orders.filter((o) => o.status === 'delivered');
  const deliveredToday = delivered.filter((o) => isTodayLocal(o.created_at));
  const salesToday = deliveredToday.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const salesTotal = delivered.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const feesTotal = delivered.reduce((sum, o) => sum + Number(o.delivery_fee || 0), 0);
  const cancelledCount = orders.filter(
    (o) => o.status === 'cancelled' || o.status === 'rejected',
  ).length;

  const driverTotals = new Map<string, { name: string; bal: number }>();
  for (const r of ledgerQ.data ?? []) {
    const prev = driverTotals.get(r.driver_id) ?? { name: r.driver_name || 'سائق', bal: 0 };
    prev.bal += Number(r.amount || 0);
    if (r.driver_name) prev.name = r.driver_name;
    driverTotals.set(r.driver_id, prev);
  }
  const driverList = Array.from(driverTotals.entries()).filter(([, v]) => Math.abs(v.bal) > 0.001);

  return (
    <div className="page">
      {(ordersQ.loading || ledgerQ.loading) && <Loading />}
      <ErrorBox message={ordersQ.error ?? ledgerQ.error} />

      <div className="ops-grid-3">
        <div className="ops-card ops-card--blue">
          <span className="ops-card__icon" aria-hidden="true">💰</span>
          <strong className="ops-card__val">{money(salesToday, cur)}</strong>
          <span className="ops-card__lbl">مبيعات اليوم</span>
        </div>
        <div className="ops-card ops-card--green">
          <span className="ops-card__icon" aria-hidden="true">✅</span>
          <strong className="ops-card__val">{deliveredToday.length}</strong>
          <span className="ops-card__lbl">مسلّمة اليوم</span>
        </div>
        <div className="ops-card ops-card--warm">
          <span className="ops-card__icon" aria-hidden="true">📦</span>
          <strong className="ops-card__val">{delivered.length}</strong>
          <span className="ops-card__lbl">إجمالي المسلّم</span>
        </div>
      </div>

      <section className="auth-card">
        <h3 className="auth-title" style={{ marginTop: 0, fontSize: 16 }}>ملخص الحسابات</h3>
        <div className="sum">
          <span>إجمالي مبيعات الطلبات المسلّمة</span>
          <strong>{money(salesTotal, cur)}</strong>
        </div>
        <div className="sum">
          <span>إجمالي أجور التوصيل</span>
          <strong>{money(feesTotal, cur)}</strong>
        </div>
        <div className="sum">
          <span>الطلبات الملغاة / المرفوضة</span>
          <strong>{cancelledCount}</strong>
        </div>
      </section>

      <section className="auth-card">
        <h3 className="auth-title" style={{ marginTop: 0, fontSize: 16 }}>أرصدة الكاش بذمّة السائقين</h3>
        {driverList.length === 0 ? (
          <p className="auth-muted">كل حسابات السائقين مسوّاة (الرصيد 0).</p>
        ) : (
          driverList.map(([id, d]) => (
            <div key={id} className="sum" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span>{d.name}</span>
              <strong>{money(d.bal, cur)}</strong>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
