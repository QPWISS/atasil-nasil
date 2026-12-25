import { useState } from 'react';
import { Link } from 'react-router-dom';
import { sb, rows } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { useAuth } from '@/features/auth/AuthContext';
import { useCart } from '@/features/cart/CartContext';
import { useSettings } from '@/features/settings/useSettings';
import {
  clearCartOptions,
  optionsExtraPrice,
  parseProductOptions,
  setProductCartOptions,
} from '@/lib/cartOptions';
import { hasRole, isAdmin } from '@/lib/roles';
import { money } from '@/lib/money';
import { formatAutoScheduleLabel, isStoreOpenNow, storeStatusInfo } from '@/lib/storeHours';
import { matchesSearch } from '@/lib/text';
import type { Category, Product, SelectedProductOption, Store } from '@/lib/types';
import { AdCarousel, type AdBannerItem } from '@/components/AdCarousel';
import { CartSwitchModal } from '@/components/CartSwitchModal';
import { ErrorBox, Loading } from '@/components/common';
import { ProductOptionsPicker } from '@/components/ProductOptionsPicker';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

import { categoryIcon, productIconForCategory } from '@/lib/categoryMeta';

export function HomePage() {
  const { session, account } = useAuth();
  const cart = useCart();
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const unifiedFee = settings?.defaultDeliveryFee ?? 0;
  const paused = settings?.orderingPaused;

  const [q, setQ] = useState('');
  const [shamOnly, setShamOnly] = useState(false);
  const [selectedProd, setSelectedProd] = useState<{ product: Product; store: Store } | null>(null);
  const [pickedOpts, setPickedOpts] = useState<SelectedProductOption[]>([]);
  const [optError, setOptError] = useState('');
  const [pendingSwitch, setPendingSwitch] = useState<{
    store: Store;
    product: Product;
    options?: SelectedProductOption[];
  } | null>(null);

  const roles = account?.roles ?? [];
  const driverOnly = !isAdmin(roles) && hasRole(roles, 'driver');

  const ads = useLoad(
    async () =>
      rows<AdBannerItem>(
        await sb()
          .from('ads')
          .select('id, title, subtitle, image_url, link_url, store_id')
          .eq('is_active', true)
          .order('sort')
          .order('created_at', { ascending: false })
          .limit(10),
      ),
    [],
  );

  const cats = useLoad(
    async () =>
      rows<Category>(
        await sb().from('categories').select('*').eq('is_active', true).order('sort').order('name'),
      ),
    [],
  );

  const stores = useLoad(
    async () =>
      rows<Store>(
        await sb().from('stores').select('*').eq('is_active', true).order('sort').order('name'),
      ),
    [],
    30000,
  );

  const products = useLoad(
    async () =>
      rows<Product>(
        await sb()
          .from('products')
          .select('*')
          .eq('is_available', true)
          .order('sort')
          .order('name')
          .limit(400),
      ),
    [],
    60000,
  );

  const allStores = stores.data ?? [];
  const regularStores = allStores.filter((s) => !s.is_direct_category);
  const allProducts = products.data ?? [];
  const catMap = new Map<string, Category>();
  for (const c of cats.data ?? []) catMap.set(c.id, c);
  const storeMap = new Map<string, Store>();
  for (const s of allStores) storeMap.set(s.id, s);

  const trimmedQ = q.trim();
  const matchedStores = trimmedQ
    ? regularStores
        .filter(
          (s) =>
            (!shamOnly || Boolean(s.shamcash_enabled)) &&
            (matchesSearch(s.name, trimmedQ) || matchesSearch(s.description, trimmedQ)),
        )
        .sort((a, b) => (isStoreOpenNow(a) === isStoreOpenNow(b) ? 0 : isStoreOpenNow(a) ? -1 : 1))
    : [];

  const matchedProducts = trimmedQ
    ? allProducts
        .filter((p) => {
          const st = storeMap.get(p.store_id);
          if (!st) return false;
          if (shamOnly && !st.shamcash_enabled) return false;
          return matchesSearch(p.name, trimmedQ) || matchesSearch(p.description, trimmedQ);
        })
        .slice(0, 30)
    : [];

  const deals = allProducts
    .filter((p) => Number(p.discount_percent ?? 0) > 0 && storeMap.has(p.store_id))
    .sort((a, b) => Number(b.discount_percent ?? 0) - Number(a.discount_percent ?? 0))
    .slice(0, 12);

  const offerStores = regularStores
    .filter((s) => Boolean(s.offer_text?.trim()) && isStoreOpenNow(s))
    .slice(0, 8);

  const openStoresNow = regularStores
    .filter((s) => isStoreOpenNow(s) && (!shamOnly || Boolean(s.shamcash_enabled)))
    .slice(0, 14);

  function openProductDetail(product: Product, store: Store) {
    const groups = parseProductOptions(product.options);
    const defaults: SelectedProductOption[] = [];
    for (const g of groups) {
      if (g.required && g.choices.length > 0) {
        defaults.push({ group: g.name, label: g.choices[0]!.label, price_delta: g.choices[0]!.price_delta });
      }
    }
    setPickedOpts(defaults);
    setOptError('');
    setSelectedProd({ product, store });
  }

  function safeAddToCart(store: Store, product: Product, options?: SelectedProductOption[]) {
    if (driverOnly || !isStoreOpenNow(store)) return;
    const groups = parseProductOptions(product.options);
    if (!options && groups.length > 0) {
      openProductDetail(product, store);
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

  function confirmStoreSwitch() {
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

  const selectedGroups = selectedProd ? parseProductOptions(selectedProd.product.options) : [];
  const selectedExtra = optionsExtraPrice(pickedOpts);
  const selectedQty =
    selectedProd && cart.storeId === selectedProd.store.id
      ? (cart.lines.find((l) => l.productId === selectedProd.product.id)?.qty ?? 0)
      : 0;

  return (
    <div className="home-wrap">
      <div className="home-search-strip">
        <div className="home-search-box">
          <span className="home-search-box__icon" aria-hidden="true">🔍</span>
          <input
            className="home-search-box__input"
            type="search"
            placeholder="ابحث عن متجر أو منتج أو خدمة"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {trimmedQ && (
            <button
              type="button"
              className="home-search-box__clear"
              onClick={() => setQ('')}
              aria-label="مسح البحث"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      <div className="page">
        {paused?.paused && (
          <div className="paused-banner" role="status">
            <strong>⏸️ {paused.message}</strong>
          </div>
        )}

        {trimmedQ ? (
          <>
            <div className="row">
              <button
                type="button"
                className={shamOnly ? 'pill-btn pill-btn--active btn-sm' : 'pill-btn btn-sm'}
                onClick={() => setShamOnly((v) => !v)}
              >
                📲 يقبل شام كاش فقط
              </button>
            </div>

            {matchedStores.length > 0 && (
              <>
                <div className="sec-title">
                  <span>المتاجر ({matchedStores.length})</span>
                </div>
                {matchedStores.map((s) => {
                  const stInfo = storeStatusInfo(s);
                  return (
                    <Link key={s.id} to={`/shop/${s.id}`} className="cust-store-card">
                      <div className="admin-store-row__main">
                        {s.image_url ? (
                          <img src={s.image_url} alt={s.name} className="cust-store-card__img" loading="lazy" decoding="async" />
                        ) : (
                          <div className="cust-store-card__placeholder">🏪</div>
                        )}
                        <div>
                          <strong className="admin-store-row__name">{s.name}</strong>
                          <div className="admin-store-row__meta">
                            توصيل {unifiedFee > 0 ? money(unifiedFee, cur) : 'مجاني'}
                            {s.shamcash_enabled ? ' · 📲 شام كاش' : ''}
                          </div>
                        </div>
                      </div>
                      <span className={stInfo.open ? 'store-pill store-pill--open' : 'store-pill store-pill--closed'}>
                        {stInfo.label}
                      </span>
                    </Link>
                  );
                })}
              </>
            )}

            {matchedProducts.length > 0 && (
              <>
                <div className="sec-title">
                  <span>المنتجات والخدمات ({matchedProducts.length})</span>
                </div>
                <div className="prod-grid-2">
                  {matchedProducts.map((p) => {
                    const st = storeMap.get(p.store_id)!;
                    const openNow = isStoreOpenNow(st);
                    const qty =
                      cart.storeId === st.id
                        ? (cart.lines.find((l) => l.productId === p.id)?.qty ?? 0)
                        : 0;
                    return (
                      <div key={p.id} className="prod-tile">
                        <button
                          type="button"
                          className="prod-tile__body"
                          onClick={() => openProductDetail(p, st)}
                        >
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="prod-tile__img" loading="lazy" decoding="async" />
                          ) : (
                            <div className="prod-tile__placeholder">
                              {st.is_direct_category ? '⚡' : productIconForCategory(st.category_id ? catMap.get(st.category_id)?.name : null, st.category_id ? catMap.get(st.category_id)?.icon : null)}
                            </div>
                          )}
                          <strong className="prod-tile__name">{p.name}</strong>
                          <span className="prod-tile__store">
                            {st.is_direct_category ? `⚡ ${st.name}` : `🏪 ${st.name}`}
                          </span>
                          <span className="prod-tile__price">
                            {p.price > 0 ? money(p.price, cur) : 'حسب الطلب'}
                          </span>
                        </button>

                        {driverOnly ? (
                          <span className="prod-tile__closed">عرض فقط</span>
                        ) : !openNow ? (
                          <span className="prod-tile__closed">مغلق</span>
                        ) : qty > 0 ? (
                          <div className="prod-tile__qty">
                            <button type="button" onClick={() => cart.setQty(p.id, qty - 1)}>−</button>
                            <span>{qty}</span>
                            <button type="button" onClick={() => safeAddToCart(st, p)}>+</button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="prod-tile__add"
                            onClick={() => safeAddToCart(st, p)}
                          >
                            + أضف
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {matchedStores.length === 0 && matchedProducts.length === 0 && (
              <div className="empty-box" style={{ textAlign: 'center' }}>
                ما في متاجر أو منتجات مطابقة للبحث «{trimmedQ}».
              </div>
            )}
          </>
        ) : (
          <>
            <AdCarousel ads={ads.data ?? []} />

            {settings?.bannerText && (
              <div className="home-welcome-banner">
                <strong>✨ أهلاً بك في اتصل نصل</strong>
                <p>{settings.bannerText}</p>
              </div>
            )}

            <div className="sec-title" style={{ marginTop: 2 }}>
              <span style={{ fontSize: 18 }}>التصنيفات الرئيسية</span>
            </div>

            {cats.loading && <Loading />}
            <ErrorBox message={cats.error} />

            <div className="cat-grid-3">
              {(cats.data ?? []).map((c) => {
                const emoji = c.icon?.trim() || categoryIcon(c.name);
                return (
                  <Link
                    key={c.id}
                    to={`/category/${c.id}`}
                    className={c.image_url ? 'cat-card-full' : 'cat-card-full cat-card-full--noimg'}
                    style={!c.image_url && c.bg_color ? { background: c.bg_color } : undefined}
                  >
                    {c.image_url ? (
                      <>
                        <div className="cat-card-full__media">
                          <img src={c.image_url} alt={c.name} className="cat-card-full__img" loading="lazy" decoding="async" />
                          <div className="cat-card-full__scrim" />
                        </div>
                        <span className="cat-card-full__label">{c.name}</span>
                      </>
                    ) : (
                      <>
                        <div className="cat-card-full__icon-area">
                          <span className="cat-card-full__emoji-circle" aria-hidden="true">
                            {emoji}
                          </span>
                        </div>
                        <span className="cat-card-full__label cat-card-full__label--solid">
                          {c.name}
                        </span>
                      </>
                    )}
                  </Link>
                );
              })}
            </div>

            {!driverOnly && (
              <Link to={session ? '/custom-delivery' : '/login'} className="custom-deliv-cta">
                <div className="custom-deliv-cta__icon" aria-hidden="true">🛵</div>
                <div className="custom-deliv-cta__body">
                  <strong>توصيل خاص / اطلب أي شيء</strong>
                  <span>أرسل غرضاً من مكان لآخر أو اطلب من أي محل غير مسجّل</span>
                </div>
                <span className="custom-deliv-cta__go">اطلب ←</span>
              </Link>
            )}

            {(deals.length > 0 || offerStores.length > 0) && (
              <>
                <div className="sec-title">
                  <span>🔥 أقوى العروض</span>
                </div>
                {deals.length > 0 && (
                  <div className="hscroll-strip">
                    {deals.map((p) => {
                      const st = storeMap.get(p.store_id)!;
                      const openNow = isStoreOpenNow(st);
                      return (
                        <div key={p.id} className="deal-card">
                          <span className="deal-card__badge">-{p.discount_percent}%</span>
                          <button
                            type="button"
                            className="deal-card__body"
                            onClick={() => openProductDetail(p, st)}
                          >
                            {p.image_url ? (
                              <img src={p.image_url} alt={p.name} className="deal-card__img" loading="lazy" decoding="async" />
                            ) : (
                              <div className="deal-card__placeholder">🏷️</div>
                            )}
                            <strong className="deal-card__name">{p.name}</strong>
                            <span className="deal-card__store">🏪 {st.name}</span>
                            <div className="deal-card__prices">
                              <strong>{money(p.price, cur)}</strong>
                              {p.original_price && <small>{money(p.original_price, cur)}</small>}
                            </div>
                          </button>
                          {!driverOnly && openNow && (
                            <button
                              type="button"
                              className="prod-tile__add"
                              onClick={() => safeAddToCart(st, p)}
                            >
                              + أضف
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {offerStores.length > 0 && (
                  <div className="hscroll-strip">
                    {offerStores.map((s) => (
                      <Link key={s.id} to={`/shop/${s.id}`} className="store-offer-chip">
                        <strong>🏷️ {s.name}</strong>
                        <span>{s.offer_text}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </>
            )}

            <div className="sec-title">
              <span>🟢 المتاجر المفتوحة الآن ({openStoresNow.length})</span>
              <button
                type="button"
                className={shamOnly ? 'pill-btn pill-btn--active btn-sm' : 'pill-btn btn-sm'}
                onClick={() => setShamOnly((v) => !v)}
              >
                📲 شام كاش
              </button>
            </div>

            {openStoresNow.length === 0 ? (
              <div className="empty-box" style={{ textAlign: 'center' }}>
                {shamOnly ? 'لا توجد متاجر مفتوحة تقبل شام كاش حالياً.' : 'لا توجد متاجر مفتوحة حالياً.'}
              </div>
            ) : (
              openStoresNow.map((s) => {
                const hrs = s.auto_schedule_enabled
                  ? formatAutoScheduleLabel(s.open_time, s.close_time) || s.working_hours
                  : s.working_hours;
                return (
                  <Link key={s.id} to={`/shop/${s.id}`} className="cust-store-card">
                    <div className="admin-store-row__main">
                      {s.image_url ? (
                        <img src={s.image_url} alt={s.name} className="cust-store-card__img" loading="lazy" decoding="async" />
                      ) : (
                        <div className="cust-store-card__placeholder">🏪</div>
                      )}
                      <div>
                        <strong className="admin-store-row__name">{s.name}</strong>
                        <div className="admin-store-row__meta">
                          توصيل {unifiedFee > 0 ? money(unifiedFee, cur) : 'مجاني'}
                          {s.shamcash_enabled ? ' · 📲 شام كاش' : ''}
                          {hrs ? ` · 🕒 ${hrs}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="store-pill store-pill--open">مفتوح</span>
                  </Link>
                );
              })
            )}
          </>
        )}
      </div>

      {selectedProd && (
        <div className="sheet-backdrop" onClick={() => setSelectedProd(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            {selectedProd.product.image_url ? (
              <img
                src={selectedProd.product.image_url}
                alt={selectedProd.product.name}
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
              <div className="prod-detail-placeholder">
                {selectedProd.store.is_direct_category ? '⚡' : productIconForCategory(selectedProd.store.category_id ? catMap.get(selectedProd.store.category_id)?.name : null, selectedProd.store.category_id ? catMap.get(selectedProd.store.category_id)?.icon : null)}
              </div>
            )}
            <div className="store-card__head">
              <strong style={{ fontSize: 18, color: 'var(--primary)' }}>
                {selectedProd.product.name}
              </strong>
              <strong style={{ fontSize: 18, color: 'var(--primary)' }}>
                {selectedProd.product.price + selectedExtra > 0
                  ? money(selectedProd.product.price + selectedExtra, cur)
                  : 'حسب الطلب'}
              </strong>
            </div>
            {!selectedProd.store.is_direct_category && (
              <Link
                to={`/shop/${selectedProd.store.id}`}
                className="auth-link"
                style={{ display: 'inline-block', marginTop: 4 }}
                onClick={() => setSelectedProd(null)}
              >
                🏪 {selectedProd.store.name}
              </Link>
            )}
            {selectedProd.product.description && (
              <p className="auth-muted" style={{ margin: '8px 0 10px', lineHeight: 1.7 }}>
                {selectedProd.product.description}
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
              {!driverOnly && isStoreOpenNow(selectedProd.store) && (
                selectedQty > 0 && selectedGroups.length === 0 ? (
                  <div className="qty">
                    <button
                      type="button"
                      onClick={() => cart.setQty(selectedProd.product.id, selectedQty - 1)}
                    >
                      −
                    </button>
                    <span>{selectedQty}</span>
                    <button
                      type="button"
                      onClick={() => safeAddToCart(selectedProd.store, selectedProd.product, pickedOpts)}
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
                      safeAddToCart(selectedProd.store, selectedProd.product, pickedOpts);
                      setSelectedProd(null);
                    }}
                  >
                    {selectedProd.product.price + selectedExtra > 0
                      ? `+ أضف إلى السلّة (${money(selectedProd.product.price + selectedExtra, cur)})`
                      : '+ اطلب الآن'}
                  </button>
                )
              )}
              <button
                type="button"
                className="pill-btn"
                onClick={() => setSelectedProd(null)}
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
          onConfirm={confirmStoreSwitch}
          onCancel={() => setPendingSwitch(null)}
        />
      )}
    </div>
  );
}
