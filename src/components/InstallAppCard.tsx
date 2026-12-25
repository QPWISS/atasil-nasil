import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const mq = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return mq || Boolean(nav.standalone);
}

export function InstallAppCard() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState<boolean>(() => isStandaloneMode());

  useEffect(() => {
    if (installed) return;

    function onBeforeInstall(e: Event) {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    }

    function onAppInstalled() {
      setDeferred(null);
      setInstalled(true);
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [installed]);

  if (installed) return null;

  const isIos =
    typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

  async function handleInstall() {
    if (!deferred) return;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
      }
    } catch {
      /* تجاهل إلغاء المستخدم */
    } finally {
      setDeferred(null);
    }
  }

  return (
    <section className="install-app-card">
      <div className="install-app-card__head">
        <span className="install-app-card__icon" aria-hidden="true">📲</span>
        <div>
          <strong style={{ color: 'var(--primary)', display: 'block', fontSize: 15 }}>
            أضف «اتصل نصل» إلى شاشتك الرئيسية
          </strong>
          <p className="auth-muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
            {deferred
              ? 'ثبّت التطبيق على جوالك بضغطة واحدة ليفتح بسرعة كأي تطبيق.'
              : isIos
                ? 'على آيفون (Safari): اضغط زر المشاركة ⬆️ بالأسفل ثم اختر «إضافة إلى الشاشة الرئيسية».'
                : 'من قائمة المتصفح (⋮) بالأعلى اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».'}
          </p>
        </div>
      </div>
      {deferred && (
        <button
          type="button"
          className="sky-pill-btn"
          style={{ width: '100%', padding: '10px 14px', marginTop: 10 }}
          onClick={() => void handleInstall()}
        >
          تثبيت التطبيق الآن
        </button>
      )}
    </section>
  );
}
