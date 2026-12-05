import { useEffect } from "react";
import type { LatLngTuple } from "leaflet";
import { Navigation } from "lucide-react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { useLanguage } from "../../i18n/LanguageContext";
import { SHAH_ALAM_CENTER } from "./demoFleet";
import { makePin } from "./mapPins";
import { buildWazeUrl } from "./routePlan";

/** Zoom for the overview when no machine is pinned yet, and the closest zoom when fitting pins. */
const OVERVIEW_ZOOM = 12;
const MAX_FIT_ZOOM = 16;

/** A machine the owner has pinned, as shown on the Fleet map. */
export interface PinnedMachine {
  id: string;
  name: string;
  machineCode: string;
  locationName: string;
  lat: number;
  lng: number;
}

/**
 * Fits the view around all pins, or shows Shah Alam when there are none.
 * Takes the pins as one text key ("lat,lng;lat,lng") so the view only moves
 * when a pin actually changes, not on every re-render.
 */
function FitPins({ pinsKey }: { pinsKey: string }) {
  const map = useMap();
  useEffect(() => {
    const positions = pinsKey
      .split(";")
      .filter(Boolean)
      .map((pair): LatLngTuple => {
        const [lat, lng] = pair.split(",").map(Number);
        return [lat, lng];
      });
    if (positions.length === 0) {
      map.setView(SHAH_ALAM_CENTER, OVERVIEW_ZOOM, { animate: false });
    } else {
      map.fitBounds(positions, { padding: [32, 32], maxZoom: MAX_FIT_ZOOM, animate: false });
    }
  }, [map, pinsKey]);
  return null;
}

/** Shows the signed-in owner's own pinned machines, with a Waze link on each pin. */
export function OwnerMachinesMap({ machines }: { machines: readonly PinnedMachine[] }) {
  const { t } = useLanguage();
  const fleet = t.fleet;
  const pinsKey = machines.map(({ lat, lng }) => `${lat},${lng}`).join(";");

  return (
    <div className="isolate overflow-hidden rounded-lg border border-border bg-slate-100" role="region" aria-label={fleet.ownMapLabel}>
      <MapContainer
        center={SHAH_ALAM_CENTER}
        zoom={OVERVIEW_ZOOM}
        zoomAnimation={false}
        fadeAnimation={false}
        markerZoomAnimation={false}
        scrollWheelZoom={false}
        className="h-[22rem] w-full sm:h-[28rem] [&_.leaflet-marker-icon:focus-visible]:outline-2 [&_.leaflet-marker-icon:focus-visible]:outline-primary"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />
        <FitPins pinsKey={pinsKey} />
        {machines.map((machine, index) => (
          <Marker
            key={machine.id}
            position={[machine.lat, machine.lng]}
            title={machine.name}
            icon={makePin(String(index + 1), "success")}
          >
            <Popup>
              <strong className="block">{machine.name}</strong>
              <span className="block pb-2 text-xs">{machine.locationName}</span>
              <a
                href={buildWazeUrl(machine.lat, machine.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-xs font-semibold !text-primary no-underline transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {fleet.openInWaze}
                <span className="sr-only">{` — ${machine.name}`}</span>
              </a>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
