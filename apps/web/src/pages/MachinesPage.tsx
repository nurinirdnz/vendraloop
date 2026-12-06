import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Box, CheckCircle2, LogIn, Plus } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { useAuth } from "../features/auth/useAuth";
import { AddMachineWizard } from "../features/machines/AddMachineWizard";
import { MachineList, machineIdFromHash } from "../features/machines/MachineList";
import { RepairContactProvider } from "../features/repair/RepairContactContext";
import { useLanguage } from "../i18n/LanguageContext";
import { writeStockDraft } from "../features/machines/stockDraft";
import { formatText } from "../lib/format";
import { listOwnerMachines, type MachineWithSlots, type SlotRow } from "../lib/supabase";

/**
 * Owner's machines: sign-in prompt when signed out, the Add Machine wizard for
 * new owners, and a list of saved machines + slots loaded from Supabase (RLS).
 * "Add another machine" opens its form at the top of the page, above the
 * machine cards, so it is never mistaken for part of the last machine.
 */
export function MachinesPage() {
  const { t } = useLanguage();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();
  const userId = user?.id ?? null;

  const [machines, setMachines] = useState<MachineWithSlots[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [isAddingAnother, setIsAddingAnother] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [removedMessage, setRemovedMessage] = useState("");
  const addFormRef = useRef<HTMLElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [focusAddButton, setFocusAddButton] = useState(false);

  // Bring the new machine form into view and move focus to it when it opens.
  useEffect(() => {
    if (!isAddingAnother) return;
    addFormRef.current?.scrollIntoView?.({ block: "start" });
    addFormRef.current?.focus({ preventScroll: true });
  }, [isAddingAnother]);

  // After Cancel, put focus back on the "Add another machine" button.
  useEffect(() => {
    if (!focusAddButton) return;
    addButtonRef.current?.focus();
    setFocusAddButton(false);
  }, [focusAddButton]);

  useEffect(() => {
    if (!userId) {
      setMachines(null);
      return;
    }
    let active = true;
    setLoadError(false);
    listOwnerMachines()
      .then((rows) => {
        if (active) setMachines(rows);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [userId, reloadKey]);

  // Opened from Home's "Needs action today" (`/machines#machine-<id>`): once the
  // list has loaded, jump to that machine and move keyboard focus to it.
  // Runs once per link: later list changes (such as adding an item) must not
  // pull the owner back to this machine.
  const { hash } = useLocation();
  const jumpedToHash = useRef("");
  useEffect(() => {
    if (!machines || !hash.startsWith("#machine-") || jumpedToHash.current === hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!target) return;
    jumpedToHash.current = hash;
    target.scrollIntoView?.({ block: "start" });
    target.focus({ preventScroll: true });
  }, [machines, hash]);

  const reload = () => {
    setMachines(null);
    setReloadKey((key) => key + 1);
  };

  const handleSaved = () => {
    setRemovedMessage("");
    setIsAddingAnother(false);
    setShowSaved(true);
    reload();
  };

  /**
   * Shows saved slots straight away, without reloading every machine: a slot
   * with a new id is added, a known one is replaced (changed item, new stock).
   */
  const handleSlotsChanged = (machineId: string, saved: SlotRow[]) => {
    setShowSaved(false);
    setMachines((current) =>
      (current ?? []).map((machine) => {
        if (machine.id !== machineId) return machine;
        const byId = new Map(saved.map((slot) => [slot.id, slot]));
        const known = new Set(machine.slots.map((slot) => slot.id));
        return {
          ...machine,
          slots: [
            ...machine.slots.map((slot) => byId.get(slot.id) ?? slot),
            ...saved.filter((slot) => !known.has(slot.id)),
          ],
        };
      }),
    );
  };

  /** Takes a removed item off its machine card without reloading the page. */
  const handleSlotRemoved = (machineId: string, slotId: string) => {
    setMachines((current) =>
      (current ?? []).map((machine) =>
        machine.id === machineId
          ? { ...machine, slots: machine.slots.filter((slot) => slot.id !== slotId) }
          : machine,
      ),
    );
  };

  /** Takes a removed machine off the page, forgets its unsaved counts and says so. */
  const handleMachineRemoved = (removed: MachineWithSlots) => {
    writeStockDraft(removed.id, "");
    setShowSaved(false);
    setRemovedMessage(formatText(t.machines.removed, { machine: removed.name }));
    setMachines((current) => (current ?? []).filter((machine) => machine.id !== removed.id));
  };

  const renderBody = () => {
    if (!isConfigured) {
      return (
        <EmptyState
          icon={Box}
          title={t.machines.emptyTitle}
          description={t.machines.emptyDescription}
          actionLabel={t.machines.emptyAction}
          actionTo="/settings"
        />
      );
    }
    if (isAuthLoading) {
      return <LoadingState message={t.auth.checking} />;
    }
    if (!user) {
      return (
        <EmptyState
          icon={LogIn}
          title={t.machines.signInTitle}
          description={t.machines.signInDescription}
          actionLabel={t.machines.signInAction}
          actionTo="/login"
        />
      );
    }
    if (loadError) {
      return (
        <ErrorBanner message={t.machines.loadError} retryLabel={t.machines.retry} onRetry={reload} />
      );
    }
    if (machines === null) {
      return <LoadingState message={t.machines.loading} />;
    }
    const removedNotice = removedMessage && (
      <p
        role="status"
        className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        {removedMessage}
      </p>
    );
    if (machines.length === 0) {
      return (
        <div className="space-y-5">
          {removedNotice}
          <AddMachineWizard ownerId={user.id} existingMachineCount={0} onSaved={handleSaved} />
        </div>
      );
    }
    return (
      <div className="space-y-5">
        {removedNotice}
        {showSaved && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t.machines.savedNotice}
          </p>
        )}
        {isAddingAnother ? (
          <section
            ref={addFormRef}
            tabIndex={-1}
            aria-label={t.machines.addAnother}
            className="scroll-mt-24 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <AddMachineWizard
              ownerId={user.id}
              existingMachineCount={machines.length}
              onSaved={handleSaved}
              onCancel={() => {
                setIsAddingAnother(false);
                setFocusAddButton(true);
              }}
            />
          </section>
        ) : (
          <button
            ref={addButtonRef}
            type="button"
            onClick={() => {
              setShowSaved(false);
              setIsAddingAnother(true);
            }}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t.machines.addAnother}
          </button>
        )}
        <RepairContactProvider ownerId={user.id}>
          <MachineList
            ownerId={user.id}
            machines={machines}
            onSlotsChanged={handleSlotsChanged}
            onSlotRemoved={handleSlotRemoved}
            onMachineRemoved={handleMachineRemoved}
            linkedMachineId={machineIdFromHash(hash)}
          />
        </RepairContactProvider>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <h1
        data-reveal="load"
        className="text-2xl font-bold leading-tight tracking-tight text-ink"
      >
        {t.machines.title}
      </h1>
      <div data-reveal="">{renderBody()}</div>
    </div>
  );
}
