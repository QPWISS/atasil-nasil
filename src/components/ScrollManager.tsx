import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import {
  getSavedScroll,
  isScrollRestoring,
  normalizeScrollKey,
  restoreScrollY,
  saveScrollForKey,
  scrollToTopInstant,
} from '@/lib/scrollMemory';

interface NavState {
  restoreScroll?: boolean;
}

export function ScrollManager() {
  const location = useLocation();
  const navType = useNavigationType();
  const currentKey = normalizeScrollKey(location.pathname, location.search);
  const currentKeyRef = useRef(currentKey);
  const initializedRef = useRef(false);

  // تعطيل استعادة المتصفح الافتراضية حتى لا تتعارض مع الاستعادة الدقيقة على آيفون وأندرويد
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  // حفظ موضع التمرير لحظياً أثناء التمرير وقبل أي ضغطة على زر أو رابط
  useEffect(() => {
    let ticking = false;

    const recordNow = () => {
      if (isScrollRestoring()) return;
      saveScrollForKey(currentKeyRef.current, window.scrollY);
    };

    const onScroll = () => {
      if (ticking || isScrollRestoring()) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        recordNow();
      });
    };

    // التقاط الموضع لحظة اللمس قبل أن يغيّر React محتوى الصفحة أو ينتقل لمسار آخر
    const onPointerDown = () => {
      recordNow();
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('pagehide', recordNow);

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('pagehide', recordNow);
    };
  }, []);

  useLayoutEffect(() => {
    const prevKey = currentKeyRef.current;
    currentKeyRef.current = currentKey;

    if (!initializedRef.current) {
      initializedRef.current = true;
      return;
    }

    if (prevKey === currentKey) return;

    const state = (location.state as NavState | null) ?? null;
    const shouldRestore = navType === 'POP' || Boolean(state?.restoreScroll);

    if (shouldRestore) {
      restoreScrollY(getSavedScroll(currentKey));
    } else {
      scrollToTopInstant();
    }
  }, [currentKey, location.key, location.state, navType]);

  return null;
}
