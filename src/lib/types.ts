export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'on_the_way'
  | 'delivered'
  | 'cancelled'
  | 'rejected';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'بانتظار موافقة المتجر',
  accepted: 'تم قبول الطلب',
  preparing: 'قيد التحضير',
  ready: 'جاهز للاستلام',
  on_the_way: 'السائق بالطريق',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
  rejected: 'رفضه المتجر',
};

export const STATUS_STEPS: OrderStatus[] = [
  'pending',
  'accepted',
  'preparing',
  'ready',
  'on_the_way',
  'delivered',
];

export interface Category {
  id: string;
  name: string;
  sort: number;
  is_active: boolean;
  image_url?: string | null;
  icon?: string | null;
  bg_color?: string | null;
  direct_store_id?: string | null;
}

export interface ProductOptionChoice {
  label: string;
  price_delta: number;
}

export interface ProductOptionGroup {
  name: string;
  required?: boolean;
  multi?: boolean;
  choices: ProductOptionChoice[];
}

export interface SelectedProductOption {
  group: string;
  label: string;
  price_delta: number;
}

export interface Store {
  id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  phone: string | null;
  delivery_fee: number;
  min_order: number;
  is_open: boolean;
  is_active: boolean;
  sort: number;
  image_url?: string | null;
  working_hours?: string | null;
  auto_schedule_enabled?: boolean;
  open_time?: string | null;
  close_time?: string | null;
  menu_sections?: string[] | null;
  offer_text?: string | null;
  shamcash_enabled?: boolean;
  shamcash_code?: string | null;
  shamcash_qr_url?: string | null;
  is_direct_category?: boolean;
}

export interface Product {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  price: number;
  original_price?: number | null;
  discount_percent?: number | null;
  section_name?: string | null;
  options?: ProductOptionGroup[] | null;
  is_available: boolean;
  sort: number;
  image_url?: string | null;
}

export interface Address {
  id: string;
  lat: number;
  lng: number;
  details: string | null;
  source: 'gps' | 'manual';
  created_at: string;
}

export interface OrderItem {
  id: string;
  product_id?: string | null;
  name: string;
  price: number;
  qty: number;
}

export interface OrderEvent {
  id: string;
  status: string;
  created_at: string;
  note: string | null;
}

export interface Order {
  id: string;
  order_no: number;
  customer_id: string;
  store_id: string;
  driver_id: string | null;
  status: OrderStatus;
  customer_name: string;
  customer_phone: string;
  lat: number;
  lng: number;
  address_details: string | null;
  address_source: 'gps' | 'manual';
  items_total: number;
  delivery_fee: number;
  promo_code?: string | null;
  discount_amount?: number;
  total: number;
  payment_status: 'unpaid' | 'paid';
  notes: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at?: string;
  stores?: { name: string; phone: string | null } | null;
  order_items?: OrderItem[];
  order_events?: OrderEvent[];
}

export type CustomDeliveryStatus =
  | 'pending'
  | 'accepted'
  | 'on_the_way'
  | 'delivered'
  | 'cancelled'
  | 'rejected';

export interface CustomDeliveryRequest {
  id: string;
  request_no: number;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  pickup_place: string;
  dropoff_place: string;
  details: string;
  notes: string | null;
  delivery_fee: number;
  status: CustomDeliveryStatus;
  driver_id: string | null;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
}
