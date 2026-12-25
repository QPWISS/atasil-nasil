import { useEffect, useState, type FormEvent } from 'react';
import { sb, rows } from '@/lib/api';
import { formatAutoScheduleLabel, isStoreOpenNow, storeStatusInfo } from '@/lib/storeHours';
import { matchesSearch } from '@/lib/text';
import { useAction, useLoad } from '@/lib/useLoad';
import type { Category, Store } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';
import { AdminStoreDetail } from '@/pages/admin/AdminStoreDetail';

export function AdminStores({ cur }: { cur: string }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [addOpen, setAddOpen] = useState(false);
  const [sName, setSName] = useState('');
  const [sCatId, setSCatId] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sHours, setSHours] = useState('');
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
        await sb().from('stores').select('*').order('sort').order('name'),
      ),
    [],
    25000,
  );

  const catsQ = useLoad(
    async () =>
      rows<Category>(
        await sb().from('categories').select('*').order('sort').order('name'),
      ),
    [],
  );

  if (selectedId) {
    return (
      <AdminStoreDetail
        storeId={selectedId}
        cur={cur}
        onBack={() => {
          setSelectedId(null);
          void storesQ.reload();
        }}
        onDeleted={() => {
          setSelectedId(null);
          void storesQ.reload();
        }}
      />
    );
  }

  // إخفاء المتاجر الخلفية للأقسام المباشرة حتى تبقى قائمة المحلات نظيفة للمتاجر فقط
  const regularStores = (storesQ.data ?? []).filter((s) => !s.is_direct_category);
  const catMap = new Map((catsQ.data ?? []).map((c) => [c.id, c]));

  const visible = regularStores.filter((s) => {
    if (catFilter !== 'ALL' && (s.category_id ?? '') !== catFilter) return false;
    return matchesSearch(s.name, q) || matchesSearch(s.phone, q);
  });

  async function toggleOpen(s: Store) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('stores')
        .update({ is_open: !s.is_open })
        .eq('id', s.id);
      if (error) throw error;
    });
    if (ok) {
      setToast(s.is_open ? 'تم إغلاق المتجر' : 'تم فتح المتجر ✓');
      await storesQ.reload();
    }
  }

  async function createStore(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      if (!sName.trim()) throw new Error('اكتب اسم المتجر.');
      const { error } = await sb().from('stores').insert({
        name: sName.trim(),
        category_id: sCatId || null,
        phone: sPhone.trim() || null,
        working_hours: sHours.trim() || null,
        delivery_fee: 0,
        min_order: 0,
        is_open: true,
        is_active: true,
        is_direct_category: false,
      });
      if (error) throw error;
    });
    if (ok) {
      setAddOpen(false);
      setSName('');
      setSCatId('');
      setSPhone('');
      setSHours('');
      setToast('تمت إضافة المتجر بنجاح ✅');
      await storesQ.reload();
    }
  }

  return (
    <div className="page">
      <div className="store-card__head">
        <strong style={{ color: 'var(--primary)', fontSize: 17 }}>
          🏪 المحلات ({regularStores.length})
        </strong>
        <button
          type="button"
          className="sky-pill-btn btn-sm"
          onClick={() => {
            act.setError(null);
            setAddOpen(true);
          }}
        >
          + متجر جديد
        </button>
      </div>

      <input
        className="auth-input"
        style={{ background: '#ffffff' }}
        type="search"
        placeholder="🔍 ابحث عن متجر بالاسم أو الرقم..."
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      {(catsQ.data ?? []).length > 0 && (
        <div className="mare-gtabs">
          <button
            type="button"
            className={catFilter === 'ALL' ? 'mare-gtabs__btn mare-gtabs__btn--on' : 'mare-gtabs__btn'}
            onClick={() => setCatFilter('ALL')}
          >
            الكل ({regularStores.length})
          </button>
          {(catsQ.data ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              className={catFilter === c.id ? 'mare-gtabs__btn mare-gtabs__btn--on' : 'mare-gtabs__btn'}
              onClick={() => setCatFilter(c.id)}
            >
              {c.icon ? `${c.icon} ` : ''}{c.name}
            </button>
          ))}
        </div>
      )}

      {storesQ.loading && <Loading />}
      <ErrorBox message={storesQ.error ?? act.error} />

      {visible.length === 0 && !storesQ.loading ? (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد متاجر مطابقة.
        </div>
      ) : (
        visible.map((s) => {
          const cat = s.category_id ? catMap.get(s.category_id) : undefined;
          const stInfo = storeStatusInfo(s);
          const openNow = isStoreOpenNow(s);
          const hrs = s.auto_schedule_enabled
            ? formatAutoScheduleLabel(s.open_time, s.close_time) || s.working_hours
            : s.working_hours;

          return (
            <div key={s.id} className="admin-store-row">
              <button
                type="button"
                className="admin-store-row__main"
                style={{ background: 'none', border: 0, padding: 0, textAlign: 'start', cursor: 'pointer', flex: 1 }}
                onClick={() => setSelectedId(s.id)}
              >
                {s.image_url ? (
                  <img src={s.image_url} alt={s.name} className="cust-store-card__img" loading="lazy" />
                ) : (
                  <div className="cust-store-card__placeholder">{cat?.icon || '🏪'}</div>
                )}
                <div style={{ minWidth: 0 }}>
                  <strong className="admin-store-row__name">{s.name}</strong>
                  <div className="admin-store-row__meta">
                    {cat ? cat.name : 'بدون قسم'}
                    {s.shamcash_enabled ? ' · 📲 شام كاش' : ''}
                    {hrs ? ` · 🕒 ${hrs}` : ''}
                    {!s.is_active ? ' · موقوف' : ''}
                  </div>
                </div>
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className={openNow ? 'store-pill store-pill--open' : 'store-pill store-pill--closed'}
                  style={{ border: 0, cursor: 'pointer', fontFamily: 'inherit' }}
                  disabled={act.busy}
                  onClick={() => void toggleOpen(s)}
                >
                  {stInfo.label}
                </button>
                <button
                  type="button"
                  className="pill-btn btn-sm"
                  onClick={() => setSelectedId(s.id)}
                >
                  إدارة
                </button>
              </div>
            </div>
          );
        })
      )}

      {addOpen && (
        <div className="sheet-backdrop" onClick={() => setAddOpen(false)}>
          <form
            className="sheet-panel sheet-panel--sand auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void createStore(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>🏪 إضافة متجر جديد</h3>
            <input
              className="auth-input"
              style={{ background: '#ffffff' }}
              placeholder="اسم المتجر"
              value={sName}
              onChange={(e) => setSName(e.target.value)}
              required
            />
            <select
              className="auth-input"
              style={{ background: '#ffffff' }}
              value={sCatId}
              onChange={(e) => setSCatId(e.target.value)}
            >
              <option value="">اختر القسم (اختياري)</option>
              {(catsQ.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon ? `${c.icon} ` : ''}{c.name}
                </option>
              ))}
            </select>
            <input
              className="auth-input auth-ltr"
              style={{ background: '#ffffff' }}
              type="tel"
              placeholder="رقم واتساب المتجر (اختياري)"
              value={sPhone}
              onChange={(e) => setSPhone(e.target.value)}
            />
            <input
              className="auth-input"
              style={{ background: '#ffffff' }}
              placeholder="ساعات الدوام (اختياري)"
              value={sHours}
              onChange={(e) => setSHours(e.target.value)}
            />
            <ErrorBox message={act.error} />
            <div className="row">
              <button type="submit" className="sky-pill-btn" style={{ flex: 1, padding: '11px 14px' }} disabled={act.busy}>
                {act.busy ? 'جارٍ الإضافة…' : 'إضافة المتجر'}
              </button>
              <button type="button" className="pill-btn" onClick={() => setAddOpen(false)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && <div className="mare-toast" role="status">{toast}</div>}
    </div>
  );
}
