import { useEffect, useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows, setOrderStatus } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { useOrdersRealtime } from '@/lib/realtime';
import { isSuperAdmin } from '@/lib/roles';
import { useAction, useLoad } from '@/lib/useLoad';
import { fmtTime, money } from '@/lib/money';
import type { Store } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';
import { StoreShamCash } from '@/pages/store/StoreShamCash';

interface PendingPaymentItem {
  order_id: string;
  method: string;
  proof_url: string | null;
  status: string;
  rejection_reason?: string | null;
  created_at: string;
  orders?: {
    id: string;
    order_no: number;
    status: string;
    customer_name: string;
    total: number;
    stores?: { name: string } | null;
  } | null;
}

const PAY_REJECT_REASONS = ['لم يتم الدفع', 'المبلغ ناقص', 'الصورة غير واضحة'];

export function AdminPayments({ cur = 'ل.س' }: { cur?: string }) {
  const { account } = useAuth();
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const actorName = account?.fullName || account?.phone || 'المدير العام';

  const [editingStore, setEditingStore] = useState<Store | null>(null);
  const [proofModal, setProofModal] = useState<string | null>(null);
  const [rejectItem, setRejectItem] = useState<PendingPaymentItem | null>(null);
  const [customReason, setCustomReason] = useState('');
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const storesQ = useLoad(
    async () =>
      rows<Store>(
        await sb()
          .from('stores')
          .select('*')
          .eq('is_active', true)
          .order('shamcash_enabled', { ascending: false })
          .order('name'),
      ),
    [],
  );

  const paymentsQ = useLoad(
    async () =>
      rows<PendingPaymentItem>(
        await sb()
          .from('order_payments')
          .select('order_id, method, proof_url, status, rejection_reason, created_at, orders(id, order_no, status, customer_name, total, stores(name))')
          .eq('method', 'shamcash')
          .order('created_at', { ascending: false })
          .limit(60),
      ),
    [],
    20000,
  );

  useOrdersRealtime(async () => {
    await paymentsQ.reload();
  }, false);

  if (!superAdmin) {
    return (
      <div className="page">
        <ErrorBox message="إدارة طرق الدفع ومتابعة شام كاش مخصصة للمدير العام فقط." />
      </div>
    );
  }

  const storesList = storesQ.data ?? [];
  const enabledStoresCount = storesList.filter((s) => s.shamcash_enabled).length;
  const allSham = paymentsQ.data ?? [];
  const pendingSham = allSham.filter(
    (p) => p.status === 'pending' && p.orders && !['cancelled', 'rejected', 'delivered'].includes(p.orders.status),
  );
  const approvedCount = allSham.filter((p) => p.status === 'approved').length;

  async function approve(item: PendingPaymentItem) {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('review_order_payment', {
        p_order_id: item.order_id,
        p_status: 'approved',
        p_reason: null,
      });
      if (error) throw error;
      if (item.orders?.status === 'pending') {
        await setOrderStatus(item.order_id, 'accepted');
      }
      await logAudit({
        actorName,
        action: 'review_shamcash',
        entityType: 'order_payments',
        entityId: String(item.orders?.order_no ?? item.order_id),
        details: { status: 'approved' },
      });
    });
    if (ok) {
      setToast('تم تأكيد الدفع وقبول الطلب ✅');
      await paymentsQ.reload();
    }
  }

  async function confirmReject(reason: string) {
    if (!rejectItem) return;
    const clean = reason.trim() || 'لم يتم الدفع';
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('review_order_payment', {
        p_order_id: rejectItem.order_id,
        p_status: 'rejected',
        p_reason: clean,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'review_shamcash',
        entityType: 'order_payments',
        entityId: String(rejectItem.orders?.order_no ?? rejectItem.order_id),
        details: { status: 'rejected', reason: clean },
      });
      setRejectItem(null);
      setCustomReason('');
    });
    if (ok) {
      setToast('تم رفض الإيصال وإشعار الزبون');
      await paymentsQ.reload();
    }
  }

  return (
    <div className="page">
      {/* ملخص حالة شام كاش في المنصة */}
      <div className="ops-grid-3">
        <div className="ops-card ops-card--blue">
          <span className="ops-card__icon" aria-hidden="true">🏪</span>
          <strong className="ops-card__val">
            {enabledStoresCount}/{storesList.length}
          </strong>
          <span className="ops-card__lbl">متاجر بشام كاش</span>
        </div>
        <div className="ops-card ops-card--warm">
          <span className="ops-card__icon" aria-hidden="true">⏳</span>
          <strong className="ops-card__val">{pendingSham.length}</strong>
          <span className="ops-card__lbl">إيصالات معلّقة</span>
        </div>
        <div className="ops-card ops-card--green">
          <span className="ops-card__icon" aria-hidden="true">✅</span>
          <strong className="ops-card__val">{approvedCount}</strong>
          <span className="ops-card__lbl">مدفوعات مؤكّدة</span>
        </div>
      </div>

      <div className="admin-list-card" style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--primary)' }}>
        <strong>📲 آلية الدفع الموحّدة:</strong> لكل متجر حساب شام كاش خاص (باركود + كود تحويل بدون إظهار اسم صاحب الحساب).
        يُحوِّل الزبون المبلغ الكلي (المنتجات + أجرة التوصيل الموحّدة) للمتجر، ويحاسب السائق مدير المتجر على أجرته عند الاستلام.
      </div>

      <ErrorBox message={storesQ.error ?? paymentsQ.error ?? act.error} />

      {/* 1) الإيصالات المعلّقة بانتظار المراجعة */}
      <div className="sec-title">
        <span>⏳ إيصالات شام كاش بانتظار المراجعة ({pendingSham.length})</span>
      </div>

      {paymentsQ.loading && <Loading />}
      {!paymentsQ.loading && pendingSham.length === 0 ? (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد إيصالات شام كاش معلّقة حالياً.
        </div>
      ) : (
        pendingSham.map((item) => {
          const ord = item.orders;
          return (
            <section key={item.order_id} className="oc-card oc-card--new">
              <div className="oc-head">
                <strong className="oc-no">
                  طلب #{ord?.order_no ?? '—'} · {ord?.stores?.name ?? 'متجر'}
                </strong>
                <strong className="oc-total">{money(ord?.total ?? 0, cur)}</strong>
              </div>
              <small className="auth-muted">
                👤 {ord?.customer_name || 'زبون'} · {fmtTime(item.created_at)}
              </small>
              <div className="row">
                {item.proof_url && (
                  <button
                    type="button"
                    className="pill-btn btn-sm"
                    onClick={() => setProofModal(item.proof_url!)}
                  >
                    🖼️ عرض الإيصال
                  </button>
                )}
                <button
                  type="button"
                  className="sky-pill-btn btn-sm"
                  style={{ flex: 1 }}
                  disabled={act.busy}
                  onClick={() => void approve(item)}
                >
                  ✅ تأكيد الدفع
                </button>
                <button
                  type="button"
                  className="danger-outline-btn btn-sm"
                  disabled={act.busy}
                  onClick={() => {
                    setCustomReason('');
                    setRejectItem(item);
                  }}
                >
                  رفض
                </button>
              </div>
            </section>
          );
        })
      )}

      {/* 2) حالة شام كاش لكل متجر */}
      <div className="sec-title" style={{ marginTop: 14 }}>
        <span>🏪 إعدادات شام كاش حسب المتجر ({storesList.length})</span>
      </div>

      {storesQ.loading && <Loading />}
      {storesList.map((s) => {
        const hasQr = Boolean(s.shamcash_qr_url);
        const hasCode = Boolean(s.shamcash_code);
        return (
          <div key={s.id} className="admin-list-card">
            <div className="store-card__head">
              <div style={{ minWidth: 0 }}>
                <strong style={{ color: 'var(--primary)', fontSize: 15.5, display: 'block' }}>
                  {s.name}
                </strong>
                <small className="auth-muted">
                  {s.shamcash_enabled
                    ? `${hasQr ? 'باركود ✓' : 'بدون باركود'} · ${hasCode ? 'كود ✓' : 'بدون كود'}`
                    : 'الدفع كاش عند الاستلام فقط'}
                </small>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <span className={s.shamcash_enabled ? 'badge badge--delivered' : 'badge'}>
                  {s.shamcash_enabled ? 'مفعّل' : 'متوقف'}
                </span>
                <button
                  type="button"
                  className="pill-btn btn-sm"
                  onClick={() => setEditingStore(s)}
                >
                  ⚙️ تعديل
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {/* نافذة تعديل شام كاش لمتجر محدد */}
      {editingStore && (
        <div className="sheet-backdrop" onClick={() => setEditingStore(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            <div className="store-card__head" style={{ marginBottom: 10 }}>
              <strong style={{ fontSize: 17, color: 'var(--primary)' }}>
                شام كاش · {editingStore.name}
              </strong>
              <button type="button" className="pill-btn btn-sm" onClick={() => setEditingStore(null)}>
                إغلاق
              </button>
            </div>
            <StoreShamCash
              store={editingStore}
              onSaved={async () => {
                await storesQ.reload();
                setToast('تم تحديث شام كاش للمتجر ✓');
                setEditingStore(null);
              }}
            />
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

      {/* نافذة أسباب رفض الإيصال */}
      {rejectItem && (
        <div className="sheet-backdrop" onClick={() => setRejectItem(null)}>
          <div className="sheet-panel auth-form" onClick={(e) => e.stopPropagation()}>
            <h3 className="auth-title" style={{ margin: 0 }}>
              رفض الإيصال — طلب #{rejectItem.orders?.order_no ?? '—'}
            </h3>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {PAY_REJECT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  className="pill-btn"
                  disabled={act.busy}
                  onClick={() => void confirmReject(r)}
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
                onClick={() => void confirmReject(customReason)}
              >
                تأكيد الرفض
              </button>
              <button type="button" className="pill-btn" onClick={() => setRejectItem(null)}>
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
