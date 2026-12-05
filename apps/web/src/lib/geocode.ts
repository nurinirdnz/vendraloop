/**
 * Place search for pinning a machine on the map, using OpenStreetMap's free
 * Nominatim service. Its usage rules allow at most one search per second and no
 * search-as-you-type, so the UI only searches when the owner presses Search.
 * The typed place text is sent to OpenStreetMap; nothing else is.
 */

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
/** Most suggestions shown for one search (places). */
const MAX_RESULTS = 5;

/** One place suggestion the owner can pick, then fine-tune by moving the pin. */
export interface PlaceResult {
  label: string;
  lat: number;
  lng: number;
}

/** A map point in degrees. */
export interface LatLng {
  lat: number;
  lng: number;
}

/** True for a usable map point (finite, inside the valid latitude/longitude range). */
export function isValidLatLng(point: Partial<LatLng> | null | undefined): point is LatLng {
  return (
    typeof point?.lat === "number" && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90
    && typeof point?.lng === "number" && Number.isFinite(point.lng) && Math.abs(point.lng) <= 180
  );
}

/**
 * Searches places in Malaysia for the typed text. Returns up to 5 suggestions,
 * or an empty list when nothing matches. Throws when the search service cannot
 * be reached, so the UI can say so and the owner can still tap the map instead.
 */
export async function searchPlaces(query: string, language: "en" | "ms", signal?: AbortSignal): Promise<PlaceResult[]> {
  const text = query.trim();
  if (!text) return [];
  const params = new URLSearchParams({
    q: text,
    format: "jsonv2",
    countrycodes: "my",
    limit: String(MAX_RESULTS),
    "accept-language": language === "ms" ? "ms,en" : "en",
  });
  const response = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) throw new Error("Place search failed");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) return [];

  return rows.flatMap((row): PlaceResult[] => {
    if (typeof row !== "object" || row === null) return [];
    const { display_name, lat, lon } = row as Record<string, unknown>;
    const point = { lat: Number(lat), lng: Number(lon) };
    return typeof display_name === "string" && isValidLatLng(point) ? [{ label: display_name, ...point }] : [];
  });
}
