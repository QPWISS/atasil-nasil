const STORAGE_KEY = 'atasil_scroll_pos_v18';

const memory = new Map<string, number>();
let hydrated = false;
let activeCancel: (() => void) | null = null;
let restoringFlag = false;

function hydrate() {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          memory.set(k, v);
        }
      }
    }
  } catch {
    /* تجاهل أخطاء التخزين */
  }
}

function persist() {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memory.entries()).slice(-60);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* تجاهل */
  }
}

/** توحيد مفتاح المسار حتى يتطابق /admin مع /admin?tab=operations و /store مع /store?tab=orders */
export function normalizeScrollKey(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  if (pathname === '/admin') {
    const tab = params.get('tab') || 'operations';
    const sec = params.get('sec');
    return sec ? `/admin?tab=${tab}&sec=${sec}` : `/admin?tab=${tab}`;
  }
  if (pathname === '/store') {
    const tab = params.get('tab') || 'orders';
    return `/store?tab=${tab}`;
  }
  return `${pathname}${search}`;
}

export function isScrollRestoring(): boolean {
  return restoringFlag;
}

export function saveScrollForKey(key: string, y?: number) {
  if (typeof window === 'undefined') return;
  hydrate();
  const pos = typeof y === 'number' ? y : Math.max(0, Math.round(window.scrollY || 0));
  memory.set(key, pos);
  persist();
}

export function getSavedScroll(key: string): number {
  if (typeof window === 'undefined') return 0;
  hydrate();
  return memory.get(key) ?? 0;
}

export function cancelScrollRestore() {
  if (activeCancel) {
    activeCancel();
    activeCancel = null;
  }
  restoringFlag = false;
}

export function scrollToTopInstant() {
  if (typeof window === 'undefined') return;
  cancelScrollRestore();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/**
 * استعادة موضع التمرير بدقة حتى لو تأخر تحميل البيانات أو الصور من السيرفر.
 * تتوقف الاستعادة فوراً عند أي لمسة أو تمرير يدوي من المستخدم.
 */
export function restoreScrollY(targetY: number) {
  if (typeof window === 'undefined') return;
  cancelScrollRestore();

  const desired = Math.max(0, Math.round(targetY));
  if (desired <= 0) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }

  restoringFlag = true;
  let stopped = false;
  let rafId = 0;
  let settleTimer = 0;
  let maxTimer = 0;
  let ro: ResizeObserver | null = null;

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    restoringFlag = false;
    if (rafId) window.cancelAnimationFrame(rafId);
    if (settleTimer) window.clearTimeout(settleTimer);
    if (maxTimer) window.clearTimeout(maxTimer);
    if (ro) ro.disconnect();
    window.removeEventListener('touchstart', onUserInteract);
    window.removeEventListener('wheel', onUserInteract);
    window.removeEventListener('mousedown', onUserInteract);
    window.removeEventListener('keydown', onUserInteract);
    if (activeCancel === cleanup) activeCancel = null;
  };

  const onUserInteract = () => {
    cleanup();
  };

  activeCancel = cleanup;

  window.addEventListener('touchstart', onUserInteract, { passive: true });
  window.addEventListener('wheel', onUserInteract, { passive: true });
  window.addEventListener('mousedown', onUserInteract, { passive: true });
  window.addEventListener('keydown', onUserInteract, { passive: true });

  const apply = () => {
    if (stopped) return;
    window.scrollTo({ top: desired, behavior: 'auto' });

    const maxScrollable = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    );
    const reached = Math.abs(window.scrollY - desired) <= 4 && maxScrollable >= desired - 8;

    if (reached && !settleTimer) {
      // مهلة قصيرة للتأكد من ثبات الصفحة بعد رسم الصور ثم إنهاء المراقبة
      settleTimer = window.setTimeout(cleanup, 260);
    }
  };

  // محاولة فورية + في الإطارين التاليين
  apply();
  rafId = window.requestAnimationFrame(() => {
    apply();
    rafId = window.requestAnimationFrame(apply);
  });

  // مراقبة تغيّر طول الصفحة أثناء وصول بيانات Supabase
  if (typeof ResizeObserver !== 'undefined' && document.body) {
    ro = new ResizeObserver(() => {
      apply();
    });
    ro.observe(document.body);
  }

  // حد أقصى 1.8 ثانية حتى لا تبقى المراقبة مفتوحة إذا كانت الصفحة أقصر من السابق
  maxTimer = window.setTimeout(() => {
    apply();
    cleanup();
  }, 1800);
}
