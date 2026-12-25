import { useEffect, useRef } from 'react';
import {
  circle as lcircle,
  divIcon,
  map as lmap,
  marker as lmarker,
  tileLayer,
  type Circle,
  type LeafletMouseEvent,
  type Map as LMap,
  type Marker,
} from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '@/lib/geo';

interface Props {
  center: LatLng;
  zoom?: number;
  circle?: { center: LatLng; radiusKm: number } | null;
  pin: LatLng | null;
  /** ترجع false لرفض الموقع (يرجع الدبّوس مكانه). */
  onPick: (p: LatLng) => boolean;
  /** زيادة هذا الرقم تقرّب الخريطة من الدبّوس. */
  focusKey?: number;
}

export function MapPicker({ center, zoom = 6, circle, pin, onPick, focusKey = 0 }: Props) {
  const box = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const circleRef = useRef<Circle | null>(null);
  const pinRef = useRef<LatLng | null>(pin);
  const onPickRef = useRef(onPick);
  pinRef.current = pin;
  onPickRef.current = onPick;

  useEffect(() => {
    if (!box.current) return;
    const m = lmap(box.current).setView([center.lat, center.lng], zoom);
    tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    }).addTo(m);
    m.on('click', (e: LeafletMouseEvent) => {
      onPickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
    });
    mapRef.current = m;
    return () => {
      m.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // الخريطة تُنشأ مرة واحدة؛ المركز الابتدائي فقط
  }, []);

  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    if (!pin) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const mk = lmarker([pin.lat, pin.lng], {
        draggable: true,
        icon: divIcon({
          className: 'map-pin',
          html: '📍',
          iconSize: [32, 32],
          iconAnchor: [16, 30],
        }),
      });
      mk.on('dragend', () => {
        const ll = mk.getLatLng();
        const ok = onPickRef.current({ lat: ll.lat, lng: ll.lng });
        const prev = pinRef.current;
        if (!ok && prev) mk.setLatLng([prev.lat, prev.lng]);
      });
      mk.addTo(m);
      markerRef.current = mk;
    } else {
      markerRef.current.setLatLng([pin.lat, pin.lng]);
    }
  }, [pin?.lat, pin?.lng]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    circleRef.current?.remove();
    circleRef.current = null;
    if (circle) {
      circleRef.current = lcircle([circle.center.lat, circle.center.lng], {
        radius: circle.radiusKm * 1000,
        color: '#c0392b',
        weight: 2,
        fillOpacity: 0.05,
        interactive: false,
      }).addTo(m);
    }
  }, [circle?.center.lat, circle?.center.lng, circle?.radiusKm]);

  useEffect(() => {
    const m = mapRef.current;
    const p = pinRef.current;
    if (m && p && focusKey > 0) m.setView([p.lat, p.lng], 17);
  }, [focusKey]);

  return <div ref={box} className="map-box" />;
}
