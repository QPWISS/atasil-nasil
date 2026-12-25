import type { Store } from '@/lib/types';

type ScheduleStore = Pick<Store, 'is_open' | 'auto_schedule_enabled' | 'open_time' | 'close_time'>;

function parseMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function isWithinAutoSchedule(
  autoEnabled: boolean | undefined,
  openTime: string | null | undefined,
  closeTime: string | null | undefined,
  now = new Date(),
): boolean {
  if (!autoEnabled) return true;
  const openMin = parseMinutes(openTime);
  const closeMin = parseMinutes(closeTime);
  if (openMin === null || closeMin === null || openMin === closeMin) return true;

  const curMin = now.getHours() * 60 + now.getMinutes();
  if (openMin < closeMin) {
    return curMin >= openMin && curMin < closeMin;
  }
  // دوام ليلي يعبر منتصف الليل (مثال: 18:00 - 02:00)
  return curMin >= openMin || curMin < closeMin;
}

/** هل المتجر مفتوح فعلياً الآن (مع احترام الإغلاق اليدوي الطارئ والجدول التلقائي) */
export function isStoreOpenNow(store: ScheduleStore): boolean {
  if (!store.is_open) return false;
  return isWithinAutoSchedule(store.auto_schedule_enabled, store.open_time, store.close_time);
}

export function formatTimeAr(hhmm: string | null | undefined): string {
  const mins = parseMinutes(hhmm);
  if (mins === null) return '';
  let h = Math.floor(mins / 60);
  const m = String(mins % 60).padStart(2, '0');
  const period = h >= 12 ? 'م' : 'ص';
  h = h % 12 || 12;
  return `${h}:${m} ${period}`;
}

export function formatAutoScheduleLabel(
  openTime: string | null | undefined,
  closeTime: string | null | undefined,
): string {
  const a = formatTimeAr(openTime);
  const b = formatTimeAr(closeTime);
  if (!a || !b) return '';
  return `${a} - ${b}`;
}

export function storeStatusInfo(store: ScheduleStore): { open: boolean; label: string } {
  if (!store.is_open) {
    return { open: false, label: 'مغلق' };
  }
  if (store.auto_schedule_enabled && !isWithinAutoSchedule(true, store.open_time, store.close_time)) {
    return { open: false, label: 'خارج الدوام' };
  }
  return { open: true, label: 'مفتوح' };
}
