// Map for the location picker (display only). Loads the Maps JavaScript API
// once, lazily, with the key from geo/config/. No npm package: this repo tracks
// node_modules and dist/ in git.
import { useEffect, useRef, useState } from "react";

type Point = { lat: number; lng: number };

let mapsPromise: Promise<any> | null = null;
let keyRefused = false;
const refusedListeners = new Set<() => void>();

function loadMaps(key: string): Promise<any> {
  const w = window as any;
  if (keyRefused) return Promise.reject(new Error("refused"));
  if (w.google?.maps?.Map) return Promise.resolve(w.google.maps);
  if (mapsPromise) return mapsPromise;
  w.gm_authFailure = () => {
    keyRefused = true;
    refusedListeners.forEach((f) => f());
  };
  mapsPromise = new Promise((resolve, reject) => {
    const cb = "__dpcSiteMapsReady";
    w[cb] = () => resolve(w.google.maps);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&libraries=marker&callback=${cb}`;
    s.async = true;
    s.onerror = () => {
      mapsPromise = null;
      s.remove();
      reject(new Error("load failed"));
    };
    document.head.appendChild(s);
  });
  return mapsPromise;
}

interface Props {
  apiKey: string;
  mapId: string | null;
  center: Point;
  zoom: number;
  pin: Point | null;
  onMove: (lat: number, lng: number) => void;
  onUnavailable: () => void;
}

export default function LocationMap({ apiKey, mapId, center, zoom, pin, onMove, onUnavailable }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const marker = useRef<any>(null);
  const advanced = useRef(false);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const fail = () => {
      if (!alive) return;
      setFailed(true);
      onUnavailable();
    };
    if (keyRefused) {
      fail();
      return;
    }
    refusedListeners.add(fail);
    loadMaps(apiKey)
      .then(async (maps) => {
        if (!alive || !el.current) return;
        const m = new maps.Map(el.current, {
          center: pin ?? center,
          zoom: pin ? 17 : zoom,
          ...(mapId ? { mapId } : {}),
          gestureHandling: "greedy",
          streetViewControl: false,
          fullscreenControl: false,
          clickableIcons: false,
        });
        map.current = m;
        let Adv: any = null;
        if (mapId) {
          try {
            Adv = (await maps.importLibrary("marker"))?.AdvancedMarkerElement ?? null;
          } catch {
            Adv = null;
          }
        }
        if (!alive) return;
        advanced.current = !!Adv;
        if (Adv) {
          marker.current = new Adv({ gmpDraggable: true });
          marker.current.addListener("dragend", () => {
            const p = marker.current.position;
            const lat = typeof p.lat === "function" ? p.lat() : p.lat;
            const lng = typeof p.lng === "function" ? p.lng() : p.lng;
            moveRef.current(Number(lat), Number(lng));
          });
        } else {
          marker.current = new maps.Marker({ draggable: true });
          marker.current.addListener("dragend", (e: any) => moveRef.current(e.latLng.lat(), e.latLng.lng()));
        }
        m.addListener("click", (e: any) => e?.latLng && moveRef.current(e.latLng.lat(), e.latLng.lng()));
        setReady(true);
      })
      .catch(fail);
    return () => {
      alive = false;
      refusedListeners.delete(fail);
      if (marker.current) {
        if (advanced.current) marker.current.map = null;
        else marker.current.setMap(null);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, mapId]);

  useEffect(() => {
    if (!ready || !marker.current || !map.current) return;
    if (advanced.current) {
      marker.current.position = pin ?? null;
      marker.current.map = pin ? map.current : null;
    } else if (pin) {
      marker.current.setPosition(pin);
      marker.current.setMap(map.current);
    } else marker.current.setMap(null);
    if (pin) {
      map.current.panTo(pin);
      if ((map.current.getZoom() ?? 0) < 15) map.current.setZoom(17);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pin?.lat, pin?.lng]);

  useEffect(() => {
    if (!ready || !map.current || pin) return;
    map.current.setCenter(center);
    map.current.setZoom(zoom);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, center.lat, center.lng, zoom]);

  if (failed) return null;
  return (
    <div className="relative h-[260px] sm:h-[320px] overflow-hidden rounded-lg border bg-gray-100">
      <div ref={el} className="absolute inset-0" />
      {!ready && <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500">Loading map…</div>}
    </div>
  );
}
