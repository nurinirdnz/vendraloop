import type { SupabaseClient } from "@supabase/supabase-js";

const RECENT_ROW_LIMIT = 50;

export interface PendingApproval {
  id: string;
  action_type: "routine_restock" | "scarcity_po" | "maintenance_bundle";
  estimated_cost_rm: number;
  owner_summary_en: string;
  owner_summary_ms: string;
  created_at: string;
}

export interface ApprovalAuditEntry {
  id: string;
  actor: "owner" | "system_auto" | "dex_ingest";
  summary: string;
  created_at: string;
}

export interface ApprovalInboxData {
  pending: PendingApproval[];
  audit: ApprovalAuditEntry[];
}

/** Reads the owner's pending decisions and recent audit entries through Supabase RLS. */
export async function fetchApprovalInbox(
  client: SupabaseClient,
  ownerId: string,
  signal: AbortSignal,
): Promise<ApprovalInboxData> {
  const [pending, audit] = await Promise.all([
    client.from("approvals")
      .select("id,action_type,estimated_cost_rm,owner_summary_en,owner_summary_ms,created_at")
      .eq("owner_id", ownerId)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(RECENT_ROW_LIMIT)
      .abortSignal(signal)
      .returns<PendingApproval[]>(),
    client.from("audit_logs")
      .select("id,actor,summary,created_at")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false })
      .limit(RECENT_ROW_LIMIT)
      .abortSignal(signal)
      .returns<ApprovalAuditEntry[]>(),
  ]);

  if (pending.error || audit.error) throw new Error("Approval inbox data could not be read");

  return { pending: pending.data, audit: audit.data };
}
