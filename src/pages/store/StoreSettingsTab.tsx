import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { sb } from '@/lib/api';
import { formatAutoScheduleLabel } from '@/lib/storeHours';
import { useAction } from '@/lib/useLoad';
import type { Store } from '@/lib/types';
import { ErrorBox } from '@/components/common';
import { InstallAppCard } from '@/components/InstallAppCard';
import { StoreShamCash } from '@/pages/store/StoreShamCash';

export function StoreSettingsTab({
  store,
  onSaved,
}: {
  store: Store;
  onSaved: () => Promise<void>;
}) {
  const [workingHours, setWorkingHours] = useState(store.working_hours ?? '');
  const [autoSched, setAutoSched] = useState(Boolean(store.auto_schedule_enabled));
  const [openTime, setOpenTime] = useState(store.open_time || '09:00');
  const [closeTime, setCloseTime] = useState(store.close_time || '23:00');
  const [savedMsg, setSavedMsg] = useState('');
  const act = useAction();

  useEffect(() => {
    setWorkingHours(store.working_hours ?? '');
    setAutoSched(Boolean(store.auto_schedule_enabled));
    setOpenTime(store.open_time || '09:00');
    setCloseTime(store.close_time || '23:00');
  }, [store.id, store.working_hours, store.auto_schedule_enabled, store.open_time, store.close_time]);

  async function saveHours(e: FormEvent) {
    e.preventDefault();
    setSavedMsg('');
    const ok = await act.run(async () => {
      const displayHours =
        workingHours.trim() ||
        (autoSched ? formatAutoScheduleLabel(openTime, closeTime) : '');
      const { error } = await sb().rpc('update_store_profile_by_staff', {
        p_store_id: store.id,
        p_working_hours: displayHours || null,
        p_menu_sections: Array.isArray(store.menu_sections) ? store.menu_sections : [],
        p_offer_text: store.offer_text ?? null,
        p_auto_schedule_enabled: autoSched,
        p_open_time: autoSched ? openTime : null,
        p_close_time: autoSched ? closeTime : null,
      });
      if (error) throw error;
      setSavedMsg('تم حفظ إعدادات الدوام بنجاح ✓');
    });
    if (ok) await onSaved();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 className="store-sec-heading">الإعدادات</h2>

      <StoreShamCash store={store} onSaved={onSaved} />

      <form className="admin-list-card auth-form" onSubmit={(e) => void saveHours(e)}>
        <strong style={{ fontSize: 16, color: 'var(--primary)' }}>🕒 ساعات الدوام والفتح التلقائي</strong>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: 'var(--primary)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={autoSched}
            onChange={(e) => setAutoSched(e.target.checked)}
            style={{ width: 18, height: 18, margin: 0 }}
          />
          <span>فتح وإغلاق المتجر تلقائياً حسب وقت الدوام</span>
        </label>

        {autoSched && (
          <div className="row">
            <label className="auth-label" style={{ flex: 1, margin: 0 }}>
              يفتح الساعة
              <input
                className="auth-input auth-ltr"
                style={{ background: '#f5f5dc' }}
                type="time"
                value={openTime}
                onChange={(e) => setOpenTime(e.target.value)}
              />
            </label>
            <label className="auth-label" style={{ flex: 1, margin: 0 }}>
              يغلق الساعة
              <input
                className="auth-input auth-ltr"
                style={{ background: '#f5f5dc' }}
                type="time"
                value={closeTime}
                onChange={(e) => setCloseTime(e.target.value)}
              />
            </label>
          </div>
        )}

        <label className="auth-label" style={{ margin: 0 }}>
          نص ساعات الدوام الظاهر للزبون (اختياري)
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="مثال: يومياً 9:00 ص - 11:00 م"
            maxLength={120}
            value={workingHours}
            onChange={(e) => setWorkingHours(e.target.value)}
          />
        </label>

        <small className="auth-muted">
          ملاحظة: يبقى زر الفتح/الإغلاق اليدوي أعلى الصفحة فعالاً دائماً في حال أردت الإغلاق الطارئ بأي لحظة.
        </small>

        <ErrorBox message={act.error} />
        {savedMsg && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>{savedMsg}</p>}
        <button type="submit" className="sky-pill-btn" style={{ width: '100%', padding: '11px 16px' }} disabled={act.busy}>
          {act.busy ? 'جارٍ الحفظ…' : 'حفظ إعدادات الدوام'}
        </button>
      </form>

      <Link to="/change-password" className="more-item-card" style={{ textDecoration: 'none' }}>
        <span className="more-item-card__icon" aria-hidden="true">🔑</span>
        <div className="more-item-card__text">
          <strong>تغيير كلمة السر</strong>
          <span>تحديث كلمة المرور الخاصة بحسابك</span>
        </div>
      </Link>

      <InstallAppCard />
    </div>
  );
}
