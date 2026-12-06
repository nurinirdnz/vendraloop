import { LogIn } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { LoadingState } from "../components/LoadingState";
import { ApprovalInbox } from "../features/approvals/ApprovalInbox";
import { useAuth } from "../features/auth/useAuth";
import { DexUploader } from "../features/dex/DexUploader";
import { OwnerFleetPanel } from "../features/fleet/OwnerFleetPanel";
import { useLanguage } from "../i18n/LanguageContext";

/**
 * Fleet page, for signed-in owners only (the demo account included): a map of
 * their own machines with today's route, audit file saving and their approval
 * inbox. Guests get a sign-in card; no sample machines are shown.
 */
export function FleetPage() {
  const { t } = useLanguage();
  const { isConfigured, isLoading, user } = useAuth();
  const fleet = t.fleet;

  const renderBody = () => {
    if (isConfigured && isLoading) return <LoadingState message={fleet.accountLoading} />;
    if (!user) {
      return (
        <EmptyState
          icon={LogIn}
          title={fleet.signInTitle}
          description={fleet.signInDescription}
          actionLabel={fleet.signInAction}
          actionTo="/login"
        />
      );
    }
    return (
      <>
        <OwnerFleetPanel />
        <section aria-labelledby="fleet-audit" className="space-y-3" data-reveal="">
          <h2 id="fleet-audit" className="text-base font-bold leading-tight tracking-tight text-ink">
            {fleet.auditHeading}
          </h2>
          <DexUploader />
        </section>
        <section aria-labelledby="fleet-approvals" className="space-y-3" data-reveal="">
          <h2 id="fleet-approvals" className="text-base font-bold leading-tight tracking-tight text-ink">
            {fleet.approvalsHeading}
          </h2>
          <ApprovalInbox />
        </section>
      </>
    );
  };

  return (
    <div className="min-w-0 space-y-5">
      <div data-reveal="load">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">{fleet.title}</h1>
        <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">{fleet.subtitle}</p>
      </div>
      {renderBody()}
    </div>
  );
}
