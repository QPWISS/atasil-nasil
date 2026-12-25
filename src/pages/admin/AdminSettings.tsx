import { useEffect, useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { isSuperAdmin } from '@/lib/roles';
import { MapPicker } from '@/features/map/MapPicker';
import { useSettings } from '@/features/settings/useSettings';
import { sb } from '@/lib/api';
import { logAudit } from '@/lib/audit';
import type { LatLng } from '@/lib/geo';
import { useAction } from '@/lib/useLoad';
import { ErrorBox, Loading } from '@/components/common';

export type SettingsMode = 'all' | 'general' | 'area';

export function AdminSettings({ mode = 'all' }: { mode?: SettingsMode }) {
  const { account } = useAuth();
  const superAdmin = account ? isSuperAdmin(account.roles) : false;
  const { settings, reload } = useSettings();
  const [center, setCenter] = useState<LatLng | null>(null);
  const [radius, setRadius] = useState('');
  const [adjust, setAdjust] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [bannerText, setBannerText] = useState('');
  const [ordersPaused, setOrdersPaused] = useState(false);
  const [pauseMessage, setPauseMessage] = useState('خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.');
  const [defaultFee, setDefaultFee] = useState('');
  const [saved, setSaved] = useState(false);
  const act = useAction();

  useEffect(() => {
    if (!settings) return;
    setCenter({ lat: settings.serviceArea.lat, lng: settings.serviceArea.lng });
    setRadius(String(settings.serviceArea.radius_km));
    setAdjust(String(settings.serviceArea.gps_adjust_m));
    setWhatsapp(settings.whatsapp ?? '');
    setBannerText(settings.bannerText);
    setOrdersPaused(settings.orderingPaused.paused);
    setPauseMessage(settings.orderingPaused.message);
    setDefaultFee(String(settings.defaultDeliveryFee ?? 0));
  }, [settings]);

  if (!superAdmin) {
    return <ErrorBox message="تعديل الإعدادات العامة وأجرة التوصيل الموحّدة مخصص للمدير العام فقط." />;
  }
  if (!settings || !center) return <Loading />;

  const r = Number(radius);
  const showArea = mode === 'all' || mode === 'area';
  const showGeneral = mode === 'all' || mode === 'general';

  async function save() {
    setSaved(false);
    const ok = await act.run(async () => {
      const a = Number(adjust);
      const wa = whatsapp.replace(/\D/g, '');
      const feeNum = Number(defaultFee || '0');
      const cleanPauseMsg =
        pauseMessage.trim() || 'خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.';
      const rowsToUpsert: Array<{ key: string; value: unknown; audience: string }> = [];

      if (showArea) {
        if (!center) throw new Error('حدّد المركز على الخريطة.');
        if (!(r > 0 && r <= 3000)) throw new Error('نصف القطر لازم يكون بين 0.1 و 3000 كم.');
        if (!(a >= 20 && a <= 2000)) throw new Error('حد تعديل الدبّوس لازم يكون بين 20 و 2000 متر.');
        rowsToUpsert.push({
          key: 'service_area',
          value: { lat: center.lat, lng: center.lng, radius_km: r, gps_adjust_m: a },
          audience: 'public',
        });
      }

      if (showGeneral) {
        if (!Number.isFinite(feeNum) || feeNum < 0) throw new Error('رسوم التوصيل غير صحيحة.');
        rowsToUpsert.push(
          { key: 'contact_whatsapp', value: wa, audience: 'public' },
          { key: 'delivery_fee', value: feeNum, audience: 'public' },
          { key: 'banner_text', value: bannerText.trim(), audience: 'public' },
          {
            key: 'ordering_paused',
            value: { paused: ordersPaused, message: cleanPauseMsg },
            audience: 'public',
          },
          { key: 'currency_label', value: 'ل.س', audience: 'public' },
        );
      }

      const { error } = await sb().from('app_settings').upsert(rowsToUpsert, { onConflict: 'key' });
      if (error) throw error;

      const actorName = account?.fullName || account?.phone || 'مدير النظام';
      await logAudit({
        actorName,
        action: 'update_settings',
        entityType: 'app_settings',
        details: {
          mode,
          delivery_fee: feeNum,
          ordering_paused: ordersPaused,
          radius_km: r,
          whatsapp: wa,
        },
      });
    });
    if (ok) {
      setSaved(true);
      await reload();
    }
  }

  return (
    <section className="admin-list-card auth-form">
      {showArea && (
        <>
          <p className="auth-muted" style={{ margin: 0 }}>
            اضغط على الخريطة لتحديد مركز منطقة الخدمة. الدائرة الحمرا هي النطاق المسموح الطلب منه.
          </p>
          <MapPicker
            center={center}
            zoom={r > 200 ? 5 : r > 50 ? 8 : r > 10 ? 11 : 13}
            circle={{ center, radiusKm: r > 0 ? r : 0.1 }}
            pin={center}
            onPick={(p) => {
              setCenter(p);
              return true;
            }}
          />
          <label className="auth-label" style={{ margin: 0 }}>
            نصف القطر (كم)
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="number"
              min="0.1"
              step="0.1"
              value={radius}
              onChange={(e) => setRadius(e.target.value)}
            />
          </label>
          <label className="auth-label" style={{ margin: 0 }}>
            أقصى تعديل للدبّوس عن الـ GPS (متر)
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="number"
              min="20"
              value={adjust}
              onChange={(e) => setAdjust(e.target.value)}
            />
          </label>
        </>
      )}

      {showGeneral && (
        <>
          <div
            style={{
              background: ordersPaused ? '#fef2f2' : '#f0fdf4',
              border: `1.5px solid ${ordersPaused ? '#ef4444' : '#22c55e'}`,
              borderRadius: 14,
              padding: '12px 14px',
            }}
          >
            <label className="row" style={{ cursor: 'pointer', marginBottom: ordersPaused ? 10 : 0 }}>
              <input
                type="checkbox"
                checked={ordersPaused}
                onChange={(e) => setOrdersPaused(e.target.checked)}
              />
              <strong style={{ color: ordersPaused ? '#991b1b' : '#166534' }}>
                {ordersPaused ? '⏸️ إيقاف الطلبات مؤقتاً (مفعّل الآن)' : '▶️ استقبال الطلبات مفعّل (اضغط للإيقاف المؤقت)'}
              </strong>
            </label>
            <label className="auth-label" style={{ margin: '8px 0 0' }}>
              رسالة الإيقاف المؤقت التي تظهر للزبائن
              <input
                className="auth-input"
                style={{ background: '#fff' }}
                placeholder="خدمة التوصيل متوقفة مؤقتاً، نعود قريباً."
                value={pauseMessage}
                onChange={(e) => setPauseMessage(e.target.value)}
              />
            </label>
          </div>

          <label className="auth-label" style={{ margin: 0 }}>
            واتساب الدعم (بصيغة دولية، أرقام فقط)
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="tel"
              placeholder="963991234567"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
            />
          </label>
          <label className="auth-label" style={{ margin: 0 }}>
            أجرة التوصيل الموحّدة (تُطبّق تلقائياً على كل المتاجر) (ل.س)
            <input
              className="auth-input auth-ltr"
              style={{ background: '#f5f5dc' }}
              type="number"
              min="0"
              step="100"
              value={defaultFee}
              onChange={(e) => setDefaultFee(e.target.value)}
            />
          </label>
          <label className="auth-label" style={{ margin: 0 }}>
            نص اللافتة الرئيسية للزبائن (اختياري)
            <input
              className="auth-input"
              style={{ background: '#f5f5dc' }}
              placeholder="أهلاً بك في اتصل نصل، اطلب من متاجرك ومطاعمك المفضلة والتوصيل لعند بابك بأسرع وقت."
              value={bannerText}
              onChange={(e) => setBannerText(e.target.value)}
            />
          </label>
          <div className="auth-muted" style={{ fontSize: 12 }}>
            💱 العملة المعتمدة في التطبيق: <strong>الليرة السورية (ل.س)</strong> فقط.
          </div>
        </>
      )}

      <ErrorBox message={act.error} />
      {saved && <p className="auth-muted" style={{ margin: 0, color: '#15803d', fontWeight: 700 }}>تم الحفظ ✓</p>}
      <button
        type="button"
        className="sky-pill-btn"
        style={{ width: '100%', padding: '12px 16px', fontSize: 16 }}
        disabled={act.busy}
        onClick={() => void save()}
      >
        {act.busy ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'}
      </button>
    </section>
  );
}
