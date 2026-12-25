export interface ColorSwatch {
  label: string;
  hex: string;
  light?: boolean;
}

export const FASHION_COLORS: ColorSwatch[] = [
  { label: 'أسود', hex: '#111827' },
  { label: 'أبيض', hex: '#FFFFFF', light: true },
  { label: 'كحلي', hex: '#003366' },
  { label: 'أزرق', hex: '#2563EB' },
  { label: 'سماوي', hex: '#38BDF8' },
  { label: 'رمادي', hex: '#6B7280' },
  { label: 'بيج', hex: '#E5DEC4', light: true },
  { label: 'بني', hex: '#78350F' },
  { label: 'أحمر', hex: '#DC2626' },
  { label: 'خمري', hex: '#7F1D1D' },
  { label: 'أخضر', hex: '#16A34A' },
  { label: 'زيتي', hex: '#4D7C0F' },
  { label: 'زهري', hex: '#EC4899' },
  { label: 'بنفسجي', hex: '#7C3AED' },
  { label: 'أصفر', hex: '#EAB308', light: true },
  { label: 'برتقالي', hex: '#F97316' },
];

export const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
export const SHOE_SIZES = ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45'];

function normAr(s: string | null | undefined): string {
  return (s ?? '')
    .trim()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

export function isFashionCategory(name: string | null | undefined): boolean {
  const n = normAr(name);
  return (
    n.includes('البسه') ||
    n.includes('ملابس') ||
    n.includes('احذيه') ||
    n.includes('حذاء') ||
    n.includes('ازياء') ||
    n.includes('بوتيك') ||
    n.includes('موضه')
  );
}

export function categoryIcon(name: string | null | undefined): string {
  const n = normAr(name);
  if (!n) return '🏪';
  if (isFashionCategory(n)) return '👕';
  if (n.includes('مطعم') || n.includes('مطاعم') || n.includes('اكل') || n.includes('طعام')) return '🍔';
  if (n.includes('صيدل') || n.includes('دواء')) return '💊';
  if (n.includes('سوبر') || n.includes('ماركت') || n.includes('بقال') || n.includes('غذائ')) return '🛒';
  if (n.includes('خضار') || n.includes('فواكه')) return '🥬';
  if (n.includes('حلو') || n.includes('كيك') || n.includes('معجن')) return '🍰';
  if (n.includes('قهوه') || n.includes('كافيه') || n.includes('مشروب')) return '☕';
  if (n.includes('لحم') || n.includes('لحوم') || n.includes('فروج') || n.includes('دجاج') || n.includes('دواجن')) return '🍗';
  if (n.includes('مخبز') || n.includes('خبز') || n.includes('فرن')) return '🥖';
  if (n.includes('غاز') || n.includes('محروق')) return '⛽';
  if (n.includes('مكتب') || n.includes('قرطاس')) return '📚';
  if (n.includes('منزل') || n.includes('ادوات')) return '🏠';
  if (n.includes('هدايا') || n.includes('هديه')) return '🎁';
  if (n.includes('فواتير') || n.includes('خدمات')) return '💳';
  return '🏪';
}

export function productIconForCategory(
  catName: string | null | undefined,
  explicitIcon?: string | null,
): string {
  if (explicitIcon && explicitIcon.trim()) return explicitIcon.trim();
  const n = normAr(catName);
  if (!n) return '🛍️';
  return categoryIcon(catName);
}

export function cartNotePlaceholderForCategory(catName: string | null | undefined): string {
  const n = normAr(catName);
  if (isFashionCategory(n)) return 'مثال: ملاحظة على القياس أو القماش أو بديل مناسب…';
  if (n.includes('مطعم') || n.includes('مطاعم') || n.includes('اكل')) return 'مثال: بدون ثوم، زيادة مخلل، خبز إضافي…';
  if (n.includes('لحم') || n.includes('لحوم') || n.includes('دواجن')) return 'مثال: تقطيع ناعم، بدون جلد، مفروم…';
  if (n.includes('حلو') || n.includes('معجن')) return 'مثال: بدون قطر، تغليف هدية، حشوة إضافية…';
  if (n.includes('صيدل') || n.includes('دواء')) return 'مثال: عيار الدواء، بديل مكافئ عند عدم التوفر…';
  if (n.includes('خضار') || n.includes('فواكه')) return 'مثال: حبات متوسطة، طازج، مستوى النضج…';
  if (n.includes('مكتب') || n.includes('قرطاس')) return 'مثال: نوع الدفتر، عدد الصفحات، لون الحبر…';
  if (n.includes('غاز') || n.includes('محروق')) return 'مثال: تبديل جرة، الطابق أو مكان التسليم…';
  if (n.includes('هدايا')) return 'مثال: العبارة على البطاقة، لون التغليف…';
  if (n.includes('فواتير') || n.includes('خدمات')) return 'مثال: رقم العداد أو رقم الهاتف المطلوب تعبئته…';
  if (n.includes('منزل') || n.includes('ادوات')) return 'مثال: اللون المفضّل أو ملاحظة على التغليف…';
  return 'أضف أي ملاحظة خاصة بطلبك (اختياري)…';
}

export function isColorGroupName(groupName: string | null | undefined): boolean {
  const n = normAr(groupName);
  return n.includes('لون') || n.includes('الوان') || n.includes('color');
}

export function findColorSwatch(label: string): ColorSwatch | null {
  const clean = normAr(label);
  for (const sw of FASHION_COLORS) {
    if (normAr(sw.label) === clean) return sw;
  }
  // مطابقة جزئية للأسماء المركّبة مثل "أزرق غامق" أو "أخضر فاتح"
  for (const sw of FASHION_COLORS) {
    if (clean.includes(normAr(sw.label))) return sw;
  }
  return null;
}
