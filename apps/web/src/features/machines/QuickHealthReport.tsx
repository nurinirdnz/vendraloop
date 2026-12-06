import { useEffect, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  PackageX,
  Thermometer,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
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

interface QuickHealthReportProps {
  ownerId: string;
  machineId: string;
  /** Name, code and place of the machine, for the repair message. Without it, no repair step is shown. */
  machine?: { name: string; code: string; location: string };
}

/**
 * Three 1-tap buttons (warm fridge, jammed slot, coin/QR glitch) that save a
 * `health_issues` row, plus the list of open problems with a "Mark fixed" action.
 * A type that is already open shows as "Reported" so one tap never creates duplicates.
 * Reports customers sent from the machine's QR sticker are listed under the
 * buttons (`CustomerReports`); adding one to the repair list puts it straight
 * into the open problems below.
 * With open problems, the next step is sending the repair person a ready
 * WhatsApp message (`RepairFollowUp`).
 */
export function QuickHealthReport({ ownerId, machineId, machine }: QuickHealthReportProps) {
  const { language, t } = useLanguage();
  const isDemo = useIsDemoUser();
  const [issues, setIssues] = useState<HealthIssueRow[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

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

  return (
    <section aria-labelledby={`${machineId}-issues-title`}>
      <h3 id={`${machineId}-issues-title`} className="text-base font-bold text-ink">
        {t.issues.title}
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{t.issues.hint}</p>

      {isDemo ? (
        <div className="mt-3">
          <DemoViewOnlyNote />
        </div>
      ) : (
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {QUICK_ISSUES.map(({ type, icon: Icon }) => {
          const isOpen = issues.some((issue) => issue.issue_type === type);
          return (
            <button
              key={type}
              type="button"
              onClick={() => void handleReport(type)}
              disabled={isOpen || busyKey !== null}
              aria-pressed={isOpen}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed",
                isOpen
                  ? "border-accent/25 bg-accent-soft text-accent"
                  : "border-border bg-surface text-ink hover:bg-slate-50 disabled:opacity-60",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{issueLabel(type)}</span>
              {isOpen && <span className="text-xs">· {t.issues.reported}</span>}
            </button>
          );
        })}
      </div>
      )}

      <div className="mt-3 space-y-3">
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

      <CustomerReports
        machineId={machineId}
        onIssueAdded={(issue) =>
          setIssues((current) =>
            current.some((item) => item.id === issue.id) ? current : [issue, ...current],
          )
        }
      />

      {!loadError && (
        <div className="mt-4">
          <h4 className="text-sm font-bold text-ink">{t.issues.openTitle}</h4>
          {issues.length === 0 ? (
            <p className="mt-1 text-sm text-muted">{t.issues.none}</p>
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
                        {formatText(t.issues.reportedAt, { time: formatTime(issue.reported_at) })}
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
    </section>
  );
}
