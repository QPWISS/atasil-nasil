import { useEffect, useState } from 'react';

type Listener = (online: boolean) => void;

const listeners = new Set<Listener>();
let currentOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

function emit(next: boolean) {
  if (currentOnline === next) return;
  currentOnline = next;
  for (const fn of listeners) fn(next);
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => emit(false));
  window.addEventListener('online', () => emit(true));
}

export function isNetworkError(err: unknown): boolean {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err ?? '');
  const lower = raw.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('timeout')
  );
}

export function reportNetworkFailure() {
  emit(false);
}

export function reportNetworkSuccess() {
  emit(true);
}

export function getOnlineStatus(): boolean {
  return currentOnline && (typeof navigator === 'undefined' || navigator.onLine);
}

export function useNetworkStatus() {
  const [online, setOnline] = useState<boolean>(() => getOnlineStatus());
  const [justRestored, setJustRestored] = useState(false);

  useEffect(() => {
    let restoreTimer: number | undefined;
    const onChange: Listener = (next) => {
      setOnline((prev) => {
        if (!prev && next) {
          setJustRestored(true);
          window.clearTimeout(restoreTimer);
          restoreTimer = window.setTimeout(() => setJustRestored(false), 3200);
        }
        return next;
      });
    };
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
      window.clearTimeout(restoreTimer);
    };
  }, []);

  async function recheck(): Promise<boolean> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      emit(false);
      return false;
    }
    try {
      const url = `${window.location.origin}/manifest.webmanifest?ping=${Date.now()}`;
      const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      const ok = res.ok;
      emit(ok);
      return ok;
    } catch {
      emit(false);
      return false;
    }
  }

  return { online, offline: !online, justRestored, recheck };
}
