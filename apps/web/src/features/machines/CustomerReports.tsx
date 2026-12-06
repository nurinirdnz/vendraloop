import { useEffect, useState } from "react";
import { CheckCircle2, MessageCircle, Phone, QrCode } from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import {
  listOpenCustomerReports,
  setCustomerReportStatus,
  turnReportIntoIssue,
  type CustomerReportRow,
} from "../../lib/customerReports";
import { formatText } from "../../lib/format";
import type { HealthIssueRow } from "../../lib/supabase";
import { displayPhone } from "../repair/repairMessage";
import { useIsDemoUser } from "../auth/demoAccount";

/** Main action on a report: the clear next step. */
const MAIN_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
/** Quiet second choice, shown as a text button so it never competes with the main one. */
const QUIET_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center rounded-md px-3 py-1.5 text-sm font-medium text-muted underline-offset-2 transition-colors duration-150 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const SMALL_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

interface CustomerReportsProps {
  machineId: string;
  /** Called with the repair problem made from a report, so the problem list can show it straight away. */
  onIssueAdded: (issue: HealthIssueRow) => void;
  /** Told how many reports are still new (not yet acted on). */
  onNewCountChange?: (count: number) => void;
}

/**
 * "From customers": reports sent by scanning this machine's QR sticker, newest
 * first. They are not confirmed problems, so they come first for checking.
 * One main action, "Add to repair list" (a `health_issues` row; the report is
 * then marked seen), and one quiet choice: "Not a problem", or "Close report"
 * once it is on the repair list. Both hide the report and delete the number.
 * Call and WhatsApp sit next to the number when the customer shared one.
 */
export function CustomerReports({ machineId, onIssueAdded, onNewCountChange }: CustomerReportsProps) {
  const { language, t } = useLanguage();
  const isDemo = useIsDemoUser();
  const copy = t.customerReports;
  const [reports, setReports] = useState<CustomerReportRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    listOpenCustomerReports(machineId)
      .then((rows) => {
        if (active) setReports(rows);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [machineId]);

  const newCount = reports.filter((report) => report.status === "pending").length;
  useEffect(() => {
    onNewCountChange?.(newCount);
  }, [newCount, onNewCountChange]);

  const formatTime = (iso: string): string =>
    new Intl.DateTimeFormat(language === "ms" ? "ms-MY" : "en-MY", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));

  /** Runs one action on a report, with the shared busy, error and notice handling. */
  const runAction = async (report: CustomerReportRow, action: () => Promise<void>): Promise<void> => {
    setBusyId(report.id);
    setActionError("");
    setNotice("");
    try {
      await action();
    } catch {
      setActionError(copy.actionError);
    } finally {
      setBusyId(null);
    }
  };

  const replaceReport = (saved: CustomerReportRow): void =>
    setReports((current) => current.map((item) => (item.id === saved.id ? saved : item)));

  const markDone = (report: CustomerReportRow) =>
    runAction(report, async () => {
      await setCustomerReportStatus(report.id, "resolved");
      setReports((current) => current.filter((item) => item.id !== report.id));
      setNotice(report.phone ? copy.doneNoticePhone : copy.doneNotice);
    });

  const addToRepairList = (report: CustomerReportRow) =>
    runAction(report, async () => {
      const issue = await turnReportIntoIssue(report.id);
      replaceReport({
        ...report,
        health_issue_id: issue.id,
        status: report.status === "pending" ? "seen" : report.status,
      });
      onIssueAdded(issue);
      setNotice(formatText(copy.addedNotice, { issue: t.issues[issue.issue_type] }));
    });

  // Nothing to show and nothing went wrong: stay quiet, the section only appears when it helps.
  if (isLoading || (!loadError && reports.length === 0 && !notice)) {
    return null;
  }

  return (
    <div className="mt-4">
      <h4 className="flex items-center gap-2 text-sm font-bold text-ink">
        <QrCode className="h-4 w-4 text-primary" aria-hidden="true" />
        {copy.title}
      </h4>
      <p className="mt-1 max-w-prose text-xs leading-relaxed text-muted">{copy.hint}</p>

      <div role="status">
        {notice && (
          <p className="mt-2 flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {notice}
          </p>
        )}
      </div>
      {actionError && (
        <div className="mt-2">
          <ErrorBanner message={actionError} />
        </div>
      )}
      {loadError && (
        <div className="mt-2">
          <ErrorBanner message={copy.loadError} />
        </div>
      )}

      {!loadError && reports.length === 0 && <p className="mt-2 text-sm text-muted">{copy.none}</p>}

      {reports.length > 0 && (
        <ul className="mt-2 space-y-2">
          {reports.map((report) => {
            const category = t.customerReport[report.category];
            const isBusy = busyId !== null;
            return (
              <li
                key={report.id}
                className={
                  report.status === "pending"
                    ? "space-y-2 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-3"
                    : "space-y-2 rounded-md border border-border px-3 py-3"
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{category}</span>
                  <StatusBadge
                    tone={report.status === "pending" ? "warning" : "neutral"}
                    label={report.status === "pending" ? copy.statusPending : copy.statusSeen}
                  />
                  {report.health_issue_id && (
                    <StatusBadge tone="success" label={copy.inRepairList} />
                  )}
                </div>
                <p className="text-xs text-muted">
                  {formatText(copy.sentAt, { time: formatTime(report.created_at) })}
                </p>
                {report.note && (
                  <p className="max-w-prose whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                    “{report.note}”
                  </p>
                )}
                {report.phone && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-ink">
                      {formatText(copy.phoneLine, { phone: displayPhone(report.phone) })}
                    </span>
                    <a
                      href={`tel:${displayPhone(report.phone)}`}
                      aria-label={formatText(copy.callLabel, { category })}
                      className={SMALL_BUTTON}
                    >
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      {copy.call}
                    </a>
                    <a
                      href={`https://wa.me/${report.phone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={formatText(copy.whatsappLabel, { category })}
                      className={SMALL_BUTTON}
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      {copy.whatsapp}
                    </a>
                  </div>
                )}
                {/* The shared demo is view only: no status changes. */}
                {!isDemo && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!report.health_issue_id && (
                    <button
                      type="button"
                      onClick={() => void addToRepairList(report)}
                      disabled={isBusy}
                      aria-label={formatText(copy.addToRepairLabel, { category })}
                      className={MAIN_BUTTON}
                    >
                      {copy.addToRepair}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void markDone(report)}
                    disabled={isBusy}
                    aria-label={formatText(report.health_issue_id ? copy.closeReportLabel : copy.notProblemLabel, { category })}
                    className={QUIET_BUTTON}
                  >
                    {report.health_issue_id ? copy.closeReport : copy.notProblem}
                  </button>
                </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
