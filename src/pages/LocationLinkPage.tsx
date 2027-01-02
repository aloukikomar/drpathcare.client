// pages/LocationLinkPage.tsx
// Public "confirm your address" page (/location/:token), no login. The customer
// checks the one address our team asked about and keeps or sets the map pin.
// - The token goes to the API only in POST bodies (never in an API URL). On
//   open it moves from the address bar to sessionStorage (URL becomes /location),
//   because Google Maps JS sends location.href to Google in its own requests.
// - No Google tag loads on this path (index.html), and the page sets noindex
//   and referrer "strict-origin" (origin only: the token is already out of the URL; a referrer-restricted Maps key needs the origin).
// - Uses the website's address form (AddressModal in link mode) with the geo
//   calls switched to the link's public endpoints (api/geo.ts setGeoLinkMode).
// - No login popup: publicApi never emits the 401 event.
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Link2Off, Loader2, MapPin } from "lucide-react";
import { publicApi } from "../api/axios";
import { setGeoLinkMode, type LocationOption } from "../api/geo";
import AddressModal, { type LinkSubmitBody } from "../components/address/AddressModal";

const SUPPORT_PHONE = "+91-8447007749";
const TOKEN_KEY = "dp_loc_link_token_v1";

/**
 * The link token, moved out of the address bar before anything else loads:
 * /location/<token> → /location, the token kept for this tab (sessionStorage)
 * so a refresh still works. Without a token in the URL, the stored one is used.
 */
function takeToken(param: string | undefined): string {
  if (param) {
    try {
      sessionStorage.setItem(TOKEN_KEY, param);
    } catch {
      /* private mode: the token lives in memory only (a refresh then shows "isn't valid") */
    }
    window.history.replaceState(window.history.state, "", "/location");
    return param;
  }
  try {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

type Gone = "locked" | "expired" | "replaced" | "invalid";
type State =
  | { kind: "loading" }
  | { kind: "form"; view: LinkView }
  | { kind: "thanks"; name: string }
  | { kind: "gone"; code: Gone }
  | { kind: "error"; message: string };

interface LinkView {
  first_name?: string | null;
  visit?: string | { date?: string | null; date_label?: string | null; slot?: string | null; text?: string | null } | null;
  address: {
    flat_building?: string | null;
    area?: string | null;
    landmark?: string | null;
    pincode?: string | null;
    city?: string | null;
    state?: string | null;
    location_id?: number | null;
  };
  pin?: { lat: number; lng: number; accuracy_m?: number | null } | null;
  browser_key?: string | null;
  map_id?: string | null;
}

/** 410 body code → one of the four screens (unknown codes read as invalid). */
function goneCode(code: unknown): Gone {
  const c = String(code || "");
  if (c === "locked" || c === "visit_done" || c === "booking_locked") return "locked";
  if (c === "expired") return "expired";
  if (c === "replaced" || c === "revoked" || c === "superseded") return "replaced";
  return "invalid";
}

function netMessage(e: any): string {
  if (e?.status === 429) return "Too many tries. Please wait a minute and try again.";
  if (e?.status === undefined)
    return typeof navigator !== "undefined" && navigator.onLine === false
      ? "You seem to be offline. Check your internet connection and try again."
      : "We couldn't connect. Please check your internet connection and try again.";
  return "Something went wrong. Please try again.";
}

/** "Sat 9 Jan, 6–8 AM" from the view's visit (text, or date + slot). */
function visitText(v: LinkView["visit"]): string | null {
  if (!v) return null;
  if (typeof v === "string") return v;
  if (v.text) return v.text;
  let d = v.date_label || "";
  if (!d && v.date) {
    const dt = new Date(`${v.date}T00:00:00`);
    d = isNaN(dt.getTime())
      ? v.date
      : dt.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  }
  return [d, v.slot].filter(Boolean).join(", ") || null;
}

/** noindex + no referrer while the page is open (index.html sets both on first load too). */
function usePrivatePageMeta() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = "Confirm your address | DrPathCare";
    const set = (name: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      const created = !el;
      if (!el) {
        el = document.createElement("meta");
        el.name = name;
        document.head.appendChild(el);
      }
      const prev = el.content;
      el.content = content;
      return () => {
        if (created) el!.remove();
        else el!.content = prev;
      };
    };
    const undoRobots = set("robots", "noindex, nofollow");
    const undoReferrer = set("referrer", "strict-origin");
    return () => {
      undoRobots();
      undoReferrer();
      document.title = prevTitle;
    };
  }, []);
}

export default function LocationLinkPage() {
  const { token: param } = useParams();
  const [token] = useState(() => takeToken(param));
  const [state, setState] = useState<State>({ kind: "loading" });
  usePrivatePageMeta();

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    if (!token || token.length < 20) {
      setState({ kind: "gone", code: "invalid" });
      return;
    }
    try {
      const view: LinkView = await publicApi.post("public/location-link/view/", { token });
      setGeoLinkMode({ token, browser_key: view.browser_key ?? null, map_id: view.map_id ?? null });
      setState({ kind: "form", view });
    } catch (e: any) {
      if (e?.status === 410 || e?.status === 404) setState({ kind: "gone", code: goneCode(e?.data?.code) });
      else setState({ kind: "error", message: netMessage(e) });
    }
  }, [token]);

  useEffect(() => {
    load();
    return () => setGeoLinkMode(null);
  }, [load]);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-lg items-center gap-2 px-4 py-3">
          <img src="/icons/logo1.png" alt="DrPathCare" className="h-8 w-auto" />
        </div>
      </header>

      <div className="mx-auto max-w-lg px-3 py-4 sm:px-4 sm:py-6">
        {state.kind === "loading" && (
          <div className="flex items-center justify-center gap-2 py-16 text-gray-600">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading your address…
          </div>
        )}

        {state.kind === "error" && (
          <div className="rounded-lg border bg-white p-5 text-center">
            <p className="text-gray-800">{state.message}</p>
            <button
              type="button"
              onClick={load}
              className="mt-4 min-h-[44px] rounded bg-primary px-5 text-sm font-medium text-white"
            >
              Try again
            </button>
          </div>
        )}

        {state.kind === "gone" && <GoneScreen code={state.code} />}

        {state.kind === "thanks" && (
          <div className="rounded-lg border bg-white p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
            <h1 className="mt-3 text-xl font-semibold text-gray-900">
              Thanks{state.name ? `, ${state.name}` : ""}!
            </h1>
            <p className="mt-2 text-gray-700">Your address is saved.</p>
            <p className="mt-1 text-sm text-gray-600">You can use the same link to make changes until your visit.</p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={load}
                className="min-h-[44px] rounded border border-primary px-5 text-sm font-medium text-primary hover:bg-sky-50"
              >
                Make more changes
              </button>
              <a href="/" className="inline-flex min-h-[44px] items-center justify-center rounded px-5 text-sm text-gray-600 hover:underline">
                Go to DrPathCare
              </a>
            </div>
          </div>
        )}

        {state.kind === "form" && (
          <LinkForm
            token={token}
            view={state.view}
            onDone={(name) => setState({ kind: "thanks", name })}
            onGone={(code) => setState({ kind: "gone", code })}
          />
        )}
      </div>
    </div>
  );
}

function LinkForm({
  token,
  view,
  onDone,
  onGone,
}: {
  token: string;
  view: LinkView;
  onDone: (name: string) => void;
  onGone: (code: Gone) => void;
}) {
  const a = view.address || {};
  const name = (view.first_name || "").trim();
  const visit = visitText(view.visit);
  const location: LocationOption | null = a.pincode
    ? { id: a.location_id ?? 0, pincode: String(a.pincode), city: a.city || "", state: a.state || "" }
    : null;
  const [address] = useState(() => ({
    line1: a.flat_building || "",
    line2: a.area || "",
    landmark: a.landmark || "",
    location,
    pincode: a.pincode || "",
    geo: view.pin && typeof view.pin.lat === "number" ? { lat: view.pin.lat, lng: view.pin.lng, accuracy_m: view.pin.accuracy_m ?? null, stale: false } : null,
  }));

  const submit = async (body: LinkSubmitBody) => {
    try {
      await publicApi.post("public/location-link/submit/", { token, ...body });
    } catch (e: any) {
      if (e?.status === 410) {
        onGone(goneCode(e?.data?.code));
        return;
      }
      if (e?.status === 429) {
        const err = new Error("Too many tries. Please wait a minute and try again.") as Error & { status?: number; data?: any };
        err.status = 429;
        throw err;
      }
      throw e;
    }
    onDone(name);
  };

  const greeting = (
    <div>
      <div className="flex items-start gap-2">
        <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <h1 className="text-lg font-semibold leading-snug text-gray-900">
          {name ? `Hi ${name}, please` : "Please"} check your address{visit ? ` for your visit on ${visit}` : ""}.
        </h1>
      </div>
      <p className="mt-1 text-sm text-gray-600">
        Correct anything that's wrong and set your location on the map, so our phlebotomist can reach you. No login needed.
      </p>
    </div>
  );

  return <AddressModal open onClose={() => {}} address={address} linkMode={{ greeting, onSubmit: submit }} />;
}

function GoneScreen({ code }: { code: Gone }) {
  const text: Record<Gone, { title: string; body: string }> = {
    locked: {
      title: "This link no longer works",
      body: "Your visit is done, so this link no longer works. Contact us if something is wrong.",
    },
    expired: { title: "This link has expired", body: "Please contact us if you still need to update your address." },
    replaced: {
      title: "This link was replaced",
      body: "This link was replaced by a newer one. Please use the latest link we sent.",
    },
    invalid: { title: "This link isn't valid", body: "Please check that you opened the full link we sent." },
  };
  const t = text[code];
  return (
    <div className="rounded-lg border bg-white p-6 text-center">
      <Link2Off className="mx-auto h-10 w-10 text-gray-400" />
      <h1 className="mt-3 text-lg font-semibold text-gray-900">{t.title}</h1>
      <p className="mt-2 text-gray-700">{t.body}</p>
      <p className="mt-4 text-sm text-gray-600">
        Need help? Call us at{" "}
        <a href={`tel:${SUPPORT_PHONE.replace(/[^+\d]/g, "")}`} className="font-medium text-primary">
          {SUPPORT_PHONE}
        </a>
      </p>
      <a href="/" className="mt-4 inline-flex min-h-[44px] items-center justify-center text-sm text-gray-600 hover:underline">
        Go to DrPathCare
      </a>
    </div>
  );
}
