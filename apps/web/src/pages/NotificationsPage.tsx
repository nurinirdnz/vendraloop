import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, LogIn } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { isDemoUser } from "../features/auth/demoAccount";
import { useAuth } from "../features/auth/useAuth";
import {
  NotificationItem,
  notificationSeverityLabel,
  notificationTypeLabel,
} from "../features/notifications/NotificationItem";
import { useNotifications } from "../features/notifications/NotificationsContext";
import { useLanguage } from "../i18n/LanguageContext";
import { cn } from "../lib/cn";
import {
  DEFAULT_NOTIFICATION_FILTER,
  dismissNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NOTIFICATION_SEVERITIES,
  NOTIFICATION_TYPES,
  type NotificationFilter,
  type NotificationRow,
} from "../lib/notifications";
import { getPushSupport } from "../lib/push";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const SELECT_CLASS =
  "mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-base text-ink sm:text-sm " +
  FOCUS_RING;

/**
 * `/notifications`: every alert of the signed-in owner, newest first, with
 * filters (New / Read, kind, urgency), "Show more" paging, mark read, mark all
 * read and remove. Updates by itself when an alert arrives or changes.
 */
export function NotificationsPage() {
  const { language, t } = useLanguage();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();
  const { unreadCount, version, refresh } = useNotifications();
  // Only offer the phone alert choices when this device and app can actually use them.
  const support = getPushSupport();
  // The shared demo is view only: alerts can be read but not marked or removed.
  const isDemo = isDemoUser(user);
  const canChoosePhoneAlerts =
    !isDemo &&
    support !== "unsupported" &&
    support !== "not_configured";
  const [filter, setFilter] = useState<NotificationFilter>(
    DEFAULT_NOTIFICATION_FILTER,
  );
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [pages, setPages] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const typeId = useId();
  const severityId = useId();
  const userId = user?.id ?? null;

  // Reload every page shown so far when the filter changes or any alert changes.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoadError(false);
    Promise.all(
      Array.from({ length: pages }, (_, page) =>
        listNotifications(filter, page),
      ),
    )
      .then((results) => {
        if (!active) return;
        setRows(results.flatMap((result) => result.rows));
        setHasMore(results[results.length - 1]?.hasMore ?? false);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [userId, filter, pages, version, reloadKey]);

  const changeFilter = (next: Partial<NotificationFilter>) => {
    setRows(null);
    setPages(1);
    setFilter((current) => ({ ...current, ...next }));
  };

  const run = (id: string | null, action: () => Promise<void>) => {
    setActionError(false);
    setBusyId(id);
    action()
      .then(refresh, () => setActionError(true))
      .finally(() => setBusyId(null));
  };

  if (isConfigured && isAuthLoading) {
    return <LoadingState message={t.notifications.loading} />;
  }
  if (!user) {
    return (
      <EmptyState
        icon={LogIn}
        title={t.notifications.signInTitle}
        description={t.notifications.signInBody}
        actionLabel={t.notifications.signInAction}
        actionTo="/login"
      />
    );
  }

  const readOptions: { value: NotificationFilter["read"]; label: string }[] = [
    { value: "all", label: t.notifications.showAll },
    { value: "unread", label: t.notifications.showUnread },
    { value: "read", label: t.notifications.showRead },
  ];
  const isFiltered =
    filter.read !== DEFAULT_NOTIFICATION_FILTER.read ||
    filter.type !== DEFAULT_NOTIFICATION_FILTER.type ||
    filter.severity !== DEFAULT_NOTIFICATION_FILTER.severity;

  return (
    <div className="space-y-5">
      <div
        data-reveal="load"
        className="flex flex-wrap items-end justify-between gap-3"
      >
        <div>
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
            {t.notifications.pageTitle}
          </h1>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
            {t.notifications.pageIntro}
          </p>
        </div>
        {(unreadCount ?? 0) > 0 && !isDemo && (
          <button
            type="button"
            onClick={() => run(null, markAllNotificationsRead)}
            disabled={busyId !== null}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60",
              FOCUS_RING,
            )}
          >
            {t.notifications.markAllRead}
          </button>
        )}
      </div>

      <div className="grid gap-3 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-3">
        <fieldset>
          <legend className="text-sm font-medium text-ink">
            {t.notifications.showLabel}
          </legend>
          <div className="mt-1 flex gap-1 rounded-md bg-slate-100 p-1">
            {readOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={filter.read === option.value}
                onClick={() => changeFilter({ read: option.value })}
                className={cn(
                  "min-h-9 flex-1 cursor-pointer rounded-sm px-2 text-sm font-medium transition-colors duration-150",
                  filter.read === option.value
                    ? "bg-surface text-primary shadow-sm"
                    : "text-muted hover:text-ink",
                  FOCUS_RING,
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <label
            htmlFor={typeId}
            className="block text-sm font-medium text-ink"
          >
            {t.notifications.kindLabel}
          </label>
          <select
            id={typeId}
            value={filter.type}
            onChange={(event) =>
              changeFilter({
                type: event.target.value as NotificationFilter["type"],
              })
            }
            className={SELECT_CLASS}
          >
            <option value="all">{t.notifications.kindAll}</option>
            {NOTIFICATION_TYPES.map((type) => (
              <option key={type} value={type}>
                {notificationTypeLabel(type, t)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor={severityId}
            className="block text-sm font-medium text-ink"
          >
            {t.notifications.urgencyLabel}
          </label>
          <select
            id={severityId}
            value={filter.severity}
            onChange={(event) =>
              changeFilter({
                severity: event.target.value as NotificationFilter["severity"],
              })
            }
            className={SELECT_CLASS}
          >
            <option value="all">{t.notifications.urgencyAll}</option>
            {NOTIFICATION_SEVERITIES.map((severity) => (
              <option key={severity} value={severity}>
                {notificationSeverityLabel(severity, t)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {actionError && <ErrorBanner message={t.notifications.actionError} />}

      {loadError ? (
        <div className="space-y-3">
          <ErrorBanner message={t.notifications.loadError} />
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center rounded-md bg-primary px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover",
              FOCUS_RING,
            )}
          >
            {t.notifications.retry}
          </button>
        </div>
      ) : rows === null ? (
        <LoadingState message={t.notifications.loading} />
      ) : rows.length === 0 ? (
        isFiltered ? (
          <p className="rounded-2xl border border-border bg-surface p-5 text-sm text-muted">
            {t.notifications.emptyFiltered}
          </p>
        ) : (
          <EmptyState
            icon={Bell}
            title={t.notifications.emptyTitle}
            description={t.notifications.emptyBody}
          />
        )
      ) : (
        <>
          <ul className="space-y-2.5">
            {rows.map((notification) => (
              <li key={notification.id}>
                <NotificationItem
                  notification={notification}
                  language={language}
                  t={t}
                  isBusy={busyId === notification.id}
                  onOpen={(item) => {
                    if (!item.is_read && !isDemo)
                      run(item.id, () => markNotificationRead(item.id));
                  }}
                  onMarkRead={
                    isDemo
                      ? undefined
                      : (item) => run(item.id, () => markNotificationRead(item.id))
                  }
                  onDismiss={
                    isDemo
                      ? undefined
                      : (item) => run(item.id, () => dismissNotification(item.id))
                  }
                />
              </li>
            ))}
          </ul>
          {hasMore && (
            <button
              type="button"
              onClick={() => setPages((count) => count + 1)}
              className={cn(
                "flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-sm font-medium text-primary transition-colors duration-150 hover:bg-slate-50",
                FOCUS_RING,
              )}
            >
              {t.notifications.loadMore}
            </button>
          )}
        </>
      )}
      {canChoosePhoneAlerts && (
        <p className="text-sm">
          <Link
            to="/settings#alert-settings"
            className={cn(
              "font-medium text-primary underline underline-offset-2",
              FOCUS_RING,
            )}
          >
            {t.notifications.settingsLink}
          </Link>
        </p>
      )}
    </div>
  );
}
