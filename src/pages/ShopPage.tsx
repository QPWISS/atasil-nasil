import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { sb, rows, one } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { useAuth } from '@/features/auth/AuthContext';
import { useCart } from '@/features/cart/CartContext';
import { useSettings } from '@/features/settings/useSettings';
import {
  clearCartOptions,
  optionsExtraPrice,
  parseProductOptions,
  setProductCartOptions,
  useCartOptions,
} from '@/lib/cartOptions';
import { hasRole, isAdmin } from '@/lib/roles';
import { money } from '@/lib/money';
import { formatAutoScheduleLabel, isStoreOpenNow, storeStatusInfo } from '@/lib/storeHours';
import { matchesSearch } from '@/lib/text';
import type { Category, Product, SelectedProductOption, Store } from '@/lib/types';
import { findColorSwatch, isColorGroupName, productIconForCategory } from '@/lib/categoryMeta';
import { CartSwitchModal } from '@/components/CartSwitchModal';
import { ErrorBox, Loading } from '@/components/common';
import { ProductOptionsPicker } from '@/components/ProductOptionsPicker';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

export function ShopPage() {
  const { storeId = '' } = useParams();
  const navigate = useNavigate();
  const { account } = useAuth();
  const cart = useCart();
  const cartOptsMap = useCartOptions();
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const unifiedFee = settings?.defaultDeliveryFee ?? 0;

  const [storeTab, setStoreTab] = useState<'products' | 'info'>('products');
  const [selected, setSelected] = useState<Product | null>(null);
  const [pickedOpts, setPickedOpts] = useState<SelectedProductOption[]>([]);
  const [optError, setOptError] = useState('');
  const [pendingSwitch, setPendingSwitch] = useState<{
    product: Product;
    options?: SelectedProductOption[];
  } | null>(null);
  const [search, setSearch] = useState('');
  const [activeSec, setActiveSec] = useState<string>('ALL');

  const roles = account?.roles ?? [];
  const driverOnly = !isAdmin(roles) && hasRole(roles, 'driver');

  const store = useLoad(
    async () => one<Store>(await sb().from('stores').select('*').eq('id', storeId).maybeSingle()),
    [storeId],
    30000,
  );
  const products = useLoad(
    async () =>
      rows<Product>(
        await sb()
          .from('products')
          .select('*')
          .eq('store_id', storeId)
          .eq('is_available', true)
          .order('sort')
          .order('name'),
      ),
    [storeId],
    30000,
  );

  const s = store.data;
  const storeCatId = s?.category_id ?? null;
  const catQ = useLoad(
    async () =>
      storeCatId
        ? one<Category>(await sb().from('categories').select('*').eq('id', storeCatId).maybeSingle())
        : null,
    [storeCatId],
  );
  const storeItemIcon = productIconForCategory(catQ.data?.name, catQ.data?.icon);
  const mine = cart.storeId === storeId;

  if (store.loading) return <Loading />;
  if (!s) return <ErrorBox message={store.error ?? 'المتجر غير موجود.'} />;

  const stInfo = storeStatusInfo(s);
  const openNow = isStoreOpenNow(s);
  const effectiveFee = unifiedFee;
  const autoHoursLabel = s.auto_schedule_enabled
    ? formatAutoScheduleLabel(s.open_time, s.close_time)
    : '';

  const allProducts = products.data ?? [];
  const sectionNames = Array.from(
    new Set([
      ...(Array.isArray(s.menu_sections) ? s.menu_sections : []),
      ...allProducts.map((p) => (p.section_name ?? '').trim()).filter(Boolean),
    ]),
  );

  const visibleProducts = allProducts.filter(
    (p) =>
      (activeSec === 'ALL' || (p.section_name ?? '') === activeSec) &&
      (matchesSearch(p.name, search) || matchesSearch(p.description, search)),
  );

  function openProductModal(p: Product) {
    const groups = parseProductOptions(p.options);
    const existing = cartOptsMap[p.id] ?? [];
    if (existing.length > 0) {
      setPickedOpts(existing);
    } else {
      const defaults: SelectedProductOption[] = [];
      for (const g of groups) {
        if (g.required && g.choices.length > 0) {
          defaults.push({ group: g.name, label: g.choices[0]!.label, price_delta: g.choices[0]!.price_delta });
        }
      }
      setPickedOpts(defaults);
    }
    setOptError('');
    setSelected(p);
  }

  function safeAdd(p: Product, options?: SelectedProductOption[]) {
    if (driverOnly || !openNow || !s) return;
    const groups = parseProductOptions(p.options);
    if (!options && groups.length > 0) {
      openProductModal(p);
      return;
    }
    if (cart.storeId && cart.storeId !== s.id && cart.count > 0) {
      setPendingSwitch({ product: p, options });
      return;
    }
    if (options && options.length > 0) {
      setProductCartOptions(p.id, options);
    }
    cart.add({ id: s.id, name: s.name }, { id: p.id, name: p.name, price: p.price });
  }

  function confirmSwitch() {
    if (!pendingSwitch || !s) return;
    clearCartOptions();
    cart.clear();
    if (pendingSwitch.options && pendingSwitch.options.length > 0) {
      setProductCartOptions(pendingSwitch.product.id, pendingSwitch.options);
    }
    cart.add(
      { id: s.id, name: s.name },
      { id: pendingSwitch.product.id, name: pendingSwitch.product.name, price: pendingSwitch.product.price },
    );
    setPendingSwitch(null);
  }

  const selectedGroups = selected ? parseProductOptions(selected.options) : [];
  const selectedExtra = optionsExtraPrice(pickedOpts);
  const selectedQty = selected
    ? mine
      ? (cart.lines.find((l) => l.productId === selected.id)?.qty ?? 0)
      : 0
    : 0;

  const cartOptionsExtraTotal = mine
    ? cart.lines.reduce((sum, l) => sum + optionsExtraPrice(cartOptsMap[l.productId]) * l.qty, 0)
    : 0;

  return (
    <div className="page">
      <div className="mare-pghead">
        <button
          type="button"
          className="pill-btn btn-sm"
          aria-label="رجوع"
          onClick={() =>
            window.history.length > 1
              ? navigate(-1)
              : navigate('/', { state: { restoreScroll: true } })
          }
        >
          →
        </button>
        <strong className="mare-pghead__title">{s.name}</strong>
        <span className={stInfo.open ? 'badge badge--delivered' : 'badge badge--cancelled'}>
          {stInfo.label}
        </span>
      </div>

      <div className={s.image_url ? 'mare-cover' : 'mare-cover mare-cover--empty'}>
        {s.image_url ? (
          <img src={s.image_url} alt={s.name} loading="lazy" />
        ) : (
          <span aria-hidden="true">🏪</span>
        )}
      </div>

      {s.offer_text && (
        <div className="store-offer-banner" role="status">
          <strong>🏷️ عرض خاص من {s.name}:</strong> {s.offer_text}
        </div>
      )}

      {driverOnly && (
        <div className="paused-banner" style={{ background: '#fffbeb', borderColor: '#f59e0b', color: '#78350f' }}>
          وضع السائق: تصفّح المتاجر والأسعار للقراءة فقط (بدون طلب).
        </div>
      )}

      {!driverOnly && !openNow && (
        <div className="paused-banner">
          {!s.is_open
            ? 'المتجر مغلق حالياً. يمكنك تصفّح المنتجات فقط بدون إرسال طلب.'
            : `المتجر خارج ساعات الدوام حالياً${autoHoursLabel ? ` (ساعات العمل: ${autoHoursLabel})` : ''}.`}
        </div>
      )}

      <div className="mare-tabs2">
        <button
          type="button"
          className={storeTab === 'products' ? 'mare-tabs2__btn mare-tabs2__btn--on' : 'mare-tabs2__btn'}
          onClick={() => setStoreTab('products')}
        >
          المنتجات ({allProducts.length})
        </button>
        <button
          type="button"
          className={storeTab === 'info' ? 'mare-tabs2__btn mare-tabs2__btn--on' : 'mare-tabs2__btn'}
          onClick={() => setStoreTab('info')}
        >
          معلومات المتجر
        </button>
      </div>

      {storeTab === 'info' ? (
        <section className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {s.description && <p className="auth-muted" style={{ margin: 0 }}>{s.description}</p>}
          <div className="kv">
            <span>الحالة</span>
            <strong>{openNow ? '🟢 مفتوح الآن' : `⚪ ${stInfo.label}`}</strong>
          </div>
          <div className="kv">
            <span>أجرة التوصيل الموحّدة</span>
            <strong>{effectiveFee > 0 ? money(effectiveFee, cur) : 'مجاني'}</strong>
          </div>
          {(autoHoursLabel || s.working_hours) && (
            <div className="kv">
              <span>ساعات الدوام</span>
              <strong>🕒 {autoHoursLabel || s.working_hours}</strong>
            </div>
          )}
          <div className="kv">
            <span>طرق الدفع المتاحة</span>
            <strong>{s.shamcash_enabled ? '💵 كاش · 📲 شام كاش' : '💵 كاش عند الاستلام'}</strong>
          </div>
        </section>
      ) : (
        <>
          {allProducts.length > 0 && (
            <input
              className="auth-input"
              type="search"
              placeholder={`🔍 ابحث في منتجات ${s.name}…`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}

          {sectionNames.length > 0 && (
            <div className="mare-gtabs">
              <button
                type="button"
                className={activeSec === 'ALL' ? 'mare-gtabs__btn mare-gtabs__btn--on' : 'mare-gtabs__btn'}
                onClick={() => setActiveSec('ALL')}
              >
                الكل
              </button>
              {sectionNames.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={activeSec === sec ? 'mare-gtabs__btn mare-gtabs__btn--on' : 'mare-gtabs__btn'}
                  onClick={() => setActiveSec(sec)}
                >
                  {sec}
                </button>
              ))}
            </div>
          )}

          <ErrorBox message={products.error} />
          {visibleProducts.map((p) => {
            const qty = mine ? (cart.lines.find((l) => l.productId === p.id)?.qty ?? 0) : 0;
            const hasDisc = Number(p.discount_percent ?? 0) > 0 && Boolean(p.original_price);
            const hasOpts = parseProductOptions(p.options).length > 0;
            return (
              <div key={p.id} className="product">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openProductModal(p)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') openProductModal(p);
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, cursor: 'pointer', minWidth: 0 }}
                >
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    {hasDisc && <span className="mare-disc-badge">-{p.discount_percent}%</span>}
                    {p.image_url ? (
                      <img
                        src={p.image_url}
                        alt={p.name}
                        loading="lazy"
                        decoding="async"
                        style={{ width: 68, height: 68, objectFit: 'cover', borderRadius: 12, display: 'block' }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 68,
                          height: 68,
                          borderRadius: 12,
                          background: '#f5f5dc',
                          display: 'grid',
                          placeItems: 'center',
                          fontSize: 26,
                        }}
                      >
                        {storeItemIcon}
                      </div>
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', color: 'var(--primary)' }}>{p.name}</strong>
                    {p.description && (
                      <div className="auth-muted" style={{ fontSize: 13 }}>
                        {p.description}
                      </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, color: 'var(--primary)' }}>
                        {p.price > 0 ? money(p.price, cur) : 'حسب الطلب'}
                      </span>
                      {hasDisc && p.original_price && (
                        <span style={{ textDecoration: 'line-through', color: '#8a94a0', fontSize: 12 }}>
                          {money(p.original_price, cur)}
                        </span>
                      )}
                      {(() => {
                        const groups = parseProductOptions(p.options);
                        const colorGrp = groups.find((g) => isColorGroupName(g.name));
                        if (colorGrp && colorGrp.choices.length > 0) {
                          return (
                            <span className="prod-color-dots" title="الألوان المتوفرة">
                              {colorGrp.choices.slice(0, 6).map((ch) => {
                                const sw = findColorSwatch(ch.label);
                                return (
                                  <span
                                    key={ch.label}
                                    className={sw?.light ? 'color-swatch-dot color-swatch-dot--light' : 'color-swatch-dot'}
                                    style={{
                                      width: 12,
                                      height: 12,
                                      background: sw ? sw.hex : '#3399ff',
                                    }}
                                  />
                                );
                              })}
                              {colorGrp.choices.length > 6 && (
                                <small className="auth-muted">+{colorGrp.choices.length - 6}</small>
                              )}
                            </span>
                          );
                        }
                        if (hasOpts) {
                          return (
                            <span className="badge" style={{ fontSize: 11, padding: '1px 7px' }}>
                              🧩 خيارات
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                  {driverOnly ? (
                    <span className="badge badge--pending">عرض فقط</span>
                  ) : qty > 0 ? (
                    <div className="qty">
                      <button type="button" onClick={() => cart.setQty(p.id, qty - 1)} aria-label="إنقاص">
                        −
                      </button>
                      <span>{qty}</span>
                      <button type="button" onClick={() => safeAdd(p)} aria-label="زيادة">
                        +
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="sky-pill-btn btn-sm"
                      disabled={!openNow}
                      onClick={() => safeAdd(p)}
                    >
                      {hasOpts ? 'اختر' : '+ أضف'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {!products.loading && allProducts.length === 0 && (
            <div className="empty-box" style={{ textAlign: 'center' }}>ما في منتجات متوفرة.</div>
          )}
          {!products.loading && allProducts.length > 0 && visibleProducts.length === 0 && (
            <div className="empty-box" style={{ textAlign: 'center' }}>ما في نتائج مطابقة.</div>
          )}
        </>
      )}

      {!driverOnly && mine && cart.count > 0 && (
        <Link to="/cart" className="cart-bar">
          <span>🛒 عرض السلة ({cart.count})</span>
          <strong>{money(cart.subtotal + cartOptionsExtraTotal, cur)}</strong>
        </Link>
      )}

      {selected && (
        <div className="sheet-backdrop" onClick={() => setSelected(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            {selected.image_url ? (
              <img
                src={selected.image_url}
                alt={selected.name}
                style={{
                  width: '100%',
                  maxHeight: 260,
                  objectFit: 'cover',
                  borderRadius: 16,
                  display: 'block',
                  marginBottom: 12,
                }}
              />
            ) : (
              <div
                style={{
                  width: '100%',
                  height: 150,
                  borderRadius: 16,
                  background: '#ffffff',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 56,
                  marginBottom: 12,
                }}
              >
                {storeItemIcon}
              </div>
            )}
            <div className="store-card__head">
              <strong style={{ fontSize: 19, color: 'var(--primary)' }}>{selected.name}</strong>
              <strong style={{ fontSize: 19, color: 'var(--primary)' }}>
                {money(selected.price + selectedExtra, cur)}
              </strong>
            </div>
            {selected.description && (
              <p className="auth-muted" style={{ margin: '8px 0 10px', lineHeight: 1.7 }}>
                {selected.description}
              </p>
            )}

            <ProductOptionsPicker
              groups={selectedGroups}
              selected={pickedOpts}
              cur={cur}
              onChange={(next) => {
                setPickedOpts(next);
                setOptError('');
              }}
            />

            {optError && <ErrorBox message={optError} />}

            <div className="row" style={{ marginTop: 12 }}>
              {!driverOnly &&
                (selectedQty > 0 && selectedGroups.length === 0 ? (
                  <div className="qty" style={{ flex: 1, justifyContent: 'center' }}>
                    <button
                      type="button"
                      onClick={() => cart.setQty(selected.id, selectedQty - 1)}
                      aria-label="إنقاص"
                    >
                      −
                    </button>
                    <span>{selectedQty}</span>
                    <button
                      type="button"
                      onClick={() => safeAdd(selected, pickedOpts)}
                      aria-label="زيادة"
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="sky-pill-btn"
                    style={{ flex: 1, padding: '12px 16px', fontSize: 16 }}
                    disabled={!openNow}
                    onClick={() => {
                      const missingReq = selectedGroups.find(
                        (g) => g.required && !pickedOpts.some((o) => o.group === g.name),
                      );
                      if (missingReq) {
                        setOptError(`يرجى اختيار «${missingReq.name}» أولاً.`);
                        return;
                      }
                      safeAdd(selected, pickedOpts);
                      setSelected(null);
                    }}
                  >
                    أضف إلى السلة ({money(selected.price + selectedExtra, cur)})
                  </button>
                ))}
              <button
                type="button"
                className="pill-btn"
                style={{ padding: '12px 18px' }}
                onClick={() => setSelected(null)}
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingSwitch && (
        <CartSwitchModal
          currentStoreName={cart.storeName || 'متجر آخر'}
          nextStoreName={s.name}
          onConfirm={confirmSwitch}
          onCancel={() => setPendingSwitch(null)}
        />
      )}
    </div>
  );
}
