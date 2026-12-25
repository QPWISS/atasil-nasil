import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows } from '@/lib/api';
import { fmtTime, money } from '@/lib/money';
import { useNetworkStatus } from '@/lib/network';
import { useAction, useLoad } from '@/lib/useLoad';
import type { CustomDeliveryRequest, CustomDeliveryStatus } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

const CD_STATUS_LABEL: Record<CustomDeliveryStatus, string> = {
  pending: 'بانتظار الموافقة',
  accepted: 'تم القبول',
  on_the_way: 'السائق بالطريق',
  delivered: 'تم التسليم ✓',
  cancelled: 'ملغي',
  rejected: 'مرفوض',
};

const CD_STATUS_CLS: Record<CustomDeliveryStatus, string> = {
  pending: 'badge badge--pending',
  accepted: 'badge badge--accepted',
  on_the_way: 'badge badge--on_the_way',
  delivered: 'badge badge--delivered',
  cancelled: 'badge badge--cancelled',
  rejected: 'badge badge--rejected',
};

export function CustomDeliveryPage() {
  const { session } = useAuth();
  const uid = session?.user.id ?? '';
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const unifiedFee = settings?.defaultDeliveryFee ?? 0;
  const paused = settings?.orderingPaused;
  const { offline } = useNetworkStatus();

  const [pickup, setPickup] = useState('');
  const [dropoff, setDropoff] = useState('');
  const [details, setDetails] = useState('');
  const [notes, setNotes] = useState('');
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const listQ = useLoad(
    async () =>
      rows<CustomDeliveryRequest>(
        await sb()
          .from('custom_delivery_requests')
          .select('*')
          .eq('customer_id', uid)
          .order('created_at', { ascending: false })
          .limit(30),
      ),
    [uid],
    15000,
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (paused?.paused || offline) return;
    const ok = await act.run(async () => {
      if (!pickup.trim()) throw new Error('اكتب مكان الاستلام أو اسم المحل.');
      if (!dropoff.trim()) throw new Error('اكتب عنوان التسليم.');
      if (!details.trim()) throw new Error('اكتب تفاصيل الغرض المطلوب توصيله.');
      const { error } = await sb().rpc('create_custom_delivery', {
        p_pickup: pickup.trim(),
        p_dropoff: dropoff.trim(),
        p_details: details.trim(),
        p_notes: notes.trim() || null,
      });
      if (error) throw error;
    });
    if (ok) {
      setPickup('');
      setDropoff('');
      setDetails('');
      setNotes('');
      setToast('تم إرسال طلب التوصيل الخاص بنجاح ✅');
      await listQ.reload();
    }
  }

  return (
    <div className="page">
      {paused?.paused && (
        <div className="paused-banner" role="alert">
          <strong>⏸️ {paused.message}</strong>
        </div>
      )}

      <section className="hero-banner" style={{ marginBottom: 0 }}>
        <h2 className="hero-banner__title">🛵 توصيل خاص / اطلب أي شيء</h2>
        <p className="hero-banner__sub">
          أرسل غرضاً من مكان لآخر أو اطلب شراء أي منتج من محل غير مسجّل، وسيتواصل معك فريقنا فوراً.
        </p>
        <div style={{ marginTop: 8, fontSize: 13, fontWeight: 800, color: '#dbeeff' }}>
          💵 أجرة التوصيل المبدئية: {unifiedFee > 0 ? money(unifiedFee, cur) : 'حسب الاتفاق'}
        </div>
      </section>

      <form className="admin-list-card auth-form" onSubmit={(e) => void onSubmit(e)}>
        <label className="auth-label">
          من أين نستلم الطلب؟ (اسم المحل أو المكان)
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="مثال: مكتبة النور / قرب الدوار"
            maxLength={200}
            value={pickup}
            onChange={(e) => setPickup(e.target.value)}
            required
          />
        </label>

        <label className="auth-label">
          إلى أين نوصّل؟ (عنوان التسليم)
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="اكتب الحي والشارع وأقرب نقطة علام"
            maxLength={200}
            value={dropoff}
            onChange={(e) => setDropoff(e.target.value)}
            required
          />
        </label>

        <label className="auth-label">
          تفاصيل الطلب / الغرض المطلوب
          <textarea
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            rows={3}
            placeholder="اكتب بالتفصيل ما تريد إرساله أو شراءه والكمية..."
            maxLength={400}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            required
          />
        </label>

        <label className="auth-label">
          ملاحظات إضافية (اختياري)
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="مثال: يرجى الاتصال قبل الوصول"
            maxLength={250}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        <ErrorBox message={act.error} />

        <button
          type="submit"
          className="sky-pill-btn"
          style={{ width: '100%', padding: '13px 16px', fontSize: 16 }}
          disabled={act.busy || offline || Boolean(paused?.paused)}
        >
          {offline
            ? '📡 لا يوجد اتصال بالإنترنت'
            : act.busy
              ? 'جارٍ الإرسال…'
              : 'إرسال طلب التوصيل الخاص'}
        </button>
      </form>

      <div className="sec-title">
        <span>طلبات التوصيل الخاص السابقة ({(listQ.data ?? []).length})</span>
      </div>

      {listQ.loading && <Loading />}
      <ErrorBox message={listQ.error} />

      {(listQ.data ?? []).length === 0 && !listQ.loading ? (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد طلبات توصيل خاص بعد.
        </div>
      ) : (
        (listQ.data ?? []).map((r) => (
          <section key={r.id} className="oc-card">
            <div className="oc-head">
              <strong className="oc-no">توصيل خاص #{r.request_no}</strong>
              <span className={CD_STATUS_CLS[r.status]}>{CD_STATUS_LABEL[r.status]}</span>
            </div>
            <small className="auth-muted">{fmtTime(r.created_at)}</small>
            <div className="ord-store-strip">
              <div><strong>من:</strong> {r.pickup_place}</div>
              <div><strong>إلى:</strong> {r.dropoff_place}</div>
              <div style={{ marginTop: 4 }}>{r.details}</div>
            </div>
            {r.admin_note && (
              <div style={{ background: '#eaf3ff', padding: '7px 10px', borderRadius: 10, fontSize: 13, color: 'var(--primary)' }}>
                <strong>📣 رد الإدارة:</strong> {r.admin_note}
              </div>
            )}
            <div className="oc-price-row">
              <span className="auth-muted" style={{ fontSize: 13 }}>أجرة التوصيل</span>
              <strong className="oc-total">{r.delivery_fee > 0 ? money(r.delivery_fee, cur) : 'حسب الاتفاق'}</strong>
            </div>
          </section>
        ))
      )}

      {toast && <div className="mare-toast" role="status">{toast}</div>}
    </div>
  );
}
