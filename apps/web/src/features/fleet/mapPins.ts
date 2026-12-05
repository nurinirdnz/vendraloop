import { divIcon } from "leaflet";
import type { BadgeTone } from "../../components/StatusBadge";

/** Pin colours per status tone; brand plum for normal pins, amber for attention. */
const MARKER_COLORS: Record<BadgeTone, string> = {
  neutral: "bg-slate-700",
  success: "bg-primary",
  warning: "bg-accent",
};

/** Builds a text-based map pin, with a ring for audited machines and an optional sideways offset (px). */
export function makePin(label: string, tone: BadgeTone, offset = 0, audited = false) {
  const pin = document.createElement("span");
  pin.className = `grid h-7 w-7 place-items-center rounded-full border-2 border-white text-[10px] font-bold text-white shadow-sm ${MARKER_COLORS[tone]}`;
  if (audited) pin.classList.add("ring-2", "ring-primary", "ring-offset-2");
  pin.textContent = label;

  return divIcon({
    className: "",
    html: pin,
    iconSize: [28, 28],
    iconAnchor: [14 + offset, 14],
    popupAnchor: [-offset, -14],
  });
}
