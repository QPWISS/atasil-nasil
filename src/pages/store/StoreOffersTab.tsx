import { useEffect, useState, type FormEvent } from 'react';
import { sb, rows } from '@/lib/api';
import { useAction, useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import type { Product, Store } from '@/lib/types';
import { ErrorBox } from '@/components/common';

export function StoreOffersTab({
  store,
  cur,
  onSaved,
}: {
  store: Store;
  cur: string;
  onSaved: () => Promise<void>;
}) {
  const [offerText, setOfferText] = useState(store.offer_text ?? '');
  const [prodId, setProdId] = useState('');
  const [pct, setPct] = useState('');
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    setOfferText(store.offer_text ?? '');
  }, [store.id, store.offer_text]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const prodQ = useLoad(
    async () =>
      rows<Product>(
        await sb().from('products').select('*').eq('store_id', store.id).order('name'),
      ),
    [store.id],
  );

  const products = prodQ.data ?? [];
  const activeProdId = prodId || products[0]?.id || '';
  const discounted = products.filter((p) => Number(p.discount_percent ?? 0) > 0);

  async function saveOfferMsg(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('update_store_profile_by_staff', {
        p_store_id: store.id,
        p_working_hours: store.working_hours ?? null,
        p_menu_sections: Array.isArray(store.menu_sections) ? store.menu_sections : [],
        p_offer_text: offerText.trim() || null,
      });
      if (error) throw error;
    });
    if (ok) {
      setToast('تم حفظ رسالة العرض ✓');
      await onSaved();
    }
  }

  async function applyDiscount(e: FormEvent) {
    e.preventDefault();
    const p = products.find((x) => x.id === activeProdId);
    const val = Number(pct);
    const ok = await act.run(async () => {
      if (!p) throw new Error('اختر منتجاً أولاً.');
      if (!Number.isFinite(val) || val < 1 || val > 95) {
        throw new Error('نسبة الخصم لازم تكون بين 1 و 95%.');
      }
      const base = p.original_price ?? p.price;
      const nextPrice = Math.max(0, Math.round(base * (1 - val / 100)));
      const { error } = await sb()
        .from('products')
        .update({ original_price: base, discount_percent: val, price: nextPrice })
        .eq('id', p.id);
      if (error) throw error;
    });
    if (ok) {
      setPct('');
      setToast('تم تطبيق الخصم ✓');
      await prodQ.reload();
    }
  }

  async function removeDiscount(p: Product) {
    const ok = await act.run(async () => {
      const restored = p.original_price ?? p.price;
      const { error } = await sb()
        .from('products')
        .update({ price: restored, original_price: null, discount_percent: 0 })
        .eq('id', p.id);
      if (error) throw error;
    });
    if (ok) {
      setToast('تم إلغاء الخصم');
      await prodQ.reload();
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <ErrorBox message={act.error} />

      {/* رسالة عرض للمتجر — مطابقة تماماً لصورة mare-main */}
      <div>
        <h2 className="store-sec-heading">رسالة عرض للمتجر</h2>
        <form className="admin-list-card auth-form" onSubmit={(e) => void saveOfferMsg(e)}>
          <p className="auth-muted" style={{ margin: 0, fontSize: 13.5 }}>
            تظهر أعلى صفحة متجرك للزبائن.
          </p>
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="مثال: توصيل مجاني على كل الوجبات اليوم"
            maxLength={240}
            value={offerText}
            onChange={(e) => setOfferText(e.target.value)}
          />
          <button
            type="submit"
            className="sky-pill-btn"
            style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
            disabled={act.busy}
          >
            حفظ الرسالة
          </button>
        </form>
      </div>

      {/* خصم على منتج — مطابقة تماماً لصورة mare-main */}
      <div>
        <h2 className="store-sec-heading">خصم على منتج</h2>
        <form className="admin-list-card auth-form" onSubmit={(e) => void applyDiscount(e)}>
          <select
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            value={activeProdId}
            onChange={(e) => setProdId(e.target.value)}
          >
            {products.length === 0 && <option value="">لا توجد منتجات بعد</option>}
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {money(p.original_price ?? p.price, cur)}
              </option>
            ))}
          </select>
          <input
            className="auth-input auth-ltr"
            style={{ background: '#f5f5dc' }}
            type="number"
            min="1"
            max="95"
            placeholder="نسبة الخصم %"
            value={pct}
            onChange={(e) => setPct(e.target.value)}
          />
          <button
            type="submit"
            className="sky-pill-btn"
            style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
            disabled={act.busy || !activeProdId}
          >
            تطبيق الخصم
          </button>
        </form>
      </div>

      {/* العروض الفعّالة حالياً */}
      {discounted.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 className="store-sec-heading">الخصومات الفعّالة ({discounted.length})</h2>
          {discounted.map((p) => (
            <div key={p.id} className="store-sec-card">
              <div>
                <strong style={{ color: 'var(--primary)' }}>{p.name}</strong>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <strong style={{ color: 'var(--primary)', fontSize: 14 }}>{money(p.price, cur)}</strong>
                  {p.original_price && (
                    <span className="auth-muted" style={{ textDecoration: 'line-through', fontSize: 12 }}>
                      {money(p.original_price, cur)}
                    </span>
                  )}
                  <span className="badge badge--cancelled">-{p.discount_percent}%</span>
                </div>
              </div>
              <button
                type="button"
                className="danger-outline-btn btn-sm"
                disabled={act.busy}
                onClick={() => void removeDiscount(p)}
              >
                إلغاء الخصم
              </button>
            </div>
          ))}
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
