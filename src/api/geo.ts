// src/api/geo.ts
// Saved location (pin) for the customer's own addresses.
// All parsing and Google lookups happen on our backend (client/geo/*). The browser
// only loads the Maps JavaScript API to show the map, with the key served at
// runtime by geo/config/ (never a VITE_ variable).
import { customerApi } from "./axios";

export type GeoMethod = "device" | "pin" | "link" | "coordinates" | "search";

/** The fields of address.geo the website uses (no source / who saved it). */
export interface SavedGeo {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  stale: boolean;
}

export interface GeoConfig {
  browser_key: string | null;
  map_id: string | null;
  available: boolean;
}

export interface PickedLocation {
  lat: number;
  lng: number;
  method: GeoMethod;
  accuracy_m?: number | null;
  link?: string;
  text?: string;
  place_id?: string;
  label?: string;
}

export interface GeoBody {
  method: GeoMethod;
  lat?: number;
  lng?: number;
  accuracy_m?: number | null;
  link?: string;
  text?: string;
  place_id?: string;
  session?: string;
  replace?: boolean;
  allow_outside_india?: boolean;
}

export interface Place {
  label: string;
  lat: number;
  lng: number;
  place_id?: string;
}

export interface Suggestion {
  place_id: string;
  label: string;
  secondary?: string;
}

let configPromise: Promise<GeoConfig> | null = null;

export function getGeoConfig(): Promise<GeoConfig> {
  if (!configPromise) {
    configPromise = customerApi
      .get("geo/config/")
      .then((r: any) => ({ browser_key: r?.browser_key || null, map_id: r?.map_id || null, available: true }))
      .catch((e: any) => {
        configPromise = null;
        return { browser_key: null, map_id: null, available: e?.status !== 404 };
      });
  }
  return configPromise;
}

export interface GeoErr {
  status?: number;
  code?: string;
  message: string;
  data?: any;
}

export function geoErr(e: any): GeoErr {
  const status: number | undefined = e?.status;
  const data = e?.data;
  const code: string | undefined = data && typeof data === "object" ? data.code : undefined;
  if (status === undefined) {
    return {
      message:
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "You seem to be offline. Check your internet connection and try again."
          : "We couldn't connect. Please check your internet connection and try again.",
    };
  }
  let message: string = (data && (data.detail || data.message)) || "";
  if (status === 503 || code === "geo_search_unavailable") {
    message = message || "Address search isn't available right now. Paste a map link or use your current location instead.";
  } else if (status === 429) {
    message = message || "Too many tries. Please wait a minute and try again.";
  }
  return { status, code, message: message || "Something went wrong. Please try again.", data };
}

export type ParseResult =
  | { kind: "link" | "coordinates"; lat: number; lng: number; outside_india?: boolean }
  | { kind: "address"; query?: string };

export const parseLocation = (text: string): Promise<ParseResult> => customerApi.post("client/geo/parse/", { text });

export async function searchLocations(q: string, near?: number | null): Promise<Place[]> {
  const p = new URLSearchParams({ q });
  if (near) p.set("near", String(near));
  const r: any = await customerApi.get(`client/geo/search/?${p}`);
  return (r?.results ?? r ?? []) as Place[];
}

export async function suggestLocations(q: string, session: string, near?: number | null): Promise<Suggestion[]> {
  const p = new URLSearchParams({ q, session });
  if (near) p.set("near", String(near));
  const r: any = await customerApi.get(`client/geo/autocomplete/?${p}`);
  return (r?.results ?? r?.suggestions ?? r ?? []) as Suggestion[];
}

export async function placeDetails(placeId: string, session: string): Promise<Place> {
  const p = new URLSearchParams({ place_id: placeId, session });
  const r: any = await customerApi.get(`client/geo/place/?${p}`);
  return { lat: Number(r.lat), lng: Number(r.lng), label: r.label || r.formatted_address || "", place_id: placeId };
}

/** Where to centre the map for one of my addresses (pin / pincode area / India). Never 503. */
export async function mapCenter(addressId: number): Promise<{ lat: number; lng: number; kind: string } | null> {
  const r: any = await customerApi.get(`client/geo/center/?near=${encodeURIComponent(String(addressId))}`);
  return r && typeof r.lat === "number" ? { lat: r.lat, lng: r.lng, kind: r.kind || "area" } : null;
}

export async function reverseLookup(lat: number, lng: number): Promise<string | null> {
  const p = new URLSearchParams({ lat: lat.toFixed(6), lng: lng.toFixed(6) });
  const r: any = await customerApi.get(`client/geo/reverse/?${p}`);
  return r?.label || r?.formatted_address || null;
}

export const saveMyAddressLocation = (addressId: number, body: GeoBody): Promise<any> =>
  customerApi.post(`client/addresses/${addressId}/geo/`, body);

export function toBody(c: PickedLocation, session?: string): GeoBody {
  const b: GeoBody = { method: c.method, lat: c.lat, lng: c.lng };
  if (c.method === "device" && c.accuracy_m != null) b.accuracy_m = Math.round(c.accuracy_m);
  if (c.method === "link" && c.link) b.link = c.link;
  if (c.method === "coordinates" && c.text) b.text = c.text;
  if (c.method === "search") {
    // The server re-resolves place_id; without one, save the point as a map pin.
    if (!c.place_id) return { method: "pin", lat: c.lat, lng: c.lng };
    b.place_id = c.place_id;
    if (c.text) b.text = c.text;
    if (session) b.session = session;
  }
  return b;
}

/**
 * Save a pin on one of my addresses, asking the customer the two short questions
 * the server may need: "Update your saved location?" and outside India.
 * Returns true when saved.
 */
export async function saveWithConfirms(
  addressId: number,
  body: GeoBody,
  ask: (question: string) => Promise<boolean>
): Promise<{ ok: true; res: any } | { ok: false; message: string | null }> {
  let b = { ...body };
  for (let i = 0; i < 3; i++) {
    try {
      const res = await saveMyAddressLocation(addressId, b);
      return { ok: true, res };
    } catch (e) {
      const ge = geoErr(e);
      if (ge.status === 409 && !b.replace) {
        if (!(await ask("Update your saved location?"))) return { ok: false, message: null };
        b = { ...b, replace: true };
        continue;
      }
      if (ge.code === "outside_india" && !b.allow_outside_india) {
        if (!(await ask(ge.message || "This location is outside India. Save it anyway?"))) return { ok: false, message: null };
        b = { ...b, allow_outside_india: true };
        continue;
      }
      return { ok: false, message: ge.message };
    }
  }
  return { ok: false, message: "Something went wrong. Please try again." };
}

export const coordText = (lat: number, lng: number) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
export const viewOnMapsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;

export function newSession(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    /* ignore */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** The pin on an address object, or null (also null on an older API without geo). */
export function savedGeo(addr: any): SavedGeo | null {
  const g = addr?.geo;
  if (!g || typeof g.lat !== "number") return null;
  return { lat: g.lat, lng: g.lng, accuracy_m: g.accuracy_m ?? null, stale: !!g.stale };
}

/** Server warnings on a successful save (e.g. low accuracy), as sentences. */
export function saveWarnings(res: any): string[] {
  const w = Array.isArray(res?.warnings) ? res.warnings : res?.warning ? [res.warning] : [];
  return w.map((x: any) => (typeof x === "string" ? x : x?.detail || x?.message)).filter(Boolean);
}
