import { useEffect, useState } from 'react';
import { DeliveryRiderSvg } from '@/components/DeliveryRiderSvg';

const SPLASH_KEY = 'atasil_splash_seen_v16';

export function SplashScreen() {
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SPLASH_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!visible) return;

    document.documentElement.classList.add('splash-active');

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // توقيت مطابق تماماً لفيديو الدخولية:
    // 0.0 -> 0.9s دخول الدراجة | 0.9 -> 1.5s ظهور العنوان والوصف | 1.5 -> 2.5s وقفة هادئة
    // 2.5 -> 3.3s انطلاق الدراجة للخروج وميلان العنوان | 3.3 -> 3.65s تسليم سلس للشاشة
    const exitAt = reduceMotion ? 700 : 3250;
    const doneAt = reduceMotion ? 950 : 3650;

    const t1 = window.setTimeout(() => setExiting(true), exitAt);
    const t2 = window.setTimeout(() => {
      try {
        sessionStorage.setItem(SPLASH_KEY, '1');
      } catch {
        /* ignore */
      }
      document.documentElement.classList.remove('splash-active');
      window.dispatchEvent(new Event('atasil:splash-done'));
      setVisible(false);
    }, doneAt);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      document.documentElement.classList.remove('splash-active');
    };
  }, [visible]);

  if (!visible) return null;

  function skipNow() {
    try {
      sessionStorage.setItem(SPLASH_KEY, '1');
    } catch {
      /* ignore */
    }
    document.documentElement.classList.remove('splash-active');
    window.dispatchEvent(new Event('atasil:splash-done'));
    setVisible(false);
  }

  return (
    <div
      className={exiting ? 'splash-screen splash-screen--exit' : 'splash-screen'}
      role="presentation"
      onClick={skipNow}
    >
      <div className="splash-screen__stage">
        <div className="splash-screen__rider">
          <DeliveryRiderSvg variant="ride" className="splash-screen__svg" />
        </div>

        <div className="splash-screen__brand">
          <strong className="splash-screen__title">
            اتصل نصل<span className="splash-screen__dot">.</span>
          </strong>
          <p className="splash-screen__sub">أهلاً بك، كل ما تحتاجه يصلك لبابك</p>
        </div>
      </div>
    </div>
  );
}
