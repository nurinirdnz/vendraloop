import { useEffect, useId, useRef, useState } from "react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { ApiClientError, saveDexFileToMachine } from "../../lib/api";
import { formatText } from "../../lib/format";
import { getSupabaseClient, listOwnerMachines, type MachineWithSlots } from "../../lib/supabase";
import type { DexIngestResponse } from "../../types/api";

type MachinesState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; machines: MachineWithSlots[] };

type SaveState =
  | { status: "idle" | "saving" }
  | { status: "saved"; response: DexIngestResponse; machineName: string }
  | { status: "error"; message: string };

interface SaveAuditToMachineProps {
  ownerId: string;
  isDemo: boolean;
  filename: string;
  /** The exact file text that was previewed; the same text is saved. */
  content: string;
  /** The preview reply, used to match the file's slots against the chosen machine. */
  report: DexIngestResponse;
  /** Invalidate the owner's Fleet reads after persistence is confirmed. */
  onSaved?: () => void;
}

const LINK_CLASS =
  "font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Picks the machine whose code matches the file, so the usual choice is already made. */
function findMatchingMachine(machines: MachineWithSlots[], fileMachineCode: string): string {
  const code = fileMachineCode.trim().toUpperCase();
  return machines.find((machine) => machine.machine_code.trim().toUpperCase() === code)?.id ?? "";
}

/**
 * Lets a signed-in owner save a previewed audit file to one of their own
 * machines. Before saving it shows which file slots the chosen machine has;
 * after saving it says exactly how many slots were updated, which were not,
 * and how many machine problems were recorded. Never claims a save the server
 * did not confirm. The demo can check matches with saving disabled.
 */
export function SaveAuditToMachine({ ownerId, isDemo, filename, content, report, onSaved }: SaveAuditToMachineProps) {
  const { language, t } = useLanguage();
  const dex = t.dex;
  const selectId = useId();
  const [machinesState, setMachinesState] = useState<MachinesState>({ status: "loading" });
  const [machineId, setMachineId] = useState("");
  const [saveState, setSaveState] = useState<SaveState>({ status: "idle" });
  const [reload, setReload] = useState(0);
  const activeSave = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    setMachinesState({ status: "loading" });
    listOwnerMachines()
      .then((machines) => {
        if (!active) return;
        setMachinesState({ status: "ready", machines });
        setMachineId((current) => current || findMatchingMachine(machines, report.machine_code));
      })
      .catch(() => {
        if (active) setMachinesState({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [report.machine_code, reload]);

  useEffect(() => () => activeSave.current?.abort(), []);

  if (machinesState.status === "loading") return <LoadingState message={dex.machinesLoading} />;
  if (machinesState.status === "error") {
    return (
      <ErrorBanner message={dex.machinesError} retryLabel={t.errors.retry} onRetry={() => setReload((value) => value + 1)} />
    );
  }
  if (machinesState.machines.length === 0) {
    if (isDemo) return null;
    return (
      <p className="text-sm text-muted">
        {dex.noMachines}{" "}
        <a href="/machines" className={LINK_CLASS}>{dex.openMachines}</a>
      </p>
    );
  }

  const machines = machinesState.machines;
  const chosen = machines.find((machine) => machine.id === machineId) ?? null;
  const fileCodes = [...new Set(report.parsed_slots.map((slot) => slot.selection_code))];
  const machineCodes = new Set(chosen?.slots.map((slot) => slot.selection_code.toUpperCase()) ?? []);
  const missingCodes = fileCodes.filter((code) => !machineCodes.has(code.toUpperCase()));
  const saved = saveState.status === "saved" ? saveState : null;

  /** Sends the previewed file to the server with the owner's sign-in and the chosen machine. */
  async function save(): Promise<void> {
    if (isDemo || !chosen || activeSave.current) return;
    const request = new AbortController();
    activeSave.current = request;
    setSaveState({ status: "saving" });
    try {
      const { data } = (await getSupabaseClient()?.auth.getSession()) ?? { data: { session: null } };
      const token = data.session?.access_token;
      if (request.signal.aborted) return;
      if (!token || data.session?.user.id !== ownerId) {
        setSaveState({ status: "error", message: dex.signInAgain });
        return;
      }
      const response = await saveDexFileToMachine(filename, content, chosen.id, token, request.signal);
      if (request.signal.aborted) return;
      if (!response.persisted) {
        setSaveState({ status: "error", message: dex.saveFailed });
        return;
      }
      setSaveState({ status: "saved", response, machineName: chosen.name });
      onSaved?.();
    } catch (error) {
      if (request.signal.aborted) return;
      let message = dex.saveFailed;
      if (error instanceof ApiClientError) {
        if (error.statusCode === 401 || error.statusCode === 403) message = dex.signInAgain;
        else if (error.code === "MACHINE_NOT_OWNED") message = language === "ms" ? error.messageMs : error.message;
      }
      setSaveState({ status: "error", message });
    } finally {
      if (activeSave.current === request) activeSave.current = null;
    }
  }

  return (
    <section aria-labelledby={isDemo ? undefined : `${selectId}-title`} className="space-y-3 border-t border-border pt-3">
      {!isDemo && (
        <>
          <h3 id={`${selectId}-title`} className="font-semibold">{dex.saveTitle}</h3>
          <p className="max-w-prose text-sm leading-relaxed text-muted">{dex.saveIntro}</p>
        </>
      )}
      <div className="space-y-1">
        <label htmlFor={selectId} className="block text-sm font-semibold">{dex.chooseMachine}</label>
        <select
          id={selectId}
          value={machineId}
          disabled={saveState.status === "saving" || saved !== null}
          onChange={(event) => setMachineId(event.currentTarget.value)}
          className="min-h-11 w-full max-w-md rounded-md border border-border bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <option value="">{dex.choosePlaceholder}</option>
          {machines.map((machine) => (
            <option key={machine.id} value={machine.id}>{machine.name} · {machine.machine_code}</option>
          ))}
        </select>
      </div>
      {chosen && !saved && (
        <div className="space-y-1 text-sm">
          <p>{formatText(dex.matchCount, { matched: fileCodes.length - missingCodes.length, total: fileCodes.length })}</p>
          {missingCodes.length > 0 && (
            <p className="wrap-anywhere text-muted">{formatText(dex.notOnMachine, { codes: missingCodes.join(", ") })}</p>
          )}
        </div>
      )}
      {!saved && !isDemo && (
        <button
          type="button"
          onClick={() => void save()}
          disabled={!chosen || saveState.status === "saving"}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saveState.status === "saving" ? dex.saving : dex.saveButton}
        </button>
      )}
      <div aria-live="polite" className="space-y-2">
        {saveState.status === "error" && <ErrorBanner message={saveState.message} />}
        {saved && (
          <div role="status" className="space-y-2 text-sm">
            <StatusBadge tone="success" label={dex.savedBadge} />
            <p>
              {saved.response.slots_updated == null
                ? dex.savedNoCount
                : saved.response.slots_updated === 0
                  ? formatText(dex.savedNoMatch, { machine: saved.machineName })
                  : formatText(saved.response.slots_updated === 1 ? dex.savedStockOne : dex.savedStock, {
                    count: saved.response.slots_updated,
                    machine: saved.machineName,
                  })}
            </p>
            {(saved.response.unmatched_slot_codes ?? []).length > 0 && (
              <p className="text-muted">
                {formatText(dex.notUpdated, { codes: (saved.response.unmatched_slot_codes ?? []).join(", ") })}
              </p>
            )}
            {saved.response.detected_faults.length > 0 && (
              <p>
                {formatText(saved.response.detected_faults.length === 1 ? dex.savedFaultsOne : dex.savedFaults, {
                  count: saved.response.detected_faults.length,
                })}
              </p>
            )}
            <a href="/machines" className={LINK_CLASS}>{dex.seeInMachines}</a>
          </div>
        )}
      </div>
    </section>
  );
}
