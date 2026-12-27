// src/components/address/LocationPicker.tsx
// Customer picker for the saved location of one of their addresses.
// Optional everywhere; no remove option (support handles removals).
import { useEffect, useRef, useState } from "react";
import { Crosshair, ExternalLink, Loader2, Map as MapIcon, Search, X } from "lucide-react";
import LocationMap from "./LocationMap";
import PincodeOfferBox from "./PincodeOffer";
import AddressSearchBox from "./AddressSearchBox";
import { customerApi } from "../../api/axios";
import {
  coordText,
  geoErr,
  getGeoConfig,
  mapCenter,
  newSession,
  reverseFull,
  pincodeMasterFor,
  pinKey,
  locationLabel,
  saveWarnings,
  saveWithConfirms,
  searchLocations,
  toBody,
  viewOnMapsUrl,
  type GeoConfig,
  type LocationOption,
  type PincodeOffer,
  type PickedLocation,
  type SavedGeo,
} from "../../api/geo";

export const CONSENT_TEXT =
  "We'll save this location with your address so our phlebotomist can find you. If it's wrong or you want it removed, you can update it here or contact our support team.";

const INDIA = { lat: 22.5, lng: 79 };
const areaCache = new Map<string, { lat: number; lng: number } | null>();

type Tab = "device" | "map" | "paste";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Saved address id; null for a new address (the pin goes back to the form). */
  addressId: number | null;
  geo: SavedGeo | null;
  /** "110016 New Delhi": centres the map when there's no pin yet. */
  areaHint?: string | null;
  onSaved?: (res: any) => void;
  onPicked?: (p: PickedLocation) => void;
  /** Start with this pin placed (a draft pin from the address search). */
  initialPick?: PickedLocation | null;
  /** Saved address's pincode: a pin in another pincode offers Replace / Keep. */
  addressPincode?: string | null;
}

export default function LocationPicker(props: Props) {
  if (!props.open) return null;
  return <Picker {...props} />;
}

function Picker({ onClose, addressId, geo, areaHint, onSaved, onPicked, initialPick = null, addressPincode = null }: Props) {
  const session = useRef(newSession()).current;
  const secure = typeof window !== "undefined" && window.isSecureContext;

  const [config, setConfig] = useState<GeoConfig | null>(null);
  const [mapOff, setMapOff] = useState(false);
  const hasMap = !!config?.browser_key && !mapOff;

  const [tab, setTab] = useState<Tab>(initialPick ? "map" : secure ? "device" : "paste");
  const [pick, setPick] = useState<PickedLocation | null>(initialPick);
  const [near, setNear] = useState<string | null>(null);
  const reverseOff = useRef(false);
  // Pin pincode vs the address pincode
  const [nearInfo, setNearInfo] = useState<{ postal: string | null; loc: LocationOption | null } | null>(null);
  const [pinOffer, setPinOffer] = useState<PincodeOffer | null>(null);
  const [replaceWith, setReplaceWith] = useState<LocationOption | null>(null);
  const keptPins = useRef<Set<string>>(new Set());
  const patched = useRef(false);
  const [area, setArea] = useState<{ lat: number; lng: number } | null>(null);

  const [locating, setLocating] = useState(false);
  const [deviceMsg, setDeviceMsg] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<{ text: string; resolve: (v: boolean) => void } | null>(null);

  useEffect(() => {
    let alive = true;
    getGeoConfig().then((c) => alive && setConfig(c));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !question && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, question]);

  // Centre when there's no pin: saved address → geo/center; new address →
  // a server search on the pincode + city.
  useEffect(() => {
    // A draft that already has a pin opens centred on it: no area lookup
    if (!hasMap || geo || initialPick) return;
    let alive = true;
    if (addressId) {
      mapCenter(addressId)
        .then((c) => alive && c && c.kind !== "country" && setArea({ lat: c.lat, lng: c.lng }))
        .catch(() => {});
      return () => {
        alive = false;
      };
    }
    if (!areaHint) return;
    const k = areaHint.trim().toLowerCase();
    if (areaCache.has(k)) {
      setArea(areaCache.get(k) ?? null);
      return;
    }
    searchLocations(`${areaHint}, India`)
      .then((r) => {
        const c = r?.[0] ? { lat: Number(r[0].lat), lng: Number(r[0].lng) } : null;
        areaCache.set(k, c);
        if (alive) setArea(c);
      })
      .catch(() => areaCache.set(k, null));
    return () => {
      alive = false;
    };
  }, [hasMap, geo, areaHint, addressId, initialPick]);

  // "Near: …"
  useEffect(() => {
    setNear(null);
    setNearInfo(null);
    setPinOffer(null);
    setReplaceWith(null);
    if (!pick || reverseOff.current) return;
    let alive = true;
    const t = setTimeout(() => {
      reverseFull(pick.lat, pick.lng)
        .then(async (r) => {
          if (!alive) return;
          setNear(r.label);
          const pc = r.postal_code || r.prefill?.location?.pincode || null;
          const want = (addressPincode || "").trim();
          const differs = !!(addressId && pc && want && pc !== want);
          const loc = pc && (!addressId || differs) ? await pincodeMasterFor(pc, r.prefill?.location) : null;
          if (!alive) return;
          setNearInfo({ postal: pc, loc });
          const key = `${pinKey(pick.lat, pick.lng)}|${want}`;
          if (differs && !keptPins.current.has(key)) setPinOffer({ key, postal: pc!, loc, current: want });
        })
        .catch((e) => {
          if (!alive) return;
          setNearInfo({ postal: null, loc: null });
          const ge = geoErr(e);
          if (ge.status === 503 || ge.status === 404 || ge.status === 429) reverseOff.current = true;
        });
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick?.lat, pick?.lng]);


  const ask = (q: string) => new Promise<boolean>((resolve) => setQuestion({ text: q, resolve }));
  const answer = (v: boolean) => {
    question?.resolve(v);
    setQuestion(null);
  };

  const place = (p: PickedLocation) => {
    setPick(p);
    setError(null);
  };

  const useMyLocation = () => {
    setDeviceMsg(null);
    if (!("geolocation" in navigator)) {
      setDeviceMsg("Your browser can't share its location. Paste a map link or pick the spot on the map instead.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        place({ method: "device", lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy_m: Math.round(pos.coords.accuracy) });
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setDeviceMsg(
            "Location access is turned off for this site. Tap the lock icon next to the web address, allow Location, then try again. On a phone, also check that Location is on in your phone's settings."
          );
        } else if (err.code === err.TIMEOUT) {
          setDeviceMsg("Finding your location took too long. Please try again.");
        } else {
          setDeviceMsg("We couldn't find your location. Check that Location is turned on and try again.");
        }
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const confirm = async (p: PickedLocation | null = pick, keepSame = false) => {
    if (!p) return;
    if (!addressId) {
      // The form compares the pin's pincode with its own (Replace / Keep)
      const same = pick && p.lat === pick.lat && p.lng === pick.lng;
      onPicked?.(
        same && (nearInfo || reverseOff.current)
          ? { ...p, postal_checked: true, postal_code: nearInfo?.postal ?? null, postal_location: nearInfo?.loc ?? null }
          : p
      );
      onClose();
      return;
    }
    let body = toBody(p, session);
    if (geo) {
      if (!keepSame && !(await ask("Update your saved location?"))) return;
      body = { ...body, replace: true };
    }
    setSaving(true);
    setError(null);
    // Replace pincode first: an address edit after the pin would mark the pin "needs checking"
    let pincodeNote: string | null = null;
    if (replaceWith && !patched.current) {
      try {
        await customerApi.patch(`client/addresses/${addressId}/`, { location_id: replaceWith.id });
        patched.current = true;
      } catch {
        pincodeNote = "Your pincode wasn't changed. Please edit the address.";
      }
    }
    const r = await saveWithConfirms(addressId, body, ask);
    setSaving(false);
    if (r.ok) {
      let out = r.res;
      if (patched.current && replaceWith) out = { ...(r.res || {}), pincode_replaced: replaceWith };
      if (pincodeNote) out = { ...(r.res || {}), warnings: [...saveWarnings(r.res), pincodeNote] };
      onSaved?.(out);
      onClose();
    } else if (r.message) setError(r.message);
  };

  const marker = pick ? { lat: pick.lat, lng: pick.lng } : geo ? { lat: geo.lat, lng: geo.lng } : null;

  return (
    <div className="fixed inset-0 z-[60] flex bg-black/40 sm:items-center sm:justify-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your location"
        className="relative flex h-full w-full flex-col bg-white sm:h-auto sm:max-h-[92vh] sm:max-w-lg sm:rounded-xl sm:shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">{geo ? "Update your location" : "Set your location"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-md hover:bg-gray-100">
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {geo?.stale && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p>Your address changed. Please confirm your location.</p>
              {!pick && addressId && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => confirm({ method: "pin", lat: geo.lat, lng: geo.lng }, true)}
                  className="mt-2 inline-flex min-h-[36px] items-center rounded-md border border-amber-300 bg-white px-3 text-sm font-medium text-amber-900 hover:bg-amber-100"
                >
                  It's still right
                </button>
              )}
            </div>
          )}

          <div className={`grid gap-1 rounded-lg bg-gray-100 p-1 ${secure ? "grid-cols-3" : "grid-cols-2"}`} role="tablist">
            {secure && <TabBtn active={tab === "device"} onClick={() => setTab("device")} icon={<Crosshair className="h-4 w-4" />} label="My location" />}
            <TabBtn active={tab === "map"} disabled={!hasMap} onClick={() => setTab("map")} icon={<MapIcon className="h-4 w-4" />} label="Pick on map" />
            <TabBtn active={tab === "paste"} onClick={() => setTab("paste")} icon={<Search className="h-4 w-4" />} label="Paste / search" />
          </div>

          {tab === "device" && secure && (
            <div className="space-y-2">
              <p className="text-sm text-gray-600">Best when you're at home. We'll ask your browser for your location once.</p>
              <button
                type="button"
                onClick={useMyLocation}
                disabled={locating}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-white disabled:opacity-60 sm:w-auto"
              >
                {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}
                {locating ? "Finding you…" : "Use my current location"}
              </button>
              {deviceMsg && <p className="text-sm text-red-600">{deviceMsg}</p>}
            </div>
          )}

          {tab === "map" && hasMap && <p className="text-sm text-gray-600">Tap the map or drag the pin to your door.</p>}

          {tab === "paste" && (
            <div className="space-y-1">
              {/* Same live search as the address form: suggestions from 3 characters */}
              <AddressSearchBox
                inPicker
                nearAddressId={addressId}
                onPick={(a) =>
                  place(
                    a.source === "suggestion"
                      ? { method: "search", lat: a.lat, lng: a.lng, text: a.main_text, place_id: a.place_id }
                      : a.source === "link"
                        ? { method: "link", lat: a.lat, lng: a.lng, link: a.text }
                        : { method: "coordinates", lat: a.lat, lng: a.lng, text: a.text }
                  )
                }
              />
            </div>
          )}

          {config === null ? (
            <div className="flex h-24 items-center justify-center text-sm text-gray-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : hasMap ? (
            <LocationMap
              apiKey={config.browser_key as string}
              mapId={config.map_id}
              center={marker ?? area ?? INDIA}
              zoom={marker ? 17 : area ? 14 : 5}
              pin={marker}
              onMove={(lat, lng) => place({ method: "pin", lat, lng })}
              onUnavailable={() => {
                setMapOff(true);
                if (tab === "map") setTab(secure ? "device" : "paste");
              }}
            />
          ) : null}

          {pick && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
              <div className="font-medium">
                Your new pin{pick.accuracy_m != null ? ` (±${pick.accuracy_m} m)` : ""}
              </div>
              {pick.label && <div className="break-words">{pick.label}</div>}
              {near && <div className="break-words">Near: {near}</div>}
              {pinOffer && !replaceWith && (
                <PincodeOfferBox
                  offer={pinOffer}
                  busy={saving}
                  onReplace={() => setReplaceWith(pinOffer.loc)}
                  onKeep={() => {
                    keptPins.current.add(pinOffer.key);
                    setPinOffer(null);
                  }}
                />
              )}
              {replaceWith && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-green-300 bg-green-50 p-2 text-sm text-green-900">
                  <span className="break-words">Pincode will change to {locationLabel(replaceWith)} when you save.</span>
                  <button type="button" onClick={() => setReplaceWith(null)} className="min-h-[36px] underline">
                    Undo
                  </button>
                </div>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="tabular-nums">{coordText(pick.lat, pick.lng)}</span>
                <a href={viewOnMapsUrl(pick.lat, pick.lng)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
                  View on Google Maps <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              {pick.method === "device" && pick.accuracy_m != null && pick.accuracy_m > 200 && (
                <div className="mt-1 text-amber-800">This location may be a little off. Please check it before confirming.</div>
              )}
            </div>
          )}

          {!pick && geo && !hasMap && config !== null && (
            <a href={viewOnMapsUrl(geo.lat, geo.lng)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-sky-700 underline">
              See your saved location on Google Maps <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}

          <p className="text-xs leading-relaxed text-gray-500">{CONSENT_TEXT}</p>
        </div>

        <div className="flex gap-2 border-t bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onClose} className="min-h-[40px] flex-1 rounded border text-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => confirm()}
            disabled={!pick || saving}
            className="inline-flex min-h-[40px] flex-[2] items-center justify-center gap-2 rounded bg-primary text-sm font-medium text-white disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm location
          </button>
        </div>

        {question && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/30 p-4 sm:rounded-xl" onClick={() => answer(false)}>
            <div role="alertdialog" aria-modal="true" className="w-full max-w-sm rounded-lg bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <p className="text-sm text-gray-800">{question.text}</p>
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => answer(false)} className="min-h-[40px] flex-1 rounded border text-sm">
                  Cancel
                </button>
                <button type="button" onClick={() => answer(true)} className="min-h-[40px] flex-1 rounded bg-primary text-sm font-medium text-white">
                  {question.text === "Update your saved location?" ? "Yes, update" : "Yes, save it"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TabBtn({ active, onClick, icon, label, disabled }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-[40px] flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[11px] font-medium leading-tight sm:flex-row sm:gap-1.5 sm:text-sm ${
        active ? "bg-white text-primary shadow-sm" : "text-gray-600"
      } disabled:cursor-not-allowed disabled:opacity-40`}
    >
      {icon}
      <span className="text-center">{label}</span>
    </button>
  );
}
