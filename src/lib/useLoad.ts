import { useCallback, useEffect, useRef, useState } from 'react';
import { errMsg } from '@/lib/api';
import { isNetworkError, reportNetworkFailure, reportNetworkSuccess } from '@/lib/network';

export interface LoadState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
}

/** يجلب بيانات ويعيد الجلب كل intervalMs (اختياري) مع رصد فوري لانقطاع الشبكة. */
export function useLoad<T>(
  fn: () => Promise<T>,
  deps: readonly unknown[],
  intervalMs = 0,
): LoadState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const reload = useCallback(async () => {
    try {
      const result = await fnRef.current();
      setData(result);
      setError(null);
      if (typeof navigator === 'undefined' || navigator.onLine) {
        reportNetworkSuccess();
      }
    } catch (e) {
      if (isNetworkError(e)) reportNetworkFailure();
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void reload().finally(() => {
      if (active) setLoading(false);
    });
    const id = intervalMs > 0 ? window.setInterval(() => void reload(), intervalMs) : 0;
    const onBackOnline = () => void reload();
    window.addEventListener('online', onBackOnline);
    return () => {
      active = false;
      if (id) window.clearInterval(id);
      window.removeEventListener('online', onBackOnline);
    };
  }, [reload, intervalMs, ...deps]);

  return { data, error, loading, reload };
}

/** ينفّذ إجراء (زر) مع حالة انشغال ورسالة خطأ. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<void>): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      reportNetworkFailure();
      setError('انقطع الاتصال بالإنترنت. يرجى الانتظار حتى يعود الاتصال.');
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      await fn();
      reportNetworkSuccess();
      return true;
    } catch (e) {
      if (isNetworkError(e)) reportNetworkFailure();
      setError(errMsg(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}
