import React, { useMemo, useState } from 'react';

export type ActiveUserRole = 'customer' | 'store_manager' | 'driver' | 'admin' | 'super_admin';

export interface ProductItem {
  id: string;
  store_id: string;
  name: string;
  price: number;
  image_url?: string | null;
  description?: string | null;
}

export interface StoreItem {
  id: string;
  name: string;
  category?: string;
  products: ProductItem[];
}

export interface WalletLedgerEntry {
  id: string;
  driver_id: string;
  order_id?: string | null;
  entry_type: 'delivery_fee' | 'cash_collected' | 'payout' | 'adjustment';
  amount: number;
  currency: 'TRY' | 'SYP' | 'USD';
  note?: string | null;
  created_at: string;
}

interface StoreBrowserProps {
  stores: StoreItem[];
  activeRole: ActiveUserRole;
  storeCustomerModeEnabled: boolean;
  onToggleStoreCustomerMode: () => void;
  onAddToCart?: (storeId: string, product: ProductItem) => void;
}

/**
 * Store Browser (تصفح المتاجر / وضع الزبون للمتجر / قراءة فقط للسائق):
 * - Store Manager can toggle "Customer Mode" (وضع الزبون) to place orders delivered by a driver.
 * - Driver can browse stores & prices in read-only mode (للقراءة فقط بدون طلب أو تعديل).
 */
export const StoreBrowserPanel: React.FC<StoreBrowserProps> = ({
  stores,
  activeRole,
  storeCustomerModeEnabled,
  onToggleStoreCustomerMode,
  onAddToCart,
}) => {
  const isStoreManager = activeRole === 'store_manager';
  const isDriver = activeRole === 'driver';

  // Store managers can order only when Customer Mode is active; drivers are strictly read-only
  const canPlaceOrders =
    !isDriver && (!isStoreManager || storeCustomerModeEnabled);

  return (
    <section dir="rtl" className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#003366]">
          تصفح المتاجر (Store Browser)
        </h2>

        {isStoreManager && (
          <button
            type="button"
            onClick={onToggleStoreCustomerMode}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              storeCustomerModeEnabled
                ? 'bg-[#3399FF] text-white'
                : 'bg-slate-100 text-[#003366] border border-slate-300'
            }`}
          >
            {storeCustomerModeEnabled
              ? 'وضع الزبون مفعل (Customer Mode: ON)'
              : 'تفعيل وضع الزبون (Customer Mode: OFF)'}
          </button>
        )}

        {isDriver && (
          <span className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 border border-amber-200">
            وضع القراءة فقط (Read-Only)
          </span>
        )}
      </div>

      {isStoreManager && !storeCustomerModeEnabled && (
        <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
          فعّل «وضع الزبون» (Customer Mode) لتتمكن من إضافة المنتجات للسلة وإتمام الطلب ليقوم السائق بتوصيله.
        </p>
      )}

      {isDriver && (
        <p className="rounded-lg bg-amber-50/70 p-2 text-xs text-amber-900">
          يمكنك الاطلاع على المتاجر والمنتجات والأسعار فقط دون إجراء طلبات أو تعديل البيانات.
        </p>
      )}

      <div className="space-y-3">
        {stores.map((store) => (
          <div
            key={store.id}
            className="rounded-lg border border-slate-200 bg-[#F5F5DC]/50 p-3 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-[#003366]">{store.name}</span>
              {store.category && (
                <span className="text-[11px] text-slate-600">{store.category}</span>
              )}
            </div>

            <div className="divide-y divide-slate-200/80">
              {store.products.map((prod) => (
                <div
                  key={prod.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {prod.image_url ? (
                      <img
                        src={prod.image_url}
                        alt={prod.name}
                        className="h-11 w-11 rounded-md object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="h-11 w-11 rounded-md bg-slate-200/70 flex items-center justify-center text-[10px] text-slate-500 shrink-0">
                        بدون صورة
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#333333] truncate">
                        {prod.name}
                      </p>
                      <p className="text-xs font-semibold text-[#003366]">
                        {prod.price.toLocaleString('en-US')}
                      </p>
                    </div>
                  </div>

                  {canPlaceOrders && onAddToCart ? (
                    <button
                      type="button"
                      onClick={() => onAddToCart(store.id, prod)}
                      className="rounded-lg bg-[#3399FF] px-3 py-1.5 text-xs font-bold text-white hover:opacity-95 shrink-0"
                    >
                      إضافة للسلة
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500 shrink-0">
                      {isDriver ? 'عرض فقط' : 'وضع الإدارة'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

interface DriverWalletProps {
  entries: WalletLedgerEntry[];
  onRecordPayoutOrSettlement?: (note: string) => void;
}

/**
 * Driver Wallet & Financial Ledger (محفظة السائق وكشف الحساب):
 * Tracks delivery fees earned, cash collected from customers, payouts, and net balance.
 */
export const DriverWalletLedger: React.FC<DriverWalletProps> = ({
  entries,
  onRecordPayoutOrSettlement,
}) => {
  const [settlementNote, setSettlementNote] = useState('');

  const summary = useMemo(() => {
    let earnedFees = 0;
    let cashCollected = 0;
    let payouts = 0;
    let netBalance = 0;

    for (const item of entries) {
      if (item.entry_type === 'delivery_fee') {
        earnedFees += item.amount;
        netBalance += item.amount;
      } else if (item.entry_type === 'cash_collected') {
        cashCollected += item.amount;
        netBalance -= item.amount;
      } else if (item.entry_type === 'payout') {
        payouts += Math.abs(item.amount);
        netBalance -= Math.abs(item.amount);
      } else if (item.entry_type === 'adjustment') {
        netBalance += item.amount;
      }
    }

    return { earnedFees, cashCollected, payouts, netBalance };
  }, [entries]);

  const handleSettleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRecordPayoutOrSettlement) return;
    onRecordPayoutOrSettlement(settlementNote.trim() || 'تسوية حساب السائق (Settlement)');
    setSettlementNote('');
  };

  return (
    <section dir="rtl" className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-[#003366]">
          محفظة السائق وكشف الحساب (Driver Wallet)
        </h2>
        <span className="text-xs font-bold text-[#003366]">
          الرصيد الصافي: {summary.netBalance.toLocaleString('en-US')}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-emerald-50 p-2 border border-emerald-200">
          <p className="text-[11px] text-emerald-800">أجور التوصيل</p>
          <p className="text-xs font-bold text-emerald-900">
            {summary.earnedFees.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-lg bg-amber-50 p-2 border border-amber-200">
          <p className="text-[11px] text-amber-800">المبالغ المحصّلة</p>
          <p className="text-xs font-bold text-amber-900">
            {summary.cashCollected.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-lg bg-sky-50 p-2 border border-sky-200">
          <p className="text-[11px] text-sky-800">الدفعات / التسويات</p>
          <p className="text-xs font-bold text-sky-900">
            {summary.payouts.toLocaleString('en-US')}
          </p>
        </div>
      </div>

      {onRecordPayoutOrSettlement && (
        <form onSubmit={handleSettleSubmit} className="flex gap-2">
          <input
            type="text"
            value={settlementNote}
            onChange={(e) => setSettlementNote(e.target.value)}
            placeholder="ملاحظة التسوية أو الدفعة..."
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#333333]"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#003366] px-3 py-1.5 text-xs font-bold text-white"
          >
            تسجيل تسوية
          </button>
        </form>
      )}

      <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
        {entries.length === 0 ? (
          <p className="p-3 text-center text-xs text-slate-500">
            لا توجد حركات مالية مسجلة حتى الآن.
          </p>
        ) : (
          entries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <div>
                <p className="font-bold text-[#333333]">
                  {entry.entry_type === 'delivery_fee' && 'أجرة توصيل'}
                  {entry.entry_type === 'cash_collected' && 'تحصيل نقدي من الزبون'}
                  {entry.entry_type === 'payout' && 'دفعة / تسوية'}
                  {entry.entry_type === 'adjustment' && 'تعديل إداري'}
                  {entry.order_id ? ` — طلب #${entry.order_id.slice(0, 6)}` : ''}
                </p>
                {entry.note && (
                  <p className="text-[11px] text-slate-500">{entry.note}</p>
                )}
              </div>
              <div className="text-left">
                <p
                  className={`font-bold ${
                    entry.entry_type === 'delivery_fee' ? 'text-emerald-700' : 'text-[#003366]'
                  }`}
                >
                  {entry.amount.toLocaleString('en-US')} {entry.currency}
                </p>
                <p className="text-[10px] text-slate-400">
                  {new Date(entry.created_at).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                  })}
                </p>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
};
