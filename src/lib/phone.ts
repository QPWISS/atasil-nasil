/** دومين الإيميل الداخلي (الزبون ما بيشوفه أبداً). غيّره من هون فقط. */
export const AUTH_EMAIL_DOMAIN = 'atasil.app';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** يوحّد الرقم السوري للصيغة المحلية 09XXXXXXXX، أو يرجّع null إذا غير صالح. */
export function normalizePhone(input: string): string | null {
  let s = input
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/\D/g, '');
  if (s.startsWith('00')) s = s.slice(2);
  if (s.startsWith('963')) s = s.slice(3);
  if (s.startsWith('0')) s = s.slice(1);
  return /^9\d{8}$/.test(s) ? `0${s}` : null;
}

/** الإيميل الداخلي المشتق من الرقم الموحّد. */
export function phoneToEmail(localPhone: string): string {
  return `${localPhone}@${AUTH_EMAIL_DOMAIN}`;
}
