import { useEffect } from "react";
import type { LeafletMouseEvent, Marker as LeafletMarker } from "leaflet";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { SHAH_ALAM_CENTER } from "../fleet/demoFleet";
import { makePin } from "../fleet/mapPins";
import type { LatLng } from "../../lib/geocode";

/** Zoom used when showing a chosen place closely enough to place the pin. */
const PLACE_ZOOM = 17;
/** Zoom for the starting Shah Alam overview. */
const OVERVIEW_ZOOM = 12;

interface PinMapProps {
  /** The current pin, or null when the owner has not placed one yet. */
  value: LatLng | null;
  /** Where to move the view, e.g. after picking a search result. */
  focus: LatLng | null;
  onPick: (point: LatLng) => void;
  label: string;
}

/** Moves the view to `focus` whenever it changes. */
function FocusView({ focus }: { focus: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    if (focus) map.setView([focus.lat, focus.lng], PLACE_ZOOM, { animate: false });
  }, [map, focus]);
  return null;
}

/** Places the pin where the owner taps the map. */
function TapToPin({ onPick }: { onPick: (point: LatLng) => void }) {
  useMapEvents({
    click(event: LeafletMouseEvent) {
      onPick({ lat: event.latlng.lat, lng: event.latlng.lng });
    },
  });
  return null;
}

/**
 * Small Leaflet map for choosing a machine's spot: tap to place the pin, drag
 * it to fine-tune. Lazy-loaded by LocationPicker so Leaflet only loads when needed.
 */
export function PinMap({ value, focus, onPick, label }: PinMapProps) {
  const start = value ?? null;
  return (
    <div className="isolate overflow-hidden rounded-lg border border-border bg-slate-100" role="region" aria-label={label}>
      <MapContainer
        center={start ? [start.lat, start.lng] : SHAH_ALAM_CENTER}
        zoom={start ? PLACE_ZOOM : OVERVIEW_ZOOM}
        zoomAnimation={false}
        fadeAnimation={false}
        markerZoomAnimation={false}
        scrollWheelZoom={false}
        className="h-64 w-full [&_.leaflet-marker-icon:focus-visible]:outline-2 [&_.leaflet-marker-icon:focus-visible]:outline-primary"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />
        <FocusView focus={focus} />
        <TapToPin onPick={onPick} />
        {value && (
          <Marker
            position={[value.lat, value.lng]}
            icon={makePin("", "success")}
            draggable
            eventHandlers={{
              dragend(event) {
                const point = (event.target as LeafletMarker).getLatLng();
                onPick({ lat: point.lat, lng: point.lng });
              },
            }}
          />
        )}
      </MapContainer>
    </div>
  );
}
