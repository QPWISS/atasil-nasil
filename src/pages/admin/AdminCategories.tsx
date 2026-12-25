import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { parseProductOptions } from '@/lib/cartOptions';
import { categoryIcon, isFashionCategory } from '@/lib/categoryMeta';
import { compressImage } from '@/lib/imageCompress';
import { money } from '@/lib/money';
import { normalizePhone } from '@/lib/phone';
import { isSuperAdmin } from '@/lib/roles';
import { useAction, useLoad } from '@/lib/useLoad';
import type { Category, Product, ProductOptionGroup } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';
import { ProductOptionsEditor } from '@/components/ProductOptionsEditor';

interface StaffRow {
  user_id: string;
  full_name: string;
  phone: string;
}

const PRESET_EMOJIS = ['🍔', '🛒', '💊', '🍰', '🥬', '🍗', '🏠', '📚', '⛽', '🎁', '💳', '👕', '👟', '⚡'];

export function AdminCategories() {
  const { account } = useAuth();
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const actorName = account?.fullName || account?.phone || 'إدارة';

  const [toast, setToast] = useState('');
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editCat, setEditCat] = useState<Category | null>(null);
  const [cName, setCName] = useState('');
  const [cIcon, setCIcon] = useState('🏪');
  const [cSort, setCSort] = useState('0');
  const [cImage, setCImage] = useState('');
  const [uploading, setUploading] = useState(false);

  // إدارة الخدمات/المنتجات المباشرة داخل قسم محدد (للمدير العام فقط)
  const [directCat, setDirectCat] = useState<Category | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemImg, setItemImg] = useState('');
  const [itemOptions, setItemOptions] = useState<ProductOptionGroup[]>([]);
  const [showExtraFields, setShowExtraFields] = useState(false);
  const [editDirectItem, setEditDirectItem] = useState<Product | null>(null);
  const [mgrPhone, setMgrPhone] = useState('');
  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const catsQ = useLoad(
    async () =>
      rows<Category>(
        await sb().from('categories').select('*').order('sort').order('name'),
      ),
    [],
  );

  const directStoreId = directCat?.direct_store_id ?? '';

  const directItemsQ = useLoad(
    async () => {
      if (!directStoreId) return [];
      return rows<Product>(
        await sb()
          .from('products')
          .select('*')
          .eq('store_id', directStoreId)
          .order('sort')
          .order('name'),
      );
    },
    [directStoreId],
  );

  const directStaffQ = useLoad<StaffRow[]>(
    async () => {
      if (!directStoreId) return [];
      const { data, error } = await sb().rpc('admin_get_store_staff', { p_store: directStoreId });
      if (error) return [];
      return (data ?? []) as StaffRow[];
    },
    [directStoreId],
  );

  function openNewCat() {
    setEditCat(null);
    setCName('');
    setCIcon('⚡');
    setCSort(String((catsQ.data ?? []).length));
    setCImage('');
    act.setError(null);
    setCatModalOpen(true);
  }

  function openEditCat(c: Category) {
    setEditCat(c);
    setCName(c.name);
    setCIcon(c.icon || '🏪');
    setCSort(String(c.sort ?? 0));
    setCImage(c.image_url ?? '');
    act.setError(null);
    setCatModalOpen(true);
  }

  async function onPickCatImg(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setUploading(true);
    try {
      await act.run(async () => {
        const comp = await compressImage(f, 720, 0.8);
        const fn = `cat-${Date.now()}.jpg`;
        const { error: upErr } = await sb()
          .storage.from('app-assets')
          .upload(fn, comp, { contentType: 'image/jpeg', upsert: true });
        if (upErr) throw upErr;
        const { data } = sb().storage.from('app-assets').getPublicUrl(fn);
        setCImage(data.publicUrl);
      });
    } finally {
      setUploading(false);
    }
  }

  async function saveCategory(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      if (!cName.trim()) throw new Error('اكتب اسم القسم.');
      const payload = {
        name: cName.trim(),
        icon: cIcon.trim() || null,
        sort: Number(cSort) || 0,
        image_url: cImage.trim() || null,
      };
      if (editCat) {
        const { error } = await sb().from('categories').update(payload).eq('id', editCat.id);
        if (error) throw error;
      } else {
        const { error } = await sb()
          .from('categories')
          .insert({ ...payload, is_active: true });
        if (error) throw error;
      }
    });
    if (ok) {
      setCatModalOpen(false);
      setToast(editCat ? 'تم تعديل القسم ✓' : 'تمت إضافة القسم ✓');
      await catsQ.reload();
    }
  }

  async function toggleCatActive(c: Category) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('categories')
        .update({ is_active: !c.is_active })
        .eq('id', c.id);
      if (error) throw error;
    });
    if (ok) {
      setToast(c.is_active ? 'تم إخفاء القسم' : 'تم تفعيل القسم ✓');
      await catsQ.reload();
    }
  }

  async function deleteCat(c: Category) {
    if (!window.confirm(`حذف قسم «${c.name}» نهائياً؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('categories').delete().eq('id', c.id);
      if (error) throw error;
    });
    if (ok) {
      setToast('تم حذف القسم');
      await catsQ.reload();
    }
  }

  // --- تفعيل أو فتح إدارة الخدمات المباشرة لقسم (للمدير العام فقط) ---
  async function openDirectManager(c: Category) {
    if (!superAdmin) return;
    act.setError(null);
    resetDirectItemForm();
    if (!c.direct_store_id) {
      let newStoreId: string | null = null;
      const ok = await act.run(async () => {
        const { data, error } = await sb().rpc('super_admin_toggle_direct_category', {
          p_category_id: c.id,
          p_enable: true,
        });
        if (error) throw error;
        newStoreId = String(data);
        await logAudit({
          actorName,
          action: 'enable_direct_category',
          entityType: 'categories',
          entityId: c.id,
          details: { name: c.name, direct_store_id: newStoreId },
        });
      });
      if (ok && newStoreId) {
        await catsQ.reload();
        setDirectCat({ ...c, direct_store_id: newStoreId });
        setToast(`تم تفعيل الطلب المباشر لقسم «${c.name}» ✅`);
      }
    } else {
      setDirectCat(c);
    }
  }

  async function disableDirectMode(c: Category) {
    if (!superAdmin) return;
    if (!window.confirm(`إيقاف المنتجات/الخدمات المباشرة في قسم «${c.name}»؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('super_admin_toggle_direct_category', {
        p_category_id: c.id,
        p_enable: false,
      });
      if (error) throw error;
    });
    if (ok) {
      setDirectCat(null);
      setToast('تم إيقاف الوضع المباشر للقسم');
      await catsQ.reload();
    }
  }

  function resetDirectItemForm() {
    setEditDirectItem(null);
    setItemName('');
    setItemPrice('');
    setItemDesc('');
    setItemImg('');
    setItemOptions([]);
    setShowExtraFields(false);
  }

  function startEditDirectItem(p: Product) {
    setEditDirectItem(p);
    setItemName(p.name);
    setItemPrice(p.price > 0 ? String(p.price) : '');
    setItemDesc(p.description ?? '');
    setItemImg(p.image_url ?? '');
    const opts = parseProductOptions(p.options);
    setItemOptions(opts);
    setShowExtraFields(Boolean(p.description || p.image_url || opts.length > 0));
  }

  async function onPickDirectItemImg(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !directStoreId) return;
    setUploading(true);
    try {
      await act.run(async () => {
        const comp = await compressImage(f, 900, 0.78);
        const fn = `${directStoreId}-${Date.now()}.jpg`;
        const { error: upErr } = await sb()
          .storage.from('products')
          .upload(fn, comp, { contentType: 'image/jpeg', upsert: true });
        if (upErr) throw upErr;
        const { data } = sb().storage.from('products').getPublicUrl(fn);
        setItemImg(data.publicUrl);
      });
    } finally {
      setUploading(false);
    }
  }

  async function saveDirectItem(e: FormEvent) {
    e.preventDefault();
    if (!directStoreId) return;
    const ok = await act.run(async () => {
      if (!itemName.trim()) throw new Error('اكتب اسم الخدمة أو المنتج.');
      const parsedPrice = itemPrice.trim() ? Number(itemPrice) : 0;
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        throw new Error('السعر غير صحيح.');
      }
      const payload = {
        name: itemName.trim(),
        price: parsedPrice,
        description: itemDesc.trim() || null,
        image_url: itemImg.trim() || null,
        options: itemOptions,
      };
      if (editDirectItem) {
        const { error } = await sb()
          .from('products')
          .update(payload)
          .eq('id', editDirectItem.id);
        if (error) throw error;
      } else {
        const { error } = await sb()
          .from('products')
          .insert({ ...payload, store_id: directStoreId, is_available: true });
        if (error) throw error;
      }
    });
    if (ok) {
      resetDirectItemForm();
      setToast(editDirectItem ? 'تم تعديل الخدمة ✓' : 'تمت إضافة الخدمة للقسم ✅');
      await directItemsQ.reload();
    }
  }

  async function toggleDirectItemAvail(p: Product) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('products')
        .update({ is_available: !p.is_available })
        .eq('id', p.id);
      if (error) throw error;
    });
    if (ok) await directItemsQ.reload();
  }

  async function deleteDirectItem(p: Product) {
    if (!window.confirm(`حذف «${p.name}»؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('products').delete().eq('id', p.id);
      if (error) throw error;
    });
    if (ok) {
      if (editDirectItem?.id === p.id) resetDirectItemForm();
      setToast('تم الحذف');
      await directItemsQ.reload();
    }
  }

  async function addDirectManager(e: FormEvent) {
    e.preventDefault();
    if (!directStoreId) return;
    const ok = await act.run(async () => {
      const p = normalizePhone(mgrPhone);
      if (!p) throw new Error('أدخل رقم هاتف صحيحاً.');
      const { error } = await sb().rpc('admin_set_store_staff', {
        p_store: directStoreId,
        p_phone: p,
        p_add: true,
      });
      if (error) throw error;
    });
    if (ok) {
      setMgrPhone('');
      setToast('تمت إضافة مسؤول القسم بالرقم ✅');
      await directStaffQ.reload();
    }
  }

  async function removeDirectManager(m: StaffRow) {
    if (!directStoreId) return;
    if (!window.confirm(`إزالة «${m.full_name || m.phone}» من إدارة هذا القسم؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_remove_store_staff_by_id', {
        p_store: directStoreId,
        p_user: m.user_id,
      });
      if (error) throw error;
    });
    if (ok) {
      setToast('تمت الإزالة');
      await directStaffQ.reload();
    }
  }

  // ===== شاشة إدارة الخدمات المباشرة ومسؤولي القسم (للمدير العام) =====
  if (directCat && directStoreId) {
    return (
      <div className="page">
        <div className="store-detail-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="sq-icon-btn"
              onClick={() => setDirectCat(null)}
              aria-label="رجوع للأقسام"
            >
              →
            </button>
            <div>
              <h3 className="section-top-bar__title" style={{ margin: 0 }}>
                {directCat.icon || '⚡'} خدمات «{directCat.name}» المباشرة
              </h3>
              <small className="auth-muted">
                تظهر للزبون مباشرة داخل هذا القسم ويقدر يطلبها فوراً
              </small>
            </div>
          </div>
        </div>

        {/* إضافة خدمة/منتج سريع بأقل حقول بدون إجبار على تفاصيل كاملة */}
        <form className="admin-list-card auth-form" onSubmit={(e) => void saveDirectItem(e)}>
          <div className="store-card__head">
            <strong style={{ color: 'var(--primary)', fontSize: 15.5 }}>
              {editDirectItem ? `✏️ تعديل: ${editDirectItem.name}` : '➕ إضافة خدمة أو منتج سريع'}
            </strong>
            {editDirectItem && (
              <button type="button" className="pill-btn btn-sm" onClick={resetDirectItemForm}>
                إلغاء التعديل
              </button>
            )}
          </div>

          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="الاسم (مثال: تعبئة كرت كهرباء / رصيد سيرياتيل / MTN)"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            required
          />

          <input
            className="auth-input auth-ltr"
            style={{ background: '#f5f5dc' }}
            type="number"
            min="0"
            placeholder={`السعر بـ ${cur} (اختياري — اتركه فارغاً ليكون «حسب الطلب»)`}
            value={itemPrice}
            onChange={(e) => setItemPrice(e.target.value)}
          />

          <button
            type="button"
            className="pill-btn btn-sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => setShowExtraFields((v) => !v)}
          >
            {showExtraFields ? '▲ إخفاء التفاصيل الاختيارية' : '▼ إضافة وصف أو صورة أو خيارات (اختياري)'}
          </button>

          {showExtraFields && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <textarea
                className="auth-input"
                style={{ background: '#f5f5dc' }}
                rows={2}
                placeholder="وصف مختصر (اختياري)"
                value={itemDesc}
                onChange={(e) => setItemDesc(e.target.value)}
              />
              <div>
                <input
                  className="auth-input"
                  style={{ background: '#f5f5dc' }}
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  onChange={(e) => void onPickDirectItemImg(e)}
                />
                {itemImg && (
                  <div className="row" style={{ marginTop: 6 }}>
                    <img
                      src={itemImg}
                      alt=""
                      style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 10 }}
                    />
                    <button
                      type="button"
                      className="danger-outline-btn btn-sm"
                      onClick={() => setItemImg('')}
                    >
                      إزالة الصورة
                    </button>
                  </div>
                )}
              </div>
              <ProductOptionsEditor groups={itemOptions} cur={cur} isFashion={isFashionCategory(directCat.name)} onChange={setItemOptions} />
            </div>
          )}

          <ErrorBox message={act.error} />

          <button
            type="submit"
            className="sky-pill-btn"
            style={{ width: '100%', padding: '11px 16px' }}
            disabled={act.busy || uploading}
          >
            {uploading ? 'جارٍ رفع الصورة…' : act.busy ? 'جارٍ الحفظ…' : editDirectItem ? 'حفظ التعديل' : '+ إضافة للقسم'}
          </button>
        </form>

        {/* قائمة العناصر المضافة في القسم */}
        <div className="sec-title">
          <span>العناصر في هذا القسم ({(directItemsQ.data ?? []).length})</span>
        </div>

        {directItemsQ.loading && <Loading />}
        {(directItemsQ.data ?? []).length === 0 && !directItemsQ.loading ? (
          <div className="empty-box" style={{ textAlign: 'center' }}>
            لم تضف خدمات أو منتجات في هذا القسم بعد.
          </div>
        ) : (
          (directItemsQ.data ?? []).map((p) => (
            <div key={p.id} className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="store-card__head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  {p.image_url ? (
                    <img
                      src={p.image_url}
                      alt={p.name}
                      style={{ width: 46, height: 46, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                    />
                  ) : (
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: 10,
                        background: '#f5f5dc',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 22,
                        flexShrink: 0,
                      }}
                    >
                      {directCat.icon || '⚡'}
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ color: 'var(--primary)', display: 'block' }}>{p.name}</strong>
                    <span className="auth-muted" style={{ fontSize: 13 }}>
                      {p.price > 0 ? money(p.price, cur) : 'حسب الطلب'}
                      {!p.is_available ? ' · مخفي' : ''}
                    </span>
                  </div>
                </div>
                <span className={p.is_available ? 'badge badge--delivered' : 'badge'}>
                  {p.is_available ? 'متاح' : 'مخفي'}
                </span>
              </div>
              <div className="row">
                <button type="button" className="pill-btn btn-sm" onClick={() => startEditDirectItem(p)}>
                  ✏️ تعديل
                </button>
                <button
                  type="button"
                  className="pill-btn btn-sm"
                  disabled={act.busy}
                  onClick={() => void toggleDirectItemAvail(p)}
                >
                  {p.is_available ? 'إخفاء' : 'إظهار'}
                </button>
                <button
                  type="button"
                  className="danger-outline-btn btn-sm"
                  style={{ marginInlineStart: 'auto' }}
                  disabled={act.busy}
                  onClick={() => void deleteDirectItem(p)}
                >
                  🗑️ حذف
                </button>
              </div>
            </div>
          ))
        )}

        {/* تعيين مسؤول على هذا القسم برقم الهاتف فقط (اختياري) */}
        <section className="staff-dashed-box">
          <strong style={{ display: 'block', fontSize: 15.5, color: 'var(--primary)', marginBottom: 8 }}>
            👤 مدير / مسؤول القسم (اختياري)
          </strong>
          {(directStaffQ.data ?? []).length === 0 ? (
            <p className="auth-muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
              لا يوجد مسؤول معيّن على هذا القسم (يديره المدير العام حالياً).
            </p>
          ) : (
            (directStaffQ.data ?? []).map((m) => (
              <div key={m.user_id} className="staff-row">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <strong style={{ color: 'var(--primary)' }}>{m.full_name || 'مسؤول قسم'}</strong>
                  <span className="auth-muted auth-ltr" style={{ fontSize: 13 }}>{m.phone}</span>
                </div>
                <button
                  type="button"
                  className="danger-outline-btn btn-sm"
                  disabled={act.busy}
                  onClick={() => void removeDirectManager(m)}
                >
                  إزالة
                </button>
              </div>
            ))
          )}

          <form className="auth-form" style={{ marginTop: 10 }} onSubmit={(e) => void addDirectManager(e)}>
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="tel"
              inputMode="numeric"
              placeholder="رقم هاتف المسؤول (09xxxxxxxx)"
              value={mgrPhone}
              onChange={(e) => setMgrPhone(e.target.value)}
            />
            <button
              type="submit"
              className="sky-pill-btn"
              style={{ width: '100%', padding: '10px 14px' }}
              disabled={act.busy || !mgrPhone.trim()}
            >
              + تعيين مسؤول للقسم بالرقم
            </button>
          </form>
          <p className="auth-muted" style={{ margin: '8px 0 0', fontSize: 12 }}>
            بمجرد إضافته بالرقم، يظهر له القسم تلقائياً في لوحة «مدير المتجر» ليتابع طلباته ويضيف أو يعدّل خدماته بسهولة.
          </p>
        </section>

        <button
          type="button"
          className="danger-outline-btn"
          style={{ width: '100%', padding: '11px 14px' }}
          disabled={act.busy}
          onClick={() => void disableDirectMode(directCat)}
        >
          إيقاف الوضع المباشر لهذا القسم
        </button>

        {toast && <div className="mare-toast" role="status">{toast}</div>}
      </div>
    );
  }

  // ===== الشاشة الرئيسية لأقسام التطبيق =====
  return (
    <div className="page">
      <div className="store-card__head">
        <strong style={{ color: 'var(--primary)', fontSize: 16 }}>
          الأقسام ({(catsQ.data ?? []).length})
        </strong>
        <button type="button" className="sky-pill-btn btn-sm" onClick={openNewCat}>
          + قسم جديد
        </button>
      </div>

      {catsQ.loading && <Loading />}
      <ErrorBox message={catsQ.error ?? act.error} />

      {(catsQ.data ?? []).map((c) => (
        <div key={c.id} className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="store-card__head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              {c.image_url ? (
                <img
                  src={c.image_url}
                  alt={c.name}
                  style={{ width: 52, height: 52, borderRadius: 14, objectFit: 'cover', flexShrink: 0 }}
                />
              ) : (
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 14,
                    background: '#eaf3ff',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 26,
                    flexShrink: 0,
                  }}
                >
                  {c.icon || categoryIcon(c.name)}
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <strong style={{ color: 'var(--primary)', fontSize: 15.5, display: 'block' }}>
                  {c.name}
                </strong>
                <div className="auth-muted" style={{ fontSize: 12.5 }}>
                  الترتيب: {c.sort}
                  {c.direct_store_id ? ' · ⚡ خدمات مباشرة مفعّلة' : ''}
                </div>
              </div>
            </div>
            <span className={c.is_active ? 'badge badge--delivered' : 'badge'}>
              {c.is_active ? 'ظاهر' : 'مخفي'}
            </span>
          </div>

          <div className="row" style={{ flexWrap: 'wrap' }}>
            {superAdmin && (
              <button
                type="button"
                className={c.direct_store_id ? 'sky-pill-btn btn-sm' : 'pill-btn btn-sm'}
                disabled={act.busy}
                onClick={() => void openDirectManager(c)}
              >
                {c.direct_store_id ? '⚡ إدارة خدمات القسم' : '⚡ تفعيل خدمات مباشرة'}
              </button>
            )}
            <button type="button" className="pill-btn btn-sm" onClick={() => openEditCat(c)}>
              ✏️ تعديل
            </button>
            <button
              type="button"
              className="pill-btn btn-sm"
              disabled={act.busy}
              onClick={() => void toggleCatActive(c)}
            >
              {c.is_active ? 'إخفاء' : 'إظهار'}
            </button>
            <button
              type="button"
              className="danger-outline-btn btn-sm"
              style={{ marginInlineStart: 'auto' }}
              disabled={act.busy}
              onClick={() => void deleteCat(c)}
            >
              🗑️ حذف
            </button>
          </div>
        </div>
      ))}

      {catModalOpen && (
        <div className="sheet-backdrop" onClick={() => setCatModalOpen(false)}>
          <form
            className="sheet-panel sheet-panel--sand auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void saveCategory(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>
              {editCat ? `تعديل قسم: ${editCat.name}` : 'إضافة قسم جديد'}
            </h3>

            <input
              className="auth-input"
              style={{ background: '#ffffff' }}
              placeholder="اسم القسم (مثال: خدمات / مطاعم / صيدليات)"
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              required
            />

            <div>
              <span style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6 }}>
                أيقونة القسم
              </span>
              <div className="opt-choices-wrap" style={{ marginBottom: 8 }}>
                {PRESET_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    className={cIcon === em ? 'opt-chip opt-chip--active' : 'opt-chip'}
                    style={{ padding: '5px 10px', fontSize: 17 }}
                    onClick={() => setCIcon(em)}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <input
                className="auth-input"
                style={{ background: '#ffffff' }}
                placeholder="أو اكتب إيموجي مخصص"
                value={cIcon}
                onChange={(e) => setCIcon(e.target.value)}
              />
            </div>

            <label className="auth-label" style={{ margin: 0 }}>
              صورة القسم (اختياري)
              <input
                className="auth-input"
                style={{ background: '#ffffff' }}
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={(e) => void onPickCatImg(e)}
              />
            </label>

            {cImage && (
              <div className="row">
                <img
                  src={cImage}
                  alt=""
                  style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 12 }}
                />
                <button
                  type="button"
                  className="danger-outline-btn btn-sm"
                  onClick={() => setCImage('')}
                >
                  إزالة الصورة
                </button>
              </div>
            )}

            <label className="auth-label" style={{ margin: 0 }}>
              الترتيب (الأصغر يظهر أولاً)
              <input
                className="auth-input auth-ltr"
                style={{ background: '#ffffff' }}
                type="number"
                value={cSort}
                onChange={(e) => setCSort(e.target.value)}
              />
            </label>

            <ErrorBox message={act.error} />

            <div className="row">
              <button
                type="submit"
                className="sky-pill-btn"
                style={{ flex: 1, padding: '11px 14px' }}
                disabled={act.busy || uploading}
              >
                {uploading ? 'جارٍ الرفع…' : act.busy ? 'جارٍ الحفظ…' : 'حفظ'}
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => setCatModalOpen(false)}
              >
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
