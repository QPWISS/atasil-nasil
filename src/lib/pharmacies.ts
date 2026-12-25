import { sb } from '@/lib/api';

export interface DutyPharmacyView {
  id: string;
  name: string;
  phone: string;
  address: string;
  duty_hours: string;
}

interface JoinedPharmacy {
  id: string;
  name: string;
  phone: string;
  address: string;
  duty_hours: string | null;
}

interface ScheduleJoinRow {
  id: string;
  duty_hours: string | null;
  pharmacies: JoinedPharmacy | JoinedPharmacy[] | null;
}

export function localTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseIso: string, offset: number): string {
  const parts = baseIso.split('-').map(Number);
  const dt = new Date(parts[0] ?? 2026, (parts[1] ?? 1) - 1, (parts[2] ?? 1) + offset);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const WEEKDAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function formatDutyDateAr(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3) return isoDate;
  const dt = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  if (Number.isNaN(dt.getTime())) return isoDate;
  const dayName = WEEKDAYS_AR[dt.getDay()] ?? '';
  const monthName = MONTHS_AR[dt.getMonth()] ?? '';
  return `${dayName}، ${dt.getDate()} ${monthName}`;
}

/** يجلب صيدليات المناوبة لليوم من جدول المناوبة أولاً، وإن لم يوجد يعتمد الصيدليات المحددة كمناوبة. */
export async function fetchTodayDutyPharmacies(): Promise<DutyPharmacyView[]> {
  const today = localTodayIso();
  try {
    const schedRes = await sb()
      .from('pharmacy_schedules')
      .select('id, duty_hours, pharmacies(id, name, phone, address, duty_hours)')
      .eq('duty_date', today)
      .order('created_at', { ascending: true });

    if (!schedRes.error && Array.isArray(schedRes.data) && schedRes.data.length > 0) {
      const mapped: DutyPharmacyView[] = [];
      const rowsData = schedRes.data as unknown as ScheduleJoinRow[];
      for (const raw of rowsData) {
        const p = Array.isArray(raw.pharmacies) ? raw.pharmacies[0] : raw.pharmacies;
        if (!p) continue;
        mapped.push({
          id: p.id,
          name: p.name,
          phone: p.phone || '',
          address: p.address || '',
          duty_hours: raw.duty_hours || p.duty_hours || '9:30 م - 3:30 ص',
        });
      }
      if (mapped.length > 0) return mapped;
    }
  } catch {
    /* في حال لم يُنشأ جدول المناوبة بعد نعود للقائمة المباشرة */
  }

  const fallbackRes = await sb()
    .from('pharmacies')
    .select('id, name, phone, address, duty_hours')
    .eq('is_active', true)
    .eq('is_on_duty', true)
    .order('sort', { ascending: true })
    .order('name');

  if (fallbackRes.error || !Array.isArray(fallbackRes.data)) return [];
  return (fallbackRes.data as unknown as Array<{
    id: string;
    name: string;
    phone: string;
    address: string;
    duty_hours?: string | null;
  }>).map((p) => ({
    id: p.id,
    name: p.name,
    phone: p.phone || '',
    address: p.address || '',
    duty_hours: p.duty_hours || '9:30 م - 3:30 ص',
  }));
}
