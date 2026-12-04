import { useEffect, useState } from "react";
import { Box, CheckCircle2, LogIn, Plus } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { useAuth } from "../features/auth/useAuth";
import { AddMachineWizard } from "../features/machines/AddMachineWizard";
import { MachineList } from "../features/machines/MachineList";
import { useLanguage } from "../i18n/LanguageContext";
import { listOwnerMachines, type MachineWithSlots, type SlotRow } from "../lib/supabase";

/**
 * Owner's machines: sign-in prompt when signed out, the Add Machine wizard for
 * new owners, and a list of saved machines + slots loaded from Supabase (RLS).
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

  const reload = () => {
    setMachines(null);
    setReloadKey((key) => key + 1);
  };

  const handleSaved = () => {
    setIsAddingAnother(false);
    setShowSaved(true);
    reload();
  };

  /** Shows a newly added slot straight away, without reloading every machine. */
  const handleSlotAdded = (machineId: string, slot: SlotRow) => {
    setShowSaved(false);
    setMachines((current) =>
      (current ?? []).map((machine) =>
        machine.id === machineId ? { ...machine, slots: [...machine.slots, slot] } : machine,
      ),
    );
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
    if (machines.length === 0) {
      return (
        <AddMachineWizard ownerId={user.id} existingMachineCount={0} onSaved={handleSaved} />
      );
    }
    return (
      <div className="space-y-5">
        {showSaved && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t.machines.savedNotice}
          </p>
        )}
        <MachineList ownerId={user.id} machines={machines} onSlotAdded={handleSlotAdded} />
        {isAddingAnother ? (
          <AddMachineWizard
            ownerId={user.id}
            existingMachineCount={machines.length}
            onSaved={handleSaved}
            onCancel={() => setIsAddingAnother(false)}
          />
        ) : (
          <button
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
