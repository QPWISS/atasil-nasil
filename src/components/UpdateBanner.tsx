import { useEffect, useState } from 'react';

export function UpdateBanner() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let active = true;

    const onControllerChange = () => {
      if (reloading) return;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (!active || !reg) return;
        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(installing);
            }
          });
        });
        // فحص صامت لوجود تحديث جديد عند فتح التطبيق
        void reg.update().catch(() => {});
      })
      .catch(() => {});

    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, [reloading]);

  if (!waitingWorker) return null;

  function applyUpdate() {
    setReloading(true);
    waitingWorker?.postMessage({ type: 'SKIP_WAITING' });
    window.setTimeout(() => window.location.reload(), 900);
  }

  return (
    <div className="update-avail-bar" role="status">
      <span>🔄 يتوفر تحديث جديد للتطبيق</span>
      <button type="button" className="update-avail-bar__btn" disabled={reloading} onClick={applyUpdate}>
        {reloading ? 'جارٍ التحديث…' : 'تحديث الآن'}
      </button>
    </div>
  );
}
