import type { SupabaseClient } from "@supabase/supabase-js";
import { parseTripDetails, type TripDetails } from "./tripDetails";

const RECENT_ROW_LIMIT = 50;

export interface PendingApproval {
  id: string;
  action_type: "routine_restock" | "scarcity_po" | "maintenance_bundle";
  estimated_cost_rm: number;
  matched_rules: string[];
  owner_summary_en: string;
  owner_summary_ms: string;
  created_at: string;
  /** Machines and price parts of the linked trip; null when the trip is missing or unreadable. */
  trip?: TripDetails | null;
}

export interface ApprovalAuditEntry {
  id: string;
  actor: "owner" | "system_auto" | "dex_ingest";
  event_type: string;
  created_at: string;
}

export interface ApprovalInboxData {
  pending: PendingApproval[];
  autoApproved: AutoApprovedPlan[];
  audit: ApprovalAuditEntry[];
}

export interface AutoApprovedPlan {
  id: string;
  estimated_cost_rm: number;
  created_at: string;
}

type StoredApproval = Omit<PendingApproval, "matched_rules" | "trip"> & {
  matched_rules: unknown;
  dispatch_plan: { plan_payload: unknown } | null;
};

/**
 * Reads pending decisions (with each linked trip's stops and price parts),
 * confirmed Tier-1 plans, and recent audit entries for one owner.
 */
export async function fetchApprovalInbox(
  client: SupabaseClient,
  ownerId: string,
  signal: AbortSignal,
): Promise<ApprovalInboxData> {
  const [pending, autoApproved, audit] = await Promise.all([
    client.from("approvals")
      .select(
        "id,action_type,estimated_cost_rm,matched_rules,owner_summary_en,owner_summary_ms,created_at,"
        + "dispatch_plan:dispatch_plans(plan_payload)",
      )
      .eq("owner_id", ownerId)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(RECENT_ROW_LIMIT)
      .abortSignal(signal)
      .returns<StoredApproval[]>(),
    client.from("dispatch_plans")
      .select("id,estimated_cost_rm,created_at")
      .eq("owner_id", ownerId)
      .eq("tier", "tier_1_auto")
      .in("status", ["approved", "completed"])
      .order("created_at", { ascending: false })
      .limit(RECENT_ROW_LIMIT)
      .abortSignal(signal)
      .returns<AutoApprovedPlan[]>(),
    client.from("audit_logs")
      .select("id,actor,event_type,created_at")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false })
      .limit(RECENT_ROW_LIMIT)
      .abortSignal(signal)
      .returns<ApprovalAuditEntry[]>(),
  ]);

  if (pending.error || autoApproved.error || audit.error) throw new Error("Approval inbox data could not be read");

  const approvals = pending.data.map(({ dispatch_plan, ...row }) => ({
    ...row,
    matched_rules: Array.isArray(row.matched_rules)
      ? row.matched_rules.filter((rule): rule is string => typeof rule === "string" && rule.length > 0)
      : [],
    trip: parseTripDetails(dispatch_plan?.plan_payload),
  }));

  return { pending: approvals, autoApproved: autoApproved.data, audit: audit.data };
}
