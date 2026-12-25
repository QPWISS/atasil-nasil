import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { sb, one, rows } from '@/lib/api';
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
import { fetchTodayDutyPharmacies } from '@/lib/pharmacies';
import { isStoreOpenNow, storeStatusInfo } from '@/lib/storeHours';
import { matchesSearch } from '@/lib/text';
import type { Category, Product, SelectedProductOption, Store } from '@/lib/types';
import { CartSwitchModal } from '@/components/CartSwitchModal';
import { ErrorBox, Loading } from '@/components/common';
import { ProductOptionsPicker } from '@/components/ProductOptionsPicker';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

import { categoryIcon } from '@/lib/categoryMeta';

export function CategoryPage() {
  const { categoryId = '' } = useParams();
  const navigate = useNavigate();
  const { account } = useAuth();
  const cart = useCart();
  const cartOptsMap = useCartOptions();
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const unifiedFee = settings?.defaultDeliveryFee ?? 0;

  const [tab, setTab] = useState<'stores' | 'products'>('stores');
  const [shamOnly, setShamOnly] = useState(false);
  const [prodSearch, setProdSearch] = useState('');
  const [directSearch, setDirectSearch] = useState('');
  const [selected, setSelected] = useState<{ product: Product; store: Store } | null>(null);
  const [pickedOpts, setPickedOpts] = useState<SelectedProductOption[]>([]);
  const [optError, setOptError] = useState('');
  const [pendingSwitch, setPendingSwitch] = useState<{
    store: Store;
    product: Product;
    options?: SelectedProductOption[];
  } | null>(null);

  const roles = account?.roles ?? [];
  const driverOnly = !isAdmin(roles) && hasRole(roles, 'driver');

  const catQ = useLoad(
    async () =>
      one<Category>(await sb().from('categories').select('*').eq('id', categoryId).maybeSingle()),
    [categoryId],
  );

  const storesQ = useLoad(
    async () =>
      rows<Store>(
        await sb()
          .from('stores')
          .select('*')
          .eq('category_id', categoryId)
          .eq('is_active', true)
          .order('sort')
          .order('name'),
      ),
    [categoryId],
    30000,
  );

  const c = catQ.data;
  const isPharmacy = Boolean(c && (c.name.includes('صيدل') || c.name.includes('دواء')));

  const dutyQ = useLoad(
    async () => (isPharmacy ? fetchTodayDutyPharmacies() : []),
    [isPharmacy],
    60000,
  );

  const allCategoryStores = storesQ.data ?? [];
  const directStore =
    (c?.direct_store_id
      ? allCategoryStores.find((s) => s.id === c.direct_store_id)
      : undefined) ?? allCategoryStores.find((s) => s.is_direct_category);
  const regularStoresRaw = allCategoryStores.filter((s) => !s.is_direct_category);

  const directStoreId = directStore?.id ?? c?.direct_store_id ?? '';
  const directProdsQ = useLoad(
    async () => {
      if (!directStoreId) return [];
      return rows<Product>(
        await sb()
          .from('products')
          .select('*')
          .eq('store_id', directStoreId)
          .eq('is_available', true)
          .order('sort')
          .order('name'),
      );
    },
    [directStoreId],
    30000,
  );

  const regularStoreIds = regularStoresRaw.map((s) => s.id);
  const regularStoreIdsKey = regularStoreIds.join(',');

  const prodsQ = useLoad(
    async () => {
      if (regularStoreIds.length === 0) return [];
      return rows<Product>(
        await sb()
          .from('products')
          .select('*')
          .in('store_id', regularStoreIds)
          .eq('is_available', true)
          .order('sort')
          .order('name'),
      );
    },
    [regularStoreIdsKey],
    30000,
  );

  if (catQ.loading) return <Loading />;
  if (!c) return <ErrorBox message={catQ.error ?? 'القسم غير موجود.'} />;

  const catIcon = c.icon?.trim() || categoryIcon(c.name);
  const storeList = [...regularStoresRaw]
    .filter((s) => !shamOnly || Boolean(s.shamcash_enabled))
    .sort((a, b) => {
      const aOpen = isStoreOpenNow(a);
      const bOpen = isStoreOpenNow(b);
      if (aOpen !== bOpen) return aOpen ? -1 : 1;
      if (a.sort !== b.sort) return a.sort - b.sort;
      return a.name.localeCompare(b.name, 'ar');
    });

  const storeMap = new Map(regularStoresRaw.map((s) => [s.id, s]));
  const allProducts = prodsQ.data ?? [];
  const filteredProducts = allProducts.filter((p) => {
    const st = storeMap.get(p.store_id);
    if (!st) return false;
    if (shamOnly && !st.shamcash_enabled) return false;
    return (
      matchesSearch(p.name, prodSearch) ||
      matchesSearch(p.description, prodSearch) ||
      matchesSearch(st.name, prodSearch)
    );
  });

  const directItems = (directProdsQ.data ?? []).filter(
    (p) => matchesSearch(p.name, directSearch) || matchesSearch(p.description, directSearch),
  );
  const hasDirectItems = Boolean(directStore && (directProdsQ.data ?? []).length > 0);
  const directOpenNow = directStore ? isStoreOpenNow(directStore) : false;

  const whatsapp = settings?.whatsapp || '';
  const pharmaWaUrl = whatsapp
    ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(
        'مرحباً اتصل نصل، أريد طلب دواء من الصيدلية:',
      )}`
    : '';

  function openProdModal(product: Product, store: Store) {
    const groups = parseProductOptions(product.options);
    const defaults: SelectedProductOption[] = [];
    for (const g of groups) {
      if (g.required && g.choices.length > 0) {
        defaults.push({ group: g.name, label: g.choices[0]!.label, price_delta: g.choices[0]!.price_delta });
      }
    }
    setPickedOpts(defaults);
    setOptError('');
    setSelected({ product, store });
  }

  function safeAdd(store: Store, product: Product, options?: SelectedProductOption[]) {
    if (driverOnly || !isStoreOpenNow(store)) return;
    const groups = parseProductOptions(product.options);
    if (!options && groups.length > 0) {
      openProdModal(product, store);
      return;
    }
    if (cart.storeId && cart.storeId !== store.id && cart.count > 0) {
      setPendingSwitch({ store, product, options });
      return;
    }
    if (options && options.length > 0) {
      setProductCartOptions(product.id, options);
    }
    cart.add({ id: store.id, name: store.name }, { id: product.id, name: product.name, price: product.price });
  }

  function confirmSwitch() {
    if (!pendingSwitch) return;
    clearCartOptions();
    cart.clear();
    if (pendingSwitch.options && pendingSwitch.options.length > 0) {
      setProductCartOptions(pendingSwitch.product.id, pendingSwitch.options);
    }
    cart.add(
      { id: pendingSwitch.store.id, name: pendingSwitch.store.name },
      { id: pendingSwitch.product.id, name: pendingSwitch.product.name, price: pendingSwitch.product.price },
    );
    setPendingSwitch(null);
  }

  const selectedGroups = selected ? parseProductOptions(selected.product.options) : [];
  const selectedExtra = optionsExtraPrice(pickedOpts);
  const selectedQty =
    selected && cart.storeId === selected.store.id
      ? (cart.lines.find((l) => l.productId === selected.product.id)?.qty ?? 0)
      : 0;

  const cartExtraTotal = cart.lines.reduce(
    (sum, l) => sum + optionsExtraPrice(cartOptsMap[l.productId]) * l.qty,
    0,
  );

  return (
    <div className="page">
      <div className="store-detail-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="sq-icon-btn"
            onClick={() =>
              window.history.length > 1
                ? navigate(-1)
                : navigate('/', { state: { restoreScroll: true } })
            }
            aria-label="رجوع"
          >
            →
          </button>
          <h1 className="section-top-bar__title">
            {catIcon} {c.name}
          </h1>
        </div>
      </div>

      <div className="cat-hero-banner">
        {c.image_url ? (
          <img src={c.image_url} alt={c.name} className="cat-hero-banner__img" />
        ) : (
          <div className="cat-hero-banner__fallback" />
        )}
        <div className="cat-hero-banner__scrim" />
        <strong className="cat-hero-banner__title">{c.name}</strong>
      </div>

      {isPharmacy && (
        <section className="duty-card">
          <div className="duty-card__title">🩺 الصيدلية المناوبة اليوم</div>
          {(dutyQ.data ?? []).length === 0 ? (
            <p className="auth-muted" style={{ margin: '6px 0 0', fontSize: 13.5 }}>
              لم تُحدّد صيدلية مناوبة لليوم بعد.
            </p>
          ) : (
            (dutyQ.data ?? []).map((p) => (
              <div key={p.id} className="duty-card__item">
                <strong>💊 {p.name}</strong>
                {p.address && <div className="auth-muted" style={{ fontSize: 13 }}>📍 {p.address}</div>}
                {p.duty_hours && <div className="auth-muted" style={{ fontSize: 12.5 }}>🕒 {p.duty_hours}</div>}
                {p.phone && (
                  <div className="row" style={{ marginTop: 6 }}>
                    <a className="pill-btn btn-sm" href={`tel:${p.phone}`}>
                      📞 اتصال
                    </a>
                    <a
                      className="pill-btn btn-sm"
                      href={`https://wa.me/${p.phone.replace(/\D/g, '').replace(/^09/, '9639')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      💬 واتساب
                    </a>
                  </div>
                )}
              </div>
            ))
          )}
          {pharmaWaUrl && (
            <a
              href={pharmaWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sky-pill-btn"
              style={{ display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: 10, padding: '10px 14px' }}
            >
              💬 أرسل صورة الوصفة أو اطلب دواء عبر واتساب
            </a>
          )}
        </section>
      )}

      {directStore && (hasDirectItems || directProdsQ.loading) && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!directOpenNow && (
            <div className="paused-banner">
              خدمة هذا القسم متوقفة مؤقتاً حالياً.
            </div>
          )}

          {(directProdsQ.data ?? []).length > 4 && (
            <div className="cat-search-input-wrap">
              <span aria-hidden="true">🔍</span>
              <input
                className="cat-search-input"
                type="search"
                placeholder={`ابحث في ${c.name}...`}
                value={directSearch}
                onChange={(e) => setDirectSearch(e.target.value)}
              />
            </div>
          )}

          {directProdsQ.loading && <Loading />}

          {directItems.map((p) => {
            const qty =
              cart.storeId === directStore.id
                ? (cart.lines.find((l) => l.productId === p.id)?.qty ?? 0)
                : 0;
            const hasOpts = parseProductOptions(p.options).length > 0;
            return (
              <div key={p.id} className="direct-service-card">
                <button
                  type="button"
                  className="direct-service-card__main"
                  onClick={() => openProdModal(p, directStore)}
                >
                  {p.image_url ? (
                    <img src={p.image_url} alt={p.name} className="direct-service-card__img" loading="lazy" />
                  ) : (
                    <div className="direct-service-card__icon">{catIcon}</div>
                  )}
                  <div style={{ minWidth: 0, textAlign: 'start' }}>
                    <strong className="direct-service-card__name">{p.name}</strong>
                    {p.description && (
                      <div className="auth-muted" style={{ fontSize: 12.5 }}>
                        {p.description}
                      </div>
                    )}
                    <div className="direct-service-card__price">
                      {p.price > 0 ? money(p.price, cur) : 'حسب الطلب · اكتب التفاصيل في الملاحظات'}
                    </div>
                  </div>
                </button>

                {driverOnly ? (
                  <span className="badge badge--pending">عرض فقط</span>
                ) : !directOpenNow ? (
                  <span className="badge">مغلق</span>
                ) : qty > 0 ? (
                  <div className="qty">
                    <button type="button" onClick={() => cart.setQty(p.id, qty - 1)}>−</button>
                    <span>{qty}</span>
                    <button type="button" onClick={() => safeAdd(directStore, p)}>+</button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="sky-pill-btn btn-sm"
                    onClick={() => safeAdd(directStore, p)}
                  >
                    {hasOpts ? 'اختر' : '+ اطلب'}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      {regularStoresRaw.length > 0 && (
        <>
          <div className="cat-dual-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'stores'}
              className={tab === 'stores' ? 'cat-dual-tab cat-dual-tab--active' : 'cat-dual-tab'}
              onClick={() => setTab('stores')}
            >
              🏪 المتاجر ({regularStoresRaw.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'products'}
              className={tab === 'products' ? 'cat-dual-tab cat-dual-tab--active' : 'cat-dual-tab'}
              onClick={() => setTab('products')}
            >
              🛍️ تصفّح كل المنتجات
            </button>
          </div>

          <div className="row">
            <button
              type="button"
              className={shamOnly ? 'pill-btn pill-btn--active btn-sm' : 'pill-btn btn-sm'}
              onClick={() => setShamOnly((v) => !v)}
            >
              📲 متاجر تقبل شام كاش فقط
            </button>
          </div>

          {tab === 'stores' ? (
            storeList.length === 0 ? (
              <div className="empty-box" style={{ textAlign: 'center' }}>
                لا توجد متاجر تقبل شام كاش في هذا القسم حالياً.
              </div>
            ) : (
              storeList.map((s) => {
                const stInfo = storeStatusInfo(s);
                return (
                  <Link key={s.id} to={`/shop/${s.id}`} className="cust-store-card">
                    <div className="admin-store-row__main">
                      {s.image_url ? (
                        <img src={s.image_url} alt={s.name} className="cust-store-card__img" loading="lazy" decoding="async" />
                      ) : (
                        <div className="cust-store-card__placeholder">{catIcon}</div>
                      )}
                      <div>
                        <strong className="admin-store-row__name">{s.name}</strong>
                        <div className="admin-store-row__meta">
                          {c.name} · توصيل {unifiedFee > 0 ? money(unifiedFee, cur) : 'مجاني'}
                          {s.shamcash_enabled ? ' · 📲 شام كاش' : ''}
                          {s.working_hours ? ` · 🕒 ${s.working_hours}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className={stInfo.open ? 'store-pill store-pill--open' : 'store-pill store-pill--closed'}>
                      {stInfo.label}
                    </span>
                  </Link>
                );
              })
            )
          ) : (
            <>
              <div className="cat-search-input-wrap">
                <span aria-hidden="true">🔍</span>
                <input
                  className="cat-search-input"
                  type="search"
                  placeholder="ابحث في كل منتجات القسم"
                  value={prodSearch}
                  onChange={(e) => setProdSearch(e.target.value)}
                />
              </div>

              {prodsQ.loading && <Loading />}
              {!prodsQ.loading && filteredProducts.length === 0 ? (
                <div className="empty-box" style={{ textAlign: 'center' }}>
                  لا توجد منتجات مطابقة في هذا القسم.
                </div>
              ) : (
                <div className="prod-grid-2">
                  {filteredProducts.map((p) => {
                    const st = storeMap.get(p.store_id);
                    if (!st) return null;
                    const qty =
                      cart.storeId === st.id
                        ? (cart.lines.find((l) => l.productId === p.id)?.qty ?? 0)
                        : 0;
                    const hasDisc = Number(p.discount_percent ?? 0) > 0 && Boolean(p.original_price);
                    return (
                      <div key={p.id} className="prod-tile">
                        <button
                          type="button"
                          className="prod-tile__body"
                          onClick={() => openProdModal(p, st)}
                        >
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="prod-tile__img" loading="lazy" decoding="async" />
                          ) : (
                            <div className="prod-tile__placeholder">{catIcon}</div>
                          )}
                          <strong className="prod-tile__name">{p.name}</strong>
                          <span className="prod-tile__store">🏪 {st.name}</span>
                          <div className="prod-tile__price-row">
                            <span className="prod-tile__price">
                              {p.price > 0 ? money(p.price, cur) : 'حسب الطلب'}
                            </span>
                            {hasDisc && (
                              <span className="prod-tile__old">{money(p.original_price!, cur)}</span>
                            )}
                          </div>
                        </button>

                        {driverOnly ? (
                          <span className="prod-tile__closed">عرض فقط</span>
                        ) : !isStoreOpenNow(st) ? (
                          <span className="prod-tile__closed">مغلق</span>
                        ) : qty > 0 ? (
                          <div className="prod-tile__qty">
                            <button type="button" onClick={() => cart.setQty(p.id, qty - 1)}>−</button>
                            <span>{qty}</span>
                            <button type="button" onClick={() => safeAdd(st, p)}>+</button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="prod-tile__add"
                            onClick={() => safeAdd(st, p)}
                          >
                            + أضف
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}

      {!storesQ.loading && !directProdsQ.loading && regularStoresRaw.length === 0 && !hasDirectItems && (
        <div className="empty-box" style={{ textAlign: 'center', padding: '24px 16px' }}>
          لا توجد متاجر أو خدمات مضافة في هذا القسم حالياً.
        </div>
      )}

      {!driverOnly && cart.count > 0 && (
        <Link to="/cart" className="cart-bar">
          <span>🛒 عرض السلّة ({cart.count})</span>
          <strong>{money(cart.subtotal + cartExtraTotal, cur)}</strong>
        </Link>
      )}

      {selected && (
        <div className="sheet-backdrop" onClick={() => setSelected(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            {selected.product.image_url ? (
              <img
                src={selected.product.image_url}
                alt={selected.product.name}
                style={{
                  width: '100%',
                  maxHeight: 240,
                  objectFit: 'cover',
                  borderRadius: 16,
                  display: 'block',
                  marginBottom: 12,
                }}
              />
            ) : (
              <div className="prod-detail-placeholder">{catIcon}</div>
            )}
            <div className="store-card__head">
              <strong style={{ fontSize: 18, color: 'var(--primary)' }}>
                {selected.product.name}
              </strong>
              <strong style={{ fontSize: 18, color: 'var(--primary)' }}>
                {selected.product.price + selectedExtra > 0
                  ? money(selected.product.price + selectedExtra, cur)
                  : 'حسب الطلب'}
              </strong>
            </div>
            {!selected.store.is_direct_category && (
              <Link
                to={`/shop/${selected.store.id}`}
                className="auth-link"
                style={{ display: 'inline-block', marginTop: 4 }}
                onClick={() => setSelected(null)}
              >
                🏪 {selected.store.name}
              </Link>
            )}
            {selected.product.description && (
              <p className="auth-muted" style={{ margin: '8px 0 10px', lineHeight: 1.7 }}>
                {selected.product.description}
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

            <div className="row" style={{ marginTop: 14 }}>
              {!driverOnly && isStoreOpenNow(selected.store) && (
                selectedQty > 0 && selectedGroups.length === 0 ? (
                  <div className="qty">
                    <button
                      type="button"
                      onClick={() => cart.setQty(selected.product.id, selectedQty - 1)}
                    >
                      −
                    </button>
                    <span>{selectedQty}</span>
                    <button
                      type="button"
                      onClick={() => safeAdd(selected.store, selected.product, pickedOpts)}
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="sky-pill-btn"
                    style={{ flex: 1, padding: '11px 16px' }}
                    onClick={() => {
                      const missingReq = selectedGroups.find(
                        (g) => g.required && !pickedOpts.some((o) => o.group === g.name),
                      );
                      if (missingReq) {
                        setOptError(`يرجى اختيار «${missingReq.name}» أولاً.`);
                        return;
                      }
                      safeAdd(selected.store, selected.product, pickedOpts);
                      setSelected(null);
                    }}
                  >
                    {selected.product.price + selectedExtra > 0
                      ? `+ أضف إلى السلّة (${money(selected.product.price + selectedExtra, cur)})`
                      : '+ اطلب الآن'}
                  </button>
                )
              )}
              <button
                type="button"
                className="pill-btn"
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
          nextStoreName={pendingSwitch.store.name}
          onConfirm={confirmSwitch}
          onCancel={() => setPendingSwitch(null)}
        />
      )}
    </div>
  );
}
