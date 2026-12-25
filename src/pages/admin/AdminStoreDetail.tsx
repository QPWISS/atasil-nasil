import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { getSavedScroll, restoreScrollY, scrollToTopInstant } from '@/lib/scrollMemory';
import { sb, rows, one } from '@/lib/api';
import { compressImage } from '@/lib/imageCompress';
import { normalizePhone } from '@/lib/phone';
import { normalizeArabic } from '@/lib/text';
import { useAction, useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import type { Category, Product, ProductOptionGroup, Store } from '@/lib/types';
import { parseProductOptions } from '@/lib/cartOptions';
import { isFashionCategory, productIconForCategory } from '@/lib/categoryMeta';
import { ErrorBox, Loading } from '@/components/common';
import { StoreShamCash } from '@/pages/store/StoreShamCash';
import { ProductOptionsEditor } from '@/components/ProductOptionsEditor';

type StoreTab = 'products' | 'sections' | 'offers' | 'shamcash' | 'hours' | 'info';

interface StaffRow {
  user_id: string;
  full_name: string;
  phone: string;
}

export function AdminStoreDetail({
  storeId,
  cur,
  onBack,
  onDeleted,
}: {
  storeId: string;
  cur: string;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const [tab, setTab] = useState<StoreTab>('products');
  const parentScrollRef = useRef<number>(getSavedScroll('/admin?tab=stores'));

  useEffect(() => {
    const saved = parentScrollRef.current;
    scrollToTopInstant();
    return () => {
      restoreScrollY(saved);
    };
  }, []);
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');

  // Product edit/create modal (IMG_1058)
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editProd, setEditProd] = useState<Product | null>(null);
  const [pName, setPName] = useState('');
  const [pBasePrice, setPBasePrice] = useState('');
  const [pDiscount, setPDiscount] = useState('');
  const [pSection, setPSection] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pAvail, setPAvail] = useState(true);
  const [pImgUrl, setPImgUrl] = useState<string | null>(null);
  const [pFile, setPFile] = useState<File | null>(null);
  const [pPreview, setPPreview] = useState('');
  const [pOptions, setPOptions] = useState<ProductOptionGroup[]>([]);

  // Paste price list modal (IMG_1057)
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteSection, setPasteSection] = useState('');
  const [pasteResult, setPasteResult] = useState('');

  // Bulk % prices modal
  const [pctOpen, setPctOpen] = useState(false);
  const [pctValue, setPctValue] = useState('10');
  const [pctSection, setPctSection] = useState('ALL');

  // Store sections tab
  const [newSecName, setNewSecName] = useState('');

  // Quick offer form
  const [offerProdId, setOfferProdId] = useState('');
  const [offerPct, setOfferPct] = useState('10');

  // Hours & Image tab
  const [offerTextInput, setOfferTextInput] = useState('');
  const [offerSavedMsg, setOfferSavedMsg] = useState('');
  const [hoursInput, setHoursInput] = useState('');
  const [autoSched, setAutoSched] = useState(false);
  const [openTimeIn, setOpenTimeIn] = useState('09:00');
  const [closeTimeIn, setCloseTimeIn] = useState('23:00');
  const [descInput, setDescInput] = useState('');
  const [hoursInit, setHoursInit] = useState(false);

  // Info & Staff tab (IMG_1050)
  const [editingInfo, setEditingInfo] = useState(false);
  const [infoName, setInfoName] = useState('');
  const [infoPhone, setInfoPhone] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const act = useAction();

  const storeQ = useLoad(
    async () => one<Store>(await sb().from('stores').select('*').eq('id', storeId).maybeSingle()),
    [storeId],
  );
  const catsQ = useLoad(
    async () => rows<Category>(await sb().from('categories').select('*').order('sort').order('name')),
    [],
  );
  const prodsQ = useLoad(
    async () =>
      rows<Product>(
        await sb()
          .from('products')
          .select('*')
          .eq('store_id', storeId)
          .order('sort')
          .order('name'),
      ),
    [storeId],
  );
  const staffQ = useLoad<StaffRow[]>(async () => {
    const { data, error } = await sb().rpc('admin_get_store_staff', { p_store: storeId });
    if (error) return [];
    return (data ?? []) as StaffRow[];
  }, [storeId]);

  const s = storeQ.data;

  if (s && !hoursInit) {
    setOfferTextInput(s.offer_text ?? '');
    setHoursInput(s.working_hours ?? '');
    setAutoSched(Boolean(s.auto_schedule_enabled));
    setOpenTimeIn(s.open_time || '09:00');
    setCloseTimeIn(s.close_time || '23:00');
    setDescInput(s.description ?? '');
    setInfoName(s.name);
    setInfoPhone(s.phone ?? '');
    setHoursInit(true);
  }

  if (storeQ.loading) return <Loading />;
  if (!s) return <ErrorBox message={storeQ.error ?? 'المتجر غير موجود.'} />;

  const products = prodsQ.data ?? [];
  const sections: string[] = Array.isArray(s.menu_sections) ? s.menu_sections : [];
  const allSectionNames = Array.from(
    new Set([
      ...sections,
      ...products.map((p) => (p.section_name ?? '').trim()).filter(Boolean),
    ]),
  );

  const visibleProducts = products.filter((p) => {
    if (sectionFilter === 'ALL') return true;
    if (sectionFilter === 'NONE') return !p.section_name;
    return (p.section_name ?? '') === sectionFilter;
  });

  const discountedProducts = products.filter((p) => Number(p.discount_percent ?? 0) > 0);

  async function toggleOpen() {
    const ok = await act.run(async () => {
      const { error } = await sb().from('stores').update({ is_open: !s!.is_open }).eq('id', s!.id);
      if (error) throw error;
    });
    if (ok) await storeQ.reload();
  }

  // --- Product Modal Helpers ---
  function openNewProduct() {
    if (pPreview) URL.revokeObjectURL(pPreview);
    setEditProd(null);
    setPName('');
    setPBasePrice('');
    setPDiscount('');
    setPSection(sectionFilter !== 'ALL' && sectionFilter !== 'NONE' ? sectionFilter : '');
    setPDesc('');
    setPAvail(true);
    setPImgUrl(null);
    setPFile(null);
    setPPreview('');
    setPOptions([]);
    setProdModalOpen(true);
  }

  function openEditProduct(p: Product) {
    if (pPreview) URL.revokeObjectURL(pPreview);
    setEditProd(p);
    setPName(p.name);
    const base =
      Number(p.discount_percent ?? 0) > 0 && p.original_price
        ? p.original_price
        : p.price;
    setPBasePrice(String(base));
    setPDiscount(Number(p.discount_percent ?? 0) > 0 ? String(p.discount_percent) : '');
    setPSection(p.section_name ?? '');
    setPDesc(p.description ?? '');
    setPAvail(p.is_available);
    setPImgUrl(p.image_url ?? null);
    setPFile(null);
    setPPreview('');
    setPOptions(parseProductOptions(p.options));
    setProdModalOpen(true);
  }

  function closeProdModal() {
    setProdModalOpen(false);
    setEditProd(null);
    if (pPreview) URL.revokeObjectURL(pPreview);
    setPFile(null);
    setPPreview('');
  }

  function onPickProdFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (pPreview) URL.revokeObjectURL(pPreview);
    setPFile(f);
    setPPreview(f ? URL.createObjectURL(f) : '');
  }

  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const cleanName = pName.trim();
      const basePrice = Number(pBasePrice);
      const disc = pDiscount.trim() ? Number(pDiscount) : 0;
      if (!cleanName) throw new Error('اكتب اسم المنتج.');
      if (!Number.isFinite(basePrice) || basePrice < 0) throw new Error('السعر غير صحيح.');
      if (!Number.isFinite(disc) || disc < 0 || disc > 95) {
        throw new Error('نسبة الخصم لازم تكون بين 0 و 95%.');
      }

      const finalPrice =
        disc > 0 ? Math.max(0, Math.round(basePrice * (1 - disc / 100) * 100) / 100) : basePrice;

      let finalImg = pImgUrl;
      if (pFile) {
        const compressed = await compressImage(pFile, 1024, 0.78);
        const fileName = `${storeId}-${Date.now()}.jpg`;
        const { error: upErr } = await sb().storage.from('products').upload(fileName, compressed);
        if (upErr) throw upErr;
        const { data } = sb().storage.from('products').getPublicUrl(fileName);
        finalImg = data.publicUrl;
      }

      const payload = {
        name: cleanName,
        price: finalPrice,
        original_price: disc > 0 ? basePrice : null,
        discount_percent: disc,
        section_name: pSection.trim() || null,
        description: pDesc.trim() || null,
        is_available: pAvail,
        image_url: finalImg,
        options: pOptions,
      };

      if (editProd) {
        const { error } = await sb().from('products').update(payload).eq('id', editProd.id);
        if (error) throw error;
      } else {
        const { error } = await sb()
          .from('products')
          .insert({ store_id: storeId, ...payload });
        if (error) throw error;
      }
    });
    if (ok) {
      closeProdModal();
      await prodsQ.reload();
    }
  }

  async function deleteProduct() {
    if (!editProd) return;
    if (!window.confirm(`حذف المنتج «${editProd.name}» نهائياً؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('products').delete().eq('id', editProd.id);
      if (error) throw error;
    });
    if (ok) {
      closeProdModal();
      await prodsQ.reload();
    }
  }

  // --- Paste Price List (IMG_1057) ---
  async function runPasteList(e: FormEvent) {
    e.preventDefault();
    setPasteResult('');
    const ok = await act.run(async () => {
      const lines = pasteText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) throw new Error('الصق سطراً واحداً على الأقل.');

      const existingByName = new Map(products.map((p) => [normalizeArabic(p.name), p]));
      const toInsert: Array<Record<string, unknown>> = [];
      let updated = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const sepMatch = line.match(/^(.*?)\s*[-–|:]\s*([0-9]+(?:[.,][0-9]+)?)\s*$/);
        if (!sepMatch) {
          throw new Error(`خطأ بالسطر ${i + 1}: اكتب الصيغة (الاسم - السعر) مثل: شاورما دجاج - 150`);
        }
        const itemName = (sepMatch[1] ?? '').trim();
        const itemPrice = Number((sepMatch[2] ?? '').replace(',', '.'));
        if (!itemName || !Number.isFinite(itemPrice) || itemPrice < 0) {
          throw new Error(`خطأ بالسطر ${i + 1}: تأكد من الاسم والسعر.`);
        }

        const existing = existingByName.get(normalizeArabic(itemName));
        if (existing) {
          const { error } = await sb()
            .from('products')
            .update({
              price: itemPrice,
              original_price: null,
              discount_percent: 0,
              ...(pasteSection ? { section_name: pasteSection } : {}),
            })
            .eq('id', existing.id);
          if (error) throw error;
          updated++;
        } else {
          toInsert.push({
            store_id: storeId,
            name: itemName,
            price: itemPrice,
            section_name: pasteSection || null,
            is_available: true,
          });
        }
      }

      if (toInsert.length > 0) {
        const { error } = await sb().from('products').insert(toInsert);
        if (error) throw error;
      }

      setPasteResult(`تم تحديث ${updated} منتج وإضافة ${toInsert.length} منتج جديد ✓`);
      setPasteText('');
    });
    if (ok) {
      await prodsQ.reload();
      setPasteOpen(false);
    }
  }

  // --- Bulk % Prices Adjust ---
  async function runBulkPercent(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const pct = Number(pctValue);
      if (!Number.isFinite(pct) || pct === 0 || pct <= -95 || pct > 500) {
        throw new Error('أدخل نسبة صحيحة (مثال: 10 للزيادة أو -10 للتخفيض).');
      }
      const targets = products.filter(
        (p) => pctSection === 'ALL' || (p.section_name ?? '') === pctSection,
      );
      if (targets.length === 0) throw new Error('لا توجد منتجات لتعديل أسعارها.');
      const factor = 1 + pct / 100;

      for (const p of targets) {
        const nextPrice = Math.max(0, Math.round(p.price * factor * 100) / 100);
        const nextOrig = p.original_price
          ? Math.max(0, Math.round(p.original_price * factor * 100) / 100)
          : null;
        const { error } = await sb()
          .from('products')
          .update({ price: nextPrice, original_price: nextOrig })
          .eq('id', p.id);
        if (error) throw error;
      }
    });
    if (ok) {
      setPctOpen(false);
      await prodsQ.reload();
    }
  }

  // --- Internal Store Sections ---
  async function addSection(e: FormEvent) {
    e.preventDefault();
    const clean = newSecName.trim();
    if (!clean) return;
    const ok = await act.run(async () => {
      if (sections.includes(clean)) throw new Error('هذا القسم موجود مسبقاً.');
      const next = [...sections, clean];
      const { error } = await sb().from('stores').update({ menu_sections: next }).eq('id', s!.id);
      if (error) throw error;
      setNewSecName('');
    });
    if (ok) await storeQ.reload();
  }

  async function removeSection(secName: string) {
    if (!window.confirm(`حذف القسم الداخلي «${secName}»؟ (المنتجات تبقى موجودة)`)) return;
    const ok = await act.run(async () => {
      const next = sections.filter((x) => x !== secName);
      const { error } = await sb().from('stores').update({ menu_sections: next }).eq('id', s!.id);
      if (error) throw error;
      await sb()
        .from('products')
        .update({ section_name: null })
        .eq('store_id', storeId)
        .eq('section_name', secName);
    });
    if (ok) {
      await storeQ.reload();
      await prodsQ.reload();
    }
  }

  // --- Offers Quick Apply / Remove ---
  async function applyOffer(e: FormEvent) {
    e.preventDefault();
    const prod = products.find((p) => p.id === offerProdId);
    const pct = Number(offerPct);
    const ok = await act.run(async () => {
      if (!prod) throw new Error('اختر منتجاً أولاً.');
      if (!Number.isFinite(pct) || pct <= 0 || pct > 95) {
        throw new Error('نسبة الخصم لازم تكون بين 1 و 95%.');
      }
      const base = prod.original_price ?? prod.price;
      const discounted = Math.max(0, Math.round(base * (1 - pct / 100) * 100) / 100);
      const { error } = await sb()
        .from('products')
        .update({ original_price: base, discount_percent: pct, price: discounted })
        .eq('id', prod.id);
      if (error) throw error;
    });
    if (ok) await prodsQ.reload();
  }

  async function removeOffer(prod: Product) {
    const ok = await act.run(async () => {
      const restored = prod.original_price ?? prod.price;
      const { error } = await sb()
        .from('products')
        .update({ price: restored, original_price: null, discount_percent: 0 })
        .eq('id', prod.id);
      if (error) throw error;
    });
    if (ok) await prodsQ.reload();
  }

  // --- Store Hours & Logo Image ---
  async function onPickStoreLogo(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const ok = await act.run(async () => {
      const compressed = await compressImage(f, 720, 0.82);
      const fileName = `store-${storeId}-${Date.now()}.jpg`;
      const { error: upErr } = await sb()
        .storage.from('stores')
        .upload(fileName, compressed, { contentType: 'image/jpeg', upsert: true });
      if (upErr) throw upErr;
      const { data } = sb().storage.from('stores').getPublicUrl(fileName);
      const { error } = await sb()
        .from('stores')
        .update({ image_url: data.publicUrl })
        .eq('id', storeId);
      if (error) throw error;
    });
    if (ok) await storeQ.reload();
  }

  async function saveOfferBanner(e: FormEvent) {
    e.preventDefault();
    setOfferSavedMsg('');
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('stores')
        .update({ offer_text: offerTextInput.trim() || null })
        .eq('id', storeId);
      if (error) throw error;
      setOfferSavedMsg('تم حفظ رسالة عرض المتجر ✓');
    });
    if (ok) await storeQ.reload();
  }

  async function saveHoursTab(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('stores')
        .update({
          working_hours: hoursInput.trim() || null,
          description: descInput.trim() || null,
          auto_schedule_enabled: autoSched,
          open_time: autoSched ? openTimeIn : null,
          close_time: autoSched ? closeTimeIn : null,
        })
        .eq('id', storeId);
      if (error) throw error;
    });
    if (ok) await storeQ.reload();
  }

  // --- Info & Staff (IMG_1050) ---
  async function saveNamePhone(e: FormEvent) {
    e.preventDefault();
    setInfoMsg('');
    const ok = await act.run(async () => {
      if (!infoName.trim()) throw new Error('اكتب اسم المتجر.');
      const { error } = await sb()
        .from('stores')
        .update({ name: infoName.trim(), phone: infoPhone.trim() || null })
        .eq('id', storeId);
      if (error) throw error;
      setEditingInfo(false);
      setInfoMsg('تم تحديث الاسم والرقم ✓');
    });
    if (ok) await storeQ.reload();
  }

  async function changeCategory(catId: string) {
    setInfoMsg('');
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('stores')
        .update({ category_id: catId || null })
        .eq('id', storeId);
      if (error) throw error;
      setInfoMsg('تم تحديث القسم ✓');
    });
    if (ok) await storeQ.reload();
  }

  async function addStaffMember(e: FormEvent) {
    e.preventDefault();
    setInfoMsg('');
    const ok = await act.run(async () => {
      const p = normalizePhone(staffPhone);
      if (!p) throw new Error('اكتب رقم واتساب صحيح لمسؤول المتجر.');
      const { error } = await sb().rpc('admin_set_store_staff', {
        p_store: storeId,
        p_phone: p,
        p_add: true,
      });
      if (error) throw error;
      setStaffPhone('');
      setInfoMsg('تمت إضافة مسؤول المتجر ✓');
    });
    if (ok) await staffQ.reload();
  }

  async function removeStaffMember(member: StaffRow) {
    if (!window.confirm(`إزالة «${member.full_name || member.phone}» من إدارة المتجر؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('admin_remove_store_staff_by_id', {
        p_store: storeId,
        p_user: member.user_id,
      });
      if (error) throw error;
    });
    if (ok) await staffQ.reload();
  }

  async function deleteStore() {
    if (!window.confirm(`هل أنت متأكد من حذف «${s!.name}» نهائياً؟`)) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('stores').delete().eq('id', storeId);
      if (error) throw error;
    });
    if (ok) onDeleted();
  }

  const shownProdImg = pPreview || pImgUrl;

  return (
    <div className="page">
      {/* شريط رأس المتجر */}
      <div className="store-detail-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" className="sq-icon-btn" onClick={onBack} aria-label="رجوع">
            →
          </button>
          <h2 className="section-top-bar__title">{s.name}</h2>
        </div>
        <button
          type="button"
          className={s.is_open ? 'sky-pill-btn' : 'pill-btn'}
          disabled={act.busy}
          onClick={() => void toggleOpen()}
        >
          {s.is_open ? '🟢 مفتوح' : '⚪ خارج الدوام'}
        </button>
      </div>

      {/* تبويبات المتجر الداخلية */}
      <div className="store-subtabs" role="tablist">
        {(
          [
            { id: 'products', label: '📋 المنتجات' },
            { id: 'sections', label: '📂 الأقسام' },
            { id: 'offers', label: '🏷️ العروض' },
            { id: 'shamcash', label: '📲 شام كاش' },
            { id: 'hours', label: '⚙️ الدوام والصورة' },
            { id: 'info', label: '👤 البيانات والمسؤولون' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? 'store-subtab store-subtab--active' : 'store-subtab'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <ErrorBox message={act.error} />

      {/* ===== تبويب 1: المنتجات ===== */}
      {tab === 'products' && (
        <>
          <div className="store-prod-actions">
            <button type="button" className="sky-pill-btn" onClick={openNewProduct}>
              + منتج جديد
            </button>
            <button
              type="button"
              className="pill-btn"
              onClick={() => {
                setPasteResult('');
                setPasteOpen(true);
              }}
            >
              📋 لصق قائمة
            </button>
            <button type="button" className="pill-btn" onClick={() => setPctOpen(true)}>
              % الأسعار
            </button>
          </div>

          {pasteResult && (
            <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>
              {pasteResult}
            </p>
          )}

          {/* تصفية حسب القسم الداخلي */}
          <div className="store-subtabs">
            <button
              type="button"
              className={sectionFilter === 'ALL' ? 'store-subtab store-subtab--active' : 'store-subtab'}
              onClick={() => setSectionFilter('ALL')}
            >
              الكل ({products.length})
            </button>
            {allSectionNames.map((sec) => (
              <button
                key={sec}
                type="button"
                className={sectionFilter === sec ? 'store-subtab store-subtab--active' : 'store-subtab'}
                onClick={() => setSectionFilter(sec)}
              >
                {sec}
              </button>
            ))}
          </div>

          {prodsQ.loading && <Loading />}
          {visibleProducts.map((p) => (
            <button
              key={p.id}
              type="button"
              className="admin-list-card"
              style={{ width: '100%', border: 0, textAlign: 'right', cursor: 'pointer', fontFamily: 'inherit' }}
              onClick={() => openEditProduct(p)}
            >
              <div className="store-card__head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {p.image_url ? (
                    <img
                      src={p.image_url}
                      alt={p.name}
                      style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 12 }}
                    />
                  ) : (
                    <div className="admin-store-row__icon">{productIconForCategory(s.category_id ? (catsQ.data ?? []).find((c) => c.id === s.category_id)?.name : null, s.category_id ? (catsQ.data ?? []).find((c) => c.id === s.category_id)?.icon : null)}</div>
                  )}
                  <div>
                    <strong style={{ fontSize: 15, color: 'var(--primary)' }}>{p.name}</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <strong style={{ color: 'var(--primary)', fontSize: 14 }}>
                        {money(p.price, cur)}
                      </strong>
                      {Number(p.discount_percent ?? 0) > 0 && p.original_price && (
                        <>
                          <span style={{ textDecoration: 'line-through', color: '#9ca3af', fontSize: 12 }}>
                            {money(p.original_price, cur)}
                          </span>
                          <span className="badge badge--cancelled">-{p.discount_percent}%</span>
                        </>
                      )}
                    </div>
                    {p.section_name && (
                      <small className="auth-muted">{p.section_name}</small>
                    )}
                  </div>
                </div>
                <span className={p.is_available ? 'badge badge--ready' : 'badge badge--cancelled'}>
                  {p.is_available ? 'متوفر' : 'مخفي'}
                </span>
              </div>
            </button>
          ))}
          {!prodsQ.loading && visibleProducts.length === 0 && (
            <div className="empty-box">لا توجد منتجات بعد. اضغط «+ منتج جديد» أو «📋 لصق قائمة».</div>
          )}
        </>
      )}

      {/* ===== تبويب 2: الأقسام الداخلية ===== */}
      {tab === 'sections' && (
        <>
          <form className="admin-list-card auth-form" onSubmit={(e) => void addSection(e)}>
            <strong style={{ color: 'var(--primary)' }}>أقسام قائمة المتجر الداخلية</strong>
            <div className="row">
              <input
                className="auth-input"
                style={{ flex: 1, background: '#f5f5dc' }}
                placeholder="مثال: المشاوي، الساندويش، المشروبات…"
                value={newSecName}
                onChange={(e) => setNewSecName(e.target.value)}
              />
              <button type="submit" className="sky-pill-btn" disabled={act.busy}>
                + إضافة
              </button>
            </div>
          </form>
          {sections.length === 0 ? (
            <div className="empty-box">لا توجد أقسام داخلية بعد.</div>
          ) : (
            sections.map((sec) => (
              <div key={sec} className="admin-list-card">
                <div className="store-card__head">
                  <strong>📂 {sec}</strong>
                  <button
                    type="button"
                    className="danger-outline-btn"
                    disabled={act.busy}
                    onClick={() => void removeSection(sec)}
                  >
                    حذف
                  </button>
                </div>
              </div>
            ))
          )}
        </>
      )}

      {/* ===== تبويب 3: العروض والخصومات ===== */}
      {tab === 'offers' && (
        <>
          <form className="admin-list-card auth-form" onSubmit={(e) => void saveOfferBanner(e)}>
            <strong style={{ color: 'var(--primary)' }}>🏷️ رسالة عرض خاص للمتجر</strong>
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="تظهر أعلى صفحة المتجر للزبائن (اتركها فارغة لإخفائها)"
              maxLength={240}
              value={offerTextInput}
              onChange={(e) => setOfferTextInput(e.target.value)}
            />
            {offerSavedMsg && (
              <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>
                {offerSavedMsg}
              </p>
            )}
            <button type="submit" className="sky-pill-btn" disabled={act.busy}>
              حفظ رسالة العرض
            </button>
          </form>

          <form className="admin-list-card auth-form" onSubmit={(e) => void applyOffer(e)}>
            <strong style={{ color: 'var(--primary)' }}>إضافة عرض خصم على منتج</strong>
            <select
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              value={offerProdId}
              onChange={(e) => setOfferProdId(e.target.value)}
            >
              <option value="">اختر منتجاً…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({money(p.price, cur)})
                </option>
              ))}
            </select>
            <div className="row">
              <input
                className="auth-input auth-ltr"
                style={{ flex: 1, background: '#f5f5dc' }}
                type="number"
                min="1"
                max="95"
                placeholder="نسبة الخصم %"
                value={offerPct}
                onChange={(e) => setOfferPct(e.target.value)}
              />
              <button type="submit" className="sky-pill-btn" disabled={act.busy || !offerProdId}>
                تطبيق الخصم
              </button>
            </div>
          </form>

          {discountedProducts.length === 0 ? (
            <div className="empty-box">لا توجد عروض خصم فعّالة حالياً في هذا المتجر.</div>
          ) : (
            discountedProducts.map((p) => (
              <div key={p.id} className="admin-list-card">
                <div className="store-card__head">
                  <div>
                    <strong>{p.name}</strong>
                    <div style={{ fontSize: 13, marginTop: 2 }}>
                      <strong>{money(p.price, cur)}</strong>{' '}
                      {p.original_price && (
                        <span style={{ textDecoration: 'line-through', color: '#9ca3af' }}>
                          {money(p.original_price, cur)}
                        </span>
                      )}{' '}
                      <span className="badge badge--cancelled">خصم {p.discount_percent}%</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="danger-outline-btn"
                    disabled={act.busy}
                    onClick={() => void removeOffer(p)}
                  >
                    إزالة العرض
                  </button>
                </div>
              </div>
            ))
          )}
        </>
      )}

      {/* ===== تبويب شام كاش المتجر ===== */}
      {tab === 'shamcash' && <StoreShamCash store={s} onSaved={storeQ.reload} />}

      {/* ===== تبويب 4: الدوام والصورة ===== */}
      {tab === 'hours' && (
        <form className="admin-list-card auth-form" onSubmit={(e) => void saveHoursTab(e)}>
          <strong style={{ color: 'var(--primary)' }}>صورة / شعار المتجر</strong>
          {s.image_url && (
            <img
              src={s.image_url}
              alt={s.name}
              style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 16 }}
            />
          )}
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            type="file"
            accept="image/*"
            onChange={(e) => void onPickStoreLogo(e)}
          />

          <div className="auth-muted" style={{ fontSize: 13, background: '#f5f5dc', padding: '8px 10px', borderRadius: 10 }}>
            🛵 أجرة التوصيل موحّدة لجميع المتاجر ويحددها المدير العام فقط من «المزيد ← الإعدادات العامة».
          </div>

          <label className="auth-label" style={{ margin: 0 }}>
            ساعات الدوام (اختياري)
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="مثال: يومياً 9 ص - 12 م"
              value={hoursInput}
              onChange={(e) => setHoursInput(e.target.value)}
            />
          </label>

          <div className="opt-editor-box">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: 'var(--primary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={autoSched}
                onChange={(e) => setAutoSched(e.target.checked)}
                style={{ width: 17, height: 17, margin: 0 }}
              />
              <span>🕒 فتح وإغلاق المتجر تلقائياً حسب التوقيت</span>
            </label>
            {autoSched && (
              <div className="row" style={{ marginTop: 8 }}>
                <label className="auth-label" style={{ flex: 1, margin: 0 }}>
                  وقت الفتح
                  <input
                    className="auth-input auth-ltr"
                    style={{ background: '#ffffff' }}
                    type="time"
                    value={openTimeIn}
                    onChange={(e) => setOpenTimeIn(e.target.value)}
                  />
                </label>
                <label className="auth-label" style={{ flex: 1, margin: 0 }}>
                  وقت الإغلاق
                  <input
                    className="auth-input auth-ltr"
                    style={{ background: '#ffffff' }}
                    type="time"
                    value={closeTimeIn}
                    onChange={(e) => setCloseTimeIn(e.target.value)}
                  />
                </label>
              </div>
            )}
          </div>

          <label className="auth-label" style={{ margin: 0 }}>
            وصف المتجر (اختياري)
            <textarea
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              rows={2}
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
            />
          </label>

          <div className="row">
            <button type="submit" className="sky-pill-btn" style={{ flex: 1 }} disabled={act.busy}>
              حفظ الإعدادات
            </button>
            <button
              type="button"
              className="pill-btn"
              disabled={act.busy}
              onClick={async () => {
                const ok = await act.run(async () => {
                  const { error } = await sb()
                    .from('stores')
                    .update({ is_active: !s.is_active })
                    .eq('id', storeId);
                  if (error) throw error;
                });
                if (ok) await storeQ.reload();
              }}
            >
              {s.is_active ? 'إيقاف مؤقت' : 'إعادة تفعيل'}
            </button>
          </div>
        </form>
      )}

      {/* ===== تبويب 5: البيانات والمسؤولون (IMG_1050) ===== */}
      {tab === 'info' && (
        <>
          <section className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!editingInfo ? (
              <>
                <div className="sum" style={{ paddingBottom: 8, borderBottom: '1px solid #eef1f5' }}>
                  <span className="auth-muted">الاسم</span>
                  <strong style={{ color: 'var(--primary)' }}>{s.name}</strong>
                </div>
                <div className="sum">
                  <span className="auth-muted">رقم واتساب المتجر</span>
                  <strong className="auth-ltr" style={{ color: 'var(--primary)' }}>
                    {s.phone || '—'}
                  </strong>
                </div>
                <button
                  type="button"
                  className="pill-btn"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setInfoName(s.name);
                    setInfoPhone(s.phone ?? '');
                    setEditingInfo(true);
                  }}
                >
                  ✏️ تعديل الاسم والرقم
                </button>
              </>
            ) : (
              <form className="auth-form" onSubmit={(e) => void saveNamePhone(e)}>
                <input
                  className="auth-input"
                  style={{ background: '#f5f5dc' }}
                  placeholder="اسم المتجر"
                  value={infoName}
                  onChange={(e) => setInfoName(e.target.value)}
                />
                <input
                  className="auth-input auth-ltr"
                  style={{ background: '#f5f5dc' }}
                  type="tel"
                  placeholder="رقم واتساب المتجر"
                  value={infoPhone}
                  onChange={(e) => setInfoPhone(e.target.value)}
                />
                <div className="row">
                  <button type="submit" className="sky-pill-btn" style={{ flex: 1 }} disabled={act.busy}>
                    حفظ
                  </button>
                  <button type="button" className="pill-btn" onClick={() => setEditingInfo(false)}>
                    إلغاء
                  </button>
                </div>
              </form>
            )}

            <label className="auth-label" style={{ margin: 0 }}>
              القسم
              <select
                className="auth-input"
                style={{ background: '#f5f5dc' }}
                value={s.category_id ?? ''}
                onChange={(e) => void changeCategory(e.target.value)}
              >
                <option value="">بدون قسم</option>
                {(catsQ.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon ? `${c.icon} ` : ''}{c.name}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {/* بطاقة مسؤولي المتجر بحدود متقطعة */}
          <section className="staff-dashed-box">
            <strong style={{ display: 'block', fontSize: 16, color: 'var(--primary)', marginBottom: 10 }}>
              👤 مسؤول المتجر
            </strong>

            {(staffQ.data ?? []).length === 0 ? (
              <p className="auth-muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
                لا يوجد مسؤولون مربوطون بهذا المتجر بعد.
              </p>
            ) : (
              (staffQ.data ?? []).map((m) => (
                <div key={m.user_id} className="staff-row">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <strong style={{ color: 'var(--primary)', fontSize: 15 }}>
                      {m.full_name || 'مسؤول متجر'}
                    </strong>
                    <span className="auth-muted auth-ltr" style={{ fontSize: 13 }}>
                      {m.phone}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="danger-outline-btn btn-sm"
                    disabled={act.busy}
                    onClick={() => void removeStaffMember(m)}
                  >
                    إزالة
                  </button>
                </div>
              ))
            )}

            <form className="auth-form" style={{ marginTop: 10 }} onSubmit={(e) => void addStaffMember(e)}>
              <input
                className="auth-input auth-ltr"
                style={{ background: '#f5f5dc' }}
                type="tel"
                inputMode="numeric"
                placeholder="رقم هاتف المسؤول (09xxxxxxxx)"
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
              />
              <button
                type="submit"
                className="sky-pill-btn"
                style={{ width: '100%', padding: '10px 14px' }}
                disabled={act.busy || !staffPhone.trim()}
              >
                + إضافة مسؤول المتجر بالرقم
              </button>
            </form>

            <p className="auth-muted" style={{ margin: '10px 0 0', fontSize: 12 }}>
              أدخل رقم الهاتف المسجّل في التطبيق فقط، وسيظهر اسم المسؤول المسجّل على حسابه مع رقمه تلقائياً.
            </p>
          </section>

          {infoMsg && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>{infoMsg}</p>}

          <button
            type="button"
            className="danger-outline-btn"
            style={{ width: '100%', padding: '12px 16px', fontSize: 15 }}
            disabled={act.busy}
            onClick={() => void deleteStore()}
          >
            🗑️ حذف المتجر
          </button>
        </>
      )}

      {/* ===== نافذة تعديل/إضافة منتج (IMG_1058) ===== */}
      {prodModalOpen && (
        <div className="sheet-backdrop" onClick={closeProdModal}>
          <form
            className="sheet-panel auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void saveProduct(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>
              {editProd ? 'تعديل المنتج' : 'منتج جديد'}
            </h3>

            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="اسم المنتج"
              value={pName}
              onChange={(e) => setPName(e.target.value)}
            />

            <div className="row">
              <input
                className="auth-input auth-ltr"
                style={{ flex: 1, background: '#f5f5dc' }}
                type="number"
                min="0"
                step="0.01"
                placeholder={`السعر (${cur})`}
                value={pBasePrice}
                onChange={(e) => setPBasePrice(e.target.value)}
              />
              <input
                className="auth-input auth-ltr"
                style={{ flex: 1, background: '#f5f5dc' }}
                type="number"
                min="0"
                max="95"
                step="1"
                placeholder="خصم % (اختياري)"
                value={pDiscount}
                onChange={(e) => setPDiscount(e.target.value)}
              />
            </div>

            <select
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              value={pSection}
              onChange={(e) => setPSection(e.target.value)}
            >
              <option value="">المنتجات (بدون قسم محدد)</option>
              {allSectionNames.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>

            <textarea
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              rows={2}
              placeholder={isFashionCategory(s.category_id ? (catsQ.data ?? []).find((c) => c.id === s.category_id)?.name : null) ? 'وصف القطعة (مثال: قطن 100%، قصة واسعة...)' : 'وصف المنتج (اختياري)'}
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
            />

            <div>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                صورة المنتج (اختيارية)
              </span>
              {shownProdImg && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                  <img
                    src={shownProdImg}
                    alt="صورة المنتج"
                    style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 12 }}
                  />
                  <button
                    type="button"
                    className="danger-outline-btn"
                    onClick={() => {
                      setPImgUrl(null);
                      setPFile(null);
                      if (pPreview) URL.revokeObjectURL(pPreview);
                      setPPreview('');
                    }}
                  >
                    إزالة الصورة
                  </button>
                </div>
              )}
              <input
                className="auth-input"
                style={{ background: '#f5f5dc' }}
                type="file"
                accept="image/*"
                onChange={onPickProdFile}
              />
            </div>

            <ProductOptionsEditor groups={pOptions} cur={cur} isFashion={isFashionCategory(s.category_id ? (catsQ.data ?? []).find((c) => c.id === s.category_id)?.name : null)} onChange={setPOptions} />

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={pAvail}
                onChange={(e) => setPAvail(e.target.checked)}
              />
              <span>متوفر للطلب</span>
            </label>

            <div className="row">
              <button
                type="submit"
                className="sky-pill-btn"
                style={{ flex: 1, padding: '11px 16px' }}
                disabled={act.busy}
              >
                {act.busy ? 'جارٍ الحفظ…' : 'حفظ'}
              </button>
              <button type="button" className="pill-btn" onClick={closeProdModal}>
                إلغاء
              </button>
            </div>

            {editProd && (
              <button
                type="button"
                className="danger-outline-btn"
                style={{ width: '100%', padding: '10px 14px' }}
                disabled={act.busy}
                onClick={() => void deleteProduct()}
              >
                🗑️ حذف المنتج
              </button>
            )}
          </form>
        </div>
      )}

      {/* ===== نافذة لصق قائمة أسعار (IMG_1057) ===== */}
      {pasteOpen && (
        <div className="sheet-backdrop" onClick={() => setPasteOpen(false)}>
          <form
            className="sheet-panel auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void runPasteList(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>لصق قائمة أسعار</h3>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
              كل منتج في سطر بالشكل: الاسم - السعر. المنتج الموجود بنفس الاسم يتحدّث سعره، والجديد
              يُضاف.
            </p>
            <textarea
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              rows={6}
              placeholder={'شاورما دجاج - 150\nفروج مشوي - 700'}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <select
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              value={pasteSection}
              onChange={(e) => setPasteSection(e.target.value)}
            >
              <option value="">المنتجات</option>
              {allSectionNames.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
            <div className="row">
              <button
                type="submit"
                className="sky-pill-btn"
                style={{ flex: 1, padding: '11px 16px' }}
                disabled={act.busy}
              >
                {act.busy ? 'جارٍ التنفيذ…' : 'تنفيذ'}
              </button>
              <button type="button" className="pill-btn" onClick={() => setPasteOpen(false)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===== نافذة تعديل الأسعار بنسبة % ===== */}
      {pctOpen && (
        <div className="sheet-backdrop" onClick={() => setPctOpen(false)}>
          <form
            className="sheet-panel auth-form"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void runBulkPercent(e)}
          >
            <h3 className="auth-title" style={{ margin: 0 }}>تعديل الأسعار بنسبة مئوية %</h3>
            <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
              اكتب رقماً موجباً للزيادة (مثل 10) أو سالباً للتخفيض (مثل -10).
            </p>
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="number"
              step="1"
              value={pctValue}
              onChange={(e) => setPctValue(e.target.value)}
            />
            <select
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              value={pctSection}
              onChange={(e) => setPctSection(e.target.value)}
            >
              <option value="ALL">كل منتجات المتجر</option>
              {allSectionNames.map((sec) => (
                <option key={sec} value={sec}>
                  قسم: {sec}
                </option>
              ))}
            </select>
            <div className="row">
              <button
                type="submit"
                className="sky-pill-btn"
                style={{ flex: 1, padding: '11px 16px' }}
                disabled={act.busy}
              >
                تطبيق النسبة
              </button>
              <button type="button" className="pill-btn" onClick={() => setPctOpen(false)}>
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
