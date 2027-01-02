// src/api/geo.ts
// Saved location (pin) for the customer's own addresses.
// All parsing and Google lookups happen on our backend (client/geo/*). The browser
// only loads the Maps JavaScript API to show the map, with the key served at
// runtime by geo/config/ (never a VITE_ variable).
import { customerApi, publicApi } from "./axios";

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
  /** Picker → form only (not sent): the pin's pincode from the reverse lookup. */
  postal_checked?: boolean;
  postal_code?: string | null;
  postal_location?: LocationOption | null;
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
  main_text?: string;
  secondary_text?: string;
  secondary?: string;
  kind?: "place" | "area";
}

export interface LocationOption {
  id: number;
  pincode: string;
  city: string;
  state: string;
}

/** Address fields built on the server from a Google place / reverse lookup. */
export interface Prefill {
  line1?: string;
  line2?: string;
  pincode?: string | null;
  location?: LocationOption | null;
  location_match?: "exact" | "reverse" | "none";
}

/**
 * Link mode: the public "confirm your address" page (/location/:token). Every
 * geo and pincode call goes to the token-scoped public endpoints (token in the
 * POST body, never in a URL), and the Maps key comes from the link's view
 * response. Set while that page is mounted; null everywhere else.
 */
let linkMode: { token: string; config: GeoConfig } | null = null;

export function setGeoLinkMode(m: { token: string; browser_key: string | null; map_id: string | null } | null) {
  linkMode = m ? { token: m.token, config: { browser_key: m.browser_key, map_id: m.map_id, available: true } } : null;
  configPromise = null;
}

export const inLinkMode = () => !!linkMode;

const linkPost = (path: string, body: Record<string, unknown>): Promise<any> =>
  publicApi.post(`public/location-link/${path}/`, { ...body, token: linkMode!.token });

let configPromise: Promise<GeoConfig> | null = null;

export function getGeoConfig(): Promise<GeoConfig> {
  if (linkMode) return Promise.resolve(linkMode.config);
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

/** Geo lookups are POST with a JSON body: customer text and coordinates stay out of URLs and logs. */
function geoPost(path: "search" | "autocomplete" | "place" | "reverse" | "center", body: Record<string, unknown>): Promise<any> {
  // Link mode: the server forces `near` to the link's address
  if (linkMode) return linkPost(`geo/${path}`, body);
  return customerApi.post(`client/geo/${path}/`, body);
}

export const parseLocation = (text: string): Promise<ParseResult> =>
  linkMode ? linkPost("geo/parse", { text }) : customerApi.post("client/geo/parse/", { text });

export async function searchLocations(q: string, near?: number | null): Promise<Place[]> {
  if (linkMode) {
    // No free search on the link: centre on the link's address (pin or pincode area)
    const c: any = await geoPost("center", {});
    return c && typeof c.lat === "number" && c.kind !== "country" ? [{ label: "", lat: c.lat, lng: c.lng }] : [];
  }
  const r: any = await geoPost("search", { q, ...(near ? { near } : {}) });
  return (r?.results ?? r ?? []) as Place[];
}

export async function suggestLocations(q: string, session: string, near?: number | null): Promise<Suggestion[]> {
  const r: any = await geoPost("autocomplete", { q, session, ...(near ? { near } : {}) });
  return (r?.results ?? r?.suggestions ?? r ?? []) as Suggestion[];
}

export async function placeDetails(
  placeId: string,
  session: string,
  mainText?: string | null
): Promise<Place & { kind?: "place" | "area"; prefill?: Prefill | null }> {
  const r: any = await geoPost("place", { place_id: placeId, session, ...(mainText ? { main_text: mainText.slice(0, 120) } : {}) });
  return {
    lat: Number(r.lat),
    lng: Number(r.lng),
    label: r.label || r.formatted_address || "",
    place_id: placeId,
    kind: r.kind,
    prefill: r.prefill ?? null,
  };
}

/** Where to centre the map for one of my addresses (pin / pincode area / India). Never 503. */
export async function mapCenter(addressId: number): Promise<{ lat: number; lng: number; kind: string } | null> {
  const r: any = await geoPost("center", { near: addressId });
  return r && typeof r.lat === "number" ? { lat: r.lat, lng: r.lng, kind: r.kind || "area" } : null;
}

export async function reverseLookup(lat: number, lng: number): Promise<string | null> {
  return (await reverseFull(lat, lng)).label;
}

/** "Near: …", the point's pincode, and an address prefill without line1. */
export async function reverseFull(
  lat: number,
  lng: number
): Promise<{ label: string | null; postal_code: string | null; prefill: Prefill | null }> {
  const r: any = await geoPost("reverse", { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
  return { label: r?.label || r?.formatted_address || null, postal_code: r?.postal_code || null, prefill: r?.prefill ?? null };
}

/**
 * The pin's pincode → our pincode master row: the reverse prefill's location,
 * else the same pincode lookup the address form uses (exact match). null = not in our list.
 */
/**
 * Exact pincode → our pincode master row (pincodes are unique in the master).
 * The location search matches substrings, so keep only the row whose pincode
 * equals the 6 digits. null = not in our list; throws on network errors.
 */
export async function findPincode(pincode: string): Promise<LocationOption | null> {
  const pc = String(pincode || "").trim();
  if (!/^\d{6}$/.test(pc)) return null;
  if (linkMode) {
    try {
      const row: any = await linkPost("pincode", { pincode: pc });
      return row && row.id ? (row as LocationOption) : null;
    } catch (e: any) {
      if (e?.status === 404) return null;
      throw e;
    }
  }
  const r: any = await customerApi.get(`client/location/?search=${encodeURIComponent(pc)}`);
  const list: LocationOption[] = r?.results || r?.data?.results || r?.data || [];
  return (Array.isArray(list) ? list : []).find((x) => String(x.pincode) === pc) || null;
}

/** The pin's pincode → master row: the reverse prefill's location, else findPincode. */
export async function pincodeMasterFor(postal: string | null, loc?: LocationOption | null): Promise<LocationOption | null> {
  if (loc && loc.id && (!postal || loc.pincode === postal)) return loc;
  if (!postal) return null;
  try {
    return await findPincode(postal);
  } catch {
    return null;
  }
}

export type PincodeOffer = { key: string; postal: string; loc: LocationOption | null; current: string };
export const pinKey = (lat: number, lng: number) => `${lat.toFixed(5)},${lng.toFixed(5)}`;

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

/** "GAUTAM BUDDHA NAGAR" → "Gautam Buddha Nagar" */
export function titleCase(v?: string | null): string {
  return (v || "").toLowerCase().replace(/(^|[\s\-/(.])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

/** "201301, Gautam Buddha Nagar, Uttar Pradesh" */
export function locationLabel(l?: { pincode?: string; city?: string; state?: string } | null): string {
  if (!l) return "";
  return [l.pincode, titleCase(l.city), titleCase(l.state)].filter(Boolean).join(", ");
}

/** Flat / house no. goes at the start of line1 ("A-1203, Prestige …"), max 255. */
export function joinLine1(flat: string, line1: string): string {
  const f = flat.trim();
  const l = line1.trim();
  // Not added again when line1 already starts with it
  if (f && l.toLowerCase().startsWith(f.toLowerCase())) return l.slice(0, 255);
  return (f && l ? `${f}, ${l}` : f || l).slice(0, 255);
}
