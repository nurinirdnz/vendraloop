import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase";

/*
 * Owner alerts. The database creates them (triggers in
 * supabase/migrations/202612050006_notifications.sql) when stock runs low or
 * sells out, a customer sends a QR report, the system finds a repair problem,
 * or an order waits for approval. Here owners only read them, mark them read
 * and remove them; Row-Level Security keeps each owner to their own.
 */

/** Kinds of alert, matching the database CHECK. */
export const NOTIFICATION_TYPES = [
  "low_stock",
  "out_of_stock",
  "customer_report",
  "maintenance",
  "approval",
] as const;
/** One kind of alert (same list as the database check on notifications.type). */
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** How urgent, most urgent first. */
export const NOTIFICATION_SEVERITIES = ["critical", "high", "warning", "info"] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

/** One alert as stored (both languages kept so the app can switch at once). */
export interface NotificationRow {
  id: string;
  type: NotificationType;
  severity: NotificationSeverity;
  title_en: string;
  title_ms: string;
  body_en: string;
  body_ms: string;
  /** Page inside the app to open, e.g. "/machines#machine-<id>". */
  action_url: string | null;
  machine_id: string | null;
  metadata: { machine_name?: string } & Record<string, unknown>;
  is_read: boolean;
  /** Set when the problem behind it was fixed (refilled, report done, approval decided). */
  resolved_at: string | null;
  created_at: string;
}

/** Which alerts the list shows. */
export interface NotificationFilter {
  read: "all" | "unread" | "read";
  type: NotificationType | "all";
  severity: NotificationSeverity | "all";
}

/** Alerts page filter on first open: everything, newest first. */
export const DEFAULT_NOTIFICATION_FILTER: NotificationFilter = { read: "all", type: "all", severity: "all" };

/** Alerts loaded per page of the list. */
export const NOTIFICATIONS_PAGE_SIZE = 20;

const NOTIFICATION_COLUMNS =
  "id, type, severity, title_en, title_ms, body_en, body_ms, action_url, machine_id, metadata, is_read, resolved_at, created_at";

function requireClient(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured.");
  }
  return client;
}

/**
 * One page of the signed-in owner's alerts, newest first. `page` starts at 0.
 * Asks for one extra row to know whether there are more.
 */
export async function listNotifications(
  filter: NotificationFilter,
  page: number,
  pageSize: number = NOTIFICATIONS_PAGE_SIZE,
): Promise<{ rows: NotificationRow[]; hasMore: boolean }> {
  const from = page * pageSize;
  let query = requireClient()
    .from("notifications")
    .select(NOTIFICATION_COLUMNS)
    .order("created_at", { ascending: false })
    .range(from, from + pageSize);
  if (filter.read !== "all") {
    query = query.eq("is_read", filter.read === "read");
  }
  if (filter.type !== "all") {
    query = query.eq("type", filter.type);
  }
  if (filter.severity !== "all") {
    query = query.eq("severity", filter.severity);
  }
  const { data, error } = await query.returns<NotificationRow[]>();
  if (error) {
    throw new Error(error.message);
  }
  const rows = data ?? [];
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

/** How many alerts the owner has not read yet. */
export async function countUnreadNotifications(): Promise<number> {
  const { count, error } = await requireClient()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("is_read", false);
  if (error) {
    throw new Error(error.message);
  }
  return count ?? 0;
}

/** Marks one alert read. Reading never marks the problem itself fixed. */
export async function markNotificationRead(id: string): Promise<void> {
  const { error } = await requireClient().from("notifications").update({ is_read: true }).eq("id", id);
  if (error) {
    throw new Error(error.message);
  }
}

/** Marks every unread alert of the owner read. */
export async function markAllNotificationsRead(): Promise<void> {
  const { error } = await requireClient().from("notifications").update({ is_read: true }).eq("is_read", false);
  if (error) {
    throw new Error(error.message);
  }
}

/** Removes one alert from the owner's list. The problem itself is not changed. */
export async function dismissNotification(id: string): Promise<void> {
  const { error } = await requireClient().from("notifications").delete().eq("id", id);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Calls `onChange` whenever one of the owner's alerts is added, changed or
 * removed (Supabase Realtime; the server only sends the owner's own rows).
 * `onReconnect` runs when the live link comes back after a drop, so the caller
 * can reload anything missed. Returns a function that stops listening.
 */
export function watchNotifications(
  ownerId: string,
  onChange: () => void,
  onReconnect: () => void,
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    return () => undefined;
  }
  let wasConnected = false;
  let dropped = false;
  let channel: RealtimeChannel;
  try {
    channel = client
      .channel(`notifications:${ownerId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `owner_id=eq.${ownerId}` },
        () => onChange(),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (wasConnected && dropped) {
            onReconnect();
          }
          wasConnected = true;
          dropped = false;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          dropped = true;
        }
      });
  } catch {
    // No live link: alerts still load on page open and when the owner returns to the tab.
    return () => undefined;
  }
  return () => {
    void client.removeChannel(channel);
  };
}

// --- Preferences ------------------------------------------------------------------

/** The owner's alert settings, as stored in `notification_preferences`. */
export interface NotificationPreferences {
  push_enabled: boolean;
  preferred_language: "en" | "ms";
  push_muted_types: NotificationType[];
  quiet_hours_enabled: boolean;
  /** "HH:MM" Malaysia time. */
  quiet_hours_start: string;
  quiet_hours_end: string;
}

/** Same defaults as the database columns. */
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  push_enabled: false,
  preferred_language: "en",
  push_muted_types: [],
  quiet_hours_enabled: false,
  quiet_hours_start: "22:00",
  quiet_hours_end: "07:00",
};

/** "22:00:00" -> "22:00" (the time input works in hours and minutes). */
function toHourMinute(value: string): string {
  return value.slice(0, 5);
}

/** The owner's alert settings, or the defaults when never saved. */
export async function getNotificationPreferences(ownerId: string): Promise<NotificationPreferences> {
  const { data, error } = await requireClient()
    .from("notification_preferences")
    .select("push_enabled, preferred_language, push_muted_types, quiet_hours_enabled, quiet_hours_start, quiet_hours_end")
    .eq("owner_id", ownerId)
    .maybeSingle<NotificationPreferences>();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  return {
    ...data,
    quiet_hours_start: toHourMinute(data.quiet_hours_start),
    quiet_hours_end: toHourMinute(data.quiet_hours_end),
  };
}

/** Saves (creates or updates) the owner's alert settings. */
export async function saveNotificationPreferences(
  ownerId: string,
  preferences: NotificationPreferences,
): Promise<void> {
  const { error } = await requireClient()
    .from("notification_preferences")
    .upsert({ owner_id: ownerId, ...preferences }, { onConflict: "owner_id" });
  if (error) {
    throw new Error(error.message);
  }
}
