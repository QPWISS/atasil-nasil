import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { useCart } from '@/features/cart/CartContext';
import { sb, one, rows } from '@/lib/api';
import { downloadImageUrl } from '@/lib/download';
import { compressImage } from '@/lib/imageCompress';
import { playBeep, useOrdersRealtime } from '@/lib/realtime';
import { useAction, useLoad } from '@/lib/useLoad';
import { money } from '@/lib/money';
import { STATUS_LABELS, type Order, type OrderStatus, type Product, type Store } from '@/lib/types';
import { ErrorBox, Loading, OrderStepper } from '@/components/common';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

interface PaymentRow {
  order_id: string;
  method: string;
  proof_url: string | null;
  status: string;
  rejection_reason?: string | null;
}

interface RatingRow {
  order_id: string;
  rating: number;
  comment: string | null;
}

const PAY_STATUS_AR: Record<string, string> = {
  pending: 'بانتظار مراجعة الإيصال',
  approved: 'تم تأكيد الدفع ✓',
  rejected: 'تم رفض الإيصال — يرجى إعادة الدفع',
};

const STATUS_HEADLINE: Record<OrderStatus, { title: string; sub: string }> = {
  pending: { title: '⏳ تم استلام طلبك', sub: 'سيتم قبول الطلب خلال دقائق.' },
  accepted: { title: '✅ تم قبول طلبك', sub: 'المتجر بدأ بتجهيز طلبك.' },
  preparing: { title: '👨‍🍳 طلبك قيد التجهيز', sub: 'سيكون جاهزاً للتوصيل قريباً.' },
  ready: { title: '📦 طلبك جاهز', sub: 'بانتظار استلام السائق للتوصيل.' },
  on_the_way: { title: '🛵 طلبك في الطريق', sub: 'السائق استلم الطلب وفي طريقه إليك الآن!' },
  delivered: { title: '✅ تم تسليم طلبك', sub: 'نتمنى لك تجربة رائعة!' },
  cancelled: { title: '❌ تم إلغاء الطلب', sub: '' },
  rejected: { title: '❌ تم رفض الطلب', sub: '' },
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

export function OrderPage() {
  const { orderId = '' } = useParams();
  const { session } = useAuth();
  const uid = session?.user.id ?? '';
  const navigate = useNavigate();
  const cart = useCart();
  const { settings } = useSettings();
  const cur = settings?.currency ?? 'ل.س';
  const rateAct = useAction();
  const reorderAct = useAction();
  const repayAct = useAction();

  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [ratedMsg, setRatedMsg] = useState('');

  // إعادة رفع إيصال شام كاش عند الرفض
  const [repayBlob, setRepayBlob] = useState<Blob | null>(null);
  const [repayPreview, setRepayPreview] = useState('');
  const [repayCopied, setRepayCopied] = useState(false);
  const [repayMsg, setRepayMsg] = useState('');

  // تنبيه لحظي عند تغيّر حالة الطلب إلى "في الطريق" أو "تم التسليم"
  const prevStatusRef = useRef<OrderStatus | null>(null);
  const [liveAlert, setLiveAlert] = useState('');

  const q = useLoad(
    async () =>
      one<Order>(
        await sb()
          .from('orders')
          .select('*, stores(name, phone), order_items(*), order_events(*)')
          .eq('id', orderId)
          .maybeSingle(),
      ),
    [orderId],
    12000,
  );

  const payQ = useLoad(
    async () =>
      one<PaymentRow>(
        await sb().from('order_payments').select('*').eq('order_id', orderId).maybeSingle(),
      ),
    [orderId],
    12000,
  );

  const storeId = q.data?.store_id ?? '';
  const storeQ = useLoad(
    async () =>
      storeId
        ? one<Store>(
            await sb()
              .from('stores')
              .select('id, name, shamcash_enabled, shamcash_code, shamcash_qr_url')
              .eq('id', storeId)
              .maybeSingle(),
          )
        : null,
    [storeId],
  );

  const ratingQ = useLoad(
    async () =>
      one<RatingRow>(
        await sb().from('order_ratings').select('order_id, rating, comment').eq('order_id', orderId).maybeSingle(),
      ),
    [orderId],
  );

  useEffect(() => {
    if (ratingQ.data) {
      setStars(ratingQ.data.rating);
      setComment(ratingQ.data.comment ?? '');
    }
  }, [ratingQ.data]);

  useEffect(() => {
    const st = q.data?.status ?? null;
    if (!st) return;
    if (prevStatusRef.current && prevStatusRef.current !== st) {
      if (st === 'on_the_way') {
        playBeep();
        setLiveAlert('🛵 طلبك الآن في الطريق إليك!');
      } else if (st === 'delivered') {
        playBeep();
        setLiveAlert('✅ تم تسليم طلبك بنجاح!');
      }
    }
    prevStatusRef.current = st;
  }, [q.data?.status]);

  useOrdersRealtime(async () => {
    await q.reload();
    await payQ.reload();
  }, false);

  if (q.loading) return <Loading />;
  const o = q.data;
  if (!o) return <ErrorBox message={q.error ?? 'الطلب غير موجود.'} />;

  const failed = o.status === 'cancelled' || o.status === 'rejected';
  const pay = payQ.data;
  const isShamCash = pay?.method === 'shamcash';
  const discount = Number(o.discount_amount ?? 0);
  const headline = STATUS_HEADLINE[o.status] ?? { title: STATUS_LABELS[o.status], sub: '' };

  const adminWa = settings?.whatsapp || '';
  const adminWaUrl = adminWa
    ? `https://wa.me/${adminWa}?text=${encodeURIComponent(
        `مرحباً اتصل نصل، عندي استفسار بخصوص طلب #${o.order_no}`,
      )}`
    : '';

  async function onPickRepayProof(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImage(file, 900, 0.72);
    const dataUrl = await blobToDataUrl(compressed);
    setRepayBlob(compressed);
    setRepayPreview(dataUrl);
  }

  async function resubmitPayment() {
    if (!repayPreview) return;
    setRepayMsg('');
    const ok = await repayAct.run(async () => {
      let proofUrl = repayPreview;
      if (repayBlob && uid) {
        const fileName = `${uid}/${Date.now()}-repay.jpg`;
        const { error: upErr } = await sb()
          .storage.from('payment-proofs')
          .upload(fileName, repayBlob, { contentType: 'image/jpeg', upsert: false });
        if (!upErr) {
          const { data } = sb().storage.from('payment-proofs').getPublicUrl(fileName);
          if (data?.publicUrl) proofUrl = data.publicUrl;
        }
      }
      const { error } = await sb().rpc('submit_order_payment', {
        p_order_id: orderId,
        p_method: 'shamcash',
        p_proof_url: proofUrl,
      });
      if (error) throw error;
      setRepayBlob(null);
      setRepayPreview('');
      setRepayMsg('تم إرسال إشعار التحويل الجديد للمراجعة ✓');
    });
    if (ok) {
      await payQ.reload();
      await q.reload();
    }
  }

  async function reorder() {
    if (!o) return;
    await reorderAct.run(async () => {
      const items = o.order_items ?? [];
      const available = rows<Product>(
        await sb()
          .from('products')
          .select('*')
          .eq('store_id', o.store_id)
          .eq('is_available', true),
      );
      const byId = new Map(available.map((p) => [p.id, p]));
      const byName = new Map(available.map((p) => [p.name.trim(), p]));

      const lines = items
        .map((it) => {
          const prod = (it.product_id ? byId.get(it.product_id) : undefined) ?? byName.get(it.name.trim());
          if (!prod) return null;
          return { productId: prod.id, name: prod.name, price: prod.price, qty: it.qty };
        })
        .filter((x): x is { productId: string; name: string; price: number; qty: number } => x !== null);

      if (lines.length === 0) {
        throw new Error('المنتجات المطلوبة غير متوفرة حالياً في المتجر.');
      }
      cart.replaceAll({ id: o.store_id, name: o.stores?.name ?? 'متجر' }, lines);
      navigate('/cart');
    });
  }

  async function submitRating(e: FormEvent) {
    e.preventDefault();
    setRatedMsg('');
    const ok = await rateAct.run(async () => {
      const { error } = await sb().rpc('submit_order_rating', {
        p_order_id: orderId,
        p_rating: stars,
        p_comment: comment.trim() || null,
      });
      if (error) throw error;
      setRatedMsg('شكراً لتقييمك! رأيك يساعدنا نطوّر الخدمة ✓');
    });
    if (ok) await ratingQ.reload();
  }

  return (
    <div className="page">
      {liveAlert && (
        <div className="live-order-alert" role="status">
          <strong>{liveAlert}</strong>
          <button type="button" className="pill-btn" onClick={() => setLiveAlert('')}>
            حسناً
          </button>
        </div>
      )}

      {/* شريط طريقة الدفع والمجموع */}
      <div className="admin-list-card">
        <div className="store-card__head">
          <strong style={{ color: 'var(--primary)' }}>
            {isShamCash
              ? `📲 شام كاش · ${PAY_STATUS_AR[pay.status] ?? pay.status}`
              : '💵 الدفع عند الباب (كاش)'}
          </strong>
          <strong style={{ fontSize: 16, color: 'var(--primary)' }}>{money(o.total, cur)}</strong>
        </div>
      </div>

      {/* حالة رفض إيصال شام كاش: عرض السبب + إعادة الدفع ورفع إيصال جديد */}
      {isShamCash && pay.status === 'rejected' && !failed && (
        <div className="admin-list-card" style={{ border: '2px solid #dc2626', background: '#fff5f5' }}>
          <strong style={{ display: 'block', fontSize: 16, color: '#b91c1c', marginBottom: 4 }}>
            ⚠️ تم رفض إشعار التحويل
          </strong>
          <p style={{ margin: '0 0 10px', fontWeight: 700, color: '#7f1d1d' }}>
            السبب: {pay.rejection_reason || 'لم يتم تأكيد التحويل'}
          </p>
          <p className="auth-muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
            حوّل المبلغ <strong>{money(o.total, cur)}</strong> وأرفق صورة الإشعار الجديدة ليتم متابعة طلبك:
          </p>

          {storeQ.data?.shamcash_qr_url && (
            <div style={{ textAlign: 'center', marginBottom: 10 }}>
              <img
                src={storeQ.data.shamcash_qr_url}
                alt="باركود شام كاش"
                style={{
                  maxWidth: 190,
                  maxHeight: 190,
                  objectFit: 'contain',
                  borderRadius: 12,
                  background: '#fff',
                  padding: 6,
                  border: '1px solid var(--line)',
                  display: 'block',
                  margin: '0 auto 8px',
                }}
              />
              <button
                type="button"
                className="pill-btn"
                onClick={() =>
                  void downloadImageUrl(storeQ.data!.shamcash_qr_url!, `shamcash-qr-${o.order_no}.png`)
                }
              >
                ⬇️ تحميل صورة الباركود
              </button>
            </div>
          )}

          {storeQ.data?.shamcash_code && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                background: '#fff',
                borderRadius: 10,
                border: '1px solid var(--line)',
                marginBottom: 10,
              }}
            >
              <code className="auth-ltr" style={{ flex: 1, fontSize: 13, wordBreak: 'break-all', fontWeight: 700 }}>
                {storeQ.data.shamcash_code}
              </code>
              <button
                type="button"
                className="sky-pill-btn"
                onClick={() => {
                  void navigator.clipboard.writeText(storeQ.data!.shamcash_code!);
                  setRepayCopied(true);
                  window.setTimeout(() => setRepayCopied(false), 2000);
                }}
              >
                {repayCopied ? 'تم النسخ ✓' : '📋 نسخ'}
              </button>
            </div>
          )}

          <label className="auth-label" style={{ margin: 0 }}>
            رفع صورة إشعار التحويل الجديد
            <input
              className="auth-input"
              type="file"
              accept="image/*"
              onChange={(e) => void onPickRepayProof(e)}
            />
          </label>
          {repayPreview && (
            <img
              src={repayPreview}
              alt="الإشعار الجديد"
              style={{
                width: '100%',
                maxHeight: 180,
                objectFit: 'contain',
                borderRadius: 10,
                marginTop: 8,
              }}
            />
          )}
          <ErrorBox message={repayAct.error} />
          <button
            type="button"
            className="sky-pill-btn"
            style={{ width: '100%', marginTop: 10, padding: '11px 16px' }}
            disabled={!repayPreview || repayAct.busy}
            onClick={() => void resubmitPayment()}
          >
            {repayAct.busy ? 'جارٍ الإرسال…' : 'إرسال إشعار التحويل الجديد'}
          </button>
        </div>
      )}

      {repayMsg && (
        <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>
          {repayMsg}
        </p>
      )}

      {/* بطاقة حالة الطلب الحالية */}
      <div className="admin-list-card">
        <strong style={{ display: 'block', fontSize: 17, color: 'var(--primary)' }}>
          {headline.title}
        </strong>
        {(headline.sub || o.cancel_reason) && (
          <p className="auth-muted" style={{ margin: '4px 0 0', color: failed ? '#b91c1c' : undefined }}>
            {o.cancel_reason ? `السبب: ${o.cancel_reason}` : headline.sub}
          </p>
        )}
      </div>

      {/* متابعة حالة الطلب (4 خطوات أفقية) */}
      {!failed && (
        <>
          <div className="sec-title">
            <span>متابعة حالة الطلب</span>
          </div>
          <div className="admin-list-card">
            <OrderStepper status={o.status} />
          </div>
        </>
      )}

      {/* موقع التوصيل */}
      <div className="sec-title">
        <span>موقع التوصيل</span>
      </div>
      <div className="admin-list-card">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <span style={{ fontSize: 20 }}>📍</span>
          <div>
            <strong style={{ display: 'block', color: 'var(--primary)' }}>
              {o.customer_name || 'زبون'} {o.customer_phone ? `- ${o.customer_phone}` : ''}
            </strong>
            <span className="auth-muted" style={{ fontSize: 13 }}>
              {o.address_details || 'حسب الموقع المحدد على الخريطة'}
            </span>
          </div>
        </div>
      </div>

      {/* تفاصيل الطلب */}
      <div className="sec-title">
        <span>تفاصيل الطلب · #{o.order_no} ({o.stores?.name ?? 'متجر'})</span>
      </div>
      <div className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {(o.order_items ?? []).map((it) => (
          <div key={it.id} className="sum" style={{ paddingBottom: 6, borderBottom: '1px solid #eef1f5' }}>
            <span>{it.name} × {it.qty}</span>
            <strong>{money(it.price * it.qty, cur)}</strong>
          </div>
        ))}
        {o.notes && (
          <div className="auth-muted" style={{ fontSize: 13 }}>
            📝 ملاحظة للمتجر: {o.notes}
          </div>
        )}
        <div className="sum">
          <span>المجموع الفرعي</span>
          <span>{money(o.items_total, cur)}</span>
        </div>
        {discount > 0 && (
          <div className="sum" style={{ color: '#15803d', fontWeight: 700 }}>
            <span>الخصم {o.promo_code ? `(${o.promo_code})` : ''}</span>
            <span>− {money(discount, cur)}</span>
          </div>
        )}
        <div className="sum">
          <span>رسوم التوصيل</span>
          <span>{o.delivery_fee > 0 ? money(o.delivery_fee, cur) : 'مجاني'}</span>
        </div>
        <div className="sum sum--total" style={{ fontSize: 17, color: 'var(--primary)' }}>
          <span>المجموع الكلي</span>
          <strong>{money(o.total, cur)}</strong>
        </div>
      </div>

      {isShamCash && pay.proof_url && (
        <div className="admin-list-card">
          <strong style={{ display: 'block', color: 'var(--primary)', marginBottom: 4 }}>
            💳 إثبات دفع شام كاش
          </strong>
          <span className="auth-muted" style={{ fontSize: 13 }}>
            {PAY_STATUS_AR[pay.status] ?? pay.status}
          </span>
          <img
            src={pay.proof_url}
            alt="إثبات التحويل"
            style={{
              width: '100%',
              maxHeight: 200,
              objectFit: 'contain',
              borderRadius: 12,
              marginTop: 8,
              border: '1px solid var(--line)',
            }}
          />
        </div>
      )}

      <div className="row">
        <button
          type="button"
          className="sky-pill-btn"
          style={{ flex: 1, padding: '11px 16px' }}
          disabled={reorderAct.busy}
          onClick={() => void reorder()}
        >
          {reorderAct.busy ? 'جارٍ تجهيز السلّة…' : '🔁 إعادة الطلب'}
        </button>

      </div>

      {o.status === 'pending' && (
        <p className="auth-muted" style={{ textAlign: 'center', fontSize: 12.5, margin: 0 }}>
          لأي تعديل أو استفسار بخصوص الطلب، يرجى التواصل مع الإدارة عبر واتساب أدناه.
        </p>
      )}

      {/* زر واتساب الإدارة مع رقم الطلب تلقائياً */}
      {adminWaUrl && (
        <a
          className="pill-btn"
          style={{ display: 'block', textAlign: 'center', textDecoration: 'none', padding: '11px 16px' }}
          href={adminWaUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          💬 واتساب الإدارة (استفسار عن طلب #{o.order_no})
        </a>
      )}

      <ErrorBox message={reorderAct.error} />

      {o.status === 'delivered' && (
        <form
          onSubmit={(e) => void submitRating(e)}
          className="admin-list-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <strong style={{ color: 'var(--primary)' }}>
            ⭐ {ratingQ.data ? 'تقييمك لهذا الطلب' : 'قيّم تجربتك مع الطلب'}
          </strong>
          <div className="row" style={{ gap: 6 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={n <= stars ? 'sky-pill-btn' : 'pill-btn'}
                style={{ minWidth: 42, padding: '6px 10px' }}
                onClick={() => setStars(n)}
                aria-label={`${n} نجوم`}
              >
                {n <= stars ? '★' : '☆'}
              </button>
            ))}
          </div>
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            placeholder="ملاحظة عن الطلب أو التوصيل (اختياري)…"
            maxLength={300}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <ErrorBox message={rateAct.error} />
          {ratedMsg && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>{ratedMsg}</p>}
          <button type="submit" className="sky-pill-btn" disabled={rateAct.busy}>
            {rateAct.busy ? 'جارٍ الحفظ…' : ratingQ.data ? 'تحديث التقييم' : 'إرسال التقييم'}
          </button>
        </form>
      )}
    </div>
  );
}
