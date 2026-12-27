// "Search society, building or area" at the top of the address form.
// Suggestions from 3 characters (300 ms debounce, one session token per search),
// links / coordinates through geo/parse, and "Use my current location".
// Everything goes through our backend. Hidden without a Maps key or when search
// is off (503); after a 429 suggestions stop quietly and typing still works.
import { useEffect, useRef, useState } from "react";
import { Crosshair, Loader2, MapPin, Search } from "lucide-react";
import {
  geoErr,
  getGeoConfig,
  newSession,
  parseLocation,
  placeDetails,
  reverseFull,
  suggestLocations,
  type Prefill,
  type Suggestion,
} from "../../api/geo";

export interface AddressPick {
  source: "suggestion" | "link" | "coordinates" | "device";
  lat: number;
  lng: number;
  kind: "place" | "area" | "point";
  place_id?: string;
  main_text?: string;
  text?: string;
  accuracy_m?: number | null;
  prefill: Prefill | null;
}

interface Props {
  onPick: (p: AddressPick) => void;
  nearAddressId?: number | null;
  /**
   * Inside the location picker: always shown (links / coordinates work without
   * search), no field label, no "my location" button (the picker has its own),
   * no address prefill lookup for links.
   */
  inPicker?: boolean;
  /** Focus on open (desktop pointers only; phones would pop the keyboard over the form). */
  autoFocus?: boolean;
}

export default function AddressSearchBox({ onPick, nearAddressId, inPicker = false, autoFocus = false }: Props) {
  const [enabled, setEnabled] = useState(inPicker);
  const [suggestOff, setSuggestOff] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = inPicker ? "picker-search" : "addr-search";
  const [text, setText] = useState("");
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const session = useRef<string | null>(null);
  const stopped = useRef(false);
  const skipNext = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const secure = typeof window !== "undefined" && window.isSecureContext;

  useEffect(() => {
    let alive = true;
    getGeoConfig().then((c) => {
      if (!alive) return;
      if (inPicker) setSuggestOff(!c.available);
      else setEnabled(!!c.browser_key);
    });
    return () => {
      alive = false;
    };
  }, [inPicker]);

  useEffect(() => {
    if (!enabled || !autoFocus) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches) inputRef.current?.focus();
  }, [enabled, autoFocus]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  useEffect(() => {
    if (!enabled || stopped.current || suggestOff) return;
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = text.trim();
    if (q.length < 3 || q.includes("://") || /^\s*-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/.test(q)) {
      setItems([]);
      return;
    }
    if (!session.current) session.current = newSession();
    let alive = true;
    const t = setTimeout(() => {
      suggestLocations(q, session.current as string, nearAddressId)
        .then((r) => {
          if (!alive) return;
          setItems((r || []).slice(0, 5));
          setHi(-1);
          setOpen(true);
          if (!r || r.length === 0) setNote("No matches. Try the area or society name, or paste a map link.");
        })
        .catch((e) => {
          const ge = geoErr(e);
          if (ge.status === 503 || ge.status === 404) {
            if (inPicker) setSuggestOff(true);
            else setEnabled(false);
          }
          if (ge.status === 429) {
            stopped.current = true;
            setItems([]);
          }
        });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, enabled, suggestOff]);

  const choose = async (s: Suggestion) => {
    setOpen(false);
    setItems([]);
    setBusy(true);
    setNote(null);
    const tok = session.current || newSession();
    try {
      const main = s.main_text || s.label;
      const p = await placeDetails(s.place_id, tok, main);
      skipNext.current = true;
      setText(main);
      onPick({
        source: "suggestion",
        lat: p.lat,
        lng: p.lng,
        kind: (p as any).approximate === true || (p.kind || s.kind) === "area" ? "area" : "place",
        place_id: s.place_id,
        main_text: main,
        prefill: p.prefill ?? null,
      });
    } catch (e) {
      const ge = geoErr(e);
      setNote(ge.status === 429 || ge.status === 503 ? "Search isn't available right now. Please type your address below." : ge.message);
    } finally {
      session.current = null;
      setBusy(false);
    }
  };

  const reversePrefill = async (lat: number, lng: number): Promise<Prefill | null> => {
    try {
      return (await reverseFull(lat, lng)).prefill;
    } catch {
      return null;
    }
  };

  const tryParse = async (raw: string) => {
    const v = raw.trim();
    if (!v) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await parseLocation(v);
      if (r.kind !== "link" && r.kind !== "coordinates") return;
      setOpen(false);
      setItems([]);
      const prefill = inPicker ? null : await reversePrefill(Number(r.lat), Number(r.lng));
      onPick({ source: r.kind, lat: Number(r.lat), lng: Number(r.lng), kind: "point", text: v, prefill });
      if (!inPicker) setNote(`Location set from your ${r.kind === "link" ? "link" : "coordinates"}. Please add your building or society below.`);
    } catch (e) {
      if (v.includes("://")) setNote(geoErr(e).message);
    } finally {
      setBusy(false);
    }
  };

  // C3: phone GPS → area, pincode and pin (line1 stays for the customer)
  const useMyLocation = () => {
    if (!("geolocation" in navigator)) return;
    setNote(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const prefill = await reversePrefill(lat, lng);
        setLocating(false);
        onPick({ source: "device", lat, lng, kind: "point", accuracy_m: Math.round(pos.coords.accuracy), prefill });
        setNote("We used your current location. Please add your flat and building below.");
      },
      (err) => {
        setLocating(false);
        setNote(
          err.code === err.PERMISSION_DENIED
            ? "Location access is off for this site. Allow it from the lock icon next to the web address, or search above."
            : "We couldn't find your location. Please search or type your address."
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  if (!enabled) return null;

  return (
    <div ref={boxRef} className={inPicker ? "" : "mb-4"}>
      <label htmlFor={inputId} className={inPicker ? "sr-only" : "mb-1 block text-sm font-medium"}>
        {inPicker ? "Map link, coordinates or a place name" : "Search society, building or area"}
      </label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            id={inputId}
            ref={inputRef}
            type="text"
            name="dp-place-search"
            autoComplete="dp-place-search"
            value={text}
            placeholder={inPicker ? "Map link, lat,lng or a place name" : "e.g. Prestige Shantiniketan, Whitefield"}
            onChange={(e) => {
              setText(e.target.value);
              setNote(null);
            }}
            onFocus={() => items.length && setOpen(true)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (pasted) setTimeout(() => tryParse(pasted), 0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && items.length) {
                e.preventDefault();
                setOpen(true);
                setHi((h) => Math.min(items.length - 1, h + 1));
              } else if (e.key === "ArrowUp" && items.length) {
                e.preventDefault();
                setHi((h) => Math.max(0, h - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (open && hi >= 0 && items[hi]) choose(items[hi]);
                else tryParse(text);
              } else if (e.key === "Escape") {
                if (open) e.stopPropagation();
                setOpen(false);
              }
            }}
            role="combobox"
            aria-expanded={open && items.length > 0}
            aria-controls={`${inputId}-list`}
            className="w-full rounded border py-2 pl-9 pr-9"
          />
          {busy && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />}
        </div>
        {secure && !inPicker && (
          <button
            type="button"
            onClick={useMyLocation}
            disabled={locating}
            title="Use my current location"
            aria-label="Use my current location"
            className="inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded border px-3 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-60"
          >
            {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4 text-primary" />}
            <span className="hidden sm:inline">My location</span>
          </button>
        )}
      </div>

      {/* Inline list (scrolls with the modal), full width */}
      {open && items.length > 0 && (
        <ul id={`${inputId}-list`} role="listbox" className="mt-1 divide-y overflow-hidden rounded border bg-white shadow-sm">
          {items.map((s, i) => (
            <li key={s.place_id} role="option" aria-selected={i === hi}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
                onMouseEnter={() => setHi(i)}
                className={`flex min-h-[44px] w-full items-start gap-2 px-3 py-2 text-left text-sm ${i === hi ? "bg-gray-100" : "hover:bg-gray-50"}`}
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                <span className="min-w-0">
                  <span className="block break-words font-semibold text-gray-900">{s.main_text || s.label}</span>
                  {(s.secondary_text || s.secondary) && (
                    <span className="block break-words text-xs text-gray-500">{s.secondary_text || s.secondary}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-gray-500">
        <span>You can also paste a WhatsApp location or map link.</span>
        <span className="whitespace-nowrap">Powered by Google</span>
      </div>
      {note && <p className="mt-1 text-xs text-gray-600">{note}</p>}
    </div>
  );
}
