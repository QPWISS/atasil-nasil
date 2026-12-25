import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { sb } from '@/lib/api';
import { compressImage } from '@/lib/imageCompress';
import { useAction } from '@/lib/useLoad';
import type { Store } from '@/lib/types';
import { ErrorBox } from '@/components/common';

export function StoreShamCash({
  store,
  onSaved,
}: {
  store: Store;
  onSaved: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(Boolean(store.shamcash_enabled));
  const [code, setCode] = useState(store.shamcash_code ?? '');
  const [qrUrl, setQrUrl] = useState(store.shamcash_qr_url ?? '');
  const [savedMsg, setSavedMsg] = useState('');
  const act = useAction();

  useEffect(() => {
    setEnabled(Boolean(store.shamcash_enabled));
    setCode(store.shamcash_code ?? '');
    setQrUrl(store.shamcash_qr_url ?? '');
  }, [store.id, store.shamcash_enabled, store.shamcash_code, store.shamcash_qr_url]);

  async function onUploadQr(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSavedMsg('');
    await act.run(async () => {
      const compressed = await compressImage(file, 700, 0.85);
      const fileName = `shamcash-${store.id}-${Date.now()}.jpg`;
      const { error: upErr } = await sb().storage.from('products').upload(fileName, compressed, {
        contentType: 'image/jpeg',
        upsert: true,
      });
      if (upErr) throw upErr;
      const { data } = sb().storage.from('products').getPublicUrl(fileName);
      setQrUrl(data.publicUrl);
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSavedMsg('');
    const ok = await act.run(async () => {
      const { error } = await sb().rpc('update_store_shamcash', {
        p_store_id: store.id,
        p_enabled: enabled,
        p_code: code.trim() || null,
        p_qr_url: qrUrl.trim() || null,
      });
      if (error) throw error;
      setSavedMsg('تم حفظ إعدادات شام كاش للمتجر بنجاح ✓');
    });
    if (ok) await onSaved();
  }

  return (
    <form className="admin-list-card auth-form" onSubmit={(e) => void save(e)}>
      <strong style={{ fontSize: 16, color: 'var(--primary)' }}>📲 إعدادات شام كاش للمتجر</strong>
      <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
        أضف كود التحويل وصورة الباركود لمتجرك. سيظهر للزبون الباركود (مع زر تحميل) والكود (مع زر نسخ) بدون إظهار اسم الحساب.
      </p>

      <label className="row" style={{ cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <strong>تفعيل الدفع عبر شام كاش لهذا المتجر</strong>
      </label>

      <label className="auth-label" style={{ margin: 0 }}>
        كود التحويل (الأرقام والحروف)
        <input
          className="auth-input auth-ltr"
          style={{ background: '#f5f5dc' }}
          placeholder="مثال: 9f8a7b6c5d4e..."
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>

      <label className="auth-label" style={{ margin: 0 }}>
        صورة الباركود (QR)
        <input
          className="auth-input"
          type="file"
          accept="image/*"
          onChange={(e) => void onUploadQr(e)}
        />
      </label>

      {qrUrl && (
        <div style={{ textAlign: 'center' }}>
          <img
            src={qrUrl}
            alt="باركود شام كاش"
            style={{
              maxWidth: 180,
              maxHeight: 180,
              objectFit: 'contain',
              borderRadius: 12,
              border: '1px solid var(--line)',
              padding: 6,
              background: '#fff',
            }}
          />
          <div>
            <button
              type="button"
              className="danger-outline-btn"
              style={{ marginTop: 6 }}
              onClick={() => setQrUrl('')}
            >
              إزالة الصورة
            </button>
          </div>
        </div>
      )}

      <ErrorBox message={act.error} />
      {savedMsg && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>{savedMsg}</p>}

      <button type="submit" className="sky-pill-btn" style={{ padding: '11px 16px' }} disabled={act.busy}>
        {act.busy ? 'جارٍ الحفظ…' : 'حفظ إعدادات شام كاش'}
      </button>
    </form>
  );
}
