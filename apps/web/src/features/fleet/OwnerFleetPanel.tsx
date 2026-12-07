import { lazy, Suspense, useEffect, useId, useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { isValidLatLng, type LatLng } from "../../lib/geocode";
import { listOwnerMachines, setMachineLocation, type MachineWithSlots } from "../../lib/supabase";
import { LocationPicker } from "../machines/LocationPicker";
import type { PinnedMachine } from "./OwnerMachinesMap";
import { OwnerRoutePlanner } from "./OwnerRoutePlanner";
import { useIsDemoUser } from "../auth/demoAccount";

const OwnerMachinesMap = lazy(() =>
  import("./OwnerMachinesMap").then((module) => ({ default: module.OwnerMachinesMap })),
);

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; machines: MachineWithSlots[]; refreshing: boolean };

const LINK_CLASS =
  "font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const PRIMARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

function pinOf(machine: MachineWithSlots): LatLng | null {
  const point = { lat: machine.lat ?? undefined, lng: machine.lng ?? undefined };
  return isValidLatLng(point) ? point : null;
}

/**
 * Fleet view for a signed-in owner: a map with only their own pinned machines,
 * and a list where each machine can be pinned or moved (search the place, then
 * tap or drag). While pinning, only the pin map is shown. Below it, "Today's
 * route" plans a simple visit order from the same machines.
 */
export function OwnerFleetPanel({ ownerId, refreshKey = 0 }: {
  /** Signed-in owner, so today's route can use the same restock plan as Home and Restock. */
  ownerId?: string;
  refreshKey?: number;
}) {
  const { t } = useLanguage();
  const isDemo = useIsDemoUser();
  const fleet = t.fleet;
  const baseId = useId();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<LatLng | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoad((current) => current.status === "ready"
      ? { ...current, refreshing: true }
      : { status: "loading" });
    listOwnerMachines()
      .then((machines) => {
        if (active) setLoad({ status: "ready", machines, refreshing: false });
      })
      .catch(() => {
        if (active) setLoad({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [reload, refreshKey]);

  if (load.status === "loading") return <LoadingState message={fleet.ownLoading} />;
  if (load.status === "error") {
    return <ErrorBanner message={fleet.ownLoadError} retryLabel={t.errors.retry} onRetry={() => setReload((value) => value + 1)} />;
  }

  const machines = load.machines;
  const pinned: PinnedMachine[] = machines.flatMap((machine) => {
    const pin = pinOf(machine);
    return pin
      ? [{ id: machine.id, name: machine.name, machineCode: machine.machine_code, locationName: machine.location_name, ...pin }]
      : [];
  });

  function startEditing(machine: MachineWithSlots): void {
    setEditingId(machine.id);
    setDraft(pinOf(machine));
    setSaveError(false);
    setSavedName(null);
  }

  async function saveLocation(machine: MachineWithSlots): Promise<void> {
    if (!draft) return;
    setSaving(true);
    setSaveError(false);
    try {
      await setMachineLocation(machine.id, draft.lat, draft.lng);
      setEditingId(null);
      setSavedName(machine.name);
      setReload((value) => value + 1);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-w-0 space-y-5" data-reveal-group="">
      <Card className="min-w-0 space-y-3" data-reveal="">
        <h2 className="text-base font-bold leading-tight tracking-tight text-ink">{fleet.ownMapTitle}</h2>
        {load.refreshing && <p role="status" className="text-sm text-muted">{fleet.ownLoading}</p>}
        {machines.length === 0 ? (
          <p className="text-sm text-muted">
            {fleet.ownNoMachines}{" "}
            <a href="/machines" className={LINK_CLASS}>{fleet.goMachines}</a>
          </p>
        ) : (
          <>
            <p className="max-w-prose text-sm text-muted">
              {pinned.length === 0 ? fleet.ownNonePinned : fleet.ownMapHelp}
            </p>
            {/* While a machine is being pinned, its own pin map replaces this one, so only one map shows. */}
            {editingId === null && (
              <Suspense fallback={<LoadingState message={fleet.mapLoading} />}>
                <OwnerMachinesMap machines={pinned} />
              </Suspense>
            )}
            <div aria-live="polite">
              {savedName && <StatusBadge tone="success" label={formatText(fleet.ownSaved, { machine: savedName })} />}
            </div>
            {/* The machine list is a dropdown. It starts open only when a machine still needs
                pinning, so the owner sees what to do; once all are pinned it stays out of the way. */}
            <details
              open={machines.length > pinned.length || editingId !== null}
              className="rounded-lg border border-border"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">
                    {formatText(fleet.ownListTitle, { count: machines.length })}
                  </span>
                  <span className="block text-xs text-muted">
                    {formatText(fleet.ownListCounts, { on: pinned.length, off: machines.length - pinned.length })}
                  </span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              </summary>
            <ul className="divide-y divide-border border-t border-border px-4">
              {machines.map((machine) => {
                const pin = pinOf(machine);
                const editing = editingId === machine.id;
                return (
                  <li key={machine.id} className="space-y-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="wrap-anywhere text-sm font-semibold">{machine.name} · {machine.machine_code}</p>
                        <p className="wrap-anywhere text-sm text-muted">{machine.location_name}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone={pin ? "success" : "warning"} label={pin ? fleet.ownOnMap : fleet.ownNotOnMap} />
                        {/* The shared demo is view only: pins cannot be moved. */}
                        {!editing && !isDemo && (
                          <button type="button" onClick={() => startEditing(machine)} className={SECONDARY_BUTTON}>
                            <MapPin className="h-4 w-4" aria-hidden="true" />
                            {pin ? fleet.ownChangeLocation : fleet.ownSetLocation}
                          </button>
                        )}
                      </div>
                    </div>
                    {editing && (
                      <div className="space-y-3 rounded-lg border border-border p-3">
                        <LocationPicker
                          idPrefix={`${baseId}-${machine.id}`}
                          suggestedQuery={machine.location_name}
                          value={draft}
                          onChange={setDraft}
                        />
                        {saveError && <ErrorBanner message={fleet.ownSaveError} />}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void saveLocation(machine)}
                            disabled={!draft || saving}
                            className={PRIMARY_BUTTON}
                          >
                            {saving ? fleet.ownSaving : fleet.ownSaveLocation}
                          </button>
                          <button type="button" onClick={() => setEditingId(null)} disabled={saving} className={SECONDARY_BUTTON}>
                            {fleet.ownCancel}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            </details>
          </>
        )}
      </Card>
      {machines.length > 0 && editingId === null && <OwnerRoutePlanner machines={machines} ownerId={ownerId} />}
    </div>
  );
}
