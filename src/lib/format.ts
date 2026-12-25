export type Currency = 'SYP';

/** تحويل الوقت من 24 ساعة إلى 12 ساعة بالعربية: 21:00:00 ← 9:00 م */
export function formatTime12(value: string | null | undefined): string {
  if (!value) return '';
  const parts = value.split(':');
  const h24 = Number(parts[0]);
  if (!Number.isInteger(h24) || h24 < 0 || h24 > 23) return '';
  const mm = (parts[1] ?? '00').padStart(2, '0').slice(0, 2);
  const suffix = h24 >= 12 ? 'م' : 'ص';
  return `${h24 % 12 || 12}:${mm} ${suffix}`;
}

/**
 * تنسيق المبالغ بالليرة السورية فقط (ل.س).
 */
export function formatMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return safe.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ل.س';
}

function toAsciiDigits(s: string): string {
  return s
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** توحيد الرقم إلى الصيغة المحلية: +963991517366 ← 0991517366 (ويقبل الأرقام العربية). */
export function normalizePhone(input: string): string {
  let d = toAsciiDigits(input ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('963')) d = '0' + d.slice(3);
  return d;
}

export function isValidPhone(normalized: string): boolean {
  return /^[0-9]{9,15}$/.test(normalized);
}

/** صيغة E.164 المطلوبة من Supabase Phone Auth. */
export function phoneToE164(input: string): string {
  const n = normalizePhone(input);
  return '+' + (n.startsWith('0') ? '963' + n.slice(1) : n);
}
