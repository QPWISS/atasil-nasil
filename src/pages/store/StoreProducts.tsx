import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { sb, rows } from '@/lib/api';
import { compressImage } from '@/lib/imageCompress';
import { useAction, useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import type { Product, ProductOptionGroup } from '@/lib/types';
import { parseProductOptions } from '@/lib/cartOptions';
import { isFashionCategory, productIconForCategory } from '@/lib/categoryMeta';
import { ProductOptionsEditor } from '@/components/ProductOptionsEditor';
import { ErrorBox, Loading } from '@/components/common';

export function StoreProducts({
  storeId,
  cur,
  sections = [],
  categoryName,
  categoryIcon,
}: {
  storeId: string;
  cur: string;
  sections?: string[];
  categoryName?: string | null;
  categoryIcon?: string | null;
}) {
  const isFashion = isFashionCategory(categoryName);
  const itemPlaceholder = productIconForCategory(categoryName, categoryIcon);
  const [secFilter, setSecFilter] = useState('ALL');
  const [toast, setToast] = useState('');

  // نافذة إضافة/تعديل منتج
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<Product | null>(null);
  const [fName, setFName] = useState('');
  const [fPrice, setFPrice] = useState('');
  const [fDisc, setFDisc] = useState('');
  const [fSection, setFSection] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fImage, setFImage] = useState('');
  const [fOptions, setFOptions] = useState<ProductOptionGroup[]>([]);

  // نافذة لصق قائمة
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteSec, setPasteSec] = useState('');

  // نافذة تعديل الأسعار بنسبة %
  const [showPct, setShowPct] = useState(false);
  const [pctValue, setPctValue] = useState('');
  const [pctSection, setPctSection] = useState('ALL');

  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const q = useLoad(
    async () =>
      rows<Product>(
        await sb().from('products').select('*').eq('store_id', storeId).order('sort').order('name'),
      ),
    [storeId],
  );

  const allProducts = q.data ?? [];
  const hasUncat = allProducts.some((p) => !(p.section_name ?? '').trim());
  const allSections = Array.from(
    new Set([
      ...sections,
      ...allProducts.map((p) => (p.section_name ?? '').trim()).filter(Boolean),
    ]),
  );
  const tabSections = hasUncat && !allSections.includes('المنتجات') ? ['المنتجات', ...allSections] : allSections;

  const visible = allProducts.filter((p) => {
    if (secFilter === 'ALL') return true;
    const sec = (p.section_name ?? '').trim() || 'المنتجات';
    return sec === secFilter;
  });

  function openAddModal() {
    setEditTarget(null);
    setFName('');
    setFPrice('');
    setFDisc('');
    setFSection(secFilter !== 'ALL' && secFilter !== 'المنتجات' ? secFilter : '');
    setFDesc('');
    setFImage('');
    setFOptions([]);
    act.setError(null);
    setShowForm(true);
  }

  function openEditModal(p: Product) {
    const hasDisc = Number(p.discount_percent ?? 0) > 0 && Boolean(p.original_price);
    setEditTarget(p);
    setFName(p.name);
    setFPrice(String(hasDisc && p.original_price ? p.original_price : p.price));
    setFDisc(Number(p.discount_percent ?? 0) > 0 ? String(p.discount_percent) : '');
    setFSection(p.section_name ?? '');
    setFDesc(p.description ?? '');
    setFImage(p.image_url ?? '');
    setFOptions(parseProductOptions(p.options));
    act.setError(null);
    setShowForm(true);
  }

  async function onUploadImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await act.run(async () => {
      const compressed = await compressImage(file);
      const fileName = `${storeId}-${Date.now()}.jpg`;
      const { error: upErr } = await sb().storage.from('products').upload(fileName, compressed, {
        contentType: 'image/jpeg',
        upsert: true,
      });
      if (upErr) throw upErr;
      const { data } = sb().storage.from('products').getPublicUrl(fileName);
      setFImage(data.publicUrl);
    });
  }

  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    const base = fPrice.trim() ? Number(fPrice) : 0;
    const disc = Number(fDisc || '0');
    const ok = await act.run(async () => {
      if (!fName.trim()) throw new Error('اكتب اسم المنتج.');
      if (!Number.isFinite(base) || base < 0) throw new Error('السعر غير صحيح.');
      if (!Number.isFinite(disc) || disc < 0 || disc > 95) {
        throw new Error('نسبة الخصم لازم تكون بين 0 و 95%.');
      }
      const finalPrice = disc > 0 ? Math.max(0, Math.round(base * (1 - disc / 100))) : base;
      const payload = {
        name: fName.trim(),
        price: finalPrice,
        original_price: disc > 0 ? base : null,
        discount_percent: disc,
        section_name: fSection.trim() || null,
        description: fDesc.trim() || null,
        image_url: fImage.trim() || null,
        options: fOptions,
      };
      if (editTarget) {
        const { error } = await sb().from('products').update(payload).eq('id', editTarget.id);
        if (error) throw error;
      } else {
        const { error } = await sb()
          .from('products')
          .insert({ ...payload, store_id: storeId, is_available: true });
        if (error) throw error;
      }
    });
    if (ok) {
      setShowForm(false);
      setToast(editTarget ? 'تم تعديل المنتج ✓' : 'تمت إضافة المنتج ✓');
      await q.reload();
    }
  }

  async function deleteEditingProduct() {
    if (!editTarget) return;
    if (!window.confirm(`حذف «${editTarget.name}» نهائياً؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('products').delete().eq('id', editTarget.id);
      if (error) throw error;
    });
    if (ok) {
      setShowForm(false);
      setToast('تم حذف المنتج');
      await q.reload();
    }
  }

  async function toggleAvailable(p: Product) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('products')
        .update({ is_available: !p.is_available })
        .eq('id', p.id);
      if (error) throw error;
    });
    if (ok) {
      setToast(p.is_available ? 'تم إخفاء المنتج' : 'تم إظهار المنتج ✓');
      await q.reload();
    }
  }

  async function submitPaste(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const lines = pasteText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) throw new Error('اكتب منتجاً واحداً على الأقل.');
      const items = lines.map((line, idx) => {
        const parts = line.split(/[|،,-]/).map((s) => s.trim()).filter(Boolean);
        const name = parts[0] ?? '';
        const price = Number(parts[1] ?? '');
        const desc = parts[2] ?? '';
        if (!name || !Number.isFinite(price) || price < 0) {
          throw new Error(`خطأ بالسطر ${idx + 1}: اكتب الصيغة (اسم المنتج | السعر)`);
        }
        return {
          store_id: storeId,
          name,
          price,
          description: desc || null,
          section_name: pasteSec.trim() || null,
          is_available: true,
        };
      });
      const { error } = await sb().from('products').insert(items);
      if (error) throw error;
      setToast(`تمت إضافة ${items.length} منتج ✓`);
    });
    if (ok) {
      setPasteText('');
      setShowPaste(false);
      await q.reload();
    }
  }

  async function submitPercent(e: FormEvent) {
    e.preventDefault();
    const pct = Number(pctValue);
    const ok = await act.run(async () => {
      if (!Number.isFinite(pct) || pct === 0 || pct <= -95 || pct > 300) {
        throw new Error('أدخل نسبة صحيحة (مثال: 10 للزيادة أو -10 للتخفيض).');
      }
      const targets = allProducts.filter(
        (p) => pctSection === 'ALL' || (p.section_name ?? '') === pctSection,
      );
      if (targets.length === 0) throw new Error('لا توجد منتجات لتعديل أسعارها.');
      const factor = 1 + pct / 100;
      for (const p of targets) {
        const nextPrice = Math.max(0, Math.round(p.price * factor));
        const nextOrig = p.original_price
          ? Math.max(0, Math.round(p.original_price * factor))
          : null;
        const { error } = await sb()
          .from('products')
          .update({ price: nextPrice, original_price: nextOrig })
          .eq('id', p.id);
        if (error) throw error;
      }
      setToast(`تم تعديل أسعار ${targets.length} منتج ✓`);
    });
    if (ok) {
      setPctValue('');
      setShowPct(false);
      await q.reload();
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* صف الأزرار الثلاثة المطابق لصورة mare-main */}
      <div className="store-prod-toolbar">
        <button type="button" className="sky-pill-btn store-prod-toolbar__main" onClick={openAddModal}>
          + منتج جديد
        </button>
        <button
          type="button"
          className="pill-btn store-prod-toolbar__alt"
          onClick={() => {
            act.setError(null);
            setShowPaste(true);
          }}
        >
          📋 لصق قائمة
        </button>
        <button
          type="button"
          className="pill-btn store-prod-toolbar__alt"
          onClick={() => {
            act.setError(null);
            setShowPct(true);
          }}
        >
          % الأسعار
        </button>
      </div>

      {/* تبويبات الأقسام الأفقية بخط سفلي أزرق مثل الصورة */}
      <div className="mare-gtabs">
        <button
          type="button"
          className={secFilter === 'ALL' ? 'mare-gtabs__btn mare-gtabs__btn--on' : 'mare-gtabs__btn'}
          onClick={() => setSecFilter('ALL')}
        >
          الكل
        </button>
        {tabSections.map((sec) => (
          <button
            key={sec}
            type="button"
            className={secFilter === sec ? 'mare-gtabs__btn mare-gtabs__btn--on' : 'mare-gtabs__btn'}
            onClick={() => setSecFilter(sec)}
          >
            {sec}
          </button>
        ))}
      </div>

      {q.loading && <Loading />}
      <ErrorBox message={q.error} />

      {visible.length === 0 && !q.loading ? (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد منتجات في هذا القسم بعد. اضغط «+ منتج جديد» للإضافة.
        </div>
      ) : (
        visible.map((p) => {
          const hasDisc = Number(p.discount_percent ?? 0) > 0 && Boolean(p.original_price);
          return (
            <div
              key={p.id}
              className={p.is_available ? 'store-prod-card' : 'store-prod-card store-prod-card--hidden'}
            >
              <div className="store-prod-card__thumb">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.name} loading="lazy" />
                ) : (
                  <span aria-hidden="true">🛒</span>
                )}
              </div>

              <div className="store-prod-card__body">
                <strong className="store-prod-card__name">{p.name}</strong>
                <div className="store-prod-card__price">
                  <span>{p.price > 0 ? money(p.price, cur) : 'حسب الطلب'}</span>
                  {hasDisc && p.original_price && (
                    <>
                      <span className="auth-muted" style={{ textDecoration: 'line-through', fontSize: 12 }}>
                        {money(p.original_price, cur)}
                      </span>
                      <span className="badge badge--cancelled">-{p.discount_percent}%</span>
                    </>
                  )}
                </div>
                <small className="auth-muted">
                  {(p.section_name ?? '').trim() || 'المنتجات'}
                  {parseProductOptions(p.options).length > 0 ? ' · 🧩 خيارات' : ''}
                  {!p.is_available ? ' · مخفي عن الزبائن' : ''}
                </small>
              </div>

              <div className="store-prod-card__actions">
                <button
                  type="button"
                  className="sq-icon-outline"
                  title="تعديل المنتج"
                  aria-label={`تعديل ${p.name}`}
                  onClick={() => openEditModal(p)}
                >
                  ✏️
                </button>
                <button
                  type="button"
                  className={p.is_available ? 'sq-icon-outline' : 'sq-icon-outline sq-icon-outline--muted'}
                  title={p.is_available ? 'إخفاء عن الزبائن' : 'إظهار للزبائن'}
                  aria-label={p.is_available ? `إخفاء ${p.name}` : `إظهار ${p.name}`}
                  disabled={act.busy}
                  onClick={() => void toggleAvailable(p)}
                >
                  {p.is_available ? '👁️' : '🙈'}
                </button>
              </div>
            </div>
          );
        })
      )}

      {/* نافذة إضافة / تعديل منتج */}
      {showForm && (
        <div className="sheet-backdrop" onClick={() => setShowForm(false)}>
          <form
            className="sheet-panel sheet-panel--sand auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void saveProduct(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>
              {editTarget ? `تعديل: ${editTarget.name}` : '➕ منتج جديد'}
            </h3>
            <input
              className="auth-input"
              style={{ background: '#ffffff' }}
              placeholder="اسم المنتج"
              value={fName}
              onChange={(e) => setFName(e.target.value)}
            />
            <div className="row">
              <input
                className="auth-input auth-ltr"
                style={{ flex: 1, background: '#ffffff' }}
                type="number"
                min="0"
                placeholder={`السعر بـ ${cur} (اختياري)`}
                value={fPrice}
                onChange={(e) => setFPrice(e.target.value)}
              />
              <input
                className="auth-input auth-ltr"
                style={{ width: 110, background: '#ffffff' }}
                type="number"
                min="0"
                max="95"
                placeholder="خصم %"
                value={fDisc}
                onChange={(e) => setFDisc(e.target.value)}
              />
            </div>
            {allSections.length > 0 && (
              <select
                className="auth-input"
                style={{ background: '#ffffff' }}
                value={fSection}
                onChange={(e) => setFSection(e.target.value)}
              >
                <option value="">القسم: المنتجات (افتراضي)</option>
                {allSections.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            )}
            <input
              className="auth-input"
              style={{ background: '#ffffff' }}
              placeholder="وصف قصير (اختياري)"
              value={fDesc}
              onChange={(e) => setFDesc(e.target.value)}
            />
            <label className="auth-label" style={{ margin: 0 }}>
              صورة المنتج (اختياري)
              <input
                className="auth-input"
                style={{ background: '#ffffff' }}
                type="file"
                accept="image/*"
                onChange={(e) => void onUploadImage(e)}
              />
            </label>
            {fImage && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img
                  src={fImage}
                  alt="معاينة"
                  style={{ width: 58, height: 58, objectFit: 'cover', borderRadius: 10 }}
                />
                <button type="button" className="danger-outline-btn btn-sm" onClick={() => setFImage('')}>
                  إزالة الصورة
                </button>
              </div>
            )}
            <ProductOptionsEditor groups={fOptions} cur={cur} isFashion={isFashion} onChange={setFOptions} />
            <ErrorBox message={act.error} />
            <div className="row">
              <button type="submit" className="sky-pill-btn" style={{ flex: 1, padding: '12px 16px' }} disabled={act.busy}>
                {act.busy ? 'جارٍ الحفظ…' : 'حفظ المنتج'}
              </button>
              {editTarget && (
                <button
                  type="button"
                  className="danger-outline-btn"
                  style={{ padding: '12px 14px' }}
                  disabled={act.busy}
                  onClick={() => void deleteEditingProduct()}
                >
                  🗑️ حذف
                </button>
              )}
            </div>
            <button type="button" className="pill-btn" style={{ width: '100%' }} onClick={() => setShowForm(false)}>
              إغلاق
            </button>
          </form>
        </div>
      )}

      {/* نافذة لصق قائمة */}
      {showPaste && (
        <div className="sheet-backdrop" onClick={() => setShowPaste(false)}>
          <form
            className="sheet-panel sheet-panel--sand auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void submitPaste(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>📋 لصق قائمة منتجات</h3>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
              اكتب كل منتج بسطر منفصل بالصيغة: <strong>اسم المنتج | السعر (ل.س)</strong>
            </p>
            {allSections.length > 0 && (
              <select
                className="auth-input"
                style={{ background: '#ffffff' }}
                value={pasteSec}
                onChange={(e) => setPasteSec(e.target.value)}
              >
                <option value="">إضافة في القسم الافتراضي</option>
                {allSections.map((sec) => (
                  <option key={sec} value={sec}>
                    ضمن قسم: {sec}
                  </option>
                ))}
              </select>
            )}
            <textarea
              className="auth-input"
              style={{ background: '#ffffff' }}
              rows={6}
              placeholder={'شاي | 15000\nزيت نباتي | 25000\nسكر 1 كغ | 12000'}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <ErrorBox message={act.error} />
            <button type="submit" className="sky-pill-btn" style={{ width: '100%', padding: '12px 16px' }} disabled={act.busy}>
              {act.busy ? 'جارٍ الإضافة…' : 'إضافة كل المنتجات'}
            </button>
            <button type="button" className="pill-btn" style={{ width: '100%' }} onClick={() => setShowPaste(false)}>
              إغلاق
            </button>
          </form>
        </div>
      )}

      {/* نافذة تعديل الأسعار بنسبة % */}
      {showPct && (
        <div className="sheet-backdrop" onClick={() => setShowPct(false)}>
          <form
            className="sheet-panel sheet-panel--sand auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void submitPercent(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>% تعديل الأسعار بنسبة مئوية</h3>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
              رقم موجب للزيادة (مثال: 10) أو سالب للتخفيض (مثال: -10).
            </p>
            <input
              className="auth-input auth-ltr"
              style={{ background: '#ffffff' }}
              type="number"
              step="any"
              placeholder="النسبة % (مثال: 10 أو -10)"
              value={pctValue}
              onChange={(e) => setPctValue(e.target.value)}
            />
            {allSections.length > 0 && (
              <select
                className="auth-input"
                style={{ background: '#ffffff' }}
                value={pctSection}
                onChange={(e) => setPctSection(e.target.value)}
              >
                <option value="ALL">كل منتجات المتجر</option>
                {allSections.map((sec) => (
                  <option key={sec} value={sec}>
                    قسم: {sec}
                  </option>
                ))}
              </select>
            )}
            <ErrorBox message={act.error} />
            <button type="submit" className="sky-pill-btn" style={{ width: '100%', padding: '12px 16px' }} disabled={act.busy}>
              {act.busy ? 'جارٍ التعديل…' : 'تطبيق النسبة'}
            </button>
            <button type="button" className="pill-btn" style={{ width: '100%' }} onClick={() => setShowPct(false)}>
              إغلاق
            </button>
          </form>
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
