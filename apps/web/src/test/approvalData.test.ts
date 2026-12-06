import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { fetchApprovalInbox } from "../features/approvals/approvalData";

describe("VEN-27 owner-scoped approval reads", () => {
  it("queries pending approvals, confirmed Tier-1 plans and audit rows for the active owner", async () => {
    const ownerId = "owner-test";
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith("/approvals")) {
        return Response.json([{ id: "pending-1", matched_rules: ["WAREHOUSE_SHORTAGE_ORDER", 42, null] }]);
      }

      return Response.json([{ id: url.pathname.endsWith("/dispatch_plans") ? "auto-plan" : "audit-row" }]);
    });
    const client = createClient("https://supabase.example", "test-key", {
      global: { fetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const result = await fetchApprovalInbox(client, ownerId, new AbortController().signal);
    expect(result.pending[0].matched_rules).toEqual(["WAREHOUSE_SHORTAGE_ORDER"]);
    expect(result.autoApproved[0].id).toBe("auto-plan");
    expect(result.audit[0].id).toBe("audit-row");

    const urls = fetch.mock.calls.map(([input]) => new URL(String(input)));
    expect(urls).toHaveLength(3);
    for (const url of urls) expect(url.searchParams.get("owner_id")).toBe(`eq.${ownerId}`);
    const approvalQuery = urls.find((url) => url.pathname.endsWith("/approvals"));
    const autoQuery = urls.find((url) => url.pathname.endsWith("/dispatch_plans"));
    const auditQuery = urls.find((url) => url.pathname.endsWith("/audit_logs"));
    expect(approvalQuery?.searchParams.get("status")).toBe("eq.pending");
    expect(autoQuery?.searchParams.get("tier")).toBe("eq.tier_1_auto");
    expect(autoQuery?.searchParams.get("status")).toBe("in.(approved,completed)");
    expect(auditQuery?.searchParams.get("select")).toBe("id,actor,event_type,created_at");
  });
});
