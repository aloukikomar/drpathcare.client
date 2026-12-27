// Saved-location chip + "Update location" button for a saved address
// (checkout address cards, Account → Addresses). No remove option.
import { useState } from "react";
import { AlertTriangle, MapPin } from "lucide-react";
import LocationPicker from "./LocationPicker";
import { saveWarnings, savedGeo } from "../../api/geo";
import { useToast } from "../../context/ToastManager";

export function LocationChip({ address }: { address: any }) {
  if (!address || !("geo" in address)) return null;
  const g = savedGeo(address);
  if (!g) return null;
  return g.stale ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
      <AlertTriangle size={12} /> Location needs checking
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs text-sky-800">
      <MapPin size={12} /> Location saved
    </span>
  );
}

export default function AddressLocation({ address, onChanged }: { address: any; onChanged?: () => void }) {
  const [open, setOpen] = useState(false);
  const { showToast } = useToast() as any;
  // Older API without geo: hide the feature
  if (!address?.id || !("geo" in address)) return null;
  const g = savedGeo(address);
  const loc = address.location || {};
  const area = [loc.pincode || address.pincode, loc.city || address.city].filter(Boolean).join(" ");

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <LocationChip address={address} />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className="inline-flex min-h-[36px] items-center gap-1 rounded border px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
      >
        <MapPin size={14} className="text-primary" />
        {g ? (g.stale ? "Confirm location" : "Update location") : "Add location"}
      </button>
      <LocationPicker
        open={open}
        onClose={() => setOpen(false)}
        addressId={address.id}
        geo={g}
        areaHint={area || null}
        addressPincode={loc.pincode || address.pincode || null}
        onSaved={(res) => {
          const w = saveWarnings(res);
          const done = res?.pincode_replaced ? `Location saved. Pincode changed to ${res.pincode_replaced.pincode}.` : "Location saved";
          showToast?.(w[0] || done, w.length ? "info" : "success");
          onChanged?.();
        }}
      />
    </div>
  );
}
