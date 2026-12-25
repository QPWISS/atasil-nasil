import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/api';

export interface ServiceArea {
  lat: number;
  lng: number;
  radius_km: number;
  gps_adjust_m: number;
}

export interface ShamCashSettings {
  enabled: boolean;
  code: string;
  accountName: string;
  qrUrl: string | null;
}

export interface OrderingPausedSettings {
  paused: boolean;
  message: string;
}

export interface Settings {
  serviceArea: ServiceArea;
  currency: string;
  whatsapp: string | null;
  defaultDeliveryFee: number;
  bannerText: string;
  shamcash: ShamCashSettings;
  orderingPaused: OrderingPausedSettings;
}

const CACHE_KEY = 'atasil_settings_v14';
const CACHE_TTL_MS = 60_000;

let memSettings: Settings | null = null;
let memFetchedAt = 0;
let inflight: Promise<Settings> | null = null;
const subscribers = new Set<(s: Settings) => void>();

function num(v: unknown, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

function readSessionCache(): Settings | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; data: Settings };
    if (!parsed?.data || Date.now() - parsed.ts > 5 * 60_000) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache(data: Settings) {
  memSettings = data;
  memFetchedAt = Date.now();
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: memFetchedAt, data }));
  } catch {
    /* تجاهل امتلاء sessionStorage */
  }
  for (const fn of subscribers) fn(data);
}

async function fetchSettingsFresh(): Promise<Settings> {
  if (inflight) return inflight;
  inflight = (async () => {
    const res = await sb().from('app_settings').select('key, value');
    if (res.error) throw res.error;
    const map = new Map<string, unknown>();
    for (const r of (res.data ?? []) as Array<{ key: string; value: unknown }>) {
      map.set(r.key, r.value);
    }
    const a = (map.get('service_area') ?? {}) as Record<string, unknown>;
    const wa = map.get('contact_whatsapp');
    const deliv = map.get('delivery_fee');
    const banner = map.get('banner_text');
    const sc = (map.get('shamcash') ?? {}) as Record<string, unknown>;
    const op = (map.get('ordering_paused') ?? {}) as Record<string, unknown>;
    const parsed: Settings = {
      serviceArea: {
        lat: num(a.lat, 36.4867),
        lng: num(a.lng, 37.045),
        radius_km: num(a.radius_km, 15),
        gps_adjust_m: num(a.gps_adjust_m, 150),
      },
      currency: 'ل.س',
      whatsapp: typeof wa === 'string' && wa ? wa : null,
      defaultDeliveryFee: num(deliv, 0),
      bannerText: typeof banner === 'string' ? banner : '',
      shamcash: {
        enabled: sc.enabled !== false,
        code: typeof sc.code === 'string' ? sc.code : '',
        accountName: typeof sc.account_name === 'string' ? sc.account_name : '',
        qrUrl: typeof sc.qr_url === 'string' && sc.qr_url ? sc.qr_url : null,
      },
      orderingPaused: {
        paused: op.paused === true,
        message:
          typeof op.message === 'string' && op.message.trim()
            ? op.message.trim()
            : 'خدمة التوصيل متوقفة مؤقتاً، نعود قريباً.',
      },
    };
    writeCache(parsed);
    return parsed;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(() => memSettings ?? readSessionCache());
  const [loading, setLoading] = useState<boolean>(() => !memSettings && !readSessionCache());

  const reload = useCallback(async () => {
    try {
      const next = await fetchSettingsFresh();
      setSettings(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const onUpdate = (next: Settings) => {
      setSettings(next);
      setLoading(false);
    };
    subscribers.add(onUpdate);

    const stale = !memSettings || Date.now() - memFetchedAt > CACHE_TTL_MS;
    if (stale) {
      void fetchSettingsFresh()
        .then(onUpdate)
        .catch(() => setLoading(false));
    } else {
      setLoading(false);
    }

    return () => {
      subscribers.delete(onUpdate);
    };
  }, []);

  return { settings, loading, reload };
}
