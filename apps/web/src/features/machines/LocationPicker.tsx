import { lazy, Suspense, useRef, useState, type KeyboardEvent } from "react";
import { LocateFixed, MapPin, Search } from "lucide-react";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { searchPlaces, type LatLng, type PlaceResult } from "../../lib/geocode";

const PinMap = lazy(() => import("./PinMap").then((module) => ({ default: module.PinMap })));

/** OpenStreetMap allows at most one place search per second (ms). */
const MIN_SEARCH_GAP_MS = 1000;
/** Give up on the phone's location after this long (ms). */
const GEOLOCATION_TIMEOUT_MS = 10_000;

type SearchState =
  | { status: "idle" | "searching" }
  | { status: "results"; results: PlaceResult[] }
  | { status: "error" };

interface LocationPickerProps {
  idPrefix: string;
  /** Place text to search by default, e.g. the location the owner typed. */
  suggestedQuery: string;
  value: LatLng | null;
  onChange: (point: LatLng) => void;
}

const BUTTON_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Lets the owner pin a machine: search the place (OpenStreetMap), pick a
 * suggestion, then tap the map or drag the pin to the exact spot, or use the
 * phone's current location when standing next to the machine.
 */
export function LocationPicker({ idPrefix, suggestedQuery, value, onChange }: LocationPickerProps) {
  const { language, t } = useLanguage();
  const copy = t.location;
  const [typedQuery, setTypedQuery] = useState<string | null>(null);
  const [search, setSearch] = useState<SearchState>({ status: "idle" });
  const [focus, setFocus] = useState<LatLng | null>(value);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState(false);
  const lastSearchAt = useRef(0);
  const query = typedQuery ?? suggestedQuery;

  /** Searches the typed place, waiting if the last search was under a second ago. */
  async function runSearch(): Promise<void> {
    if (!query.trim() || search.status === "searching") return;
    setSearch({ status: "searching" });
    const wait = lastSearchAt.current + MIN_SEARCH_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => window.setTimeout(resolve, wait));
    lastSearchAt.current = Date.now();
    try {
      setSearch({ status: "results", results: await searchPlaces(query, language) });
    } catch {
      setSearch({ status: "error" });
    }
  }

  function choosePlace(place: PlaceResult): void {
    const point = { lat: place.lat, lng: place.lng };
    onChange(point);
    setFocus(point);
  }

  function useCurrentLocation(): void {
    if (!("geolocation" in navigator)) {
      setLocateError(true);
      return;
    }
    setLocating(true);
    setLocateError(false);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        onChange(point);
        setFocus(point);
        setLocating(false);
      },
      () => {
        setLocateError(true);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: GEOLOCATION_TIMEOUT_MS },
    );
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>): void {
    // Enter searches instead of submitting the surrounding form.
    if (event.key === "Enter") {
      event.preventDefault();
      void runSearch();
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-search`} className="block text-sm font-semibold">{copy.searchLabel}</label>
        <div className="flex flex-wrap gap-2">
          <input
            id={`${idPrefix}-search`}
            type="search"
            value={query}
            onChange={(event) => setTypedQuery(event.currentTarget.value)}
            onKeyDown={onSearchKey}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-border bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
          <button
            type="button"
            onClick={() => void runSearch()}
            disabled={!query.trim() || search.status === "searching"}
            className={BUTTON_CLASS}
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            {search.status === "searching" ? copy.searching : copy.search}
          </button>
        </div>
      </div>

      <div aria-live="polite" className="space-y-2 text-sm">
        {search.status === "error" && <p className="text-red-700">{copy.searchError}</p>}
        {search.status === "results" && search.results.length === 0 && <p className="text-muted">{copy.noResults}</p>}
        {search.status === "results" && search.results.length > 0 && (
          <ul className="space-y-1">
            {search.results.map((place) => (
              <li key={`${place.lat},${place.lng}`}>
                <button
                  type="button"
                  onClick={() => choosePlace(place)}
                  className="flex min-h-11 w-full cursor-pointer items-start gap-2 rounded-md border border-border px-3 py-2 text-left hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="break-words">{place.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button type="button" onClick={useCurrentLocation} disabled={locating} className={BUTTON_CLASS}>
        <LocateFixed className="h-4 w-4" aria-hidden="true" />
        {locating ? copy.locating : copy.useMyLocation}
      </button>
      {locateError && <p className="text-sm text-red-700">{copy.locateError}</p>}

      <p className="max-w-prose text-sm text-muted">{copy.tapHelp}</p>
      <Suspense fallback={<LoadingState message={copy.mapLoading} />}>
        <PinMap value={value} focus={focus} onPick={onChange} label={copy.mapLabel} />
      </Suspense>
      <p className="text-sm font-medium" aria-live="polite">{value ? copy.pinSet : copy.noPin}</p>
      <p className="text-xs text-muted">{copy.searchCredit}</p>
    </div>
  );
}
