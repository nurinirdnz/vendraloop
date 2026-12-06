import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  CreditCard,
  PackageX,
  Thermometer,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { RepairFollowUp } from "../repair/RepairFollowUp";
import { CustomerReports } from "./CustomerReports";
import {
  listOpenHealthIssues,
  reportHealthIssue,
  resolveHealthIssue,
  type HealthIssueRow,
  type HealthIssueType,
} from "../../lib/supabase";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";

const QUICK_ISSUES: { type: HealthIssueType; icon: LucideIcon }[] = [
  { type: "cooling", icon: Thermometer },
  { type: "coil_jam", icon: PackageX },
  { type: "payment", icon: CreditCard },
];

/** Problems made from a customer's QR report start with this text (set by the database function). */
const CUSTOMER_REPORT_PREFIX = "Customer report";

/** True when the problem came from a customer's QR report rather than the owner's own tap. */
function isFromCustomer(issue: HealthIssueRow): boolean {
  return issue.description.startsWith(CUSTOMER_REPORT_PREFIX);
}

interface QuickHealthReportProps {
  ownerId: string;
  machineId: string;
  /** Name, code and place of the machine, for the repair message. Without it, no repair step is shown. */
  machine?: { name: string; code: string; location: string };
  /** Told the number of open problems plus new customer reports, for the Problems tab. */
  onCountChange?: (count: number) => void;
}

/**
 * A machine's "Problems" section, in the order the owner works through it:
 * 1. new reports customers sent from the QR sticker (`CustomerReports`);
 *    adding one to the repair list puts it straight into the list below;
 * 2. "To fix on your next visit": every open problem, saying whether the
 *    owner or a customer reported it, with "Mark fixed", then the ready
 *    WhatsApp message for the repair person (`RepairFollowUp`);
 * 3. 1-tap buttons to report a new problem (warm fridge, jammed slot,
 *    coin/QR glitch). Only types not already on the list are offered, so one
 *    tap never makes a duplicate. Open when the list is empty, closed otherwise.
 */
export function QuickHealthReport({ ownerId, machineId, machine, onCountChange }: QuickHealthReportProps) {
  const { language, t } = useLanguage();
  const isDemo = useIsDemoUser();
  const [issues, setIssues] = useState<HealthIssueRow[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [newReportCount, setNewReportCount] = useState(0);

  useEffect(() => {
    onCountChange?.(issues.length + newReportCount);
  }, [issues.length, newReportCount, onCountChange]);

  useEffect(() => {
    let active = true;
    listOpenHealthIssues(machineId)
      .then((rows) => {
        if (active) setIssues(rows);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [machineId]);

  const issueLabel = (type: HealthIssueType): string => t.issues[type];

  const formatTime = (iso: string): string =>
    new Intl.DateTimeFormat(language === "ms" ? "ms-MY" : "en-MY", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));

  const handleReport = async (type: HealthIssueType): Promise<void> => {
    setBusyKey(type);
    setActionError("");
    setNotice("");
    try {
      const created = await reportHealthIssue(ownerId, machineId, type);
      setIssues((current) => [created, ...current]);
      setNotice(formatText(t.issues.reportedNotice, { issue: issueLabel(type) }));
    } catch {
      setActionError(t.issues.reportError);
    } finally {
      setBusyKey(null);
    }
  };

  const handleResolve = async (issue: HealthIssueRow): Promise<void> => {
    setBusyKey(issue.id);
    setActionError("");
    setNotice("");
    try {
      await resolveHealthIssue(issue.id);
      setIssues((current) => current.filter((item) => item.id !== issue.id));
    } catch {
      setActionError(t.issues.reportError);
    } finally {
      setBusyKey(null);
    }
  };

  const openTypes = new Set(issues.map((issue) => issue.issue_type));
  const typesToOffer = QUICK_ISSUES.filter(({ type }) => !openTypes.has(type));

  /** The 1-tap buttons for problem types that are not on the list yet (view-only note in the demo). */
  const reportButtons = isDemo ? (
    <DemoViewOnlyNote />
  ) : typesToOffer.length === 0 ? (
    <p className="text-sm text-muted">{t.issues.allReported}</p>
  ) : (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {typesToOffer.map(({ type, icon: Icon }) => (
        <button
          key={type}
          type="button"
          onClick={() => void handleReport(type)}
          disabled={busyKey !== null}
          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <span>{issueLabel(type)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <section aria-labelledby={`${machineId}-issues-title`}>
      <h3 id={`${machineId}-issues-title`} className="text-base font-bold text-ink">
        {t.issues.title}
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{t.issues.hint}</p>

      <div className="mt-3 space-y-3 empty:hidden">
        {notice && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary-soft p-3 text-sm font-medium text-primary"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {notice}
          </p>
        )}
        {actionError && <ErrorBanner message={actionError} />}
        {loadError && <ErrorBanner message={t.issues.loadError} />}
      </div>

      {/* 1. New reports from customers: they need checking first. */}
      <CustomerReports
        machineId={machineId}
        onNewCountChange={setNewReportCount}
        onIssueAdded={(issue) =>
          setIssues((current) =>
            current.some((item) => item.id === issue.id) ? current : [issue, ...current],
          )
        }
      />

      {/* 2. The one list of problems to fix, with where each came from. */}
      {!loadError && (
        <div className="mt-5">
          <h4 className="text-sm font-bold text-ink">{t.issues.openTitle}</h4>
          {issues.length === 0 ? (
            <p className="mt-1 flex items-center gap-2 text-sm text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {t.issues.none}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-border rounded-md border border-border">
              {issues.map((issue) => (
                <li
                  key={issue.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="flex min-w-0 items-start gap-2 text-sm">
                    <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                    <span>
                      <span className="block font-medium text-ink">
                        {issueLabel(issue.issue_type)}
                      </span>
                      <span className="block text-xs text-muted">
                        {formatText(isFromCustomer(issue) ? t.issues.fromCustomer : t.issues.reportedAt, {
                          time: formatTime(issue.reported_at),
                        })}
                      </span>
                    </span>
                  </span>
                  {!isDemo && (
                  <button
                    type="button"
                    onClick={() => void handleResolve(issue)}
                    disabled={busyKey !== null}
                    aria-label={formatText(t.issues.markFixedLabel, {
                      issue: issueLabel(issue.issue_type),
                    })}
                    className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {t.issues.markFixed}
                  </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!loadError && machine && (
        <RepairFollowUp
          machine={machine}
          problems={issues.map((issue) => ({
            label: issueLabel(issue.issue_type),
            reportedAt: formatTime(issue.reported_at),
          }))}
        />
      )}

      {/* 3. Reporting a new problem comes last. With nothing on the list it is open;
          otherwise it starts closed so the list stays easy to read. */}
      {!loadError && (issues.length === 0 ? (
        <div className="mt-5">
          <h4 className="text-sm font-bold text-ink">{t.issues.reportTitle}</h4>
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-muted">{t.issues.reportHint}</p>
          <div className="mt-2">{reportButtons}</div>
        </div>
      ) : (
        <details className="mt-5 rounded-md border border-border px-3 py-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            {t.issues.reportAnother}
            <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          </summary>
          <p className="max-w-prose text-xs leading-relaxed text-muted">{t.issues.reportHint}</p>
          <div className="mt-2 pb-1">{reportButtons}</div>
        </details>
      ))}
    </section>
  );
}
