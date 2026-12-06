import { useEffect, useRef, useState } from "react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { ApiClientError, submitApprovalDecision } from "../../lib/api";
import { formatText } from "../../lib/format";
import { getSupabaseClient } from "../../lib/supabase";
import { useScrollToHash } from "../../lib/useScrollToHash";
import type { ApprovalDecisionResponse } from "../../types/api";
import { AuditTrailTable } from "./AuditTrailTable";
import { TripBreakdown } from "./TripBreakdown";
import { fetchApprovalInbox, type ApprovalInboxData } from "./approvalData";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";

type Decision = ApprovalDecisionResponse["status"];
type LoadResult = { ownerId: string; revision: number } & (
  { status: "ready"; data: ApprovalInboxData } | { status: "error" }
);
type DecisionResult = { ownerId: string } & (
  { status: "saved"; response: ApprovalDecisionResponse }
  | { status: "error"; reason: "session" | "unavailable" | "failed" }
);

/**
 * Plans up to this cost are approved by themselves (RM). Mirrors the server's
 * default `tier1_approval_limit_rm` in `backend/app/core/config.py`; used only
 * to explain the inbox in words, never to decide anything.
 */
export const AUTO_APPROVAL_LIMIT_RM = 350;

const ACTION_CLASS =
  "min-h-11 rounded-md border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Shows owner-scoped approvals and requests a server-side decision for the selected record.
 * Explains in plain words why plans wait here and what each button does (neither
 * buys anything), and gives a next step after both Approve and Reject. Each
 * waiting trip shows where its price comes from and which machines it visits.
 */
export function ApprovalInbox({ refreshKey = 0 }: { refreshKey?: number }) {
  const client = getSupabaseClient();
  const { language, t } = useLanguage();
  const isDemo = useIsDemoUser();
  const copy = t.approvals;
  const [ownerId, setOwnerId] = useState<string | null>();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [decisionResult, setDecisionResult] = useState<DecisionResult | null>(null);
  // Opened from a "Waiting for your OK" alert (/fleet#approval-inbox): scroll here once loaded.
  useScrollToHash("approval-inbox", result !== null);
  const activeDecision = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!client) return;
    let previousOwnerId: string | null | undefined;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      const nextOwner = session?.user.id ?? null;
      if (nextOwner === previousOwnerId) return;
      previousOwnerId = nextOwner;
      activeDecision.current?.abort();
      activeDecision.current = null;
      setSubmitting(false);
      setDecisionResult(null);
      setResult(null);
      setOwnerId(nextOwner);
    });
    return () => {
      subscription.unsubscribe();
      activeDecision.current?.abort();
      activeDecision.current = null;
    };
  }, [client]);

  useEffect(() => {
    if (!client || !ownerId) return;
    const request = new AbortController();

    void fetchApprovalInbox(client, ownerId, request.signal)
      .then((data) => {
        if (!request.signal.aborted) setResult({ ownerId, revision, status: "ready", data });
      })
      .catch(() => {
        if (!request.signal.aborted) setResult({ ownerId, revision, status: "error" });
      });

    return () => request.abort();
  }, [client, ownerId, revision, refreshKey]);

  const current = result?.ownerId === ownerId && result?.revision === revision ? result : null;
  const outcome = decisionResult?.ownerId === ownerId ? decisionResult : null;
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "MYR" });
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kuala_Lumpur",
  });
  const ruleLabels = new Map([
    ["EXCEEDS_TIER1_COST_LIMIT", copy.aboveLimit],
    ["WAREHOUSE_SHORTAGE_ORDER", copy.stockShortage],
    ["CRITICAL_HEALTH_REVIEW", copy.criticalRepair],
    ["WITHIN_TIER1_AUTO_POLICY", copy.withinLimit],
  ]);

  /** Reads the current session before making a single mutation and refreshes server state afterward. */
  async function decide(approvalId: string, decision: Decision): Promise<void> {
    if (!client || !ownerId || activeDecision.current) return;

    const request = new AbortController();
    activeDecision.current = request;
    setSubmitting(true);
    setDecisionResult(null);

    try {
      const { data: { session }, error } = await client.auth.getSession();
      if (request.signal.aborted) return;
      if (error || session?.user.id !== ownerId) {
        setDecisionResult({ ownerId, status: "error", reason: "session" });
        return;
      }

      const response = await submitApprovalDecision(
        { approval_id: approvalId, decision },
        session.access_token,
        request.signal,
      );
      if (request.signal.aborted) return;
      if (response.approval_id !== approvalId || response.status !== decision) {
        throw new Error("Unexpected approval response");
      }
      setDecisionResult({ ownerId, status: "saved", response });
    } catch (error) {
      if (request.signal.aborted) return;
      let reason: "session" | "unavailable" | "failed" = "failed";
      if (error instanceof ApiClientError) {
        if (error.statusCode === 401 || error.statusCode === 403) reason = "session";
        if (error.statusCode === 404 || error.statusCode === 501) reason = "unavailable";
      }
      setDecisionResult({ ownerId, status: "error", reason });
    } finally {
      if (activeDecision.current === request) {
        activeDecision.current = null;
        setSubmitting(false);
        setRevision((value) => value + 1);
      }
    }
  }

  return (
    <div id="approval-inbox" className="scroll-mt-24">
      <Card className="space-y-4">
        <h2 className="text-lg font-bold tracking-tight">{copy.title}</h2>
        <p className="max-w-prose text-sm leading-relaxed text-muted">
          {formatText(copy.intro, { limit: money.format(AUTO_APPROVAL_LIMIT_RM) })}
        </p>
        {!client && <p className="text-sm text-muted">{copy.unconfigured}</p>}
        {client && ownerId === null && (
          <p className="text-sm text-muted">
            <a href="/" className="font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-primary">
              {copy.signIn}
            </a>{" "}{copy.signInHelp}
          </p>
        )}
        {outcome?.status === "error" && (
          <ErrorBanner message={{
            session: copy.sessionExpired,
            unavailable: copy.decisionsUnavailable,
            failed: copy.decisionFailed,
          }[outcome.reason]} />
        )}
        {outcome?.status === "saved" && (
          <div role="status" className="space-y-2 rounded-md border border-border p-3 text-sm">
            <StatusBadge
              tone={outcome.response.status === "approved" ? "success" : "neutral"}
              label={outcome.response.status === "approved" ? copy.approvedStatus : copy.rejectedStatus}
            />
            <p>
              {outcome.response.status === "approved" ? copy.approved : copy.rejected}
              {!outcome.response.audit_logged && ` ${copy.auditUnconfirmed}`}
            </p>
            {outcome.response.status === "rejected" && (
              <div className="space-y-2 pt-1">
                {outcome.response.audit_logged && (
                  <p className="max-w-prose leading-relaxed text-muted">{copy.rejectedNextStep}</p>
                )}
                <div className="flex flex-wrap gap-3">
                  <a
                    href="/machines"
                    className="font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {copy.openMachines}
                  </a>
                  <a
                    href="/shopping"
                    className="font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {copy.openRestock}
                  </a>
                </div>
              </div>
            )}
            {outcome.response.status === "approved" && (
              <div className="space-y-2 pt-1">
                {outcome.response.audit_logged && (
                  <p className="max-w-prose leading-relaxed text-muted">{copy.approvedNextStep}</p>
                )}
                <div className="flex flex-wrap gap-3">
                  <a
                    href="/shopping"
                    className="font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {copy.openRestock}
                  </a>
                  <a
                    href="/machines"
                    className="font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {copy.openMachines}
                  </a>
                </div>
              </div>
            )}
          </div>
        )}
        {client && (ownerId === undefined || (ownerId && !current)) && (
          <LoadingState message={copy.loading} />
        )}
        {current?.status === "error" && (
          <ErrorBanner message={copy.readFailed} retryLabel={t.errors.retry} onRetry={() => setRevision((value) => value + 1)} />
        )}
        {current?.status === "ready" && (
          <>
            <section className="space-y-2">
              <h3 className="font-semibold">{copy.pendingTitle}</h3>
              {current.data.pending.length === 0 ? (
                <p className="text-sm text-muted">{copy.emptyPending}</p>
              ) : (
                <ul className="space-y-3" aria-busy={submitting}>
                  {current.data.pending.map((approval) => (
                    <li key={approval.id} className="min-w-0 space-y-3 rounded-lg border border-border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold">{copy[approval.action_type]}</p>
                          <p className="break-words text-sm text-muted">
                            {language === "ms" ? approval.owner_summary_ms : approval.owner_summary_en}
                          </p>
                        </div>
                        <StatusBadge tone="warning" label={copy.ownerApproval} />
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                        <p className="font-semibold tabular-nums">{money.format(approval.estimated_cost_rm)}</p>
                        <time className="text-muted" dateTime={approval.created_at}>{date.format(new Date(approval.created_at))}</time>
                      </div>
                      <TripBreakdown trip={approval.trip} totalRm={approval.estimated_cost_rm} approvalId={approval.id} />
                      {approval.matched_rules.length > 0 && (
                        <div className="space-y-1 text-sm">
                          <p className="font-medium">{copy.matchedRules}</p>
                          <ul className="list-disc space-y-1 pl-5 text-muted">
                            {[...new Set(approval.matched_rules.map((rule) => ruleLabels.get(rule) ?? t.insights.unavailable))]
                              .map((label) => <li key={label} className="wrap-anywhere">{label}</li>)}
                          </ul>
                        </div>
                      )}
                      {isDemo ? (
                        <DemoViewOnlyNote />
                      ) : (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={`${ACTION_CLASS} cursor-pointer border-primary bg-primary text-white hover:bg-primary-hover`}
                          disabled={submitting}
                          aria-describedby={`${approval.id}-approve-help`}
                          onClick={() => void decide(approval.id, "approved")}
                        >
                          {copy.approve}
                        </button>
                        <button
                          type="button"
                          className={`${ACTION_CLASS} cursor-pointer border-border text-ink hover:bg-canvas`}
                          disabled={submitting}
                          aria-describedby={`${approval.id}-reject-help`}
                          onClick={() => void decide(approval.id, "rejected")}
                        >
                          {copy.reject}
                        </button>
                      </div>
                      )}
                      <ul className="max-w-prose space-y-1 text-xs leading-relaxed text-muted">
                        <li id={`${approval.id}-approve-help`}>{copy.approveHelp}</li>
                        <li id={`${approval.id}-reject-help`}>{copy.rejectHelp}</li>
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
              {submitting && <LoadingState message={copy.saving} />}
            </section>
            {current.data.autoApproved.length > 0 && (
              <section className="space-y-2 border-t border-border pt-4">
                <h3 className="font-semibold">{copy.recentAuto}</h3>
                <ul className="divide-y divide-border">
                  {current.data.autoApproved.map((plan) => (
                    <li key={plan.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                      <StatusBadge tone="success" label={copy.autoApproved} />
                      <span className="font-semibold tabular-nums">{money.format(plan.estimated_cost_rm)}</span>
                      <time className="text-muted" dateTime={plan.created_at}>{date.format(new Date(plan.created_at))}</time>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <AuditTrailTable entries={current.data.audit} formatDate={(value) => date.format(new Date(value))} />
          </>
        )}
      </Card>
    </div>
  );
}
