import { useEffect, useState } from "react";
import { Box, LogIn, ShoppingBasket } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { useAuth } from "../features/auth/useAuth";
import { riskBySku } from "../features/decision/budgetPlan";
import { loadMachinePlans } from "../features/decision/loadMachinePlans";
import { StaleStockNotice } from "../features/machines/StaleStockNotice";
import { findStaleMachines, type StaleMachine } from "../features/machines/stockAge";
import { ShoppingListView } from "../features/shopping/ShoppingListView";
import { useLanguage } from "../i18n/LanguageContext";
import { formatText } from "../lib/format";
import { buildShoppingList, type ShoppingList } from "../lib/shopping";

/**
 * Restock shopping list for the signed-in owner. Loads each machine's live
 * restock plan (same data as the Home "Next visit" card), groups it into
 * cartons with RM cost vs. profit, and lets the owner tick items and share
 * the list to WhatsApp. Warns first when some machines have old stock numbers.
 * Shows sign-in, loading, error and empty states.
 */
export function ShoppingPage() {
  const { t } = useLanguage();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();
  const userId = user?.id ?? null;
  const copy = t.shopping;

  const [list, setList] = useState<ShoppingList | null>(null);
  const [risk, setRisk] = useState<Map<string, number>>(() => new Map());
  const [hasMachines, setHasMachines] = useState(true);
  const [staleMachines, setStaleMachines] = useState<StaleMachine[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [failedMachines, setFailedMachines] = useState<string[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!userId) {
      setList(null);
      return;
    }
    let active = true;
    setLoadError(false);
    loadMachinePlans(userId)
      .then(({ visits: plans, failedMachines: failed }) => {
        if (!active) return;
        setFailedMachines(failed);
        setHasMachines(plans.length > 0);
        setList(buildShoppingList(plans));
        setRisk(riskBySku(plans));
        setStaleMachines(findStaleMachines(plans.map((plan) => plan.machine)));
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [userId, reloadKey]);

  const reload = (): void => {
    setList(null);
    setReloadKey((key) => key + 1);
  };

  const renderBody = () => {
    if (!isConfigured) {
      return (
        <EmptyState
          icon={ShoppingBasket}
          title={copy.emptyTitle}
          description={copy.emptyDescription}
          actionLabel={copy.emptyAction}
          actionTo="/machines"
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
          title={copy.signInTitle}
          description={copy.signInDescription}
          actionLabel={t.nav.signIn}
          actionTo="/login"
        />
      );
    }
    if (loadError) {
      return <ErrorBanner message={copy.loadError} retryLabel={t.errors.retry} onRetry={reload} />;
    }
    if (list === null) {
      return <LoadingState message={copy.loading} />;
    }
    if (!hasMachines) {
      return (
        <EmptyState
          icon={Box}
          title={copy.noMachinesTitle}
          description={copy.noMachinesDescription}
          actionLabel={copy.noMachinesAction}
          actionTo="/machines"
        />
      );
    }
    return (
      <div className="space-y-4">
        {failedMachines.length > 0 && (
          <ErrorBanner
            message={formatText(copy.partialError, { machines: failedMachines.join(", ") })}
            retryLabel={t.errors.retry}
            onRetry={reload}
          />
        )}
        <StaleStockNotice machines={staleMachines} />
        <ShoppingListView list={list} riskRm={risk} ownerId={user.id} />
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div data-reveal="load">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">{copy.title}</h1>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">{copy.subtitle}</p>
      </div>
      <div data-reveal="">{renderBody()}</div>
    </div>
  );
}
