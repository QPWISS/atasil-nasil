import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { useCart } from '@/features/cart/CartContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows, one } from '@/lib/api';
import { downloadImageUrl } from '@/lib/download';
import { isNetworkError, reportNetworkFailure, useNetworkStatus } from '@/lib/network';
import { distanceM } from '@/lib/geo';
import { useAction, useLoad } from '@/lib/useLoad';
import { hasRole, isAdmin } from '@/lib/roles';
import { compressImage } from '@/lib/imageCompress';
import { money } from '@/lib/money';
import { cartNotePlaceholderForCategory } from '@/lib/categoryMeta';
import {
  clearCartOptions,
  formatSelectedOptions,
  optionsExtraPrice,
  useCartOptions,
} from '@/lib/cartOptions';
import type { Address, Category, Store } from '@/lib/types';
import { ErrorBox } from '@/components/common';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

interface PromoResult {
  valid: boolean;
  code?: string;
  discount_type?: 'percent' | 'fixed';
  discount_value?: number;
  discount_amount?: number;
  message?: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

export function CartPage() {
  const cart = useCart();
  const cartOptsMap = useCartOptions();
  const { session, account } = useAuth();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const uid = session?.user.id ?? '';
  const roles = account?.roles ?? [];
  const driverOnly = !isAdmin(roles) && hasRole(roles, 'driver');

  const [addrId, setAddrId] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [storeNotes, setStoreNotes] = useState('');
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [gpsOkMsg, setGpsOkMsg] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'shamcash'>('cash');
  const [proofBlob, setProofBlob] = useState<Blob | null>(null);
  const [proofPreview, setProofPreview] = useState<string>('');
  const [proofError, setProofError] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const [showNotes, setShowNotes] = useState(false);
  const [showPromo, setShowPromo] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discount: number;
    label: string;
  } | null>(null);
  const [promoMsg, setPromoMsg] = useState('');
  const promoAct = useAction();
  const order = useAction();
  const submittingRef = useRef(false);
  const { offline } = useNetworkStatus();
  const [netDropWarning, setNetDropWarning] = useState(false);
  const [recentDupOrder, setRecentDupOrder] = useState<{ orderNo: number; mins: number } | null>(null);

  // مفتاح عدم تكرار ثابت لمحتويات السلة الحالية (يمنع تكرار الطلب إذا تقطّع النت)
  const cartFingerprint = `${cart.storeId ?? ''}|${cart.lines.map((l) => `${l.productId}:${l.qty}`).join(',')}`;
  const orderKeyRef = useRef<{ fp: string; key: string }>({ fp: '', key: '' });
  if (orderKeyRef.current.fp !== cartFingerprint) {
    const rnd =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    orderKeyRef.current = { fp: cartFingerprint, key: rnd };
  }

  const store = useLoad(
    async () =>
      cart.storeId
        ? one<Store>(await sb().from('stores').select('*').eq('id', cart.storeId).maybeSingle())
        : null,
    [cart.storeId],
  );

  const storeCatId = store.data?.category_id ?? null;
  const catQ = useLoad(
    async () =>
      storeCatId
        ? one<Category>(await sb().from('categories').select('*').eq('id', storeCatId).maybeSingle())
        : null,
    [storeCatId],
  );

  const addrs = useLoad(
    async () =>
      uid
        ? rows<Address>(
            await sb()
              .from('customer_addresses')
              .select('*')
              .eq('customer_id', uid)
              .order('created_at', { ascending: false }),
          )
        : [],
    [uid],
  );

  useEffect(() => {
    if (appliedPromo) {
      setAppliedPromo(null);
      setPromoMsg('تغيّرت السلّة، اضغط «تطبيق» لإعادة حساب الخصم.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.subtotal]);

  if (driverOnly) {
    return (
      <div className="page">
        <section className="admin-list-card">
          <h1 className="auth-title">وضع القراءة فقط للسائق</h1>
          <p className="auth-muted">
            حساب السائق مخصص لتوصيل الطلبات وتصفّح المتاجر والأسعار للقراءة فقط دون إنشاء طلبات.
          </p>
          <div className="row">
            <Link className="auth-btn" to="/driver">
              لوحة الطلبات
            </Link>
            <Link className="auth-btn auth-btn--ghost" to="/">
              تصفّح المتاجر
            </Link>
          </div>
        </section>
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <div className="page">
        <h1 className="section-top-bar__title">سلّتي</h1>
        <section className="admin-list-card" style={{ textAlign: 'center', padding: '24px 16px' }}>
          <div style={{ fontSize: 44, marginBottom: 8 }}>🛒</div>
          <p className="auth-muted" style={{ margin: '0 0 14px' }}>السلّة فاضية حالياً.</p>
          <Link className="sky-pill-btn" style={{ display: 'inline-block', textDecoration: 'none' }} to="/">
            تصفّح المتاجر
          </Link>
        </section>
      </div>
    );
  }

  const unifiedFee = settings?.defaultDeliveryFee ?? 0;
  const fee = unifiedFee;
  const optionsExtraTotal = cart.lines.reduce(
    (sum, l) => sum + optionsExtraPrice(cartOptsMap[l.productId]) * l.qty,
    0,
  );
  const effectiveSubtotal = cart.subtotal + optionsExtraTotal;
  const discount = appliedPromo ? Math.min(effectiveSubtotal, appliedPromo.discount) : 0;
  const total = Math.max(0, effectiveSubtotal - discount + fee);
  const list = addrs.data ?? [];
  const chosen = addrId || list[0]?.id || '';
  const paused = settings?.orderingPaused;

  // شام كاش خاص بالمتجر فقط (بدون إظهار اسم صاحب الحساب)
  const st = store.data;
  const storeShamCode = st?.shamcash_code?.trim() || '';
  const storeShamQr = st?.shamcash_qr_url?.trim() || null;
  const shamcashAvailable = Boolean(st?.shamcash_enabled && (storeShamCode || storeShamQr));

  async function updateMyGps() {
    if (!session || !settings) return;
    if (!navigator.geolocation) {
      setGpsError('جهازك لا يدعم تحديد الموقع.');
      return;
    }
    setLocating(true);
    setGpsError('');
    setGpsOkMsg('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const area = settings.serviceArea;
          if (distanceM({ lat, lng }, { lat: area.lat, lng: area.lng }) > area.radius_km * 1000) {
            setGpsError('موقعك الحالي خارج منطقة الخدمة.');
            return;
          }
          const existingGps = list.find((a) => a.source === 'gps');
          if (existingGps) {
            const { error } = await sb()
              .from('customer_addresses')
              .update({
                lat,
                lng,
                gps_lat: lat,
                gps_lng: lng,
                details: locationNote.trim() || existingGps.details || 'موقعي الحالي (GPS)',
              })
              .eq('id', existingGps.id);
            if (error) {
          if (isNetworkError(error)) {
            setNetDropWarning(true);
            reportNetworkFailure();
          }
          throw error;
        }
            setAddrId(existingGps.id);
          } else {
            const { data, error } = await sb()
              .from('customer_addresses')
              .insert({
                customer_id: uid,
                lat,
                lng,
                gps_lat: lat,
                gps_lng: lng,
                source: 'gps',
                details: locationNote.trim() || 'موقعي الحالي (GPS)',
              })
              .select('id')
              .single();
            if (error) {
          if (isNetworkError(error)) {
            setNetDropWarning(true);
            reportNetworkFailure();
          }
          throw error;
        }
            if (data && typeof (data as { id?: string }).id === 'string') {
              setAddrId((data as { id: string }).id);
            }
          }
          await addrs.reload();
          setGpsOkMsg('تم تحديث موقعك الحالي بنجاح ✓');
        } catch (err) {
          setGpsError(err instanceof Error ? err.message : 'تعذّر حفظ الموقع.');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setGpsError('تعذّر تحديد موقعك. فعّل الـ GPS أو حدّد عنوانك على الخريطة.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function onPickProof(e: ChangeEvent<HTMLInputElement>) {
    setProofError('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 900, 0.72);
      const dataUrl = await blobToDataUrl(compressed);
      setProofBlob(compressed);
      setProofPreview(dataUrl);
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'تعذّر معالجة الصورة.');
    }
  }

  async function copyShamCash() {
    if (!storeShamCode) return;
    try {
      await navigator.clipboard.writeText(storeShamCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function applyPromo() {
    const clean = promoInput.trim().toUpperCase();
    if (!clean) return;
    setPromoMsg('');
    await promoAct.run(async () => {
      const { data, error } = await sb().rpc('validate_promo_code', {
        p_code: clean,
        p_subtotal: effectiveSubtotal,
      });
      if (error) throw error;
      const res = data as PromoResult | null;
      if (!res || !res.valid) {
        setAppliedPromo(null);
        throw new Error(res?.message || 'كود الخصم غير صالح.');
      }
      const amt = Number(res.discount_amount ?? 0);
      const lbl =
        res.discount_type === 'percent'
          ? `خصم ${res.discount_value}%`
          : `خصم ${money(Number(res.discount_value ?? 0), cur)}`;
      setAppliedPromo({ code: res.code ?? clean, discount: amt, label: lbl });
      setPromoMsg(`تم تطبيق الكود بنجاح (${lbl}) ✓`);
    });
  }

  async function uploadProofOrFallback(): Promise<string> {
    if (proofBlob && uid) {
      const fileName = `${uid}/${Date.now()}.jpg`;
      const { error: upErr } = await sb()
        .storage.from('payment-proofs')
        .upload(fileName, proofBlob, { contentType: 'image/jpeg', upsert: false });
      if (!upErr) {
        const { data } = sb().storage.from('payment-proofs').getPublicUrl(fileName);
        if (data?.publicUrl) return data.publicUrl;
      }
    }
    return proofPreview;
  }

  async function place(forceDuplicate = false) {
    if (submittingRef.current || order.busy) return;
    if (!forceDuplicate && session && cart.storeId) {
      try {
        const fiveMinsAgo = new Date(Date.now() - 5 * 60_000).toISOString();
        const recentRes = await sb()
          .from('orders')
          .select('order_no, created_at')
          .eq('customer_id', uid)
          .eq('store_id', cart.storeId)
          .gte('created_at', fiveMinsAgo)
          .order('created_at', { ascending: false })
          .limit(1);
        const rec = (recentRes.data ?? [])[0] as { order_no: number; created_at: string } | undefined;
        if (rec) {
          const mins = Math.max(1, Math.round((Date.now() - new Date(rec.created_at).getTime()) / 60000));
          setRecentDupOrder({ orderNo: rec.order_no, mins });
          return;
        }
      } catch {
        /* تجاهل */
      }
    }
    setRecentDupOrder(null);
    if (!session) {
      navigate('/login');
      return;
    }
    if (offline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      reportNetworkFailure();
      setProofError('📡 لا يوجد اتصال بالإنترنت — لا يمكن إرسال الطلب الآن. انتظر عودة الشبكة.');
      return;
    }
    if (paused?.paused) {
      setProofError(paused.message);
      return;
    }
    if (!chosen) {
      setGpsError('يرجى تحديد موقع التوصيل أولاً (بالـ GPS أو من الخريطة).');
      return;
    }
    const useSham = shamcashAvailable && paymentMethod === 'shamcash';
    if (useSham && !proofPreview) {
      setProofError('يرجى إرفاق صورة إشعار تحويل شام كاش أولاً.');
      return;
    }
    setProofError('');
    setGpsError('');
    setNetDropWarning(false);
    submittingRef.current = true;
    let newId = '';
    try {
      const ok = await order.run(async () => {
        const { data, error } = await sb().rpc('place_order', {
          p_store: cart.storeId,
          p_address: chosen,
          p_items: cart.lines.map((l) => ({
            product_id: l.productId,
            qty: l.qty,
            options: (cartOptsMap[l.productId] ?? []).map((o) => ({ group: o.group, label: o.label })),
          })),
          p_notes: storeNotes.trim() || null,
          p_location_note: locationNote.trim() || null,
          p_client_key: orderKeyRef.current.key,
        });
        if (error) {
          if (isNetworkError(error)) {
            setNetDropWarning(true);
            reportNetworkFailure();
          }
          throw error;
        }
        newId = String(data);

        if (appliedPromo) {
          const { error: promoErr } = await sb().rpc('apply_order_promo', {
            p_order_id: newId,
            p_code: appliedPromo.code,
          });
          if (promoErr) throw promoErr;
        }

        const proofUrl = useSham ? await uploadProofOrFallback() : null;
        const { error: payErr } = await sb().rpc('submit_order_payment', {
          p_order_id: newId,
          p_method: useSham ? 'shamcash' : 'cash',
          p_proof_url: proofUrl,
        });
        if (payErr) throw payErr;
      });
      if (ok) {
        orderKeyRef.current = { fp: '', key: '' };
        clearCartOptions();
        cart.clear();
        navigate(`/orders/${newId}`, { replace: true });
      }
    } finally {
      submittingRef.current = false;
    }
  }

  const notePlaceholder = cartNotePlaceholderForCategory(catQ.data?.name);

  return (
    <div className="page cart-page">
      {paused?.paused && (
        <div className="paused-banner" role="alert">
          <strong>⏸️ {paused.message}</strong>
        </div>
      )}

      {/* ===== البطاقة 1: الطلب (المتجر + الأصناف + ملاحظة اختيارية) ===== */}
      <section className="cart-card">
        <div className="cart-card__head">
          <div className="cart-card__store">
            <strong className="cart-card__store-name">{cart.storeName}</strong>
            {catQ.data?.name && (
              <span className="cart-cat-chip">{catQ.data.name}</span>
            )}
          </div>
          <button
            type="button"
            className="cart-clear-btn"
            onClick={() => {
              clearCartOptions();
              cart.clear();
            }}
          >
            🗑️ تفريغ
          </button>
        </div>

        <div className="cart-lines-list">
          {cart.lines.map((l) => {
            const lineOpts = cartOptsMap[l.productId] ?? [];
            const unitWithOpts = l.price + optionsExtraPrice(lineOpts);
            const optsText = formatSelectedOptions(lineOpts);
            return (
              <div key={l.productId} className="cart-line-row">
                <div style={{ minWidth: 0 }}>
                  <strong className="cart-line-row__name">{l.name}</strong>
                  {optsText && (
                    <div className="cart-line-row__opts">
                      {optsText}
                    </div>
                  )}
                  <span className="cart-line-row__price">
                    {unitWithOpts > 0 ? money(unitWithOpts * l.qty, cur) : 'حسب الطلب'}
                  </span>
                </div>
                <div className="qty-pill">
                  <button type="button" onClick={() => cart.setQty(l.productId, l.qty + 1)} aria-label="زيادة">
                    +
                  </button>
                  <span>{l.qty}</span>
                  <button type="button" onClick={() => cart.setQty(l.productId, l.qty - 1)} aria-label="إنقاص">
                    −
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {session && (
          <div className="cart-card-sub">
            <button
              type="button"
              className="cart-collapse-btn"
              onClick={() => setShowNotes((v) => !v)}
            >
              <span>
                📝 {storeNotes.trim() ? 'تعديل ملاحظة المتجر' : 'إضافة ملاحظة للمتجر (اختياري)'}
              </span>
              <span className="cart-collapse-btn__chev">{showNotes ? '▲' : '＋'}</span>
            </button>

            {(showNotes || Boolean(storeNotes.trim())) && (
              <textarea
                className="cart-soft-input"
                rows={2}
                maxLength={300}
                placeholder={notePlaceholder}
                value={storeNotes}
                onChange={(e) => setStoreNotes(e.target.value)}
                style={{ marginTop: 8 }}
              />
            )}
          </div>
        )}
      </section>

      {/* ===== البطاقة 2: التوصيل والدفع (موحدة ومختصرة) ===== */}
      {session && (
        <section className="cart-card">
          {/* قسم الموقع */}
          <div className="cart-sec">
            <div className="store-card__head">
              <strong className="cart-sec__title">📍 موقع التوصيل</strong>
              <span className={chosen ? 'store-pill store-pill--open' : 'store-pill store-pill--closed'}>
                {chosen ? 'محدد ✓' : 'غير محدد'}
              </span>
            </div>

            {list.length > 0 && (
              <select
                className="cart-soft-input"
                value={chosen}
                onChange={(e) => setAddrId(e.target.value)}
              >
                {list.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.details || 'الموقع المحدد على الخريطة'} {a.source === 'manual' ? '(يدوي)' : '(GPS)'}
                  </option>
                ))}
              </select>
            )}

            <div className="cart-loc-actions">
              <button
                type="button"
                className="cart-loc-btn"
                disabled={locating}
                onClick={() => void updateMyGps()}
              >
                {locating ? 'جارٍ التحديد…' : '📍 موقعي الآن (GPS)'}
              </button>
              <Link className="cart-loc-btn" to="/addresses">
                🗺️ الخريطة
              </Link>
            </div>

            <input
              className="cart-soft-input"
              type="text"
              maxLength={300}
              placeholder="وصف إضافي للسائق (اختياري: بناء، طابق، علامة قريبة)"
              value={locationNote}
              onChange={(e) => setLocationNote(e.target.value)}
            />

            {gpsOkMsg && (
              <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700, fontSize: 12.5 }}>
                {gpsOkMsg}
              </p>
            )}
            <ErrorBox message={gpsError} />
          </div>

          <hr className="cart-card-divider" />

          {/* قسم الدفع */}
          <div className="cart-sec">
            {!shamcashAvailable ? (
              <div className="cart-pay-inline">
                <span className="cart-sec__title">طريقة الدفع</span>
                <span className="cart-pay-inline__val">💵 كاش عند الاستلام</span>
              </div>
            ) : (
              <>
                <strong className="cart-sec__title">طريقة الدفع</strong>
                <div className="cart-pay-seg" role="radiogroup" aria-label="طريقة الدفع">
                  <button
                    type="button"
                    className={paymentMethod === 'cash' ? 'cart-pay-seg__btn cart-pay-seg__btn--on' : 'cart-pay-seg__btn'}
                    onClick={() => {
                      setPaymentMethod('cash');
                      setProofError('');
                    }}
                  >
                    💵 كاش عند الباب
                  </button>
                  <button
                    type="button"
                    className={paymentMethod === 'shamcash' ? 'cart-pay-seg__btn cart-pay-seg__btn--on' : 'cart-pay-seg__btn'}
                    onClick={() => setPaymentMethod('shamcash')}
                  >
                    📲 شام كاش
                  </button>
                </div>

                {paymentMethod === 'shamcash' && (
                  <div className="cart-sham-panel">
                    <strong className="ad-card__title" style={{ fontSize: 14.5 }}>
                      📲 التحويل عبر شام كاش
                    </strong>
                    <p className="ad-card__sub" style={{ fontSize: 13 }}>
                      حوّل المبلغ الكلي <strong>{money(total, cur)}</strong> (يشمل أجرة التوصيل) ثم أرفق صورة الإشعار.
                    </p>

                    {storeShamQr && (
                      <div style={{ textAlign: 'center', marginTop: 8 }}>
                        <img
                          src={storeShamQr}
                          alt="باركود شام كاش"
                          style={{
                            maxWidth: 190,
                            maxHeight: 190,
                            objectFit: 'contain',
                            borderRadius: 12,
                            border: '1px solid var(--line)',
                            background: '#fff',
                            padding: 6,
                            display: 'block',
                            margin: '0 auto 8px',
                          }}
                        />
                        <button
                          type="button"
                          className="pill-btn btn-sm"
                          onClick={() => void downloadImageUrl(storeShamQr, `shamcash-qr-${st?.id ?? 'store'}.png`)}
                        >
                          ⬇️ تحميل الباركود
                        </button>
                      </div>
                    )}

                    {storeShamCode && (
                      <div style={{ marginTop: 8 }}>
                        <small className="auth-muted" style={{ display: 'block', marginBottom: 4 }}>
                          كود التحويل (انسخه والصقه في شام كاش):
                        </small>
                        <div className="cart-sham-code-row">
                          <code className="auth-ltr" style={{ flex: 1, fontSize: 13, wordBreak: 'break-all', fontWeight: 700 }}>
                            {storeShamCode}
                          </code>
                          <button type="button" className="sky-pill-btn btn-sm" onClick={() => void copyShamCash()}>
                            {copied ? 'تم ✓' : '📋 نسخ'}
                          </button>
                        </div>
                      </div>
                    )}

                    <label className="auth-label" style={{ marginTop: 8 }}>
                      صورة إشعار التحويل
                      <input
                        className="cart-soft-input"
                        type="file"
                        accept="image/*"
                        onChange={(e) => void onPickProof(e)}
                      />
                    </label>
                    {proofPreview && (
                      <img
                        src={proofPreview}
                        alt="إشعار التحويل"
                        style={{
                          width: '100%',
                          maxHeight: 180,
                          objectFit: 'contain',
                          borderRadius: 10,
                          marginTop: 6,
                          border: '1px solid var(--line)',
                        }}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {/* ===== البطاقة 3: الفاتورة وكود الخصم ===== */}
      <section className="cart-card">
        <button
          type="button"
          className="cart-collapse-btn"
          onClick={() => setShowPromo((v) => !v)}
        >
          <span>🏷️ هل لديك كود خصم؟ {appliedPromo ? `(${appliedPromo.code})` : ''}</span>
          <span className="cart-collapse-btn__chev">{showPromo ? '▲' : '▼'}</span>
        </button>

        {showPromo && (
          <div style={{ marginTop: 10 }}>
            <div className="row">
              <input
                className="cart-soft-input auth-ltr"
                style={{ flex: 1, textTransform: 'uppercase' }}
                placeholder="مثال: SAVE10"
                value={promoInput}
                disabled={Boolean(appliedPromo) || promoAct.busy}
                onChange={(e) => setPromoInput(e.target.value)}
              />
              {appliedPromo ? (
                <button
                  type="button"
                  className="pill-btn btn-sm"
                  onClick={() => {
                    setAppliedPromo(null);
                    setPromoInput('');
                    setPromoMsg('');
                  }}
                >
                  إزالة
                </button>
              ) : (
                <button
                  type="button"
                  className="sky-pill-btn btn-sm"
                  disabled={promoAct.busy || !promoInput.trim()}
                  onClick={() => void applyPromo()}
                >
                  {promoAct.busy ? '…' : 'تطبيق'}
                </button>
              )}
            </div>
            <ErrorBox message={promoAct.error} />
            {promoMsg && <p className="auth-muted" style={{ margin: '6px 0 0', fontSize: 12.5 }}>{promoMsg}</p>}
          </div>
        )}

        <hr className="cart-card-divider" />

        <div className="cart-summary-rows">
          <div className="sum">
            <span>المجموع الفرعي</span>
            <strong>{money(effectiveSubtotal, cur)}</strong>
          </div>
          {discount > 0 && (
            <div className="sum" style={{ color: '#15803d', fontWeight: 700 }}>
              <span>الخصم ({appliedPromo?.code})</span>
              <span>− {money(discount, cur)}</span>
            </div>
          )}
          <div className="sum">
            <span>رسوم التوصيل (موحّدة)</span>
            <strong>{fee > 0 ? money(fee, cur) : 'مجاني'}</strong>
          </div>
          <div className="sum sum--total cart-summary-total">
            <span>المجموع الكلي</span>
            <strong>{money(total, cur)}</strong>
          </div>
        </div>
      </section>

      {offline && (
        <div className="paused-banner" role="alert">
          <strong>📡 لا يوجد اتصال بالإنترنت</strong>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            تم تعطيل زر إرسال الطلب مؤقتاً حتى يعود الإنترنت لضمان عدم حدوث خطأ أو تكرار.
          </div>
        </div>
      )}

      {netDropWarning && (
        <div className="paused-banner" role="alert">
          <strong>⚠️ انقطع الاتصال أثناء إرسال الطلب</strong>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            يرجى التحقق من صفحة «طلباتي» فور عودة الإنترنت للتأكد إن كان الطلب قد وصل قبل المحاولة مرة أخرى.
          </div>
          <Link
            to="/orders"
            className="pill-btn btn-sm"
            style={{ display: 'inline-block', marginTop: 8, textDecoration: 'none' }}
          >
            🧾 فتح صفحة طلباتي
          </Link>
        </div>
      )}

      <ErrorBox message={proofError || order.error} />

      {!session ? (
        <Link className="cart-checkout-btn" to="/login">
          سجّل الدخول لإتمام الطلب
        </Link>
      ) : (
        <button
          type="button"
          className="cart-checkout-btn"
          disabled={order.busy || offline || Boolean(paused?.paused)}
          onClick={() => void place()}
        >
          {offline
            ? '📡 لا يوجد اتصال بالإنترنت'
            : order.busy
              ? 'جارٍ إرسال الطلب…'
              : paused?.paused
                ? 'الطلبات متوقفة مؤقتاً'
                : `إتمام الطلب · ${money(total, cur)}`}
        </button>
      )}

      {recentDupOrder && (
        <div className="sheet-backdrop" onClick={() => setRecentDupOrder(null)}>
          <div className="sheet-panel sheet-panel--sand" onClick={(e) => e.stopPropagation()}>
            <h3 className="auth-title" style={{ margin: '0 0 8px' }}>
              ⚠️ لديك طلب حديث من نفس المتجر!
            </h3>
            <p className="auth-muted" style={{ margin: '0 0 14px', fontSize: 14, lineHeight: 1.65 }}>
              لقد أرسلت طلباً (#{recentDupOrder.orderNo}) من <strong>«{cart.storeName}»</strong> قبل حوالي{' '}
              <strong>{recentDupOrder.mins} دقيقة</strong>. هل تريد فعلاً إرسال طلب إضافي جديد أم الاكتفاء بالطلب السابق؟
            </p>
            <div className="row">
              <button
                type="button"
                className="sky-pill-btn"
                style={{ flex: 1, padding: '11px 14px' }}
                disabled={order.busy}
                onClick={() => void place(true)}
              >
                نعم، أرسل طلباً جديداً
              </button>
              <Link
                to="/orders"
                className="pill-btn"
                style={{ flex: 1, padding: '11px 14px', textAlign: 'center', textDecoration: 'none' }}
              >
                عرض طلباتي
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
