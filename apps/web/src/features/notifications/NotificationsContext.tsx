import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  countUnreadNotifications,
  DEFAULT_NOTIFICATION_FILTER,
  listNotifications,
  watchNotifications,
  type NotificationRow,
} from "../../lib/notifications";
import { refreshPushSubscription } from "../../lib/push";
import { useAuth } from "../auth/useAuth";

/** Alerts shown in the bell's drop-down. */
export const BELL_PREVIEW_COUNT = 5;

interface NotificationsState {
  /** Unread alerts; null until first loaded (or when signed out). */
  unreadCount: number | null;
  /** Newest few alerts for the bell. */
  latest: NotificationRow[];
  /** True when the last load failed. */
  hasError: boolean;
  /** Goes up by one whenever any alert changes, so lists can reload. */
  version: number;
  /** Reload the count and the newest alerts now. */
  refresh: () => void;
}

const NotificationsContext = createContext<NotificationsState | null>(null);

/**
 * Keeps the signed-in owner's alert count and newest alerts live, with ONE
 * Supabase Realtime subscription for the whole app (the bell and the Alerts
 * page share it). Reloads after a dropped connection comes back and when the
 * owner returns to the tab, so nothing missed stays hidden. Signed out: empty.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const ownerId = user?.id ?? null;
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [latest, setLatest] = useState<NotificationRow[]>([]);
  const [hasError, setHasError] = useState(false);
  const [version, setVersion] = useState(0);
  const loadSeq = useRef(0);

  const load = useCallback(() => {
    if (!ownerId) return;
    const seq = ++loadSeq.current;
    Promise.all([countUnreadNotifications(), listNotifications(DEFAULT_NOTIFICATION_FILTER, 0, BELL_PREVIEW_COUNT)])
      .then(([count, page]) => {
        if (seq !== loadSeq.current) return;
        setUnreadCount(count);
        setLatest(page.rows);
        setHasError(false);
      })
      .catch(() => {
        if (seq === loadSeq.current) setHasError(true);
      });
  }, [ownerId]);

  const refresh = useCallback(() => {
    setVersion((value) => value + 1);
    load();
  }, [load]);

  useEffect(() => {
    if (!ownerId) {
      loadSeq.current += 1;
      setUnreadCount(null);
      setLatest([]);
      setHasError(false);
      return;
    }
    load();
    void refreshPushSubscription();
    const stop = watchNotifications(ownerId, refresh, refresh);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ownerId, load, refresh]);

  const value = useMemo(
    () => ({ unreadCount, latest, hasError, version, refresh }),
    [unreadCount, latest, hasError, version, refresh],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

/** The live alert state. Must be used inside `NotificationsProvider`. */
export function useNotifications(): NotificationsState {
  const value = useContext(NotificationsContext);
  if (!value) {
    throw new Error("useNotifications must be used inside NotificationsProvider");
  }
  return value;
}
