import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

export interface AdBannerItem {
  id: string;
  title: string;
  subtitle: string;
  image_url?: string | null;
  link_url?: string | null;
  store_id?: string | null;
}

export function AdCarousel({ ads }: { ads: AdBannerItem[] }) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(false);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (ads.length <= 1) return;
    const id = window.setInterval(() => {
      if (pausedRef.current) return;
      const el = trackRef.current;
      if (!el) return;
      setActiveIdx((prev) => {
        const next = (prev + 1) % ads.length;
        const slide = el.children[next] as HTMLElement | undefined;
        if (slide) {
          slide.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
        return next;
      });
    }, 4500);
    return () => window.clearInterval(id);
  }, [ads.length]);

  if (ads.length === 0) return null;

  function onScroll() {
    const el = trackRef.current;
    if (!el || ads.length <= 1) return;
    const width = el.clientWidth || 1;
    // دعم RTL في حساب الشريحة الظاهرة
    const raw = Math.abs(el.scrollLeft);
    const idx = Math.min(ads.length - 1, Math.max(0, Math.round(raw / width)));
    setActiveIdx(idx);
  }

  function jumpTo(idx: number) {
    const el = trackRef.current;
    const slide = el?.children[idx] as HTMLElement | undefined;
    if (slide) {
      slide.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    setActiveIdx(idx);
  }

  return (
    <section className="ad-carousel" aria-label="لوحة الإعلانات والعروض">
      <div
        ref={trackRef}
        className="ad-carousel__track"
        onScroll={onScroll}
        onPointerDown={() => {
          pausedRef.current = true;
        }}
        onPointerUp={() => {
          window.setTimeout(() => {
            pausedRef.current = false;
          }, 5000);
        }}
      >
        {ads.map((ad) => {
          const hasImage = Boolean(ad.image_url);
          const hasText = Boolean(ad.title?.trim() || ad.subtitle?.trim());

          const cardInner = hasImage ? (
            <div className="ad-slide__img-wrap">
              <img
                src={ad.image_url!}
                alt={ad.title || 'إعلان'}
                className="ad-slide__img"
                loading="lazy"
                decoding="async"
              />
              {hasText && (
                <>
                  <div className="ad-slide__scrim" />
                  <div className="ad-slide__overlay">
                    {ad.title?.trim() && <strong className="ad-slide__title">{ad.title}</strong>}
                    {ad.subtitle?.trim() && <span className="ad-slide__sub">{ad.subtitle}</span>}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="ad-slide__text-card">
              <span className="ad-slide__pill">✨ عرض خاص</span>
              <strong className="ad-slide__text-title">{ad.title}</strong>
              {ad.subtitle && <p className="ad-slide__text-sub">{ad.subtitle}</p>}
              {(ad.store_id || ad.link_url) && (
                <span className="ad-slide__cta">تصفّح العرض ←</span>
              )}
            </div>
          );

          if (ad.store_id) {
            return (
              <Link key={ad.id} to={`/shop/${ad.store_id}`} className="ad-slide">
                {cardInner}
              </Link>
            );
          }
          if (ad.link_url) {
            return (
              <a
                key={ad.id}
                href={ad.link_url}
                target="_blank"
                rel="noopener noreferrer"
                className="ad-slide"
              >
                {cardInner}
              </a>
            );
          }
          return (
            <div key={ad.id} className="ad-slide">
              {cardInner}
            </div>
          );
        })}
      </div>

      {ads.length > 1 && (
        <div className="ad-carousel__dots" role="tablist" aria-label="اختيار الإعلان">
          {ads.map((ad, idx) => (
            <button
              key={ad.id}
              type="button"
              className={idx === activeIdx ? 'ad-carousel__dot ad-carousel__dot--active' : 'ad-carousel__dot'}
              aria-label={`إعلان ${idx + 1}`}
              onClick={() => jumpTo(idx)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
