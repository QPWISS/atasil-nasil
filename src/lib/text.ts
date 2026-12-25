/** توحيد الحروف العربية لتحسين البحث (الهمزات، التاء المربوطة، الألف المقصورة، التشكيل). */
export function normalizeArabic(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

export function matchesSearch(haystack: string | null | undefined, query: string): boolean {
  const q = normalizeArabic(query);
  if (!q) return true;
  return normalizeArabic(haystack ?? '').includes(q);
}
