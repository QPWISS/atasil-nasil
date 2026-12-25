import { getSupabase } from '@/lib/supabase';
import { isNetworkError, reportNetworkFailure } from '@/lib/network';
import type { OrderStatus } from '@/lib/types';

export function sb() {
  return getSupabase();
}

const ERRORS: Record<string, string> = {
  out_of_store_area: 'هذا الموقع خارج نطاق توصيل المتجر.',
  not_authenticated: 'سجّل الدخول أولاً.',
  account_blocked: 'هذا الحساب موقوف.',
  store_not_found: 'المتجر غير متاح.',
  store_closed: 'المتجر مغلق حالياً أو خارج ساعات الدوام.',
  address_required: 'اختر عنوان التوصيل.',
  empty_cart: 'السلة فارغة.',
  cart_too_large: 'السلة كبيرة جداً.',
  too_many_pending: 'عندك 3 طلبات بانتظار الموافقة. انتظر حتى تُعالج.',
  too_many_cancelled: 'ألغيت طلبات كثيرة اليوم. تواصل مع الدعم.',
  too_fast_order: 'أرسلت طلباً قبل لحظات. انتظر قليلاً قبل إرسال طلب جديد.',
  invalid_quantity: 'كمية غير صحيحة.',
  invalid_qty: 'كمية غير صحيحة.',
  product_unavailable: 'منتج غير متوفر. حدّث السلة.',
  below_min_order: 'قيمة الطلب أقل من الحد الأدنى للمتجر.',
  min_order_not_met: 'قيمة الطلب أقل من الحد الأدنى للمتجر.',
  out_of_service_area: 'هذا الموقع خارج منطقة الخدمة.',
  pin_too_far_from_gps: 'الدبّوس بعيد جداً عن موقعك الحالي.',
  gps_required: 'موقع الـ GPS مطلوب.',
  too_many_addresses: 'وصلت للحد الأقصى من العناوين (5). احذف عنواناً أولاً.',
  service_area_not_set: 'منطقة الخدمة غير مضبوطة.',
  invalid_coordinates: 'إحداثيات غير صحيحة.',
  not_allowed: 'غير مسموح.',
  order_not_found: 'الطلب غير موجود.',
  user_not_found: 'ما لقينا مستخدم بهذا الرقم.',
};

export function errMsg(e: unknown): string {
  if (isNetworkError(e) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    reportNetworkFailure();
    return 'انقطع الاتصال بالإنترنت. تحقق من الشبكة وحاول مرة أخرى.';
  }
  let raw: string;
  if (e instanceof Error) raw = e.message;
  else if (typeof e === 'object' && e !== null && 'message' in e) {
    raw = String((e as { message: unknown }).message);
  } else raw = String(e);
  for (const key of Object.keys(ERRORS)) {
    if (raw.includes(key)) return ERRORS[key] ?? raw;
  }
  return raw;
}

interface Res {
  data: unknown;
  error: { message: string } | null;
}

export function rows<T>(res: Res): T[] {
  if (res.error) throw res.error;
  return (res.data ?? []) as T[];
}

export function one<T>(res: Res): T | null {
  if (res.error) throw res.error;
  return (res.data ?? null) as T | null;
}

export async function setOrderStatus(
  orderId: string,
  status: OrderStatus,
  reason?: string,
): Promise<void> {
  const { error } = await sb().rpc('set_order_status', {
    p_order: orderId,
    p_status: status,
    p_reason: reason ?? null,
  });
  if (error) throw error;
}
