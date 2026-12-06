import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Bell } from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import { markAllNotificationsRead, markNotificationRead, type NotificationRow } from "../../lib/notifications";
import { NotificationItem } from "./NotificationItem";
import { useNotifications } from "./NotificationsContext";
import { useIsDemoUser } from "../auth/demoAccount";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Badge shows this number at most, then "9+". */
const MAX_BADGE_COUNT = 9;

/**
 * Header bell for signed-in owners: the number of unread alerts (updates live)
 * and a drop-down with the newest ones, "Mark all as read" and a link to the
 * full Alerts page. Closes on Escape, a click outside, or moving to a page.
 */
export function NotificationBell() {
  const { language, t } = useLanguage();
  // The shared demo is view only: opening an alert does not mark it read.
  const isDemo = useIsDemoUser();
  const { unreadCount, latest, hasError, refresh } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const [actionError, setActionError] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { pathname, hash } = useLocation();

  useEffect(() => {
    setIsOpen(false);
  }, [pathname, hash]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  const count = unreadCount ?? 0;
  const label = count > 0 ? formatText(t.notifications.bellLabel, { count }) : t.notifications.bellLabelNone;

  const openAlert = (notification: NotificationRow) => {
    setIsOpen(false);
    if (notification.is_read || isDemo) return;
    markNotificationRead(notification.id).then(refresh, () => setActionError(true));
  };

  const markAll = () => {
    setActionError(false);
    markAllNotificationsRead().then(refresh, () => setActionError(true));
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          setActionError(false);
          setIsOpen((open) => !open);
        }}
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={panelId}
        className={cn(
          "relative inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-ink transition-colors duration-150 hover:bg-slate-50",
          FOCUS_RING,
        )}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white"
          >
            {count > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : count}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id={panelId}
          role="region"
          aria-label={t.notifications.panelTitle}
          className="fixed inset-x-3 top-[4.25rem] z-30 max-h-[70dvh] overflow-y-auto rounded-2xl border border-border bg-surface p-3 shadow-[0_12px_40px_-12px_rgb(11_11_31/0.35)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 px-1 pb-2">
            <h2 className="text-base font-bold leading-tight tracking-tight text-ink">{t.notifications.panelTitle}</h2>
            {count > 0 && !isDemo && (
              <button
                type="button"
                onClick={markAll}
                className={cn("cursor-pointer rounded-sm text-sm font-medium text-primary hover:underline", FOCUS_RING)}
              >
                {t.notifications.markAllRead}
              </button>
            )}
          </div>
          {(hasError || actionError) && (
            <p role="alert" className="mb-2 rounded-lg border border-red-700/25 bg-red-50 p-2 text-sm text-red-700">
              {hasError ? t.notifications.loadError : t.notifications.actionError}
            </p>
          )}
          {latest.length === 0 && !hasError ? (
            <p className="px-1 py-3 text-sm text-muted">{t.notifications.panelEmpty}</p>
          ) : (
            <ul className="space-y-2">
              {latest.map((notification) => (
                <li key={notification.id}>
                  <NotificationItem notification={notification} language={language} t={t} onOpen={openAlert} compact />
                </li>
              ))}
            </ul>
          )}
          <Link
            to="/notifications"
            className={cn(
              "mt-3 flex min-h-10 items-center justify-center rounded-md border border-border text-sm font-medium text-primary transition-colors duration-150 hover:bg-slate-50",
              FOCUS_RING,
            )}
          >
            {t.notifications.seeAll}
          </Link>
        </div>
      )}
    </div>
  );
}
