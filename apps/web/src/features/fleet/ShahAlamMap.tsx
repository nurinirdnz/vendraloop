import { useEffect } from "react";
import { divIcon, type LatLngTuple } from "leaflet";
import { Navigation } from "lucide-react";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { StatusBadge, type BadgeTone } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import type { DexIngestResponse, PlannedRouteStop } from "../../types/api";
import { AuditDetails } from "../dex/AuditDetails";
import { DEMO_MACHINES, DEPOT, SHAH_ALAM_CENTER, SPARKLING_WATER_SKU } from "./demoFleet";
import { buildWazeUrl } from "./routePlan";

const DEPOT_POSITION: LatLngTuple = [DEPOT.lat, DEPOT.lng];
const OVERVIEW_ZOOM = 12;
const ROUTE_COLOR = "#0f766e";
const MARKER_COLORS: Record<BadgeTone, string> = {
  neutral: "bg-slate-700",
  success: "bg-primary",
  warning: "bg-accent",
};

/** Fits the fleet when enabled and restores the Shah Alam overview when disabled. */
function FleetViewport({ showDemo }: { showDemo: boolean }) {
  const map = useMap();

  useEffect(() => {
    if (showDemo) {
      const positions: LatLngTuple[] = DEMO_MACHINES.map(({ lat, lng }) => [lat, lng]);
      map.fitBounds([...positions, DEPOT_POSITION], { padding: [28, 28], animate: false });
    } else {
      map.setView(SHAH_ALAM_CENTER, OVERVIEW_ZOOM, { animate: false });
    }
  }, [map, showDemo]);

  return null;
}

/** Builds a text-based pin, with a ring for audited machines and an optional depot offset. */
function makePin(label: string, tone: BadgeTone, offset = 0, audited = false) {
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

interface ShahAlamMapProps {
  showDemo: boolean;
  orderedStops: readonly PlannedRouteStop[];
  sampleAudits?: Readonly<Record<string, DexIngestResponse>>;
}

/** Shows the sample machine locations and traces the API's stop order on Leaflet. */
export function ShahAlamMap({ showDemo, orderedStops, sampleAudits }: ShahAlamMapProps) {
  const { t } = useLanguage();
  const fleet = t.fleet;
  const stopsByMachine = new Map(orderedStops.map((stop) => [stop.machine_id, stop]));
  const path: LatLngTuple[] = [
    DEPOT_POSITION,
    ...orderedStops.map(({ lat, lng }): LatLngTuple => [lat, lng]),
  ];

  return (
    <div className="isolate overflow-hidden rounded-lg border border-border bg-slate-100" role="region" aria-label={fleet.mapLabel} data-sample={showDemo ? "true" : undefined}>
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
        <FleetViewport showDemo={showDemo} />
        <Marker position={DEPOT_POSITION} title={DEPOT.name} icon={makePin("D", "neutral", showDemo ? -19 : 0)}>
          <Popup>
            <strong className="block pb-2">{DEPOT.name}</strong>
            <a
              href={buildWazeUrl(DEPOT.lat, DEPOT.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-xs font-semibold !text-primary no-underline transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {fleet.openInWaze}
              <span className="sr-only">{` — ${DEPOT.name}`}</span>
            </a>
          </Popup>
        </Marker>
        {showDemo && orderedStops.length > 0 && (
          <Polyline positions={path} pathOptions={{ color: ROUTE_COLOR, weight: 4, interactive: false }} />
        )}
        {showDemo && DEMO_MACHINES.map((machine) => {
          const stop = stopsByMachine.get(machine.machine_id);
          const audit = sampleAudits?.[machine.machine_id];
          const needsRepair = stop?.action_type === "repair"
            || (audit ? audit.detected_faults.length > 0 : !stop && !!machine.recommended_spare_part);
          const needsRefill = stop?.action_type === "refill" || machine.total_recommended_units > 0;
          const status: { tone: BadgeTone; label: string } = stop?.is_bundled_repair || stop?.action_type === "refill_and_repair"
            ? { tone: "warning", label: fleet.bundled }
            : needsRepair
              ? { tone: "warning", label: fleet.repair }
              : needsRefill
                ? { tone: "success", label: fleet.refill }
                : { tone: "neutral", label: fleet.healthy };
          const label = `${machine.machine_name} #${machine.machine_id.slice(-2)}`;
          const pinTitle = `${label} · ${status.label}${audit ? ` · ${t.dex.auditUpdated}` : ""}`;

          return (
            <Marker
              key={pinTitle}
              position={[machine.lat, machine.lng]}
              icon={makePin(machine.machine_id.slice(-2), status.tone, 0, Boolean(audit))}
              title={pinTitle}
            >
              <Popup maxHeight={audit ? 240 : undefined}>
                <strong className="block pb-2">{label}</strong>
                <StatusBadge tone={status.tone} label={status.label} />
                {audit && (
                  <div className="mt-2" data-sample="true">
                    <p className="font-semibold">{t.dex.auditUpdated}</p>
                    <AuditDetails report={audit} compact />
                  </div>
                )}
                {stop?.spare_parts.filter((part) => !audit?.detected_faults.some(
                  (fault) => fault.recommended_spare_part === part,
                )).map((part) => (
                  <span key={part} className="mt-2 block font-medium">{part}</span>
                ))}
                {stop?.allocated_units_by_sku[SPARKLING_WATER_SKU] !== undefined && (
                  <span className="mt-2 block">
                    {fleet.sparklingWater}: {stop.allocated_units_by_sku[SPARKLING_WATER_SKU]} {fleet.units}
                  </span>
                )}
                <a
                  href={buildWazeUrl(machine.lat, machine.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-xs font-semibold !text-primary no-underline transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {fleet.openInWaze}
                  <span className="sr-only">{` — ${label}`}</span>
                </a>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}
