import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { sb, rows } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import { compressImage } from '@/lib/imageCompress';
import { isSuperAdmin } from '@/lib/roles';
import { useAction, useLoad } from '@/lib/useLoad';
import type { Store } from '@/lib/types';
import { AdCarousel } from '@/components/AdCarousel';
import { ErrorBox, Loading } from '@/components/common';

interface AdRow {
  id: string;
  title: string;
  subtitle: string;
  image_url: string | null;
  link_url: string | null;
  store_id: string | null;
  is_active: boolean;
  sort: number;
}

export function AdminAds() {
  const { account } = useAuth();
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const actorName = account?.fullName || account?.phone || 'المدير العام';

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [storeId, setStoreId] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState('');
  const act = useAction();

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const q = useLoad(
    async () =>
      rows<AdRow>(
        await sb().from('ads').select('*').order('sort').order('created_at', { ascending: false }),
      ),
    [],
  );

  const storesQ = useLoad(
    async () =>
      rows<Pick<Store, 'id' | 'name'>>(
        await sb().from('stores').select('id, name').eq('is_active', true).order('name'),
      ),
    [],
  );

  if (!superAdmin) {
    return (
      <div className="page">
        <ErrorBox message="إدارة لوحة الإعلانات والبانرات مخصصة للمدير العام فقط." />
      </div>
    );
  }

  const storesList = storesQ.data ?? [];
  const storeNameMap = new Map(storesList.map((s) => [s.id, s.name]));
  const activeAds = (q.data ?? []).filter((a) => a.is_active);

  async function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      await act.run(async () => {
        const compressed = await compressImage(file, 1080, 0.8);
        const fileName = `ad-banner-${Date.now()}.jpg`;
        const { error: upErr } = await sb()
          .storage.from('app-assets')
          .upload(fileName, compressed, { contentType: 'image/jpeg', upsert: true });
        if (upErr) throw upErr;
        const { data } = sb().storage.from('app-assets').getPublicUrl(fileName);
        setImageUrl(data.publicUrl);
        setToast('تم رفع صورة الإعلان ✓');
      });
    } finally {
      setUploading(false);
    }
  }

  async function addAd(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(async () => {
      if (!imageUrl.trim() && !title.trim()) {
        throw new Error('أضف صورة إعلان أو اكتب عنوان الإعلان على الأقل.');
      }
      const { error } = await sb().from('ads').insert({
        title: title.trim(),
        subtitle: subtitle.trim(),
        image_url: imageUrl.trim() || null,
        store_id: storeId || null,
        link_url: storeId ? null : linkUrl.trim() || null,
        sort: Number(sortOrder) || 0,
        is_active: true,
      });
      if (error) throw error;
      await logAudit({
        actorName,
        action: 'create_ad',
        entityType: 'ads',
        details: { title: title.trim(), has_image: Boolean(imageUrl), store_id: storeId || null },
      });
    });
    if (ok) {
      setTitle('');
      setSubtitle('');
      setStoreId('');
      setLinkUrl('');
      setImageUrl('');
      setSortOrder('0');
      setToast('تم نشر الإعلان في اللوحة الرئيسية ✅');
      await q.reload();
    }
  }

  async function toggleActive(ad: AdRow) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('ads')
        .update({ is_active: !ad.is_active })
        .eq('id', ad.id);
      if (error) throw error;
    });
    if (ok) {
      setToast(ad.is_active ? 'تم إخفاء الإعلان' : 'تم تفعيل الإعلان ✓');
      await q.reload();
    }
  }

  async function moveSort(ad: AdRow, delta: number) {
    const ok = await act.run(async () => {
      const { error } = await sb()
        .from('ads')
        .update({ sort: (ad.sort || 0) + delta })
        .eq('id', ad.id);
      if (error) throw error;
    });
    if (ok) await q.reload();
  }

  async function removeAd(ad: AdRow) {
    if (!window.confirm('حذف هذا الإعلان نهائياً؟')) return;
    const ok = await act.run(async () => {
      const { error } = await sb().from('ads').delete().eq('id', ad.id);
      if (error) throw error;
    });
    if (ok) {
      setToast('تم حذف الإعلان');
      await q.reload();
    }
  }

  return (
    <div className="page">
      {activeAds.length > 0 && (
        <div>
          <div className="sec-title" style={{ marginTop: 0 }}>
            <span>👁️ معاينة لوحة الإعلانات الحالية ({activeAds.length})</span>
          </div>
          <AdCarousel ads={activeAds} />
        </div>
      )}

      <form className="admin-list-card auth-form" onSubmit={(e) => void addAd(e)}>
        <strong style={{ fontSize: 16, color: 'var(--primary)' }}>
          ➕ إضافة إعلان جديد (صورة أو عرض متجر أو نص)
        </strong>
        <p className="auth-muted" style={{ margin: 0, fontSize: 12.5 }}>
          تظهر الإعلانات في أعلى الصفحة الرئيسية للزبون مع إمكانية التقليب بينها بالسحب.
        </p>

        <label className="auth-label" style={{ margin: 0 }}>
          صورة البانر (اختياري — يُفضّل أبعاد أفقية مثل 16:7)
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            type="file"
            accept="image/*"
            disabled={uploading || act.busy}
            onChange={(e) => void onPickImage(e)}
          />
        </label>

        {imageUrl && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <img
              src={imageUrl}
              alt="معاينة البانر"
              style={{ width: '100%', aspectRatio: '16 / 7', objectFit: 'cover', borderRadius: 14 }}
            />
            <button
              type="button"
              className="danger-outline-btn btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setImageUrl('')}
            >
              إزالة الصورة
            </button>
          </div>
        )}

        <input
          className="auth-input"
          style={{ background: '#f5f5dc' }}
          placeholder="عنوان الإعلان (اختياري عند رفع صورة جاهزة)"
          maxLength={100}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <input
          className="auth-input"
          style={{ background: '#f5f5dc' }}
          placeholder="وصف مختصر للعرض (اختياري)"
          maxLength={180}
          value={subtitle}
          onChange={(e) => setSubtitle(e.target.value)}
        />

        <label className="auth-label" style={{ margin: 0 }}>
          ربط بمتجر (عند الضغط يفتح صفحة المتجر مباشرة)
          <select
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            value={storeId}
            onChange={(e) => setStoreId(e.target.value)}
          >
            <option value="">بدون ربط بمتجر</option>
            {storesList.map((s) => (
              <option key={s.id} value={s.id}>
                🏪 {s.name}
              </option>
            ))}
          </select>
        </label>

        {!storeId && (
          <input
            className="auth-input auth-ltr"
            style={{ background: '#f5f5dc' }}
            placeholder="أو رابط خارجي اختياري (https://...)"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
          />
        )}

        <label className="auth-label" style={{ margin: 0 }}>
          الترتيب (الأصغر يظهر أولاً)
          <input
            className="auth-input auth-ltr"
            style={{ background: '#f5f5dc' }}
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
          />
        </label>

        <ErrorBox message={act.error} />

        <button
          type="submit"
          className="sky-pill-btn"
          style={{ width: '100%', padding: '12px 16px', fontSize: 15.5 }}
          disabled={act.busy || uploading}
        >
          {uploading ? 'جارٍ رفع الصورة…' : act.busy ? 'جارٍ النشر…' : 'نشر الإعلان'}
        </button>
      </form>

      <div className="sec-title">
        <span>كل الإعلانات ({(q.data ?? []).length})</span>
      </div>

      {q.loading && <Loading />}
      <ErrorBox message={q.error} />

      {(q.data ?? []).length === 0 && !q.loading ? (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          لا توجد إعلانات مضافة بعد.
        </div>
      ) : (
        (q.data ?? []).map((ad) => (
          <div key={ad.id} className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="store-card__head">
              <strong style={{ color: 'var(--primary)' }}>
                {ad.title || 'إعلان مصوّر'}
              </strong>
              <span className={ad.is_active ? 'badge badge--delivered' : 'badge'}>
                {ad.is_active ? 'مفعّل' : 'مخفي'}
              </span>
            </div>

            {ad.image_url && (
              <img
                src={ad.image_url}
                alt={ad.title || 'إعلان'}
                style={{ width: '100%', aspectRatio: '16 / 7', objectFit: 'cover', borderRadius: 12 }}
                loading="lazy"
              />
            )}

            {ad.subtitle && <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>{ad.subtitle}</p>}

            <small className="auth-muted">
              {ad.store_id ? `🏪 مرتبط بمتجر: ${storeNameMap.get(ad.store_id) ?? 'متجر'}` : ad.link_url ? `🔗 ${ad.link_url}` : 'بدون رابط'}
              {' · '}الترتيب: {ad.sort}
            </small>

            <div className="row">
              <button type="button" className="pill-btn btn-sm" disabled={act.busy} onClick={() => void toggleActive(ad)}>
                {ad.is_active ? 'إخفاء' : 'تفعيل'}
              </button>
              <button type="button" className="pill-btn btn-sm" disabled={act.busy} onClick={() => void moveSort(ad, -1)}>
                ↑ تقديم
              </button>
              <button type="button" className="pill-btn btn-sm" disabled={act.busy} onClick={() => void moveSort(ad, 1)}>
                ↓ تأخير
              </button>
              <button
                type="button"
                className="danger-outline-btn btn-sm"
                style={{ marginInlineStart: 'auto' }}
                disabled={act.busy}
                onClick={() => void removeAd(ad)}
              >
                🗑️ حذف
              </button>
            </div>
          </div>
        ))
      )}

      {toast && <div className="mare-toast" role="status">{toast}</div>}
    </div>
  );
}
