import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPicker } from '@/features/map/MapPicker';
import { useAuth } from '@/features/auth/AuthContext';
import { useSettings } from '@/features/settings/useSettings';
import { sb, rows } from '@/lib/api';
import { distanceM, viewLink, type LatLng } from '@/lib/geo';
import { useAction, useLoad } from '@/lib/useLoad';
import type { Address } from '@/lib/types';
import { ErrorBox, Loading } from '@/components/common';
import '@/styles/auth.css';
import '@/styles/commerce.css';
import '@/styles/mare-ui.css';

type Mode = 'gps' | 'manual';

function zoomFor(radiusKm: number): number {
  if (radiusKm > 200) return 5;
  if (radiusKm > 50) return 8;
  if (radiusKm > 10) return 11;
  return 13;
}

function AddressForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const { session } = useAuth();
  const { settings } = useSettings();
  const [pin, setPin] = useState<LatLng | null>(null);
  const [gps, setGps] = useState<LatLng | null>(null);
  const [mode, setMode] = useState<Mode>('manual');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  const save = useAction();

  if (!settings) return <Loading />;
  const area = settings.serviceArea;
  const areaCenter: LatLng = { lat: area.lat, lng: area.lng };

  function inArea(p: LatLng): boolean {
    return distanceM(p, areaCenter) <= area.radius_km * 1000;
  }

  function onPick(p: LatLng): boolean {
    if (!inArea(p)) {
      setError('هذا الموقع خارج منطقة الخدمة.');
      return false;
    }
    if (mode === 'gps' && gps && distanceM(p, gps) > area.gps_adjust_m) {
      // إذا أبعد الدبّوس عن الـ GPS يتحول تلقائياً لتحديد يدوي بسلاسة
      setMode('manual');
      setGps(null);
    }
    setPin(p);
    setError(null);
    return true;
  }

  function locate() {
    if (!navigator.geolocation) {
      setError('جهازك لا يدعم تحديد الموقع.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const p: LatLng = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!inArea(p)) {
          setError('موقعك الحالي خارج منطقة الخدمة.');
          return;
        }
        setGps(p);
        setPin(p);
        setMode('gps');
        setFocusKey((k) => k + 1);
      },
      () => {
        setLocating(false);
        setError('تعذّر تحديد موقعك. يمكنك الضغط مباشرة على الخريطة أو كتابة عنوانك.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function submit() {
    if (!session) return;
    const written = details.trim();
    const targetPin = pin ?? (written ? areaCenter : null);
    if (!targetPin) {
      setError('حدّد موقعك على الخريطة أو اكتب عنوانك.');
      return;
    }
    const useGps = mode === 'gps' && gps !== null && pin !== null;
    const ok = await save.run(async () => {
      const { error: e } = await sb()
        .from('customer_addresses')
        .insert({
          customer_id: session.user.id,
          lat: targetPin.lat,
          lng: targetPin.lng,
          details: written || null,
          source: useGps ? 'gps' : 'manual',
          gps_lat: useGps && gps ? gps.lat : null,
          gps_lng: useGps && gps ? gps.lng : null,
        });
      if (e) throw e;
    });
    if (ok) onSaved();
  }

  return (
    <div className="page">
      <div className="store-detail-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" className="sq-icon-btn" onClick={onCancel} aria-label="رجوع">
            →
          </button>
          <h2 className="section-top-bar__title">📍 إضافة عنوان</h2>
        </div>
      </div>

      <section className="admin-list-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <button
          type="button"
          className="sky-pill-btn"
          style={{ width: '100%', padding: '11px 16px' }}
          onClick={locate}
          disabled={locating}
        >
          {locating ? 'جارٍ التحديد…' : '📍 تحديد موقعي الحالي (GPS)'}
        </button>

        <p className="auth-muted" style={{ margin: 0, fontSize: 13 }}>
          أو اضغط مباشرة على موقعك على الخريطة لتثبيت الدبّوس:
        </p>

        <MapPicker
          center={areaCenter}
          zoom={zoomFor(area.radius_km)}
          circle={{ center: areaCenter, radiusKm: area.radius_km }}
          pin={pin}
          onPick={onPick}
          focusKey={focusKey}
        />

        <label className="auth-label" style={{ margin: 0 }}>
          كتابة العنوان (اختياري)
          <input
            className="auth-input"
            style={{ background: '#f5f5dc' }}
            type="text"
            placeholder="مثال: الحي الشمالي، قرب الجامع الكبير، الطابق الثاني"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </label>

        <ErrorBox message={error ?? save.error} />

        <div className="row">
          <button
            type="button"
            className="sky-pill-btn"
            style={{ flex: 1, padding: '12px 16px', fontSize: 15 }}
            disabled={(!pin && !details.trim()) || save.busy}
            onClick={() => void submit()}
          >
            {save.busy ? 'جارٍ الحفظ…' : 'حفظ العنوان'}
          </button>
          <button type="button" className="pill-btn" onClick={onCancel}>
            إلغاء
          </button>
        </div>
      </section>
    </div>
  );
}

export function AddressesPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const uid = session?.user.id ?? '';
  const [adding, setAdding] = useState(false);
  const del = useAction();

  const list = useLoad(
    async () =>
      rows<Address>(
        await sb()
          .from('customer_addresses')
          .select('*')
          .eq('customer_id', uid)
          .order('created_at', { ascending: false }),
      ),
    [uid],
  );

  async function remove(id: string) {
    if (!window.confirm('حذف هذا العنوان؟')) return;
    const ok = await del.run(async () => {
      const { error } = await sb().from('customer_addresses').delete().eq('id', id);
      if (error) throw error;
    });
    if (ok) await list.reload();
  }

  if (adding) {
    return (
      <AddressForm
        onSaved={() => {
          setAdding(false);
          void list.reload();
        }}
        onCancel={() => setAdding(false)}
      />
    );
  }

  return (
    <div className="page">
      <div className="store-detail-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="sq-icon-btn"
            onClick={() => navigate('/account')}
            aria-label="رجوع"
          >
            →
          </button>
          <h1 className="section-top-bar__title">📍 العنوان</h1>
        </div>
      </div>

      <button
        type="button"
        className="sky-pill-btn"
        style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
        onClick={() => setAdding(true)}
      >
        + إضافة عنوان على الخريطة أو كتابةً
      </button>

      {list.loading && <Loading />}
      <ErrorBox message={list.error ?? del.error} />

      {(list.data ?? []).map((a) => (
        <div key={a.id} className="admin-list-card">
          <div className="store-card__head">
            <div>
              <strong style={{ color: 'var(--primary)' }}>
                {a.details || 'الموقع المحدد على الخريطة'}
              </strong>{' '}
              <span className={a.source === 'gps' ? 'badge badge--ready' : 'badge badge--pending'}>
                {a.source === 'gps' ? 'GPS' : 'خريطة / كتابة'}
              </span>
              <div style={{ marginTop: 4 }}>
                <a className="auth-link" href={viewLink(a)} target="_blank" rel="noopener noreferrer">
                  🗺️ عرض على الخريطة
                </a>
              </div>
            </div>
            <button
              type="button"
              className="danger-outline-btn"
              onClick={() => void remove(a.id)}
            >
              حذف
            </button>
          </div>
        </div>
      ))}

      {!list.loading && (list.data ?? []).length === 0 && (
        <div className="empty-box" style={{ textAlign: 'center' }}>
          ما عندك عنوان محفوظ بعد. اضغط «+ إضافة عنوان» لتحديد موقعك.
        </div>
      )}
    </div>
  );
}
