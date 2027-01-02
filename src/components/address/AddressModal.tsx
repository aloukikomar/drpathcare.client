// components/address/AddressModal.tsx
// Add / edit an address (checkout and Account > Addresses).
// Top: "Search society, building or area" prefills the fields and sets a pin;
// a small map opens straight away so the customer can check the pin.
// `linkMode`: the same form, drawn inline on the public "confirm your address"
// page (/location/:token) with a Landmark field and Keep / Set new for the pin;
// the save goes to the link's submit instead of client/addresses/.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, MapPin, X } from "lucide-react";
import { customerApi } from "../../api/axios";
import LocationPicker, { CONSENT_TEXT } from "./LocationPicker";
import LocationMap from "./LocationMap";
import AddressSearchBox, { type AddressPick } from "./AddressSearchBox";
import PincodeOfferBox from "./PincodeOffer";
import {
  getGeoConfig,
  geoErr,
  joinLine1,
  findPincode,
  pincodeMasterFor,
  pinKey,
  reverseFull,
  saveMyAddressLocation,
  saveWarnings,
  savedGeo,
  titleCase,
  toBody,
  type GeoBody,
  type GeoConfig,
  type LocationOption,
  type PincodeOffer,
  type PickedLocation,
  type SavedGeo,
} from "../../api/geo";

export interface AddressSavedExtra {
  /** The address saved but its location didn't: show this next to it. */
  geoNote?: string | null;
}

/** What the public link page submits (the server validates like client/addresses/). */
export interface LinkSubmitBody {
  line1: string;
  line2: string;
  landmark: string;
  pincode: string;
  pin: ({ choice: "keep" } | ({ choice: "new" } & GeoBody));
}

interface AddressModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (addr: any, extra?: AddressSavedExtra) => void;
  address?: any | null;
  customerId?: number | null;
  /** Public link page: inline form; onSubmit throws the API error (status / data). */
  linkMode?: { greeting: ReactNode; onSubmit: (body: LinkSubmitBody) => Promise<void> };
}

type DraftMeta = { kind: "place" | "area" | "point" | "manual"; name?: string; source?: string };

function formatDistance(m?: number | null): string {
  if (m == null || !isFinite(m)) return "";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

export default function AddressModal({ open, onClose, onSaved, address, customerId, linkMode }: AddressModalProps) {
  const [flatNo, setFlatNo] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [landmark, setLandmark] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  // Pincode (6 digits) → our pincode master → City / State (read-only) + location id
  const [pincode, setPincode] = useState("");
  const [selectedLocation, setSelectedLocation] = useState<LocationOption | null>(null);
  const [pincodeError, setPincodeError] = useState<string | null>(null);
  const [pincodeBusy, setPincodeBusy] = useState(false);
  const knownLoc = useRef<Map<string, LocationOption>>(new Map());

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ line1?: string; location?: string }>({});

  const flatRef = useRef<HTMLInputElement>(null);
  const pincodeRef = useRef<HTMLInputElement>(null);
  const [flatHint, setFlatHint] = useState(false);
  const [line1Hint, setLine1Hint] = useState(false);
  const line1Ref = useRef<HTMLInputElement>(null);
  // Lines as last filled by a pick (anything else is the customer's own text)
  const lastFill = useRef<{ line1: string; line2: string }>({ line1: "", line2: "" });
  const linesRef = useRef({ line1: "", line2: "" });
  linesRef.current = { line1, line2 };
  const [pincodeNote, setPincodeNote] = useState<string | null>(null);
  // Pin pincode ≠ form pincode → "Use this pincode?" (Replace / Keep, once per pin position)
  const [pinOffer, setPinOffer] = useState<PincodeOffer | null>(null);
  const keptPins = useRef<Set<string>>(new Set());
  const selRef = useRef<LocationOption | null>(null);
  selRef.current = selectedLocation;
  const dragCheck = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Location (optional): saved pin of an existing address, and a draft pin
  // (search / link / my location / map) saved after the address.
  const [config, setConfig] = useState<GeoConfig | null>(null);
  const [geoReady, setGeoReady] = useState(false);
  const [geo, setGeo] = useState<SavedGeo | null>(null);
  const [draftPin, setDraftPin] = useState<PickedLocation | null>(null);
  const [draftMeta, setDraftMeta] = useState<DraftMeta | null>(null);
  const [mapOff, setMapOff] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [geoNote, setGeoNote] = useState<string | null>(null);

  const [ask, setAsk] = useState<{ text: string; yes: string; no: string; resolve: (v: boolean) => void } | null>(null);
  const confirmInline = (text: string, yes: string, no: string) =>
    new Promise<boolean>((resolve) => setAsk({ text, yes, no, resolve }));

  // Populate modal fields when opened
  useEffect(() => {
    if (!open) return;

    setFlatNo("");
    setLine1(address?.line1 || "");
    setLine2(address?.line2 || "");
    setLandmark(address?.landmark || "");
    setIsDefault(Boolean(address?.is_default));
    if (address?.location && typeof address.location === "object") {
      knownLoc.current.set(String(address.location.pincode), address.location);
      setSelectedLocation(address.location);
      setPincode(String(address.location.pincode));
    } else {
      setSelectedLocation(null);
      setPincode(String(address?.pincode || "").replace(/\D/g, "").slice(0, 6));
    }
    setPincodeError(null);
    setError(null);
    setFieldErrors({});
    setFlatHint(false);
    setLine1Hint(false);
    lastFill.current = { line1: "", line2: "" };
    setPincodeNote(null);
    setPinOffer(null);
    keptPins.current = new Set();
    if (dragCheck.current) clearTimeout(dragCheck.current);
    setAsk(null);

    setGeo(savedGeo(address));
    setDraftPin(null);
    setDraftMeta(null);
    setMapOff(false);
    setPickerOpen(false);
    setGeoNote(null);
    getGeoConfig().then((c) => {
      setConfig(c);
      setGeoReady(address?.id ? "geo" in address : c.available);
    });
  }, [open, address]);

  const refreshGeo = async () => {
    if (!address?.id) return;
    try {
      const a: any = await customerApi.get(`client/addresses/${address.id}/`);
      setGeo(savedGeo(a));
    } catch {
      /* keep what we have */
    }
  };

  // Pincode lookup (one path for typing, search prefill, map and my location)
  useEffect(() => {
    setPincodeError(null);
    if (pincode.length !== 6) {
      setSelectedLocation(null);
      return;
    }
    if (selRef.current && String(selRef.current.pincode) === pincode) return;
    const known = knownLoc.current.get(pincode);
    if (known) {
      setSelectedLocation(known);
      return;
    }
    let alive = true;
    setPincodeBusy(true);
    findPincode(pincode)
      .then((loc) => {
        if (!alive) return;
        setSelectedLocation(loc);
        if (loc) {
          knownLoc.current.set(pincode, loc);
          setFieldErrors((f) => ({ ...f, location: undefined }));
        } else setPincodeError("We don't recognise this pincode.");
      })
      .catch(() => alive && setPincodeError("Couldn't check the pincode. Please try again."))
      .finally(() => alive && setPincodeBusy(false));
    return () => {
      alive = false;
    };
  }, [pincode]);

  // Fill the pincode from a known master row (City / State follow)
  const chooseLocation = (loc: LocationOption | null) => {
    if (loc) {
      knownLoc.current.set(String(loc.pincode), loc);
      setSelectedLocation(loc);
      setPincode(String(loc.pincode));
      setFieldErrors((f) => ({ ...f, location: undefined }));
    } else {
      setSelectedLocation(null);
      setPincode("");
    }
  };

  // The pin's pincode (from our backend) vs the form's pincode.
  // Empty form → fill it; different → Replace / Keep; not in our list → say so.
  async function offerPincode(lat: number, lng: number, postal: string | null, loc: LocationOption | null) {
    const pc = postal || loc?.pincode || null;
    if (!pc) return;
    const master = await pincodeMasterFor(pc, loc);
    const cur = selRef.current;
    if (!cur) {
      if (master) {
        chooseLocation(master);
        setPincodeNote("Pincode taken from the map, please check.");
      } else {
        setPincodeNote(`Your pin is in ${pc}, which isn't in our pincode list. Please enter your pincode.`);
      }
      setPinOffer(null);
      return;
    }
    if (String(cur.pincode) === String(pc)) {
      setPinOffer(null);
      return;
    }
    const key = `${pinKey(lat, lng)}|${cur.pincode}`;
    if (keptPins.current.has(key)) return;
    setPinOffer({ key, postal: pc, loc: master, current: String(cur.pincode) });
  }

  async function checkPinPincode(c: PickedLocation) {
    if (c.postal_checked) return offerPincode(c.lat, c.lng, c.postal_code ?? null, c.postal_location ?? null);
    try {
      const r = await reverseFull(c.lat, c.lng);
      await offerPincode(c.lat, c.lng, r.postal_code, r.prefill?.location ?? null);
    } catch {
      /* no pincode check without the lookup */
    }
  }

  // Search box → prefill + draft pin
  const applyPick = async (p: AddressPick) => {
    const pf = p.prefill || {};
    const area = p.kind === "area";
    // An area goes into line 2 and line 1 stays empty
    const areaLine = [pf.line1 || p.main_text || "", pf.line2 || ""]
      .map((x) => x.trim())
      .filter((x, i, a) => x && a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)
      .join(", ");
    const nextLine1 = area ? "" : p.source === "suggestion" ? (pf.line1 || p.main_text || "").slice(0, 255) : null; // null = untouched
    const nextLine2 = (area ? areaLine : pf.line2 || "").slice(0, 255) || null;

    // The customer's own text (typed, or the saved address) that this pick would overwrite → ask once
    const cur = linesRef.current;
    const own =
      (!!cur.line1.trim() && cur.line1 !== lastFill.current.line1) || (!!cur.line2.trim() && cur.line2 !== lastFill.current.line2);
    let mode: "fill" | "replace" | "pin" = "fill";
    if (own && (nextLine1 !== null || nextLine2 !== null)) {
      const name = p.main_text || (p.source === "device" ? "your current location" : "this place");
      mode = (await confirmInline(`Replace the address with ${name}?`, "Replace address", "Only move the pin")) ? "replace" : "pin";
    }

    const pin: PickedLocation =
      p.source === "suggestion"
        ? { method: "search", lat: p.lat, lng: p.lng, place_id: p.place_id, text: p.main_text }
        : p.source === "device"
          ? { method: "device", lat: p.lat, lng: p.lng, accuracy_m: p.accuracy_m ?? null }
          : p.source === "link"
            ? { method: "link", lat: p.lat, lng: p.lng, link: p.text }
            : { method: "coordinates", lat: p.lat, lng: p.lng, text: p.text };
    setDraftPin(pin);
    setDraftMeta({ kind: p.kind, name: p.main_text, source: p.source });
    if (mode === "pin") {
      // Text stays; if the new pin is in another pincode, say so (Replace / Keep)
      if (pf.location && pf.location_match !== "none" && selRef.current) offerPincode(p.lat, p.lng, pf.location.pincode, pf.location);
      else if (selRef.current) checkPinPincode(pin);
      return;
    } // text stays as it is; the move-pin distance confirm runs on save

    const l1 = nextLine1 !== null ? nextLine1 : mode === "replace" ? "" : cur.line1;
    const l2 = nextLine2 !== null ? nextLine2 : mode === "replace" ? "" : cur.line2;
    setLine1(l1);
    setLine2(l2);
    lastFill.current = { line1: l1, line2: l2 };
    if (l1) setFieldErrors((f) => ({ ...f, line1: undefined }));

    // Pincode (City / State follow): empty or Replace → from the place; else Replace / Keep offer
    let focusPincode = false;
    const hasLoc = !!(pf.location && pf.location_match !== "none");
    if (mode === "replace" || !selRef.current) {
      if (hasLoc) {
        chooseLocation(pf.location!);
        setPincodeNote(pf.location_match === "reverse" ? "Pincode taken from the map, please check." : null);
      } else if (p.prefill) {
        chooseLocation(null);
        setPincodeNote("We couldn't match the pincode for this place. Please enter your pincode.");
        focusPincode = true;
      }
    } else if (hasLoc) {
      offerPincode(p.lat, p.lng, pf.location!.pincode, pf.location!);
    }

    if (mode === "replace") setFlatNo("");
    setFlatHint(true);
    setLine1Hint(area);
    setTimeout(() => (focusPincode ? pincodeRef.current : area ? line1Ref.current : flatRef.current)?.focus(), 0);
  };

  // Save the draft pin on a saved address. Returns a note when it wasn't saved.
  async function postPin(addressId: number, pin: PickedLocation): Promise<{ saved: boolean; note: string | null }> {
    let body: GeoBody = toBody(pin);
    for (let i = 0; i < 3; i++) {
      try {
        const res = await saveMyAddressLocation(addressId, body);
        const w = saveWarnings(res);
        return { saved: true, note: w[0] || null };
      } catch (e) {
        const ge = geoErr(e);
        if (ge.status === 409 && !body.replace) {
          const dist = formatDistance(ge.data?.distance_m);
          const ok = await confirmInline(
            `Update your saved location?${dist ? ` The new pin is ${dist} away.` : ""}`,
            "Yes, update",
            "Keep old pin"
          );
          if (!ok) return { saved: false, note: null };
          body = { ...body, replace: true };
          continue;
        }
        if (ge.code === "outside_india" && !body.allow_outside_india) {
          const ok = await confirmInline(ge.message || "This location is outside India. Save it anyway?", "Yes, save it", "Don't save the pin");
          if (!ok) return { saved: false, note: null };
          body = { ...body, allow_outside_india: true };
          continue;
        }
        return { saved: false, note: `Your address was saved, but the location wasn't: ${ge.message}` };
      }
    }
    return { saved: false, note: "Your address was saved, but the location wasn't." };
  }

  const handleSave = async () => {
    const errs: typeof fieldErrors = {};
    if (!joinLine1(flatNo, line1)) errs.line1 = "Please enter your building / society and street.";
    if (!selectedLocation)
      errs.location = pincode.length < 6 ? "Please enter your 6-digit pincode." : pincodeError || "We don't recognise this pincode.";
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;

    setLoading(true);
    setError(null);

    if (linkMode) {
      let body: LinkSubmitBody = {
        line1: joinLine1(flatNo, line1),
        line2: line2.trim(),
        landmark: landmark.trim(),
        pincode: String(selectedLocation!.pincode),
        pin: draftPin ? { choice: "new", ...toBody(draftPin) } : { choice: "keep" },
      };
      try {
        for (let i = 0; i < 2; i++) {
          try {
            await linkMode.onSubmit(body);
            return;
          } catch (e) {
            const ge = geoErr(e);
            if (ge.code === "outside_india" && body.pin.choice === "new" && !body.pin.allow_outside_india) {
              const ok = await confirmInline(ge.message || "This location is outside India. Save it anyway?", "Yes, save it", "Go back");
              if (!ok) return;
              body = { ...body, pin: { ...body.pin, allow_outside_india: true } };
              continue;
            }
            const f = ge.data?.fields || {};
            if (f.line1 || f.pincode || f.location) {
              setFieldErrors({ line1: f.line1 ? String(f.line1) : undefined, location: f.pincode || f.location ? String(f.pincode || f.location) : undefined });
              return;
            }
            if (f.landmark || f.line2) {
              setError(String(f.landmark || f.line2));
              return;
            }
            setError(ge.message);
            return;
          }
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    const payload: any = {
      line1: joinLine1(flatNo, line1),
      line2: line2.trim(),
      is_default: isDefault,
      location_id: selectedLocation!.id,
    };
    // The client create endpoint requires user_id; Account → Addresses doesn't pass one
    const ownId = (() => {
      try {
        return JSON.parse(localStorage.getItem("user") || "null")?.id ?? null;
      } catch {
        return null;
      }
    })();
    if (customerId) payload.user_id = customerId;
    else if (!address?.id && ownId) payload.user_id = ownId;

    try {
      let saved: any = address?.id
        ? await customerApi.patch(`client/addresses/${address.id}/`, payload)
        : await customerApi.post(`client/addresses/`, payload);

      let note: string | null = null;
      if (draftPin && saved?.id) {
        const r = await postPin(saved.id, draftPin);
        note = r.note;
        if (r.saved) {
          try {
            saved = await customerApi.get(`client/addresses/${saved.id}/`);
          } catch {
            /* the list refresh will pick it up */
          }
        }
      }

      onSaved?.(saved, { geoNote: note });
      onClose();
    } catch (err: any) {
      console.error("Save Address Error", err);
      setError(err?.message || "Failed to save address");
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  const showMiniMap = !!draftPin && !!config?.browser_key && !mapOff;
  const draftText = (() => {
    if (!draftPin || !draftMeta) return null;
    if (draftMeta.kind === "area") return "Approximate pin (area). Adjust it on the map so our phlebotomist finds your gate.";
    if (draftMeta.kind === "place") return `Pin set from search: ${draftMeta.name || "your place"}. Drag it to your gate if needed.`;
    if (draftMeta.source === "device") return `Pin set from your current location${draftPin.accuracy_m != null ? ` (±${draftPin.accuracy_m} m)` : ""}.`;
    if (draftMeta.kind === "point") return `Pin set from your ${draftMeta.source === "link" ? "link" : "coordinates"}.`;
    return "Pin ready. It's saved with your address.";
  })();
  const inputCls = (bad?: string) => `w-full border px-3 py-2 rounded ${bad ? "border-red-400" : ""}`;

  return (
    <div className={linkMode ? "relative" : "fixed inset-0 z-50 flex items-center justify-center"}>
      {/* Backdrop */}
      {!linkMode && <div className="absolute inset-0 bg-black/40" onClick={onClose} />}

      {/* Modal (inline card on the link page) */}
      <div
        className={
          linkMode
            ? "relative w-full rounded-lg border bg-white p-4 shadow-sm sm:p-5"
            : "relative bg-white rounded-lg shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 z-10"
        }
      >
        {/* Header */}
        {linkMode ? (
          <div className="mb-4">{linkMode.greeting}</div>
        ) : (
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">{address ? "Edit Address" : "Add Address"}</h2>
            <button onClick={onClose} aria-label="Close">
              <X className="w-5 h-5 text-gray-500 hover:text-gray-800" />
            </button>
          </div>
        )}

        {error && !linkMode && <p className="text-sm text-red-600 mb-2">{error}</p>}

        {/* Search (hidden without a Maps key) */}
        <AddressSearchBox onPick={applyPick} nearAddressId={linkMode ? null : address?.id ?? null} autoFocus={!linkMode} />

        {/* Flat / house no. (UI only: saved at the start of line 1) */}
        <label htmlFor="addr-flat" className="block text-sm mb-1">Flat / house no.</label>
        <input
          id="addr-flat"
          ref={flatRef}
          name="dp-flat"
          autoComplete="dp-flat"
          value={flatNo}
          maxLength={60}
          placeholder={address?.id || linkMode ? "Only if it's not already in the line below" : "e.g. A-1203"}
          onChange={(e) => setFlatNo(e.target.value)}
          className={inputCls()}
        />
        {flatHint && !flatNo.trim() ? <p className="mt-1 mb-3 text-xs text-amber-700">Add your flat / house no.</p> : <div className="mb-3" />}

        <label htmlFor="addr-line1" className="block text-sm mb-1">Building / society, street *</label>
        <input
          id="addr-line1"
          ref={line1Ref}
          name="dp-line1"
          autoComplete="dp-line1"
          value={line1}
          maxLength={255}
          onChange={(e) => {
            setLine1(e.target.value);
            setLine1Hint(false);
            setFieldErrors((f) => ({ ...f, line1: undefined }));
          }}
          className={inputCls(fieldErrors.line1)}
        />
        {fieldErrors.line1 ? (
          <p className="mt-1 mb-3 text-xs text-red-600">{fieldErrors.line1}</p>
        ) : line1Hint && !line1.trim() ? (
          <p className="mt-1 mb-3 text-xs text-amber-700">Add your building / society</p>
        ) : (
          <div className="mb-3" />
        )}

        <label htmlFor="addr-line2" className="block text-sm mb-1">{linkMode ? "Area / locality" : "Area / locality, landmark"}</label>
        <input
          id="addr-line2"
          name="dp-line2"
          autoComplete="dp-line2"
          value={line2}
          maxLength={255}
          onChange={(e) => {
            setLine2(e.target.value);
          }}
          className={`${inputCls()} mb-3`}
        />

        {linkMode && (
          <>
            <label htmlFor="addr-landmark" className="block text-sm mb-1">Landmark</label>
            <input
              id="addr-landmark"
              name="dp-landmark"
              autoComplete="dp-landmark"
              value={landmark}
              maxLength={150}
              placeholder="e.g. Near City Hospital"
              onChange={(e) => setLandmark(e.target.value)}
              className={`${inputCls()} mb-3`}
            />
          </>
        )}

        {/* Pincode → City / State (read-only, from our pincode master) */}
        <label htmlFor="addr-pincode" className="block text-sm mb-1">Pincode *</label>
        <input
          id="addr-pincode"
          name="dp-address-pincode"
          ref={pincodeRef}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          autoComplete="dp-pincode"
          placeholder="6-digit pincode"
          value={pincode}
          aria-invalid={!!(fieldErrors.location || pincodeError)}
          aria-describedby="addr-pincode-msg"
          onChange={(e) => {
            setPincode(e.target.value.replace(/\D/g, "").slice(0, 6));
            setPinOffer(null);
            setPincodeNote(null);
          }}
          className={inputCls(fieldErrors.location || pincodeError || undefined)}
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="min-w-0">
            <label htmlFor="addr-city" className="block text-sm mb-1">City</label>
            <input
              id="addr-city"
              name="dp-city"
              autoComplete="dp-city"
              readOnly
              tabIndex={-1}
              value={selectedLocation ? titleCase(selectedLocation.city) : ""}
              className="w-full rounded border bg-gray-50 px-3 py-2 text-gray-700"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="addr-state" className="block text-sm mb-1">State</label>
            <input
              id="addr-state"
              name="dp-state"
              autoComplete="dp-state"
              readOnly
              tabIndex={-1}
              value={selectedLocation ? titleCase(selectedLocation.state) : ""}
              className="w-full rounded border bg-gray-50 px-3 py-2 text-gray-700"
            />
          </div>
        </div>
        <div id="addr-pincode-msg">
          {pincodeBusy && <p className="mt-1 text-xs text-gray-500">Checking pincode…</p>}
          {pincodeError && !fieldErrors.location && <p className="mt-1 text-xs text-red-600">{pincodeError}</p>}
        </div>
        {fieldErrors.location && <p className="mt-1 text-xs text-red-600">{fieldErrors.location}</p>}
        {pincodeNote && <p className="mt-1 text-xs text-amber-700">{pincodeNote}</p>}
        {pinOffer && selectedLocation && (
          <PincodeOfferBox
            offer={pinOffer}
            onReplace={() => {
              if (pinOffer.loc) {
                chooseLocation(pinOffer.loc);
                setPincodeNote("Pincode changed to match your pin.");
              }
              setPinOffer(null);
            }}
            onKeep={() => {
              keptPins.current.add(pinOffer.key);
              setPinOffer(null);
            }}
          />
        )}

        {/* Location on map (optional) */}
        {geoReady && (
          <div className="mt-4 rounded-lg border p-3">
            <div className="text-sm font-medium text-gray-900">
              Location on map {!(linkMode && geo) && <span className="font-normal text-gray-500">(optional)</span>}
            </div>

            {/* Link page with a saved pin: Keep current / Set new */}
            {linkMode && geo && (
              <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Location">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!draftPin}
                  onClick={() => {
                    setDraftPin(null);
                    setDraftMeta(null);
                    setPinOffer(null);
                  }}
                  className={`min-h-[44px] rounded border px-2 text-sm font-medium ${!draftPin ? "border-primary bg-sky-50 text-primary" : "text-gray-700 hover:bg-gray-50"}`}
                >
                  Keep current location
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!!draftPin}
                  onClick={() => setPickerOpen(true)}
                  className={`min-h-[44px] rounded border px-2 text-sm font-medium ${draftPin ? "border-primary bg-sky-50 text-primary" : "text-gray-700 hover:bg-gray-50"}`}
                >
                  Set new location
                </button>
              </div>
            )}

            {draftPin ? (
              <p className={`mt-1 text-sm ${draftMeta?.kind === "area" ? "text-amber-800" : "text-gray-600"}`}>
                {draftMeta?.kind === "area" && <AlertTriangle className="mr-1 inline h-4 w-4 align-[-3px]" />}
                {draftText}
              </p>
            ) : linkMode && geo ? (
              <p className="mt-2 text-sm text-gray-600">We'll keep your saved location. If the pin isn't at your gate, drag it or tap Set new location.</p>
            ) : address?.id && geo ? (
              <p className={`mt-1 text-sm ${geo.stale ? "text-amber-800" : "text-gray-600"}`}>
                {geo.stale
                  ? "Your address changed. Please confirm your location."
                  : `Location saved${geo.accuracy_m != null ? ` (±${geo.accuracy_m} m)` : ""}`}
              </p>
            ) : (
              <p className="mt-1 text-sm text-gray-600">Helps our phlebotomist find you.</p>
            )}
            {geoNote && <p className="mt-1 text-sm text-amber-800">{geoNote}</p>}

            {/* Link page, keeping the saved pin: show it; dragging it makes it a new pin */}
            {linkMode && geo && !draftPin && config?.browser_key && !mapOff && (
              <div className="mt-2">
                <LocationMap
                  apiKey={config.browser_key}
                  mapId={config.map_id}
                  center={{ lat: geo.lat, lng: geo.lng }}
                  zoom={17}
                  pin={{ lat: geo.lat, lng: geo.lng }}
                  onMove={(lat, lng) => {
                    setDraftPin({ method: "pin", lat, lng });
                    setDraftMeta({ kind: "manual" });
                    if (dragCheck.current) clearTimeout(dragCheck.current);
                    dragCheck.current = setTimeout(() => checkPinPincode({ method: "pin", lat, lng }), 700);
                  }}
                  onUnavailable={() => setMapOff(true)}
                />
              </div>
            )}

            {/* Q3: the map opens by itself after a search, to check the pin */}
            {showMiniMap && draftPin && (
              <div className="mt-2">
                <LocationMap
                  apiKey={config!.browser_key as string}
                  mapId={config!.map_id}
                  center={{ lat: draftPin.lat, lng: draftPin.lng }}
                  zoom={17}
                  pin={{ lat: draftPin.lat, lng: draftPin.lng }}
                  onMove={(lat, lng) => {
                    setDraftPin({ method: "pin", lat, lng });
                    setDraftMeta({ kind: "manual" });
                    // one lookup after the pin settles
                    if (dragCheck.current) clearTimeout(dragCheck.current);
                    dragCheck.current = setTimeout(() => checkPinPincode({ method: "pin", lat, lng }), 700);
                  }}
                  onUnavailable={() => setMapOff(true)}
                />
                <p className="mt-1 text-xs text-gray-500">Drag the pin or tap the map to move it to your gate.</p>
              </div>
            )}

            <div className="mt-2 flex flex-wrap gap-2">
              {!showMiniMap && !(linkMode && geo && !draftPin) && (
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded border border-primary px-3 text-sm font-medium text-primary hover:bg-sky-50"
                >
                  <MapPin className="h-4 w-4" />
                  {draftPin ? "Adjust on map" : geo ? "Update location" : "Set location on map"}
                </button>
              )}
              {draftPin && !(linkMode && geo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftPin(null);
                    setDraftMeta(null);
                  }}
                  className="min-h-[36px] rounded border px-3 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Don't use this pin
                </button>
              )}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-gray-500">{CONSENT_TEXT}</p>

            <LocationPicker
              open={pickerOpen}
              onClose={() => setPickerOpen(false)}
              // A saved address with no draft saves straight away; otherwise the pin comes back here
              addressId={!linkMode && address?.id && !draftPin ? address.id : null}
              geo={!linkMode && address?.id && !draftPin ? geo : null}
              initialPick={draftPin}
              addressPincode={selectedLocation?.pincode ?? null}
              areaHint={selectedLocation ? `${selectedLocation.pincode} ${selectedLocation.city}` : null}
              onPicked={(p) => {
                setDraftPin(p);
                setDraftMeta({ kind: "manual" });
                checkPinPincode(p);
              }}
              onSaved={(res) => {
                const w = saveWarnings(res);
                setGeoNote(w[0] || null);
                if (res?.pincode_replaced) {
                  chooseLocation(res.pincode_replaced);
                  setPinOffer(null);
                  setPincodeNote(`Pincode changed to ${res.pincode_replaced.pincode} to match your pin.`);
                }
                refreshGeo();
              }}
            />
          </div>
        )}

        {/* Default toggle */}
        {!linkMode && (
          <label className="flex items-center gap-2 mt-4 text-sm">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
            Set as default address
          </label>
        )}

        {linkMode && error && (
          <p role="alert" className="mt-4 text-sm text-red-600">
            {error}
          </p>
        )}

        {/* Actions */}
        <div className="flex gap-2 mt-5">
          {!linkMode && (
            <button onClick={onClose} className="flex-1 border py-2 rounded">
              Cancel
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={loading || pincodeBusy}
            className="
    flex-1 rounded py-2 text-white font-medium
    transition-all
    bg-primary
    disabled:opacity-60 disabled:cursor-not-allowed

    hover:bg-gradient-to-r hover:from-primary hover:to-secondary
    hover:shadow-sm
    active:scale-[.98]
  "
          >
            {loading ? "Saving..." : linkMode ? "Save" : address ? "Update" : "Save"}
          </button>
        </div>
      </div>

      {/* Inline confirm (pin move / outside India) */}
      {ask && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-4">
          <div role="alertdialog" aria-modal="true" className="w-full max-w-sm rounded-lg bg-white p-4 shadow-xl">
            <p className="text-sm text-gray-800">{ask.text}</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="min-h-[40px] flex-1 rounded border text-sm"
                onClick={() => {
                  ask.resolve(false);
                  setAsk(null);
                }}
              >
                {ask.no}
              </button>
              <button
                type="button"
                className="min-h-[40px] flex-1 rounded bg-primary text-sm font-medium text-white"
                onClick={() => {
                  ask.resolve(true);
                  setAsk(null);
                }}
              >
                {ask.yes}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
