import { useEffect, useState } from 'react';
import { sb, rows } from '@/lib/api';
import { fmtTime, money } from '@/lib/money';
import { useAction, useLoad } from '@/lib/useLoad';
import type { CustomDeliveryRequest, CustomDeliveryStatus } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';

interface DriverOption {
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  is_online: boolean;
}

const STATUS_LBL: Record<CustomDeliveryStatus, string> = {
  pending: 'جديد',
  accepted: 'مقبول',
  on_the_way: 'في الطريق',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
  rejected: 'مرفوض',
};

function waUrl(phone: string | null | undefined, text: string): string | null {
  if (!phone) return null;
  let d = phone.replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('09') && d.length === 10) d = `963${d.slice(1)}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

export function AdminCustomDelivery({ cur }: { cur: string }) {
  const [filter, setFilter] = useState<'active' | 'finished'>('active');
  const [assignTarget, setAssignTarget] = useState<CustomDeliveryRequest | null>(null);
  const [noteInputs, setNoteInputs] = useState<Record<string, string>>({});
  const [feeInputs, setFeeInputs] = useState<Record<string, string>>({});
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const q = useLoad(
    async () =>
      rows<CustomDeliveryRequest>(
        await sb()
          .from('custom_delivery_requests')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(60),
      ),
    [],
    15000,
  );

  const driversQ = useLoad<DriverOption[]>(
    async () =>
      rows<DriverOption>(
        await sb()
          .from('driver_shifts')
          .select('driver_id, driver_name, driver_phone, is_online')
          .order('is_online', { ascending: false }),
      ),
    [],
    25000,
  );

  const drivers = driversQ.data ?? [];
  const driverMap = new Map(drivers.map((d) => [d.driver_id, d]));

  const all = q.data ?? [];
  const active = all.filter((r) => ['pending', 'accepted', 'on_the_way'].includes(r.status));
  const finished = all.filter((r) => !['pending', 'accepted', 'on_the_way'].includes(r.status));
  const displayed = filter === 'active' ? active : finished;

  async function updateReq(
    r: CustomDeliveryRequest,
    params: { status?: CustomDeliveryStatus; driverId?: string; fee?: number; note?: string },
    msg: string,
  ) {
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('update_custom_delivery', {
        p_id: r.id,
        p_status: params.status ?? null,
        p_driver_id: params.driverId ?? null,
        p_fee: params.fee ?? null,
        p_admin_note: params.note ?? null,
      });
      if (error) throw error;
    });
    if (ok) {
      setAssignTarget(null);
      setToast(msg);
      await q.reload();
    }
  }

  return (
    <div className="page">
      <div className="pill-filter-row">
        <button
          type="button"
          className={filter === 'active' ? 'pill-btn pill-btn--active' : 'pill-btn'}
          onClick={() => setFilter('active')}
        >
          الجارية ({active.length})
        </button>
        <button
          type="button"
          className={filter === 'finished' ? 'pill-btn pill-btn--active' : 'pill-btn'}
          onClick={() => setFilter('finished')}
        >
          المنتهية ({finished.length})
        </button>
      </div>

      {q.loading && <Loading />}
      <ErrorBox message={q.error ?? act.error} />

      {displayed.length === 0 && !q.loading ? (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد طلبات توصيل خاص في هذه القائمة.
        </div>
      ) : (
        displayed.map((r) => {
          const drv = r.driver_id ? driverMap.get(r.driver_id) : undefined;
          const custWa = waUrl(r.customer_phone, `مرحباً، بخصوص طلب التوصيل الخاص #${r.request_no}`);
          const drvWa = waUrl(
            drv?.driver_phone,
            `🛵 توصيل خاص #${r.request_no}\nمن: ${r.pickup_place}\nإلى: ${r.dropoff_place}\nالتفاصيل: ${r.details}`,
          );
          const isFinished = !['pending', 'accepted', 'on_the_way'].includes(r.status);

          return (
            <section key={r.id} className={r.status === 'pending' ? 'oc-card oc-card--new' : 'oc-card'}>
              <div className="oc-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong className="oc-no">توصيل خاص #{r.request_no}</strong>
                  <span className={`badge badge--${r.status}`}>{STATUS_LBL[r.status]}</span>
                </div>
                <span className="auth-muted" style={{ fontSize: 12 }}>{fmtTime(r.created_at)}</span>
              </div>

              <div className="oc-customer">
                <strong className="oc-customer__name">{r.customer_name || 'زبون'}</strong>{' '}
                <span className="auth-muted auth-ltr" style={{ fontSize: 13 }}>{r.customer_phone}</span>
              </div>

              <div className="ord-store-strip">
                <div><strong>من:</strong> {r.pickup_place}</div>
                <div><strong>إلى:</strong> {r.dropoff_place}</div>
                <div style={{ marginTop: 4 }}>{r.details}</div>
                {r.notes && <div className="auth-muted" style={{ fontSize: 12.5 }}>ملاحظة: {r.notes}</div>}
              </div>

              <div className="oc-price-row">
                <span className="auth-muted" style={{ fontSize: 13 }}>أجرة التوصيل</span>
                <strong className="oc-total">{money(r.delivery_fee, cur)}</strong>
              </div>

              {drv && (
                <div className="ord-driver-strip">
                  🛵 السائق: <strong>{drv.driver_name}</strong>
                </div>
              )}

              {!isFinished && (
                <>
                  <div className="row">
                    <input
                      className="auth-input auth-ltr"
                      style={{ width: 120, background: '#f5f5dc', padding: '7px 10px' }}
                      type="number"
                      min="0"
                      placeholder={`الأجرة (${cur})`}
                      value={feeInputs[r.id] ?? String(r.delivery_fee)}
                      onChange={(e) => setFeeInputs((p) => ({ ...p, [r.id]: e.target.value }))}
                    />
                    <input
                      className="auth-input"
                      style={{ flex: 1, background: '#f5f5dc', padding: '7px 10px' }}
                      placeholder="رد أو ملاحظة للزبون (اختياري)"
                      value={noteInputs[r.id] ?? r.admin_note ?? ''}
                      onChange={(e) => setNoteInputs((p) => ({ ...p, [r.id]: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="pill-btn btn-sm"
                      disabled={act.busy}
                      onClick={() =>
                        void updateReq(
                          r,
                          {
                            fee: Number(feeInputs[r.id] ?? r.delivery_fee) || 0,
                            note: noteInputs[r.id] ?? r.admin_note ?? '',
                          },
                          'تم تحديث الأجرة والملاحظة ✓',
                        )
                      }
                    >
                      حفظ
                    </button>
                  </div>

                  <div className="ord-actions-grid">
                    {r.status === 'pending' && (
                      <button
                        type="button"
                        className="oc-big-btn oc-big-btn--blue"
                        disabled={act.busy}
                        onClick={() => void updateReq(r, { status: 'accepted' }, 'تم قبول الطلب ✅')}
                      >
                        ✅ قبول
                      </button>
                    )}
                    <button
                      type="button"
                      className={r.driver_id ? 'oc-big-btn oc-big-btn--outline' : 'oc-big-btn oc-big-btn--blue'}
                      disabled={act.busy}
                      onClick={() => setAssignTarget(r)}
                    >
                      🛵 {r.driver_id ? 'تغيير السائق' : 'تعيين سائق'}
                    </button>
                    {r.status === 'pending' && (
                      <button
                        type="button"
                        className="oc-big-btn oc-big-btn--outline"
                        disabled={act.busy}
                        onClick={() => void updateReq(r, { status: 'rejected' }, 'تم رفض الطلب')}
                      >
                        رفض
                      </button>
                    )}
                  </div>
                </>
              )}

              <div className="ord-sec-row">
                {custWa && (
                  <a className="oc-chip-btn" href={custWa} target="_blank" rel="noopener noreferrer">
                    💬 الزبون
                  </a>
                )}
                {drvWa && !isFinished && (
                  <a className="oc-chip-btn" href={drvWa} target="_blank" rel="noopener noreferrer">
                    🔔 نبّه السائق
                  </a>
                )}
                {!isFinished && r.status === 'on_the_way' && (
                  <button
                    type="button"
                    className="oc-chip-btn"
                    disabled={act.busy}
                    onClick={() => void updateReq(r, { status: 'delivered' }, 'تم تسجيل التسليم ✅')}
                  >
                    ✅ تم التسليم
                  </button>
                )}
              </div>
            </section>
          );
        })
      )}

      {assignTarget && (
        <div className="sheet-backdrop" onClick={() => setAssignTarget(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 12px', color: 'var(--primary)', fontSize: 18 }}>
              🛵 اختر السائق · توصيل خاص #{assignTarget.request_no}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {drivers.length === 0 ? (
                <div className="empty-box">لا يوجد سائقون مسجّلون بالوردية بعد.</div>
              ) : (
                drivers.map((d) => (
                  <div key={d.driver_id} className="driver-pick-row">
                    <div>
                      <strong style={{ color: 'var(--primary)' }}>{d.driver_name || d.driver_phone}</strong>
                      <div className="auth-muted" style={{ fontSize: 12.5 }}>
                        {d.is_online ? '🟢 متصل' : '⚪ غير متصل'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={d.is_online ? 'sky-pill-btn' : 'pill-btn'}
                      disabled={act.busy}
                      onClick={() =>
                        void updateReq(
                          assignTarget,
                          {
                            driverId: d.driver_id,
                            status: assignTarget.status === 'pending' ? 'accepted' : assignTarget.status,
                          },
                          'تم تعيين السائق ✅',
                        )
                      }
                    >
                      تعيين
                    </button>
                  </div>
                ))
              )}
            </div>
            <button
              type="button"
              className="pill-btn"
              style={{ width: '100%', marginTop: 14, padding: '11px 16px' }}
              onClick={() => setAssignTarget(null)}
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {toast && <div className="mare-toast" role="status">{toast}</div>}
    </div>
  );
}
