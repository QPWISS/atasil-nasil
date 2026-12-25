import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface CartLine {
  productId: string;
  name: string;
  price: number;
  qty: number;
}

interface CartData {
  storeId: string | null;
  storeName: string;
  lines: CartLine[];
}

interface CartApi extends CartData {
  count: number;
  subtotal: number;
  add: (
    store: { id: string; name: string },
    product: { id: string; name: string; price: number },
  ) => void;
  setQty: (productId: string, qty: number) => void;
  replaceAll: (store: { id: string; name: string }, lines: CartLine[]) => void;
  clear: () => void;
}

const KEY = 'atasil_cart_v1';
const EMPTY: CartData = { storeId: null, storeName: '', lines: [] };

function load(): CartData {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const d = JSON.parse(raw) as Partial<CartData>;
    if (!d || typeof d.storeId !== 'string' || !Array.isArray(d.lines)) return EMPTY;
    const lines = d.lines.filter(
      (l) =>
        l &&
        typeof l.productId === 'string' &&
        typeof l.name === 'string' &&
        typeof l.price === 'number' &&
        typeof l.qty === 'number',
    );
    return {
      storeId: d.storeId,
      storeName: typeof d.storeName === 'string' ? d.storeName : '',
      lines,
    };
  } catch {
    return EMPTY;
  }
}

const CartContext = createContext<CartApi | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<CartData>(load);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* التخزين غير متاح: نكمل بدون حفظ */
    }
  }, [data]);

  const add = useCallback<CartApi['add']>((store, product) => {
    const cur = dataRef.current;
    if (cur.storeId && cur.storeId !== store.id && cur.lines.length > 0) {
      if (!window.confirm('السلة فيها منتجات من متجر آخر. تفريغها والبدء من جديد؟')) return;
    }
    setData((prev) => {
      const base: CartData =
        prev.storeId === store.id
          ? prev
          : { storeId: store.id, storeName: store.name, lines: [] };
      const found = base.lines.some((l) => l.productId === product.id);
      const lines = found
        ? base.lines.map((l) =>
            l.productId === product.id ? { ...l, qty: Math.min(50, l.qty + 1) } : l,
          )
        : [
            ...base.lines,
            { productId: product.id, name: product.name, price: product.price, qty: 1 },
          ];
      return { ...base, lines };
    });
  }, []);

  const setQty = useCallback((productId: string, qty: number) => {
    setData((prev) => {
      const lines =
        qty <= 0
          ? prev.lines.filter((l) => l.productId !== productId)
          : prev.lines.map((l) =>
              l.productId === productId ? { ...l, qty: Math.min(50, qty) } : l,
            );
      return lines.length === 0 ? EMPTY : { ...prev, lines };
    });
  }, []);

  const replaceAll = useCallback<CartApi['replaceAll']>((store, lines) => {
    const clean = lines
      .filter((l) => l.qty > 0)
      .map((l) => ({ ...l, qty: Math.min(50, Math.max(1, Math.round(l.qty))) }));
    if (clean.length === 0) {
      setData(EMPTY);
      return;
    }
    setData({ storeId: store.id, storeName: store.name, lines: clean });
  }, []);

  const clear = useCallback(() => setData(EMPTY), []);

  const value = useMemo<CartApi>(
    () => ({
      ...data,
      count: data.lines.reduce((s, l) => s + l.qty, 0),
      subtotal: data.lines.reduce((s, l) => s + l.qty * l.price, 0),
      add,
      setQty,
      replaceAll,
      clear,
    }),
    [data, add, setQty, replaceAll, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartApi {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
