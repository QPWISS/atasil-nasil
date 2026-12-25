import { useCallback, useEffect, useState } from 'react';

interface FavData {
  stores: string[];
  products: string[];
}

const FAV_KEY = 'atasil_favorites_v17';
const FAV_EVENT = 'atasil:favs-changed';

function readFavs(): FavData {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    if (!raw) return { stores: [], products: [] };
    const parsed = JSON.parse(raw) as Partial<FavData>;
    return {
      stores: Array.isArray(parsed.stores) ? parsed.stores.filter((x) => typeof x === 'string') : [],
      products: Array.isArray(parsed.products) ? parsed.products.filter((x) => typeof x === 'string') : [],
    };
  } catch {
    return { stores: [], products: [] };
  }
}

function writeFavs(data: FavData) {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(data));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(FAV_EVENT));
}

export function useFavorites() {
  const [favs, setFavs] = useState<FavData>(() => readFavs());

  useEffect(() => {
    const sync = () => setFavs(readFavs());
    window.addEventListener(FAV_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(FAV_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggleStore = useCallback((storeId: string) => {
    const cur = readFavs();
    const exists = cur.stores.includes(storeId);
    const next = exists
      ? cur.stores.filter((id) => id !== storeId)
      : [storeId, ...cur.stores].slice(0, 40);
    writeFavs({ ...cur, stores: next });
  }, []);

  const toggleProduct = useCallback((productId: string) => {
    const cur = readFavs();
    const exists = cur.products.includes(productId);
    const next = exists
      ? cur.products.filter((id) => id !== productId)
      : [productId, ...cur.products].slice(0, 60);
    writeFavs({ ...cur, products: next });
  }, []);

  const isStoreFav = useCallback((id: string) => favs.stores.includes(id), [favs.stores]);
  const isProductFav = useCallback((id: string) => favs.products.includes(id), [favs.products]);

  return {
    storeIds: favs.stores,
    productIds: favs.products,
    isStoreFav,
    isProductFav,
    toggleStore,
    toggleProduct,
  };
}
