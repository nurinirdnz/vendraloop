import { Link } from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Info,
  MessageSquareWarning,
  PackageMinus,
  PackageX,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { LanguageCode } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import type { NotificationRow, NotificationSeverity, NotificationType } from "../../lib/notifications";
import { scrollToSectionIfSamePage } from "../../lib/useScrollToHash";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const TYPE_ICONS: Record<NotificationType, LucideIcon> = {
  low_stock: PackageMinus,
  out_of_stock: PackageX,
  customer_report: MessageSquareWarning,
  maintenance: Wrench,
  approval: ClipboardCheck,
};

/** Name of each kind of alert, in the current language. */
export function notificationTypeLabel(type: NotificationType, t: TranslationDictionary): string {
  const labels: Record<NotificationType, string> = {
    low_stock: t.notifications.typeLowStock,
    out_of_stock: t.notifications.typeOutOfStock,
    customer_report: t.notifications.typeCustomerReport,
    maintenance: t.notifications.typeMaintenance,
    approval: t.notifications.typeApproval,
  };
  return labels[type];
}

/** Updates legacy alert titles for display while preserving their stored cost and meaning. */
function notificationTitle(notification: NotificationRow, language: LanguageCode, t: TranslationDictionary): string {
  const title = language === "ms" ? notification.title_ms : notification.title_en;
  if (notification.type === "approval") {
    const legacy = /^(?:Waiting for your OK|Menunggu kelulusan anda)(?:: (RM .+))?$/.exec(title);
    if (legacy) {
      return legacy[1] ? formatText(t.notifications.approvalWithCost, { cost: legacy[1] }) : t.notifications.typeApproval;
    }
  }
  if (notification.type === "customer_report" &&
    (title === "New customer message" || title === "Mesej baharu daripada pelanggan")) {
    return t.notifications.newCustomerReport;
  }
  return title;
}

/** Urgency word, in the current language. */
export function notificationSeverityLabel(severity: NotificationSeverity, t: TranslationDictionary): string {
  const labels: Record<NotificationSeverity, string> = {
    critical: t.notifications.severityCritical,
    high: t.notifications.severityHigh,
    warning: t.notifications.severityWarning,
    info: t.notifications.severityInfo,
  };
  return labels[severity];
}

const SEVERITY_STYLE: Record<NotificationSeverity, { icon: LucideIcon; className: string }> = {
  critical: { icon: AlertOctagon, className: "border-red-700/25 bg-red-50 text-red-700" },
  high: { icon: AlertTriangle, className: "border-accent/25 bg-accent-soft text-accent" },
  warning: { icon: AlertTriangle, className: "border-border bg-slate-100 text-muted" },
  info: { icon: Info, className: "border-border bg-slate-100 text-muted" },
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Older than this (days) shows a date instead of "x days ago". */
const RELATIVE_DAYS_LIMIT = 7;

/** "5 minutes ago" / "5 minit lalu"; a date after a week; "Just now" under a minute. */
export function formatAlertTime(iso: string, language: LanguageCode, t: TranslationDictionary, nowMs: number = Date.now()): string {
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const ageMs = Math.max(0, nowMs - new Date(iso).getTime());
  if (ageMs < MINUTE_MS) return t.notifications.justNow;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (ageMs < HOUR_MS) return relative.format(-Math.floor(ageMs / MINUTE_MS), "minute");
  if (ageMs < DAY_MS) return relative.format(-Math.floor(ageMs / HOUR_MS), "hour");
  if (ageMs < RELATIVE_DAYS_LIMIT * DAY_MS) return relative.format(-Math.floor(ageMs / DAY_MS), "day");
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

interface NotificationItemProps {
  notification: NotificationRow;
  language: LanguageCode;
  t: TranslationDictionary;
  /** Called when the owner opens the alert (before the page changes). */
  onOpen: (notification: NotificationRow) => void;
  /** Bell drop-down: shorter row, no extra buttons. */
  compact?: boolean;
  onMarkRead?: (notification: NotificationRow) => void;
  onDismiss?: (notification: NotificationRow) => void;
  /** True while a change for this alert is being saved. */
  isBusy?: boolean;
}

/**
 * One alert: icon for its kind, title, details, urgency (icon + word), time,
 * and New / Fixed marks (words, not colour alone). The title links to the page
 * where the owner can act; opening it marks it read.
 */
export function NotificationItem({
  notification,
  language,
  t,
  onOpen,
  compact = false,
  onMarkRead,
  onDismiss,
  isBusy = false,
}: NotificationItemProps) {
  const TypeIcon = TYPE_ICONS[notification.type];
  const severity = SEVERITY_STYLE[notification.severity];
  const SeverityIcon = severity.icon;
  const title = notificationTitle(notification, language, t);
  const body = language === "ms" ? notification.body_ms : notification.body_en;
  const target = notification.action_url ?? "/notifications";
  const isUnread = !notification.is_read;

  return (
    <article
      className={cn(
        "flex gap-3 rounded-xl border p-3",
        isUnread ? "border-primary/20 bg-primary-soft/60" : "border-border bg-surface",
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          isUnread ? "bg-primary text-white" : "bg-slate-100 text-muted",
        )}
        aria-hidden="true"
      >
        <TypeIcon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
              severity.className,
            )}
          >
            <SeverityIcon className="h-3 w-3" aria-hidden="true" />
            {notificationSeverityLabel(notification.severity, t)}
          </span>
          {isUnread && (
            <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white">
              {t.notifications.newBadge}
            </span>
          )}
          {notification.resolved_at && (
            <span className="inline-flex items-center gap-1 rounded-full border border-success/25 bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              {t.notifications.fixedBadge}
            </span>
          )}
        </div>
        <h3 className={cn("mt-1 text-sm leading-snug text-ink", isUnread ? "font-bold" : "font-semibold")}>
          <Link
            to={target}
            onClick={() => {
              onOpen(notification);
              scrollToSectionIfSamePage(target);
            }}
            className={cn("rounded-sm hover:underline hover:underline-offset-2", FOCUS_RING)}
          >
            {title}
          </Link>
        </h3>
        <p className={cn("mt-0.5 text-sm leading-relaxed text-muted", compact && "line-clamp-2")}>{body}</p>
        <p className="mt-1 text-xs text-muted">
          <time dateTime={notification.created_at} title={new Date(notification.created_at).toLocaleString()}>
            {formatAlertTime(notification.created_at, language, t)}
          </time>
          {!compact && <span> · {notificationTypeLabel(notification.type, t)}</span>}
        </p>
        {!compact && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Link
              to={target}
              onClick={() => {
                onOpen(notification);
                scrollToSectionIfSamePage(target);
              }}
              className={cn(
                "inline-flex min-h-10 items-center rounded-md bg-primary px-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover",
                FOCUS_RING,
              )}
            >
              {t.notifications.open}
            </Link>
            {isUnread && onMarkRead && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onMarkRead(notification)}
                className={cn(
                  "inline-flex min-h-10 cursor-pointer items-center rounded-md border border-border bg-surface px-3 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60",
                  FOCUS_RING,
                )}
              >
                {t.notifications.markRead}
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onDismiss(notification)}
                aria-label={formatText(t.notifications.dismissLabel, { title })}
                className={cn(
                  "inline-flex min-h-10 cursor-pointer items-center rounded-md border border-border bg-surface px-3 text-sm font-medium text-muted transition-colors duration-150 hover:bg-slate-50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-60",
                  FOCUS_RING,
                )}
              >
                {t.notifications.dismiss}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
