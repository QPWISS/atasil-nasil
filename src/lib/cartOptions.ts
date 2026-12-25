import { useEffect, useState } from 'react';
import type { ProductOptionGroup, SelectedProductOption } from '@/lib/types';

type OptionsMap = Record<string, SelectedProductOption[]>;

const OPTS_KEY = 'atasil_cart_opts_v17';
const OPTS_EVENT = 'atasil:cart-opts-changed';

function readMap(): OptionsMap {
  try {
    const raw = localStorage.getItem(OPTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as OptionsMap) : {};
  } catch {
    return {};
  }
}

function writeMap(next: OptionsMap) {
  try {
    localStorage.setItem(OPTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(OPTS_EVENT));
}

export function setProductCartOptions(productId: string, opts: SelectedProductOption[]) {
  const cur = readMap();
  if (opts.length === 0) {
    delete cur[productId];
  } else {
    cur[productId] = opts;
  }
  writeMap(cur);
}

export function clearCartOptions() {
  writeMap({});
}

export function getProductCartOptions(productId: string): SelectedProductOption[] {
  return readMap()[productId] ?? [];
}

export function optionsExtraPrice(opts: SelectedProductOption[] | undefined): number {
  if (!opts || opts.length === 0) return 0;
  return opts.reduce((s, o) => s + Math.max(0, Number(o.price_delta || 0)), 0);
}

export function formatSelectedOptions(opts: SelectedProductOption[] | undefined): string {
  if (!opts || opts.length === 0) return '';
  return opts.map((o) => o.label).join('، ');
}

export function parseProductOptions(raw: unknown): ProductOptionGroup[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((g): g is ProductOptionGroup => Boolean(g && typeof g === 'object' && typeof (g as ProductOptionGroup).name === 'string'))
    .map((g) => ({
      name: g.name.trim(),
      required: Boolean(g.required),
      multi: Boolean(g.multi),
      choices: Array.isArray(g.choices)
        ? g.choices
            .filter((c) => Boolean(c && typeof c.label === 'string' && c.label.trim()))
            .map((c) => ({
              label: c.label.trim(),
              price_delta: Math.max(0, Number(c.price_delta) || 0),
            }))
        : [],
    }))
    .filter((g) => g.name && g.choices.length > 0);
}

export function useCartOptions(): OptionsMap {
  const [map, setMap] = useState<OptionsMap>(() => readMap());

  useEffect(() => {
    const sync = () => setMap(readMap());
    window.addEventListener(OPTS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(OPTS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return map;
}
